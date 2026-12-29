
// =========================================================
// VYQIL — SCREEN NAVIGATION
// =========================================================

const welcomeScreen = document.getElementById(
    "welcome-screen"
);

const createAccountScreen = document.getElementById(
    "create-account-screen"
);

const loginScreen = document.getElementById(
    "login-screen"
);

const emailVerificationScreen = document.getElementById(
    "email-verification-screen"
);

const twoFactorScreen = document.getElementById(
    "two-factor-screen"
);

const twoFactorCodeScreen = document.getElementById(
    "two-factor-code-screen"
);

const homeScreen = document.getElementById(
    "home-screen"
);

const sendScreen = document.getElementById(
    "send-screen"
);

const confirmPaymentScreen = document.getElementById(
    "confirm-payment-screen"
);

const receiveScreen = document.getElementById(
    "receive-screen"
);

// =========================================================
// VYQIL — ADDITIONAL SCREEN REFERENCES
// =========================================================

const transactionHistoryScreen =
    document.getElementById(
        "transaction-history-screen"
    );

const transactionDetailsScreen =
    document.getElementById(
        "transaction-details-screen"
    );

const changeEmailScreen =
    document.getElementById(
        "change-email-screen"
    );

const changePasswordScreen =
    document.getElementById(
        "change-password-screen"
    );

const changeVerificationWordScreen =
    document.getElementById(
        "change-verification-word-screen"
    );

const deleteAccountScreen =
    document.getElementById(
        "delete-account-screen"
    );

const connectWalletScreen =
    document.getElementById(
        "connect-wallet-screen"
    );

const walletConnectedScreen =
    document.getElementById(
        "wallet-connected-screen"
    );

const paymentSuccessScreen =
    document.getElementById(
        "payment-success-screen"
    );

const paymentFailedScreen =
    document.getElementById(
        "payment-failed-screen"
    );


// =========================================================
// VYQIL — ACCOUNT SCREENS
// =========================================================

const profileScreen =
    document.getElementById(
        "profile-screen"
    );

const settingsScreen =
    document.getElementById(
        "settings-screen"
    );

const securityScreen =
    document.getElementById(
        "security-screen"
    );

const walletsScreen =
    document.getElementById(
        "wallets-screen"
    );


// =========================================================
// VYQIL — SHOW SCREEN
// =========================================================

// Screens shown before the user is fully signed in (no profile avatar there).
const VYRO_AUTH_SCREENS = ["welcome-screen", "create-account-screen", "login-screen",
    "email-verification-screen", "two-factor-screen", "two-factor-code-screen", "profile-setup-screen"];

// Shows the signed-in user's own verification word on the Security screen.
async function loadMyVerificationWord() {
    const out = document.getElementById("my-verification-word");
    if (!out) return;
    out.textContent = "...";
    try {
        const user = firebaseAuth.currentUser;
        if (!user) { out.textContent = "Not signed in"; return; }
        let word = "";
        const snap = await firebaseDB.collection("users").doc(user.uid).get();
        if (snap.exists) word = (snap.data() || {}).verificationWord || "";
        if (!word) {
            const myName = (localStorage.getItem("vyro_username") || "").replace(/^@/, "");
            if (myName) { const d = await firebaseDB.collection("usernames").doc(myName).get(); if (d.exists) word = (d.data() || {}).verificationWord || ""; }
        }
        out.textContent = word || "Not set yet. Tap Change below to choose one.";
    } catch (e) { out.textContent = "Could not load. Try again."; }
}

function showScreen(screen, options) {
    if (!screen) {
        console.error("VYQIL: Screen not found.");
        return;
    }

    const dropdown = document.getElementById("profile-dropdown");
    const profileButton = document.getElementById("profile-menu-btn");

    if (dropdown) {
        dropdown.classList.remove("open");
        dropdown.setAttribute("aria-hidden", "true");
    }
    if (profileButton) {
        profileButton.setAttribute("aria-expanded", "false");
    }

    document.querySelectorAll(".screen").forEach(function (item) {
        item.classList.remove("active");
    });

    screen.classList.add("active");

    // The profile avatar (top-right) shows on every screen once the user is signed in.
    const avatar = document.getElementById("global-profile-menu");
    if (avatar) {
        avatar.classList.toggle("visible", VYRO_AUTH_SCREENS.indexOf(screen.id) === -1);
    }

    // The VYQIL logo (top centre) is on every screen except the Welcome screen, which has the big one.
    const logoButton = document.getElementById("global-logo-btn");
    if (logoButton) logoButton.classList.toggle("visible", screen.id !== "welcome-screen");

    // Any wallet-connection panel belongs to the screen it was opened from.
    if (window.VYROWalletConnectUI) window.VYROWalletConnectUI.hide();

    if (screen.id === "security-screen" || screen === securityScreen) {
        loadMyVerificationWord();
        const tfaBox = document.getElementById("pay-2fa-box");
        if (tfaBox) {
            if (!window.VQ2FA) tfaBox.textContent = "The two-step sign-in code did not load (tfa.js). Fully close and reopen VyqilPay.";
            else if (!firebaseAuth.currentUser) tfaBox.textContent = "Please sign in again to manage two-step sign-in.";
            else { try { window.VQ2FA.card(tfaBox, firebaseAuth.currentUser); } catch (e) { tfaBox.textContent = "Could not load two-step sign-in: " + (e && e.message ? e.message : e); } }
        }
        const backupBox = document.getElementById("pay-backup-box");
        if (backupBox && window.VQBackup && firebaseAuth.currentUser) { try { window.VQBackup.card(backupBox, firebaseAuth.currentUser); } catch (e) { /* owner-only, optional */ } }
    }

    if (screen.id === "home-screen" && typeof window.refreshHomeBalance === "function") {
        window.refreshHomeBalance();
    }
    if (screen.id === "home-screen" && typeof window.refreshRequestsBadge === "function") {
        window.refreshRequestsBadge();
    }

    const updateHistory = !options || options.updateHistory !== false;

    if (updateHistory && screen.id) {
        const currentState = history.state && history.state.vyroScreen;
        if (currentState !== screen.id) {
            history.pushState(
                { vyroScreen: screen.id },
                "",
                window.location.href
            );
        }
    }
}

// Make navigation helpers available to the other VYQIL modules.
window.showScreen = showScreen;
// =========================================================
// VYQIL STAGE 5
// WALLET SELECTORS — SEND / RECEIVE
// =========================================================

function formatWalletForSelector(wallet) {
    
    if (!wallet) {
        return "Select wallet";
    }
    
    const provider =
        wallet.provider ||
        "External Wallet";
    
    const address =
        wallet.address ||
        "";
    
    if (!address) {
        return provider;
    }
    
    return (
        provider +
        " • " +
        address.slice(0, 6) +
        "..." +
        address.slice(-4)
    );
}


// =========================================================
// COIN SELECTS (send screen, request screen)
// =========================================================

function coinNoteText(id) {
    const c = VYROCoins.get(id);
    return "Enter dollars. Minimum payment: $1.00. VYQIL adds a 1% service fee on top. You pay in " + id + ", worked out from the live price.";
}

// Shows "about 0.0067 SOL at $150.12" under the dollar box while the person types.
let usdPreviewToken = 0;
async function updateUsdPreview(which) {
    const box = document.getElementById(which + "-usd-preview");
    const input = document.getElementById(which + "-amount");
    const coinSel = document.getElementById(which + "-asset");
    if (!box || !input || !coinSel || !window.VYROPrice || !window.VYROCoins) return;
    const mine = ++usdPreviewToken;
    const usd = VYROPrice.parseUsd(input.value);
    const id = coinSel.value || "USDC";
    const c = VYROCoins.get(id);
    if (!usd.ok || !c) { box.textContent = ""; return; }
    if (id === "USDC") { box.textContent = "You pay " + VYROPrice.fmtUsd(usd.cents) + " in USDC."; return; }
    box.textContent = "Getting the " + id + " price…";
    try {
        const px = await VYROPrice.usdPerCoin(id);
        if (mine !== usdPreviewToken) return;
        const units = VYROPrice.unitsFor(usd.cents, px.price, c.decimals);
        box.textContent = "About " + VYROTransfer.formatUnits(units, c.decimals) + " " + id + " at " + VYROPrice.fmtUsd(Math.round(px.price * 100)) + " per " + id + ". The exact amount is set when you continue.";
    } catch (e) { if (mine === usdPreviewToken) box.textContent = e.userFacing ? e.message : "Could not get the price."; }
}
(function () {
    ["send", "request"].forEach(function (w) {
        const i = document.getElementById(w + "-amount");
        if (!i) return;
        let timer = null;
        i.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { updateUsdPreview(w); }, 350); });
    });
})();

// Fills the send screen's coin list from the chosen wallet: coins the wallet cannot send are greyed out.
function refreshSendCoinSelect() {
    const select = document.getElementById("send-asset");
    const walletSel = document.getElementById("send-wallet");
    if (!select || !window.VYROCoins || !window.VYROWallet) return;
    const wallet = VYROWallet.getWallets().find(function (w) { return walletSel && w.address === walletSel.value; }) || VYROWallet.getActiveWallet();
    const before = select.value;
    select.innerHTML = "";
    VYROCoins.list().forEach(function (c) {
        const o = document.createElement("option");
        o.value = c.id;
        const ok = !wallet || VYROCoins.walletCan(wallet, c.id);
        o.textContent = c.label + (ok ? "" : (VYROCoins.usable(c.id) ? " (not shared by this wallet)" : " (not set up yet)"));
        o.disabled = !ok;
        select.appendChild(o);
    });
    const want = (before && wallet && VYROCoins.walletCan(wallet, before)) ? before : (wallet ? VYROCoins.getSendCoin(wallet) : "USDC");
    select.value = want;
    syncSendCoin();
}

function syncSendCoin() {
    const select = document.getElementById("send-asset");
    if (!select || !window.VYROCoins) return;
    const id = select.value || "USDC";
    const c = VYROCoins.get(id);
    if (!c) return;
    const net = document.getElementById("send-network");
    if (net) net.value = c.chain;
    const note = document.getElementById("send-min-note");
    if (note) note.textContent = coinNoteText(id);
    const unit = document.getElementById("send-amount-unit");
    if (unit) unit.textContent = "(USD)";
    updateUsdPreview("send");
    const coinNote = document.getElementById("send-coin-note");
    if (coinNote) coinNote.textContent = id === "USDC" ? "USDC on Solana. No network fee: Vyqil pays it." : (id === "SOL" ? "Native SOL on Solana." : "Native ETH on Ethereum. Your wallet will ask you to approve twice: the payment, then the VYQIL fee.");
}

function refreshRequestCoinSelect() {
    const select = document.getElementById("request-asset");
    if (!select || !window.VYROCoins) return;
    const before = select.value || "USDC";
    select.innerHTML = "";
    VYROCoins.list().filter(function (c) { return VYROCoins.usable(c.id); }).forEach(function (c) {
        const o = document.createElement("option");
        o.value = c.id; o.textContent = c.label;
        select.appendChild(o);
    });
    select.value = before;
    syncRequestCoin();
}

function syncRequestCoin() {
    const select = document.getElementById("request-asset");
    if (!select || !window.VYROCoins) return;
    const id = select.value || "USDC";
    const c = VYROCoins.get(id);
    const unit = document.getElementById("request-amount-unit");
    if (unit) unit.textContent = "(USD)";
    const note = document.getElementById("request-min-note");
    if (note && c) note.textContent = "Minimum request: $1.00 (paid in " + id + ").";
    updateUsdPreview("request");
}

(function () {
    const coinSel = document.getElementById("send-asset");
    if (coinSel) coinSel.addEventListener("change", function () {
        const walletSel = document.getElementById("send-wallet");
        const wallet = VYROWallet.getWallets().find(function (w) { return walletSel && w.address === walletSel.value; });
        if (wallet) VYROCoins.setSendCoin(wallet, coinSel.value);
        syncSendCoin();
        if (window.renderWalletRoles) renderWalletRoles();
    });
    const walletSel = document.getElementById("send-wallet");
    if (walletSel) walletSel.addEventListener("change", refreshSendCoinSelect);
    const reqSel = document.getElementById("request-asset");
    if (reqSel) reqSel.addEventListener("change", syncRequestCoin);
})();

// =========================================================
// POPULATE WALLET SELECTORS
// =========================================================

