// /app — отдельное приложение в стиле Linear: разбор плана .md, неделя, закрытие недели, звание
const fs = require('fs'), assert = require('assert');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = __dirname + '/../';
let html = fs.readFileSync(root + 'app/index.html', 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '');
const js = fs.readFileSync(root + 'app/app.js', 'utf8'), agentJs = fs.readFileSync(root + 'app/agent.js', 'utf8');
let n = 0; const ok = m => { n++; console.log('PASS ' + m); };
const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.message || e)));
const dom = new JSDOM(html, { url:'https://kz.test/app/', runScripts:'outside-only', pretendToBeVisual:true, virtualConsole:vc });
const w = dom.window; w.confirm = () => true; w.eval(js); w.eval(agentJs);
const app = w.kzApp;
const md = `# План
## 1. Построение медиахолдинга
### Главная цель
Свой трафик и сеть блогеров.
### Задачи
#### 1.1. Контент-ферма
**Этап 1. Ролики под VPN** — найм на паузе
**Критерий:** связка найдена
##### Нащупать ролики
- [ ] Выбрать нишу
  - заметка к пункту
- [x] Собрать референсы
**Этап 2. Масштабирование (на паузе)**
##### Найм
- [ ] Вакансия
#### 1.2. Meta VPN и блогеры (ждут)
- [ ] Список блогеров
  - подпункт
### Регулярные задачи
#### Каждую неделю
- [ ] Пятница — сводка просмотров
## 2. Личный блог — на холде
### Задачи
#### Фундамент
- [ ] Позиционирование
`;
(async () => {
  const dirs = app.parseMd(md);
  assert.equal(dirs.length, 2); ok('два направления');
  const [m, b] = dirs;
  assert.equal(m.goal, 'Свой трафик и сеть блогеров.'); ok('цель направления');
  assert.equal(b.status, 'hold'); assert.equal(b.name, 'Личный блог'); ok('«на холде» → статус, без хвоста в названии');
  assert.deepEqual(m.projects.map(p => [p.name, p.status]), [['Контент-ферма', 'active'], ['Meta VPN и блогеры', 'wait']]); ok('блоки и «(ждут)»');
  assert.deepEqual(m.stages.map(s => [s.name, s.paused]), [['Этап 1. Ролики под VPN', false], ['Этап 2. Масштабирование', true]]); ok('этапы: пауза только по жирной части');
  assert.equal(m.stages[0].crit, 'Критерий: связка найдена'); ok('критерий этапа');
  const t = m.tasks.find(x => x.title === 'Нащупать ролики');
  assert.equal(t.subs.length, 2); assert.equal(t.subs[0].n, 'заметка к пункту'); assert.equal(t.subs[1].done, true); assert.equal(t.st, m.stages[0].id); ok('задача-заголовок с подпунктами и этапом');
  assert.equal(m.tasks.find(x => x.title === 'Найм').st, m.stages[1].id); ok('задача второго этапа');
  const v = m.tasks.find(x => x.title === 'Список блогеров'); assert.equal(v.subs[0].t, 'подпункт'); ok('задача-чекбокс с подпунктом');
  assert.equal(m.regular.length, 1); assert.equal(m.regular[0].grp, 'Каждую неделю'); ok('регулярные задачи');

  app.importMd(md);
  const S = app.S;
  assert.equal(S.dirs.length, 2); assert.equal(S.issues.length, 4); ok('импорт: 2 направления, 4 задачи');
  assert.ok(/^ПМ-\d+$/.test(w.document.querySelector('.row .id').textContent)); ok('ключи задач вида ПМ-1');
  app.importMd(md); assert.equal(S.dirs.length, 2); ok('повторный импорт не задваивает');

  // неделя: берём задачи и закрываем
  const d = S.dirs[0]; d.metric = { name:'Просмотры', unit:'тыс.', start:0, target:100, log:[] };
  const wk = app.weekNow(); app.ui.view = 'week'; app.ui.wkSel = 0; app.render();
  w.document.querySelector('[data-plan]').click();
  const boxes = [...w.document.querySelectorAll('.scrim [name="i"]')];
  assert.equal(boxes.length, 3); ok('в неделю не предлагаются задачи направления на холде');
  boxes.forEach(x => x.checked = true); w.document.querySelector('[data-planf]').requestSubmit();
  assert.equal(S.issues.filter(i => i.wk === wk).length, 3); ok('задачи взяты в неделю');
  S.issues.find(i => i.wk === wk).status = 'done'; app.render();
  w.document.querySelector(`[data-close="${wk}"]`).click();
  w.document.querySelector(`[name="m:${d.id}"]`).value = '55';
  w.document.querySelector('[data-clf]').requestSubmit();
  assert.ok(S.weeks[wk].closed); assert.equal(S.weeks[wk].closed.done, 1); ok('неделя закрыта с итогом');
  if (wk < 12){ assert.equal(S.issues.filter(i => i.wk === wk + 1).length, 2); ok('несделанное перенесено на следующую'); }
  assert.equal(d.metric.log.at(-1).v, 55); assert.ok(/Платина/.test(w.document.querySelector('.toast').textContent)); ok('цифра цели записана, новое звание');

  // доска: колонки по статусу, перетаскивание меняет статус; круг — по доле подзадач
  app.ui.view = 'all'; app.ui.group = 'status'; app.render(); w.document.querySelector('[data-dpop]').click(); w.document.querySelector('#dpop [data-vl="board"]').click(); w.document.getElementById('dpop').remove();
  assert.deepEqual([...w.document.querySelectorAll('.kcol')].map(c => c.dataset.drop), ['status:backlog', 'status:todo', 'status:doing', 'status:done']); ok('доска: колонки статусов');
  const card = w.document.querySelector('.kcol[data-drop="status:todo"] .kc') || w.document.querySelector('.kc'); const cid = card.dataset.card;
  card.dispatchEvent(new w.Event('dragstart', { bubbles:true })); const col = w.document.querySelector('.kcol[data-drop="status:doing"] .kcol-b');
  col.dispatchEvent(new w.Event('dragover', { bubbles:true, cancelable:true })); col.dispatchEvent(new w.Event('drop', { bubbles:true, cancelable:true }));
  assert.equal(S.issues.find(i => i.id === cid).status, 'doing'); ok('перетаскивание карточки меняет статус');
  const it = S.issues.find(i => i.id === cid); it.subs = [{ id:'a', t:'1', done:true }, { id:'b', t:'2', done:false }, { id:'c', t:'3', done:false }, { id:'d', t:'4', done:false }]; app.render();
  const d1 = w.document.querySelector(`[data-card="${cid}"] .kc-t svg path`).getAttribute('d'); assert.ok(/A3\.5 3\.5 0 0 1 10\.50 7\.00Z/.test(d1), d1); ok('круг статуса — четверть при 1 из 4 подзадач');
  w.document.querySelector('[data-dpop]').click(); w.document.querySelector('#dpop [data-vl="list"]').click(); w.document.getElementById('dpop').remove();
  // фильтр как в Linear: поле → значения, плашка, сброс
  w.document.querySelector('[data-fpop=""]').click(); w.document.querySelector('#dpop [data-fk="status"]').click(); w.document.querySelector('#dpop [data-fv="doing"]').click(); w.document.getElementById('dpop').remove();
  const vis = [...w.document.querySelectorAll('.row')].map(r => S.issues.find(i => i.id === r.dataset.row).status);
  assert.ok(vis.length && vis.every(x => x === 'doing')); assert.ok(/Статус/.test(w.document.querySelector('.fchip').textContent)); ok('фильтр по статусу: плашка и только подходящие задачи');
  w.document.querySelector('[data-fclr="status"]').click(); assert.equal(w.document.querySelectorAll('.fchip').length, 0); ok('× убирает фильтр');
  w.document.querySelector('[data-dpop]').click(); const gs = w.document.querySelector('#dpop [data-vg]'); gs.value = 'pri'; gs.dispatchEvent(new w.Event('change', { bubbles:true }));
  w.document.querySelector('#dpop [data-vp="id"]').click(); w.document.getElementById('dpop').remove();
  assert.ok(/Без приоритета/.test(w.document.querySelector('#body').textContent)); assert.ok(w.document.querySelector('#body').classList.contains('hp-id')); ok('«Вид»: группировка по приоритету и скрытие свойств');
  app.ui.group = 'status'; app.ui.hide.clear(); app.render();
  // статус, история, метки, обновления направления
  const iss = S.issues.find(i => i.status !== 'done'); app.setStatus(iss, 'done');
  assert.ok(iss.doneAt && iss.subs.every(x => x.done) && /Статус/.test(iss.log.at(-1).t)); ok('«Готово» ставит дату, закрывает подпункты и пишется в историю');
  const lab = app.labelByName('срочно', true); app.applyProp(iss, 'labels', [lab.id]); assert.equal(app.labelByName('Срочно').id, lab.id); ok('метки находятся без учёта регистра');
  app.addUpdate(d, 'risk', 'Отстаём по найму'); assert.equal(app.lastUpd(d).health, 'risk'); ok('обновление направления с состоянием');
  // выбор нескольких и панель действий
  app.ui.view = 'all'; app.render(); const rowAt = k => w.document.querySelectorAll('.row')[k];
  rowAt(0).dispatchEvent(new w.MouseEvent('click', { bubbles:true, metaKey:true })); rowAt(1).dispatchEvent(new w.MouseEvent('click', { bubbles:true, metaKey:true }));
  assert.equal(app.ui.pick.size, 2); assert.ok(w.document.querySelector('.bulk')); ok('⌘-клик выбирает задачи, появляется панель действий');
  app.ui.pick.clear(); app.palette(); assert.ok(w.document.querySelectorAll('.pal').length); w.document.querySelector('.scrim')?.remove(); ok('меню команд ⌘K открывается');
  // срок: своё окно выбора даты
  app.openIssue(iss.id); w.document.querySelector('[data-duepick]').click(); assert.ok(w.document.getElementById('dpop')); ok('срок открывает окно с календарём');
  const dd = w.document.querySelector('#dpop .dg button:not(.o)').dataset.dp; w.document.querySelector(`#dpop .dg [data-dp="${dd}"]`).click();
  assert.equal(iss.due, dd); assert.ok(!w.document.getElementById('dpop')); ok('выбор дня ставит срок и закрывает окно');
  app.ui.sel = null; app.render();
  // агент: Claude подменён, инструменты меняют данные, «Отменить» возвращает
  const tgt = S.issues.find(i => i.status === 'backlog'), key = app.issueKey(tgt), n0 = S.issues.length; let step = 0, sent = null;
  w.kzAgentTransport = async msgs => { sent = msgs; return step++ === 0
    ? { content:[{ type:'text', text:'Делаю' }, { type:'tool_use', id:'t1', name:'update_issues', input:{ updates:[{ key, status:'doing', add_labels:['агент'] }] } },
        { type:'tool_use', id:'t2', name:'create_issues', input:{ issues:[{ title:'Задача от агента', direction:d.key, priority:2 }] } },
        { type:'tool_use', id:'t3', name:'update_issues', input:{ updates:[{ key:'НЕТ-999', status:'done' }] } }], stop_reason:'tool_use' }
    : { content:[{ type:'text', text:'Готово' }], stop_reason:'end_turn' }; };
  w.kzAgent.open(); await w.kzAgent.send('возьми задачу в работу');
  assert.equal(app.findIssue(key).status, 'doing'); assert.equal(S.issues.length, n0 + 1); ok('агент меняет и создаёт задачи');
  assert.ok(/<состояние>/.test(JSON.stringify(sent[0].content))); ok('агент получает состояние приложения');
  const res = sent.at(-2).content.filter(b => b.type === 'tool_result'); assert.equal(res.length, 3); assert.ok(res[2].is_error); ok('все результаты инструментов одним сообщением, ошибка помечена');
  assert.equal(app.findIssue(key).log.at(-1).by, 'agent'); ok('правки агента видны в истории');
  w.document.querySelector('[data-ag-undo]').click(); assert.equal(app.findIssue(key).status, 'backlog'); assert.equal(app.S.issues.length, n0); ok('«Отменить изменения агента» возвращает данные');
  // стратегические задачи
  const pl = app.parseList('★ Запустить канал\n  - снять ролик\n[S] Найти инвестора\nОтветить на письма #стратегия\nОбычная');
  assert.deepEqual(pl.map(x => [x.t, x.kind]), [['Запустить канал', 'strat'], ['Найти инвестора', 'strat'], ['Ответить на письма', 'strat'], ['Обычная', '']]); assert.equal(pl[0].subs.length, 1); ok('импорт: ★, [S], #стратегия — стратегическая, метка убирается из названия');
  const si = app.S.issues.find(i => i.status !== 'done' && !app.isStrat(i)); app.openIssue(si.id); const ks = w.document.querySelector('.drawer select[data-set="kind"]'); ks.value = 'strat'; ks.dispatchEvent(new w.Event('change', { bubbles:true }));
  assert.ok(app.isStrat(si) && /Тип: стратегическая/.test(si.log.at(-1).t)); ok('тип задачи меняется в карточке и пишется в историю');
  app.ui.sel = null; app.ui.view = 'all'; app.ui.f = { kind:['strat'] }; app.render();
  const sv = [...w.document.querySelectorAll('.row')].map(r => app.S.issues.find(i => i.id === r.dataset.row));
  assert.ok(sv.length && sv.every(app.isStrat) && w.document.querySelector('.row .ico.strat')); ok('фильтр «Тип»: только стратегические, у строк ромб');
  app.ui.f = {}; app.ui.group = 'kind'; app.render(); assert.ok(/Стратегические/.test(w.document.querySelector('#body').textContent)); ok('группировка по типу'); app.ui.group = 'status';
  step = 0; const k2 = app.issueKey(app.S.issues.find(i => !app.isStrat(i) && i.status !== 'done' && i !== si));
  w.kzAgentTransport = async () => step++ === 0 ? { content:[{ type:'tool_use', id:'s1', name:'update_issues', input:{ updates:[{ key:k2, strategic:true, week:3 }] } }], stop_reason:'tool_use' } : { content:[{ type:'text', text:'ок' }], stop_reason:'end_turn' };
  await w.kzAgent.send('сделай стратегической'); assert.ok(app.isStrat(app.findIssue(k2))); assert.ok([...w.document.querySelectorAll('.agent .acts')].some(x => x.textContent.includes(`${k2} — стратегическая, неделя 3`))); ok('агент ставит тип и пишет журнал со значениями');
  // план по неделям: перенос в неделю
  app.ui.view = 'plan'; app.render(); assert.ok(w.document.querySelector('.kb.plan .kcol.inbox')); const pi = app.S.issues.find(i => !+i.wk && i.status !== 'done');
  // рейтинг: цель направления и новое значение
  app.S.dirs.forEach(x => { x.status = 'active'; }); app.S.dirs[1].metric = null; app.ui.view = 'rank'; app.render(); const ms = w.document.querySelector(`form[data-mset="${app.S.dirs[1].id}"]`); assert.ok(ms, 'нет формы цели');
  { ms.querySelector('[name=n]').value = 'Подписчики'; ms.querySelector('[name=s]').value = '0'; ms.querySelector('[name=t]').value = '1000'; ms.dispatchEvent(new w.Event('submit', { bubbles:true, cancelable:true }));
    const dm = app.S.dirs.find(x => x.metric && x.metric.name === 'Подписчики'); assert.ok(dm && +dm.metric.target === 1000); ok('рейтинг: цель направления задаётся прямо в строке');
    const mv = w.document.querySelector(`form[data-mval="${dm.id}"]`); mv.elements.v.value = '400'; mv.dispatchEvent(new w.Event('submit', { bubbles:true, cancelable:true }));
    assert.equal(app.metricNow(dm.metric), 400); assert.ok(w.document.querySelector('.rrow .tico')); ok('рейтинг: новое значение и иконка звания'); }
  // план по неделям: перетаскивание из «Не запланировано» в неделю 4
  app.newIssue({ title:'Без недели', dir:app.S.dirs[0].id, status:'backlog' }); app.ui.view = 'plan'; app.ui.f = {}; app.ui.layout = 'list'; app.render(); const pcard = w.document.querySelector('.kcol.inbox [data-card]'); assert.ok(pcard, 'нет карточек во «Не запланировано»'); const pcid = pcard.dataset.card;
  pcard.dispatchEvent(new w.Event('dragstart', { bubbles:true })); w.document.querySelector('[data-drop="wk:4"]').dispatchEvent(new w.Event('drop', { bubbles:true, cancelable:true }));
  const ci = app.S.issues.find(i => i.id === pcid); assert.equal(+ci.wk, 4); assert.notEqual(ci.status, 'backlog'); ok('план: карточка перетаскивается в неделю и становится «К выполнению»');
  // импорт списка в неделю
  app.ui.view = 'import'; app.render(); const ta = w.document.querySelector('[data-imptext]'); ta.value = '★ Важное\nМелочь\n  - пункт'; ta.dispatchEvent(new w.Event('input', { bubbles:true }));
  const iw = w.document.querySelector('[data-impwk]'); iw.value = '2'; iw.dispatchEvent(new w.Event('change', { bubbles:true })); const n1 = app.S.issues.length; w.document.querySelector('[data-impgo="list"]').click();
  const nw = app.S.issues.slice(n1); assert.deepEqual(nw.map(i => [i.title, i.kind || '', +i.wk, (i.subs || []).length]), [['Важное', 'strat', 2, 0], ['Мелочь', '', 2, 1]]); assert.equal(app.ui.view, 'week'); ok('импорт списка: в неделю, с подпунктами и типом, затем открывается неделя');
  for (const v of ['road', 'tl', 'rank', 'plan', 'my', 'all', 'settings', 'import', 'dir:' + d.id]){ app.ui.view = v; app.render(); }
  assert.equal(errors.length, 0, errors.join('\n')); ok('все экраны открываются без ошибок');
  assert.ok(JSON.parse(w.localStorage.getItem('kz-app-state')).dirs.length === 2); ok('без входа данные хранятся на устройстве');
  console.log(`\n${n} проверок пройдено`); process.exit(0);
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });
