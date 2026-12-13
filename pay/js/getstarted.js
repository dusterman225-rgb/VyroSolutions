// VyqilPay "Get started" guide: a short step by step popup shown once after a person first signs in,
// and any time they tap the small "?" button. It only explains; it never touches money or wallets.
(function () {
    "use strict";
    var STEPS = [
        { t: "Welcome to VyqilPay", b: "Send and receive dollars (USDC) by username. Every payment is approved in your own wallet, and VyqilPay never holds your money or your keys." },
        { t: "1. Get a wallet with USDC", b: "You need a crypto wallet such as Trust Wallet, with USDC on the Solana network. The full guide shows how to get one and buy USDC. Start with a small amount while you learn." },
        { t: "2. Connect your wallet", b: "Open the Wallet tab and tap Connect Wallet. Your wallet app opens and asks you to approve the connection. You will see your wallet's name and a shortened address when it works. On a new browser, tap Reconnect." },
        { t: "3. Send money", b: "Tap Send, type the person's @username and an amount, and check the fee. Read the name carefully before you continue, because payments cannot be reversed. Then approve it in your wallet." },
        { t: "4. Receive or ask for money", b: "Share your @username so people can pay you. To ask for a payment, use Request Money, and the other person will see it in their app." },
        { t: "5. Paying a business", b: "Scan the business's QR code or open its payment link, check the amount and the business name, then approve it in your wallet." },
        { t: "Stay safe", b: "Never share your seed phrase with anyone, including Vyqil. Double check every username. If something looks wrong, stop and read the guide's Fix problems section." }
    ];
    var uid = null, idx = 0, box = null, btn = null;

    function seenKey() { return "vyqil:tour:v1:" + uid; }
    function seen() { try { return !!localStorage.getItem(seenKey()); } catch (e) { return true; } }
    function mark() { try { localStorage.setItem(seenKey(), "1"); } catch (e) { /* ignore */ } }
    function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text) e.textContent = text; return e; }

    function close() { if (box) { box.remove(); box = null; } mark(); }
    function draw() {
        var s = STEPS[idx], card = box.firstChild; card.textContent = "";
        var top = el("div", "display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px");
        top.appendChild(el("span", "font-size:.8rem;letter-spacing:.08em;color:#64bcf7", "GET STARTED  " + (idx + 1) + " / " + STEPS.length));
        var x = el("button", "background:none;border:0;color:#9db7cc;font-size:1.4rem;line-height:1;cursor:pointer;padding:4px", "×"); x.type = "button"; x.setAttribute("aria-label", "Close guide"); x.onclick = close; top.appendChild(x);
        card.appendChild(top);
        card.appendChild(el("h2", "margin:4px 0 8px;font-size:1.25rem;color:#fff", s.t));
        card.appendChild(el("p", "margin:0 0 16px;line-height:1.5;color:#dceefd;font-size:.98rem", s.b));
        var dots = el("div", "display:flex;gap:6px;justify-content:center;margin-bottom:14px");
        STEPS.forEach(function (_, i) { dots.appendChild(el("span", "width:8px;height:8px;border-radius:50%;background:" + (i === idx ? "#64bcf7" : "#2a3a4a"))); });
        card.appendChild(dots);
        var row = el("div", "display:flex;gap:10px");
        if (idx > 0) { var bk = el("button", "flex:1;padding:12px;border-radius:10px;border:1px solid #2a3a4a;background:transparent;color:#dceefd;font-weight:700;cursor:pointer", "Back"); bk.type = "button"; bk.onclick = function () { idx--; draw(); }; row.appendChild(bk); }
        var last = idx === STEPS.length - 1;
        var nx = el("button", "flex:2;padding:12px;border-radius:10px;border:0;background:#64bcf7;color:#05070A;font-weight:800;cursor:pointer", last ? "Got it" : "Next"); nx.type = "button";
        nx.onclick = function () { if (last) close(); else { idx++; draw(); } }; row.appendChild(nx);
        card.appendChild(row);
        if (last) { var g = el("a", "display:block;text-align:center;margin-top:12px;color:#64bcf7;font-size:.9rem", "Open the full guide"); g.href = "guide.html"; g.target = "_blank"; g.rel = "noopener"; card.appendChild(g); }
        nx.focus();
    }
    function open() {
        if (box) return; idx = 0;
        box = el("div", "position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:16px");
        box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Get started with VyqilPay");
        box.appendChild(el("div", "background:#0C1117;border:1px solid #64bcf7;border-radius:16px;max-width:420px;width:100%;padding:18px;box-shadow:0 0 30px rgba(100,188,247,.25);font-family:inherit"));
        box.addEventListener("click", function (e) { if (e.target === box) close(); });
        document.addEventListener("keydown", function esc(e) { if (e.key === "Escape" && box) { close(); document.removeEventListener("keydown", esc); } });
        document.body.appendChild(box); draw();
    }
    function helper() {
        if (btn) return;
        btn = el("button", "position:fixed;left:14px;bottom:14px;z-index:1000;width:40px;height:40px;border-radius:50%;border:1px solid #64bcf7;background:#0C1117;color:#64bcf7;font-size:1.2rem;font-weight:800;cursor:pointer", "?");
        btn.type = "button"; btn.title = "Get started guide"; btn.setAttribute("aria-label", "Get started guide"); btn.onclick = open; document.body.appendChild(btn);
    }
    function start() {
        if (!window.firebase || !firebase.auth) return;
        firebase.auth().onAuthStateChanged(function (u) {
            uid = u ? u.uid : null;
            if (!uid) { if (btn) { btn.remove(); btn = null; } if (box) { box.remove(); box = null; } return; }
            helper();
            if (!seen()) setTimeout(function () { if (uid && !seen()) open(); }, 1200);
        });
    }
    window.VyqilTour = { open: open };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