function populateWalletSelectors() {
    
    if (
        typeof VYROWallet ===
        "undefined"
    ) {
        return;
    }
    
    const wallets =
        VYROWallet.getWallets();
    
    const activeWallet =
        VYROWallet.getActiveWallet();
    
    
    const sendWallet =
        document.getElementById(
            "send-wallet"
        );
    
    const receiveWallet =
        document.getElementById(
            "receive-wallet"
        );
    
    
    function populateSelect(select) {
        
        if (!select) {
            return;
        }
        
        const previousValue =
            select.value;
        
        select.innerHTML = "";
        
        
        const placeholder =
            document.createElement(
                "option"
            );
        
        placeholder.value = "";
        
        placeholder.textContent =
            "Select wallet";
        
        select.appendChild(
            placeholder
        );
        
        
        wallets.forEach(
            function(wallet) {
                
                const option =
                    document.createElement(
                        "option"
                    );
                
                option.value =
                    wallet.address;
                
                option.textContent =
                    formatWalletForSelector(
                        wallet
                    );
                
                select.appendChild(
                    option
                );
            }
        );
        
        
        if (
            previousValue &&
            wallets.some(
                function(wallet) {
                    return (
                        wallet.address ===
                        previousValue
                    );
                }
            )
        ) {
            
            select.value =
                previousValue;
            
        } else if (
            activeWallet
        ) {
            
            select.value =
                activeWallet.address;
        }
    }
    
    
    populateSelect(
        sendWallet
    );
    
    populateSelect(
        receiveWallet
    );

    refreshSendCoinSelect();
    refreshRequestCoinSelect();

    if (typeof window.renderWalletRoles === "function") {
        window.renderWalletRoles();
    }
}


// =========================================================
// UPDATE RECEIVE WALLET ADDRESS
// =========================================================

window.populateWalletSelectors = populateWalletSelectors;

function receivePrimary() {
    const map = (window.VYROCoins && VYROCoins.getReceive()) || {};
    const onIds = VYROCoins.list().map(function (c) { return c.id; });
    for (let i = 0; i < onIds.length; i++) {
        const id = onIds[i];
        if (map[id]) return { coin: id, address: map[id] };
    }
    return null;
}

function walletForReceiveAddress(coin, address) {
    return VYROWallet.getWallets().find(function (w) { return VYROCoins.walletAddressFor(w, coin) === address; }) || null;
}

function updateReceiveWalletDisplay() {

    const set = function (id, text) {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };

    const name = window.VYROWallet && VYROWallet.getUsername ? VYROWallet.getUsername() : null;
    const map = window.VYROCoins ? VYROCoins.getReceive() : {};
    const primary = window.VYROCoins ? receivePrimary() : null;
    const wallet = primary ? walletForReceiveAddress(primary.coin, primary.address) : null;

    set("receive-username", name ? "@" + name : "—");
    set("receive-wallet-provider", wallet ? (wallet.provider || "External wallet") : (primary ? "External wallet" : "—"));
    set("receive-wallet-address", primary ? primary.address : "No receiving wallet set yet. Choose one below.");

    const box = document.getElementById("receive-coins");
    if (box && window.VYROCoins) {
        box.innerHTML = "";
        VYROCoins.list().map(function (c) { return c.id; }).forEach(function (id) {
            if (!map[id]) return;
            const w = walletForReceiveAddress(id, map[id]);
            const line = document.createElement("div");
            line.className = "receive-coin-line";
            line.textContent = id + " → " + (w ? w.provider : "wallet") + " (" + map[id].slice(0, 6) + "…" + map[id].slice(-4) + ")";
            box.appendChild(line);
        });
        if (!box.childNodes.length) box.textContent = "None yet. Choose under Wallets.";
    }

    const copyUser = document.getElementById("copy-username-btn");
    const copyAddr = document.getElementById("copy-receive-btn");
    if (copyUser) copyUser.disabled = !name;
    if (copyAddr) copyAddr.disabled = !primary;

    if (window.VYROCoins && name && !updateReceiveWalletDisplay.loading) {
        updateReceiveWalletDisplay.loading = true;
        VYROCoins.loadReceive(true).then(function () { updateReceiveWalletDisplay.loading = false; }, function () { updateReceiveWalletDisplay.loading = false; });
    }
}
if (window.VYROCoins) VYROCoins.onReceiveChange(function () { updateReceiveWalletDisplay(); if (window.renderWalletRoles) renderWalletRoles(); });


// =========================================================
// RECEIVE WALLET SELECTION
// =========================================================

const receiveWalletSelector =
    document.getElementById(
        "receive-wallet"
    );

if (receiveWalletSelector) {
    
    receiveWalletSelector.addEventListener(
        "change",
        function() {
            
            updateReceiveWalletDisplay();
            
        }
    );
}



// =========================================================
// VYQIL — ANDROID / BROWSER BACK BUTTON
// =========================================================

window.addEventListener(
    "popstate",
    function(event) {
        
        const screenId =
            event.state &&
            event.state.vyroScreen;
        
        if (screenId) {
            
            const previousScreen =
                document.getElementById(
                    screenId
                );
            
            if (previousScreen) {
                
                showScreen(
                    previousScreen,
                    {
                        updateHistory: false
                    }
                );
                
                return;
            }
        }
        
        /*
         * If there is no VYQIL history state,
         * return to the Welcome screen.
         */
        
        showScreen(
            welcomeScreen,
            {
                updateHistory: false
            }
        );
    }
);

// =========================================================
// VYQIL — INITIAL BROWSER HISTORY STATE
// =========================================================

history.replaceState(
    {
        vyroScreen:
            document.querySelector(
                ".screen.active"
            )?.id || "welcome-screen"
    },
    "",
    window.location.href
);


// =========================================================
// WELCOME → CREATE ACCOUNT
// =========================================================

const getStartedButton = document.getElementById(
    "get-started-btn"
);

const createAccountBackButton = document.getElementById(
    "create-account-back"
);


if (getStartedButton) {

getStartedButton.addEventListener(
    "click",
    function () {

        showScreen(createAccountScreen);

    }
);
}



if (createAccountBackButton) {

createAccountBackButton.addEventListener(
    "click",
    function () {

        showScreen(welcomeScreen);

    }
);
}



// =========================================================
// WELCOME → LOGIN
// =========================================================

const loginButton = document.getElementById(
    "login-btn"
);

const loginBackButton = document.getElementById(
    "login-back"
);


if (loginButton) {

loginButton.addEventListener(
    "click",
    function () {

        showScreen(loginScreen);

    }
);
}



if (loginBackButton) {

loginBackButton.addEventListener(
    "click",
    function () {

        showScreen(welcomeScreen);

    }
);
}



// =========================================================
// EMAIL VERIFICATION
// =========================================================

const verifyEmailButton = document.getElementById(
    "verify-email-btn"
);

const resendEmailButton = document.getElementById(
    "resend-email-btn"
);

const emailVerificationBackButton =
    document.getElementById(
        "email-verification-back"
    );


// Email verification handlers are owned by js/auth.js.

// =========================================================
// EMAIL VERIFICATION → CREATE ACCOUNT
// =========================================================

if (emailVerificationBackButton) {

emailVerificationBackButton.addEventListener(
    "click",
    function () {

        showScreen(createAccountScreen);

    }
);
}



// =========================================================
// HOME — PROFILE MENU
// =========================================================

// The old Home VYQIL logo button was replaced
// by the profile avatar.


// =========================================================
// HOME → SEND
// =========================================================

const sendButton = document.getElementById(
    "send-btn"
);


if (sendButton) {

sendButton.addEventListener(
    "click",
    function() {
        
        populateWalletSelectors();
        
        showScreen(
            sendScreen
        );
        
    }
);
}


// =========================================================
// 2FA NAVIGATION
// =========================================================

const twoFactorBackButton = document.getElementById("two-factor-back");

if (twoFactorBackButton) {
    twoFactorBackButton.addEventListener("click", function () {
        showScreen(emailVerificationScreen);
    });
}

// =========================================================
// 2FA — SKIP FOR NOW
// =========================================================

const skipTwoFactorButton =
    document.getElementById(
        "skip-two-factor-btn"
    );

if (skipTwoFactorButton) {

    skipTwoFactorButton.addEventListener(
        "click",
        async function () {

            console.log(
                "VYQIL: SKIP FOR NOW clicked."
            );

            const user =
                firebaseAuth.currentUser;

            if (!user) {

                alert(
                    "Your account could not be found. Please log in again."
                );

                return;
            }

            try {

                console.log(
                    "VYQIL: Saving 2FA preference..."
                );

                await firebaseDB
                    .collection("users")
                    .doc(user.uid)
                    .set(
                        {
                            twoFactorEnabled: false,
                            securitySetupComplete: true
                        },
                        {
                            merge: true
                        }
                    );

                console.log(
                    "VYQIL: 2FA preference saved."
                );

                console.log(
                    "VYQIL: Opening Home screen."
                );

                showScreen(
                    homeScreen
                );

            } catch (error) {

                console.error(
                    "VYQIL 2FA SKIP ERROR:",
                    error
                );

                alert(
                    "Unable to save your security preference."
                );

            }

        }
    );

}

// =========================================================
// SEND NAVIGATION
// =========================================================

const sendBackButton = document.getElementById(
    "send-back-btn"
);

const sendHomeLogoButton = document.getElementById(
    "send-home-logo-btn"
);


if (sendBackButton) {

sendBackButton.addEventListener(
    "click",
    function () {

        showScreen(homeScreen);

    }
);
}



if (sendHomeLogoButton) {

sendHomeLogoButton.addEventListener(
    "click",
    function () {

        showScreen(homeScreen);

    }
);
}


// =========================================================
// 2FA — ENABLE
// =========================================================

const enableTwoFactorButton = document.getElementById(
    "enable-two-factor-btn"
);

if (enableTwoFactorButton) {

    enableTwoFactorButton.addEventListener(
        "click",
        async function () {

            const user = firebaseAuth.currentUser;

            if (!user) {

                alert(
                    "Your account could not be found. Please log in again."
                );

                return;
            }


            // =====================================================
            // TEMPORARY 2FA SETUP
            // =====================================================
            //
            // The secure email-code system will be connected
            // to this button after the server-side system is built.
            //
            // We do NOT enable 2FA yet because there is no
            // secure email verification code being generated.
            // =====================================================

            alert(
                "Two-step sign-in is turned on in Security, after you finish setting up. Open Security from your profile menu any time."
            );

        }
    );

}


// =========================================================
// SEND → CONFIRM PAYMENT
// =========================================================

const continueSendButton = document.getElementById("continue-send-btn");

