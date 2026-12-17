# Vyqil Assistant

Your personal AI assistant: chat, tasks, reminders, memory, and a history of everything it did.

**What works in this first version**
- Sign in (Google or email), private to your account
- Chat. Quick commands are free and instant ("add task buy milk", "remind me in 2 hours to stretch", "mark done buy milk", "remember that I like tea", "what are my tasks")
- Everything else goes to AI models in this order: Qwen, then Gemini Flash Lite, then DeepSeek, then Claude Haiku (last fallback). Only models you add a key for are used
- Tasks, reminders, memory (the assistant can only PROPOSE memories; you approve them)
- History: every action marked "verified" only after the app read it back from the database
- Usage and estimated cost per AI company

**Honest limits**
- Reminders pop up only while the app is open. Alerts when it is closed need push notifications (a later step)
- The usage/cost numbers are estimates and are written by the app, so they are not billing-grade. Check real spending on each AI company's site
- The prices in `src/providers.js` are unverified. Check them and the model names in `wrangler.jsonc` before relying on them
- Your data is encrypted in transit and at rest by Google, but not end-to-end encrypted
- Sign-in and the database have only been tested with pretend versions here, not live. Test after setup

## Setup (in order)

**1. New Firebase project** (console.firebase.google.com): Add project. Then:
- Build > Authentication > Get started > turn on Google and Email/Password
- Authentication > Settings > Authorized domains: add your `vyqil-personal.<you>.workers.dev` address (and later your own domain)
- Build > Firestore Database > Create database
- Firestore > Rules: paste all of `firestore.rules`, then Publish
- Project settings (gear) > Your apps > add a Web app (`</>`). Copy the config values into `public/firebase-config.js`

**2. Project id**: in `wrangler.jsonc` replace the FIREBASE_PROJECT_ID placeholder with your new project's id.

**3. Cloudflare**: Workers & Pages > Create > Import a GitHub repository (this repo). Name `vyqil-personal`. Deploy command `npx wrangler deploy`.

**4. AI keys (secrets)**: Worker > Settings > Variables and Secrets > Add as **Secret**: `QWEN_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `ANTHROPIC_API_KEY`. Add any you have (one is enough). Never paste keys into chat or into files in the repo.

**5. Optional**: create a KV namespace, bind it as `USAGE`, so the daily limit (40 AI requests per person) survives restarts.

**6. Check**: open the site, sign in, Settings > "Assistant status" should list your models.

## Tests
`npm test` runs the server tests. `node tests/smoke.js` runs a browser test with a pretend database (needs Playwright).
