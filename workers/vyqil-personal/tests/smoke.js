// Browser smoke test with a pretend Firebase (in memory) and a pretend /api/chat. Run: node tests/smoke.js
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import http from 'http'; import fs from 'fs'; import path from 'path';
import { fileURLToPath } from 'url'; const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../assistant');
const srv = http.createServer((q, r) => { let u = q.url.split('?')[0].replace(/^\/assistant\/?/, '') || 'index.html'; let f = path.join(pub, u); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(8799);
const stub = `
(function(){
  var store={}, subs=[], n=0, authCb;
  function notify(){subs.forEach(function(s){s()})}
  function doc(p){return {id:p.split('/').pop(),path:p,
    get:function(){var d=store[p];return Promise.resolve({exists:!!d,data:function(){return d},id:p.split('/').pop()})},
    update:function(o){Object.assign(store[p],o);notify();return Promise.resolve()},
    delete:function(){delete store[p];notify();return Promise.resolve()}}}
  function cl(p){var f=null,w=null;var c={
    add:function(o){var id='d'+(++n);o=Object.assign({},o);if(o.createdAt==='TS')o.createdAt={toMillis:function(){return Date.now()}};store[p+'/'+id]=o;notify();return Promise.resolve(doc(p+'/'+id))},
    doc:function(i){return doc(p+'/'+i)},
    orderBy:function(){return c},limit:function(){return c},
    where:function(k,op,v){w=[k,v];return c},
    get:function(){return Promise.resolve(snap())},
    onSnapshot:function(cb){var s=function(){cb(snap())};subs.push(s);setTimeout(s,0);return function(){}}};
    function snap(){var ds=Object.keys(store).filter(function(k){return k.indexOf(p+'/')===0&&k.slice(p.length+1).indexOf('/')<0}).map(function(k){return {id:k.split('/').pop(),data:function(){return store[k]},ref:doc(k)}});
      if(w&&w[0]==='status')ds=ds.filter(function(d){return d.data().status===w[1]});
      return {docs:ds.reverse(),empty:!ds.length}}
    return c}
  var user={uid:'u1',email:'sam@example.com',displayName:'Sam',getIdToken:function(){return Promise.resolve('tok')},delete:function(){return Promise.resolve()}};
  window.firebase={initializeApp:function(){},
    auth:Object.assign(function(){return {onAuthStateChanged:function(cb){authCb=cb;window.__signIn=function(){cb(user)};setTimeout(function(){cb(null)},0)},signOut:function(){authCb(null);return Promise.resolve()},
      signInWithEmailAndPassword:function(){window.__signIn();return Promise.resolve()}}},{GoogleAuthProvider:function(){}}),
    firestore:Object.assign(function(){return {collection:function(){return {doc:function(){return {collection:function(n){return cl('u/'+n)}}}}},batch:function(){return {delete:function(){},commit:function(){return Promise.resolve()}}}}},{FieldValue:{serverTimestamp:function(){return 'TS'}}})};
  window.__store=store;
})();`;
const b = await chromium.launch(); const pg = await b.newPage(); const errs = [];
pg.on('pageerror', e => errs.push(e.message));
await pg.route('https://www.gstatic.com/**', r => r.fulfill({ body: '', contentType: 'text/javascript' }));
await pg.route('**/assistant/firebase-config.js', r => r.fulfill({ body: 'window.FIREBASE_CONFIG={apiKey:"abc",projectId:"p"};window.ASSISTANT_API="http://localhost:8799/w";' + stub, contentType: 'text/javascript' }));
let chatBody = null;
await pg.route('**/api/chat', async r => { chatBody = JSON.parse(r.request().postData()); const t = chatBody.text;
  const body = /oops/.test(t) ? { error: 'daily-limit', message: 'Daily limit reached.' } :
    /milk/.test(t) ? { reply: 'Added.', actions: [{ type: 'task.create', args: { title: 'Buy milk' } }], via: { provider: 'qwen' }, spent: [{ provider: 'qwen', model: 'qwen-flash', inTok: 100, outTok: 20, costUsd: 0.0001 }] } :
    { reply: 'I will remember.', actions: [{ type: 'memory.propose', args: { text: 'Likes tea' } }], via: { provider: 'gemini' }, spent: [] };
  r.fulfill({ status: body.error ? 429 : 200, contentType: 'application/json', body: JSON.stringify(body) }); });
await pg.route('**/api/health', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, projectSet: true, models: ['qwen'] }) }));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
await pg.goto('http://localhost:8799/assistant/'); await pg.waitForTimeout(300);
ok(await pg.locator('text=Continue with Google').count() === 1, 'sign-in screen shows');
await pg.evaluate(() => window.__signIn()); await pg.waitForTimeout(300);
ok(await pg.locator('text=Hello, Sam').count() === 1, 'home after sign-in');
await pg.click('nav >> text=Chat'); await pg.fill('textarea', 'add task buy milk please'); await pg.click('text=Send'); await pg.waitForTimeout(500);
ok(await pg.locator('text=Added.').count() === 1, 'assistant reply shown');
const hist = await pg.evaluate(() => Object.values(window.__store).filter(x => x.summary).map(x => x.status + ':' + x.summary));
ok(hist.some(h => h.startsWith('verified:Created task: Buy milk')), 'task created and verified: ' + hist.join('|'));
ok(chatBody && chatBody.context && Array.isArray(chatBody.context.tasks) && typeof chatBody.tz === 'number', 'request carries context and tz');
await pg.fill('textarea', 'i like tea'); await pg.click('text=Send'); await pg.waitForTimeout(500);
await pg.click('nav >> text=/Home/'); await pg.waitForTimeout(200);
ok(await pg.locator('text=Needs your approval').count() === 1, 'memory proposal waits for approval');
ok(await pg.evaluate(() => !Object.values(window.__store).some(x => x.source === 'approved')), 'nothing saved before approval');
await pg.click('button:has-text("Approve")'); await pg.waitForTimeout(300);
ok(await pg.evaluate(() => Object.values(window.__store).some(x => x.text === 'Likes tea' && x.source === 'approved')), 'approved memory saved');
await pg.click('nav >> text=Chat'); await pg.fill('textarea', 'oops'); await pg.click('text=Send'); await pg.waitForTimeout(400);
ok(await pg.locator('text=Daily limit reached.').count() === 1, 'server error message shown');
await pg.click('nav >> text=Tasks'); ok(await pg.locator('text=Buy milk').count() >= 1, 'task listed');
await pg.click('nav >> text=Memory'); ok(await pg.locator('text=Likes tea').count() === 1, 'memory listed');
await pg.click('nav >> text=History'); ok(await pg.locator('text=Verified').count() + await pg.locator('.badge.verified').count() >= 1, 'history shows verified');
await pg.click('nav >> text=Settings'); await pg.waitForTimeout(300);
ok(await pg.locator('text=AI models connected: qwen').count() === 1, 'settings shows status');
ok(await pg.locator('text=1 AI calls').count() === 1, 'usage counted');
ok(await pg.locator('h2:has-text("Phone alerts")').count() === 1, 'phone alerts card');
ok(await pg.locator('button:has-text("Turn on phone alerts")').count() + await pg.locator('text=cannot receive alerts').count() >= 1, 'phone alerts button or support note');
// notes
await pg.click('nav >> text=Notes'); await pg.waitForTimeout(200);
await pg.fill('input[placeholder^="Title"]', 'Gate'); await pg.fill('textarea[aria-label="Note text"]', 'The gate code is 4411'); await pg.click('button:has-text("Save note")'); await pg.waitForTimeout(400);
ok(await pg.locator('text=The gate code is 4411').count() === 1, 'note saved and listed');
ok(await pg.evaluate(() => Object.values(window.__store).some(x => x.summary && /^Saved a note/.test(x.summary) && x.status === 'verified')), 'note history verified');
await pg.fill('input[type=search]', 'zzz'); await pg.waitForTimeout(200);
ok(await pg.locator('text=No notes match.').count() === 1, 'search with no match');
await pg.fill('input[type=search]', 'gate'); await pg.waitForTimeout(200);
ok(await pg.locator('text=The gate code is 4411').count() === 1, 'search finds the note');
ok(await pg.evaluate(() => document.activeElement && document.activeElement.type === 'search'), 'search keeps focus while typing');
await pg.click('nav >> text=Chat'); await pg.fill('textarea', 'what is the gate code'); await pg.click('button:has-text("Send")'); await pg.waitForTimeout(500);
ok(chatBody.context.notes.length === 1 && /4411/.test(chatBody.context.notes[0].text), 'relevant note sent as context');
await pg.click('nav >> text=/Home/'); await pg.waitForTimeout(200);
ok(await pg.locator('h2:has-text("Your day")').count() === 1, 'briefing card on home');
// reminder due
await pg.evaluate(() => { const k = Object.keys(window.__store).find(k => window.__store[k].title === 'Buy milk'); window.__store[k].remindAt = Date.now() - 1000; window.__store[k].reminded = false; });
await pg.click('nav >> text=/Home/'); await pg.waitForTimeout(300);
ok(await pg.locator('text=Reminder: Buy milk').count() === 1, 'due reminder banner');
// text injection safety
await pg.evaluate(() => { window.__store['u/memories/x'] = { text: '<img src=x onerror=window.__pwn=1>', createdAt: { toMillis: () => 1 } }; });
await pg.click('nav >> text=Memory'); await pg.waitForTimeout(300);
ok(await pg.evaluate(() => !window.__pwn), 'html in data is shown as plain text');
console.log('page errors:', errs.length ? errs : 'none'); if (errs.length) fails++;
await b.close(); srv.close(); console.log(fails ? fails + ' FAILED' : 'all smoke checks passed'); process.exit(fails ? 1 : 0);