if (continueSendButton) {
    continueSendButton.addEventListener("click", async function () {
        if (continueSendButton.disabled) return;

        if (typeof VYROWallet === "undefined" || !VYROWallet.isConnected()) {
            alert("Please connect a wallet before sending.");
            return;
        }

        const selectedWallet = document.getElementById("send-wallet");
        if (!selectedWallet || !selectedWallet.value) {
            alert("Please select a wallet to send from.");
            return;
        }
        if (!VYROWallet.setActiveWallet(selectedWallet.value)) {
            alert("Unable to select that wallet.");
            return;
        }
        const sendingWallet = VYROWallet.getActiveWallet();
        if (!sendingWallet || !sendingWallet.address) {
            alert("Unable to determine the sending wallet.");
            return;
        }

        const asset = (document.getElementById("send-asset").value || "USDC").toUpperCase();
        const coin = VYROCoins.get(asset);
        if (!coin || !VYROCoins.walletCan(sendingWallet, asset)) {
            alert("This wallet cannot send " + asset + ". Pick a different coin or wallet.");
            return;
        }
        VYROCoins.setSendCoin(sendingWallet, asset);
        const recipientName = VYROTransfer.normalizeUsername(document.getElementById("send-recipient").value);
        const amountText = document.getElementById("send-amount").value.trim();

        if (!VYROTransfer.isValidUsername(recipientName)) {
            alert("Please enter a valid VYQIL username (3–20 letters, numbers or underscores).");
            return;
        }
        const usd = VYROPrice.parseUsd(amountText);
        if (!usd.ok) {
            alert(usd.error);
            return;
        }
        if (usd.cents < VYROPrice.MIN_CENTS) {
            alert("The minimum payment is $1.00.");
            return;
        }

        const buildProblem = checkBuild();
        if (buildProblem) { alert(buildProblem); return; }

        // Dollars -> exact coin amount at the live price (USDC is always $1).
        let px;
        const priceLabel = continueSendButton.textContent;
        continueSendButton.disabled = true;
        continueSendButton.textContent = "GETTING PRICE…";
        try { px = await VYROPrice.usdPerCoin(asset); }
        catch (error) {
            alert(error.userFacing ? error.message : "Could not get the price. Please try again.");
            continueSendButton.disabled = false;
            continueSendButton.textContent = priceLabel;
            return;
        }
        continueSendButton.disabled = false;
        continueSendButton.textContent = priceLabel;
        const coinUnits = VYROPrice.unitsFor(usd.cents, px.price, coin.decimals);
        const coinAmountText = VYROTransfer.formatUnits(coinUnits, coin.decimals);

        VYROPayments.setPendingPayment({
            recipient: "@" + recipientName,
            amount: coinAmountText,
            usdCents: usd.cents,
            priceUsd: px.price,
            priceAt: px.at,
            asset: asset,
            network: coin.network,
            fromWallet: sendingWallet.address,
            walletType: sendingWallet.type || "solana",
            walletProvider: sendingWallet.provider || sendingWallet.type || "External Wallet",
            type: "Send",
            note: (function () { const n = document.getElementById("send-note"); return n ? String(n.value || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 140) : ""; })()
        });

        // Look up the recipient and check balances BEFORE showing the confirm screen.
        const originalLabel = continueSendButton.textContent;
        continueSendButton.disabled = true;
        continueSendButton.textContent = "CHECKING…";
        try {
            const q = await VYROPayments.quote();
            renderConfirmScreen(q, sendingWallet);
            showScreen(confirmPaymentScreen);
        } catch (error) {
            console.error("VYQIL: quote failed:", error);
            alert(error.userFacing ? error.message : "Unable to prepare this payment. Please try again.");
        } finally {
            continueSendButton.disabled = false;
            continueSendButton.textContent = originalLabel;
        }
    });
}

// Every payment file must be the matching version, or the VYQIL fee could silently be skipped.
// If a file on the site is old (not yet replaced, or cached), say exactly which one.
const VYRO_EXPECTED_BUILD = { transfer: "2026-10-14-r6", payments: "2026-10-30-usd1", coins: "2026-10-14-r6" };

function checkBuild() {
    const stale = [];
    if (!window.VYROTransfer || window.VYROTransfer.version !== VYRO_EXPECTED_BUILD.transfer) stale.push("js/transfer.js");
    if (!window.VYROCoins || window.VYROCoins.version !== VYRO_EXPECTED_BUILD.coins) stale.push("js/coins.js");
    if (!window.VYROPayments || window.VYROPayments.version !== VYRO_EXPECTED_BUILD.payments) stale.push("js/payments.js");
    if (!window.VYROPrice) stale.push("js/price.js");
    if (stale.length) {
        return "Setup problem: " + stale.join(" and ") + " on your site is an old version. Replace it with the latest file, wait a minute for the site to update, then reload.";
    }
    if (!window.VYROPayments.feeConfigured) {
        return "Setup problem: js/config.js has no \"fee\" block (bps and treasuryAddress), so the VYQIL fee would not be charged. Add it and reload.";
    }
    return null;
}

function renderConfirmScreen(q, wallet) {
    try { if (window.VYROWallet && VYROWallet.prewarm) VYROWallet.prewarm(); } catch (e) { /* optional */ }
    const set = function (id, text) { const el = document.getElementById(id); if (el) el.textContent = text; };
    const asset = q.asset || "USDC";
    const coin = VYROCoins.get(asset);
    const dec = coin.decimals;
    set("confirm-recipient", q.recipient + (q.recipientAddress ? "  \u2192  " + q.recipientAddress.slice(0, 6) + "..." + q.recipientAddress.slice(-6) : ""));
    const feeUnits = BigInt(q.feeUnits || "0");
    const totalUnits = BigInt(q.totalUnits || q.units);
    const usdMode = !!q.usdCents && !!q.priceUsd;
    const usdText = function (units) { return VYROPrice.fmtUsd(VYROPrice.usdOfUnits(units, q.priceUsd, dec)); };
    const coinText = function (units) { return VYROTransfer.formatUnits(BigInt(units), dec) + " " + asset; };
    set("confirm-amount", usdMode ? VYROPrice.fmtUsd(q.usdCents) + " (" + coinText(q.units) + ")" : coinText(q.units));
    set("confirm-fee", feeUnits > 0n
        ? (usdMode ? "about " + usdText(feeUnits) + " (" + coinText(feeUnits) + ", " + (q.feeBps / 100) + "%)" : coinText(feeUnits) + " (" + (q.feeBps / 100) + "%)")
        : (q.feeWaived ? "None this time (the VYQIL fee wallet is new and empty)" : "None"));
    set("confirm-total", usdMode ? "about " + usdText(totalUnits) + " (" + coinText(totalUnits) + ")" : coinText(totalUnits));
    set("confirm-word", q.recipientWord || "Not set yet");
    set("confirm-network", q.network);
    const shownAddress = VYROCoins.walletAddressFor(wallet, asset) || wallet.address;
    set("confirm-wallet", (wallet.provider || wallet.type || "External Wallet") + " • " + shownAddress.slice(0, 6) + "..." + shownAddress.slice(-4));

    const walletName = wallet.provider || "your wallet";
    const twoSteps = asset === "ETH" && feeUnits > 0n;
    set("confirm-disclaimer",
        "By tapping CONFIRM PAYMENT, you authorize a transfer of " +
        (usdMode ? VYROPrice.fmtUsd(q.usdCents) + " worth, " : "") + VYROTransfer.formatUnits(BigInt(q.units), dec) + " " + asset + " to " + q.recipient +
        (feeUnits > 0n ? ", plus a " + VYROTransfer.formatUnits(feeUnits, dec) + " " + asset + " VYQIL fee (" + VYROTransfer.formatUnits(totalUnits, dec) + " " + asset + " in total)" : "") +
        ". Your " + walletName + " will open a request" + (twoSteps ? " (two approvals: the payment, then the VYQIL fee)" : "") +
        ", and the payment only happens if you approve and sign it there. " +
        "VYQIL cannot move your funds without your approval. Blockchain payments cannot be reversed.");

    let note;
    if (asset === "ETH") {
        note = "Network fees: about " + (q.gasWei ? VYROTransfer.formatUnits(BigInt(q.gasWei) / 2n, 18) : "a small amount of") + " ETH, paid from your wallet.";
    } else if (asset === "SOL") {
        note = "Network fee: about 0.000005 SOL, paid from your wallet.";
    } else {
        note = "No network fee: Vyqil pays it.";
        if (q.createsRecipientAccount && BigInt(q.startupUnits || "0") > 0n) {
            note += " This is the first payment to " + q.recipient + ", so Vyqil's one-time startup fee for their new wallet (" +
                VYROTransfer.formatUnits(BigInt(q.startupUnits), dec) + " USDC) comes out of what they receive.";
        }
    }
    if (usdMode && asset !== "USDC") note += " Price used: 1 " + asset + " = " + VYROPrice.fmtUsd(Math.round(q.priceUsd * 100)) + ", locked for about 2 minutes. If you wait longer, go back and tap CONTINUE for a fresh price.";
    set("confirm-fee-note", note);
}

// =========================================================
// CONFIRM PAYMENT → BACK TO SEND
// =========================================================

const confirmBackButton =
    document.getElementById(
        "confirm-back-btn"
    );


if (confirmBackButton) {

    confirmBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                sendScreen
            );

        }
    );

}


// =========================================================
// CONFIRM PAYMENT → HOME
// =========================================================

const confirmHomeLogoButton =
    document.getElementById(
        "confirm-home-logo-btn"
    );


if (confirmHomeLogoButton) {

    confirmHomeLogoButton.addEventListener(
        "click",
        function () {

            showScreen(
                homeScreen
            );

        }
    );

}

// =========================================================
// CONFIRM PAYMENT → USER'S WALLET SIGNS
// VYQIL builds the unsigned transfer; the user approves it in their own wallet.
// =========================================================

const confirmPaymentButton = document.getElementById("confirm-payment-btn");

if (confirmPaymentButton) {
    confirmPaymentButton.addEventListener("click", async function () {
        if (confirmPaymentButton.disabled) return;
        if (typeof VYROPayments === "undefined") {
            alert("Payment system is unavailable.");
            return;
        }

        const originalLabel = confirmPaymentButton.textContent;
        confirmPaymentButton.disabled = true;
        try {
            const result = await VYROPayments.submit(function (stage) {
                confirmPaymentButton.textContent = stage.toUpperCase();
            });
            showPaymentResult(result);
        } catch (error) {
            console.error("VYQIL: payment failed:", error);
            if (error.userFacing) {
                alert(error.message);                 // stay on the confirm screen so the user can retry
            } else {
                showPaymentFailed("Your payment could not be completed. If your wallet shows a pending transaction, check its status in the wallet before retrying.");
            }
        } finally {
            confirmPaymentButton.disabled = false;
            confirmPaymentButton.textContent = originalLabel;
        }
    });
}

function showPaymentResult(result) {
    if (result.status === "Failed") {
        showPaymentFailed("The transaction failed on " + result.network + ". No " + result.asset + " was moved.", result);
        return;
    }
    const summary = document.getElementById("payment-success-summary");
    if (summary) {
        summary.textContent = (result.usdCents ? VYROPrice.fmtUsd(result.usdCents) + " (" + result.amount + " " + result.asset + ")" : result.amount + " " + result.asset) + " to " + result.recipient +
            (result.fee && result.fee !== "0" ? " (+ " + result.fee + " " + result.asset + " VYQIL fee)" : "") +
            (result.status === "Confirmed" ? " · Confirmed on " + result.network : " · Submitted, waiting for confirmation") +
            (result.note ? ". " + result.note : "");
    }
    const link = document.getElementById("payment-success-link");
    if (link) { link.href = VYROPayments.explorerUrl(result.id, result.asset); link.style.display = "inline-block"; }
    loadTransactionHistory();
    showScreen(paymentSuccessScreen);
}

function showPaymentFailed(message, result) {
    const el = document.getElementById("payment-failed-message");
    if (el) el.textContent = message;
    const link = document.getElementById("payment-failed-link");
    if (link) {
        if (result && result.id) { link.href = VYROPayments.explorerUrl(result.id, result.asset); link.style.display = "inline-block"; }
        else link.style.display = "none";
    }
    showScreen(paymentFailedScreen);
}

// =========================================================
// VYQIL — RECIPIENT LOOKUP (as you type)
// Reads the username directory, which holds no private data.
// =========================================================

const sendRecipientInput = document.getElementById("send-recipient");
const recipientResult = document.getElementById("recipient-result");
const recipientDisplay = document.getElementById("recipient-display");

if (sendRecipientInput && recipientResult && recipientDisplay) {
    let recipientLookupTimer = null;

    sendRecipientInput.addEventListener("input", function () {
        const username = VYROTransfer.normalizeUsername(this.value);
        recipientResult.classList.remove("visible");
        clearTimeout(recipientLookupTimer);
        if (!VYROTransfer.isValidUsername(username)) return;

        recipientLookupTimer = setTimeout(async function () {
            try {
                const snap = await firebaseDB.collection("usernames").doc(username).get();
                // Ignore stale answers if the user kept typing.
                if (VYROTransfer.normalizeUsername(sendRecipientInput.value) !== username) return;
                const data = snap.exists ? snap.data() : null;
                if (data && data.walletAddress) {
                    recipientDisplay.textContent = "@" + username;
                    const wordEl = document.getElementById("recipient-word");
                    if (wordEl) wordEl.textContent = data.verificationWord || "Not set yet";
                    recipientResult.classList.add("visible");
                }
            } catch (error) {
                console.error("VYQIL RECIPIENT LOOKUP ERROR:", error);
            }
        }, 300);
    });
}

// =========================================================
// VYQIL — LIVE USERNAME SEARCH (partial names)
// Shows matching usernames as the user types. Tapping one fills the box.
// =========================================================

let suppressSearchOnce = false;

