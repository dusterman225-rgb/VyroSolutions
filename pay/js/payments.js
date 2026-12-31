// =========================================================
// VYQIL — PAYMENT ENGINE (non-custodial)
// =========================================================
// Flow:  quote()  → resolves @username → address, checks balances, builds a preview
//        submit() → rebuilds a fresh unsigned tx, hands it to the USER's wallet to sign,
//                   broadcasts/confirms it, and records it in the sender's own history.
//
// VYQIL never holds funds, never holds keys and never signs. If the user declines in
// their wallet, nothing happens.
// =========================================================
(function () {
    "use strict";

    const CFG = window.VYRO_CONFIG;
    const SOL = CFG.solana;
    const FEE = CFG.fee || {};
    const ETHC = CFG.ethereum || {};
    const COINS = window.VYROCoins;

    let pending = null;      // in-memory only: a half-finished payment should not outlive the tab
    let connection = null;
    let inFlight = false;

    function getConnection() {
        if (!window.solanaWeb3) throw new Error("Solana library failed to load. Check your connection and reload.");
        if (!connection) connection = new solanaWeb3.Connection(SOL.rpcUrl, "confirmed");
        return connection;
    }

    // ---------- pending payment ----------
    function setPendingPayment(p) { pending = p ? Object.assign({}, p) : null; }
    function getPendingPayment() { return pending ? Object.assign({}, pending) : null; }
    function clearPendingPayment() { pending = null; }

    // ---------- validation ----------
    function assetOf(p) { return (p && p.asset) || "USDC"; }

    // Minimum payment text for a coin ("1" for USDC). config.js can override per coin.
    function minAmountText(asset) { return COINS.get(asset || "USDC").min; }

    function validatePayment(p) {
        if (!p) return { valid: false, error: "No payment is waiting for confirmation." };
        if (!VYROTransfer.isValidUsername(VYROTransfer.normalizeUsername(p.recipient))) return { valid: false, error: "Recipient username is invalid." };
        const asset = assetOf(p);
        const coin = COINS.get(asset);
        if (!coin || !COINS.enabled(asset)) return { valid: false, error: "This payment asset is not supported yet." };
        if (!COINS.usable(asset)) return { valid: false, error: "Setup problem: " + asset + " payments are not fully set up yet (no VYQIL fee address for " + asset + " in js/config.js)." };
        if (p.network && String(p.network).toLowerCase() !== coin.network.toLowerCase()) return { valid: false, error: "This payment network is not supported yet." };
        const amt = VYROTransfer.parseAmount(p.amount, coin.decimals);
        if (!amt.ok) return { valid: false, error: amt.error.replace("USDC supports", asset + " supports") };
        if (p.usdCents) {
            // Dollar payment: the minimum is $1 for every coin; the coin amount was worked out from the live price.
            if (p.usdCents < window.VYROPrice.MIN_CENTS) return { valid: false, error: "The minimum payment is $1.00." };
        } else if (amt.units < VYROTransfer.parseAmount(coin.min, coin.decimals).units) {
            return { valid: false, error: "The minimum payment is " + coin.min + " " + asset + "." };
        }
        if (amt.units > VYROTransfer.parseAmount(coin.max, coin.decimals).units)
            return { valid: false, error: "Amount is above the " + coin.max + " " + asset + " per-payment limit (" + (p.usdCents ? "about " + window.VYROPrice.fmtUsd(p.usdCents) + " is too much for " + asset : "too large") + ")." };
        return { valid: true, units: amt.units, asset: asset, coin: coin, error: null };
    }

    function validateWallet(address, asset) {
        if (!window.VYROWallet) return { valid: false, error: "VYQIL wallet system is unavailable." };
        if (!VYROWallet.isConnected()) return { valid: false, error: "Please connect a wallet before sending." };
        const wallet = address
            ? VYROWallet.getWallets().find(function (w) { return w.address === address; })
            : VYROWallet.getActiveWallet();
        if (!wallet || !wallet.address) return { valid: false, error: "The selected wallet is not available." };
        if (asset && !COINS.walletAddressFor(wallet, asset))
            return { valid: false, error: "This wallet did not share a " + COINS.get(asset).network + " account with VYQIL, so it cannot send " + asset + ". Pick another coin or wallet." };
        return { valid: true, wallet: wallet, error: null };
    }

    // ---------- recipient resolution ----------
    async function resolveRecipient(rawUsername, asset) {
        asset = asset || "USDC";
        const name = VYROTransfer.normalizeUsername(rawUsername);
        if (!VYROTransfer.isValidUsername(name)) throw userError("Enter a valid VYQIL username.");
        let snap;
        try { snap = await firebaseDB.collection("usernames").doc(name).get(); }
        catch (e) { console.error("VYQIL resolve error:", e); throw userError("Could not look up @" + name + ". Check your connection and try again."); }
        if (!snap.exists) throw userError("@" + name + " was not found on VYQIL.");
        const data = snap.data() || {};
        const accepted = COINS.acceptedFromDirectory(data);
        const address = COINS.addressFromDirectory(data, asset);
        if (!address) {
            if (!accepted.length) throw userError("@" + name + " has not set up a receiving wallet yet.");
            throw userError("@" + name + " does not accept " + asset + ". They accept: " + accepted.join(", ") + ".");
        }
        const me = firebaseAuth.currentUser;
        if (me && data.uid === me.uid) throw userError("You can't send a payment to yourself.");
        return { username: name, uid: data.uid, address: address, accepts: accepted, verificationWord: data.verificationWord || "" };
    }

    function userError(message) { const e = new Error(message); e.userFacing = true; return e; }

    // What the confirm screen already worked out (recipient, balance checks, the unsigned payment). Confirm reuses it so the wallet
    // request goes out within a moment of the tap, which is what lets the phone open the wallet app on its own.
    let quoted = null;
    function quoteKey(p, pv) { return [p.recipient, String(pv.units), pv.asset, p.fromWallet || "", p.requestId || ""].join("|"); }
    async function refreshBlockhash(b) {
        const latest = await getConnection().getLatestBlockhash("confirmed");
        b.transaction.recentBlockhash = latest.blockhash;
        b.lastValidBlockHeight = latest.lastValidBlockHeight;
    }

    // ---------- quote (shown on the confirm screen) ----------
    async function quote() {
        const p = getPendingPayment();
        const pv = validatePayment(p);
        if (!pv.valid) throw userError(pv.error);
        const wv = validateWallet(p.fromWallet, pv.asset);
        if (!wv.valid) throw userError(wv.error);

        const to = await resolveRecipient(p.recipient, pv.asset);
        const built = await buildForAsset(pv.asset, wv.wallet, to.address, pv.units);

        quoted = { key: quoteKey(p, pv), to: to, built: built, at: Date.now() };
        pending = Object.assign({}, p, {
            asset: pv.asset,
            network: pv.coin.network,
            recipientAddress: to.address,
            recipientUid: to.uid,
            recipientWord: to.verificationWord,
            units: pv.units.toString(),
            createsRecipientAccount: !!built.createsRecipientAccount,
            createsFeeAccount: !!built.createsFeeAccount,
            feeUnits: built.feeUnits.toString(),
            feeWaived: !!built.feeWaived,
            totalUnits: built.totalUnits.toString(),
            feeBps: built.feeUnits > 0n ? FEE.bps : 0,
            startupUnits: built.startupUnits ? built.startupUnits.toString() : "0",
            rentLamports: built.rentLamports || 0,
            feeLamports: built.feeLamports || 0,
            gasWei: built.gasWei ? built.gasWei.toString() : ""
        });
        return getPendingPayment();
    }

    // VYQIL's service fee for a payment of `units`, paid by the sender on top. Zero when no fee is
    // configured, and when the fee wallet itself is the sender (it does not pay itself).
    function feeFor(senderAddress, units, asset) {
        const treasury = COINS.feeAddress(asset || "USDC");
        if (!FEE.bps || !treasury) return 0n;
        if (String(senderAddress).toLowerCase() === String(treasury).toLowerCase()) return 0n;
        return VYROTransfer.feeUnits(units, FEE.bps);
    }


    // Some wallet apps (Trust Wallet especially) check the user's own SOL balance before signing, even though Vyqil pays the network fee.
    function walletFeeHint(msg) {
        return /\bsol\b|network fee|gas|fee payer|insufficient (funds|balance)/i.test(String(msg || ""))
            ? msg + " (Vyqil pays the network fee for this payment. This message came from your wallet app, which checks your SOL balance anyway. Try Phantom or Solflare, or put about $0.50 of SOL in this wallet. Bitget Wallet may also refuse until it holds a little SOL.)"
            : msg;
    }

    async function buildForAsset(asset, wallet, recipientAddress, units) {
        if (asset === "ETH") return buildEth(COINS.walletAddressFor(wallet, "ETH"), recipientAddress, units);
        return buildWithFriendlyErrors(asset, wallet.address, recipientAddress, units);
    }

    async function buildWithFriendlyErrors(asset, sender, recipient, units) {
        try {
            if (asset !== "USDC") throw userError("Vyqil pays in USDC on Solana only.");
            const q = await VYROSponsor.quote(recipient);
            return await VYROTransfer.buildSponsoredUsdc({
                config: SOL, connection: getConnection(), sender: sender, recipient: recipient, units: units, mode: "person",
                feeRecipient: COINS.feeAddress("USDC"), gasWallet: q.gasWallet, newAccount: q.newAccount, startupUnits: q.startupUnits
            });
        } catch (e) {
            if (e.userFacing) throw e;
            if (e.code === "INSUFFICIENT_USDC" || e.code === "INSUFFICIENT_SOL") throw userError(e.message);
            if (e.code && e.code !== "network" && e.message) throw userError(e.message);
            console.error("VYQIL build error:", e);
            throw userError("Could not reach the Solana network. Please try again in a moment.");
        }
    }

    // ---------- Ethereum (native ETH), signed in the user's wallet through WalletConnect ----------
    async function ethRpc(method, params) {
        const res = await fetch(ETHC.rpcUrl, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params || [] })
        });
        const j = await res.json();
        if (j.error) throw new Error(j.error.message || "Ethereum network error");
        return j.result;
    }

    function weiHex(units) { return "0x" + BigInt(units).toString(16); }

    // Checks the balance and builds the preview. ETH has no way to put two payments in one
    // transaction, so the payment and the VYQIL fee are two approvals in the wallet.
    async function buildEth(sender, recipient, units) {
        const fee = feeFor(sender, units, "ETH");
        const total = units + fee;
        let balance, gasPrice;
        try {
            balance = BigInt(await ethRpc("eth_getBalance", [sender, "latest"]));
            gasPrice = BigInt(await ethRpc("eth_gasPrice", []));
        } catch (e) {
            console.error("VYQIL ETH read error:", e);
            throw userError("Could not reach the Ethereum network. Please try again in a moment.");
        }
        const txCount = fee > 0n ? 2n : 1n;
        const gasWei = 21000n * gasPrice * txCount * 2n;   // x2 headroom so a busy network does not fail it
        if (balance < total + gasWei) {
            throw userError("Insufficient ETH. This payment needs " + VYROTransfer.formatUnits(total, 18) + " ETH" +
                (fee > 0n ? " (" + VYROTransfer.formatUnits(units, 18) + " + " + VYROTransfer.formatUnits(fee, 18) + " VYQIL fee)" : "") +
                " plus about " + VYROTransfer.formatUnits(gasWei, 18) + " ETH for network fees, and this wallet holds " +
                VYROTransfer.formatUnits(balance, 18) + " ETH.");
        }
        return { feeUnits: fee, totalUnits: total, gasWei: gasWei, createsRecipientAccount: false, createsFeeAccount: false, rentLamports: 0, feeLamports: 0 };
    }

    async function requestEthSend(solAddress, from, to, units) {
        if (!VYROWallet.wcRequest) throw new Error("Setup problem: js/wallet.js is out of date (it has no Ethereum signing). Replace it with the latest edits and reload.");
        const hash = await VYROWallet.wcRequest(solAddress, ETHC.chainId, {
            method: "eth_sendTransaction",
            params: [{ from: from, to: to, value: weiHex(units) }]
        });
        if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error("The wallet returned no transaction.");
        return hash;
    }

    async function waitForEthConfirmation(hash) {
        const deadline = Date.now() + 150000;
        while (Date.now() < deadline) {
            try {
                const r = await ethRpc("eth_getTransactionReceipt", [hash]);
                if (r) return r.status === "0x1" ? "Confirmed" : "Failed";
            } catch (e) { /* transient RPC error: keep polling */ }
            await new Promise(function (res) { setTimeout(res, 4000); });
        }
        return "Submitted";
    }

    // ---------- submit ----------
    // onStage(text) lets the UI show progress: "Preparing…", "Waiting for your wallet…", …
    async function submit(onStage) {
        if (inFlight) throw userError("A payment is already in progress.");
        inFlight = true;
        const stage = typeof onStage === "function" ? onStage : function () {};
        try {
            const p = getPendingPayment();
            const pv = validatePayment(p);
            if (!pv.valid) throw userError(pv.error);
            const wv = validateWallet(p.fromWallet, pv.asset);
            if (!wv.valid) throw userError(wv.error);
            const asset = pv.asset;
            const sender = wv.wallet.address;
            // A dollar payment was priced when the confirm screen was made. If it has sat there a while, the price may have moved.
            if (p.usdCents && p.priceAt && Date.now() - p.priceAt > 120000)
                throw userError("The price may have changed. Go back and tap CONTINUE again to get a fresh price.");

            // Re-check the recipient: if they changed their receiving address since the confirm screen, stop rather than pay a
            // different address. On the fast path this check runs while the wallet is open and is finished BEFORE anything is sent.
            async function verifyRecipient(expected) {
                await checkRequest(p);
                const t = await resolveRecipient(p.recipient, asset);
                if ((p.recipientAddress && t.address !== p.recipientAddress) || (expected && t.address !== expected.address))
                    throw userError("@" + t.username + " changed their receiving wallet. Nothing was sent. Please review the payment again.");
                return t;
            }
            let to, built, verifying = null;
            const fast = asset !== "ETH" && quoted && quoted.key === quoteKey(p, pv) && Date.now() - quoted.at < 5 * 60000;
            if (fast) {
                stage("Preparing…");
                to = quoted.to; built = quoted.built;
                // Wake the wallet connection FIRST (slow on low-memory phones), then take the fresh blockhash, so the
                // payment's short validity window is not spent while the phone is still starting things up.
                try { await VYROWallet.prewarm(); } catch (e) { /* surfaced at sign time */ }
                await refreshBlockhash(built);
                verifying = verifyRecipient(to); verifying.catch(function () { /* reported below, before sending */ });
            } else {
                stage("Checking recipient…");
                to = await verifyRecipient(null);
                stage("Preparing…");
                built = await buildForAsset(asset, wv.wallet, to.address, pv.units);
            }

            let id, lastValidBlockHeight = null, feeNote = "";
            if (asset === "ETH") {
                const from = COINS.walletAddressFor(wv.wallet, "ETH");
                stage("Approve in your wallet…");
                try { id = await requestEthSend(sender, from, to.address, pv.units); }
                catch (e) {
                    if (VYROWallet.isUserRejection(e)) throw userError("You declined the request in your wallet. No payment was made.");
                    throw userError(walletFeeHint(e.message || "Your wallet could not sign this payment."));
                }
            } else {
                stage("Approve in your wallet…");
                let result; VYROSponsor.setMode("person");
                const tAsked = Date.now();
                try {
                    result = await VYROWallet.requestSignature(built.transaction, sender, {
                        signOnly: true,
                        // If the wallet has to be reconnected, build again so the transaction is fresh.
                        rebuild: async function () { built = await buildForAsset(asset, wv.wallet, to.address, pv.units); return built.transaction; }
                    });
                }
                catch (e) {
                    if (VYROWallet.isUserRejection(e)) throw userError("You declined the request in your wallet. No payment was made.");
                    throw userError(walletFeeHint(e.message || "Your wallet could not sign this payment."));
                }
                if (verifying) { try { await verifying; } catch (e) { throw userError(e.message || "The recipient could not be re-checked. Nothing was sent."); } }
                stage("Submitting…");
                const waited = Math.round((Date.now() - tAsked) / 1000);
                try { id = (await VYROSponsor.send(result.signedRaw, "person", to && to.address)).signature; }
                catch (e) {
                    console.error("VYQIL send error:", e, "wallet took", waited, "s");
                    const m = String(e.message || "");
                    if (/blockhash|expired|too old|not found/i.test(m))
                        throw userError("Your wallet took " + waited + " seconds to approve, and a payment is only valid for about a minute. Nothing was sent. Please try again; for a slow phone, close other apps first, or use Phantom or Solflare, which return faster.");
                    throw userError(m || "Vyqil could not send this payment. No funds were moved.");
                }
                lastValidBlockHeight = built.lastValidBlockHeight;
            }

            // One shared receipt per payment. The sender writes it; both the sender and the
            // recipient can read it (see firestore.rules). The blockchain stays the source of truth.
            const me = firebaseAuth.currentUser;
            const record = {
                id: id,
                fromUid: me.uid,
                fromUsername: (VYROWallet.getUsername && VYROWallet.getUsername()) || "",
                toUid: to.uid,
                toUsername: to.username,
                fromWallet: sender,
                recipientAddress: to.address,
                amount: VYROTransfer.formatUnits(pv.units, pv.coin.decimals),
                asset: asset,
                network: pv.coin.network,
                status: "Submitted",
                type: "Send"
            };
            if (p.usdCents) { record.usdCents = p.usdCents; record.priceUsd = p.priceUsd || null; }
            const cleanNote = typeof p.note === "string" ? p.note.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 140) : "";
            if (cleanNote) record.note = cleanNote;
            const savedP = saveRecord(record); try { const ni = document.getElementById("send-note"); if (ni) ni.value = ""; } catch (e) { /* optional */ }
            if (p.requestId) markRequestPaid(p.requestId, id);

            // Ethereum: the VYQIL fee is a second approval, asked for right after the payment.
            if (asset === "ETH" && built.feeUnits > 0n) {
                stage("Approve the VYQIL fee in your wallet…");
                try { await requestEthSend(sender, COINS.walletAddressFor(wv.wallet, "ETH"), COINS.feeAddress("ETH"), built.feeUnits); }
                catch (e) { feeNote = "Your payment was sent, but the VYQIL fee was not approved."; }
            }

            stage("Confirming on " + pv.coin.network + "…");
            const final = asset === "ETH" ? await waitForEthConfirmation(id) : await waitForConfirmation(id, lastValidBlockHeight);
            if (final !== "Submitted") updateRecordStatus(id, final);
            invalidateBalances();   // the next time Home opens it reads the new balance

            try {
                const sv = await Promise.race([savedP, new Promise(function (r) { setTimeout(function () { r(null); }, 4000); })]);
                if (sv && sv.noteDropped) feeNote = (feeNote ? feeNote + " " : "") + "Your note could not be saved, so the recipient will not see it.";
            } catch (e) { /* history is best-effort */ }

            clearPendingPayment();
            return Object.assign({}, record, {
                requestId: p.requestId || null,
                usdCents: p.usdCents || null,
                priceUsd: p.priceUsd || null,
                recipient: "@" + to.username,
                status: final,
                note: feeNote,
                fee: VYROTransfer.formatUnits(built.feeUnits, pv.coin.decimals)   // shown on the success screen; not stored
            });
        } finally {
            inFlight = false;
        }
    }

    // Polls the chain instead of trusting the wallet: the blockchain is the source of truth.
    async function waitForConfirmation(signature, lastValidBlockHeight) {
        const conn = getConnection();
        const deadline = Date.now() + 75000;
        while (Date.now() < deadline) {
            try {
                const res = await conn.getSignatureStatuses([signature], { searchTransactionHistory: false });
                const st = res && res.value && res.value[0];
                if (st) {
                    if (st.err) return "Failed";
                    if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") return "Confirmed";
                }
                if (lastValidBlockHeight && (await conn.getBlockHeight("confirmed")) > lastValidBlockHeight && !st) return "Failed";
            } catch (e) { /* transient RPC error: keep polling */ }
            await new Promise(function (r) { setTimeout(r, 2000); });
        }
        return "Submitted"; // still pending; the history screen links to the explorer
    }

    // ---------- history (sent AND received) ----------
    // Each payment is one document in `payments/{signature}`. The sender writes it after
    // signing; the sender and the recipient can both read it. Nobody else can.
    function paymentsCol() { return firebaseDB.collection("payments"); }

    // ---------- encrypted receipts: the vyqil-pay worker ----------
    // The worker checks who is asking, encrypts the private details (usernames, wallet addresses, note) and stores the record.
    function recordsBase() { return String((window.VYRO_CONFIG || {}).recordsUrl || "").replace(/\/+$/, ""); }
    async function recApi(path, body) {
        const base = recordsBase(); if (!base) throw new Error("no-worker");
        const me = firebaseAuth.currentUser; if (!me) throw new Error("no-user");
        const token = await me.getIdToken();
        const ctl = typeof AbortController === "function" ? new AbortController() : null;
        const timer = ctl ? setTimeout(function () { ctl.abort(); }, 12000) : null;
        try {
            const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
            const j = await r.json().catch(function () { return {}; });
            if (!r.ok) { const e = new Error(j.error || ("http-" + r.status)); e.status = r.status; e.detail = j.detail; throw e; }
            return j;
        } finally { if (timer) clearTimeout(timer); }
    }
    // Fills in the private details of receipts/requests that the worker stored encrypted. Records saved the older way are left as they are.
    async function openRecords(col, list) {
        const need = list.filter(function (r) { return r && r.enc && r.id; });
        if (!need.length || !recordsBase()) return list;
        let opened = {};
        try {
            for (let i = 0; i < need.length; i += 50) {
                const j = await recApi("/open", { col: col, ids: need.slice(i, i + 50).map(function (r) { return r.id; }) });
                Object.assign(opened, j.records || {});
            }
        } catch (e) { console.warn("VYQIL: could not open encrypted records", e); }
        list.forEach(function (r) {
            const o = r && opened[r.id];
            if (o) { Object.assign(r, o); r.encChecked = !!o.checked; delete r.checked; }
            else if (r && r.enc) { r.fromUsername = r.fromUsername || ""; r.toUsername = r.toUsername || ""; r.locked = true; }
        });
        return list;
    }
    // Saves one receipt or request through the worker, falling back to the older plain way while that is still allowed.
    async function saveVia(col, record, legacy) {
        if (recordsBase()) {
            try { const c = Object.assign({}, record); await recApi("/save", { col: col, rec: c }); return { ok: true, encrypted: true }; }
            catch (e) { console.warn("VYQIL: encrypted save failed, trying the plain way", e); if (e && (e.status === 400 || e.status === 403) && e.message === "recipient-mismatch") throw e; }
        }
        return legacy();
    }

    // Resolves to { noteDropped } so the sender can be told if the note could not be saved.
    function saveRecord(record) {
        try {
            if (recordsBase()) {
                return saveVia("payments", record, function () { return saveRecordPlain(record); })
                    .then(function (r) { return r && r.encrypted ? { noteDropped: false } : r; })
                    .catch(function (e) { console.warn("VYQIL: could not save history", e); return { noteDropped: !!record.note }; });
            }
        } catch (e) { /* fall through to the plain way */ }
        return saveRecordPlain(record);
    }
    function saveRecordPlain(record) {
        try {
            const full = Object.assign({}, record, { createdAt: firebase.firestore.FieldValue.serverTimestamp() });
            return paymentsCol().doc(record.id).set(full).then(function () { return { noteDropped: false }; })
                .catch(function (e) {
                    // If the database rules do not know the newer fields yet, save the receipt without them.
                    if ((record.usdCents || record.note) && e && e.code === "permission-denied") {
                        const plain = Object.assign({}, full); delete plain.usdCents; delete plain.priceUsd; delete plain.note;
                        return paymentsCol().doc(record.id).set(plain).then(function () { return { noteDropped: !!record.note }; })
                            .catch(function (e2) { console.warn("VYQIL: could not save history", e2); return { noteDropped: !!record.note }; });
                    }
                    console.warn("VYQIL: could not save history", e);
                    return { noteDropped: !!record.note };
                });
        } catch (e) { console.warn("VYQIL: could not save history", e); return Promise.resolve({ noteDropped: !!record.note }); }
    }
    function updateRecordStatus(signature, status) {
        try { paymentsCol().doc(signature).update({ status: status }).catch(function (e) { console.warn("VYQIL: status update failed", e); }); }
        catch (e) { /* history is best-effort; the chain is the source of truth */ }
    }

    function millis(t) { return t && typeof t.toMillis === "function" ? t.toMillis() : Date.now(); }

    // Turns a stored receipt into what the screens need, from THIS user's point of view.
    function decorate(d, myUid) {
        const sent = d.fromUid === myUid;
        return Object.assign({}, d, {
            direction: sent ? "sent" : "received",
            type: sent ? "Sent" : "Received",
            counterparty: "@" + ((sent ? d.toUsername : d.fromUsername) || "unknown"),
            recipient: "@" + (d.toUsername || "unknown"),   // kept for older screens
            time: millis(d.createdAt)
        });
    }

    // Does this receipt match what really happened on chain? A recipient should not trust
    // a receipt just because someone wrote it: check the transfer itself.
    async function verifyReceived(rec) {
        try {
            // A receipt saved the older, plain way could have been written by the sender with ANY address. Only trust it if that address is one
            // this person receives on. (Receipts saved through the encrypted worker were checked against the directory when they were saved.)
            if (!rec.encChecked && !rec.locked && rec.recipientAddress) {
                const mine = (await COINS.loadReceive()) || {}, addrs = Object.keys(mine).map(function (k) { return mine[k]; }).filter(Boolean);
                if (addrs.length && addrs.indexOf(rec.recipientAddress) < 0) return "Unverified";
            }
            const asset = rec.asset || "USDC";
            const coin = COINS.get(asset) || COINS.get("USDC");
            const units = VYROTransfer.parseAmount(rec.amount, coin.decimals);
            const age = Date.now() - rec.time;

            if (asset === "ETH") {
                const tx = await ethRpc("eth_getTransactionByHash", [rec.id]);
                if (!tx) return age > 120000 ? "Unverified" : null;
                if (!units.ok || String(tx.to || "").toLowerCase() !== String(rec.recipientAddress || "").toLowerCase() || BigInt(tx.value) !== units.units) return "Unverified";
                const r = await ethRpc("eth_getTransactionReceipt", [rec.id]);
                if (!r) return null;
                return r.status === "0x1" ? "Confirmed" : "Failed";
            }

            const conn = getConnection();
            const tx = await conn.getParsedTransaction(rec.id, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
            if (!tx) return age > 120000 ? "Unverified" : null;   // not visible yet
            if (tx.meta && tx.meta.err) return "Failed";
            if (asset === "SOL") {
                const okSol = units.ok && tx.transaction.message.instructions.some(function (ix) {
                    const p = ix.parsed;
                    return p && p.type === "transfer" && p.info && p.info.destination === rec.recipientAddress &&
                        String(p.info.lamports) === units.units.toString();
                });
                return okSol ? "Confirmed" : "Unverified";
            }
            const w = window.solanaWeb3;
            const ata = VYROTransfer.deriveAta(new w.PublicKey(rec.recipientAddress), new w.PublicKey(SOL.usdcMint)).toBase58();
            const ok = units.ok && tx.transaction.message.instructions.some(function (ix) {
                const p = ix.parsed;
                return p && p.type === "transferChecked" && p.info &&
                    p.info.destination === ata &&
                    p.info.mint === SOL.usdcMint &&
                    p.info.tokenAmount && p.info.tokenAmount.amount === units.units.toString();
            });
            return ok ? "Confirmed" : "Unverified";
        } catch (e) { return null; }   // network trouble: leave the stored status alone
    }

    // Updates "Submitted" receipts from the chain, so a payment shows Confirmed even if the
    // sender closed the app before it finished.
    async function refreshStatuses(list, myUid) {
        const open = list.filter(function (r) { return r.status === "Submitted"; });
        const sol = open.filter(function (r) { return (r.asset || "USDC") !== "ETH"; });
        const eth = open.filter(function (r) { return r.asset === "ETH"; });
        if (sol.length) {
            try {
                const res = await getConnection().getSignatureStatuses(sol.map(function (r) { return r.id; }), { searchTransactionHistory: true });
                sol.forEach(function (r, i) {
                    const st = res.value[i];
                    if (!st) return;
                    const next = st.err ? "Failed" : (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") ? "Confirmed" : null;
                    if (!next) return;
                    r.status = next;
                    if (r.fromUid === myUid) updateRecordStatus(r.id, next);   // only the sender may write it back
                });
            } catch (e) { /* leave statuses as stored */ }
        }
        await Promise.all(eth.map(async function (r) {
            try {
                const rc = await ethRpc("eth_getTransactionReceipt", [r.id]);
                if (!rc) return;
                const next = rc.status === "0x1" ? "Confirmed" : "Failed";
                r.status = next;
                if (r.fromUid === myUid) updateRecordStatus(r.id, next);
            } catch (e) { /* leave status as stored */ }
        }));
    }

    async function loadHistory(maxN) {
        const me = firebaseAuth.currentUser;
        if (!me) return [];
        const want = Math.min(Math.max(Number(maxN) || 50, 50), 500);
        // Two simple queries (no composite index needed), merged and sorted here.
        const results = await Promise.all([
            paymentsCol().where("fromUid", "==", me.uid).limit(Math.max(100, want)).get(),
            paymentsCol().where("toUid", "==", me.uid).limit(Math.max(100, want)).get()
        ]);
        const byId = {};
        results.forEach(function (snap) { snap.docs.forEach(function (d) { byId[d.id] = Object.assign({ id: d.id }, d.data()); }); });
        const raw = Object.keys(byId).map(function (id) { return byId[id]; });
        await openRecords("payments", raw);
        const list = raw.map(function (r) { return decorate(r, me.uid); });
        list.sort(function (a, b) { return b.time - a.time; });
        const recent = list.slice(0, want);

        // The sender's own payments: update from the chain. Payments you RECEIVED are never trusted from the stored label
        // (the sender can write it); they show Confirmed only after this device checks the transfer itself on the chain.
        await refreshStatuses(recent.filter(function (r) { return r.direction === "sent"; }), me.uid);
        await Promise.all(recent.filter(function (r) { return r.direction === "received"; }).map(async function (r) {
            const v = await verifyReceived(r);
            if (v === "Unverified" || v === "Failed" || v === "Confirmed") r.status = v;
            else r.status = "Submitted";   // could not check yet: show as waiting, never as Confirmed
        }));
        return recent;
    }


    // ---------- refunds a business sent back for payments you made ----------
    // Looks up your business payments (by transaction ID) in the merchant service and returns {id: {refunded, items, businessName}}.
    async function loadBizRefunds(list) {
        const base = String((window.VYRO_CONFIG || {}).merchantUrl || "https://vyqil-merchant.dusterman225.workers.dev").replace(/\/+$/, "");
        const ids = (list || []).map(function (t) { return t.id; }).filter(function (x) { return /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(String(x || "")); }).slice(0, 20);
        if (!ids.length) return {};
        try {
            const j = await (await fetch(base + "/m/refunds?sigs=" + encodeURIComponent(ids.join(",")))).json();
            return (j && j.refunds) || {};
        } catch (e) { return {}; }
    }

    // ---------- live username search ----------
    // Partial match on the start of a username. Reads the name-only index, never the
    // directory itself, so verification words and addresses are not exposed by a search.
    async function searchUsernames(prefix) {
        const p = VYROTransfer.normalizeUsername(prefix);
        if (p.length < 2 || !/^[a-z0-9_]+$/.test(p)) return [];
        const me = (VYROWallet.getUsername && VYROWallet.getUsername()) || "";
        const snap = await firebaseDB.collection("usernameIndex")
            .orderBy(firebase.firestore.FieldPath.documentId())
            .startAt(p).endAt(p + "\uf8ff").limit(6).get();
        return snap.docs.map(function (d) { return d.id; }).filter(function (n) { return n !== me; });
    }

    // ---------- favorites (usernames saved for quick sending) ----------
    function favCol() { const me = firebaseAuth.currentUser; return firebaseDB.collection("users").doc(me.uid).collection("favorites"); }
    async function loadFavorites() {
        const snap = await favCol().limit(100).get();
        return snap.docs.map(function (d) { return d.id; }).sort();
    }
    async function addFavorite(raw) {
        const name = VYROTransfer.normalizeUsername(raw);
        if (!VYROTransfer.isValidUsername(name)) throw userError("Enter a VyqilPay username: 3 to 20 letters, numbers or underscores.");
        const me = (VYROWallet.getUsername && VYROWallet.getUsername()) || "";
        if (name === me) throw userError("That is your own username.");
        let exists = false;
        try { exists = (await firebaseDB.collection("usernames").doc(name).get()).exists; }
        catch (e) { throw userError("Could not check that username. Please try again."); }
        if (!exists) throw userError("No VyqilPay user has the username " + name + ". Check the spelling.");
        if ((await loadFavorites()).length >= 50) throw userError("You can save up to 50 favorites.");
        try { await favCol().doc(name).set({ username: name, createdAt: firebase.firestore.FieldValue.serverTimestamp() }); }
        catch (e) { console.error("VYQIL favorite error:", e); throw userError("Could not save the favorite. Please try again."); }
        return name;
    }
    async function removeFavorite(name) {
        try { await favCol().doc(VYROTransfer.normalizeUsername(name)).delete(); }
        catch (e) { throw userError("Could not remove the favorite. Please try again."); }
    }

    // ---------- payment requests ----------
    // A request is a document the requester writes and the payer can read. It moves no money:
    // the payer must still approve and sign a normal VYQIL payment in their own wallet.
    function requestsCol() { return firebaseDB.collection("requests"); }

    // Requests are typed in dollars. The coin amount is worked out from the live price now; the dollar amount is saved
    // so the person who pays is charged the same dollars at THEIR price when they pay.
    async function amountProblem(usdText, asset) {
        const coin = COINS.get(asset);
        if (!coin || !COINS.usable(asset)) return { error: asset + " requests are not available yet." };
        const usd = window.VYROPrice.parseUsd(usdText);
        if (!usd.ok) return { error: usd.error };
        if (usd.cents < window.VYROPrice.MIN_CENTS) return { error: "The minimum request is $1.00." };
        const px = await window.VYROPrice.usdPerCoin(asset);
        const units = window.VYROPrice.unitsFor(usd.cents, px.price, coin.decimals);
        if (units > VYROTransfer.parseAmount(coin.max, coin.decimals).units) return { error: "That is above the " + coin.max + " " + asset + " limit for one payment (about " + window.VYROPrice.fmtUsd(window.VYROPrice.usdOfUnits(VYROTransfer.parseAmount(coin.max, coin.decimals).units, px.price, coin.decimals)) + ")." };
        return { units: units, coin: coin, usdCents: usd.cents, price: px.price };
    }

    async function createRequest(rawUsername, usdText, asset, noteText) {
        asset = asset || "USDC";
        const me = firebaseAuth.currentUser;
        if (!me) throw userError("Please log in again.");
        const myName = VYROWallet.getUsername && VYROWallet.getUsername();
        if (!myName) throw userError("Your username is not loaded yet. Please try again.");
        const mine = await COINS.loadReceive();
        if (!mine || !mine[asset])
            throw userError("Turn on " + asset + " as a coin you receive first (Wallets → RECEIVES), so the money has somewhere to go.");

        const name = VYROTransfer.normalizeUsername(rawUsername);
        if (!VYROTransfer.isValidUsername(name)) throw userError("Enter a valid VYQIL username.");
        const ap = await amountProblem(usdText, asset);
        if (ap.error) throw userError(ap.error);

        let snap;
        try { snap = await firebaseDB.collection("usernames").doc(name).get(); }
        catch (e) { console.error("VYQIL request lookup error:", e); throw userError("Could not look up @" + name + ". Check your connection and try again."); }
        if (!snap.exists) throw userError("@" + name + " was not found on VYQIL.");
        const data = snap.data() || {};
        if (data.uid === me.uid) throw userError("You can't request money from yourself.");

        const doc = {
            fromUid: me.uid, fromUsername: myName,
            toUid: data.uid, toUsername: name,
            amount: VYROTransfer.formatUnits(ap.units, ap.coin.decimals),
            usdCents: ap.usdCents,
            asset: asset, network: ap.coin.network, status: "Pending",
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        const reqNote = String(noteText || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 140);
        if (reqNote) doc.note = reqNote;
        const ref = requestsCol().doc();
        if (recordsBase()) {
            try {
                await saveVia("requests", Object.assign({ id: ref.id }, doc, { createdAt: undefined }), function () { throw new Error("plain"); });
                return Object.assign({ id: ref.id }, doc);
            } catch (e) { if (e && e.message === "recipient-mismatch") throw userError("Could not send the request. Check the username and try again."); /* otherwise: the plain way below */ }
        }
        try { await ref.set(doc); }
        catch (e) {
            // If the database rules do not know the dollar field yet, send the request without it (it then stays a fixed coin amount).
            if (e && e.code === "permission-denied") {
                const plain = Object.assign({}, doc); delete plain.usdCents; delete plain.note;
                try { await ref.set(plain); return Object.assign({ id: ref.id }, plain); } catch (e2) { e = e2; }
            }
            console.error("VYQIL request save error:", e); throw userError("Could not send the request. Please try again.");
        }
        return Object.assign({ id: ref.id }, doc);
    }

    async function loadRequests() {
        const me = firebaseAuth.currentUser;
        if (!me) return [];
        const results = await Promise.all([
            requestsCol().where("fromUid", "==", me.uid).limit(50).get(),
            requestsCol().where("toUid", "==", me.uid).limit(50).get()
        ]);
        const byId = {};
        results.forEach(function (snap) { snap.docs.forEach(function (d) { byId[d.id] = Object.assign({ id: d.id }, d.data()); }); });
        await openRecords("requests", Object.keys(byId).map(function (k) { return byId[k]; }));
        // Business requests sent to this username (kept apart from person-to-person requests).
        let invites = [];
        let bizError = "";
        try {
            const snap = await firebaseDB.collection("bizInvites").where("toUid", "==", me.uid).limit(50).get();
            invites = snap.docs.map(function (d) { return Object.assign({ id: d.id, kind: "biz" }, d.data()); });
            const base = String((window.VYRO_CONFIG || {}).merchantUrl || "").replace(/\/+$/, "");
            await Promise.all(invites.map(async function (r) {
                if (r.status !== "Pending" || !base) return;
                try {
                    const j = await (await fetch(base + "/m/r?id=" + encodeURIComponent(r.requestId))).json();
                    const q = j && j.request;
                    // The business service is the truth. A request that it does not know is not a real business request, so it is not shown.
                    // The business name, handle and amount shown come from the business service too, never from the invite, which anyone could have typed.
                    if (!q) { if (j && j.error === "not-found") r._drop = true; return; }
                    if (q.handle) r.fromHandle = q.handle;
                    if (q.businessName) r.fromName = q.businessName;
                    if (typeof q.usdCents === "number") r.usdCents = q.usdCents;
                    if (q.paid) r.status = "Paid"; else if (q.status === "cancelled") r.status = "Cancelled"; else if (q.status === "expired" || Date.now() > q.expiresAt) r.status = "Expired";
                } catch (e) { /* leave Pending */ }
            }));
            invites = invites.filter(function (r) { return !r._drop; });
        } catch (e) { console.warn("VYQIL: could not load business requests", e); bizError = (e && (e.code || e.message)) || "unknown"; }
        invites.forEach(function (r) {
            byId["biz_" + r.id] = Object.assign({}, r, { fromUsername: r.fromHandle, businessName: r.fromName, amount: "", asset: "USDC" });
        });
        const out = Object.keys(byId).map(function (id) {
            const r = byId[id];
            const incoming = r.toUid === me.uid;
            return Object.assign({}, r, {
                direction: incoming ? "incoming" : "outgoing",
                counterparty: "@" + ((incoming ? r.fromUsername : r.toUsername) || "unknown"),
                time: millis(r.createdAt)
            });
        }).sort(function (a, b) { return b.time - a.time; });
        out.bizError = bizError;
        window.__bizInviteError = bizError;
        return out;
    }

    // Lightweight: recent payments sent TO me that carry a message (for the home "New Transaction with Message" button).
    async function loadMessages() {
        const me = firebaseAuth.currentUser;
        if (!me) return [];
        const snap = await firebaseDB.collection("payments").where("toUid", "==", me.uid).limit(30).get();
        const out = [];
        const rawM = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
        await openRecords("payments", rawM);
        rawM.forEach(function (r) {
            const d = { id: r.id };
            if (!r.note) return;
            let rec = r;
            try { if (typeof decorate === "function") rec = decorate(r, me.uid) || r; } catch (e) { rec = r; }
            rec.id = rec.id || d.id;
            rec._t = millis(r.createdAt);
            out.push(rec);
        });
        return out.sort(function (a, b) { return b._t - a._t; });
    }

    // Payer declines (status Declined) or requester withdraws (status Cancelled).
    async function respondToRequest(id, status) {
        try { await requestsCol().doc(id).update({ status: status }); }
        catch (e) { console.error("VYQIL request update error:", e); throw userError("Could not update the request. Please try again."); }
    }

    async function respondToInvite(id, status) {
        try { await firebaseDB.collection("bizInvites").doc(id).update({ status: status }); }
        catch (e) { console.error("VYQIL invite update error:", e); throw userError("Could not update the request. Please try again."); }
    }

    function markRequestPaid(id, signature) {
        try { requestsCol().doc(id).update({ status: "Paid", paymentId: signature }).catch(function (e) { console.warn("VYQIL: could not mark request paid", e); }); }
        catch (e) { /* the payment itself is on chain; the request status is a convenience */ }
    }

    // Right before signing: the request must still be open, addressed to this user, and unchanged.
    async function checkRequest(p) {
        if (!p.requestId) return;
        let snap;
        try { snap = await requestsCol().doc(p.requestId).get(); }
        catch (e) { throw userError("Could not check this request. Please try again."); }
        const r = snap.exists ? Object.assign({ id: snap.id }, snap.data()) : null;
        if (r) await openRecords("requests", [r]);
        const me = firebaseAuth.currentUser;
        if (!r || !me || r.toUid !== me.uid) throw userError("This request is no longer available.");
        if (r.status !== "Pending") throw userError("This request was already " + String(r.status).toLowerCase() + ".");
        const sameAmount = r.usdCents ? Number(p.usdCents) === Number(r.usdCents) : String(p.amount) === r.amount;
        if (VYROTransfer.normalizeUsername(p.recipient) !== r.fromUsername || !sameAmount || assetOf(p) !== (r.asset || "USDC"))
            throw userError("This request has changed. Please open it again.");
    }

    // ---------- balances (what the home screen shows) ----------
    // Reads the wallet's USDC and SOL (and ETH when the wallet shared an Ethereum account) from the chain.
    // address: the wallet's Solana account (or null); evmAddress: its Ethereum account (or null).
    // Balances are remembered for 30 seconds (and two screens asking at once share one lookup), and forgotten right after a
    // payment, so the balance is read when the app opens and after a payment, not over and over. Fewer lookups = lower network costs.
    const BAL_TTL = 30000, balCache = new Map();
    function invalidateBalances() { balCache.clear(); }
    function getBalances(address, evmAddress) {
        const key = String(address || "") + "|" + String(evmAddress || ""), hit = balCache.get(key), now = Date.now();
        if (hit && now - hit.at < BAL_TTL) return hit.p;
        const p = readBalances(address, evmAddress);
        const entry = { at: now, p: p }; balCache.set(key, entry);
        p.catch(function () { if (balCache.get(key) === entry) balCache.delete(key); });   // a failed read is never remembered
        return p;
    }
    async function readBalances(address, evmAddress) {
        const out = { usdc: null, sol: null, eth: null };
        if (address) {
            const conn = getConnection();
            const w = window.solanaWeb3;
            const owner = new w.PublicKey(address);
            const ata = VYROTransfer.deriveAta(owner, new w.PublicKey(SOL.usdcMint));
            let usdcUnits = 0n;
            try {
                const b = await conn.getTokenAccountBalance(ata, "confirmed");
                usdcUnits = BigInt(b.value.amount);
            } catch (e) {
                // No USDC account yet means a balance of zero. Anything else is a real error.
                if (!/could not find account/i.test(String(e && e.message))) throw e;
            }
            const lamports = await conn.getBalance(owner, "confirmed");
            out.usdc = VYROTransfer.formatUnits(usdcUnits, SOL.usdcDecimals);
            out.sol = lamports / 1e9;
        }
        if (evmAddress && COINS.enabled("ETH")) {
            try { out.eth = Number(BigInt(await ethRpc("eth_getBalance", [evmAddress, "latest"])) / 1000000000000n) / 1e6; }
            catch (e) { out.eth = null; }
        }
        return out;
    }

    function explorerUrl(id, asset) { return COINS.explorerTxUrl(asset || "USDC", id); }

    window.VYROPayments = {
        version: "2026-10-30-usd1",   // app.js compares this to spot a stale copy on the site
        feeConfigured: !!(FEE.bps && FEE.treasuryAddress),
        minAmount: minAmountText,
        setPendingPayment, getPendingPayment, clearPendingPayment,
        validatePayment, validateWallet, resolveRecipient,
        quote, submit, loadHistory, getBalances, invalidateBalances, explorerUrl,
        searchUsernames, createRequest, loadRequests, respondToInvite, loadFavorites, addFavorite, removeFavorite, loadBizRefunds, loadMessages, respondToRequest
    };
})();
