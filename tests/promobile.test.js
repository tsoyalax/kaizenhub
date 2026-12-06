// KaizenHub Pro на телефоне (≤760px): своя мобильная версия — шапка, нижнее меню «Задачи / Карта / Ещё», список задач, листы снизу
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
function openApp(backend, userId, url, phone, keepStorage) {
  const errors = []; const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e.message || e).slice(0, 200)));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ').slice(0, 200)));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', url, pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.supabase = { createClient: () => backend.client(userId, {}) };
      // «телефон»: срабатывают запросы на узкий экран
      w.matchMedia = q => ({ matches: phone && /max-width:\s*(640|760)px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
      w.scrollTo = () => {}; w.scrollBy = () => {}; w.IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} };
      w.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
      w.HTMLElement.prototype.scrollIntoView = function () {};
      w.kzReloadHook = () => {};
      if (keepStorage) for (const k in keepStorage) w.localStorage.setItem(k, keepStorage[k]);
    }
  });
  return { dom, w: dom.window, errors };
}
const dump = w => { const o = {}; for (let i = 0; i < w.localStorage.length; i++){ const k = w.localStorage.key(i); o[k] = w.localStorage.getItem(k); } return o; };
(async () => {
  const be = makeBackend(); const A = 'aaaaaaaa-0000-0000-0000-0000000000d1';
  // первый вход в Pro: создаётся пространство «Инфобизнес»
  const o0 = openApp(be, A, 'https://kz.test/pro', true); await wait(4500);
  o0.w.eval(`layer.innerHTML = ''; db.onboarded = true; commit()`); await wait(1500);
  o0.w.eval(`maybePick && maybePick()`); await wait(1500);
  const store = dump(o0.w); o0.w.close();
  const o = openApp(be, A, 'https://kz.test/pro', true, store); await wait(5000);
  const w = o.w, d = w.document, E = x => w.eval(x), $ = s => d.querySelector(s);
  E(`layer.innerHTML = ''; db.onboarded = true; if (!isInfo()) { db.prefs.kind = 'info'; } if (!infoBoards().length) createInfoBoard('Блог'); ui.view = 'production'; commit()`); await wait(1500);
  assert.ok(E('PRO') && E('proM()') && d.body.classList.contains('pro-m')); ok('Pro на узком экране включает мобильную версию (body.pro-m)');
  assert.ok($('#pmTop') && $('#pmNav') && $('[data-pmbell]')); ok('своя шапка с колокольчиком и нижнее меню');
  const tabs = [...d.querySelectorAll('#pmNav button')].map(b => b.textContent.trim());
  assert.deepEqual(tabs, ['Главная', 'Карта', 'Ещё']); ok('нижнее меню: «Главная», «Карта», «Ещё»');
  assert.ok($('.pm-seg.kind-seg') && $('#pmTop [data-pmadd]') && !$('#pmFab')); ok('«Задачи»: переключатель колонок, «+» в шапке (как в KaizenHub)');
  const cols = [...d.querySelectorAll('#pmKb [data-pmcol]')].map(c => c.dataset.pmcol);
  assert.deepEqual(cols, ['in', 'todo', 'doing', 'done']); ok('«Задачи» — канбан: Входящие, К выполнению, В работе, Готово');
  assert.ok($('.pf-col.kb-col[data-pmcol="todo"] .kb-n') && $('[data-pmcol="todo"] [data-pmadd]') && $('.ip-row') && $('.kb-dbtn')); ok('элементы KaizenHub: колонки канбана, площадки, плитки отделов; «Добавить задачу» в «К выполнению»');
  // новая задача из листа снизу
  $('#pmTop [data-pmadd]').click(); await wait(100);
  assert.ok($('#layer .pm-sheet #pmAddF')); ok('«+» открывает лист «Новая задача»');
  $('#pmAName').value = 'Позвонить подрядчику';
  $('#pmAddF').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await wait(400);
  const card = [...d.querySelectorAll('.kb-card')].find(c => /Позвонить подрядчику/.test(c.textContent));
  assert.ok(card && !$('#layer .pm-sheet')); ok('задача добавлена и видна в списке, лист закрылся');
  // кружок слева — следующий статус
  card.querySelector('[data-kbnext]').click(); await wait(300);
  assert.equal(E(`kbItems(pmBoards()).find(i => i.x.name === 'Позвонить подрядчику').st`), 'doing'); ok('кнопка «В работу →» переводит задачу');
  assert.ok([...d.querySelectorAll('[data-pmcol="doing"] .kb-card')].some(c => /Позвонить подрядчику/.test(c.textContent))); ok('она переехала в колонку «В работе»');
  $('[data-pmst="doing"]').click(); await wait(50);
  assert.equal(E('ui.pmSt'), 'doing'); assert.equal($('.pm-seg [aria-pressed="true"]').dataset.pmst, 'doing'); ok('вкладка сверху перелистывает к колонке');
  // карточка задачи открывается нажатием
  [...d.querySelectorAll('.kb-card')].find(c => /Позвонить подрядчику/.test(c.textContent)).click(); await wait(300);
  assert.ok($('#taskLayer .modal')); ok('нажатие на задачу открывает её карточку');
  E(`taskLayer.innerHTML = ''`);
  // «Ещё»
  $('[data-pmmore]').click(); await wait(100);
  const views = [...d.querySelectorAll('#layer .pm-vl button')].map(b => b.textContent.trim());
  assert.ok(views.includes('Контент') && views.includes('Мои задачи')); ok('«Ещё» — лист с остальными разделами');
  E(`layer.innerHTML = ''`);
  // «Карта» — дорожная карта аккордеоном
  $('[data-pmview="w12"]').click(); await wait(300);
  assert.equal(E('ui.view'), 'w12'); assert.ok($('.pm-w12')); ok('«Карта» открывает дорожную карту в мобильном виде');
  E(`{ const w = w12(); w.start = today(); w.goal = 'Цель'; commit(); }`); await wait(300); E('render()'); await wait(200);
  {
    assert.equal(d.querySelectorAll('.w12-wk').length, 1); assert.ok(!$('.w12-wk').classList.contains('pm-shut')); ok('под дорогой — одна неделя, раскрыта');
    $('[data-w12pick="3"]').dispatchEvent(new w.MouseEvent('click', { bubbles:true })); await wait(200);
    assert.ok($('#w12w3') && !$('#w12w3').classList.contains('pm-shut')); ok('нажатие на неделю на дороге показывает её');
  }
  assert.deepEqual(o.errors.filter(e => !/Not implemented/.test(e)), []); ok('без ошибок');
  // компьютер — прежний вид
  const st2 = dump(w); w.close();
  const c = openApp(be, A, 'https://kz.test/pro', false, st2); await wait(4500);
  assert.ok(!c.w.document.body.classList.contains('pro-m') && !c.w.document.getElementById('pmNav')); ok('на широком экране Pro — прежний вид');
  c.w.close();
  // обычный KaizenHub на телефоне — без изменений
  const h = openApp(be, A, 'https://kz.test/', true, st2); await wait(4500);
  assert.ok(!h.w.document.body.classList.contains('pro-m') && !h.w.document.getElementById('pmNav')); ok('обычный KaizenHub на телефоне не меняется');
  console.log(`\nИтого: ${n} проверок прошло`); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