function attachUserSearch(input, list, onPick) {
    if (!input || !list) return;
    let timer = null;
    let seq = 0;

    function hide() { list.innerHTML = ""; list.classList.remove("visible"); }

    input.addEventListener("input", function () {
        clearTimeout(timer);
        if (suppressSearchOnce) { suppressSearchOnce = false; return; }
        const q = VYROTransfer.normalizeUsername(input.value);
        if (q.length < 2) { seq++; hide(); return; }
        const mine = ++seq;
        timer = setTimeout(async function () {
            let names = [];
            try { names = await VYROPayments.searchUsernames(q); }
            catch (error) { console.warn("VYQIL: username search failed:", error); hide(); return; }
            if (mine !== seq) return;   // the user kept typing
            list.innerHTML = "";
            if (!names.length) { hide(); return; }
            names.forEach(function (name) {
                const b = document.createElement("button");
                b.type = "button";
                b.className = "suggestion";
                b.setAttribute("role", "option");
                b.textContent = "@" + name;
                b.addEventListener("click", function () {
                    input.value = name;
                    hide();
                    suppressSearchOnce = true;
                    input.dispatchEvent(new Event("input"));   // runs the exact lookup below
                    suppressSearchOnce = false;
                    if (onPick) onPick(name);
                });
                list.appendChild(b);
            });
            list.classList.add("visible");
        }, 200);
    });
}

attachUserSearch(document.getElementById("send-recipient"), document.getElementById("recipient-suggestions"));
attachUserSearch(document.getElementById("request-username"), document.getElementById("request-suggestions"));

// =========================================================
// VYQIL — PAYMENT REQUESTS
// A requester asks; the payer sees it in VYQIL and approves a normal payment in their wallet.
// =========================================================

const requestMoneyScreen = document.getElementById("request-money-screen");
const requestsScreen = document.getElementById("requests-screen");

async function refreshRequestsBadge() {
    const badge = document.getElementById("home-requests-badge");
    if (!badge || !window.VYROPayments || !firebaseAuth.currentUser) return;
    refreshMessageButton();
    try {
        const list = await VYROPayments.loadRequests();
        const n = list.filter(function (r) { return r.direction === "incoming" && r.status === "Pending"; }).length;
        badge.textContent = String(n);
        badge.hidden = n === 0;
        const rb = document.getElementById("home-requests-btn");
        if (rb) rb.classList.toggle("has-pending", n > 0);
        // A business asking to be paid gets its own notice at the top of the home screen.
        let note = document.getElementById("biz-request-notice");
        const bizList = list.filter(function (r) { return r.kind === "biz" && r.direction === "incoming" && r.status === "Pending"; });
        const home = document.getElementById("home-screen");
        if (!bizList.length) { if (note) note.remove(); }
        else if (home) {
            if (!note) {
                note = document.createElement("button");
                note.type = "button"; note.id = "biz-request-notice";
                note.style.cssText = "display:block;width:calc(100% - 32px);margin:10px 16px;padding:14px 16px;border-radius:14px;border:2px solid #4b9cd3;background:rgba(75,156,211,.18);color:inherit;font:700 .95rem system-ui,Arial,sans-serif;text-align:left;cursor:pointer;box-shadow:0 0 12px rgba(75,156,211,.6)";
                note.addEventListener("click", function () { if (window.openBusinessScreen) window.openBusinessScreen(); else openRequestsScreen(); });
                const hdr = home.querySelector(".home-header");
                if (hdr && hdr.nextSibling) hdr.parentNode.insertBefore(note, hdr.nextSibling); else home.insertBefore(note, home.firstChild);
            }
            const f = bizList[0];
            note.textContent = (f.businessName || f.counterparty) + " is requesting payment " + VYROPrice.fmtUsd(f.usdCents) + (bizList.length > 1 ? " (+" + (bizList.length - 1) + " more)" : "") + ". Tap to view.";
        }
    } catch (error) {
        console.warn("VYQIL: could not load requests:", error);
    }
}
window.refreshRequestsBadge = refreshRequestsBadge;

// "New Transaction with Message": shown for received payments that carry a note you have not opened yet.
function seenKey() { const u = firebaseAuth.currentUser; return "vq_msgseen_" + (u ? u.uid : ""); }
function readSeen() { try { return JSON.parse(localStorage.getItem(seenKey()) || "[]"); } catch (e) { return []; } }
function markSeen(id) { try { const s = readSeen(); if (s.indexOf(id) < 0) s.push(id); localStorage.setItem(seenKey(), JSON.stringify(s.slice(-200))); } catch (e) { /* storage blocked */ } }
let unseenMessage = null;
async function refreshMessageButton() {
    const btn = document.getElementById("home-message-btn");
    if (!btn || !window.VYROPayments || !VYROPayments.loadMessages || !firebaseAuth.currentUser) return;
    try {
        const seen = readSeen();
        const fresh = (await VYROPayments.loadMessages()).filter(function (m) { return seen.indexOf(m.id) < 0; });
        unseenMessage = fresh[0] || null;
        btn.hidden = !unseenMessage;
    } catch (error) { console.warn("VYQIL: could not load messages:", error); }
}
(function () {
    const btn = document.getElementById("home-message-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
        const m = unseenMessage;
        if (!m) return;
        markSeen(m.id); btn.hidden = true; unseenMessage = null;
        openTransactionDetails(m);
        setTimeout(refreshMessageButton, 300);
    });
})();

function requestRow(r) {
    const incoming = r.direction === "incoming";
    const row = document.createElement("div");
    row.className = "request-row " + (incoming ? "is-incoming" : "is-outgoing");

    const title = document.createElement("div");
    title.className = "request-title";
    title.textContent = incoming
        ? r.counterparty + " requests " + (r.usdCents ? VYROPrice.fmtUsd(r.usdCents) + " (paid in " + (r.asset || "USDC") + ")" : r.amount + " " + (r.asset || "USDC"))
        : "You requested " + (r.usdCents ? VYROPrice.fmtUsd(r.usdCents) + " (paid in " + (r.asset || "USDC") + ")" : r.amount + " " + (r.asset || "USDC")) + " from " + r.counterparty;

    const sub = document.createElement("div");
    sub.className = "request-sub";
    const when = r.time ? new Date(r.time).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
    sub.textContent = (when ? when + " · " : "") + r.status;

    if (r.kind === "biz") {
        title.textContent = (r.businessName || r.counterparty) + " (" + r.counterparty + ") requests " + VYROPrice.fmtUsd(r.usdCents) + (r.invoice ? " \u00b7 " + r.invoice : "");
    }
    row.appendChild(title);
    row.appendChild(sub);
    if (r.note) {
        const nt = document.createElement("div");
        nt.className = "request-sub";
        nt.style.fontStyle = "italic";
        nt.textContent = "\u201C" + r.note + "\u201D";
        row.appendChild(nt);
    }

    if (r.status === "Pending") {
        const actions = document.createElement("div");
        actions.className = "request-actions";
        if (incoming) {
            const pay = document.createElement("button");
            pay.type = "button";
            pay.className = "primary-button request-btn";
            pay.textContent = "PAY";
            pay.addEventListener("click", function () { r.kind === "biz" ? payBizInvite(r) : payRequest(r, pay); });
            const decline = document.createElement("button");
            decline.type = "button";
            decline.className = "secondary-button request-btn";
            decline.textContent = "DECLINE";
            decline.addEventListener("click", function () { r.kind === "biz" ? answerInvite(r, decline) : answerRequest(r, "Declined", decline); });
            actions.appendChild(pay);
            actions.appendChild(decline);
        } else {
            const cancel = document.createElement("button");
            cancel.type = "button";
            cancel.className = "secondary-button request-btn";
            cancel.textContent = "CANCEL REQUEST";
            cancel.addEventListener("click", function () { answerRequest(r, "Cancelled", cancel); });
            actions.appendChild(cancel);
        }
        row.appendChild(actions);
    }
    return row;
}

let requestsLoadId = 0;

async function loadRequestsScreen() {
    const inBox = document.getElementById("requests-incoming");
    const outBox = document.getElementById("requests-outgoing");
    const inEmpty = document.getElementById("requests-incoming-empty");
    const outEmpty = document.getElementById("requests-outgoing-empty");
    if (!inBox || !outBox) return;

    const mine = ++requestsLoadId;
    let list = [];
    let failed = false;
    try { list = await VYROPayments.loadRequests(); }
    catch (error) { failed = true; console.error("VYQIL: could not load requests:", error); }
    if (mine !== requestsLoadId) return;

    inBox.innerHTML = "";
    outBox.innerHTML = "";
    const incoming = list.filter(function (r) { return r.direction === "incoming"; });
    const outgoing = list.filter(function (r) { return r.direction === "outgoing"; });
    if (list.bizError) { const eb = document.createElement("div"); eb.className = "request-sub"; eb.style.color = "#ff6b6b"; eb.textContent = "Could not load business requests (" + list.bizError + ")."; inBox.appendChild(eb); }
    incoming.forEach(function (r) { try { inBox.appendChild(requestRow(r)); } catch (e) { const eb = document.createElement("div"); eb.className = "request-sub"; eb.style.color = "#ff6b6b"; eb.textContent = "Could not show a request (" + (e && e.message) + ")."; inBox.appendChild(eb); } });
    outgoing.forEach(function (r) { outBox.appendChild(requestRow(r)); });
    if (inEmpty) { inEmpty.textContent = failed ? "Could not load requests. Close this screen and open it again." : "No requests for you."; inEmpty.style.display = (failed || !incoming.length) ? "block" : "none"; }
    if (outEmpty) outEmpty.style.display = (failed || outgoing.length) ? "none" : "block";
}

function openRequestsScreen() {
    loadRequestsScreen();
    showScreen(requestsScreen);
}

// A request from a VyqilPay business: open the same pay screen as scanning the business QR.
function payBizInvite(r) {
    if (window.VYROBizPay && VYROBizPay.payRequest) VYROBizPay.payRequest(r.requestId);
}
async function answerInvite(r, button) {
    button.disabled = true;
    try { await VYROPayments.respondToInvite(r.id, "Declined"); } catch (error) { alert(error.userFacing ? error.message : "Could not update the request."); }
    await loadRequestsScreen();
    if (window.refreshBusinessScreen) window.refreshBusinessScreen();
    refreshRequestsBadge();
}

async function answerRequest(r, status, button) {
    button.disabled = true;
    try {
        await VYROPayments.respondToRequest(r.id, status);
    } catch (error) {
        alert(error.userFacing ? error.message : "Could not update the request.");
    }
    await loadRequestsScreen();
    refreshRequestsBadge();
}

// Paying a request is an ordinary VYQIL payment (same fee, same wallet approval).
async function payRequest(r, button) {
    const problem = checkBuild();
    if (problem) { alert(problem); return; }
    if (typeof VYROWallet === "undefined" || !VYROWallet.isConnected()) {
        alert("Connect a wallet before paying a request.");
        return;
    }
    const wallet = VYROWallet.getActiveWallet();
    if (!wallet || !wallet.address) { alert("Unable to determine the sending wallet."); return; }

    const reqAsset = r.asset || "USDC";
    if (!VYROCoins.walletCan(wallet, reqAsset)) {
        alert("Your active wallet cannot send " + reqAsset + ". Switch wallets under Wallets, then try again.");
        return;
    }
    // A dollar request is priced when YOU pay it, so you are charged the dollars that were asked for.
    let reqAmount = r.amount, reqPrice = null;
    if (r.usdCents) {
        const rc = VYROCoins.get(reqAsset);
        const label0 = button.textContent;
        button.disabled = true; button.textContent = "GETTING PRICE…";
        try {
            reqPrice = await VYROPrice.usdPerCoin(reqAsset);
            reqAmount = VYROTransfer.formatUnits(VYROPrice.unitsFor(r.usdCents, reqPrice.price, rc.decimals), rc.decimals);
        } catch (error) {
            alert(error.userFacing ? error.message : "Could not get the price. Please try again.");
            button.disabled = false; button.textContent = label0;
            return;
        }
        button.disabled = false; button.textContent = label0;
    }
    VYROPayments.setPendingPayment({
        recipient: "@" + r.fromUsername,
        amount: reqAmount,
        usdCents: r.usdCents || undefined,
        priceUsd: reqPrice ? reqPrice.price : undefined,
        priceAt: reqPrice ? reqPrice.at : undefined,
        asset: reqAsset,
        network: VYROCoins.get(reqAsset).network,
        fromWallet: wallet.address,
        walletType: wallet.type || "solana",
        walletProvider: wallet.provider || wallet.type || "External Wallet",
        type: "Send",
        note: r.note || undefined,
        requestId: r.id
    });

    const label = button.textContent;
    button.disabled = true;
    button.textContent = "CHECKING…";
    try {
        const q = await VYROPayments.quote();
        renderConfirmScreen(q, wallet);
        showScreen(confirmPaymentScreen);
    } catch (error) {
        console.error("VYQIL: request quote failed:", error);
        alert(error.userFacing ? error.message : "Unable to prepare this payment. Please try again.");
    } finally {
        button.disabled = false;
        button.textContent = label;
    }
}

