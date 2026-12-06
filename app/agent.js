// KaizenHub /app — AI-агент на Claude (⌘J). Разговор идёт через /api/agent, а инструменты выполняются здесь,
// над данными приложения (window.kzApp). Перед первым изменением в ответе делается снимок — «Отменить изменения агента».
(() => {
'use strict';
const A = () => window.kzApp;
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const MAX_STEPS = 14;
let conv = [];          // история для API: блоки ответа Claude храним без изменений (с размышлениями)
let feed = [];          // что показываем человеку
let busy = false, stop = false, open = false, undo = null;
try { feed = JSON.parse(sessionStorage.getItem('kz-agent-feed') || '[]'); } catch (e) {}

// ---------- поиск объектов по словам ----------
function dirOf(x){
  const S = A().S, q = norm(x); if (!q) throw new Error('Не указано направление');
  const d = S.dirs.find(d => norm(d.key) === q || norm(d.name) === q) || S.dirs.find(d => norm(d.name).includes(q) || q.includes(norm(d.name)));
  if (!d) throw new Error(`Нет направления «${x}». Есть: ${S.dirs.map(d => `${d.name} (${d.key})`).join(', ')}`);
  return d;
}
function blockOf(d, x){
  const q = norm(x); if (!q) return null;
  const p = (d.projects || []).find(p => norm(p.name) === q) || (d.projects || []).find(p => norm(p.name).includes(q) || q.includes(norm(p.name)));
  if (!p) throw new Error(`В «${d.name}» нет блока «${x}». Есть: ${(d.projects || []).map(p => p.name).join(', ') || 'нет блоков'}`);
  return p;
}
function stageOf(d, x){
  const q = norm(x); if (!q) return null;
  const s = (d.stages || []).find(s => norm(s.name) === q) || (d.stages || []).find(s => norm(s.name).startsWith(q) || norm(s.name).includes(q));
  if (!s) throw new Error(`В «${d.name}» нет этапа «${x}»`);
  return s;
}
function personOf(x){
  const q = norm(x); if (!q) return '';
  const p = A().S.people.find(p => norm(p.name) === q) || A().S.people.find(p => norm(p.name).includes(q));
  if (!p) throw new Error(`В команде нет «${x}». Добавьте человека в «Настройках»`);
  return p.id;
}
const issueOf = k => { const i = A().findIssue(k); if (!i) throw new Error(`Нет задачи ${k}`); return i; };
const okDate = s => s === '' || /^\d{4}-\d{2}-\d{2}$/.test(String(s));

// ---------- состояние для Claude ----------
function stateText(){
  const k = A(), S = k.S, n = k.defWeek();
  const compact = {
    сегодня: k.today(), старт_цикла: S.cycle.start, неделя_сейчас: k.weekNow(), открытая_неделя: n,
    недели: Object.fromEntries(Object.entries(S.weeks || {}).filter(([, w]) => w.goal || w.closed).map(([w, x]) => [w, { цель: x.goal || '', закрыта: x.closed ? `${x.closed.done}/${x.closed.total}` : '' }])),
    команда: S.people.map(p => p.name + (p.id === S.me ? ' (это человек, с которым ты говоришь)' : '')),
    метки: (S.labels || []).map(l => l.name),
    направления: S.dirs.map(d => ({ ключ:d.key, название:d.name, статус:d.status || 'active', цель:d.goal || '',
      метрика: d.metric ? `${d.metric.name}: ${k.metricNow(d.metric)} из ${d.metric.target} ${d.metric.unit || ''} (старт ${d.metric.start}), звание ${k.tierOf(k.metricPct(d.metric))[2]}` : null,
      обновление: k.lastUpd(d) ? `${k.lastUpd(d).health} ${k.lastUpd(d).at.slice(0, 10)}: ${String(k.lastUpd(d).text || '').slice(0, 200)}` : null,
      блоки: (d.projects || []).map(p => [p.name, p.status || 'active', p.start || '', p.end || ''].join(' | ')),
      этапы: (d.stages || []).map(s => s.name + (s.paused ? ' [пауза]' : '')),
      регулярные: (d.regular || []).length })),
    задачи: S.issues.map(i => { const d = k.dirById(i.dir); const s = (d?.stages || []).find(x => x.id === i.st);
      return [k.issueKey(i), (i.kind === 'strat' ? '★ ' : '') + i.title, i.status, 'p' + (i.pri || 0), i.wk ? 'нед' + i.wk : '', i.due || '', k.projById(i.proj)?.name || '', s ? s.name.replace(/^(Этап\s*\d+).*/i, '$1') : '',
        k.person(i.who)?.name || '', (i.labels || []).map(id => k.labById(id)?.name).filter(Boolean).join(','), (i.subs || []).length ? `${i.subs.filter(x => x.done).length}/${i.subs.length}` : ''].join(' | ').replace(/( \| )+$/, ''); })
  };
  return `<состояние>\nФормат задачи (★ — стратегическая): ключ | название | статус | приоритет | неделя | срок | блок | этап | исполнитель | метки | подзадачи\n${JSON.stringify(compact)}\n</состояние>`;
}

// ---------- инструменты ----------
// длинный журнал сворачиваем: «Изменено задач: 12» + раскрыть; ошибки всегда видны
function actsHtml(list){
  const li = x => `<div class="${x.no ? 'no' : ''}">${esc(x.t)}</div>`, ok = list.filter(x => !x.no), bad = list.filter(x => x.no);
  if (ok.length <= 4) return `<div class="acts">${list.map(li).join('')}</div>`;
  const verb = ok.every(x => /^Создана/.test(x.t)) ? 'Создано задач' : ok.every(x => /^[^\s]+-\d+ — /.test(x.t)) ? 'Изменено задач' : 'Изменений';
  return `<div class="acts"><details><summary><b>${verb}: ${ok.length}</b><span>показать</span></summary><div>${ok.map(li).join('')}</div></details>${bad.map(li).join('')}</div>`;
}
function applyIssue(i, f, by){
  const k = A(); const out = [];
  if (f.direction != null && f.direction !== ''){ const d = dirOf(f.direction); if (k.applyProp(i, 'dir', d.id, by)) out.push(`→ ${d.name}`); }
  const d = k.dirById(i.dir);
  if (f.title != null && f.title.trim() && f.title.trim() !== i.title){ k.logIt(i, `Название: ${f.title.trim()}`, by); i.title = f.title.trim(); out.push(`название «${i.title}»`); }
  if (f.description != null){ i.desc = String(f.description); k.logIt(i, 'Описание обновлено', by); out.push('описание'); }
  if (f.status != null){ if (!k.STATUS[f.status]) throw new Error(`Нет статуса ${f.status}`); if (k.setStatus(i, f.status, by)) out.push(k.STATUS[f.status][0].toLowerCase()); }
  if (f.priority != null){ if (k.applyProp(i, 'pri', Math.max(0, Math.min(4, +f.priority || 0)), by)) out.push(`приоритет: ${k.PRI.find(p => p[1] === i.pri)[0].toLowerCase()}`); }
  if (f.strategic != null){ if (k.applyProp(i, 'kind', f.strategic ? 'strat' : '', by)) out.push(f.strategic ? 'стратегическая' : 'обычная'); }
  if (f.week != null){ if (k.applyProp(i, 'wk', Math.max(0, Math.min(12, +f.week || 0)), by)) out.push(+i.wk ? `неделя ${i.wk}` : 'без недели'); }
  if (f.due != null){ if (!okDate(f.due)) throw new Error(`Срок ${f.due}: нужен формат YYYY-MM-DD`); if (k.applyProp(i, 'due', f.due, by)) out.push(i.due ? `срок ${k.fmt(i.due)}` : 'без срока'); }
  if (f.assignee != null){ if (k.applyProp(i, 'who', personOf(f.assignee), by)) out.push(k.person(i.who)?.name || 'без исполнителя'); }
  if (f.block != null){ const p = blockOf(d, f.block); if (k.applyProp(i, 'proj', p ? p.id : '', by)) out.push(`блок: ${k.projById(i.proj)?.name || 'без блока'}`); }
  if (f.stage != null){ const s = stageOf(d, f.stage); if (k.applyProp(i, 'st', s ? s.id : '', by)) out.push(s ? s.name.replace(/^(Этап\s*\d+).*/i, '$1') : 'без этапа'); }
  for (const t of f.add_subtasks || []) if (String(t).trim()){ (i.subs = i.subs || []).push({ id:k.uid(), t:String(t).trim(), done:false }); out.push(`+ «${String(t).trim()}»`); }
  for (const t of f.complete_subtasks || []){ const q = norm(t); const s = (i.subs || []).find(x => !x.done && (norm(x.t) === q || norm(x.t).startsWith(q) || norm(x.t).includes(q)));
    if (!s) throw new Error(`В ${k.issueKey(i)} нет открытой подзадачи «${t}»`); s.done = true; k.logIt(i, `Готово: ${s.t}`, by); out.push(`✓ «${s.t}»`); }
  if ((f.complete_subtasks || []).length && i.subs.every(x => x.done) && i.status !== 'done') k.setStatus(i, 'done', by);
  else if ((f.complete_subtasks || []).length && ['todo', 'backlog'].includes(i.status)) k.setStatus(i, 'doing', by);
  for (const n of f.add_labels || []){ const l = k.labelByName(n, true); if (l && !(i.labels || []).includes(l.id)){ i.labels = [...(i.labels || []), l.id]; k.logIt(i, `Метка: ${l.name}`, by); out.push(`метка ${l.name}`); } }
  for (const n of f.remove_labels || []){ const l = k.labelByName(n, false); if (l && (i.labels || []).includes(l.id)){ i.labels = i.labels.filter(x => x !== l.id); out.push(`− метка ${l.name}`); } }
  if (f.comment && String(f.comment).trim()){ k.logIt(i, String(f.comment).trim(), by, true); out.push('комментарий'); }
  return out;
}
const TOOLS = {
  create_issues({ issues }){
    const k = A(), made = [];
    for (const x of issues || []){
      if (!String(x.title || '').trim()) throw new Error('У задачи нет названия');
      const d = dirOf(x.direction); const i = k.newIssue({ dir:d.id, title:String(x.title).trim(), status:'todo' }); k.logIt(i, 'Создана агентом', 'agent');
      const { direction, subtasks, labels, ...rest } = x;
      try { applyIssue(i, { ...rest, add_subtasks:subtasks, add_labels:labels }, 'agent'); } catch (e) { k.S.issues.splice(k.S.issues.indexOf(i), 1); throw e; }
      made.push(`${k.issueKey(i)} «${i.title}»`);
    }
    return { text:`Создано: ${made.join('; ')}`, acts:made.map(m => `Создана ${m}`) };
  },
  update_issues({ updates }){
    const k = A(), acts = [], res = [];
    for (const u of updates || []){ const i = issueOf(u.key); const { key, ...f } = u; const ch = applyIssue(i, f, 'agent');
      res.push(`${k.issueKey(i)}: ${ch.length ? ch.join(', ') : 'без изменений'}`); if (ch.length) acts.push(`${k.issueKey(i)} — ${ch.join(', ')}`); }
    return { text:res.join('\n'), acts };
  },
  delete_issues({ keys }){
    const k = A(); const list = (keys || []).map(issueOf);
    if (!confirm(`Агент хочет удалить ${list.length} задач:\n${list.map(i => `${k.issueKey(i)} ${i.title}`).join('\n')}\n\nУдалить?`)) return { text:'Человек отказался удалять.', acts:[] };
    k.S.issues = k.S.issues.filter(i => !list.includes(i)); if (list.some(i => i.id === k.ui.sel)) k.ui.sel = null;
    return { text:`Удалено: ${list.length}`, acts:list.map(i => `Удалена ${k.issueKey(i)}`) };
  },
  get_issue({ key }){
    const k = A(), i = issueOf(key), d = k.dirById(i.dir);
    return { text:JSON.stringify({ ключ:k.issueKey(i), название:i.title, описание:i.desc || '', статус:i.status, стратегическая:i.kind === 'strat', приоритет:i.pri || 0, неделя:i.wk || 0, срок:i.due || '', направление:d?.name, блок:k.projById(i.proj)?.name || '',
      подзадачи:(i.subs || []).map(s => (s.done ? '[x] ' : '[ ] ') + s.t + (s.n ? ` (${s.n})` : '')), история:(i.log || []).slice(-25).map(x => `${x.at.slice(0, 16)} ${x.by === 'agent' ? 'агент' : 'человек'}${x.c ? ' (комментарий)' : ''}: ${x.t}`) }), acts:[] };
  },
  set_week_goal({ week, goal }){ const k = A(); const w = +week; if (!(w >= 1 && w <= 12)) throw new Error('Неделя 1–12'); (k.S.weeks[w] = k.S.weeks[w] || {}).goal = String(goal || '').trim(); return { text:'Цель недели сохранена', acts:[`Цель недели ${w}: ${goal}`] }; },
  create_direction({ name, goal, status }){
    const k = A(); if (!String(name || '').trim()) throw new Error('Нет названия');
    if (k.S.dirs.some(d => norm(d.name) === norm(name))) throw new Error('Такое направление уже есть');
    const d = { id:k.uid(), key:k.keyOf(name), name:String(name).trim(), goal:goal || '', status:status || 'active', color:k.COLORS[k.S.dirs.length % k.COLORS.length], projects:[], regular:[], stages:[], metric:null };
    k.S.dirs.push(d); return { text:`Создано направление ${d.name} (${d.key})`, acts:[`Новое направление «${d.name}»`] };
  },
  update_direction({ direction, name, goal, status, health, update_text }){
    const k = A(), d = dirOf(direction), acts = [];
    if (name && name.trim() !== d.name){ d.name = name.trim(); acts.push(`«${d.name}»: новое название`); }
    if (goal != null && goal !== d.goal){ d.goal = goal; acts.push(`«${d.name}»: цель`); }
    if (status && status !== d.status){ if (!k.DSTAT[status]) throw new Error('Нет такого статуса'); d.status = status; acts.push(`«${d.name}»: ${k.DSTAT[status][0].toLowerCase()}`); }
    if (health || update_text){ const h = health || k.lastUpd(d)?.health || 'on'; if (!k.HEALTH[h]) throw new Error('health: on, risk или off'); k.addUpdate(d, h, update_text || '', 'agent'); acts.push(`«${d.name}»: обновление — ${k.HEALTH[h][0].toLowerCase()}`); }
    return { text:acts.length ? acts.join('\n') : 'Без изменений', acts };
  },
  upsert_block({ direction, name, new_name, status, start, end, note }){
    const k = A(), d = dirOf(direction); let p = null; try { p = blockOf(d, name); } catch (e) {}
    for (const x of [start, end]) if (x != null && !okDate(x)) throw new Error('Даты в формате YYYY-MM-DD');
    const isNew = !p; if (!p){ p = { id:k.uid(), name:String(name).trim(), status:'active', start:'', end:'', note:'' }; (d.projects = d.projects || []).push(p); }
    if (new_name) p.name = new_name.trim(); if (status) p.status = status; if (start != null) p.start = start; if (end != null) p.end = end; if (note != null) p.note = note;
    if (p.start && p.end && p.end < p.start) [p.start, p.end] = [p.end, p.start];
    return { text:`${isNew ? 'Создан' : 'Изменён'} блок «${p.name}»`, acts:[`${isNew ? 'Новый блок' : 'Блок'} «${p.name}»${p.start || p.end ? ` · ${k.fmt(p.start) || '—'} → ${k.fmt(p.end) || '—'}` : ''}`] };
  },
  set_stage({ direction, stage, paused }){ const d = dirOf(direction), s = stageOf(d, stage); if (!s) throw new Error('Нет этапа'); s.paused = !!paused; return { text:'Готово', acts:[`${s.name}: ${paused ? 'на паузе' : 'в работе'}`] }; },
  set_metric({ direction, name, unit, start, target, value }){
    const k = A(), d = dirOf(direction); const m = d.metric || (d.metric = { name:'', unit:'', start:0, target:0, log:[] }); const acts = [];
    if (name) m.name = name; if (unit != null) m.unit = unit; if (start != null) m.start = +start; if (target != null) m.target = +target;
    if (name || unit != null || start != null || target != null) acts.push(`Цель «${d.name}»: ${m.name} ${m.start} → ${m.target} ${m.unit || ''}`);
    if (value != null && isFinite(+value)){ const before = k.tierOf(k.metricPct(m)); (m.log = m.log || []).push({ d:k.today(), v:+value }); const after = k.tierOf(k.metricPct(m)); acts.push(`«${d.name}»: сейчас ${value} ${m.unit || ''}${after[0] > before[0] ? ` · новое звание «${after[2]}»` : ''}`); }
    return { text:acts.join('\n') || 'Без изменений', acts };
  },
  add_regular({ direction, text, group }){ const k = A(), d = dirOf(direction); if (!String(text || '').trim()) throw new Error('Пустой текст'); (d.regular = d.regular || []).push({ id:k.uid(), t:text.trim(), grp:group || '' }); return { text:'Добавлено', acts:[`Регулярная в «${d.name}»: ${text}`] }; },
  open_view({ view, direction, key, week }){
    const k = A(); k.ui.sel = null;
    if (view === 'direction'){ k.ui.view = 'dir:' + dirOf(direction).id; k.ui.group = 'proj'; }
    else if (view === 'issue'){ const i = issueOf(key); k.ui.sel = i.id; }
    else { k.ui.view = view; k.ui.group = 'status'; if (view === 'week') k.ui.wkSel = +week || 0; }
    return { text:'Открыто', acts:[], view:true };
  }
};
const CHANGES = new Set(['create_issues', 'update_issues', 'delete_issues', 'set_week_goal', 'create_direction', 'update_direction', 'upsert_block', 'set_stage', 'set_metric', 'add_regular']);

// ---------- разговор ----------
async function callApi(messages){
  if (window.kzAgentTransport) return window.kzAgentTransport(messages);     // для тестов
  if (!window.claude) throw { message:'Агент работает на сайте после входа в аккаунт.' };
  const agent = await window.claude.use('agent'); if (!agent) throw { message:'Агент недоступен — обновите страницу.' };
  return agent(messages);
}
async function send(text){
  if (busy || !text.trim()) return; busy = true; stop = false;
  feed.push({ k:'u', t:text.trim() }); paint();
  const mark = conv.length;
  pushUser([{ type:'text', text:stateText() }, { type:'text', text:text.trim() }]);
  let changed = false; const snap = A().snapshot();
  try {
    for (let step = 0; step < MAX_STEPS && !stop; step++){
      paint(true);
      const r = await callApi(conv);
      conv.push({ role:'assistant', content:r.content });
      const said = r.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
      if (said) feed.push({ k:'a', t:said });
      if (r.stop_reason === 'refusal'){ feed.push({ k:'err', t:'Claude отказался выполнять эту просьбу.' }); break; }
      if (r.stop_reason !== 'tool_use'){ if (r.stop_reason === 'max_tokens') feed.push({ k:'err', t:'Ответ оборвался — попросите продолжить.' }); break; }
      const results = [], acts = []; let view = false;
      for (const b of r.content.filter(b => b.type === 'tool_use')){
        const fn = TOOLS[b.name];
        try {
          if (!fn) throw new Error(`Нет инструмента ${b.name}`);
          if (!b.input || typeof b.input !== 'object') throw new Error('Неверные параметры');
          const out = fn(b.input); results.push({ type:'tool_result', tool_use_id:b.id, content:out.text });
          if (CHANGES.has(b.name) && out.acts.length) changed = true; acts.push(...out.acts.map(t => ({ t }))); if (out.view) view = true;
        } catch (e) { results.push({ type:'tool_result', tool_use_id:b.id, content:String(e.message || e), is_error:true }); acts.push({ t:String(e.message || e), no:true }); }
      }
      pushUser(results);
      if (acts.length) feed.push({ k:'acts', list:acts });
      if (changed || view) A().commit();
      paint(true);
    }
    if (stop) feed.push({ k:'err', t:'Остановлено.' });
  } catch (e) {
    // неудачный ход убираем из истории целиком: следующая попытка начнётся с целого разговора (данные Claude увидит в новом <состоянии>)
    conv.length = mark;
    feed.push({ k:'err', t:e.message || 'Не удалось связаться с агентом.' });
  }
  if (changed){ undo = snap; feed.push({ k:'undo' }); }
  busy = false; save(); paint();
}
// два сообщения человека подряд (например, после «Стоп») склеиваем в одно
function pushUser(blocks){ const last = conv.at(-1); if (last && last.role === 'user') last.content = [...(Array.isArray(last.content) ? last.content : [{ type:'text', text:last.content }]), ...blocks]; else conv.push({ role:'user', content:blocks }); }
const save = () => { try { sessionStorage.setItem('kz-agent-feed', JSON.stringify(feed.slice(-80))); } catch (e) {} };

// ---------- панель ----------
const SUGG = ['Вот мои задачи, разложи их по направлениям: …', 'Разложи все незапланированные задачи по 12 неделям', 'Спланируй эту неделю: 7 главных задач', 'Отметь сделанным: …', 'Что под риском и что застряло?'];
function paint(thinking){
  let el = $('#agentPanel');
  if (!open){ el?.remove(); return; }
  if (!el){ el = document.createElement('aside'); el.id = 'agentPanel'; el.className = 'agent'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'AI-агент');
    el.innerHTML = `<div class="ah"><i>✦</i>Агент<span class="sp"></span><button class="tbtn gh" data-ag-new title="Новый чат">Новый чат</button><button class="tbtn gh" data-ag-close aria-label="Закрыть">✕</button></div><div class="msgs"></div>
      <form data-ag-form><textarea placeholder="Попросите: «возьми в неделю всё по Контент-ферме», «перенеси ПМ-4 на пятницу»… (↵ — отправить)" aria-label="Сообщение агенту"></textarea><div class="row2"><small>Claude меняет данные сам — всё можно отменить</small><button class="tbtn pri" data-ag-send>Отправить</button></div></form>`;
    document.body.appendChild(el); }
  const box = $('.msgs', el);
  box.innerHTML = (feed.length ? '' : `<div class="hint">Я вижу все направления, задачи и недели и могу их менять: создавать и закрывать задачи, брать их в неделю, двигать сроки, писать обновления и цифры целей.</div><div class="sugg">${SUGG.map(s => `<button data-ag-sugg>${esc(s)}</button>`).join('')}</div>`)
    + feed.map((m, n) => m.k === 'u' ? `<div class="m u">${esc(m.t)}</div>` : m.k === 'a' ? `<div class="m a">${esc(m.t)}</div>` : m.k === 'err' ? `<div class="m a err">${esc(m.t)}</div>`
      : m.k === 'acts' ? actsHtml(m.list)
      : m.k === 'undo' && n === feed.length - 1 && undo ? `<button class="tbtn" data-ag-undo style="align-self:flex-start">↶ Отменить изменения агента</button>` : '').join('')
    + (busy || thinking ? `<div class="think">Думаю…</div>` : '');
  box.scrollTop = box.scrollHeight;
  const sb = $('[data-ag-send]', el); if (sb){ sb.textContent = busy ? 'Стоп' : 'Отправить'; sb.classList.toggle('pri', !busy); }
}
function toggle(v){ open = v ?? !open; paint(); if (open) setTimeout(() => $('#agentPanel textarea')?.focus(), 0); }
document.addEventListener('click', e => {
  const q = s => e.target.closest(s);
  { const b = q('[data-agent]'); if (b){ if (b.dataset.agent){ toggle(true); setTimeout(() => { const t = $('#agentPanel textarea'); if (t){ t.value = b.dataset.agent; t.focus(); } }, 0); return; } return toggle(); } }
  if (q('[data-ag-close]')) return toggle(false);
  if (q('[data-ag-new]')){ if (busy) return; conv = []; feed = []; undo = null; save(); return paint(); }
  if (q('[data-ag-undo]')){ if (undo && confirm('Вернуть данные к состоянию до изменений агента?')){ A().replaceState(undo); undo = null; feed.push({ k:'err', t:'Изменения агента отменены.' }); pushUser([{ type:'text', text:'(Человек отменил твои последние изменения кнопкой «Отменить».)' }]); save(); paint(); } return; }
  const sg = q('[data-ag-sugg]'); if (sg){ const t = $('#agentPanel textarea'); t.value = sg.textContent.replace(/…$/, ''); t.focus(); return; }
  if (q('[data-ag-send]') && busy){ e.preventDefault(); stop = true; return; }
});
document.addEventListener('submit', e => { if (!e.target.matches('[data-ag-form]')) return; e.preventDefault(); const t = $('textarea', e.target); const v = t.value; if (!v.trim() || busy) return; t.value = ''; send(v); });
document.addEventListener('keydown', e => { if (e.target.matches?.('#agentPanel textarea') && e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); e.target.closest('form').requestSubmit(); } if (e.key === 'Escape' && open && e.target.closest?.('#agentPanel')){ toggle(false); } });
window.kzAgent = { open:() => toggle(true), toggle:() => toggle(), send, get conv(){ return conv; }, get feed(){ return feed; }, tools:TOOLS, stateText };
})();
