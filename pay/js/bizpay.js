// =========================================================
// VYQIL — PAY A BUSINESS (scan a Vyqil Business invoice QR)
// =========================================================
// The business's QR says how much the customer pays in total. This app splits it in ONE transaction:
//   98% to the business wallet, 2% to VYQIL's own fee wallet (taken from js/config.js, never from the QR).
// A one-time "reference" key from the QR is added to the payment so the business can find it on chain.
// No extra sender fee is added on these payments: the business pays the 2%.
// VYQIL never holds funds or keys. The user's own wallet shows and signs the payment.
(function () {
    "use strict";

    const CFG = window.VYRO_CONFIG || {};
    const SOL = CFG.solana || {};
    const COINS = window.VYROCoins;
    const T = window.VYROTransfer;
    const BIZ_FEE_BPS = 200;            // 2%, paid by the business out of the payment (must match js/transfer.js and the payments worker)
    const $ = function (id) { return document.getElementById(id); };

    const BIZ_MIN = "0.50";   // smallest payment to a business, in dollars (matches the merchant service)
    let curReq = null, curNote = "", conn = null, pending = null, stream = null, timer = null, busy = false, jsqrLoading = null;

    function getConn() {
        if (!window.solanaWeb3) throw new Error("Solana library failed to load. Check your connection and reload.");
        if (!conn) conn = new solanaWeb3.Connection(SOL.rpcUrl, "confirmed");
        return conn;
    }
    function bad(message) { return { ok: false, error: message }; }
    function clean(s, n) { return String(s || "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, n || 60); }
    function short(a) { return a ? a.slice(0, 6) + "..." + a.slice(-4) : ""; }
    function walletFeeHint(msg) {
        return /\bsol\b|network fee|gas|fee payer|insufficient (funds|balance)/i.test(String(msg || ""))
            ? msg + " (Vyqil pays the network fee for this payment. This message came from your wallet app, which checks your SOL balance anyway. Try Phantom or Solflare, or put about $0.50 of SOL in this wallet.)"
            : msg;
    }
    function userError(m) { const e = new Error(m); e.userFacing = true; return e; }

    // ---------- read and check the QR text ----------
    function parseCode(text) {
        text = String(text || "").trim();
        if (!/^vyro:\/\/pay\?/i.test(text)) return bad("This is not a Vyqil Business payment code.");
        let q;
        try { q = new URLSearchParams(text.slice(text.indexOf("?") + 1)); } catch (e) { return bad("This payment code could not be read."); }
        if (q.get("v") !== "1") return bad("This payment code is from a newer version. Please update VYQIL.");
        if (q.get("net") !== "mainnet") return bad("This is a TEST payment code (test network). VYQIL pays on Solana mainnet only, so nothing was paid. Ask the business to switch to live payments.");
        const coin = String(q.get("coin") || "").toUpperCase();
        if (coin !== "USDC") return bad("Vyqil pays in USDC on Solana only. This payment code uses a different coin.");
        if (!COINS || !COINS.usable(coin)) return bad(coin + " payments are not set up in this app yet.");
        const to = q.get("to") || "", ref = q.get("ref") || "";
        if (!T.isValidSolanaAddress(to)) return bad("The business wallet in this code is not valid.");
        if (!T.isValidSolanaAddress(ref)) return bad("This payment code is damaged (bad reference).");
        const dec = coin === "USDC" ? (SOL.usdcDecimals || 6) : 9;
        if (parseInt(q.get("dec"), 10) !== dec) return bad("This payment code has the wrong number format.");
        const amt = q.get("amt") || "";
        if (!/^\d{1,18}$/.test(amt) || BigInt(amt) <= 0n) return bad("The amount in this code is not valid.");
        const units = BigInt(amt);
        if (coin === "USDC" && q.get("mint") !== SOL.usdcMint) return bad("This code asks for a different token than USDC.");
        const c = COINS.get(coin);
        if (units < T.parseAmount(BIZ_MIN, c.decimals).units) return bad("The minimum payment is " + BIZ_MIN + " " + coin + ".");
        if (units > T.parseAmount(c.max, c.decimals).units) return bad("This is above the " + c.max + " " + coin + " per-payment limit in VYQIL.");
        const usd = parseInt(q.get("usd"), 10);
        if (coin === "USDC" && Number.isFinite(usd) && BigInt(usd) * 10000n !== units) return bad("The dollar amount and the USDC amount in this code do not match. Do not pay it.");
        return { ok: true, d: { coin: coin, to: to, ref: ref, units: units, dec: dec, inv: clean(q.get("inv"), 30), biz: clean(q.get("biz"), 60) || "Business", usd: Number.isFinite(usd) ? usd : null } };
    }

    function split(d) {
        const fee = T.feeUnits(d.units, BIZ_FEE_BPS);
        return { fee: fee, biz: d.units - fee };
    }

    // ---------- build the unsigned payment ----------
    async function build(d, sender) {
        const treasury = COINS.feeAddress(d.coin);
        if (!treasury) throw userError("Setup problem: no VYQIL fee address for " + d.coin + " in js/config.js.");
        if (sender === treasury) throw userError("This wallet is VYQIL's own fee wallet. Pick a different wallet to pay with.");
        if (d.to === treasury) throw userError("This payment code is not valid (it pays VYQIL's fee wallet).");
        if (d.to === sender) throw userError("You can't pay your own wallet.");
        let built;
        try {
            const q = await window.VYROSponsor.quote(d.to);
            built = await T.buildSponsoredUsdc({ config: SOL, connection: getConn(), sender: sender, recipient: d.to, units: d.units, mode: d.mode === "person" ? "person" : "biz",
                feeRecipient: treasury, gasWallet: q.gasWallet, newAccount: q.newAccount, startupUnits: q.startupUnits, reference: d.ref });
        } catch (e) {
            if (e.code && !/^INSUFFICIENT/.test(e.code) && e.code !== "network" && e.message) throw userError(e.message);
            if (e.code === "INSUFFICIENT_USDC" || e.code === "INSUFFICIENT_SOL") throw userError(e.message);
            console.error("VYQIL biz build error:", e);
            throw userError("Could not reach the Solana network. Please try again in a moment.");
        }
        // The customer must be charged exactly what the code says, no more. (A refund is the other way round: the customer must RECEIVE the full amount.)
        if (d.mode === "person" ? built.receiveUnits !== d.units : built.totalUnits !== d.units) throw userError("Internal check failed: the amount did not match. Nothing was sent.");
        return built;
    }

    function checkBuild() {
        if (!T || !T.supportsReference) return "Setup problem: js/transfer.js on your site is an old version. Replace it with the latest file, wait a minute, then reload.";
        if (!window.VYROWallet || !COINS) return "Payment system is unavailable.";
        return null;
    }

    function activeWalletFor(coin) {
        if (!VYROWallet.isConnected()) throw userError("Connect a wallet first (Wallets), then scan again.");
        const w = VYROWallet.getActiveWallet();
        if (!w || !w.address) throw userError("Pick the wallet you want to pay with in Wallets, then scan again.");
        if (!COINS.walletCan(w, coin)) throw userError("This wallet can't send " + coin + ". Pick another wallet.");
        return w;
    }

    // ---------- views ----------
    function view(name) {
        ["scan", "confirm", "done"].forEach(function (v) { const el = $("bizpay-" + v); if (el) el.hidden = v !== name; });
        if (name !== "scan") stopScan();
    }
    function say(id, t, isErr) { const el = $(id); if (el) { el.textContent = t || ""; el.classList.toggle("bizpay-err", !!isErr); } }

    // A business is paid only through a request that the business made (its QR, its link or a request sent to your username).
    // Hand-made payment codes are refused, so no one can send money to a business wallet from here without the business asking.
    async function routeText(text) {
        text = String(text || "").trim();
        if (/^https?:\/\//i.test(text)) {
            try {
                const u = new URL(text), id = u.searchParams.get("pay");
                if (u.origin === location.origin && id) { stopScan(); await payRequest(id); return true; }
                if (u.origin === location.origin && /pay\.html$/.test(u.pathname) && u.searchParams.get("m")) { location.href = u.href; return true; }
            } catch (e) { /* fall through */ }
            say("bizpay-scan-msg", "This is not a VyqilPay business code.", true); return false;
        }
        say("bizpay-scan-msg", "VyqilPay only pays a business when the business asks. Scan the business's VyqilPay QR, open its payment link, or pay a request it sent you.", true);
        return false;
    }

    async function handleText(text) {
        const r = parseCode(text);
        if (!r.ok) { say("bizpay-scan-msg", r.error, true); return false; }
        const probe = checkBuild();
        if (probe) { say("bizpay-scan-msg", probe, true); return false; }
        stopScan();
        say("bizpay-scan-msg", "Checking...", false);
        try {
            const wallet = activeWalletFor(r.d.coin);
            const built = await build(r.d, wallet.address);
            pending = { d: r.d, wallet: wallet, built: built, at: Date.now() };
            const dec = r.d.dec, coin = r.d.coin;
            $("bizpay-biz").textContent = r.d.biz + (curReq ? "  \u2713 VERIFIED BUSINESS" : "");
            $("bizpay-inv").textContent = r.d.inv || "-";
            $("bizpay-amount").textContent = T.formatUnits(r.d.units, dec) + " " + coin + (r.d.usd != null ? "  (about $" + (r.d.usd / 100).toFixed(2) + ")" : "");
            $("bizpay-to").textContent = short(r.d.to);
            $("bizpay-wallet").textContent = (wallet.provider || wallet.type || "Wallet") + " - " + short(wallet.address);
            $("bizpay-note").textContent = "You pay " + T.formatUnits(r.d.units, dec) + " " + coin + " in total. There is no network fee for you. " +
                "The 2% Vyqil fee (" + T.formatUnits(built.feeUnits, dec) + " " + coin + ") is paid by the business out of this payment.";
            say("bizpay-confirm-msg", "", false);
            view("confirm");
        } catch (e) {
            console.error("VYQIL biz check failed:", e);
            view("scan");
            say("bizpay-scan-msg", e.userFacing ? e.message : "Unable to prepare this payment. Please try again.", true);
        }
        return true;
    }

    async function pay() {
        if (busy || !pending) return;
        busy = true;
        const btn = $("bizpay-pay-btn"), label = btn.textContent;
        btn.disabled = true;
        const stage = function (t) { btn.textContent = t.toUpperCase(); };
        try {
            const d = pending.d, wallet = pending.wallet, sender = wallet.address;
            stage("Preparing...");
            let built;
            if (pending.built && Date.now() - pending.at < 5 * 60000) {   // already built when the code was scanned: just refresh the blockhash so the wallet request goes out at once
                built = pending.built;
                const latest = await getConn().getLatestBlockhash("confirmed");
                built.transaction.recentBlockhash = latest.blockhash; built.lastValidBlockHeight = latest.lastValidBlockHeight;
            } else built = await build(d, sender);
            stage("Approve in your wallet...");
            let result;
            VYROSponsor.setMode(d.mode === "person" ? "person" : "biz"); try { result = await VYROWallet.requestSignature(built.transaction, sender, { signOnly: true, rebuild: async function () { built = await build(d, sender); return built.transaction; } }); }
            catch (e) {
                if (VYROWallet.isUserRejection(e)) throw userError("You declined the request in your wallet. No payment was made.");
                throw userError(walletFeeHint(e.message || "Your wallet could not sign this payment."));
            }
            let id;
            stage("Submitting...");
            try { id = (await window.VYROSponsor.send(result.signedRaw, d.mode === "person" ? "person" : "biz", d.to)).signature; }
            catch (e) { console.error("VYQIL biz send error:", e); throw userError(e.message || "Vyqil could not send this payment. No funds were moved."); }
            if (d.refundId) reportRefund(d.refundId, id); else { saveRecord(d, id, sender); reportRequest(id); }
            stage("Confirming...");
            const final = await waitForConfirmation(id, built.lastValidBlockHeight);
            try { if (window.VYROPayments && VYROPayments.invalidateBalances) VYROPayments.invalidateBalances(); } catch (e) { /* optional */ }
            const dec = d.dec;
            const done = $("bizpay-done-text");
            if (final === "Failed") {
                done.textContent = "The payment failed on Solana. No " + d.coin + " was moved.";
            } else if (d.refundId) {
                done.textContent = "Refund of " + T.formatUnits(d.units, dec) + " " + d.coin + " sent to the customer. " + (final === "Confirmed" ? "Confirmed on Solana. The refund shows as sent in your business page." : "Submitted. It is still confirming; your business page updates when it finishes.");
            } else {
                done.textContent = T.formatUnits(d.units, dec) + " " + d.coin + " paid to " + d.biz + (d.inv ? " (invoice " + d.inv + ")" : "") + ". " +
                    (curNote ? "\u201C" + curNote + "\u201D " : "") +
                    (final === "Confirmed" ? "Confirmed on Solana. The business's invoice updates by itself." : "Submitted. It is still confirming; the business's invoice updates once it finishes.");
            }
            const link = $("bizpay-done-link");
            link.href = COINS.explorerTxUrl(d.coin, id); link.hidden = false;
            pending = null;
            view("done");
        } catch (e) {
            console.error("VYQIL biz payment failed:", e);
            say("bizpay-confirm-msg", e.userFacing ? e.message : "Your payment could not be completed. If your wallet shows a pending transaction, check it there before retrying.", true);
        } finally {
            busy = false; btn.disabled = false; btn.textContent = label;
        }
    }

    async function waitForConfirmation(signature, lastValidBlockHeight) {
        const c = getConn(), deadline = Date.now() + 75000;
        while (Date.now() < deadline) {
            try {
                const res = await c.getSignatureStatuses([signature], { searchTransactionHistory: false });
                const st = res && res.value && res.value[0];
                if (st) {
                    if (st.err) return "Failed";
                    if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized") return "Confirmed";
                }
                if (lastValidBlockHeight && !st && (await c.getBlockHeight("confirmed")) > lastValidBlockHeight) return "Failed";
            } catch (e) { /* transient: keep polling */ }
            await new Promise(function (r) { setTimeout(r, 2000); });
        }
        return "Submitted";
    }

    // Best-effort receipt in the sender's own history. The blockchain stays the source of truth.
    function saveRecord(d, id, sender) {
        try {
            const me = firebaseAuth.currentUser;
            if (!me) return;
            const rec = {
                id: id, fromUid: me.uid, fromUsername: (VYROWallet.getUsername && VYROWallet.getUsername()) || "",
                toUid: "", toUsername: d.biz, fromWallet: sender, recipientAddress: d.to,
                amount: T.formatUnits(d.units, d.dec), asset: d.coin, network: COINS.get(d.coin).network,
                status: "Submitted", type: "Send", businessPayment: true, invoice: d.inv
            };
            const plain = function () {
                return firebaseDB.collection("payments").doc(id).set(Object.assign({}, rec, { createdAt: firebase.firestore.FieldValue.serverTimestamp() }));
            };
            // Saved through the encrypted worker when it is set up; the older plain way only if the worker cannot be reached.
            const base = String((window.VYRO_CONFIG || {}).recordsUrl || "").replace(/\/+$/, "");
            const viaWorker = base ? me.getIdToken().then(function (tok) {
                return fetch(base + "/save", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + tok }, body: JSON.stringify({ col: "payments", rec: rec }) })
                    .then(function (r) { if (!r.ok) throw new Error("worker-" + r.status); });
            }) : Promise.reject(new Error("no-worker"));
            viaWorker.catch(function () { return plain(); }).catch(function (e) { console.warn("VYQIL: could not save history", e); });
        } catch (e) { console.warn("VYQIL: could not save history", e); }
    }

    // ---------- camera scanning ----------
    function loadJsQr() {
        if (window.jsQR) return Promise.resolve();
        if (jsqrLoading) return jsqrLoading;
        jsqrLoading = new Promise(function (res, rej) {
            const s = document.createElement("script");
            s.src = "https://unpkg.com/jsqr@1.4.0/dist/jsQR.js"; s.integrity = "sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx"; s.crossOrigin = "anonymous";
            s.onload = res; s.onerror = function () { rej(new Error("scanner library failed to load")); };
            document.head.appendChild(s);
        });
        return jsqrLoading;
    }

    function stopScan() {
        if (timer) { clearInterval(timer); timer = null; }
        if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
        const v = $("bizpay-video"); if (v) { v.srcObject = null; v.hidden = true; }
        const b = $("bizpay-cam-btn"); if (b) b.hidden = false;
    }

    async function startScan() {
        say("bizpay-scan-msg", "", false);
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            say("bizpay-scan-msg", "The camera isn't available here. Paste the payment link below instead.", true); return;
        }
        try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        } catch (e) {
            say("bizpay-scan-msg", "Camera permission was denied or isn't available. Paste the payment link below instead.", true); return;
        }
        const video = $("bizpay-video");
        video.srcObject = stream; video.hidden = false; $("bizpay-cam-btn").hidden = true;
        try { await video.play(); } catch (e) { /* user gesture already given */ }
        let detector = null;
        if ("BarcodeDetector" in window) { try { detector = new BarcodeDetector({ formats: ["qr_code"] }); } catch (e) { detector = null; } }
        if (!detector) {
            try { await loadJsQr(); } catch (e) { stopScan(); say("bizpay-scan-msg", "Could not start the scanner. Paste the payment link below instead.", true); return; }
        }
        const canvas = document.createElement("canvas"), ctx2 = canvas.getContext("2d", { willReadFrequently: true });
        let working = false;
        timer = setInterval(async function () {
            if (working || !video.videoWidth) return;
            working = true;
            try {
                let text = null;
                if (detector) {
                    const codes = await detector.detect(video);
                    if (codes && codes.length) text = codes[0].rawValue;
                } else {
                    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
                    ctx2.drawImage(video, 0, 0, canvas.width, canvas.height);
                    const img = ctx2.getImageData(0, 0, canvas.width, canvas.height);
                    const code = window.jsQR(img.data, img.width, img.height);
                    if (code && code.data) text = code.data;
                }
                if (text && (/^vyro:\/\//i.test(text) || /^https?:\/\//i.test(text))) await routeText(text);
            } catch (e) { /* keep scanning */ }
            working = false;
        }, 350);
    }

    // ---------- payment requests from VyqilPay merchants (link or QR with ?pay=ID) ----------
    function merchantBase() { return String(CFG.merchantUrl || "https://vyqil-merchant.dusterman225.workers.dev").replace(/\/+$/, ""); }
    // The link holds only a random ID. Amount, business and wallet come from the merchant service, then pass through the same
    // checks as a scanned code (parseCode) and the same wallet approval as always.
    async function payRequest(id) {
        id = String(id || "").replace(/[^a-f0-9]/gi, "").slice(0, 40);
        if (!id) return;
        open(); say("bizpay-scan-msg", "Loading payment request...", false);
        let r;
        try { const res = await fetch(merchantBase() + "/m/r?id=" + id); r = await res.json(); if (!res.ok || !r.ok) throw new Error(r.detail || "This payment request was not found."); }
        catch (e) { say("bizpay-scan-msg", (e && e.message) || "Could not load this payment request.", true); return; }
        const q = r.request;
        if (q.status !== "open") { say("bizpay-scan-msg", q.paid || q.status === "confirmed" || q.status === "finalized" ? "This request has already been paid." : q.status === "expired" || Date.now() > q.expiresAt ? "This payment request has expired. Ask the business for a new one." : "This payment request is no longer open (" + q.status + ").", true); return; }
        if (Date.now() > q.expiresAt) { say("bizpay-scan-msg", "This payment request has expired. Ask the business for a new one.", true); return; }
        curReq = id; curNote = String(q.note || "").slice(0, 140);
        const text = "vyro://pay?v=1&net=mainnet&coin=USDC&to=" + encodeURIComponent(q.wallet) + "&ref=" + encodeURIComponent(q.ref) + "&amt=" + encodeURIComponent(q.units) +
            "&dec=6&mint=" + encodeURIComponent(SOL.usdcMint) + "&usd=" + encodeURIComponent(q.usdCents) + "&inv=" + encodeURIComponent(q.invoice || "") + "&biz=" + encodeURIComponent(q.businessName || "Business");
        await handleText(text);
    }
    // ---------- refunds: the business wallet sends USDC back to the customer, like a normal VyqilPay transfer ----------
    // Normal transfer rules: VyqilPay pays the network fee, and 1% is added on top (paid by the business wallet). The customer receives the full amount.
    async function payRefund(id) {
        id = String(id || "").replace(/[^a-f0-9]/gi, "").slice(0, 40);
        if (!id) return;
        open(); say("bizpay-scan-msg", "Loading refund...", false);
        let rf;
        try { const res = await fetch(merchantBase() + "/m/refund/get?id=" + id), j = await res.json(); if (!res.ok || !j.ok) throw new Error(j.detail || "This refund was not found."); rf = j.refund; }
        catch (e) { say("bizpay-scan-msg", (e && e.message) || "Could not load this refund.", true); return; }
        if (rf.status !== "open") { say("bizpay-scan-msg", rf.status === "sent" ? "This refund has already been sent." : "This refund was cancelled.", true); return; }
        const probe = checkBuild(); if (probe) { say("bizpay-scan-msg", probe, true); return; }
        say("bizpay-scan-msg", "Checking...", false);
        try {
            const wallet = activeWalletFor("USDC");
            if (wallet.address !== rf.from) throw userError("This refund must be sent from your business wallet (" + short(rf.from) + "). Connect that wallet in Wallets, make it the active wallet, then open this refund again.");
            const d = { coin: "USDC", mode: "person", to: rf.to, ref: "", units: BigInt(rf.units), dec: 6, inv: rf.invoice || "", biz: "Refund to customer", usd: null, refundId: id };
            const built = await build(d, wallet.address);
            pending = { d: d, wallet: wallet, built: built, at: Date.now() };
            $("bizpay-biz").textContent = "REFUND TO CUSTOMER";
            $("bizpay-inv").textContent = rf.invoice ? "Sale " + rf.invoice : "-";
            $("bizpay-amount").textContent = T.formatUnits(d.units, 6) + " USDC refund";
            $("bizpay-to").textContent = short(rf.to);
            $("bizpay-wallet").textContent = (wallet.provider || wallet.type || "Wallet") + " - " + short(wallet.address);
            $("bizpay-note").textContent = "The customer receives the full " + T.formatUnits(d.units, 6) + " USDC. A 1% Vyqil fee (" + T.formatUnits(built.feeUnits, 6) + " USDC) is added to cover the network fee, so " + T.formatUnits(built.totalUnits, 6) + " USDC leaves your wallet in total.";
            say("bizpay-confirm-msg", "", false);
            view("confirm");
        } catch (e) {
            console.error("VYQIL refund check failed:", e);
            view("scan");
            say("bizpay-scan-msg", e.userFacing ? e.message : "Unable to prepare this refund. Please try again.", true);
        }
    }
    function reportRefund(id, signature) {
        try { fetch(merchantBase() + "/m/refund/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id, signature: signature }) }).catch(function () { /* the business page also checks */ }); } catch (e) { /* hint only */ }
    }
    // Tells the merchant service which transaction was sent. It is only a hint: the service checks the chain itself before anything is marked paid.
    function reportRequest(signature) {
        if (!curReq) return;
        const id = curReq; curReq = null;
        try { fetch(merchantBase() + "/m/r/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: id, signature: signature }) }).catch(function () { /* the merchant service also finds the payment by its reference */ }); } catch (e) { /* optional */ }
    }
    function checkLink() {
        let id = null, rid = null;
        try { const u = new URL(location.href); rid = u.searchParams.get("refund"); if (rid) { u.searchParams.delete("refund"); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash); try { sessionStorage.setItem("vyro:refundreq", rid); } catch (e) { /* ignore */ } } } catch (e) { /* ignore */ }
        if (!rid) { try { rid = sessionStorage.getItem("vyro:refundreq"); } catch (e) { /* ignore */ } }
        if (rid) {
            const goR = function () { try { sessionStorage.removeItem("vyro:refundreq"); } catch (e) { /* ignore */ } setTimeout(function () { payRefund(rid); }, 800); };
            if (typeof firebaseAuth !== "undefined" && firebaseAuth.onAuthStateChanged) { let doneR = false; firebaseAuth.onAuthStateChanged(function (u) { if (u && !doneR) { doneR = true; goR(); } }); }
            return;
        }
        try { const u = new URL(location.href); id = u.searchParams.get("pay"); if (id) { u.searchParams.delete("pay"); history.replaceState(null, "", u.pathname + (u.search || "") + u.hash); } } catch (e) { /* ignore */ }
        if (!id) { try { id = sessionStorage.getItem("vyro:payreq"); } catch (e) { /* ignore */ } } else { try { sessionStorage.setItem("vyro:payreq", id); } catch (e) { /* ignore */ } }
        if (!id) return;
        // wait until the person is signed in (the home screen is up), then open the request
        const go = function () { try { sessionStorage.removeItem("vyro:payreq"); } catch (e) { /* ignore */ } setTimeout(function () { payRequest(id); }, 500); };
        if (typeof firebaseAuth !== "undefined" && firebaseAuth.onAuthStateChanged) { let done = false; firebaseAuth.onAuthStateChanged(function (u) { if (u && !done) { done = true; go(); } }); }
    }

    // ---------- wiring ----------
    function open() {
        pending = null; $("bizpay-paste").value = ""; say("bizpay-scan-msg", "", false);
        $("bizpay-done-link").hidden = true;
        view("scan");
        window.showScreen($("bizpay-screen"));
    }
    function init() {
        const go = function () { stopScan(); window.showScreen($("home-screen")); };
        const homeBtn = $("home-scan-btn"); if (homeBtn) homeBtn.addEventListener("click", open);
        ["bizpay-back-btn", "bizpay-logo-btn", "bizpay-cancel-btn", "bizpay-done-btn"].forEach(function (id) { const b = $(id); if (b) b.addEventListener("click", go); });
        const cam = $("bizpay-cam-btn"); if (cam) cam.addEventListener("click", startScan);
        const use = $("bizpay-paste-btn"); if (use) use.addEventListener("click", function () { routeText($("bizpay-paste").value); });
        const payBtn = $("bizpay-pay-btn"); if (payBtn) payBtn.addEventListener("click", pay);
        checkLink();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

    window.VYROBizPay = { version: "2026-12-06-r2", parseCode: parseCode, split: split, open: open, payRequest: payRequest, payRefund: payRefund };
})();
