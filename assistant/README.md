# Vyqil Assistant (vyqil.com/assistant)

Your personal AI assistant: chat, tasks, reminders, memory, and a history of everything it did.

The app is this folder. The AI gateway is a separate Cloudflare worker in `workers/vyqil-personal/`. It uses its own NEW Firebase project, not VyroSolutions or VyqilPay.

**Works now:** sign in (Google or email); free instant quick commands ("add task buy milk", "remind me in 2 hours to stretch", "mark done buy milk", "remember that I like tea", "what are my tasks"); AI chat tried in this order: Qwen, Gemini Flash Lite, DeepSeek, Claude Haiku (only models you add a key for are used); tasks and reminders; a daily briefing ("Your day" on Home, or type "briefing" in chat, free); notes you can search and the assistant can use ("note: ..." in chat); memory the assistant can only PROPOSE (you approve); a history where each action is "verified" only after the app read it back from the database; estimated usage and cost.

**Honest limits**
- Phone alerts: turn them on in Settings > Phone alerts. The server keeps each upcoming reminder's text and time until the alert is sent, so it is not hidden from the server the way end-to-end encrypted data would be. On iPhone the app must be added to the Home Screen first. Alerts only cover reminders due in the next 14 days, and the phone must have opened the app recently enough to have synced them.
- Usage and cost numbers are estimates written by the app, not billing-grade. The prices in `workers/vyqil-personal/src/providers.js` are unverified; check them and the model names in `wrangler.jsonc`.
- Data is encrypted in transit and at rest by Google, but not end-to-end encrypted.
- Sign-in and the database were only tested with pretend versions, not live. Test after setup.

## Setup, in order

1. **New Firebase project** (console.firebase.google.com). Authentication: turn on Google and Email/Password. Authentication > Settings > Authorized domains: add `vyqil.com`. Firestore Database: create. Firestore > Rules: paste all of `assistant/assistant-firestore.rules` and Publish. Project settings > Your apps > add a Web app and copy its settings into `assistant/firebase-config.js`.
2. **New Cloudflare worker** `vyqil-personal`: Workers & Pages > Create > import this GitHub repo, set the root directory to `workers/vyqil-personal`, deploy command `npx wrangler deploy`. In `workers/vyqil-personal/wrangler.jsonc` replace FIREBASE_PROJECT_ID with your NEW Firebase project id.
3. Put the worker's address (looks like `https://vyqil-personal.yourname.workers.dev`) into `window.ASSISTANT_API` in `assistant/firebase-config.js`.
4. **AI keys as Secrets** (worker > Settings > Variables and Secrets): `QWEN_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `ANTHROPIC_API_KEY`. Add any you have; one is enough. Never paste keys into chat or into repo files.
5. Optional: create a KV namespace and bind it as `USAGE` so the daily limit (40 AI requests per person) survives restarts.
6. Phone alerts need nothing extra: the worker makes its own alert key the first time someone turns them on. (Deploying from GitHub creates the small database for it automatically.)
7. Open vyqil.com/assistant, sign in, then Settings > "Assistant status" should list your models.

## Tests
From the repo root: `node workers/vyqil-personal/tests/run.js` (server) and `node workers/vyqil-personal/tests/smoke.js` (browser, needs Playwright).
