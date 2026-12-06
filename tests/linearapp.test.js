// /app — только контент: план-факт (KPI недели: видео и подписчики по направлениям) и производство (этапы), стиль Linear
const fs = require('fs'), assert = require('assert');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = __dirname + '/../';
const html = fs.readFileSync(root + 'app/index.html', 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '');
const js = fs.readFileSync(root + 'app/app.js', 'utf8');
let n = 0; const ok = m => { n++; console.log('PASS ' + m); };
const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.message || e)));
const dom = new JSDOM(html, { url:'https://kz.test/app/', runScripts:'outside-only', pretendToBeVisual:true, virtualConsole:vc });
const w = dom.window; w.confirm = () => true; let promptVal = 'VPN'; w.prompt = () => promptVal; w.eval(js);
const app = w.kzApp, $ = s => w.document.querySelector(s), $$ = s => [...w.document.querySelectorAll(s)];
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles:true }));
const change = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('change', { bubbles:true })); };
const tick = () => new Promise(r => setTimeout(r, 0));

(async () => {
  // меню: только план-факт, производство, направления, настройки
  const side = $('#side').textContent;
  assert(side.includes('План-факт') && side.includes('Производство') && side.includes('Направления')); ok('меню контента');
  for (const x of ['Дорожная карта', 'Таймлайн', 'Рейтинг', 'Команды', 'Агент', 'Импорт', '12 недель', 'Мои задачи', 'Цикл']) assert(!side.includes(x), x);
  ok('лишнего в меню нет');
  assert($('#body').textContent.includes('Опубликовано') && !$('#body').textContent.includes('Подписчики')); ok('план-факт — только контент');
  assert(side.includes('Аккаунты')); ok('аккаунты — отдельный раздел');
  assert(!/Цикл \d/.test($('#top').textContent)); ok('циклов нет — неделя');

  // KPI недели без направлений
  click($('[data-kpi]')); change($('[data-kv="_"]'), '4'); click($('[data-ksave]'));
  const ws = app.mondayOf(app.today()); assert.equal(app.planOf(ws).vid, 4); assert.equal(app.weekStats(ws).plan, 4); ok('KPI видео на неделю');

  // новый ролик через окно
  click($('[data-new]')); assert($('[data-modal]')); $('[data-nt]').value = 'Ролик про VPN'; click($('[data-create]'));
  assert.equal(app.S.items.length, 1); assert.equal(app.S.items[0].stage, 'idea'); ok('создан ролик в «Идея»');

  // этапы двигают факт: сценарий, снято, опубликовано
  const it = app.S.items[0];
  app.setStage(it, 'shoot'); assert.equal(it.scr, app.today()); assert.equal(it.shot, ''); ok('ушёл со сценария — сценарий написан');
  app.setStage(it, 'edit'); assert.equal(it.shot, app.today()); ok('после съёмки — «снято»');
  app.setStage(it, 'pub'); let s = app.weekStats(ws); assert.equal(s.pub, 1); assert.equal(s.shot, 1); assert.equal(s.scr, 1); ok('опубликован — в факт недели');
  app.setStage(it, 'script'); s = app.weekStats(ws); assert.equal(s.pub + s.shot + s.scr, 0); ok('откат этапа снимает факт');
  for (let k = 0; k < 4; k++) app.setStage(app.newItem({ title:'R' + k }), 'pub');
  s = app.weekStats(ws); assert.equal(s.left, 0); assert.equal(s.light, 'g'); app.commit(); assert($('#body').textContent.includes('План недели выполнен')); ok('план выполнен — зелёный');

  // направление забирает KPI «весь контент»
  click($('[data-newdir]')); const d = app.S.dirs[0]; assert.equal(d.name, 'VPN'); assert.equal(app.S.plan[d.id].vid, 4); assert(!app.S.plan._); ok('направление и перенос KPI');

  // аккаунт и подписчики
  click($('[data-go="acc"]'));
  const f = $(`[data-addacc="${d.id}"]`); f.elements.p.value = 'telegram'; f.elements.h.value = 'https://t.me/vpn_channel';
  f.dispatchEvent(new w.Event('submit', { bubbles:true, cancelable:true })); assert.equal(d.accounts.length, 1); assert.equal(d.accounts[0].handle, 'vpn_channel'); ok('аккаунт по ссылке');
  const acc = d.accounts[0];
  app.setReading(acc, 1000, 'manual', app.addDays(ws, -1)); app.setReading(acc, 1150, 'manual');
  assert.equal(app.subStats(ws, app.addDays(ws, 6), d.id).fact, 150); ok('прирост за неделю от цифры накануне');
  click($('[data-kpi="subs"]')); change($(`[data-kv="${d.id}"]`), '200'); click($('[data-ksave]'));
  s = app.weekStats(ws, d.id); assert.equal(s.subPlan, 200); assert.equal(s.subFact, 150); ok('план-факт подписчиков');
  assert($('#body').textContent.includes('@vpn_channel')); ok('аккаунт в разделе «Аккаунты»');
  const inp = $(`[data-accval="${acc.id}"]`); change(inp, '1300'); assert.equal(app.weekStats(ws, d.id).subFact, 300); ok('цифра вручную');

  // KPI только для одной недели
  click($('[data-go="pf"]')); click($('[data-kpi]')); change($(`[data-kv="${d.id}"]`), '9'); $('input[name="ksc"][value="one"]').checked = true; click($('[data-ksave]'));
  assert.equal(app.planOf(ws).vid, 9); assert.equal(app.planOf(app.addDays(ws, 7)).vid, 4); assert.equal(app.planOf(ws).subs, 200); ok('KPI одной недели не трогает остальные и подписчиков');

  // автообновление через сервер
  const calls = []; app.setMetricsApi(async list => { calls.push(list); return { results:list.map(() => ({ followers:1500 })) }; });
  await app.pullMetrics(true); await tick();
  assert.equal(calls[0][0].handle, 'vpn_channel'); assert.equal(acc.log[acc.log.length - 1].v, 1500); assert.equal(acc.log[acc.log.length - 1].src, 'auto'); ok('автообновление подписчиков');
  app.setMetricsApi(async list => ({ results:list.map(() => ({ error:'not_configured' })) })); await app.pullMetrics(true);
  assert.equal(acc.err, 'not_configured'); app.ui.view = 'acc'; app.render(); assert($('#body').textContent.includes('автообновление не подключено')); ok('нет ключа — подсказка');

  // производство: доска и список
  click($('[data-go="prod"]')); assert.equal($$('.kcol').length, 6); ok('доска из 6 этапов');
  click($('[data-dsel=""]')); click($('[data-lay="list"]')); const st = $(`select[data-st="${it.id}"]`); change(st, 'pub'); assert.equal(it.stage, 'pub'); ok('этап из списка');
  click($('[data-lay="board"]'));

  // карточка ролика
  click($(`[data-open="${it.id}"]`)); assert($('.drawer')); change($('[data-ddir]'), d.id); assert.equal(it.dir, d.id); ok('карточка: направление');
  change($('[data-date="pub"]'), ''); assert.equal(it.stage, 'ready'); ok('стёрли дату выхода — снова «Готово к выходу»');
  click($(`[data-del="${it.id}"]`)); assert(!app.S.items.includes(it)); ok('удаление');

  // старые данные первой версии
  app.replaceState({ v:1, perWeek:6, weekPlans:{ [ws]:2 }, series:[{ id:'s1', name:'Блог', color:'#fff' }], items:[{ id:'x', n:1, title:'a', stage:'idea', ser:'s1' }] });
  assert.equal(app.S.dirs[0].name, 'Блог'); assert.equal(app.S.items[0].dir, 's1'); assert.equal(app.S.plan._.vid, 6); assert.equal(app.S.weeks[ws]._.vid, 2); ok('перенос первой версии');
  app.replaceState({ v:2, items:null }); assert(Array.isArray(app.S.items)); ok('починка состояния');

  // сервер: ник из ссылки, без ключей — not_configured
  const api = require(root + 'api/metrics.js');
  assert.equal(api.cleanHandle('https://www.instagram.com/kaizen.hub/'), 'kaizen.hub'); assert.equal(api.cleanHandle('@chan'), 'chan'); assert.equal(api.cleanHandle('bad nick!'), '');
  for (const k of ['TG_BOT_TOKEN', 'YOUTUBE_API_KEY', 'IG_GRAPH_TOKEN']) delete process.env[k];
  assert.equal((await api._one('telegram', 'chan')).error, 'not_configured'); assert.equal((await api._one('tiktok', 'chan')).error, 'manual'); ok('сервер метрик');
  let res = {}; const r = { status(c){ res.c = c; return r; }, json(b){ res.b = b; } };
  await api({ method:'POST', headers:{}, body:{ accounts:[] } }, r); assert.equal(res.c, 401); ok('сервер метрик — только после входа');

  assert.deepEqual(errors, []); ok('без ошибок');
  console.log(`\n${n} passed`); w.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