function wireRequestNav(id, handler) {
    const el = document.getElementById(id);
    if (el) el.addEventListener("click", handler);
}
wireRequestNav("request-money-btn", function () { showScreen(requestMoneyScreen); });
wireRequestNav("view-requests-btn", openRequestsScreen);
wireRequestNav("home-requests-btn", openRequestsScreen);
wireRequestNav("request-back-btn", function () { showScreen(receiveScreen); });
wireRequestNav("request-home-logo-btn", function () { showScreen(homeScreen); });
wireRequestNav("requests-back-btn", function () { showScreen(homeScreen); });
wireRequestNav("requests-home-logo-btn", function () { showScreen(homeScreen); });

const sendRequestButton = document.getElementById("send-request-btn");
if (sendRequestButton) {
    sendRequestButton.addEventListener("click", async function () {
        if (sendRequestButton.disabled) return;
        const who = document.getElementById("request-username").value;
        const amount = document.getElementById("request-amount").value.trim();
        const label = sendRequestButton.textContent;
        sendRequestButton.disabled = true;
        sendRequestButton.textContent = "SENDING…";
        try {
            const reqCoin = (document.getElementById("request-asset").value || "USDC").toUpperCase();
            const req = await VYROPayments.createRequest(who, amount, reqCoin, (document.getElementById("request-note") || {}).value);
            const rn = document.getElementById("request-note"); if (rn) rn.value = "";
            document.getElementById("request-username").value = "";
            document.getElementById("request-amount").value = "";
            alert("Request sent to @" + req.toUsername + " for " + (req.usdCents ? VYROPrice.fmtUsd(req.usdCents) + " (paid in " + req.asset + ")" : req.amount + " " + req.asset) + ". They will see it under Payment Requests.");
            openRequestsScreen();
        } catch (error) {
            console.error("VYQIL: request failed:", error);
            alert(error.userFacing ? error.message : "Could not send the request. Please try again.");
        } finally {
            sendRequestButton.disabled = false;
            sendRequestButton.textContent = label;
        }
    });
}

// =========================================================
// VYQIL — LOGO BUTTON (top centre): back to Home once signed in, otherwise to Welcome
// =========================================================

const globalLogoButton = document.getElementById("global-logo-btn");
if (globalLogoButton) {
    globalLogoButton.addEventListener("click", function () {
        const active = document.querySelector(".screen.active");
        const signedIn = !!(firebaseAuth.currentUser && firebaseAuth.currentUser.emailVerified);
        const inApp = active && VYRO_AUTH_SCREENS.indexOf(active.id) === -1;
        showScreen(signedIn && inApp ? homeScreen : welcomeScreen);
    });
}

// =========================================================
// HOME → RECEIVE
// =========================================================

const receiveButton = document.getElementById(
    "receive-btn"
);


if (receiveButton) {
    receiveButton.addEventListener(
        "click",
        function () {
            populateWalletSelectors();
            updateReceiveWalletDisplay();
            showScreen(receiveScreen);
        }
    );
}


// =========================================================
// RECEIVE NAVIGATION
// =========================================================

const receiveBackButton =
    document.getElementById(
        "receive-back-btn"
    );

const receiveHomeLogoButton =
    document.getElementById(
        "receive-home-logo-btn"
    );


if (receiveBackButton) {
    receiveBackButton.addEventListener(
        "click",
        function () {
            showScreen(homeScreen);
        }
    );
}


if (receiveHomeLogoButton) {
    receiveHomeLogoButton.addEventListener(
        "click",
        function () {
            showScreen(homeScreen);
        }
    );
}


// =========================================================
// =========================================================
// RECEIVE — COPY WALLET ADDRESS
// =========================================================

async function copyText(text, button) {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
        } else {
            const helper = document.createElement("textarea");
            helper.value = text;
            helper.style.position = "fixed";
            helper.style.opacity = "0";
            document.body.appendChild(helper);
            helper.select();
            document.execCommand("copy");
            helper.remove();
        }
        const original = button.textContent;
        button.textContent = "COPIED ✓";
        setTimeout(function () { button.textContent = original; }, 1500);
    } catch (error) {
        console.error("VYQIL COPY ERROR:", error);
        alert("Unable to copy. Please select the text and copy it manually.");
    }
}

const copyUsernameButton = document.getElementById("copy-username-btn");
if (copyUsernameButton) {
    copyUsernameButton.addEventListener("click", function () {
        const name = VYROWallet.getUsername();
        if (name) copyText("@" + name, copyUsernameButton);
    });
}

const copyReceiveButton = document.getElementById("copy-receive-btn");
if (copyReceiveButton) {
    copyReceiveButton.addEventListener("click", function () {
        const primary = receivePrimary();
        if (primary) copyText(primary.address, copyReceiveButton);
    });
}

const changeReceivingWalletButton = document.getElementById("change-receiving-wallet-btn");
if (changeReceivingWalletButton) {
    changeReceivingWalletButton.addEventListener("click", function () {
        showScreen(walletsScreen);
    });
}

// =========================================================
// 2FA CODE SCREEN — NAVIGATION
// =========================================================

const twoFactorCodeBackButton =
    document.getElementById(
        "two-factor-code-back"
    );


if (twoFactorCodeBackButton) {

    twoFactorCodeBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                twoFactorScreen
            );

        }
    );

}


// =========================================================
// 2FA CODE — VERIFY PLACEHOLDER
// =========================================================

const verifyTwoFactorCodeButton =
    document.getElementById(
        "verify-two-factor-code-btn"
    );


if (verifyTwoFactorCodeButton) {

    verifyTwoFactorCodeButton.addEventListener(
        "click",
        function () {

            const code =
                document.getElementById(
                    "two-factor-code"
                ).value.trim();


            if (!code) {

                alert(
                    "Please enter the security code."
                );

                return;

            }


            if (code.length !== 6) {

                alert(
                    "Please enter the 6-digit security code."
                );

                return;

            }


            alert(
                "Real email verification will be connected here."
            );

        }
    );

}


// =========================================================
// 2FA CODE — RESEND PLACEHOLDER
// =========================================================

const resendTwoFactorCodeButton =
    document.getElementById(
        "resend-two-factor-code-btn"
    );


if (resendTwoFactorCodeButton) {

    resendTwoFactorCodeButton.addEventListener(
        "click",
        function () {

            alert(
                "Real email code delivery will be connected here."
            );

        }
    );

}

// =========================================================
// VYQIL — CUSTOM POPUP SYSTEM
// =========================================================

window.alert = function (message) {

    if (window.VYROWalletConnectUI) window.VYROWalletConnectUI.hide();

    const existingModal =
        document.querySelector(
            ".vyro-modal-overlay"
        );

    if (existingModal) {

        existingModal.remove();

    }


    const overlay =
        document.createElement(
            "div"
        );

    overlay.className =
        "vyro-modal-overlay";


    const modal =
        document.createElement(
            "div"
        );

    modal.className =
        "vyro-modal";


    const logo =
        document.createElement(
            "div"
        );

    logo.className =
        "vyro-modal-logo";

    logo.textContent =
        "VYQIL";


    const messageElement =
        document.createElement(
            "div"
        );

    messageElement.className =
        "vyro-modal-message";

    messageElement.textContent =
        message;


    const button =
        document.createElement(
            "button"
        );

    button.className =
        "vyro-modal-button";

    button.type =
        "button";

    button.textContent =
        "OK";


    button.addEventListener(
        "click",
        function () {

            overlay.remove();

        }
    );


    modal.appendChild(
        logo
    );

    modal.appendChild(
        messageElement
    );

    modal.appendChild(
        button
    );

    overlay.appendChild(
        modal
    );

    document.body.appendChild(
        overlay
    );

};

// =========================================================
// VYQIL — PROFILE AVATAR
// =========================================================

const profileMenuButton =
    document.getElementById(
        "profile-menu-btn"
    );

const profileAvatarInitial =
    document.getElementById(
        "profile-avatar-initial"
    );

const profileMenuUsername =
    document.getElementById(
        "profile-menu-username"
    );


// =========================================================
// LOAD USERNAME
// =========================================================

const profileUsername =
    localStorage.getItem(
        "vyro_username"
    );


if (
    profileUsername &&
    profileAvatarInitial
) {

    const cleanUsername =
        profileUsername
            .replace(/^@/, "")
            .trim();

    if (cleanUsername) {

        profileAvatarInitial.textContent =
            cleanUsername
                .charAt(0)
                .toUpperCase();

    }
}


if (
    profileUsername &&
    profileMenuUsername
) {

    profileMenuUsername.textContent =
        "@" +
        profileUsername.replace(
            /^@/,
            ""
        );

}


// =========================================================
// PROFILE MENU — OPEN / CLOSE
// =========================================================
const profileDropdown =
    document.getElementById("profile-dropdown");

function closeProfileMenu() {
    if (!profileDropdown) return;

    profileDropdown.classList.remove("open");
    profileDropdown.setAttribute("aria-hidden", "true");

    if (profileMenuButton) {
        profileMenuButton.setAttribute("aria-expanded", "false");
    }
}

function positionProfileMenu() {
    if (!profileDropdown || !profileMenuButton) return;
    if (!profileDropdown.classList.contains("open")) return;

    const rect = profileMenuButton.getBoundingClientRect();
    const menuWidth = profileDropdown.offsetWidth || 210;
    const gap = 10;

    let left = rect.right - menuWidth;
    let top = rect.bottom + gap;

    left = Math.max(10, Math.min(left, window.innerWidth - menuWidth - 10));

    if (top + profileDropdown.offsetHeight > window.innerHeight - 10) {
        top = Math.max(10, rect.top - profileDropdown.offsetHeight - gap);
    }

    profileDropdown.style.position = "fixed";
    profileDropdown.style.left = left + "px";
    profileDropdown.style.right = "auto";
    profileDropdown.style.top = top + "px";
    profileDropdown.style.zIndex = "2147483647";
}

function openProfileMenu() {
    if (!profileMenuButton || !profileDropdown) return;

    if (profileDropdown.parentElement !== document.body) {
        document.body.appendChild(profileDropdown);
    }

    profileDropdown.classList.add("open");
    profileDropdown.setAttribute("aria-hidden", "false");
    profileMenuButton.setAttribute("aria-expanded", "true");

    positionProfileMenu();
}

if (profileMenuButton && profileDropdown) {
    profileMenuButton.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();

        if (profileDropdown.classList.contains("open")) {
            closeProfileMenu();
        } else {
            openProfileMenu();
        }
    });

    profileDropdown.addEventListener("click", function (event) {
        event.stopPropagation();
    });

    document.addEventListener("click", closeProfileMenu);

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            closeProfileMenu();
        }
    });

    window.addEventListener("resize", positionProfileMenu);
    window.addEventListener("scroll", positionProfileMenu, true);
}
// =========================================================
// VYQIL — PROFILE MENU ACTIONS
// =========================================================


// =========================================================
// PROFILE
// =========================================================

const profileMenuProfile =
    document.getElementById(
        "profile-menu-profile"
    );

const profileBackButton =
    document.getElementById(
        "profile-back-btn"
    );


if (profileMenuProfile) {

    profileMenuProfile.addEventListener(
        "click",
        function () {

            closeProfileMenu();

            showScreen(
                profileScreen
            );

            loadProfileInformation();

        }
    );

}


if (profileBackButton) {

    profileBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                homeScreen
            );

        }
    );

}


// =========================================================
// PROFILE INFORMATION
// =========================================================

function loadProfileInformation() {

    const usernameDisplay =
        document.getElementById(
            "profile-username-display"
        );

    const emailDisplay =
        document.getElementById(
            "profile-email-display"
        );


    const username =
        localStorage.getItem(
            "vyro_username"
        );


    if (
        username &&
        usernameDisplay
    ) {

        usernameDisplay.textContent =
            "@" +
            username.replace(
                /^@/,
                ""
            );

    }


    const user =
        firebaseAuth.currentUser;


    if (
        user &&
        emailDisplay
    ) {

        emailDisplay.textContent =
            user.email || "—";

    }

}


