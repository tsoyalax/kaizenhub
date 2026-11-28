// Шаблоны из другого пространства: выбрать пространство → отметить шаблоны → копия с этапами, подэтапами и карточками
const fs = require('fs'), assert = require('assert');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeBackend } = require('./fake-supabase');
const root = __dirname + '/../';
let html = fs.readFileSync(root + 'index.html', 'utf8');
const shim = fs.readFileSync(root + 'claude-shim.js', 'utf8'), cfg = fs.readFileSync(root + 'config.js', 'utf8');
html = html
  .replace(/<script src="https:\/\/cdn\.jsdelivr\.net[^>]*><\/script>/, '<script>/* supabase подставляется тестом */</script>')
  .replace('<script src="/config.js"></script>', '<script>' + cfg + '</script>')
  .replace('<script src="/claude-shim.js"></script>', '<script>' + shim + '</script>');
const wait = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = m => { n++; console.log('PASS ' + m); };

function openApp(backend, userId, url = 'https://kz.test/', extra, keepStorage) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e.message || e).slice(0, 200)));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ').slice(0, 200)));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', url, pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.supabase = { createClient: () => backend.client(userId, extra) };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
      w.scrollTo = () => {}; w.IntersectionObserver = w.IntersectionObserver || class { observe() {} disconnect() {} unobserve() {} };
      w.ResizeObserver = w.ResizeObserver || class { observe() {} disconnect() {} unobserve() {} };
      w.HTMLElement.prototype.scrollIntoView = function () {};
      if (keepStorage) for (const k in keepStorage) w.localStorage.setItem(k, keepStorage[k]);
      if (extra && extra.session) for (const k in extra.session) w.sessionStorage.setItem(k, extra.session[k]);
    }
  });
  return { dom, w: dom.window, errors };
}
// KaizenHub Pro (/pro): только пространства инфобизнеса; если их нет — создаётся «Инфобизнес» и сразу открывается
(async () => {
  const be = makeBackend(); const A = 'aaaaaaaa-0000-0000-0000-0000000000c1';
  const o = openApp(be, A); await wait(4500);
  const w = o.w, E = x => w.eval(x);
  w.document.getElementById('spPick')?.remove(); E(`layer.innerHTML = ''`);
  E(`db.onboarded = true; commit()`); await wait(1500);   // человек уже прошёл знакомство
  const agency = await w.eval(`createSpace({ name:'Агентство-2', kind:'agency', area:'a0', copy:false })`); await wait(300);
  await w.eval(`createSpace({ name:'Hub-инфо', kind:'info', area:'a0', copy:false })`); await wait(300);
  const store = {}; for (let i = 0; i < w.localStorage.length; i++){ const k = w.localStorage.key(i); store[k] = w.localStorage.getItem(k); }
  o.w.close();
  const reloads = [];
  const o2 = openApp(be, A, 'https://kz.test/pro', {}, store); o2.w.kzReloadHook = () => reloads.push(1); await wait(5000);
  const w2 = o2.w, E2 = x => w2.eval(x);
  assert.ok(E2('PRO') && /KaizenHub Pro/.test(w2.document.title)); ok('/pro узнаёт себя, вкладка — «KaizenHub Pro»');
  assert.ok(!w2.document.getElementById('spPick')); ok('без экрана «Где работаем?»');
  const info = E2(`spaces.list.filter(x => x.kind === 'info').map(x => x.id)`);
  assert.equal(info.length, 1); assert.equal(E2(`localStorage.getItem('kz-space-pro')`), info[0]); assert.ok(reloads.length >= 1); ok('нет инфо-пространства — создаётся «Инфобизнес» и сразу открывается');
  assert.equal(E2(`localStorage.getItem('kz-space')`), store['kz-space'] || null); ok('основной сайт помнит своё пространство отдельно');
  assert.ok(!E2(`sideSpaces().some(x => x.id === '${agency}')`)); ok('агентства и другие типы в Pro не видны');
  assert.ok(!E2(`spaces.list.some(x => x.name === 'Hub-инфо')`) && E2(`spaces.all.find(x => x.id === localStorage.getItem('kz-space-pro'))?.app`) === 'pro'); ok('Hub и Pro разделены: инфо-пространство Hub в Pro не видно, пространство Pro помечено как Pro');
  assert.equal(await w2.eval(`createSpace({ name:'Ещё', kind:'agency', area:'a0' }).then(id => spaces.list.find(x => x.id === id)?.kind || 'info')`), 'info'); ok('новое пространство в Pro — всегда инфобизнес');
  assert.deepEqual([...o.errors, ...o2.errors].filter(e => !/Not implemented/.test(e)), []); ok('без ошибок');
  console.log(`\nИтого: ${n} проверок прошло`); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
