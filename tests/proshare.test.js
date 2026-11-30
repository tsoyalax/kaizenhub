// Pro: доска по ссылке — исполнитель видит канбан, имена ответственных, «Мои задачи», двигает карточки, владелец видит перенос
const T = __dirname + '/'; const assert = require('assert'); let n = 0; const ok = m => { n++; console.log('PASS ' + m); };
const fs = require('fs'); const { JSDOM, VirtualConsole } = require('jsdom'); const { makeBackend } = require(T + 'fake-supabase');
const root = T + '../'; let html = fs.readFileSync(root + 'index.html', 'utf8');
const shim = fs.readFileSync(root + 'claude-shim.js', 'utf8'), cfg = fs.readFileSync(root + 'config.js', 'utf8');
html = html.replace(/<script src="https:\/\/cdn\.jsdelivr\.net[^>]*><\/script>/, '<script></script>').replace('<script src="/config.js"></script>', '<script>' + cfg + '</script>').replace('<script src="/claude-shim.js"></script>', '<script>' + shim + '</script>');
const wait = ms => new Promise(r => setTimeout(r, ms));
function openApp(be, uid, url, meta, keep){ const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.message||e).slice(0,200)));
  const dom = new JSDOM(html, { runScripts:'dangerously', url, pretendToBeVisual:true, virtualConsole:vc, beforeParse(w){ w.supabase = { createClient: () => be.client(uid, { meta }) };
    w.matchMedia = () => ({ matches:false, addEventListener(){}, removeEventListener(){}, addListener(){}, removeListener(){} }); w.scrollTo = () => {}; w.IntersectionObserver = class { observe(){} disconnect(){} unobserve(){} }; w.ResizeObserver = class { observe(){} disconnect(){} unobserve(){} }; w.HTMLElement.prototype.scrollIntoView = function(){}; w.kzReloadHook = () => {};
    if (keep) for (const k in keep) w.localStorage.setItem(k, keep[k]); } });
  return { w: dom.window, errors }; }
const dump = w => { const o = {}; for (let i = 0; i < w.localStorage.length; i++){ const k = w.localStorage.key(i); o[k] = w.localStorage.getItem(k); } return o; };
(async () => {
  const be = makeBackend(); const A = 'aaaaaaaa-0000-0000-0000-0000000000e1', B = 'bbbbbbbb-0000-0000-0000-0000000000e2';
  be.profiles.set(A, { id:A, name:'Владелец', email:'a@x.y' }); be.profiles.set(B, { id:B, name:'Аня Исполнитель', email:'b@x.y' });
  const o0 = openApp(be, A, 'https://kz.test/pro', { name:'Владелец' }); await wait(4500);
  o0.w.eval(`layer.innerHTML=''; db.onboarded=true; commit(); maybePick && maybePick()`); await wait(1500); const st = dump(o0.w); o0.w.close();
  const o = openApp(be, A, 'https://kz.test/pro', { name:'Владелец' }, st); await wait(5000); const E = x => o.w.eval(x);
  E(`layer.innerHTML=''; if (!infoBoards().length) createInfoBoard('Блог'); ui.view='production'; commit()`); await wait(1500);
  const pid = E('infoBoard().id'); console.log('board', pid, E('infoBoard().name'), E('db.prefs.kind'));
  E(`{ const p = infoBoard(); const s = p.stages[0]; s.subs = s.subs || []; s.subs.push({ id:'x1', name:'Задача Ани', done:false }, { id:'x2', name:'Чужая задача', done:false }); db.users.push({ id:'uAnya', name:'Аня Исполнитель', email:'b@x.y', status:'active' }); commit(); }`); await wait(1500);
  const code = await E(`createLink('${pid}', 'worker').then(() => infoBoard().share.links.slice(-1)[0].code)`); await wait(800);
  const g = openApp(be, B, 'https://kz.test/pro?invite=' + code, { name:'Аня Исполнитель' }); await wait(6000);
  const G = x => g.w.eval(x);
  assert.equal(G('ui.view'), 'mine'); assert.ok(G('GUEST')); ok('по ссылке человек попадает в общую доску');
  assert.ok(G(`!!app.querySelector('.kb-board .kb-card [data-kbnext]')`)); ok('видит канбан и может двигать карточки');
  assert.deepEqual(g.errors.filter(e => !/Not implemented/.test(e)), []);
  await wait(2500);
  E(`{ const p = infoBoard(); const s = p.stages[0]; const u = db.users.find(u => u.account_id === '${B}') || db.users.find(u=>u.name==='Аня Исполнитель'); u.account_id = '${B}'; const t = makeTask({ project_id:p.id, stage_id:s.id, substage_id:'x1', title:'Задача Ани', assignee_id:u.id }); t.due_date = addDays(today(), 3); db.tasks.push(t); commit(); }`); await wait(3500);
  const keepG = dump(g.w); g.w.close();
  const g2 = openApp(be, B, 'https://kz.test/pro', { name:'Аня Исполнитель' }, keepG); await wait(6000); const H = x => g2.w.eval(x);

  H(`ui.view='mytasks'; ui.tdDay='all'; render()`); await wait(300);
  assert.ok(/Задача Ани/.test(H('app.textContent')) && !/Чужая задача/.test(H('app.textContent'))); ok('«Мои задачи»: только назначенные ему');
  H(`ui.view='mine'; render()`); await wait(300);
  { const w = H(`[...app.querySelectorAll('.kb-card')].map(c=>c.querySelector('.kbx-t').textContent+'|'+(c.querySelector('.who-chip')?.textContent||'')).join(';')`); assert.ok(/Задача Ани\|АИВы/.test(w)); } ok('на общей доске видно ответственного: своя задача — «Вы»');
  g2.w.document.querySelector('[data-whodd]').click(); await wait(100); g2.w.document.querySelector('[data-kbwho="me"]').click(); await wait(200);
  assert.equal(H(`[...app.querySelectorAll('.kb-card .kbx-t')].map(b=>b.textContent).join(';')`), 'Задача Ани'); ok('фильтр «Мои задачи» оставляет на доске только его задачи');
  g2.w.document.querySelector('[data-whodd]').click(); await wait(100); g2.w.document.querySelector('[data-kbwho=""]').click(); await wait(200);
  assert.ok(/Чужая задача/.test(H('app.textContent'))); ok('«Все задачи» — снова видны и чужие');
  const x1 = H(`(()=>{ const b=[...app.querySelectorAll('.kb-card')].find(c=>/Задача Ани/.test(c.textContent)); b.querySelector('[data-kbnext]').click(); return 1; })()`); await wait(2500);
  assert.equal(E(`kbItems([infoBoard()]).find(i=>i.x.id==='x1').st`), 'doing'); ok('он перенёс карточку «В работу» — владелец видит это у себя');
  assert.deepEqual(g2.errors.filter(e => !/Not implemented/.test(e)), []); ok('без ошибок');
  console.log(`\nИтого: ${n} проверок прошло`); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