// =========================================================
// SETTINGS
// =========================================================

const profileMenuSettings =
    document.getElementById(
        "profile-menu-settings"
    );

const settingsBackButton =
    document.getElementById(
        "settings-back-btn"
    );


if (profileMenuSettings) {

    profileMenuSettings.addEventListener(
        "click",
        function () {

            closeProfileMenu();

            showScreen(
                settingsScreen
            );

        }
    );

}


if (settingsBackButton) {

    settingsBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                homeScreen
            );

        }
    );

}


// =========================================================
// SECURITY
// =========================================================

const profileMenuSecurity =
    document.getElementById(
        "profile-menu-security"
    );

const securityBackButton =
    document.getElementById(
        "security-back-btn"
    );


if (profileMenuSecurity) {

    profileMenuSecurity.addEventListener(
        "click",
        function () {

            closeProfileMenu();

            showScreen(
                securityScreen
            );

        }
    );

}


if (securityBackButton) {

    securityBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                homeScreen
            );

        }
    );

}


// =========================================================
// PROFILE MENU — RECENT TRANSACTIONS
// =========================================================
(function () {
    const btn = document.getElementById("profile-menu-history");
    if (!btn) return;
    btn.addEventListener("click", function () {
        if (typeof closeProfileMenu === "function") closeProfileMenu();
        loadTransactionHistory();
        showScreen(transactionHistoryScreen);
    });
})();

// =========================================================
// FAVORITES: usernames saved for quick sending (profile menu > FAVORITES)
// =========================================================
(function () {
    const screen = document.getElementById("favorites-screen");
    if (!screen) return;
    const listEl = document.getElementById("favorites-list"), emptyEl = document.getElementById("favorites-empty"), msgEl = document.getElementById("favorites-msg");
    const input = document.getElementById("favorites-input"), addBtn = document.getElementById("favorites-add-btn");
    function say(t, bad) { msgEl.textContent = t || ""; msgEl.style.color = bad ? "#ff6b6b" : ""; }
    async function load() {
        const FAVBTN = "flex:none;width:auto;min-height:28px;padding:4px 10px;font-size:11px;border-radius:8px";
        let names = [];
        try { names = await VYROPayments.loadFavorites(); } catch (e) { say("Could not load your favorites. Please try again.", true); }
        listEl.innerHTML = "";
        names.forEach(function (name) {
            const row = document.createElement("div"); row.className = "request-row";
            row.style.cssText = "display:flex;align-items:center;gap:6px;justify-content:space-between;padding:8px 12px";
            const label = document.createElement("div"); label.textContent = "@" + name; label.style.cssText = "font-weight:600;font-size:13px;flex:1;word-break:break-all";
            const send = document.createElement("button"); send.type = "button"; send.className = "primary-button request-btn"; send.textContent = "SEND"; send.style.cssText = FAVBTN;
            send.addEventListener("click", function () {
                showScreen(sendScreen);
                const r = document.getElementById("send-recipient");
                if (r) { r.value = name; r.dispatchEvent(new Event("input", { bubbles: true })); }
            });
            const recv = document.createElement("button"); recv.type = "button"; recv.className = "primary-button request-btn"; recv.textContent = "RECEIVE"; recv.style.cssText = FAVBTN;
            recv.addEventListener("click", function () {
                showScreen(requestMoneyScreen);
                const r = document.getElementById("request-username");
                if (r) { r.value = name; r.dispatchEvent(new Event("input", { bubbles: true })); }
            });
            const del = document.createElement("button"); del.type = "button"; del.className = "secondary-button request-btn"; del.textContent = "REMOVE"; del.style.cssText = FAVBTN;
            del.addEventListener("click", async function () {
                del.disabled = true;
                try { await VYROPayments.removeFavorite(name); say(""); } catch (e) { say(e.userFacing ? e.message : "Could not remove it.", true); }
                load();
            });
            row.appendChild(label); row.appendChild(send); row.appendChild(recv); row.appendChild(del); listEl.appendChild(row);
        });
        emptyEl.style.display = names.length ? "none" : "block";
    }
    async function add() {
        say(""); addBtn.disabled = true;
        try { const n = await VYROPayments.addFavorite(input.value); input.value = ""; say("Added @" + n + "."); }
        catch (e) { say(e.userFacing ? e.message : "Could not add that favorite.", true); }
        addBtn.disabled = false; load();
    }
    function open() { say(""); input.value = ""; load(); showScreen(screen); }
    const menu = document.getElementById("profile-menu-favorites"); if (menu) menu.addEventListener("click", open);
    addBtn.addEventListener("click", add);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); add(); } });
    const back = document.getElementById("favorites-back-btn"); if (back) back.addEventListener("click", function () { showScreen(homeScreen); });
    const logo = document.getElementById("favorites-home-logo-btn"); if (logo) logo.addEventListener("click", function () { showScreen(homeScreen); });
    attachUserSearch(input, document.getElementById("favorites-suggestions"));
})();

// =========================================================
// BUSINESS PAGE: set up VyqilPay for your business, requests from businesses, payments you made to businesses
// =========================================================
(function () {
    const screen = document.getElementById("business-screen");
    if (!screen) return;
    let loadId = 0;
    async function load() {
        const mine = ++loadId;
        const reqBox = document.getElementById("business-requests"), reqEmpty = document.getElementById("business-requests-empty");
        const payBox = document.getElementById("business-payments"), payEmpty = document.getElementById("business-payments-empty");
        let reqs = [], pays = [], failed = false;
        try { reqs = (await VYROPayments.loadRequests()).filter(function (r) { return r.kind === "biz" && r.direction === "incoming"; }); } catch (e) { failed = true; }
        try { pays = (await VYROPayments.loadHistory()).filter(function (t) { return t.businessPayment; }); } catch (e) { failed = true; }
        if (mine !== loadId) return;
        reqBox.innerHTML = ""; payBox.innerHTML = "";
        reqs.forEach(function (r) { try { reqBox.appendChild(requestRow(r)); } catch (e) { /* skip */ } });
        let refs = {}; try { refs = await VYROPayments.loadBizRefunds(pays); } catch (e) { /* refund marks are optional */ }
        if (mine !== loadId) return;
        pays.forEach(function (t) {
            try {
                payBox.appendChild(buildTransactionRow(t));
                const rf = refs[t.id];
                if (rf) {
                    const full = BigInt(rf.refunded) >= BigInt(Math.round(parseFloat(t.amount) * 1e6));
                    const note = document.createElement("div");
                    note.className = "transaction-row-subtitle";
                    note.style.cssText = "margin:-4px 0 10px 12px;font-weight:700;color:#2e9e5b";
                    note.textContent = "↩ " + (full ? "REFUNDED" : "PARTLY REFUNDED") + " $" + (Number(rf.refunded) / 1e6).toFixed(2) + " by " + (rf.businessName || "the business") + (rf.items && rf.items.length ? " · " + new Date(rf.items[rf.items.length - 1].at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
                    payBox.appendChild(note);
                }
            } catch (e) { /* skip */ }
        });
        reqEmpty.style.display = reqs.length ? "none" : "block";
        try {
            const dg = document.getElementById("business-diag"), u = firebaseAuth.currentUser;
            if (dg && u) dg.textContent = "Signed in as @" + ((window.VYROWallet && VYROWallet.getUsername && VYROWallet.getUsername()) || "?") + " (account ending " + u.uid.slice(-6) + "). Business requests found: " + reqs.length + (window.__bizInviteError ? ". Error: " + window.__bizInviteError : "") + ".";
        } catch (e) { /* diagnostic only */ }
        payEmpty.textContent = failed ? "Could not load everything. Close this screen and open it again." : "You have not paid a business yet.";
        payEmpty.style.display = (failed || !pays.length) ? "block" : "none";
    }
    window.refreshBusinessScreen = load;
    function open() { if (typeof closeProfileMenu === "function") closeProfileMenu(); load(); showScreen(screen); }
    window.openBusinessScreen = open;
    const m = document.getElementById("profile-menu-business"); if (m) m.addEventListener("click", open);
    const back = document.getElementById("business-back-btn"); if (back) back.addEventListener("click", function () { showScreen(homeScreen); });
    const logo = document.getElementById("business-home-logo-btn"); if (logo) logo.addEventListener("click", function () { showScreen(homeScreen); });
    const scan = document.getElementById("business-scan-btn"); if (scan) scan.addEventListener("click", function () { if (window.VYROBizPay) VYROBizPay.open(); });
})();

// =========================================================
// PROFILE MENU — WALLETS
// =========================================================

const profileMenuWallets =
    document.getElementById(
        "profile-menu-wallets"
    );

if (profileMenuWallets) {
    
    profileMenuWallets.addEventListener(
        "click",
        function() {
            
            closeProfileMenu();
            
            if (
                typeof VYROWallet !==
                "undefined"
            ) {
                
                const activeWallet =
                    VYROWallet.getActiveWallet();
                
                if (
                    typeof updateWalletScreen ===
                    "function"
                ) {
                    updateWalletScreen(
                        activeWallet
                    );
                }
            }
            
            showScreen(
                walletsScreen
            );
        }
    );
}


// =========================================================
// WALLETS — BACK BUTTON
// =========================================================

const walletsBackButton =
    document.getElementById(
        "wallets-back-btn"
    );


if (walletsBackButton) {

    walletsBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                homeScreen
            );

        }
    );

}


// =========================================================
// SECURITY — MANAGE 2FA
// =========================================================

const securityTwoFactorButton =
    document.getElementById(
        "security-2fa-btn"
    );


if (securityTwoFactorButton) {

    securityTwoFactorButton.addEventListener(
        "click",
        function () {

            showScreen(
                twoFactorScreen
            );

        }
    );

}


// =========================================================
// SECURITY — VERIFICATION WORD
// =========================================================

const changeVerificationWordButton =
    document.getElementById(
        "change-verification-word-btn"
    );

if (changeVerificationWordButton) {

    changeVerificationWordButton.addEventListener(
        "click",
        function () {

            showScreen(
                changeVerificationWordScreen
            );

        }
    );

}


const changeVerificationWordBackButton =
    document.getElementById(
        "change-verification-word-back-btn"
    );

if (changeVerificationWordBackButton) {

    changeVerificationWordBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                securityScreen
            );

        }
    );

}

// =========================================================
// WALLETS — CONNECT WALLET
// =========================================================

const connectWalletButton =
    document.getElementById(
        "connect-wallet-btn"
    );

if (connectWalletButton) {

    connectWalletButton.addEventListener(
        "click",
        function () {

            showScreen(
                connectWalletScreen
            );

        }
    );

}


const connectWalletBackButton =
    document.getElementById(
        "connect-wallet-back-btn"
    );

if (connectWalletBackButton) {

    connectWalletBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                walletsScreen
            );

        }
    );

}



// =========================================================
// VYQIL WALLET SYSTEM — INITIALIZE
// =========================================================

// wallet.js initializes itself and exposes VYROWallet.


// =========================================================
// WALLET CONNECTED — BACK
// =========================================================

const walletConnectedBackButton =
    document.getElementById(
        "wallet-connected-back-btn"
    );

if (walletConnectedBackButton) {

    walletConnectedBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                walletsScreen
            );

        }
    );

}





// =========================================================
// SETTINGS — CHANGE EMAIL
// =========================================================

const changeEmailButton =
    document.getElementById(
        "change-email-btn"
    );

if (changeEmailButton) {

    changeEmailButton.addEventListener(
        "click",
        function () {

            showScreen(
                changeEmailScreen
            );

        }
    );

}


const changeEmailBackButton =
    document.getElementById(
        "change-email-back-btn"
    );

if (changeEmailBackButton) {

    changeEmailBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                settingsScreen
            );

        }
    );

}




// =========================================================
// SETTINGS — CHANGE PASSWORD
// =========================================================

const changePasswordButton =
    document.getElementById(
        "change-password-btn"
    );

if (changePasswordButton) {

    changePasswordButton.addEventListener(
        "click",
        function () {

            showScreen(
                changePasswordScreen
            );

        }
    );

}


const changePasswordBackButton =
    document.getElementById(
        "change-password-back-btn"
    );

if (changePasswordBackButton) {

    changePasswordBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                settingsScreen
            );

        }
    );

}


// =========================================================
// SETTINGS — DELETE ACCOUNT
// =========================================================

const deleteAccountButton =
    document.getElementById(
        "delete-account-btn"
    );

if (deleteAccountButton) {

    deleteAccountButton.addEventListener(
        "click",
        function () {

            showScreen(
                deleteAccountScreen
            );

        }
    );

}


const deleteAccountBackButton =
    document.getElementById(
        "delete-account-back-btn"
    );

if (deleteAccountBackButton) {

    deleteAccountBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                settingsScreen
            );

        }
    );

}


// LOG OUT is handled in auth.js (Firebase sign-out + wallet/payment cleanup).

// =========================================================
// CHANGE EMAIL — SAVE
// =========================================================

const saveEmailButton =
    document.getElementById(
        "save-email-btn"
    );


if (saveEmailButton) {

    saveEmailButton.addEventListener(
        "click",
        async function () {

            const newEmail =
                document.getElementById(
                    "new-email"
                ).value.trim();

            const currentPassword =
                document.getElementById(
                    "current-password-email"
                ).value;


            // =====================================================
            // VALIDATE NEW EMAIL
            // =====================================================

            if (!newEmail) {

                alert(
                    "Please enter your new email address."
                );

                return;

            }


            // =====================================================
            // VALIDATE CURRENT PASSWORD
            // =====================================================

            if (!currentPassword) {

                alert(
                    "Please enter your current password."
                );

                return;

            }


            // =====================================================
            // GET CURRENT FIREBASE USER
            // =====================================================

            const user =
                firebaseAuth.currentUser;


            if (!user) {

                alert(
                    "Your account could not be found. Please log in again."
                );

                return;

            }


            // =====================================================
            // MAKE SURE EMAIL IS ACTUALLY DIFFERENT
            // =====================================================

            if (
                user.email &&
                user.email.toLowerCase() ===
                newEmail.toLowerCase()
            ) {

                alert(
                    "The new email address must be different from your current email."
                );

                return;

            }


            try {

                // =================================================
                // RE-AUTHENTICATE USER
                // =================================================

                const credential =
                    firebase.auth.EmailAuthProvider.credential(
                        user.email,
                        currentPassword
                    );


                await user.reauthenticateWithCredential(
                    credential
                );


                // =================================================
// SEND VERIFICATION EMAIL FOR NEW ADDRESS
// =================================================

await user.verifyBeforeUpdateEmail(
    newEmail
);

                // =================================================
                // CLEAR FORM
                // =================================================

                document.getElementById(
                    "new-email"
                ).value = "";

                document.getElementById(
                    "current-password-email"
                ).value = "";


                // =================================================
                // SUCCESS MESSAGE
                // =================================================

                alert(
                    "We sent a verification link to your new address. " +
                    "Your email changes once you open that link."
                );


                // =================================================
                // RETURN TO PROFILE
                // =================================================

                showScreen(
                    profileScreen
                );


            } catch (error) {

                console.error(
                    "VYQIL CHANGE EMAIL ERROR:",
                    error
                );


                // =================================================
                // SPECIFIC FIREBASE ERRORS
                // =================================================

                if (
                    error.code ===
                    "auth/wrong-password" ||
                    error.code ===
                    "auth/invalid-credential"
                ) {

                    alert(
                        "The current password is incorrect."
                    );

                    return;

                }


                if (
                    error.code ===
                    "auth/email-already-in-use"
                ) {

                    alert(
                        "That email address is already being used by another account."
                    );

                    return;

                }


                if (
                    error.code ===
                    "auth/invalid-email"
                ) {

                    alert(
                        "Please enter a valid email address."
                    );

                    return;

                }


                if (
                    error.code ===
                    "auth/requires-recent-login"
                ) {

                    alert(
                        "For security, please log out and log back in before changing your email."
                    );

                    return;

                }


alert("Unable to change your email right now. Please try again.");

            }

        }
    );

}


// =========================================================
// CHANGE PASSWORD — SAVE
// =========================================================

const savePasswordButton =
    document.getElementById(
        "save-password-btn"
    );


if (savePasswordButton) {

    savePasswordButton.addEventListener(
        "click",
        async function () {

            const currentPassword =
                document.getElementById(
                    "current-password"
                ).value;

            const newPassword =
                document.getElementById(
                    "new-password"
                ).value;

            const confirmPassword =
                document.getElementById(
                    "confirm-new-password"
                ).value;


            // =====================================================
            // VALIDATE CURRENT PASSWORD
            // =====================================================

            if (!currentPassword) {

                alert(
                    "Please enter your current password."
                );

                return;

            }


            // =====================================================
            // VALIDATE NEW PASSWORD
            // =====================================================

            if (!newPassword) {

                alert(
                    "Please enter a new password."
                );

                return;

            }


            // =====================================================
            // CONFIRM NEW PASSWORD
            // =====================================================

            if (newPassword !== confirmPassword) {

                alert(
                    "The new passwords do not match."
                );

                return;

            }


            // =====================================================
            // GET CURRENT USER
            // =====================================================

            const user =
                firebaseAuth.currentUser;


            if (!user) {

                alert(
                    "Your account could not be found. Please log in again."
                );

                return;

            }


            try {

                // =================================================
                // RE-AUTHENTICATE USER
                // =================================================

                const credential =
                    firebase.auth.EmailAuthProvider.credential(
                        user.email,
                        currentPassword
                    );


                await user.reauthenticateWithCredential(
                    credential
                );


                // =================================================
                // UPDATE PASSWORD
                // =================================================

                await user.updatePassword(
                    newPassword
                );


                // =================================================
                // CLEAR FORM
                // =================================================

                document.getElementById(
                    "current-password"
                ).value = "";

                document.getElementById(
                    "new-password"
                ).value = "";

                document.getElementById(
                    "confirm-new-password"
                ).value = "";


                // =================================================
                // SUCCESS
                // =================================================

                alert(
                    "Your password has been updated."
                );


                showScreen(
                    settingsScreen
                );


            } catch (error) {

                console.error(
                    "VYQIL CHANGE PASSWORD ERROR:",
                    error
                );


                if (
                    error.code ===
                    "auth/wrong-password" ||
                    error.code ===
                    "auth/invalid-credential"
                ) {

                    alert(
                        "The current password is incorrect."
                    );

                    return;

                }


                if (
                    error.code ===
                    "auth/weak-password"
                ) {

                    alert(
                        "Your new password is too weak. Please choose a stronger password."
                    );

                    return;

                }


                if (
                    error.code ===
                    "auth/requires-recent-login"
                ) {

                    alert(
                        "For security, please log out and log back in before changing your password."
                    );

                    return;

                }


                alert(
                    "Unable to change your password right now. Please try again."
                );

            }

        }
    );

}


// =========================================================
// CHANGE VERIFICATION WORD — SAVE
// =========================================================

const saveVerificationWordButton =
    document.getElementById(
        "save-verification-word-btn"
    );

if (saveVerificationWordButton) {

    saveVerificationWordButton.addEventListener(
        "click",
        async function () {

            const newWord =
                document.getElementById(
                    "new-verification-word"
                ).value
                    .trim()
                    .toUpperCase();


            if (!newWord) {

                alert(
                    "Please enter a verification word."
                );

                return;

            }


            const user =
                firebaseAuth.currentUser;


            if (!user) {

                alert(
                    "Your account could not be found. Please log in again."
                );

                return;

            }


            try {

                await firebaseDB
                    .collection("users")
                    .doc(user.uid)
                    .set(
                        {
                            verificationWord:
                                newWord
                        },
                        {
                            merge: true
                        }
                    );

                // The directory copy is what senders see when they look you up.
                const myName = (localStorage.getItem("vyro_username") || "").replace(/^@/, "");
                if (myName) {
                    try {
                        await firebaseDB.collection("usernames").doc(myName).update({ verificationWord: newWord });
                    } catch (syncError) {
                        console.warn("VYQIL: could not update the directory word:", syncError);
                    }
                }


                alert(
                    "Your verification word has been updated."
                );


                document.getElementById(
                    "new-verification-word"
                ).value = "";


                showScreen(
                    securityScreen
                );


            } catch (error) {

                console.error(
                    "VYQIL VERIFICATION WORD ERROR:",
                    error
                );


                alert(
                    "Unable to update your verification word."
                );

            }

        }
    );

}

// =========================================================
// TRANSACTION HISTORY
// =========================================================

const transactionHistoryBackButton =
    document.getElementById(
        "transaction-history-back-btn"
    );


if (transactionHistoryBackButton) {

    transactionHistoryBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                homeScreen
            );

        }
    );

}


// =========================================================
// HOME ACTIVITY — VIEW ALL
// =========================================================

const activityHeader =
    document.querySelector(
        ".activity-header"
    );


if (activityHeader) {

    activityHeader.addEventListener(
        "click",
        function () {

            loadTransactionHistory();

            showScreen(
                transactionHistoryScreen
            );

        }
    );

}

// =========================================================
// TRANSACTION DETAILS
// =========================================================

const transactionDetailsBackButton =
    document.getElementById(
        "transaction-details-back-btn"
    );


if (transactionDetailsBackButton) {

    transactionDetailsBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                transactionHistoryScreen
            );

        }
    );

}

// =========================================================
// PAYMENT SUCCESS
// =========================================================

const paymentSuccessHomeButton =
    document.getElementById(
        "payment-success-home-btn"
    );


if (paymentSuccessHomeButton) {

    paymentSuccessHomeButton.addEventListener(
        "click",
        function () {

            showScreen(
                homeScreen
            );

        }
    );

}


// =========================================================
// PAYMENT FAILED — SEND
// =========================================================

const paymentFailedBackButton =
    document.getElementById(
        "payment-failed-back-btn"
    );


if (paymentFailedBackButton) {

    paymentFailedBackButton.addEventListener(
        "click",
        function () {

            showScreen(
                sendScreen
            );

        }
    );

}


// =========================================================
// PAYMENT FAILED — HOME
// =========================================================

const paymentFailedHomeButton =
    document.getElementById(
        "payment-failed-home-btn"
    );


if (paymentFailedHomeButton) {

    paymentFailedHomeButton.addEventListener(
        "click",
        function () {

            showScreen(
                homeScreen
            );

        }
    );

}

// =========================================================
// HOME — VIEW ALL ACTIVITY
// =========================================================

const viewAllActivityButton =
    document.getElementById(
        "view-all-activity-btn"
    );

if (viewAllActivityButton) {

    viewAllActivityButton.addEventListener(
        "click",
        function () {

            console.log(
                "VYQIL: Opening transaction history."
            );

            loadTransactionHistory();

            showScreen(
                transactionHistoryScreen
            );

        }
    );

}

// =========================================================
// VYQIL — TRANSACTION HISTORY
// =========================================================

const transactionList =
    document.getElementById(
        "transaction-list"
    );

const transactionEmpty =
    document.getElementById(
        "transaction-empty"
    );


// =========================================================
// LOAD TRANSACTION HISTORY
// Sender-side records live under the user's own private path in Firestore.
// Rows are built with textContent only: values are never parsed as HTML.
// =========================================================

let historyLoadId = 0;

function formatMoney(text) {
    const parts = String(text).split(".");
    const whole = Number(parts[0] || "0").toLocaleString("en-US");
    const frac = (parts[1] || "").padEnd(2, "0");
    return whole + "." + frac;
}

function buildTransactionRow(transaction) {
    const sent = transaction.direction !== "received";

    const row = document.createElement("button");
    row.type = "button";
    row.className = "transaction-row " + (sent ? "is-sent" : "is-received");

    const icon = document.createElement("div");
    icon.className = "transaction-row-icon";
    icon.textContent = sent ? "↑" : "↓";

    const main = document.createElement("div");
    main.className = "transaction-row-main";

    const kind = document.createElement("div");
    kind.className = "transaction-row-kind";
    kind.textContent = sent ? "SENT" : "RECEIVED";

    const title = document.createElement("div");
    title.className = "transaction-row-title";
    title.textContent = (sent ? "To " : "From ") + (transaction.counterparty || transaction.recipient || "Unknown");

    const subtitle = document.createElement("div");
    subtitle.className = "transaction-row-subtitle";
    const when = transaction.time
        ? new Date(transaction.time).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
        : "";
    const status = transaction.status || "Pending";
    subtitle.textContent = (when ? when + " · " : "") + status;
    if (status === "Failed" || status === "Unverified") subtitle.classList.add("status-bad");
    const noteLine = transaction.note ? document.createElement("div") : null;
    if (noteLine) { noteLine.className = "transaction-row-subtitle"; noteLine.textContent = "\u201C" + String(transaction.note).slice(0, 80) + "\u201D"; }

    main.appendChild(kind);
    main.appendChild(title);
    main.appendChild(subtitle);
    if (noteLine) main.appendChild(noteLine);

    const amount = document.createElement("div");
    amount.className = "transaction-row-amount";
    amount.textContent = (sent ? "−" : "+") + (transaction.usdCents ? VYROPrice.fmtUsd(transaction.usdCents) : (transaction.amount || "0") + " " + (transaction.asset || "USDC"));

    row.appendChild(icon);
    row.appendChild(main);
    row.appendChild(amount);
    row.addEventListener("click", function () { openTransactionDetails(transaction); });
    return row;
}

async function loadTransactionHistory() {
    if (!transactionList) return;

    const myLoad = ++historyLoadId;
    let transactions = [];
    let failed = false;
    try {
        if (window.VYROPayments && firebaseAuth.currentUser) {
            transactions = await VYROPayments.loadHistory();
        }
    } catch (error) {
        failed = true;
        console.error("VYQIL: could not load history:", error);
    }

    // Several parts of the app ask for a refresh at once (for example the VIEW ALL button and
    // the header around it). Only the newest request may draw, so rows are never doubled.
    if (myLoad !== historyLoadId) return;

    transactionList.querySelectorAll(".transaction-row").forEach(function (row) { row.remove(); });

    if (transactionEmpty) {
        transactionEmpty.textContent = failed
            ? "Could not load your transactions. Close this screen and open it again to retry."
            : "No transactions yet.";
        transactionEmpty.style.display = (failed || transactions.length === 0) ? "block" : "none";
    }

    transactions.forEach(function (transaction) {
        transactionList.appendChild(buildTransactionRow(transaction));
    });
}
window.loadTransactionHistory = loadTransactionHistory;

// "Download my activity": your own payments as an Excel file (a tab for all payments and one for business payments).
document.addEventListener("click", async function (ev) {
    const btn = ev.target && ev.target.closest ? ev.target.closest("#export-history-btn") : null;
    if (!btn) return;
    const msg = document.getElementById("export-history-msg");
    const say = function (t) { if (msg) msg.textContent = t; };
    if (!window.VQXlsx || !window.VYROPayments || !firebaseAuth.currentUser) { say("Please sign in again, then try once more."); return; }
    btn.disabled = true; say("Collecting your payments (this checks each one on the blockchain, so it can take a moment)...");
    try {
        const list = await VYROPayments.loadHistory(200);
        const head = ["Date (UTC)", "Direction", "With", "Amount", "Asset", "Value in USD", "Status", "Note", "Network", "Transaction ID"];
        const row = function (t) {
            const amt = Number(t.amount);
            return [t.time ? new Date(t.time).toISOString().replace("T", " ").slice(0, 19) : "", t.type || "", t.counterparty || "", isFinite(amt) && String(t.amount).trim() !== "" ? amt : (t.amount || ""),
                t.asset || "USDC", t.usdCents ? Number(t.usdCents) / 100 : "", t.status || "", t.note || "", t.network || "Solana", t.id || ""];
        };
        const all = list.map(row), biz = list.filter(function (t) { return t.businessPayment; }).map(row);
        window.VQXlsx.save("vyqilpay-activity-" + new Date().toISOString().slice(0, 10) + ".xlsx", [
            { name: "Payments", rows: [head].concat(all) },
            { name: "Business payments", rows: [head].concat(biz) },
            { name: "About", rows: [["VyqilPay activity"], ["Saved", new Date().toISOString()], ["Payments included", list.length], ["Received payments show Confirmed only when this phone verified the transfer on the blockchain."], ["Up to your 200 most recent payments are included."]] }
        ]);
        say("Saved " + list.length + " payment" + (list.length === 1 ? "" : "s") + ".");
    } catch (e) { say("Could not make the file. Try again in a moment."); }
    btn.disabled = false;
});

// =========================================================
// VYQIL — TRANSACTION DETAILS
// =========================================================

function openTransactionDetails(transaction) {
    if (!transactionDetailsScreen) return;

    const sent = transaction.direction !== "received";
    const set = function (id, text) { const el = document.getElementById(id); if (el) el.textContent = text; };
    set("transaction-detail-status", transaction.status || "Pending");
    set("transaction-detail-type", transaction.type || "Sent");
    set("transaction-detail-party-label", sent ? "RECIPIENT" : "SENDER");
    set("transaction-detail-recipient", transaction.counterparty || transaction.recipient || "Unknown");
    set("transaction-detail-amount", transaction.usdCents ? VYROPrice.fmtUsd(transaction.usdCents) + " · " + (transaction.amount || "0") : (transaction.amount || "0"));
    set("transaction-detail-asset", transaction.asset || "USDC");
    set("transaction-detail-network", transaction.network || "Solana");
    set("transaction-detail-id", transaction.id || "Pending");
    const noteText = transaction.note ? String(transaction.note) : "";
    set("transaction-detail-note", noteText);
    ["transaction-detail-note", "transaction-detail-note-label"].forEach(function (id) { const el = document.getElementById(id); if (el) el.style.display = noteText ? "" : "none"; });

    const link = document.getElementById("transaction-detail-link");
    if (link) {
        if (transaction.id) { link.href = VYROPayments.explorerUrl(transaction.id, transaction.asset); link.style.display = "inline-block"; }
        else link.style.display = "none";
    }
    showScreen(transactionDetailsScreen);
}

// =========================================================
// HOME BALANCE
// Reads the active wallet's USDC (and SOL for fees) from the chain every time home is shown.
// =========================================================

let homeBalanceToken = 0;

async function refreshHomeBalance() {
    const amountEl = document.querySelector("#home-screen .balance-amount");
    const labelEl = document.querySelector("#home-screen .balance-label");
    const subEl = document.querySelector("#home-screen .balance-subtitle");
    if (!amountEl || !labelEl || !subEl || !window.VYROWallet || !window.VYROPayments) return;

    const token = ++homeBalanceToken;
    const wallet = VYROWallet.getActiveWallet();
    renderHomeBalances(token);

    if (!wallet) {
        labelEl.textContent = "TOTAL BALANCE";
        amountEl.textContent = "$0.00";
        subEl.textContent = "CONNECT A WALLET";
        return;
    }

    labelEl.textContent = String(wallet.provider || "WALLET").toUpperCase() + " BALANCE";
    try {
        const b = await VYROPayments.getBalances(VYROCoins.walletAddressFor(wallet, "USDC"), VYROCoins.walletAddressFor(wallet, "ETH"));
        if (token !== homeBalanceToken) return;
        // Everything is shown in dollars. SOL and ETH use the live price (read-only, display only).
        const usd = await homeUsd(b);
        if (token !== homeBalanceToken) return;
        amountEl.textContent = usd.total === null ? "—" : VYROPrice.fmtUsd(usd.total);
        subEl.textContent = usd.parts.length ? usd.parts.join(" · ") : "NO BALANCE FOUND";
    } catch (error) {
        if (token !== homeBalanceToken) return;
        console.error("VYQIL: could not read balance:", error);
        amountEl.textContent = "—";
        subEl.textContent = "BALANCE UNAVAILABLE · TAP TO RETRY" + (error && error.message ? " (" + String(error.message).replace(/\s+/g, " ").slice(0, 60) + ")" : "");
        subEl.style.cursor = "pointer";
        subEl.onclick = function () { subEl.onclick = null; subEl.style.cursor = ""; subEl.textContent = "…"; refreshHomeBalance(); };
    }
}

// Dollar value of the balances {usdc, sol, eth}. total is in cents (null when nothing could be priced).
async function homeUsd(b) {
    const parts = []; let total = 0, any = false;
    async function add(label, amount, asset) {
        if (amount === null || amount === undefined) return;
        if (asset === "USDC") { const c = Math.round(amount * 100); total += c; any = true; parts.push(label + " " + VYROPrice.fmtUsd(c)); return; }
        if (!(amount > 0)) { parts.push(label + " $0.00"); any = true; return; }
        try {
            const px = await VYROPrice.usdPerCoin(asset);
            const c = Math.round(amount * px.price * 100); total += c; any = true; parts.push(label + " " + VYROPrice.fmtUsd(c));
        } catch (e) { parts.push(label + " price unavailable"); }
    }
    await add("USDC", b.usdc, "USDC");
    return { total: any ? total : null, parts: parts };
}

window.refreshHomeBalance = refreshHomeBalance;

// Two balances on Home: the wallet that SENDS (and its coin) and the wallet that RECEIVES (and its coin).
async function coinBalance(wallet, coin) {
    const b = await VYROPayments.getBalances(VYROCoins.walletAddressFor(wallet, "USDC"), VYROCoins.walletAddressFor(wallet, "ETH"));
    const v = coin === "USDC" ? b.usdc : coin === "SOL" ? b.sol : b.eth;
    if (v === null || v === undefined) return "—";
    if (coin === "USDC") return VYROPrice.fmtUsd(Math.round(v * 100));
    try { const px = await VYROPrice.usdPerCoin(coin); return VYROPrice.fmtUsd(Math.round(v * px.price * 100)); }
    catch (e) { return Number(v).toFixed(coin === "ETH" ? 4 : 3) + " " + coin + " (dollar price unavailable)"; }
}

async function renderHomeBalances(token) {
    const box = document.getElementById("home-balances");
    if (!box || !window.VYROCoins) return;
    const sender = VYROWallet.getActiveWallet();
    await VYROCoins.loadReceive();
    const rp = receivePrimary();
    const receiver = rp ? walletForReceiveAddress(rp.coin, rp.address) : null;
    const rows = [
        { cls: "send", tag: "SEND", wallet: sender, coin: sender ? VYROCoins.getSendCoin(sender) : null },
        { cls: "receive", tag: "RECEIVE", wallet: receiver, coin: rp ? rp.coin : null }
    ];
    box.textContent = "";
    const els = rows.map(function (r) {
        const row = document.createElement("div");
        row.className = "home-bal " + r.cls;
        const tag = document.createElement("span");
        tag.className = "role-pill " + r.cls;
        tag.textContent = r.tag + (r.coin ? " " + r.coin : "");
        const name = document.createElement("span");
        name.className = "home-bal-name";
        name.textContent = r.wallet ? String(r.wallet.provider || "Wallet") : (r.coin ? "Wallet not connected here" : "Not set");
        const amt = document.createElement("span");
        amt.className = "home-bal-amt";
        amt.textContent = r.wallet && r.coin ? "…" : "—";
        row.appendChild(tag); row.appendChild(name); row.appendChild(amt);
        box.appendChild(row);
        return amt;
    });
    for (let i = 0; i < rows.length; i++) {
        if (!rows[i].wallet || !rows[i].coin) continue;
        try {
            let text;
            try { text = await coinBalance(rows[i].wallet, rows[i].coin); }
            catch (first) { await new Promise(function (r) { setTimeout(r, 1500); }); text = await coinBalance(rows[i].wallet, rows[i].coin); }  // one quiet retry
            if (token !== homeBalanceToken) return;
            els[i].textContent = text;
        } catch (e) {
            if (token !== homeBalanceToken) return;
            console.warn("VYQIL balance error:", e);
            const why = String((e && e.message) || e || "").replace(/\s+/g, " ").slice(0, 70);
            els[i].textContent = "unavailable (tap to retry)";
            els[i].title = why;
            els[i].style.cursor = "pointer";
            els[i].onclick = function () { renderHomeBalances(++homeBalanceToken); };
            const note = document.createElement("div");
            note.className = "home-bal-why";
            note.style.cssText = "font-size:.72rem;opacity:.7;width:100%;word-break:break-word";
            note.textContent = "Reason: " + (why || "unknown");
            els[i].parentNode.parentNode.insertBefore(note, els[i].parentNode.nextSibling);
        }
    }
}

// =========================================================
// TRANSACTION HISTORY INITIALIZATION
// =========================================================

loadTransactionHistory();



// Wallet module compatibility hook.
window.updateWalletScreen = function () {
    if (window.VYROWallet && typeof window.VYROWallet.updateUI === "function") {
        window.VYROWallet.updateUI();
    }
};
