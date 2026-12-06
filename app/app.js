// KaizenHub /app — отдельное приложение в стиле Linear: направления → блоки (проекты) → задачи, неделя цикла 12 недель,
// дорожная карта, таймлайн, рейтинг и закрытие недели. Вход и база — те же, что у KaizenHub (claude-shim.js),
// данные — отдельный документ data/users/<id>/app/state, KaizenHub и Launch PRO их не читают.
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const uid = () => Math.random().toString(36).slice(2, 10);
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const CAL_ICO = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="1.5" y="2.5" width="11" height="10" rx="2"/><path d="M1.5 5.5h11M4.5 1v3M9.5 1v3"/></svg>';
const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const diff = (a, b) => Math.round((parse(a) - parse(b)) / 864e5);
const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const fmtAt = s => { if (!s) return ''; const d = new Date(s); return `${d.getDate()} ${MON[d.getMonth()]}, ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmt = s => { if (!s) return ''; const d = parse(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const plural = (n, a, b, c) => { n = Math.abs(n) % 100; const k = n % 10; return n > 10 && n < 20 ? c : k > 1 && k < 5 ? b : k === 1 ? a : c; };
const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const mondayOf = s => { const d = parse(s); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return iso(d); };

// ---------- данные ----------
const STATUS = { backlog:['Бэклог', '#6B6B74'], todo:['К выполнению', '#9B9BA3'], doing:['В работе', '#F2C94C'], done:['Готово', '#5E6AD2'], canceled:['Отменено', '#6B6B74'] };
const ST_ORDER = ['doing', 'todo', 'backlog', 'done', 'canceled'];
const PRI = [['Без приоритета', 0], ['Срочно', 1], ['Высокий', 2], ['Средний', 3], ['Низкий', 4]];
const DSTAT = { active:['В работе', '#4CB782'], pause:['На паузе', '#F2C94C'], hold:['На холде', '#6B6B74'], wait:['Ждёт', '#5E9BE8'], done:['Завершено', '#5E6AD2'] };
const COLORS = ['#5E6AD2', '#F2994A', '#4CB782', '#BB87FC', '#EB5757', '#26B5CE', '#F2C94C', '#E066A6'];
const TIERS = [[0, 'bronze', 'Бронза'], [15, 'silver', 'Серебро'], [30, 'gold', 'Золото'], [50, 'plat', 'Платина'], [70, 'diamond', 'Алмаз'], [85, 'ruby', 'Рубин'], [100, 'pearl', 'Перламутр'], [120, 'legend', 'Легенда']];
const KEY = 'kz-app-state';
let S = null, ref = null, saveT = null, dirty = false, syncNote = '';
const blank = () => ({ v:1, cycle:{ start:mondayOf(today()) }, me:'', people:[], dirs:[], issues:[], weeks:{}, seq:{} });
const VIEW0 = (() => { try { return JSON.parse(localStorage.getItem('kz-app-view') || '{}'); } catch (e) { return {}; } })();
const ui = { view:'week', sel:null, q:'', group:VIEW0.group || 'status', side:false, wkSel:0, layout:localStorage.getItem('kz-app-layout') || 'list',
  f:{}, ord:VIEW0.ord || 'pri', showDone:VIEW0.showDone !== false, hide:new Set(VIEW0.hide || []) };
const savedGroup = () => { try { return JSON.parse(localStorage.getItem('kz-app-view') || '{}').group || 'status'; } catch (e) { return 'status'; } };
const saveView = () => { try { localStorage.setItem('kz-app-view', JSON.stringify({ group:ui.view.startsWith('dir:') ? savedGroup() : ui.group, ord:ui.ord, showDone:ui.showDone, hide:[...ui.hide] })); localStorage.setItem('kz-app-layout', ui.layout); } catch (e) {} };
try { Object.assign(ui, JSON.parse(sessionStorage.getItem('kz-app-ui') || '{}'), { sel:null }); } catch (e) {}
ui.pick = new Set(); ui.cur = null;

function save(){
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  dirty = true; clearTimeout(saveT); syncNote = 'Сохраняю…'; paintSync();
  saveT = setTimeout(async () => {
    if (!ref){ dirty = false; syncNote = 'Только на этом устройстве'; paintSync(); return; }
    try { await ref.set(S); dirty = false; syncNote = 'Сохранено'; } catch (e) { syncNote = 'Не сохранилось — повторю'; setTimeout(save, 4000); }
    paintSync();
  }, 500);
}
const commit = () => { save(); render(); };
const paintSync = () => { const el = $('#syncNote'); if (el) el.textContent = syncNote; };

// ---------- цикл 12 недель ----------
const cycStart = () => S.cycle.start;
const weekNow = () => Math.min(12, Math.max(1, Math.floor(diff(today(), cycStart()) / 7) + 1));
const weekStart = n => addDays(cycStart(), (n - 1) * 7);
const weekEnd = n => addDays(weekStart(n), 6);
const wk = n => (S.weeks[n] = S.weeks[n] || {});
const closed = n => !!S.weeks[n]?.closed;
const openWeek = () => { let n = 1; while (n <= 12 && closed(n)) n++; return Math.min(n, 12); };
const defWeek = () => Math.max(weekNow(), openWeek());
const weekIssues = n => S.issues.filter(i => +i.wk === n && i.status !== 'canceled');
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const weekScore = n => { const a = weekIssues(n); return a.length ? pct(a.filter(i => i.status === 'done').length, a.length) : null; };

// ---------- справочники ----------
const dirById = id => S.dirs.find(d => d.id === id);
const projById = id => { for (const d of S.dirs){ const p = (d.projects || []).find(x => x.id === id); if (p) return p; } return null; };
const dirOfProj = id => S.dirs.find(d => (d.projects || []).some(p => p.id === id));
const person = id => S.people.find(p => p.id === id);
const dirColor = d => d?.color || COLORS[Math.max(0, S.dirs.indexOf(d)) % COLORS.length];
const issueKey = i => `${dirById(i.dir)?.key || 'KZ'}-${i.n}`;
const stageOf = i => (dirById(i.dir)?.stages || []).find(s => s.id === i.st);
const initials = n => String(n || '?').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const keyOf = name => { const w = String(name).replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean); const k = (w.length > 1 ? w.map(x => x[0]).join('') : (w[0] || 'KZ').slice(0, 3)).toUpperCase().slice(0, 3);
  let out = k, i = 2; while (S.dirs.some(d => d.key === out)) out = k + i++; return out; };
// обновления направлений (как project updates в Linear): здоровье + короткий текст
const HEALTH = { on:['В графике', '#4CB782'], risk:['Под риском', '#F2C94C'], off:['Отстаём', '#EB5757'] };
const lastUpd = d => (d?.updates || []).at(-1);
const healthChip = (d, btn = true) => { const u = lastUpd(d); const h = HEALTH[u?.health];
  return `<${btn ? `button data-upd="${d.id}"` : 'span'} class="chip hl" title="${u ? esc(fmtAt(u.at)) : 'Обновлений ещё не было'}">${h ? `<span class="dot" style="background:${h[1]}"></span>${h[0]}` : '＋ Обновление'}</${btn ? 'button' : 'span'}>`; };
function addUpdate(d, health, text, by = 'me'){ (d.updates = d.updates || []).push({ id:uid(), at:new Date().toISOString(), health, text:String(text || '').trim(), wk:defWeek(), by }); }
const LCOLORS = ['#5E6AD2', '#F2994A', '#4CB782', '#BB87FC', '#EB5757', '#26B5CE', '#F2C94C', '#E066A6', '#9B9BA3'];
const labById = id => (S.labels || []).find(l => l.id === id);
function labelByName(name, create){
  const n = String(name || '').trim(); if (!n) return null; S.labels = S.labels || [];
  let l = S.labels.find(x => norm(x.name) === norm(n));
  if (!l && create){ l = { id:uid(), name:n, color:LCOLORS[S.labels.length % LCOLORS.length] }; S.labels.push(l); }
  return l;
}
// иконки меток: выбираются сами по названию, можно сменить в «Настройки → Метки»
const LICONS = {
  tag:'<path d="M2 8.6V3a1 1 0 0 1 1-1h5.6L14 7.4 7.4 14z"/><circle cx="5" cy="5" r="1"/>',
  play:'<circle cx="8" cy="8" r="6.5"/><path d="M6.5 5.5l4 2.5-4 2.5z"/>',
  video:'<rect x="1.5" y="4" width="9" height="8" rx="1.5"/><path d="M10.5 7l4-2v6l-4-2"/>',
  story:'<circle cx="8" cy="8" r="6.5" stroke-dasharray="3 2"/><circle cx="8" cy="8" r="2.5"/>',
  text:'<path d="M3 3.5h10M3 6.5h10M3 9.5h7M3 12.5h5"/>',
  image:'<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><circle cx="6" cy="6" r="1.2"/><path d="M2.5 12l3.5-3.5 3 3 2-2 2.5 2.5"/>',
  mic:'<rect x="6" y="1.5" width="4" height="8" rx="2"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5"/>',
  people:'<circle cx="6" cy="5.5" r="2.3"/><path d="M1.8 13.5c.6-2.4 2.3-3.6 4.2-3.6s3.6 1.2 4.2 3.6M11 3.4a2.2 2.2 0 0 1 0 4.2M12.2 10.2c1.1.5 1.8 1.6 2.1 3.3"/>',
  flame:'<path d="M8 14.5c2.8 0 4.5-1.9 4.5-4.4 0-2.8-2.3-4.4-3.2-7.6-1.6 1.4-1.9 3-1.6 4.4-1-.4-1.7-1.3-1.9-2.4-1.4 1.4-2.3 3.1-2.3 5.6 0 2.5 1.7 4.4 4.5 4.4z"/>',
  money:'<circle cx="8" cy="8" r="6.5"/><path d="M10 5.8c-.4-.7-1.1-1-2-1-1.2 0-2 .6-2 1.5 0 2.2 4 1.2 4 3.4 0 .9-.9 1.5-2 1.5-1 0-1.7-.4-2.1-1.1M8 3.5v1.3M8 11.2v1.3"/>',
  megaphone:'<path d="M2 6.5v3h2.5l6 3.5V3L4.5 6.5zM4.5 9.5l1 4h1.8l-.8-3.6M12.5 6.3a2.3 2.3 0 0 1 0 3.4"/>',
  bulb:'<path d="M6 12h4M6.5 14.5h3M8 1.5a4.5 4.5 0 0 0-2.7 8.1c.4.3.7.8.7 1.4h4c0-.6.3-1.1.7-1.4A4.5 4.5 0 0 0 8 1.5z"/>',
  phone:'<rect x="4.5" y="1.5" width="7" height="13" rx="1.5"/><path d="M7 12.3h2"/>',
  calendar:'<rect x="1.5" y="2.5" width="13" height="12" rx="2"/><path d="M1.5 6h13M5 1v3M11 1v3"/>',
  chart:'<path d="M2 14h12M4 11.5V8M7 11.5V4.5M10 11.5V9M13 11.5V6"/>',
  star:'<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/>',
  heart:'<path d="M8 13.8S2 10.3 2 6.3a3.2 3.2 0 0 1 6-1.7 3.2 3.2 0 0 1 6 1.7c0 4-6 7.5-6 7.5z"/>',
  rocket:'<path d="M9.5 2.2c2-.7 3.8-.7 4.3-.2s.5 2.3-.2 4.3L9 10.8 5.2 7zM5.2 7L3 6.7 1.8 8.3l2.7.8M9 10.8l.3 2.2-1.6 1.2-.8-2.7M3.5 12.5l-1 1"/><circle cx="10.6" cy="5.4" r="1.1"/>',
  book:'<path d="M2 3c2-.7 4-.7 6 .5 2-1.2 4-1.2 6-.5v10c-2-.7-4-.7-6 .5-2-1.2-4-1.2-6-.5zM8 3.5v10"/>',
  target:'<circle cx="8" cy="8" r="6.5"/><circle cx="8" cy="8" r="3.6"/><circle cx="8" cy="8" r=".9"/>',
  check:'<circle cx="8" cy="8" r="6.5"/><path d="M5.3 8.2l1.8 1.8 3.7-3.7"/>',
  link:'<path d="M6.7 9.3l2.6-2.6M7.2 4.6l1.2-1.2a2.7 2.7 0 0 1 3.8 3.8L11 8.4M8.8 11.4l-1.2 1.2a2.7 2.7 0 0 1-3.8-3.8L5 7.6"/>',
  bug:'<rect x="4.5" y="5" width="7" height="9" rx="3.5"/><path d="M6 5V3.8a2 2 0 0 1 4 0V5M1.5 9.5h3M11.5 9.5h3M2.5 5.5l2 1.5M13.5 5.5l-2 1.5M2.5 13.5l2-1.5M13.5 13.5l-2-1.5"/>'
};
const LAUTO = [[/reels|рилс|ролик|видео|шортс|shorts|youtube|ютуб|монтаж/, 'play'], [/сторис|stor/, 'story'], [/пост|текст|стать|сценар|копирайт|контент/, 'text'],
  [/фото|дизайн|картин|обложк|креатив|визуал/, 'image'], [/подкаст|голос|аудио|эфир|интервью/, 'mic'], [/найм|hr|команд|сотрудн|люди|блогер|подряд/, 'people'],
  [/срочн|горит|asap/, 'flame'], [/продаж|деньг|оплат|финанс|бюджет|выручк|доход|касс/, 'money'], [/реклам|трафик|таргет|маркетинг|продвиж|посев/, 'megaphone'],
  [/иде|гипотез|исслед|тест|эксперимент/, 'bulb'], [/звон|созвон|call/, 'phone'], [/встреч|событ|мероприят/, 'calendar'], [/аналит|отч[её]т|метрик|цифр|статист/, 'chart'],
  [/важн|приоритет|ключ/, 'star'], [/запуск|релиз|launch/, 'rocket'], [/обучен|курс|книг|учеб|урок/, 'book'], [/цел|kpi|план/, 'target'], [/ссылк|интеграц|партн|сотруднич/, 'link'],
  [/баг|ошибк|bug|фикс/, 'bug'], [/личн|здоров|семь|спорт/, 'heart'], [/готов|провер|ревью/, 'check']];
const labIcon = l => l?.icon && LICONS[l.icon] ? l.icon : (LAUTO.find(([r]) => r.test(norm(l?.name || '')))?.[1] || 'tag');
const icoSvg = (k, color, sz = 13) => `<svg class="lico" width="${sz}" height="${sz}" viewBox="0 0 16 16" fill="none" stroke="${color || 'currentColor'}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LICONS[k] || LICONS.tag}</svg>`;
const labIco = l => icoSvg(labIcon(l), l.color);
const labChip = (l, del) => `<span class="chip lab">${labIco(l)}${esc(l.name)}${del ? `<button class="x" data-labdel="${l.id}" aria-label="Убрать метку">×</button>` : ''}</span>`;
const labChips = i => (i.labels || []).map(labById).filter(Boolean).map(l => labChip(l)).join('');
// история задачи: кто и что поменял (как «Activity» в Linear); by: 'me' | 'agent'
function logIt(i, t, by = 'me', c = false){ (i.log = i.log || []).push({ at:new Date().toISOString(), by, t, ...(c ? { c:true } : {}) }); if (i.log.length > 200) i.log.splice(0, i.log.length - 200); }
function setStatus(i, v, by = 'me'){
  if (!STATUS[v] || i.status === v) return false;
  logIt(i, `Статус: ${STATUS[i.status]?.[0] || i.status} → ${STATUS[v][0]}`, by); i.status = v;
  if (v === 'done'){ i.doneAt = today(); (i.subs || []).forEach(x => x.done = true); } else delete i.doneAt;
  return true;
}
const findIssue = k => { const s = String(k || '').trim().toUpperCase(); return S.issues.find(i => issueKey(i).toUpperCase() === s || i.id === k); };
function newIssue(o){
  const d = dirById(o.dir) || S.dirs[0]; S.seq[d?.id || '_'] = (S.seq[d?.id || '_'] || 0) + 1;
  const i = Object.assign({ id:uid(), n:S.seq[d?.id || '_'], dir:d?.id || '', proj:'', title:'', desc:'', status:'todo', pri:0, who:'', due:'', wk:0, st:'', subs:[], at:new Date().toISOString() }, o, { dir:d?.id || '' });
  S.issues.push(i); return i;
}

// ---------- значки ----------
// доля сделанных подзадач — столько круга и заливаем (как в Linear); без подзадач «в работе» = половина
const progOf = i => { const a = i.subs || []; return a.length ? a.filter(x => x.done).length / a.length : null; };
const icoOf = i => stIco(i.status, progOf(i));
function pie(c, f){
  if (f >= 1) return `<circle cx="7" cy="7" r="3.5" fill="${c}"/>`;
  if (f <= 0) return '';
  const a = f * 2 * Math.PI, x = (7 + 3.5 * Math.sin(a)).toFixed(2), y = (7 - 3.5 * Math.cos(a)).toFixed(2);
  return `<path d="M7 7L7 3.5A3.5 3.5 0 ${f > .5 ? 1 : 0} 1 ${x} ${y}Z" fill="${c}"/>`;
}
function stIco(s, f = null){
  const c = STATUS[s]?.[1] || '#888';
  if ((s === 'todo' || s === 'backlog') && f > 0) return stIco('doing', f);
  if (s === 'done') return `<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" fill="${c}"/><path d="M4.2 7.2l2 2 3.6-4" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  if (s === 'canceled') return `<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" fill="${c}"/><path d="M5 5l4 4M9 5l-4 4" stroke="#0F0F11" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  if (s === 'doing') return `<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.5" fill="none" stroke="${c}" stroke-width="1.5"/>${pie(c, f == null ? .5 : Math.max(f, .08))}</svg>`;
  if (s === 'backlog') return `<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.5" fill="none" stroke="${c}" stroke-width="1.5" stroke-dasharray="2.2 2"/></svg>`;
  return `<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.5" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`;
}
function priIco(p){
  if (p === 1) return `<svg viewBox="0 0 14 14"><rect x="1" y="1" width="12" height="12" rx="3" fill="#F2994A"/><path d="M7 3.6v4.2M7 10.1v.3" stroke="#0F0F11" stroke-width="1.7" stroke-linecap="round"/></svg>`;
  if (!p) return `<svg viewBox="0 0 14 14"><path d="M2.5 7h2M6 7h2M9.5 7h2" stroke="#6B6B74" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  const lv = 5 - p; return `<svg viewBox="0 0 14 14">${[0, 1, 2].map(k => `<rect x="${1.5 + k * 4}" y="${9 - k * 3}" width="3" height="${3 + k * 3}" rx="1" fill="${k < lv ? '#C9C9CF' : '#3A3A40'}"/>`).join('')}</svg>`;
}
const ava = id => { const p = person(id); return p ? `<span class="ava" style="background:hsl(${hue(p.id)} 45% 42%)" title="${esc(p.name)}">${esc(initials(p.name))}</span>` : '<span class="ava none" title="Не назначен"></span>'; };
const I = {
  week:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/></svg>',
  my:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5"/></svg>',
  all:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 4h10M3 8h10M3 12h10"/></svg>',
  road:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 8h12"/><circle cx="4" cy="8" r="1.6" fill="currentColor"/><circle cx="8" cy="8" r="1.6"/><circle cx="12" cy="8" r="1.6"/></svg>',
  tl:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 4h7M5 8h8M3 12h6"/></svg>',
  rank:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M5 2h6v4a3 3 0 0 1-6 0z"/><path d="M8 9v3M5.5 14h5"/></svg>',
  set:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/></svg>',
  imp:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M8 2v8M5 7l3 3 3-3M3 13h10"/></svg>',
  plan:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1.5" y="2.5" width="3.5" height="11" rx="1"/><rect x="6.25" y="2.5" width="3.5" height="7" rx="1"/><rect x="11" y="2.5" width="3.5" height="9" rx="1"/></svg>',
  menu:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/></svg>',
  back:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3L5 8l5 5"/></svg>'
};

// ---------- боковая панель ----------
function paintSide(){
  const n = defWeek(), wi = weekIssues(n), open = wi.filter(i => !['done', 'canceled'].includes(i.status)).length;
  const nav = (v, ic, label, cnt) => `<button class="nav${ui.view === v ? ' on' : ''}" data-go="${v}">${I[ic]}${label}${cnt ? `<span class="cnt">${cnt}</span>` : ''}</button>`;
  $('#side').className = 'side' + (ui.side ? ' open' : '');
  $('#side').innerHTML = `<div class="ws"><i>K</i>KaizenHub</div>
    <button class="newbtn" data-new>＋ Новая задача <kbd>C</kbd></button>
    <button class="nav agent-nav" data-agent><span class="ai">✦</span>Агент<kbd>⌘J</kbd></button><button class="nav" data-palette>${I.all}Команды<kbd>⌘K</kbd></button>
    ${nav('week', 'week', `Неделя ${n}`, open)}${nav('my', 'my', 'Мои задачи', S.issues.filter(i => i.who && i.who === S.me && !['done', 'canceled'].includes(i.status)).length)}${nav('all', 'all', 'Все задачи')}
    <div class="sh">12 недель</div>${nav('plan', 'plan', 'План по неделям', S.issues.filter(i => !+i.wk && d_active(i.dir) && !['done', 'canceled'].includes(i.status)).length || '')}${nav('road', 'road', 'Дорожная карта')}${nav('tl', 'tl', 'Таймлайн')}${nav('rank', 'rank', 'Рейтинг')}
    <div class="sh">Направления <button data-newdir title="Новое направление" aria-label="Новое направление">＋</button></div>
    ${S.dirs.map(d => `<button class="nav${ui.view === 'dir:' + d.id ? ' on' : ''}" data-go="dir:${d.id}"><span class="dot" style="background:${dirColor(d)}${d.status && d.status !== 'active' ? ';opacity:.45' : ''}"></span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap${d.status && d.status !== 'active' ? ';color:var(--tx3)' : ''}">${esc(d.name)}</span>${d.status && d.status !== 'active' ? `<span class="cnt">${DSTAT[d.status][0].toLowerCase()}</span>` : ''}</button>`).join('') || '<div class="sync">Пока нет — создайте или загрузите план</div>'}
    <div class="foot">${nav('import', 'imp', 'Импорт плана')}${nav('settings', 'set', 'Настройки')}<div class="sync" id="syncNote">${esc(syncNote)}</div></div>`;
}

// ---------- шапка ----------
function topHtml(title, extra = ''){ return `<button class="tbtn gh mtop" data-side aria-label="Меню">${I.menu}</button><h1>${title}</h1><span class="sp"></span>${extra}`; }

// ---------- список задач ----------
// фильтры как в Linear: поле → значения (любое из выбранных)
const DUE_V = [['late', 'Просрочено'], ['today', 'Сегодня'], ['week', 'На этой неделе'], ['has', 'Есть срок'], ['none', 'Без срока']];
const dueIs = (i, v) => { const t = today(), d = i.due, open = !['done', 'canceled'].includes(i.status);
  if (v === 'none') return !d; if (v === 'has') return !!d; if (!d) return false; if (v === 'late') return d < t && open; if (v === 'today') return d === t;
  if (v === 'week'){ const x = parse(t), e = new Date(x); e.setDate(x.getDate() + (7 - (x.getDay() || 7))); return d >= t && d <= iso(e); } return false; };
// стратегическая задача — двигает цель цикла; обычная — операционка. Ромб как веха в Linear
const STRAT_ICO = '<svg class="si-strat" viewBox="0 0 16 16" width="14" height="14"><path d="M8 1.8 14.2 8 8 14.2 1.8 8z" fill="#F2994A"/><path d="M8 5.2 10.8 8 8 10.8 5.2 8z" fill="#1c1c1f"/></svg>';
const NORM_ICO = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="#6B6B74" stroke-width="1.4"><path d="M8 2.5 13.5 8 8 13.5 2.5 8z"/></svg>';
const isStrat = i => i.kind === 'strat';
const stratMark = i => isStrat(i) ? `<span class="ico strat" title="Стратегическая задача">${STRAT_ICO}</span>` : '';
const FF = {
  kind:{ n:'Тип', ico:() => STRAT_ICO, vals:() => [{ v:'strat', n:'Стратегические', ico:STRAT_ICO }, { v:'norm', n:'Обычные', ico:NORM_ICO }], has:(i, v) => v === 'strat' ? isStrat(i) : !isStrat(i) },
  status:{ n:'Статус', ico:() => stIco('doing', .5), vals:() => ST_ORDER.map(k => ({ v:k, n:STATUS[k][0], ico:stIco(k) })), has:(i, v) => i.status === v },
  pri:{ n:'Приоритет', ico:() => priIco(2), vals:() => PRI.map(([l, x]) => ({ v:String(x), n:l, ico:priIco(x) })), has:(i, v) => String(+i.pri || 0) === v },
  who:{ n:'Исполнитель', ico:() => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5"/></svg>', vals:() => [{ v:'_', n:'Не назначен', ico:'<span class="ava none"></span>' }, ...S.people.map(p => ({ v:p.id, n:p.name + (p.id === S.me ? ' (вы)' : ''), ico:ava(p.id) }))], has:(i, v) => v === '_' ? !i.who : i.who === v },
  lab:{ n:'Метки', ico:() => icoSvg('tag', 'currentColor', 14), vals:() => (S.labels || []).map(l => ({ v:l.id, n:l.name, ico:labIco(l) })), has:(i, v) => (i.labels || []).includes(v) },
  dir:{ n:'Направление', ico:() => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.5 3.5h4l1.5 2h5.5v7h-11z"/></svg>', vals:() => S.dirs.map(d => ({ v:d.id, n:d.name, ico:`<span class="dot" style="background:${dirColor(d)}"></span>` })), has:(i, v) => i.dir === v },
  wk:{ n:'Неделя', ico:() => I.week, vals:() => [{ v:'0', n:'Не в неделе', ico:'' }, ...Array.from({ length:12 }, (_, k) => ({ v:String(k + 1), n:`Неделя ${k + 1}${k + 1 === weekNow() ? ' (сейчас)' : ''}`, ico:'' }))], has:(i, v) => String(+i.wk || 0) === v },
  due:{ n:'Срок', ico:() => CAL_ICO, vals:() => DUE_V.map(([v, n]) => ({ v, n, ico:'' })), has:dueIs }
};
const fOn = () => Object.keys(ui.f).filter(k => ui.f[k]?.length);
function filtered(list){
  const q = norm(ui.q);
  return list.filter(i => (!q || norm(i.title + ' ' + issueKey(i)).includes(q)) && (ui.showDone || !['done', 'canceled'].includes(i.status) || i.doneAt?.slice(0, 10) === today())
    && fOn().every(k => ui.f[k].some(v => FF[k].has(i, v))));
}
function rowHtml(i, opts = {}){
  const d = dirById(i.dir), p = projById(i.proj), s = stageOf(i); const late = i.due && i.due < today() && !['done', 'canceled'].includes(i.status);
  const sc = (i.subs || []).length ? `${i.subs.filter(x => x.done).length}/${i.subs.length}` : '';
  return `<div class="row${['done', 'canceled'].includes(i.status) ? ' done' : ''}${ui.sel === i.id ? ' sel' : ''}${ui.pick.has(i.id) ? ' pk' : ''}${ui.cur === i.id ? ' cur' : ''}" data-row="${i.id}">
    <span class="pkb" data-pick="${i.id}" title="Выбрать (X)" aria-label="Выбрать"></span>
    <span class="ico pri" title="Приоритет">${priIco(i.pri)}<select data-set="pri" data-id="${i.id}" aria-label="Приоритет">${PRI.map(([l, v]) => `<option value="${v}" ${+i.pri === v ? 'selected' : ''}>${l}</option>`).join('')}</select></span>
    <span class="id">${esc(issueKey(i))}</span>
    <span class="ico" title="${STATUS[i.status][0]}">${icoOf(i)}<select data-set="status" data-id="${i.id}" aria-label="Статус">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${i.status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></span>
    ${stratMark(i)}<span class="ttl" data-open="${i.id}">${esc(i.title || 'Без названия')}${sc ? `<small class="subs">${sc}</small>` : ''}</span>
    ${s && !opts.noStage ? `<span class="chip stg${s.paused ? ' paused' : ''}" title="Этап">${esc(s.name.replace(/^Этап\s*(\d+).*/i, 'Этап $1'))}</span>` : ''}
    ${p && !opts.noProj ? `<span class="chip prj" title="Блок"><span class="dot" style="background:${dirColor(d)}"></span>${esc(p.name)}</span>` : (d && !opts.noDir ? `<span class="chip prj"><span class="dot" style="background:${dirColor(d)}"></span>${esc(d.name)}</span>` : '')}
    ${labChips(i)}
    ${i.wk && !opts.noWk ? `<span class="chip wk" title="Неделя цикла">Нед. ${i.wk}</span>` : ''}
    ${i.due ? `<span class="chip due${late ? ' late' : ''}" title="Срок">${CAL_ICO}${fmt(i.due)}</span>` : ''}
    ${ava(i.who)}</div>`;
}
// группы для списка и колонки для доски: по статусу, блоку или направлению
function groupsOf(list, opts = {}, board = false){
  const by = ui.group;
  if (by === 'proj'){
    const dir = opts.dir ? dirById(opts.dir) : null;
    const keys = dir ? [...(dir.projects || []).map(p => p.id), '_'] : [...new Set(list.map(i => i.proj || '_'))];
    return keys.map(k => { const items = list.filter(i => (i.proj || '_') === k); const p = projById(k);
      return { key:k, drop:'proj:' + (k === '_' ? '' : k), name:k === '_' ? 'Без блока' : p?.name || 'Блок', ico:`<span class="dot" style="background:${dirColor(k === '_' ? dir : dirOfProj(k))}"></span>`, items, add:{ proj:k === '_' ? '' : k, dir:items[0]?.dir || dir?.id || '' } }; })
      .filter(g => g.items.length || (board && g.key !== '_'));
  }
  if (by === 'dir') return S.dirs.map(d => ({ key:d.id, drop:'dir:' + d.id, name:d.name, ico:`<span class="dot" style="background:${dirColor(d)}"></span>`, items:list.filter(i => i.dir === d.id), add:{ dir:d.id } })).filter(g => g.items.length || (board && d_active(g.key)));
  if (by === 'pri') return [1, 2, 3, 4, 0].map(x => ({ key:'p' + x, drop:'pri:' + x, name:PRI.find(p => p[1] === x)[0], ico:`<span class="ico">${priIco(x)}</span>`, items:list.filter(i => (+i.pri || 0) === x), add:{ pri:x } })).filter(g => g.items.length || board);
  if (by === 'who') return [...S.people.map(p => ({ key:p.id, drop:'who:' + p.id, name:p.name, ico:ava(p.id), items:list.filter(i => i.who === p.id), add:{ who:p.id } })), { key:'_', drop:'who:', name:'Не назначен', ico:'<span class="ava none"></span>', items:list.filter(i => !person(i.who)), add:{} }].filter(g => g.items.length || (board && g.key !== '_'));
  if (by === 'wk'){ const now = weekNow();
    return Array.from({ length:13 }, (_, k) => ({ key:'w' + k, drop:'wk:' + k, name:k ? `Неделя ${k}` : 'Не запланировано', sub:k ? `${fmt(weekStart(k))} – ${fmt(weekEnd(k))}` : '', cls:k === now ? 'cur' : k && (closed(k) || k < now) ? 'past' : k ? '' : 'inbox',
      ico:k ? `<span class="wkn">${k}</span>` : '<span class="ico">' + stIco('backlog') + '</span>', items:list.filter(i => (+i.wk || 0) === k), add:{ wk:k } })).filter(g => g.items.length || board); }
  if (by === 'kind') return [{ key:'strat', drop:'kind:strat', name:'Стратегические', ico:`<span class="ico">${STRAT_ICO}</span>`, items:list.filter(isStrat), add:{ kind:'strat' } }, { key:'norm', drop:'kind:', name:'Обычные', ico:`<span class="ico">${NORM_ICO}</span>`, items:list.filter(i => !isStrat(i)), add:{} }].filter(g => g.items.length || board);
  if (by === 'none') return [{ key:'all', drop:'none:', name:'Все задачи', ico:'', items:list, add:{} }];
  const order = board ? ['backlog', 'todo', 'doing', 'done', 'canceled'] : ST_ORDER;
  return order.map(s => ({ key:s, drop:'status:' + s, name:STATUS[s][0], ico:`<span class="ico">${stIco(s)}</span>`, items:list.filter(i => i.status === s), add:{ status:s } })).filter(g => g.items.length || (board && g.key !== 'canceled'));
}
const d_active = id => (dirById(id)?.status || 'active') !== 'hold';
const ORD = { pri:['Приоритет', (x, y) => ((x.pri || 9) - (y.pri || 9)) || (isStrat(y) - isStrat(x)) || String(x.due || '9').localeCompare(String(y.due || '9'))],
  due:['Срок', (x, y) => String(x.due || '9').localeCompare(String(y.due || '9')) || ((x.pri || 9) - (y.pri || 9))],
  created:['Создана', (x, y) => String(y.at || '').localeCompare(String(x.at || ''))],
  updated:['Обновлена', (x, y) => String(y.log?.at(-1)?.at || y.at || '').localeCompare(String(x.log?.at(-1)?.at || x.at || ''))],
  title:['Название', (x, y) => String(x.title).localeCompare(String(y.title), 'ru')] };
const sortIt = a => a.slice().sort((x, y) => (ui.ord === 'pri' && ui.group !== 'status' ? ST_ORDER.indexOf(x.status) - ST_ORDER.indexOf(y.status) : 0) || (ORD[ui.ord] || ORD.pri)[1](x, y));
function groupedList(list, opts = {}){
  list = filtered(list); if (!list.length) return '';
  return groupsOf(list, opts).map(g => `<div class="grp">${g.ico}${esc(g.name)}<span class="n">${g.items.length}</span><button class="add" data-new='${esc(JSON.stringify({ ...g.add, ...(opts.add || {}) }))}' title="Новая задача" aria-label="Новая задача">＋</button></div>${sortIt(g.items).map(i => rowHtml(i, opts)).join('')}`).join('');
}
// ---------- доска (канбан как в Linear) ----------
function cardHtml(i, opts = {}){
  const d = dirById(i.dir), p = projById(i.proj), s = stageOf(i); const late = i.due && i.due < today() && !['done', 'canceled'].includes(i.status);
  const sc = (i.subs || []).length ? `${i.subs.filter(x => x.done).length}/${i.subs.length}` : '';
  return `<div class="kc${['done', 'canceled'].includes(i.status) ? ' done' : ''}${ui.sel === i.id ? ' sel' : ''}${ui.pick.has(i.id) ? ' pk' : ''}${ui.cur === i.id ? ' cur' : ''}" draggable="true" data-card="${i.id}" data-row="${i.id}">
    <div class="kc-h">${stratMark(i)}<span class="id">${esc(issueKey(i))}</span><span class="sp"></span>${ava(i.who)}</div>
    <div class="kc-t"><span class="ico" title="${STATUS[i.status][0]}">${icoOf(i)}<select data-set="status" data-id="${i.id}" aria-label="Статус">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${i.status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></span><span class="tt">${esc(i.title || 'Без названия')}</span></div>
    <div class="kc-m"><span class="ico pri" title="Приоритет">${priIco(i.pri)}<select data-set="pri" data-id="${i.id}" aria-label="Приоритет">${PRI.map(([l, v]) => `<option value="${v}" ${+i.pri === v ? 'selected' : ''}>${l}</option>`).join('')}</select></span>
      ${p && ui.group !== 'proj' ? `<span class="chip prj"><span class="dot" style="background:${dirColor(d)}"></span>${esc(p.name)}</span>` : (d && ui.group !== 'dir' && !opts.noDir && !p ? `<span class="chip prj"><span class="dot" style="background:${dirColor(d)}"></span>${esc(d.name)}</span>` : '')}
      ${s ? `<span class="chip stg${s.paused ? ' paused' : ''}">${esc(s.name.replace(/^Этап\s*(\d+).*/i, 'Этап $1'))}</span>` : ''}
      ${i.wk && !opts.noWk ? `<span class="chip wk">Нед. ${i.wk}</span>` : ''}
      ${i.due ? `<span class="chip due${late ? ' late' : ''}">${CAL_ICO}${fmt(i.due)}</span>` : ''}
      ${labChips(i)}${sc ? `<span class="chip subs">☑ ${sc}</span>` : ''}</div></div>`;
}
function boardHtml(list, opts = {}){
  list = filtered(list);
  const cols = groupsOf(list, opts, true); if (!cols.length) return '';
  const body = g => { if (!(opts.plan && g.key === 'w0')) return sortIt(g.items).map(i => cardHtml(i, opts)).join('');
    const by = {}; g.items.forEach(i => { const k = i.proj || 'd:' + i.dir; (by[k] = by[k] || []).push(i); });
    return Object.entries(by).map(([k, a]) => { const pr = projById(k), d = pr ? dirOfProj(k) : dirById(k.slice(2));
      return `<div class="kgrp"><span class="dot" style="background:${dirColor(d)}"></span>${esc(pr?.name || d?.name || 'Без блока')}<span class="n">${a.length}</span></div>${sortIt(a).map(i => cardHtml(i, opts)).join('')}`; }).join(''); };
  return `<div class="kb${opts.plan ? ' plan' : ''}">${cols.map(g => `<section class="kcol ${g.cls || ''}" data-drop="${esc(g.drop)}">
    <div class="kcol-h">${g.ico}<b>${esc(g.name)}</b><span class="n">${g.items.length}</span>${g.sub ? `<small class="ksub">${g.sub}</small>` : ''}<span class="sp"></span><button class="add" data-new='${esc(JSON.stringify({ ...g.add, ...(opts.add || {}) }))}' title="Новая задача" aria-label="Новая задача">＋</button></div>
    <div class="kcol-b">${body(g)}<button class="kc-add" data-new='${esc(JSON.stringify({ ...g.add, ...(opts.add || {}) }))}'>＋ Задача</button></div></section>`).join('')}</div>`;
}
const issuesView = (list, opts = {}) => ui.layout === 'board' ? boardHtml(list, opts) : groupedList(list, opts);
const LAY_I = { list:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 4h10M3 8h10M3 12h10"/></svg>', board:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2.5" width="3.5" height="11" rx="1"/><rect x="6.25" y="2.5" width="3.5" height="7" rx="1"/><rect x="10.5" y="2.5" width="3.5" height="9" rx="1"/></svg>' };
const VI = { filter:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2.5 4h11M4.5 8h7M6.5 12h3"/></svg>',
  display:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2.5 4.5h5M10.5 4.5h3M2.5 11.5h2M7.5 11.5h6"/><circle cx="9" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/></svg>',
  search:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5l3 3"/></svg>' };
const GROUPS_ALL = { wk:'Неделя', kind:'Тип', status:'Статус', proj:'Блок', dir:'Направление', pri:'Приоритет', who:'Исполнитель', none:'Без группировки' };
// строка над списком: «Фильтр», плашки фильтров, поиск, «Вид» — как в Linear
function listTools(groups = [['status', 'Статус'], ['proj', 'Блок'], ['dir', 'Направление']], o = {}){
  ui._groups = [...groups.map(g => g[0]), 'wk', 'kind', 'pri', 'who', 'none'].filter((x, k, a) => a.indexOf(x) === k);
  if (!ui._groups.includes(ui.group)) ui.group = ui._groups[0];
  const chips = fOn().map(k => { const F = FF[k], sel = ui.f[k], vs = F.vals().filter(x => sel.includes(x.v));
    const val = vs.length === 1 ? `${vs[0].ico ? `<span class="fi">${vs[0].ico}</span>` : ''}${esc(vs[0].n)}` : `<span class="fis">${vs.slice(0, 3).map(x => x.ico ? `<span class="fi">${x.ico}</span>` : '').join('')}</span>${vs.length} ${k === 'lab' ? 'метки' : 'знач.'}`;
    return `<span class="fchip"><span class="fk"><span class="fi">${F.ico()}</span>${F.n}</span><span class="fo">${vs.length > 1 ? (k === 'lab' ? 'любая из' : 'любое из') : (k === 'lab' ? 'есть' : 'это')}</span><button type="button" class="fv" data-fpop="${k}">${val}</button><button type="button" class="fx" data-fclr="${k}" aria-label="Убрать фильтр">×</button></span>`; }).join('');
  return `<div class="vbar"><button type="button" class="vb${fOn().length ? '' : ' ghost'}" data-fpop="">${VI.filter}${fOn().length ? '' : 'Фильтр'}</button>${chips}${fOn().length ? '<button type="button" class="vb ghost clr" data-fclr="*">Сбросить</button>' : ''}
    <span class="sp"></span><label class="vsearch${ui.q ? ' on' : ''}">${VI.search}<input placeholder="Поиск" value="${esc(ui.q)}" data-q aria-label="Поиск задач"></label>
    ${o.noView ? '' : `<button type="button" class="vb" data-dpop>${VI.display}Вид</button>`}</div>`;
}
// меню фильтра: сначала поле, потом значения с галочками; ввод ищет сразу по всем значениям
function filterPop(anchor, field){
  closeDatePop(); const el = document.createElement('div'); el.id = 'dpop'; el.className = 'dpop lpop fpop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Фильтр');
  let k = field || '', q = '', cur = 0;
  const cnt = (f, v) => S.issues.filter(i => FF[f].has(i, v)).length;
  el.innerHTML = '<div class="fh"></div><input class="lq" aria-label="Фильтр"><div class="ll"></div>';
  const inp = el.querySelector('.lq'), box = el.querySelector('.ll'), head = el.querySelector('.fh');
  const valRow = (f, x) => { const on = (ui.f[f] || []).includes(x.v); return `<button type="button" data-fv="${esc(x.v)}" data-ff="${f}"><span class="cb${on ? ' on' : ''}">${on ? '✓' : ''}</span>${x.ico ? `<span class="fi">${x.ico}</span>` : ''}<span class="nm">${!k && q ? `<i>${FF[f].n}:</i> ` : ''}${esc(x.n)}</span><small>${cnt(f, x.v) || ''}</small></button>`; };
  const paint = () => { const n = norm(q); inp.placeholder = k ? `${FF[k].n}…` : 'Фильтр…';
    head.innerHTML = k ? `<button type="button" data-fback>‹</button><span class="fi">${FF[k].ico()}</span>${FF[k].n}` : ''; head.style.display = k ? '' : 'none';
    let rows;
    if (k) rows = FF[k].vals().filter(x => !n || norm(x.n).includes(n)).map(x => valRow(k, x));
    else if (n) rows = Object.keys(FF).flatMap(f => FF[f].vals().filter(x => norm(x.n).includes(n)).map(x => valRow(f, x)));
    else rows = Object.keys(FF).filter(f => FF[f].vals().length).map(f => `<button type="button" data-fk="${f}"><span class="fi">${FF[f].ico()}</span><span class="nm">${FF[f].n}</span><small>${(ui.f[f] || []).length || ''}</small><span class="ar">›</span></button>`);
    box.innerHTML = rows.join('') || '<p class="le">Ничего не найдено</p>'; cur = Math.min(cur, Math.max(0, rows.length - 1)); box.querySelectorAll('button')[cur]?.classList.add('cur'); };
  const tog = (f, v) => { const a = ui.f[f] = ui.f[f] || []; const j = a.indexOf(v); if (j < 0) a.push(v); else a.splice(j, 1); render(); paint(); };
  el.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.fk){ k = b.dataset.fk; q = ''; inp.value = ''; cur = 0; paint(); return inp.focus(); }
    if (b.dataset.fback != null){ k = ''; q = ''; inp.value = ''; cur = 0; paint(); return inp.focus(); }
    if (b.dataset.fv != null) tog(b.dataset.ff, b.dataset.fv); });
  inp.addEventListener('input', () => { q = inp.value; cur = 0; paint(); });
  inp.addEventListener('keydown', e => { const n = box.querySelectorAll('button').length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){ e.preventDefault(); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(n, 1); paint(); }
    else if (e.key === 'Enter'){ e.preventDefault(); box.querySelectorAll('button')[cur]?.click(); }
    else if (e.key === 'Backspace' && !inp.value && k && !field){ k = ''; paint(); }
    else if (e.key === 'Escape'){ e.stopPropagation(); closeDatePop(); } });
  paint(); placePop(el, anchor); inp.focus();
}
// меню «Вид»: раскладка, группировка, порядок, выполненные, какие свойства показывать
const PROPS = [['id', 'ID'], ['kind', 'Тип'], ['pri', 'Приоритет'], ['stage', 'Этап'], ['proj', 'Блок'], ['lab', 'Метки'], ['wk', 'Неделя'], ['due', 'Срок'], ['subs', 'Подзадачи'], ['who', 'Исполнитель']];
function displayPop(anchor){
  closeDatePop(); const el = document.createElement('div'); el.id = 'dpop'; el.className = 'dpop vpop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Вид');
  const paint = () => { el.innerHTML = `<div class="vlay"><button type="button" data-vl="list" class="${ui.layout !== 'board' ? 'on' : ''}">${LAY_I.list}Список</button><button type="button" data-vl="board" class="${ui.layout === 'board' ? 'on' : ''}">${LAY_I.board}Доска</button></div>
    <div class="vrow"><span>${ui.layout === 'board' ? 'Колонки' : 'Группировка'}</span><select data-vg>${(ui._groups || ['status']).map(g => `<option value="${g}" ${ui.group === g ? 'selected' : ''}>${GROUPS_ALL[g]}</option>`).join('')}</select></div>
    <div class="vrow"><span>Сортировка</span><select data-vo>${Object.entries(ORD).map(([k, [n]]) => `<option value="${k}" ${ui.ord === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="vrow"><span>Показывать выполненные</span><button type="button" class="sw${ui.showDone ? ' on' : ''}" data-vd role="switch" aria-checked="${ui.showDone}" aria-label="Показывать выполненные"><i></i></button></div>
    <div class="vsec">Свойства в строке</div><div class="vprops">${PROPS.map(([k, n]) => `<button type="button" data-vp="${k}" class="${ui.hide.has(k) ? '' : 'on'}">${n}</button>`).join('')}</div>
    <div class="vfoot"><button type="button" data-vreset>Как по умолчанию</button></div>`; };
  const apply = () => { saveView(); render(); paint(); };
  el.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.vl) ui.layout = d.vl; else if (d.vd != null) ui.showDone = !ui.showDone; else if (d.vp){ ui.hide.has(d.vp) ? ui.hide.delete(d.vp) : ui.hide.add(d.vp); }
    else if (d.vreset != null){ ui.group = (ui._groups || ['status'])[0]; ui.ord = 'pri'; ui.showDone = true; ui.hide = new Set(); ui.layout = 'list'; } else return; apply(); });
  el.addEventListener('change', e => { const t = e.target; if (t.dataset.vg != null) ui.group = t.value; if (t.dataset.vo != null) ui.ord = t.value; apply(); });
  paint(); placePop(el, anchor);
}

// ---------- экраны ----------
function viewWeek(){
  const n = ui.wkSel || defWeek(); const a = weekIssues(n); const dn = a.filter(i => i.status === 'done').length;
  const regs = S.dirs.filter(d => d.status !== 'hold').flatMap(d => (d.regular || []).map(r => ({ d, r })));
  $('#top').innerHTML = topHtml(`Неделя ${n} <span class="crumb">· ${fmt(weekStart(n))} – ${fmt(weekEnd(n))}${closed(n) ? ' · закрыта' : ''}</span>`,
    `<span class="seg"><button data-wk="${Math.max(1, n - 1)}" aria-label="Прошлая неделя">‹</button><button data-wk="${Math.min(12, n + 1)}" aria-label="Следующая неделя">›</button></span>
     <button class="tbtn" data-plan>＋ Взять задачи</button>${closed(n) ? '' : `<button class="tbtn pri" data-close="${n}">Закрыть неделю</button>`}`);
  const goal = S.weeks[n]?.goal || '';
  const late = a.filter(i => i.due && i.due < today() && !['done', 'canceled'].includes(i.status)).length, doing = a.filter(i => i.status === 'doing').length;
  const rdn = regs.filter(x => x.r.done === n).length, ropen = ui.regOpen ?? false;
  const byDir = S.dirs.filter(d => d.status !== 'hold' && (d.regular || []).length);
  if (!S.dirs.length){ $('#top').innerHTML = topHtml('Добро пожаловать', ''); $('#body').innerHTML = emptyStart(); return; }
  $('#body').innerHTML = `<div class="wkhead">
      <div class="wkg-box"><small>Цель недели</small><input class="wkg" data-wkgoal="${n}" value="${esc(goal)}" placeholder="Чего добиться за неделю ${n} — одной фразой"></div>
      <div class="wkstat"><div class="wks-n"><b>${dn}</b>/${a.length}<small>сделано · ${pct(dn, a.length)}%</small></div><div class="bar"><i style="width:${pct(dn, a.length)}%"></i></div>
        <div class="wks-m">${a.some(isStrat) ? `<span title="Стратегические задачи недели">${STRAT_ICO} ${a.filter(i => isStrat(i) && i.status === 'done').length}/${a.filter(isStrat).length} стратегических</span>` : ''}${doing ? `<span>${stIco('doing')} ${doing} в работе</span>` : ''}${late ? `<span class="late">${late} просрочено</span>` : ''}${regs.length ? `<span>${rdn}/${regs.length} регулярных</span>` : ''}</div></div>
      ${a.length ? `<div class="burnw" title="Пунктир — ровный темп, линия — сделано по дням">${burnSvg(n)}</div>` : ''}</div>
    ${listTools()}
    ${!S.dirs.length ? emptyStart() : issuesView(a, { noWk:true, add:{ wk:n } }) || `<div class="empty"><h3>На неделю ${n} пока ничего не взято</h3><p>Возьмите задачи из плана или разложите их на доске «План по неделям».</p><div class="acts"><button class="tbtn pri" data-plan>Взять задачи</button><button class="tbtn" data-go="plan">План по неделям</button><button class="tbtn gh" data-new='${JSON.stringify({ wk:n })}'>Новая задача</button></div></div>`}
    ${regs.length ? `<button type="button" class="grp regh" data-regfold><span class="tw${ropen ? ' on' : ''}">›</span>Регулярные · каждую неделю<span class="n">${rdn}/${regs.length}</span><span class="bar mini"><i style="width:${pct(rdn, regs.length)}%;background:var(--ok)"></i></span></button>
      ${ropen ? byDir.map(d => `<div class="regd"><span class="dot" style="background:${dirColor(d)}"></span>${esc(d.name)}<span class="n">${d.regular.filter(r => r.done === n).length}/${d.regular.length}</span></div>${d.regular.map(r => `<div class="reg${r.done === n ? ' done' : ''}"><input type="checkbox" data-regck="${r.id}" ${r.done === n ? 'checked' : ''} aria-label="Сделано на этой неделе"><input class="tx" data-regt="${r.id}" value="${esc(r.t)}"></div>`).join('')}`).join('') : ''}` : ''}`;
}
function viewMy(){
  $('#top').innerHTML = topHtml('Мои задачи', `<button class="tbtn" data-new>＋ Задача</button>`);
  if (!S.me){ $('#body').innerHTML = `<div class="empty"><h3>Кто вы в команде?</h3><p>Выберите себя в «Настройках» — здесь появятся ваши задачи.</p><div class="acts"><button class="tbtn pri" data-go="settings">Открыть настройки</button></div></div>`; return; }
  const a = S.issues.filter(i => i.who === S.me);
  $('#body').innerHTML = listTools() + (issuesView(a) || '<div class="empty"><h3>На вас ничего не назначено</h3></div>');
}
function viewAll(){
  $('#top').innerHTML = topHtml('Все задачи', `<button class="tbtn" data-new>＋ Задача</button>`);
  $('#body').innerHTML = listTools() + (issuesView(S.issues) || emptyStart());
}
// ---------- план по неделям: доска на 12 недель, задачи перетаскиваются из «Не запланировано» ----------
function viewPlan(){
  const now = weekNow(), unpl = S.issues.filter(i => !+i.wk && d_active(i.dir) && !['done', 'canceled'].includes(i.status)).length;
  $('#top').innerHTML = topHtml(`План по неделям <span class="crumb">· не запланировано ${unpl}</span>`, `<button class="tbtn gh" data-agent="Разложи все незапланированные задачи по 12 неделям" title="Агент разложит задачи по неделям">✦ Разложить с агентом</button><button class="tbtn" data-new='${JSON.stringify({ wk:0 })}'>＋ Задача</button>`);
  const list = S.issues.filter(i => d_active(i.dir) || (ui.f.dir || []).includes(i.dir));
  const g = ui.group; ui.group = 'wk'; const html = boardHtml(list, { noWk:true, plan:true }); ui.group = g;
  $('#body').innerHTML = listTools([['wk', 'Неделя']], { noView:true }) + (S.issues.length ? `<div class="plan-hint">Перетащите задачи из «Не запланировано» в недели. Направления на холде скрыты — включите их фильтром «Направление».</div>${html}` : emptyStart());
  if (ui.planScroll !== false){ const c = $(`#body .kcol.cur`); if (c) $('#body').scrollLeft = Math.max(0, c.offsetLeft - 340); ui.planScroll = false; }
}
const emptyStart = () => `<div class="empty start"><h3>Начните с плана на 12 недель</h3><p>Три шага: загрузите план → разложите задачи по неделям → работайте по «Неделе».</p>
  <div class="steps"><button data-go="import"><b>1. Загрузить план</b><span>Вставьте текст из Claude или файл .md — направления, блоки и задачи разложатся сами</span></button>
  <button data-agent="Вот мой план на 12 недель, разложи по направлениям, блокам и неделям: "><b>✦ Или попросите агента</b><span>«Вот мой план…» — Claude сам создаст направления, задачи и разложит их по неделям</span></button>
  <button data-newdir><b>Создать направление</b><span>Начать с чистого листа</span></button></div></div>`;
function viewDir(id){
  const d = dirById(id); if (!d){ ui.view = 'week'; return render(); }
  const tab = ui.dtab || 'issues'; const its = S.issues.filter(i => i.dir === d.id);
  $('#top').innerHTML = topHtml(`<span class="dot" style="background:${dirColor(d)}"></span>${esc(d.name)}`,
    `<span class="seg"><button class="${tab === 'issues' ? 'on' : ''}" data-dtab="issues">Задачи</button><button class="${tab === 'proj' ? 'on' : ''}" data-dtab="proj">Блоки</button><button class="${tab === 'reg' ? 'on' : ''}" data-dtab="reg">Регулярные</button><button class="${tab === 'upd' ? 'on' : ''}" data-dtab="upd">Обновления</button></span>
     <button class="tbtn" data-editdir="${d.id}">Изменить</button><button class="tbtn pri" data-new='${JSON.stringify({ dir:d.id })}'>＋ Задача</button>`);
  const done = its.filter(i => i.status === 'done').length;
  const head = `<div class="dhead"><span class="ic" style="background:${dirColor(d)}">${esc(d.key)}</span><div style="flex:1;min-width:0"><h2>${esc(d.name)}</h2><div class="goal" data-editdir="${d.id}">${d.goal ? esc(d.goal) : 'Добавьте цель направления'}</div></div>
    <label class="st"><i style="background:${DSTAT[d.status || 'active'][1]}"></i>${DSTAT[d.status || 'active'][0]}<select data-dstat="${d.id}" aria-label="Статус направления">${Object.entries(DSTAT).map(([k, v]) => `<option value="${k}" ${(d.status || 'active') === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
    ${healthChip(d)}
    <div style="width:160px"><small style="color:var(--tx3)">${done} из ${its.length} готово</small><div class="bar" style="margin-top:6px"><i style="width:${pct(done, its.length)}%;background:${dirColor(d)}"></i></div></div></div>
    ${lastUpd(d)?.text && tab !== 'upd' ? `<div class="upd-last" data-dtab="upd"><span class="dot" style="background:${HEALTH[lastUpd(d).health]?.[1]}"></span><b>${HEALTH[lastUpd(d).health]?.[0] || ''}</b> · ${esc(lastUpd(d).text)}<time>${fmtAt(lastUpd(d).at)}</time></div>` : ''}`;
  let body = '';
  if (tab === 'proj'){
    body = (d.projects || []).map(p => { const a = its.filter(i => i.proj === p.id); const dn = a.filter(i => i.status === 'done').length;
      return `<div class="prow"><label class="st" style="flex:none"><i style="background:${DSTAT[p.status || 'active'][1]}"></i>${DSTAT[p.status || 'active'][0]}<select data-pstat="${p.id}" aria-label="Статус блока">${Object.entries(DSTAT).map(([k, v]) => `<option value="${k}" ${(p.status || 'active') === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
        <span class="nm" data-editproj="${p.id}">${esc(p.name)}</span><span class="chip">${p.start ? fmt(p.start) : '—'} → ${p.end ? fmt(p.end) : '—'}</span><span class="bar"><i style="width:${pct(dn, a.length)}%;background:${dirColor(d)}"></i></span><span class="pc">${dn}/${a.length}</span></div>`; }).join('')
      + `<div style="padding:12px 18px"><button class="tbtn" data-newproj="${d.id}">＋ Блок</button></div>`;
  } else if (tab === 'upd'){
    body = `<div style="padding:12px 18px"><button class="tbtn pri" data-upd="${d.id}">＋ Написать обновление</button></div>` + ((d.updates || []).slice().reverse().map(u => `<div class="updc"><div class="h"><span class="dot" style="background:${HEALTH[u.health]?.[1]}"></span><b>${HEALTH[u.health]?.[0] || ''}</b><span>${u.by === 'agent' ? '✦ Агент · ' : ''}неделя ${u.wk || '—'} · ${fmtAt(u.at)}</span></div>${u.text ? `<p>${esc(u.text)}</p>` : ''}</div>`).join('') || '<div class="empty"><h3>Обновлений ещё нет</h3><p>Раз в неделю отмечайте, идёт ли направление по плану, и коротко — что сделано и что мешает. «Закрыть неделю» тоже спрашивает это.</p></div>');
  } else if (tab === 'reg'){
    body = (d.regular || []).map(r => `<div class="reg"><span class="chip">${esc([r.grp, r.when].filter(Boolean).join(' · ') || 'каждую неделю')}</span><input class="tx" data-regt="${r.id}" value="${esc(r.t)}"><button class="x" data-regdel="${r.id}" aria-label="Удалить">×</button></div>`).join('')
      + `<div style="padding:12px 18px"><button class="tbtn" data-newreg="${d.id}">＋ Регулярная задача</button></div>`;
  } else {
    // задачи по блокам, внутри блока — этапами
    const blocks = [...(d.projects || []), { id:'', name:'Без блока' }];
    body = listTools([['proj', 'Блок'], ['status', 'Статус']]) + (ui.layout === 'board' ? boardHtml(its, { noDir:true, dir:d.id, add:{ dir:d.id } }) : ui.group !== 'proj' ? groupedList(its, { noDir:true }) : blocks.map(p => {
      const a = filtered(its.filter(i => (i.proj || '') === p.id)); if (!a.length && !p.id) return ''; let prev = null;
      return `<div class="grp"><span class="dot" style="background:${dirColor(d)}${p.status && p.status !== 'active' ? ';opacity:.4' : ''}"></span>${esc(p.name)}${p.status && p.status !== 'active' ? `<span class="chip paused">${DSTAT[p.status][0]}</span>` : ''}<span class="n">${a.filter(i => i.status === 'done').length}/${a.length}</span><button class="add" data-new='${esc(JSON.stringify({ dir:d.id, proj:p.id }))}' aria-label="Новая задача">＋</button></div>
        ${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}
        ${a.map(i => { let h = ''; if ((i.st || '') !== (prev ?? '')){ const s = stageOf(i); if (s) h = `<div class="stage"><b>${esc(s.name)}</b><button class="${s.paused ? 'off' : 'on'}" data-stage="${d.id}:${s.id}">${s.paused ? 'на паузе' : 'в работе'}</button>${s.crit ? `<small>${esc(s.crit)}</small>` : ''}</div>`; } prev = i.st || ''; return h + rowHtml(i, { noProj:true, noDir:true, noStage:true }); }).join('')}`; }).join(''));
  }
  $('#body').innerHTML = head + body;
}
// ---------- дорожная карта ----------
function routeSvg(sel){
  const W = 980, H = 170, N = 12, X0 = 60, X1 = W - 80, Y = 78; const x = i => X0 + (X1 - X0) * i / (N - 1);
  const now = weekNow(), op = openWeek(); let lastDone = 0; for (let n = 1; n <= 12; n++) if (closed(n) || n < now) lastDone = n;
  const st = n => closed(n) ? 'done' : n === now ? 'cur' : n < now ? 'past' : 'lock';
  const stations = Array.from({ length:N }, (_, i) => { const n = i + 1, s = st(n), cx = x(i), sc = weekScore(n);
    return `<g class="s ${s}${n === sel ? ' sel' : ''}" data-wksel="${n}">${s === 'cur' ? `<circle class="halo" cx="${cx}" cy="${Y}" r="20"/>` : ''}
      <circle class="dt" cx="${cx}" cy="${Y}" r="${s === 'cur' ? 11 : 8}"/>${s === 'done' ? `<path class="ck" d="M${cx - 3.6} ${Y}l2.4 2.4 4.6-5"/>` : ''}
      ${sc != null && s !== 'lock' ? `<text class="p" x="${cx}" y="${Y - 22}" text-anchor="middle">${sc}%</text>` : ''}
      <text class="k" x="${cx}" y="${Y + 34}" text-anchor="middle">Неделя ${n}</text><text class="d" x="${cx}" y="${Y + 50}" text-anchor="middle">с ${fmt(weekStart(n))}</text>
      <title>Неделя ${n}: ${fmt(weekStart(n))} – ${fmt(weekEnd(n))}</title></g>`; }).join('');
  const hx = x(now - 1);
  return `<svg class="rm" viewBox="0 0 ${W} ${H}" role="img" aria-label="12 недель цикла"><line class="ln" x1="${X0}" y1="${Y}" x2="${X1}" y2="${Y}"/>${lastDone ? `<line class="lnd" x1="${X0}" y1="${Y}" x2="${x(lastDone - 1)}" y2="${Y}"/>` : ''}
    <text class="end" x="${X0 - 40}" y="${Y + 4}" text-anchor="middle">Старт</text><text class="end" x="${X1 + 48}" y="${Y + 4}" text-anchor="middle">Финиш</text><text class="end" x="${X1 + 48}" y="${Y + 20}" text-anchor="middle" style="font-weight:500">${fmt(weekEnd(12))}</text>
    ${stations}<g class="here"><rect x="${hx - 34}" y="${Y - 58}" width="68" height="20" rx="10"/><text x="${hx}" y="${Y - 44}" text-anchor="middle">Вы здесь</text></g></svg>`;
}
function viewRoad(){
  const sel = ui.wkSel || defWeek(), now = weekNow(); const end = weekEnd(12);
  const nClosed = Array.from({ length:12 }, (_, i) => closed(i + 1)).filter(Boolean).length, rs = rankStats();
  const planned = S.issues.filter(i => +i.wk && i.status !== 'canceled').length, unpl = S.issues.filter(i => !+i.wk && d_active(i.dir) && !['done', 'canceled'].includes(i.status)).length;
  $('#top').innerHTML = topHtml('Дорожная карта', `<button class="tbtn gh" data-go="plan">План по неделям</button><button class="tbtn gh" data-go="tl">Таймлайн</button>`);
  const a = weekIssues(sel), sdn = a.filter(i => i.status === 'done').length;
  const prop = (l, v) => `<div class="rp"><span>${l}</span><div>${v}</div></div>`;
  $('#body').innerHTML = `<div class="rpage">
    <section class="rsec"><div class="rover">
      ${prop('Цикл', `${fmt(cycStart())} – ${fmt(end)} <span class="mut">· неделя ${now} из 12</span>`)}
      ${prop('Звание', `${tierIco(rs.T[1], 16)}${rs.T[2]} <span class="mut">${rs.wm.length ? rs.P + '% пути' : 'нет целей в цифрах'}</span>`)}
      ${prop('Закрыто недель', `${ring(pct(nClosed, 12), 'var(--acc)', 14)}${nClosed} из 12`)}
      ${prop('Запланировано', `${planned} задач <span class="mut">· без недели ${unpl}</span>${unpl ? ' <button class="lnk" data-go="plan">разложить</button>' : ''}`)}</div></section>
    <section class="rsec"><div class="rsh">Путь 12 недель<span class="mut">нажмите на неделю</span></div><div class="route-w">${routeSvg(sel)}</div></section>
    <section class="rsec"><div class="rsh">Неделя ${sel}<span class="mut">${fmt(weekStart(sel))} – ${fmt(weekEnd(sel))}${closed(sel) ? ' · закрыта' : sel === now ? ' · идёт сейчас' : sel > now ? ' · впереди' : ''}</span><span class="sp"></span><button class="tbtn gh" data-gowk="${sel}">Открыть</button>${!closed(sel) && sel <= now ? `<button class="tbtn" data-close="${sel}">Закрыть неделю</button>` : ''}</div>
      ${prop('Цель', `<input class="inl" data-wkgoal="${sel}" value="${esc(S.weeks[sel]?.goal || '')}" placeholder="Чего добиться за неделю">`)}
      ${prop('Задачи', a.length ? `${ring(pct(sdn, a.length), 'var(--ok)', 14)}${sdn} из ${a.length} сделано` : '<span class="mut">не запланированы</span> <button class="lnk" data-go="plan">запланировать</button>')}
      ${S.weeks[sel]?.closed ? prop('Итог', `${S.weeks[sel].closed.done} из ${S.weeks[sel].closed.total}${S.weeks[sel].closed.note ? ` <span class="mut">· ${esc(S.weeks[sel].closed.note)}</span>` : ''}`) : ''}
      <div class="rlist">${S.dirs.filter(d => d.status !== 'hold' || a.some(i => i.dir === d.id)).map(d => { const x = a.filter(i => i.dir === d.id); const dn = x.filter(i => i.status === 'done').length; const u = lastUpd(d);
        return `<div class="rrow dirw" data-go="dir:${d.id}">${ring(pct(dn, x.length), dirColor(d), 16)}<span class="rn"><span class="dot" style="background:${dirColor(d)}"></span>${esc(d.name)}</span>${u ? `<span class="rt"><span class="hd" style="background:${HEALTH[u.health]?.[1]}"></span>${HEALTH[u.health]?.[0]}</span>` : '<span class="rt mut">—</span>'}<span class="rpct">${x.length ? `${dn}/${x.length}` : '—'}</span></div>`; }).join('')}</div></section>
    <section class="rsec"><div class="rsh">Темп по неделям<span class="mut">сколько задач взято и сколько сделано</span></div>${velocitySvg(sel)}</section></div>`;
}
function weekStats(n){ const c = S.weeks[n]?.closed; if (c) return { done:c.done, total:c.total }; const a = weekIssues(n); return { done:a.filter(i => i.status === 'done').length, total:a.length }; }
function velocitySvg(sel){
  const st = Array.from({ length:12 }, (_, k) => weekStats(k + 1)); const mx = Math.max(4, ...st.map(x => x.total)); const W = 960, H = 80, bw = 30, gap = (W - 40 - bw * 12) / 11, now = weekNow();
  return `<svg class="vel" viewBox="0 0 ${W} ${H + 30}" role="img" aria-label="Темп по неделям">${st.map((x, k) => { const X = 20 + k * (bw + gap), th = x.total / mx * H, dh = x.done / mx * H;
    return `<g data-wksel="${k + 1}" class="${k + 1 === sel ? 'sel' : ''}${k + 1 > now ? ' fut' : ''}"><rect class="t" x="${X}" y="${H - th}" width="${bw}" height="${Math.max(th, 1)}" rx="4"/><rect class="d" x="${X}" y="${H - dh}" width="${bw}" height="${dh}" rx="4"/>${x.total ? `<text x="${X + bw / 2}" y="${H - th - 6}" text-anchor="middle">${x.done}/${x.total}</text>` : ''}<text class="k" x="${X + bw / 2}" y="${H + 18}" text-anchor="middle">${k + 1}</text><title>Неделя ${k + 1}: сделано ${x.done} из ${x.total}</title></g>`; }).join('')}</svg>`;
}
// график недели (burn-up, как у циклов Linear): взято — сделано по дням
function burnSvg(n){
  const a = weekIssues(n); const W = 260, H = 64, X = d => 8 + d * (W - 16) / 6, scope = a.length || 1, Y = v => H - 4 - v / scope * (H - 12);
  const upto = Math.min(6, Math.max(-1, diff(today(), weekStart(n))));
  const doneBy = d => a.filter(i => i.status === 'done' && (!i.doneAt || i.doneAt <= addDays(weekStart(n), d))).length;
  const pts = upto < 0 ? '' : Array.from({ length:upto + 1 }, (_, d) => `${X(d)},${Y(doneBy(d))}`).join(' ');
  return `<svg class="burn" viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="График недели"><line class="sc" x1="${X(0)}" y1="${Y(a.length)}" x2="${X(6)}" y2="${Y(a.length)}"/><line class="id" x1="${X(0)}" y1="${Y(0)}" x2="${X(6)}" y2="${Y(a.length)}"/>${pts ? `<polyline class="dn" points="${pts}"/><circle class="dn" cx="${X(upto)}" cy="${Y(doneBy(upto))}" r="3"/>` : ''}${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((t, d) => `<text x="${X(d)}" y="${H + 12}" text-anchor="middle">${t}</text>`).join('')}</svg>`;
}
// ---------- таймлайн (как в Linear: строки — блоки, полосы от начала до цели) ----------
function projRange(p){
  const a = S.issues.filter(i => i.proj === p.id); const ws = a.filter(i => i.wk).map(i => +i.wk); const ds = a.map(i => i.due).filter(Boolean).sort();
  const s = p.start || (ws.length ? weekStart(Math.min(...ws)) : ds[0]) || ''; const e = p.end || (ws.length ? weekEnd(Math.max(...ws)) : ds.at(-1)) || '';
  return [s, e && s && e < s ? s : e];
}
function viewTl(){
  const DW = ui.tlz || 14, from = addDays(cycStart(), -7), days = 7 * 14, W = days * DW; const X = d => diff(d, from) * DW;
  $('#top').innerHTML = topHtml('Таймлайн', `<span class="seg"><button class="${DW === 8 ? 'on' : ''}" data-tlz="8">Квартал</button><button class="${DW === 14 ? 'on' : ''}" data-tlz="14">Месяц</button><button class="${DW === 26 ? 'on' : ''}" data-tlz="26">Недели</button></span><button class="tbtn" data-tltoday>Сегодня</button>`);
  const now = weekNow();
  const head = Array.from({ length:14 }, (_, k) => { const ws = addDays(from, k * 7); const n = k; return `<div class="tl-hc${n === now ? ' cur' : ''}" style="width:${7 * DW}px">${n >= 1 && n <= 12 ? `<b>Неделя ${n}</b>` : '<b>&nbsp;</b>'}${fmt(ws)}</div>`; }).join('');
  const grid = Array.from({ length:14 }, (_, k) => `<div class="tl-wk${k === now ? ' cur' : ''}" style="left:${k * 7 * DW}px;width:${7 * DW}px"></div>`).join('');
  const t0 = X(today());
  const rows = S.dirs.map(d => { const col = dirColor(d);
    const pr = (d.projects || []).map(p => { const [s, e] = projRange(p); const a = S.issues.filter(i => i.proj === p.id); const dn = a.filter(i => i.status === 'done').length;
      const auto = !(p.start && p.end);
      const bar = s && e ? `<div class="tl-bar${(p.status && p.status !== 'active') || d.status !== 'active' ? ' pause' : ''}${auto ? ' auto' : ''}" data-tlbar="${p.id}" title="${auto ? 'По неделям задач. Потяните, чтобы задать даты' : 'Потяните, чтобы сдвинуть; края — изменить срок'}" style="left:${X(s)}px;width:${Math.max(DW, X(addDays(e, 1)) - X(s))}px;border-color:${col};background:color-mix(in srgb,${col} 14%,transparent)"><i class="fill" style="width:${pct(dn, a.length)}%;background:${col}"></i><span>${esc(p.name)}</span><span style="color:var(--tx3);font-weight:400">${dn}/${a.length}</span><i class="h l"></i><i class="h r"></i></div>`
        : `<div class="tl-empty">Протяните мышкой по неделям, чтобы задать сроки блока</div>`;
      return `<div class="tl-r"><div class="tl-l" data-editproj="${p.id}" style="cursor:pointer"><span class="dot" style="background:${col}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span><small>${s && e ? `${fmt(s)} – ${fmt(e)}` : 'без дат'}</small></div><div class="tl-g" data-tlrow="${p.id}" style="width:${W}px">${grid}${bar}<div class="tl-today" style="left:${t0}px"></div></div></div>`; }).join('');
    const open = (ui.tlOpen || {})[d.id] ?? d.status !== 'hold';
    return `<div class="tl-r dir"><div class="tl-l" data-tlfold="${d.id}" style="cursor:pointer"><span class="tw${open ? ' on' : ''}">›</span><span class="dot" style="background:${col}"></span>${esc(d.name)}<small>${open ? DSTAT[d.status || 'active'][0] : `${(d.projects || []).length} блоков`}</small></div><div class="tl-g" style="width:${W}px">${grid}<div class="tl-today${S.dirs[0] === d ? ' lbl' : ''}" style="left:${t0}px"></div></div></div>${open ? pr : ''}`; }).join('');
  $('#body').innerHTML = S.dirs.length ? `<div class="tl" style="width:${W + 240}px"><div class="tl-h"><div class="tl-l"></div>${head}</div>${rows}</div>` : emptyStart();
  if (ui.tlScroll !== false){ const b = $('#body'); b.scrollLeft = Math.max(0, t0 - 200); ui.tlScroll = false; }
  tlDrag.from = from; tlDrag.DW = DW;
}
// таймлайн: протянуть по пустому месту — задать сроки блока, потянуть полосу — сдвинуть, край — изменить
const tlDrag = {};
document.addEventListener('mousedown', e => {
  const row = e.target.closest?.('[data-tlrow]'); if (!row || e.button) return; const p = projById(row.dataset.tlrow); if (!p) return;
  const bar = e.target.closest('[data-tlbar]'), r = row.getBoundingClientRect(), DW = tlDrag.DW, day = x => Math.floor((x - r.left) / DW);
  const [s0, e0] = projRange(p), d0 = day(e.clientX); let mode = 'new', a = d0, b = d0;
  if (bar){ mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move'; a = diff(s0, tlDrag.from); b = diff(e0, tlDrag.from); }
  const A = a, B = b; let moved = false, ghost = bar;
  if (!bar){ ghost = document.createElement('div'); ghost.className = 'tl-bar ghost'; row.appendChild(ghost); }
  const draw = () => { ghost.style.left = Math.min(a, b) * DW + 'px'; ghost.style.width = (Math.abs(b - a) + 1) * DW + 'px'; };
  const mv = ev => { const dd = day(ev.clientX) - d0; if (dd) moved = true;
    if (mode === 'new'){ a = d0; b = d0 + dd; } else if (mode === 'move'){ a = A + dd; b = B + dd; } else if (mode === 'l') a = Math.min(B, A + dd); else b = Math.max(A, B + dd); draw(); };
  const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up);
    if (!moved){ if (!bar) ghost.remove(); else projModal(p); return; }
    let x = Math.min(a, b), y = Math.max(a, b); if (mode === 'new' && y - x < 6){ x = x - ((x + 7) % 7 + 7) % 7; y = x + 6; }
    p.start = addDays(tlDrag.from, x); p.end = addDays(tlDrag.from, y); toast(`${p.name}: ${fmt(p.start)} – ${fmt(p.end)}`); commit(); };
  e.preventDefault(); draw(); document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
});
// ---------- рейтинг ----------
const metricNow = m => (m.log || []).length ? +m.log.at(-1).v : (+m.start || 0);
const metricPct = (m, v = metricNow(m)) => { const s = +m.start || 0, t = +m.target || 0; return t > s ? Math.round((v - s) / (t - s) * 100) : 0; };
const tierOf = p => { let t = TIERS[0]; for (const x of TIERS) if (p >= x[0]) t = x; return t; };
const nextTier = p => TIERS.find(x => x[0] > p);
const nf = v => Number(v || 0).toLocaleString('ru-RU', { maximumFractionDigits:1 });
// иконки званий в стиле Linear: шестиугольник цвета звания + знак (шевроны → звезда → камень → корона)
const TCOL = { bronze:'#C9875B', silver:'#AEB6C2', gold:'#E2B93B', plat:'#7FC4CF', diamond:'#5EB1F7', ruby:'#E5484D', pearl:'#D7C4F2', legend:'#F5A524' };
function tierIco(k, sz = 16){
  const c = TCOL[k] || '#888', hex = '<path d="M8 1.2l5.9 3.4v6.8L8 14.8l-5.9-3.4V4.6z" fill="' + c + '" fill-opacity=".16" stroke="' + c + '" stroke-width="1.2" stroke-linejoin="round"/>';
  const chev = n => Array.from({ length:n }, (_, j) => `<path d="M5.4 ${6.2 + j * 2.1 - (n - 1)}l2.6 1.6 2.6-1.6" fill="none" stroke="${c}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  const g = { bronze:chev(1), silver:chev(2), gold:chev(3),
    plat:`<path d="M8 4.9l.95 1.95 2.15.3-1.55 1.5.37 2.13L8 9.77l-1.92 1.01.37-2.13-1.55-1.5 2.15-.3z" fill="${c}"/>`,
    diamond:`<path d="M5.6 6.3h4.8L8 10.9z M5.6 6.3L6.6 4.9h2.8l1 1.4" fill="none" stroke="${c}" stroke-width="1.15" stroke-linejoin="round"/>`,
    ruby:`<path d="M5.6 6.3L6.6 4.9h2.8l1 1.4L8 10.9z" fill="${c}"/>`,
    pearl:`<circle cx="8" cy="8" r="2.4" fill="${c}"/><circle cx="7.2" cy="7.2" r=".7" fill="#fff" fill-opacity=".7"/>`,
    legend:`<path d="M5.2 10.2V6.1l1.5 1.3L8 5.2l1.3 2.2 1.5-1.3v4.1z" fill="${c}"/>` }[k] || '';
  return `<svg class="tico" width="${sz}" height="${sz}" viewBox="0 0 16 16" aria-hidden="true">${hex}${g}</svg>`;
}
// кольцо прогресса как у проектов Linear
const ring = (p, c = 'var(--acc)', sz = 16) => { const r = 6, L = 2 * Math.PI * r, v = Math.max(0, Math.min(100, p)); return `<svg class="ring" width="${sz}" height="${sz}" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="${r}" fill="none" stroke="var(--line2)" stroke-width="2"/><circle cx="8" cy="8" r="${r}" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="${(L * v / 100).toFixed(2)} ${L.toFixed(2)}" stroke-linecap="round" transform="rotate(-90 8 8)"/></svg>`; };
// звание направления = % цели в цифрах; общее звание = среднее по активным направлениям с целью
const num = x => parseFloat(String(x ?? '').replace(',', '.').replace(/\s/g, ''));
function setMetricVal(d, v){
  if (!d.metric || !isFinite(v)) return; const before = tierOf(metricPct(d.metric)); const log = d.metric.log = d.metric.log || [];
  if (log.length && log.at(-1).d === today()) log.at(-1).v = v; else log.push({ d:today(), v });
  const after = tierOf(metricPct(d.metric)); commit(); toast(after[0] > before[0] ? `Новое звание: ${after[2]}` : `${d.metric.name}: ${nf(v)} ${d.metric.unit || ''}`);
}
const sparkSvg = m => { const pts = [{ v:+m.start || 0 }, ...(m.log || [])]; if (pts.length < 2) return ''; const mx = Math.max(+m.target || 0, ...pts.map(x => +x.v)), mn = Math.min(+m.start || 0, ...pts.map(x => +x.v)), W = 64, H = 16;
  const xy = pts.map((x, k) => `${(k / (pts.length - 1) * W).toFixed(1)},${(H - (mx > mn ? (x.v - mn) / (mx - mn) : 0) * H).toFixed(1)}`).join(' ');
  return `<svg class="spark" width="64" height="18" viewBox="-1 -1 ${W + 2} ${H + 2}" aria-hidden="true"><polyline points="${xy}"/></svg>`; };
function rankStats(){
  const ds = S.dirs.filter(d => d.status !== 'hold'), wm = ds.filter(d => d.metric && +d.metric.target > (+d.metric.start || 0));
  const P = wm.length ? Math.round(wm.reduce((n, d) => n + Math.max(0, metricPct(d.metric)), 0) / wm.length) : 0, now = weekNow();
  const past = Array.from({ length:now }, (_, k) => weekStats(k + 1)).filter(x => x.total);
  const exec = past.length ? Math.round(past.reduce((n, x) => n + x.done / x.total, 0) / past.length * 100) : 0;
  let streak = 0; for (let n = now - 1; n >= 1; n--){ const x = weekStats(n); if (x.total && x.done / x.total >= .7) streak++; else break; }
  return { ds, wm, P, T:tierOf(P), NX:nextTier(P), exec, streak, now };
}
function viewRank(){
  $('#top').innerHTML = topHtml('Рейтинг', '');
  const { ds, wm, P, T, NX, exec, streak, now } = rankStats(); if (!ds.length){ $('#body').innerHTML = emptyStart(); return; }
  const ws = Array.from({ length:12 }, (_, k) => ({ n:k + 1, ...weekStats(k + 1) }));
  const prop = (l, v) => `<div class="rp"><span>${l}</span><div>${v}</div></div>`;
  const over = `<section class="rsec"><div class="rover">
      ${prop('Звание', `${tierIco(T[1], 16)}<b>${T[2]}</b>${wm.length ? `<span class="mut">${P}% пути</span>` : '<span class="mut">задайте цель направлению</span>'}`)}
      ${prop('До следующего', NX && wm.length ? `${tierIco(NX[1], 14)}${NX[2]} <span class="mut">ещё ${NX[0] - P}%</span>` : '<span class="mut">—</span>')}
      ${prop('Выполнение', `${ring(exec, 'var(--ok)', 14)}${exec}% <span class="mut">задач по неделям</span>`)}
      ${prop('Серия', `${streak} <span class="mut">${streak === 1 ? 'неделя' : 'недель'} подряд ≥ 70%</span>`)}
      ${prop('Цикл', `Неделя ${now} из 12 <span class="mut">· до ${fmt(weekEnd(12))}</span>`)}</div></section>`;
  const row = d => { const m = d.metric, col = dirColor(d);
    if (!m || !(+m.target > (+m.start || 0))) return `<div class="rrow set"><span class="ring-e">${ring(0, col, 16)}</span><span class="rn"><span class="dot" style="background:${col}"></span>${esc(d.name)}</span>
      <form class="mset" data-mset="${d.id}"><input name="n" placeholder="Что считаем" value="${esc(m?.name || '')}" required><input name="s" inputmode="decimal" placeholder="Сейчас" value="${m ? metricNow(m) : ''}"><input name="t" inputmode="decimal" placeholder="Цель" value="${m?.target || ''}" required><input name="u" placeholder="ед." value="${esc(m?.unit || '')}"><button class="tbtn">Задать цель</button></form></div>`;
    const v = metricNow(m), p = metricPct(m, v), t = tierOf(p), nx = nextTier(p), base = +m.start || 0, span = (+m.target || 0) - base, to = nx ? base + span * nx[0] / 100 : v;
    const dlt = (m.log || []).length ? v - (m.log.length > 1 ? +m.log.at(-2).v : base) : 0;
    return `<div class="rrow">${ring(p, col, 16)}<span class="rn"><span class="dot" style="background:${col}"></span>${esc(d.name)}<small>${esc(m.name)}</small></span>
      <span class="rt">${tierIco(t[1], 14)}${t[2]}</span>
      <span class="rv"><b>${nf(v)}</b><span class="mut">/ ${nf(m.target)} ${esc(m.unit || '')}</span>${dlt ? `<em class="${dlt > 0 ? 'up' : 'dn'}">${dlt > 0 ? '+' : ''}${nf(dlt)}</em>` : ''}</span>
      ${sparkSvg(m) || '<span class="spark"></span>'}<span class="rpct">${Math.max(0, p)}%</span>
      <span class="rnx mut">${nx ? `до ${nx[2].toLowerCase()} ${nf(Math.max(0, to - v))}` : 'максимум'}</span>
      <form class="mval" data-mval="${d.id}"><input name="v" inputmode="decimal" placeholder="Новая цифра" aria-label="Новая цифра для ${esc(d.name)}"></form>
      <button class="tbtn gh ic" data-metric="${d.id}" title="Изменить цель" aria-label="Изменить цель">${I.set}</button></div>`; };
  const table = `<section class="rsec"><div class="rsh">Недели<span class="mut">задачи сделано / взято и цифры целей</span></div><div class="rtw"><table class="rtab"><thead><tr><th></th>${ws.map(x => `<th class="${x.n === now ? 'cur' : ''}">${x.n}</th>`).join('')}</tr></thead><tbody>
    <tr><td>Задачи</td>${ws.map(x => `<td class="${x.n === now ? 'cur' : ''}">${x.total ? `${ring(pct(x.done, x.total), 'var(--ok)', 12)}<span>${x.done}/${x.total}</span>` : x.n > now ? '' : '<span class="mut">—</span>'}</td>`).join('')}</tr>
    ${wm.map(d => `<tr><td><span class="dot" style="background:${dirColor(d)}"></span>${esc(d.metric.name)}</td>${ws.map(x => { const e = (d.metric.log || []).filter(l => l.d >= weekStart(x.n) && l.d <= weekEnd(x.n)).at(-1); return `<td class="${x.n === now ? 'cur' : ''}">${e ? nf(e.v) : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  const ladder = `<section class="rsec"><div class="rsh">Звания<span class="mut">какую часть пути до цели прошли</span></div><div class="rlad">${TIERS.map(t => `<span class="rl${P >= t[0] && wm.length ? ' got' : ''}${t === T && wm.length ? ' cur' : ''}">${tierIco(t[1], 14)}${t[2]}<small>${t[0]}%</small></span>`).join('')}</div></section>`;
  $('#body').innerHTML = `<div class="rpage">${over}<section class="rsec"><div class="rsh">Направления<span class="mut">цифра цели — обновляйте здесь или в «Закрыть неделю»</span></div><div class="rlist">${ds.map(row).join('')}</div></section>${table}${ladder}</div>`;
}
// ---------- импорт ----------
function viewImport(){
  $('#top').innerHTML = topHtml('Импорт плана', '');
  $('#body').innerHTML = `<div class="page" style="max-width:760px"><div class="ph"><div><h2>Загрузить план</h2><p>Вставьте текст из Claude, заметок или файла — или выберите файл .md. Сначала покажем, что создастся.</p></div></div>
    <div class="card imp"><textarea data-imptext placeholder="Вставьте план.\n\nС заголовками (как «План 12 недель.md»):\n## 1. Направление\n#### Блок\n##### Задача\n- [ ] пункт\n\nИли просто список задач — по одной на строку:\n- Снять 10 роликов\n- Найти монтажёра\n  - разместить вакансию\n\n★ в начале строки — стратегическая задача">${esc(ui.impText || '')}</textarea>
      <div class="imp-bar"><label class="tbtn" style="cursor:pointer">Файл .md<input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" data-imp hidden></label><span class="sp"></span><span class="imp-prev" id="impPrev"></span></div>
      <div id="impOpts"></div></div>
    <p style="color:var(--tx3);font-size:12px">Направления с тем же названием, что уже есть, не задваиваются. Текст в свободной форме лучше отдать агенту (⌘J): «вот мой план, разложи по направлениям и неделям».</p></div>`;
  impPreview();
}
// метка стратегической задачи при импорте: «★ …», «[S] …», «… #стратегия»
const stratTag = t => { const m = /^(★|⭐️?|\[(s|с|стр)\])\s*/i.exec(t) || null, h = /\s*#страт\S*/i.test(t);
  return { kind:m || h ? 'strat' : '', t:t.replace(/^(★|⭐️?|\[(s|с|стр)\])\s*/i, '').replace(/\s*#страт\S*/ig, '').trim() }; };
// простой список (без заголовков «##») → задачи выбранного направления
function parseList(txt){
  const out = []; for (const raw of String(txt || '').replace(/\r/g, '').split('\n')){ if (!raw.trim()) continue;
    const ind = raw.match(/^\s*/)[0].replace(/\t/g, '  ').length, t = raw.trim().replace(/^([-*•]|\d+[.)]|\[[ xX]\])\s*/, '').replace(/^\[[ xX]\]\s*/, '').trim(); if (!t) continue;
    const done = /^\s*([-*]\s*)?\[[xX]\]/.test(raw); const sk = stratTag(t);
    if (ind >= 2 && out.length) out.at(-1).subs.push({ id:uid(), t:sk.t, done }); else out.push({ t:sk.t, kind:sk.kind, done, subs:[] }); }
  return out;
}
function impPreview(){
  const txt = ui.impText || '', box = $('#impPrev'), opts = $('#impOpts'); if (!box) return;
  if (!txt.trim()){ box.textContent = ''; opts.innerHTML = ''; return; }
  const dirs = /^#{2}\s/m.test(txt) ? parseMd(txt) : [];
  if (dirs.length){ const t = dirs.reduce((n, d) => n + d.tasks.length, 0), bl = dirs.reduce((n, d) => n + (d.projects || []).length, 0);
    box.textContent = `Направлений: ${dirs.length} · блоков: ${bl} · задач: ${t}`;
    opts.innerHTML = `<div class="imp-list">${dirs.map(d => `<div><b>${esc(d.name)}</b>${d.status && d.status !== 'active' ? ` <small>${DSTAT[d.status][0].toLowerCase()}</small>` : ''} — ${d.tasks.length} задач${S.dirs.some(x => norm(x.name) === norm(d.name)) ? ' <small>(уже есть, пропустим)</small>' : ''}</div>`).join('')}</div><button class="tbtn pri" data-impgo="md">Загрузить план</button>`; return; }
  const items = parseList(txt); box.textContent = `Задач: ${items.length}`;
  const dSel = dirById(ui.impDir) || (ui.impDir === '_new' ? null : S.dirs[0]); if (dSel && !ui.impDir) ui.impDir = dSel.id;
  opts.innerHTML = `<div class="imp-list">${items.slice(0, 12).map(x => `<div>${x.kind ? `<span class="ico strat">${STRAT_ICO}</span>` : x.done ? '✓ ' : '· '}${esc(x.t)}${x.subs.length ? ` <small>+ ${x.subs.length} пункт.</small>` : ''}</div>`).join('')}${items.length > 12 ? `<small>и ещё ${items.length - 12}…</small>` : ''}</div>
    <div class="imp-row">В направление <select data-impdir>${S.dirs.map(d => `<option value="${d.id}" ${ui.impDir === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}<option value="_new" ${!S.dirs.length || ui.impDir === '_new' ? 'selected' : ''}>Новое направление…</option></select>${!dSel ? `<input class="imp-nd" data-impnd value="${esc(ui.impNd ?? 'Входящие')}" placeholder="Название направления">` : ''}
    ${dSel && (dSel.projects || []).length ? `блок <select data-impproj><option value="">Без блока</option>${dSel.projects.map(p => `<option value="${p.id}" ${ui.impProj === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
    в <select data-impwk><option value="0">Не планировать</option>${Array.from({ length:12 }, (_, k) => `<option value="${k + 1}" ${+ui.impWk === k + 1 ? 'selected' : ''}>Неделю ${k + 1}${k + 1 === weekNow() ? ' (текущую)' : ''}</option>`).join('')}</select>
    <button class="tbtn pri" data-impgo="list">Добавить ${items.length} задач</button></div>`;
}
function importList(){
  const items = parseList(ui.impText); if (!items.length) return; let d = dirById(ui.impDir);
  if (!d || ui.impDir === '_new'){ const n = String(ui.impNd ?? 'Входящие').trim() || 'Входящие'; d = { id:uid(), key:keyOf(n), name:n.trim(), status:'active', color:COLORS[S.dirs.length % COLORS.length], projects:[], regular:[], stages:[] }; S.dirs.push(d); }
  const wk = +ui.impWk || 0; const pj = (d.projects || []).some(p => p.id === ui.impProj) ? ui.impProj : ''; items.forEach(x => newIssue({ title:x.t, kind:x.kind || '', dir:d.id, proj:pj, status:x.done ? 'done' : wk ? 'todo' : 'backlog', subs:x.subs, wk }));
  ui.impText = ''; ui.impNd = null; ui.impDir = d.id; toast(`Добавлено задач: ${items.length}`); ui.view = wk ? 'week' : 'plan'; if (wk) ui.wkSel = wk; commit();
}
function parseMd(md){
  const L = String(md || '').replace(/\r/g, '').split('\n'); const dirs = [];
  const clean = s => String(s).replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim();
  const stOf = s => /на\s+холде|\bхолд/i.test(s) ? 'hold' : /на\s+паузе/i.test(s) ? 'pause' : /\(ждут\)|\bждут\b|в ожидании/i.test(s) ? 'wait' : 'active';
  const strip = s => clean(s).replace(/\s*[—–-]\s*(на\s+холде|на\s+паузе).*$/i, '').replace(/\s*\((ждут|на\s+холде[^)]*|на\s+паузе[^)]*)\)/i, '').trim();
  const nextHead = i => { for (let j = i + 1; j < L.length; j++){ const m = L[j].match(/^(#{1,6})\s/); if (m) return m[1].length; } return 0; };
  let d = null, sec = '', b = null, t = null, tHead = false, lastSub = null, st = null, stLv = '', rg = '', rw = '';
  for (let i = 0; i < L.length; i++){
    const line = L[i]; const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h){ const lv = h[1].length, tx = clean(h[2]);
      if (lv <= 2){ const m = tx.match(/^\d+\.\s*(.+)$/); d = lv === 2 && m ? { name:strip(m[1]), status:stOf(m[1]), goal:'', projects:[], regular:[], stages:[], tasks:[] } : null; if (d) dirs.push(d); sec = ''; b = t = st = null; continue; }
      if (!d) continue;
      if (lv === 3){ sec = /регуляр/i.test(tx) ? 'reg' : /задачи/i.test(tx) ? 'tasks' : /^(главная\s+)?цель/i.test(tx) ? 'goal' : 'skip'; b = t = null; rg = rw = ''; continue; }
      if (lv === 4){ if (sec === 'reg'){ rg = tx.replace(/^\d+\.\s*/, ''); rw = ''; continue; }
        if (sec !== 'tasks') continue; t = null; lastSub = null; if (stLv === 'block') st = null;
        if (/запуск плана|уточнить/i.test(tx)){ b = null; continue; }
        b = { id:uid(), name:strip(tx.replace(/^\d+(\.\d+)*\.?\s+/, '')), status:stOf(tx), note:'' }; d.projects.push(b); continue; }
      if (lv === 5 && sec === 'tasks' && b){ { const sk = stratTag(tx.replace(/^\d+(\.\d+)*\.?\s*/, '')); t = { title:sk.t, kind:sk.kind, proj:b.id, subs:[], st:st?.id || '' }; } d.tasks.push(t); tHead = true; lastSub = null; }
      continue; }
    if (!d) continue; const tl = line.trim(); if (!tl || /^(---|\||```)/.test(tl)) continue;
    if (sec === 'goal'){ if (!d.goal && !/^[-\d]/.test(tl)) d.goal = clean(tl).slice(0, 400); continue; }
    const bm = line.match(/^(\s*)[-*]\s+(\[[ xX]\]\s+)?(.*)$/);
    if (sec === 'reg'){ if (!bm) continue; const tx = clean(bm[3]); if (bm[2]) d.regular.push({ id:uid(), t:tx, grp:rg, when:rw }); else if (!bm[1]) rw = tx.replace(/:\s*$/, ''); continue; }
    if (sec !== 'tasks') continue;
    const sm = tl.match(/^\*\*(Этап\s*\d+[^*]*)\*\*(.*)$/i);
    if (sm){ const key = sm[1].match(/Этап\s*\d+/i)[0].replace(/\s+/g, ' '); const blk = nextHead(i) === 5 ? (b?.id || '') : '';
      let s = d.stages.find(x => x.key === key && x.blk === blk);
      const nm = clean(sm[1]).replace(/\s*\([^)]*\)/g, '').replace(/\s*[—–-]\s*на\s+паузе.*$/i, '').replace(/[.:]\s*$/, '');
      if (!s){ s = { id:uid(), key, blk, name:nm, paused:false, crit:'' }; d.stages.push(s); } else if (!sm[2].trim()) s.name = nm;
      if (/пауз/i.test(sm[1])) s.paused = true; st = s; stLv = blk ? 'block' : 'dir'; continue; }
    const cm = tl.match(/^\*\*(Критерий[^*]*)\*\*\s*(.*)$/i); if (cm){ if (st) st.crit = clean(cm[1] + ' ' + cm[2]); continue; }
    if (!b) continue;
    if (bm){ const ind = bm[1].length, tx = clean(bm[3]), done = /x/i.test(bm[2] || '');
      if (tHead && t){ if (!ind && bm[2]){ lastSub = { id:uid(), t:tx, done }; t.subs.push(lastSub); } else if (ind && lastSub) lastSub.n = (lastSub.n ? lastSub.n + ' · ' : '') + tx; else b.note = (b.note ? b.note + ' · ' : '') + tx; continue; }
      if (!ind && bm[2]){ t = { title:tx, proj:b.id, subs:[], st:st?.id || '', done }; d.tasks.push(t); tHead = false; continue; }
      if (ind && t){ t.subs.push({ id:uid(), t:tx, done }); continue; }
      b.note = (b.note ? b.note + ' · ' : '') + tx; continue; }
    if (/^\*\*/.test(tl) && !t) b.note = (b.note ? b.note + ' ' : '') + clean(tl).slice(0, 400);
  }
  dirs.forEach(x => x.stages.forEach(s => { delete s.key; delete s.blk; }));
  return dirs.filter(x => x.projects.length || x.regular.length);
}
function importMd(text){
  const got = parseMd(text); if (!got.length) return toast('В файле не нашлось направлений: нужны «## 1. Название» и задачи «- [ ] …»');
  const have = new Set(S.dirs.map(d => norm(d.name))); const add = got.filter(d => !have.has(norm(d.name))); if (!add.length) return toast('Эти направления уже есть');
  let n = 0, first = null;
  for (const g of add){
    const d = { id:uid(), key:keyOf(g.name), name:g.name, status:g.status, goal:g.goal, color:COLORS[S.dirs.length % COLORS.length], projects:g.projects, regular:g.regular, stages:g.stages, metric:null };
    S.dirs.push(d); first = first || d;
    for (const t of g.tasks){ newIssue({ dir:d.id, proj:t.proj, title:t.title, kind:t.kind || '', st:t.st, subs:t.subs, status:t.done || (t.subs.length && t.subs.every(s => s.done)) ? 'done' : 'backlog' }); n++; }
  }
  ui.view = 'dir:' + first.id; ui.group = 'proj'; commit(); toast(`Загружено: ${add.length} ${plural(add.length, 'направление', 'направления', 'направлений')}, ${n} ${plural(n, 'задача', 'задачи', 'задач')}`);
}
// ---------- настройки ----------
function viewSettings(){
  $('#top').innerHTML = topHtml('Настройки', '');
  $('#body').innerHTML = `<div class="page" style="max-width:720px">
    <div class="card"><h3 style="margin:0 0 8px">Цикл 12 недель</h3><div class="field"><label>Старт цикла (понедельник)</label><input type="date" data-cyc value="${cycStart()}"></div><p style="color:var(--tx3);margin:0">Финиш — ${fmt(weekEnd(12))}. Сейчас неделя ${weekNow()} из 12.</p></div>
    <div class="card" style="margin-top:14px"><h3 style="margin:0 0 8px">Команда</h3>
      ${S.people.map(p => `<div class="dl">${ava(p.id)}<b>${esc(p.name)}</b>${S.me === p.id ? '<span class="chip wk">это вы</span>' : `<button class="tbtn gh" data-me="${p.id}">Это я</button>`}<button class="tbtn gh danger" data-pdel="${p.id}">Удалить</button></div>`).join('') || '<p style="color:var(--tx3)">Добавьте людей — им можно будет назначать задачи.</p>'}
      <form data-padd style="display:flex;gap:8px;margin-top:10px"><input name="n" placeholder="Имя" style="flex:1;background:var(--panel);border:1px solid var(--line2);border-radius:6px;padding:6px 10px;outline:none"><button class="tbtn">Добавить</button></form></div>
    <div class="card" id="labset" style="margin-top:14px"><h3 style="margin:0 0 8px">Метки</h3>
      ${(S.labels || []).map(l => `<div class="lrow"><button type="button" class="lib" data-licon="${l.id}" title="Иконка">${icoSvg(labIcon(l), l.color, 16)}</button>
        <input value="${esc(l.name)}" data-lname="${l.id}" aria-label="Название метки"><span class="lcols">${LCOLORS.map(c => `<button type="button" data-lcol="${l.id}" data-c="${c}" class="${l.color === c ? 'on' : ''}" style="background:${c}" aria-label="Цвет"></button>`).join('')}</span>
        <small>${S.issues.filter(i => (i.labels || []).includes(l.id)).length} задач</small><button class="tbtn gh danger" data-ldel="${l.id}">Удалить</button></div>`).join('') || '<p style="color:var(--tx3);margin:0">Меток пока нет. Создайте их здесь или в карточке задачи.</p>'}
      <form data-ladd style="display:flex;gap:8px;margin-top:10px"><input name="n" placeholder="Новая метка: Reels, Найм, Срочно…" style="flex:1;background:var(--panel);border:1px solid var(--line2);border-radius:6px;padding:6px 10px;outline:none"><button class="tbtn">Добавить</button></form></div></div>`;
}

// ---------- панель задачи ----------
function drawer(){
  const L = $('#layer'); const i = S.issues.find(x => x.id === ui.sel); const old = $('.drawer', L);
  if (!i){ if (old) old.remove(); return; }
  const d = dirById(i.dir); const p = projById(i.proj); const s = stageOf(i);
  const sel = (k, opts, cur, label) => `<div class="prop"><span>${label}</span><label class="pv">${opts.find(o => String(o[0]) === String(cur))?.[2] || ''}<b${cur === '' || cur == null || cur === 0 ? ' class="mut"' : ''}>${esc(opts.find(o => String(o[0]) === String(cur))?.[1] || '—')}</b><select data-set="${k}" data-id="${i.id}">${opts.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(cur) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label></div>`;
  const html = `<aside class="drawer" role="dialog" aria-label="Задача ${esc(issueKey(i))}"><div class="dr-main">
      <div class="dr-top">${d ? `<span class="dot" style="background:${dirColor(d)}"></span>${esc(d.name)}${p ? ` › ${esc(p.name)}` : ''} ›` : ''} ${esc(issueKey(i))}<span class="sp"></span><button class="tbtn gh nav2" data-drnav="-1" title="Предыдущая (K)" aria-label="Предыдущая задача">‹</button><button class="tbtn gh nav2" data-drnav="1" title="Следующая (J)" aria-label="Следующая задача">›</button><button class="tbtn gh" data-closedr aria-label="Закрыть">✕</button></div>
      <textarea class="dr-ttl" rows="1" data-f="title" placeholder="Название задачи">${esc(i.title)}</textarea>
      <textarea class="dr-desc" data-f="desc" placeholder="Описание, ссылки, критерии готовности…">${esc(i.desc || '')}</textarea>
      <div class="subs"><h4>Подзадачи ${i.subs?.length ? `<span style="color:var(--tx3)">${i.subs.filter(x => x.done).length}/${i.subs.length}</span>` : ''}</h4>
        ${(i.subs || []).map(x => `<div class="si${x.done ? ' done' : ''}"><input type="checkbox" data-subck="${x.id}" ${x.done ? 'checked' : ''} aria-label="Готово"><input class="tx" data-subt="${x.id}" value="${esc(x.t)}">${x.n ? `<small style="color:var(--tx3)">${esc(x.n)}</small>` : ''}<button class="x" data-subdel="${x.id}" aria-label="Удалить">×</button></div>`).join('')}
        <div class="si"><span style="width:14px;color:var(--tx3)">＋</span><input class="tx" data-subnew placeholder="Добавить подзадачу и нажать Enter"></div></div>
      <div class="act"><h4>Активность</h4>
        ${(i.log || []).slice(-40).map(x => `<div class="ev${x.c ? ' cm' : ''}"><span class="who${x.by === 'agent' ? ' ag' : ''}">${x.by === 'agent' ? '✦ Агент' : esc(person(S.me)?.name || 'Вы')}</span>${x.c ? `<div class="txt">${esc(x.t)}</div>` : `<span class="txt">${esc(x.t)}</span>`}<time>${fmtAt(x.at)}</time></div>`).join('') || `<div class="ev"><span class="txt">Создана ${fmtAt(i.at)}</span></div>`}
        <form class="cmt" data-cmt><textarea name="t" rows="2" placeholder="Комментарий… (⌘↵ — отправить)"></textarea><button class="tbtn">Отправить</button></form></div></div>
    <div class="dr-side">
      ${sel('status', Object.entries(STATUS).map(([k, v]) => [k, v[0], `<span class="ico">${k === i.status ? icoOf(i) : stIco(k)}</span>`]), i.status, 'Статус')}
      ${sel('pri', PRI.map(([l, v]) => [v, l, `<span class="ico">${priIco(v)}</span>`]), +i.pri || 0, 'Приоритет')}
      ${sel('kind', [['', 'Обычная', `<span class="ico">${NORM_ICO}</span>`], ['strat', 'Стратегическая', `<span class="ico">${STRAT_ICO}</span>`]], i.kind || '', 'Тип')}
      ${sel('who', [['', 'Не назначен', ava('')], ...S.people.map(x => [x.id, x.name, ava(x.id)])], i.who || '', 'Исполнитель')}
      <hr>
      <div class="prop"><span>Метки</span><div class="pv labs">${(i.labels || []).map(labById).filter(Boolean).map(l => labChip(l, true)).join('')}<button type="button" class="chip add" data-labpop="${i.id}" aria-label="Добавить метку" title="Добавить метку">＋</button></div></div>
      ${sel('wk', [[0, 'Не в неделе'], ...Array.from({ length:12 }, (_, k) => [k + 1, `Неделя ${k + 1} · ${fmt(weekStart(k + 1))}`])], +i.wk || 0, 'Неделя')}
      <div class="prop"><span>Срок</span><button type="button" class="pv" data-duepick="${i.id}"><span class="ico">${CAL_ICO}</span><b class="${i.due ? (i.due < today() && i.status !== 'done' ? 'late' : '') : 'mut'}">${i.due ? fmt(i.due) : 'Без срока'}</b></button></div>
      <hr>
      ${sel('dir', S.dirs.map(x => [x.id, x.name, `<span class="dot" style="background:${dirColor(x)}"></span>`]), i.dir, 'Направление')}
      ${sel('proj', [['', 'Без блока'], ...(d?.projects || []).map(x => [x.id, x.name])], i.proj || '', 'Блок')}
      ${(d?.stages || []).length ? sel('st', [['', 'Без этапа'], ...d.stages.map(x => [x.id, x.name + (x.paused ? ' (пауза)' : '')])], i.st || '', 'Этап') : ''}
      <hr><button class="tbtn gh danger" data-idel="${i.id}">Удалить задачу</button></div></aside>`;
  if (old){ const sc = $('.dr-main', old)?.scrollTop || 0; old.outerHTML = html.replace('<aside class="drawer"', '<aside class="drawer still"'); const m = $('.dr-main'); if (m) m.scrollTop = sc; } else L.insertAdjacentHTML('beforeend', html);
  const t = $('.dr-ttl'); if (t){ t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
}
function openIssue(id){ ui.sel = id; ui.cur = id; render(); }
// массовые действия над выбранными задачами (X или ⇧-клик), как в Linear
function bulkBar(){
  const L = $('#layer'); $('.bulk', L)?.remove(); ui.pick.forEach(id => { if (!S.issues.some(i => i.id === id)) ui.pick.delete(id); });
  if (!ui.pick.size) return; const f = [...ui.pick][0];
  const sl = (k, label, opts) => `<label class="tbtn">${label}<select data-set="${k}" data-id="${f}" data-bulk><option value="" disabled selected>${label}</option>${opts}</select></label>`;
  L.insertAdjacentHTML('beforeend', `<div class="bulk"><b>${ui.pick.size} ${plural(ui.pick.size, 'задача', 'задачи', 'задач')}</b>
    ${sl('status', 'Статус', Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join(''))}
    ${sl('kind', 'Тип', '<option value="strat">Стратегическая</option><option value="">Обычная</option>')}
    ${sl('pri', 'Приоритет', PRI.map(([l, v]) => `<option value="${v}">${l}</option>`).join(''))}
    ${sl('wk', 'Неделя', `<option value="0">Не в неделе</option>` + Array.from({ length:12 }, (_, k) => `<option value="${k + 1}">Неделя ${k + 1}</option>`).join(''))}
    <button type="button" class="tbtn" data-bulklabpop>Метка</button>
    <button class="tbtn gh danger" data-bulkdel>Удалить</button><button class="tbtn gh" data-bulkclr aria-label="Снять выбор">✕</button></div>`);
}
function togglePick(id){ if (ui.pick.has(id)) ui.pick.delete(id); else ui.pick.add(id); render(); }
// выбор срока как в Linear: быстрые варианты + календарь, окно всегда целиком на экране
const MONN = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
function closeDatePop(){ document.getElementById('dpop')?.remove(); }
function datePop(anchor, cur, onPick){
  closeDatePop(); const el = document.createElement('div'); el.id = 'dpop'; el.className = 'dpop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Срок');
  const t0 = parse(today()), add = n => { const d = new Date(t0); d.setDate(d.getDate() + n); return iso(d); }, dow = (t0.getDay() + 6) % 7;
  const quick = [['Сегодня', today()], ['Завтра', add(1)], ...(dow < 5 ? [['Конец недели', add(6 - dow)]] : []), ['Следующая неделя', add(7 - dow)], ['Через 2 недели', add(14)]];
  let m = cur ? parse(cur) : new Date(t0); m = new Date(m.getFullYear(), m.getMonth(), 1);
  const paint = () => { const first = new Date(m), off = (first.getDay() + 6) % 7, days = []; const st = new Date(first); st.setDate(1 - off);
    for (let k = 0; k < 42; k++){ const d = new Date(st); d.setDate(st.getDate() + k); days.push(d); }
    el.innerHTML = `<div class="dq">${quick.map(([l, v]) => `<button type="button" data-dp="${v}"><span>${l}</span><small>${fmt(v)}</small></button>`).join('')}</div>
      <div class="dc"><div class="dh"><b>${MONN[m.getMonth()]} ${m.getFullYear()}</b><button type="button" data-dm="-1" aria-label="Прошлый месяц">‹</button><button type="button" data-dm="1" aria-label="Следующий месяц">›</button></div>
      <div class="dg">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x => `<i>${x}</i>`).join('')}${days.map(d => { const v = iso(d); return `<button type="button" data-dp="${v}" class="${d.getMonth() !== m.getMonth() ? 'o' : ''}${v === today() ? ' t' : ''}${v === cur ? ' on' : ''}">${d.getDate()}</button>`; }).join('')}</div></div>
      ${cur ? '<button type="button" class="dx" data-dp="">Убрать срок</button>' : ''}`; };
  paint(); placePop(el, anchor);
  el.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.dm){ m.setMonth(m.getMonth() + +b.dataset.dm); return paint(); }
    if (b.dataset.dp != null){ closeDatePop(); onPick(b.dataset.dp); } });
}
// всплывающее окно у кнопки: целиком на экране, закрывается кликом мимо и Esc
function placePop(el, anchor){
  document.body.appendChild(el); const r = anchor.getBoundingClientRect(), W = el.offsetWidth, H = el.offsetHeight, vw = innerWidth, vh = innerHeight;
  el.style.left = Math.max(8, Math.min(r.left, vw - W - 8)) + 'px';
  el.style.top = (r.bottom + 4 + H > vh - 8 ? Math.max(8, r.top - H - 4) : r.bottom + 4) + 'px';
  setTimeout(() => document.addEventListener('mousedown', function off(e){ if (!document.body.contains(el)) return document.removeEventListener('mousedown', off); if (!el.contains(e.target)){ el.remove(); document.removeEventListener('mousedown', off); } }), 0);
}
// метки задачи (или выбранных задач): поиск, галочки, новая метка по Enter
function labelPop(anchor, ids){
  closeDatePop(); const el = document.createElement('div'); el.id = 'dpop'; el.className = 'dpop lpop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Метки');
  const iss = () => ids.map(id => S.issues.find(x => x.id === id)).filter(Boolean); let q = '', cur = 0;
  el.innerHTML = '<input class="lq" placeholder="Найти или создать метку…" aria-label="Метка"><div class="ll"></div><button type="button" class="dx" data-lset>Настроить метки</button>';
  const inp = el.querySelector('.lq'), box = el.querySelector('.ll');
  const list = () => { const n = norm(q); const ls = (S.labels || []).filter(l => !n || norm(l.name).includes(n)); const exact = (S.labels || []).some(l => norm(l.name) === n); return { ls, make: q.trim() && !exact }; };
  const paint = () => { const { ls, make } = list(), all = iss(); const rows = ls.map(l => { const on = all.length && all.every(i => (i.labels || []).includes(l.id)); return `<button type="button" data-lt="${l.id}"><span class="cb${on ? ' on' : ''}">${on ? '✓' : ''}</span>${labIco(l)}<span class="nm">${esc(l.name)}</span><small>${S.issues.filter(i => (i.labels || []).includes(l.id)).length || ''}</small></button>`; });
    if (make) rows.push(`<button type="button" data-lnew><span class="cb">＋</span>${icoSvg(labIcon({ name:q }), 'var(--tx3)')}<span class="nm">Создать метку «${esc(q.trim())}»</span></button>`);
    box.innerHTML = rows.join('') || '<p class="le">Меток пока нет — введите название</p>'; cur = Math.min(cur, Math.max(0, rows.length - 1)); box.children[cur]?.classList?.add('cur'); };
  const toggle = id => { const all = iss(), l = labById(id); if (!l) return; const on = all.every(i => (i.labels || []).includes(id));
    all.forEach(i => { if (on){ i.labels = (i.labels || []).filter(x => x !== id); logIt(i, `Метка снята: ${l.name}`); } else if (!(i.labels || []).includes(id)){ i.labels = [...(i.labels || []), id]; logIt(i, `Метка: ${l.name}`); } });
    commit(); paint(); };
  const create = () => { const l = labelByName(q, true); if (!l) return; q = ''; inp.value = ''; toggle(l.id); };
  el.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.lt) return toggle(b.dataset.lt); if (b.dataset.lnew != null) return create();
    if (b.dataset.lset != null){ closeDatePop(); ui.sel = null; ui.view = 'settings'; render(); setTimeout(() => $('#labset')?.scrollIntoView?.({ block:'start' }), 0); } });
  inp.addEventListener('input', () => { q = inp.value; cur = 0; paint(); });
  inp.addEventListener('keydown', e => { const n = box.querySelectorAll('button').length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){ e.preventDefault(); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(n, 1); paint(); }
    else if (e.key === 'Enter'){ e.preventDefault(); box.querySelectorAll('button')[cur]?.click(); } else if (e.key === 'Escape'){ e.stopPropagation(); closeDatePop(); } });
  paint(); placePop(el, anchor); inp.focus();
}
// выбор иконки метки
function iconPop(anchor, l){
  closeDatePop(); const el = document.createElement('div'); el.id = 'dpop'; el.className = 'dpop ipop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Иконка метки');
  el.innerHTML = `<div class="ig">${Object.keys(LICONS).map(k => `<button type="button" data-ic="${k}" class="${labIcon(l) === k ? 'on' : ''}" title="${k}">${icoSvg(k, l.color, 16)}</button>`).join('')}</div><button type="button" class="dx" data-ic="">Авто по названию</button>`;
  el.addEventListener('click', e => { e.stopPropagation(); const b = e.target.closest('[data-ic]'); if (!b) return; l.icon = b.dataset.ic || undefined; if (!l.icon) delete l.icon; closeDatePop(); commit(); });
  placePop(el, anchor);
}
// меню команд ⌘K: переходы, действия и поиск задач в одном окне
function palette(){
  const n = ui.wkSel || defWeek(); const cur = S.issues.find(i => i.id === ui.sel);
  const go = (v, t) => ({ t, g:'Перейти', run:() => { ui.view = v; ui.sel = null; ui.group = v.startsWith('dir:') ? 'proj' : 'status'; if (v === 'week') ui.wkSel = 0; render(); } });
  const base = [
    { t:'Новая задача', g:'Действия', k:'C', run:() => newIssueModal() },
    { t:'Спросить агента', g:'Действия', k:'⌘J', run:() => window.kzAgent?.open() },
    { t:`Взять задачи в неделю ${n}`, g:'Действия', run:() => { ui.view = 'week'; render(); planModal(); } },
    ...(!closed(n) ? [{ t:`Закрыть неделю ${n}`, g:'Действия', run:() => closeWeekModal(n) }] : []),
    { t:'Новое направление', g:'Действия', run:() => newDirModal() },
    { t:ui.layout === 'board' ? 'Вид: список' : 'Вид: доска', g:'Действия', run:() => { ui.layout = ui.layout === 'board' ? 'list' : 'board'; saveView(); render(); } },
    ...(cur ? [...Object.entries(STATUS).map(([k, v]) => ({ t:`${issueKey(cur)}: статус → ${v[0]}`, g:'Задача', run:() => { setStatus(cur, k); commit(); } })),
      { t:`${issueKey(cur)}: взять в неделю ${n}`, g:'Задача', run:() => { applyProp(cur, 'wk', n); commit(); } },
      ...PRI.slice(1).map(([l, v]) => ({ t:`${issueKey(cur)}: приоритет → ${l}`, g:'Задача', run:() => { applyProp(cur, 'pri', v); commit(); } }))] : []),
    go('week', `Неделя ${n}`), go('my', 'Мои задачи'), go('all', 'Все задачи'), go('road', 'Дорожная карта'), go('tl', 'Таймлайн'), go('rank', 'Рейтинг'),
    ...S.dirs.map(d => go('dir:' + d.id, d.name)), go('import', 'Импорт плана'), go('settings', 'Настройки')
  ];
  let sel = 0, items = [];
  modal(`<div class="modal pal" role="dialog" aria-label="Команды"><input class="big" placeholder="Команда или поиск задачи…" autocomplete="off"><div class="pl"></div></div>`, m => {
    const inp = m.querySelector('input'), box = m.querySelector('.pl');
    const draw = () => { const q = norm(inp.value);
      const iss = q ? S.issues.filter(i => norm(issueKey(i) + ' ' + i.title).includes(q)).slice(0, 8).map(i => ({ t:`${issueKey(i)} ${i.title}`, g:'Задачи', ico:icoOf(i), run:() => openIssue(i.id) })) : [];
      items = [...base.filter(x => !q || norm(x.t + ' ' + x.g).includes(q)), ...iss]; sel = Math.min(sel, Math.max(0, items.length - 1)); let g = '';
      box.innerHTML = items.map((x, k) => `${x.g !== g ? `<div class="pg">${(g = x.g)}</div>` : ''}<button class="pi${k === sel ? ' on' : ''}" data-pi="${k}">${x.ico ? `<span class="ico">${x.ico}</span>` : ''}<span>${esc(x.t)}</span>${x.k ? `<kbd>${x.k}</kbd>` : ''}</button>`).join('') || '<div class="pg">Ничего не нашлось</div>';
      box.querySelector('.on')?.scrollIntoView?.({ block:'nearest' }); };
    const run = k => { const x = items[k]; if (!x) return; closeModal(); x.run(); };
    inp.addEventListener('input', () => { sel = 0; draw(); });
    inp.addEventListener('keydown', e => { if (e.key === 'ArrowDown'){ e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); } else if (e.key === 'ArrowUp'){ e.preventDefault(); sel = Math.max(0, sel - 1); draw(); } else if (e.key === 'Enter'){ e.preventDefault(); run(sel); } });
    box.addEventListener('click', e => { const b = e.target.closest('[data-pi]'); if (b) run(+b.dataset.pi); });
    draw(); inp.focus();
  });
}

// ---------- окна ----------
function modal(html, onMount){ const L = $('#layer'); $('.scrim', L)?.remove(); L.insertAdjacentHTML('beforeend', `<div class="scrim" data-scrim>${html}</div>`); onMount?.($('.scrim .modal', L)); }
const closeModal = () => $('#layer .scrim')?.remove();
function newIssueModal(pre = {}){
  const d0 = dirById(pre.dir) || dirById(ui.view.startsWith('dir:') ? ui.view.slice(4) : '') || S.dirs.find(d => d.status === 'active') || S.dirs[0];
  if (!d0){ toast('Сначала создайте направление'); return newDirModal(); }
  const v = { kind:pre.kind || '', status:pre.status || 'todo', pri:0, who:pre.who || '', dir:d0.id, proj:pre.proj ?? '', wk:pre.wk ?? (ui.view === 'week' ? (ui.wkSel || defWeek()) : 0), due:'' };
  const chips = () => { const d = dirById(v.dir);
    return `<label class="pick"><span class="ico">${stIco(v.status)}</span>${STATUS[v.status][0]}<select data-nv="status">${Object.entries(STATUS).map(([k, x]) => `<option value="${k}" ${v.status === k ? 'selected' : ''}>${x[0]}</option>`).join('')}</select></label>
      <label class="pick"><span class="ico">${v.kind === 'strat' ? STRAT_ICO : NORM_ICO}</span>${v.kind === 'strat' ? 'Стратегическая' : 'Обычная'}<select data-nv="kind"><option value="">Обычная</option><option value="strat" ${v.kind === 'strat' ? 'selected' : ''}>Стратегическая</option></select></label>
      <label class="pick"><span class="ico">${priIco(+v.pri)}</span>${PRI.find(x => x[1] === +v.pri)[0]}<select data-nv="pri">${PRI.map(([l, x]) => `<option value="${x}" ${+v.pri === x ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="pick">${ava(v.who)}${esc(person(v.who)?.name || 'Исполнитель')}<select data-nv="who"><option value="">Не назначен</option>${S.people.map(p => `<option value="${p.id}" ${v.who === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="pick"><span class="dot" style="background:${dirColor(d)}"></span>${esc(d.name)}<select data-nv="dir">${S.dirs.map(x => `<option value="${x.id}" ${v.dir === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="pick">${esc(projById(v.proj)?.name || 'Блок')}<select data-nv="proj"><option value="">Без блока</option>${(d.projects || []).map(p => `<option value="${p.id}" ${v.proj === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="pick">${+v.wk ? `Неделя ${v.wk}` : 'Неделя'}<select data-nv="wk"><option value="0">Не в неделе</option>${Array.from({ length:12 }, (_, k) => `<option value="${k + 1}" ${+v.wk === k + 1 ? 'selected' : ''}>Неделя ${k + 1}</option>`).join('')}</select></label>
      <button type="button" class="pick" data-nvdue>${CAL_ICO}${v.due ? fmt(v.due) : 'Срок'}</button>`; };
  modal(`<form class="modal" data-newf><div class="mh"><span class="dot" style="background:${dirColor(d0)}"></span>${esc(d0.key)} › Новая задача</div>
    <div class="mb"><input class="big" name="t" placeholder="Название задачи" required autocomplete="off"><textarea name="d" placeholder="Описание…"></textarea></div>
    <div class="chips" data-chips>${chips()}</div>
    <div class="mf"><label style="display:flex;align-items:center;gap:6px;color:var(--tx2);font-size:12px"><input type="checkbox" name="more"> Ещё одну</label><span class="sp"></span><button type="button" class="tbtn gh" data-cancel>Отмена</button><button class="tbtn pri">Создать <kbd style="color:#dfe2ff;border-color:rgba(255,255,255,.3)">⌘↵</kbd></button></div></form>`, m => {
    m.querySelector('[name=t]').focus();
    m.addEventListener('change', e => { const k = e.target.dataset.nv; if (!k) return; v[k] = e.target.value; if (k === 'dir') v.proj = ''; m.querySelector('[data-chips]').innerHTML = chips(); });
    m.addEventListener('click', e => { const b = e.target.closest('[data-nvdue]'); if (b) datePop(b, v.due, x => { v.due = x; m.querySelector('[data-chips]').innerHTML = chips(); }); });
    m.addEventListener('submit', e => { e.preventDefault(); const t = m.querySelector('[name=t]').value.trim(); if (!t) return;
      const i = newIssue({ kind:v.kind, title:t, desc:m.querySelector('[name=d]').value.trim(), status:v.status, pri:+v.pri, who:v.who, dir:v.dir, proj:v.proj, wk:+v.wk, due:v.due });
      const more = m.querySelector('[name=more]').checked; save(); render(); toast(`${issueKey(i)} создана`);
      if (more){ m.querySelector('[name=t]').value = ''; m.querySelector('[name=d]').value = ''; m.querySelector('[name=t]').focus(); } else closeModal(); });
    m.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)){ e.preventDefault(); m.requestSubmit(); } });
  });
}
function newDirModal(d){
  const isNew = !d; d = d || { name:'', goal:'', status:'active', color:COLORS[S.dirs.length % COLORS.length] };
  modal(`<form class="modal" data-dirf><div class="mh">${isNew ? 'Новое направление' : 'Направление'}</div><div class="mb">
    <input class="big" name="n" value="${esc(d.name)}" placeholder="Например, Построение медиахолдинга" required>
    <div class="field"><label>Цель направления на 12 недель</label><textarea name="g" rows="3" placeholder="Чего добиваемся">${esc(d.goal || '')}</textarea></div>
    <div class="two"><div class="field"><label>Статус</label><select name="s">${Object.entries(DSTAT).map(([k, v]) => `<option value="${k}" ${d.status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>
    <div class="field"><label>Цвет</label><select name="c">${COLORS.map((c, k) => `<option value="${c}" ${d.color === c ? 'selected' : ''}>${['Индиго', 'Оранжевый', 'Зелёный', 'Сиреневый', 'Красный', 'Бирюзовый', 'Жёлтый', 'Розовый'][k]}</option>`).join('')}</select></div></div></div>
    <div class="mf">${isNew ? '' : `<button type="button" class="tbtn gh danger" data-dirdel="${d.id}">Удалить направление</button>`}<span class="sp"></span><button type="button" class="tbtn gh" data-cancel>Отмена</button><button class="tbtn pri">${isNew ? 'Создать' : 'Сохранить'}</button></div></form>`, m => {
    m.querySelector('[name=n]').focus();
    m.addEventListener('submit', e => { e.preventDefault(); const f = n => m.querySelector(`[name=${n}]`).value.trim();
      if (isNew){ d = { id:uid(), key:keyOf(f('n')), name:f('n'), goal:f('g'), status:f('s'), color:f('c'), projects:[], regular:[], stages:[], metric:null }; S.dirs.push(d); ui.view = 'dir:' + d.id; }
      else Object.assign(d, { name:f('n'), goal:f('g'), status:f('s'), color:f('c') });
      closeModal(); commit(); });
  });
}
function projModal(p, dirId){
  const isNew = !p; p = p || { name:'', status:'active', start:'', end:'', note:'' };
  modal(`<form class="modal" data-projf><div class="mh">${isNew ? 'Новый блок' : 'Блок'}</div><div class="mb">
    <input class="big" name="n" value="${esc(p.name)}" placeholder="Например, Студия AI-сериалов" required>
    <div class="two"><div class="field"><label>Начало</label><input type="date" name="a" value="${p.start || ''}"></div><div class="field"><label>Цель — к дате</label><input type="date" name="b" value="${p.end || ''}"></div></div>
    <div class="field"><label>Статус</label><select name="s">${Object.entries(DSTAT).map(([k, v]) => `<option value="${k}" ${(p.status || 'active') === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>
    <div class="field"><label>Заметка</label><textarea name="o" rows="2">${esc(p.note || '')}</textarea></div></div>
    <div class="mf">${isNew ? '' : `<button type="button" class="tbtn gh danger" data-projdel="${p.id}">Удалить блок</button>`}<span class="sp"></span><button type="button" class="tbtn gh" data-cancel>Отмена</button><button class="tbtn pri">${isNew ? 'Создать' : 'Сохранить'}</button></div></form>`, m => {
    m.querySelector('[name=n]').focus();
    m.addEventListener('submit', e => { e.preventDefault(); const f = n => m.querySelector(`[name=${n}]`).value.trim();
      const o = { name:f('n'), start:f('a'), end:f('b'), status:f('s'), note:f('o') }; if (o.start && o.end && o.end < o.start) [o.start, o.end] = [o.end, o.start];
      if (isNew){ const d = dirById(dirId); (d.projects = d.projects || []).push({ id:uid(), ...o }); } else Object.assign(p, o);
      closeModal(); commit(); });
  });
}
function metricModal(d, onlyValue){
  const m = d.metric || { name:'', unit:'', start:0, target:0, log:[] };
  modal(`<form class="modal" data-mf><div class="mh">${esc(d.name)} · ${onlyValue ? 'новая цифра' : 'цель в цифрах'}</div><div class="mb">
    ${onlyValue ? '' : `<div class="field"><label>Что считаем</label><input name="n" value="${esc(m.name)}" placeholder="Например, подписчики в Telegram" required></div>
    <div class="two"><div class="field"><label>Было на старте</label><input name="s" inputmode="decimal" value="${m.start || 0}"></div><div class="field"><label>Цель за 12 недель</label><input name="t" inputmode="decimal" value="${m.target || ''}" required></div></div>
    <div class="field"><label>Единица</label><input name="u" value="${esc(m.unit || '')}" placeholder="чел., ₽, роликов"></div>`}
    <div class="field"><label>Сколько сейчас</label><input name="v" inputmode="decimal" value="${metricNow(m) || ''}"></div></div>
    <div class="mf"><span class="sp"></span><button type="button" class="tbtn gh" data-cancel>Отмена</button><button class="tbtn pri">Сохранить</button></div></form>`, el => {
    el.querySelector('input').focus();
    el.addEventListener('submit', e => { e.preventDefault(); const f = n => el.querySelector(`[name=${n}]`)?.value.trim(); const num = s => parseFloat(String(s || '').replace(',', '.').replace(/\s/g, ''));
      const before = d.metric ? tierOf(metricPct(d.metric)) : null;
      if (!onlyValue) d.metric = Object.assign(m, { name:f('n'), unit:f('u'), start:num(f('s')) || 0, target:num(f('t')) || 0 });
      const v = num(f('v')); if (isFinite(v) && v !== metricNow(d.metric)) (d.metric.log = d.metric.log || []).push({ d:today(), v });
      const after = tierOf(metricPct(d.metric)); closeModal(); commit();
      if (before && after[0] > before[0]) toast(`Новое звание: ${after[2]}!`); });
  });
}
function updModal(d){
  const cur = lastUpd(d)?.health || 'on';
  modal(`<form class="modal" data-updf><div class="mh"><span class="dot" style="background:${dirColor(d)}"></span>${esc(d.name)} · обновление</div><div class="mb">
    <div class="hpick">${Object.entries(HEALTH).map(([k, v]) => `<label><input type="radio" name="h" value="${k}" ${cur === k ? 'checked' : ''}><span class="dot" style="background:${v[1]}"></span>${v[0]}</label>`).join('')}</div>
    <textarea name="t" rows="5" placeholder="Что сделано, что дальше, что мешает"></textarea></div>
    <div class="mf"><span class="sp"></span><button type="button" class="tbtn gh" data-cancel>Отмена</button><button class="tbtn pri">Опубликовать</button></div></form>`, m => {
    m.querySelector('textarea').focus();
    m.addEventListener('submit', e => { e.preventDefault(); addUpdate(d, m.querySelector('[name=h]:checked').value, m.querySelector('[name=t]').value); closeModal(); commit(); toast('Обновление сохранено'); });
  });
}
function planModal(){
  const n = ui.wkSel || defWeek(); const cand = S.issues.filter(i => !['done', 'canceled'].includes(i.status) && +i.wk !== n && dirById(i.dir)?.status !== 'hold');
  const by = S.dirs.map(d => ({ d, a:cand.filter(i => i.dir === d.id) })).filter(x => x.a.length);
  modal(`<form class="modal" data-planf style="width:min(720px,94vw)"><div class="mh">Взять задачи в неделю ${n}</div><div class="mb" style="max-height:56vh;overflow:auto">
    <input class="wkg" data-pq placeholder="Поиск…">
    ${by.map(({ d, a }) => `<div style="margin-top:10px;font-weight:600;display:flex;align-items:center;gap:8px"><span class="dot" style="background:${dirColor(d)}"></span>${esc(d.name)}</div>${a.map(i => `<label class="cl-row" data-pi="${esc(norm(i.title))}"><input type="checkbox" name="i" value="${i.id}"><span class="ico">${icoOf(i)}</span><span>${esc(i.title)}</span>${projById(i.proj) ? `<span class="chip">${esc(projById(i.proj).name)}</span>` : ''}${i.wk ? `<span class="chip wk">нед. ${i.wk}</span>` : ''}</label>`).join('')}`).join('') || '<p style="color:var(--tx3)">Все открытые задачи уже в этой неделе.</p>'}
    </div><div class="mf"><span class="sp"></span><button type="button" class="tbtn gh" data-cancel>Отмена</button><button class="tbtn pri">Взять в неделю</button></div></form>`, m => {
    m.querySelector('[data-pq]').focus();
    m.addEventListener('input', e => { if (e.target.dataset.pq == null) return; const q = norm(e.target.value); m.querySelectorAll('[data-pi]').forEach(r => r.hidden = q && !r.dataset.pi.includes(q)); });
    m.addEventListener('submit', e => { e.preventDefault(); const ids = [...m.querySelectorAll('[name="i"]:checked')].map(x => x.value);
      ids.forEach(id => { const i = S.issues.find(x => x.id === id); i.wk = n; if (i.status === 'backlog') i.status = 'todo'; });
      closeModal(); commit(); toast(`В неделю ${n}: ${ids.length} ${plural(ids.length, 'задача', 'задачи', 'задач')}`); });
  });
}
function closeWeekModal(n){
  if (n > weekNow()) return toast('Эта неделя ещё не началась');
  const a = weekIssues(n); const dn = a.filter(i => i.status === 'done'); const open = a.filter(i => i.status !== 'done');
  const ms = S.dirs.filter(d => d.metric && d.status !== 'hold');
  modal(`<form class="modal" data-clf style="width:min(680px,94vw)"><div class="mh">Закрыть неделю ${n} · ${fmt(weekStart(n))} – ${fmt(weekEnd(n))}</div><div class="mb" style="max-height:60vh;overflow:auto">
    <div style="display:flex;align-items:baseline;gap:12px;margin:6px 0 4px"><span class="big-n">${pct(dn.length, a.length)}%</span><span style="color:var(--tx2)">выполнено ${dn.length} из ${a.length}${a.some(isStrat) ? ` · стратегических ${dn.filter(isStrat).length} из ${a.filter(isStrat).length}` : ''}${S.weeks[n]?.goal ? ` · цель: ${esc(S.weeks[n].goal)}` : ''}</span></div>
    ${open.length ? `<h4 style="margin:14px 0 4px;font-size:12.5px;color:var(--tx2)">Не сделано — перенести на неделю ${Math.min(12, n + 1)}?</h4>${open.map(i => `<label class="cl-row"><input type="checkbox" name="carry" value="${i.id}" checked><span class="ico">${icoOf(i)}</span><span>${esc(i.title)}</span></label>`).join('')}` : ''}
    ${ms.length ? `<h4 style="margin:16px 0 4px;font-size:12.5px;color:var(--tx2)">Цифры целей на конец недели</h4>${ms.map(d => `<div class="cl-row"><span class="dot" style="background:${dirColor(d)}"></span><span>${esc(d.metric.name)} <small style="color:var(--tx3)">· ${esc(d.name)}</small></span><input name="m:${d.id}" inputmode="decimal" value="${metricNow(d.metric)}" style="width:110px;background:var(--panel);border:1px solid var(--line2);border-radius:6px;padding:4px 8px;outline:none"></div>`).join('')}` : ''}
    ${S.dirs.filter(d => d.status === 'active').length ? `<h4 style="margin:16px 0 4px;font-size:12.5px;color:var(--tx2)">Как идут направления</h4>${S.dirs.filter(d => d.status === 'active').map(d => `<div class="cl-row"><span class="dot" style="background:${dirColor(d)}"></span><span>${esc(d.name)}</span><select name="h:${d.id}" style="background:var(--panel);border:1px solid var(--line2);border-radius:6px;padding:4px 8px">${Object.entries(HEALTH).map(([k, v]) => `<option value="${k}" ${(lastUpd(d)?.health || 'on') === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>`).join('')}` : ''}
    <div class="field"><label>Итог недели: что сработало, что мешало</label><textarea name="note" rows="3"></textarea></div></div>
    <div class="mf"><span class="sp"></span><button type="button" class="tbtn gh" data-cancel>Отмена</button><button class="tbtn pri">Закрыть неделю</button></div></form>`, m => {
    m.addEventListener('submit', e => { e.preventDefault();
      const carry = [...m.querySelectorAll('[name=carry]:checked')].map(x => x.value); const nx = Math.min(12, n + 1); const ups = [];
      carry.forEach(id => { const i = S.issues.find(x => x.id === id); if (i && nx !== n) i.wk = nx; });
      ms.forEach(d => { const v = parseFloat(String(m.querySelector(`[name="m:${d.id}"]`).value).replace(',', '.').replace(/\s/g, '')); if (!isFinite(v) || v === metricNow(d.metric)) return;
        const b = tierOf(metricPct(d.metric)); (d.metric.log = d.metric.log || []).push({ d:weekEnd(n) < today() ? weekEnd(n) : today(), v }); const a2 = tierOf(metricPct(d.metric)); if (a2[0] > b[0]) ups.push(`${d.name}: ${a2[2]}`); });
      const note = m.querySelector('[name=note]').value.trim();
      S.dirs.filter(d => d.status === 'active').forEach(d => { const h = m.querySelector(`[name="h:${d.id}"]`)?.value; if (h) addUpdate(d, h, note ? `Неделя ${n}: ${note}` : `Неделя ${n} закрыта`); });
      wk(n).closed = { at:new Date().toISOString(), done:dn.length, total:a.length, note };
      closeModal(); if (ui.view === 'week' && (ui.wkSel || defWeek()) === n && nx !== n) ui.wkSel = nx; commit();
      toast(ups.length ? `Неделя ${n} закрыта · новое звание — ${ups.join(', ')}` : `Неделя ${n} закрыта · ${pct(dn.length, a.length)}%`); });
  });
}
function toast(t){ $$('.toast').forEach(x => x.remove()); const el = document.createElement('div'); el.className = 'toast'; el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 3200); }

// ---------- отрисовка ----------
function render(){
  if (!S) return;
  if (!S.dirs.length && ['road', 'rank', 'tl', 'plan', 'my', 'all'].includes(ui.view)) ui.view = 'week'; // пустой аккаунт — сразу «С чего начать»
  try { sessionStorage.setItem('kz-app-ui', JSON.stringify({ view:ui.view, group:ui.group, dtab:ui.dtab, tlz:ui.tlz })); } catch (e) {}
  const b = $('#body'); const keep = b.scrollTop; const same = render.last === ui.view; render.last = ui.view;
  paintSide(); b.className = ['body', ...[...ui.hide].map(k => 'hp-' + k)].join(' ');
  const v = ui.view;
  if (v === 'week') viewWeek(); else if (v === 'my') viewMy(); else if (v === 'all') viewAll(); else if (v === 'plan') viewPlan(); else if (v === 'road') viewRoad();
  else if (v === 'tl') viewTl(); else if (v === 'rank') viewRank(); else if (v === 'import') viewImport(); else if (v === 'settings') viewSettings();
  else if (v.startsWith('dir:')) viewDir(v.slice(4)); else { ui.view = 'week'; return render(); }
  if (same && v !== 'tl') b.scrollTop = keep;
  drawer(); bulkBar();
}

// ---------- события ----------
const findSub = id => { for (const i of S.issues){ const s = (i.subs || []).find(x => x.id === id); if (s) return { i, s }; } return {}; };
const findReg = id => { for (const d of S.dirs){ const r = (d.regular || []).find(x => x.id === id); if (r) return { d, r }; } return {}; };
document.addEventListener('click', e => {
  { const b = e.target.closest?.('[data-drnav]'); if (b){ const ids = [...new Set($$('#body [data-row]').map(x => x.dataset.row))]; const k = ids.indexOf(ui.sel); const nx = ids[k + +b.dataset.drnav]; if (nx){ ui.cur = nx; openIssue(nx); } else toast(+b.dataset.drnav > 0 ? 'Это последняя задача в списке' : 'Это первая задача в списке'); return; } }
  if (e.target.closest?.('[data-regfold]')){ ui.regOpen = !ui.regOpen; return render(); }
  { const b = e.target.closest?.('[data-tlfold]'); if (b){ const d = dirById(b.dataset.tlfold); ui.tlOpen = ui.tlOpen || {}; ui.tlOpen[d.id] = !((ui.tlOpen[d.id]) ?? d.status !== 'hold'); return render(); } }
  { const b = e.target.closest?.('[data-impgo]'); if (b){ if (b.dataset.impgo === 'md'){ importMd(ui.impText); ui.impText = ''; } else importList(); return; } }
  { const b = e.target.closest?.('[data-fpop],[data-dpop],[data-fclr]'); if (b){ const d = b.dataset;
    if (d.fclr != null){ if (d.fclr === '*') ui.f = {}; else delete ui.f[d.fclr]; return render(); }
    if (d.fpop != null) return filterPop(b, d.fpop); return displayPop(b); } }
  { const b = e.target.closest?.('[data-labpop],[data-bulklabpop],[data-licon],[data-lcol],[data-ldel]'); if (b){ const d = b.dataset;
    if (d.labpop) return labelPop(b, [d.labpop]); if (d.bulklabpop != null) return labelPop(b, [...ui.pick]);
    const l = labById(d.licon || d.lcol || d.ldel); if (!l) return;
    if (d.licon) return iconPop(b, l); if (d.lcol){ l.color = d.c; return commit(); }
    if (d.ldel && confirm(`Удалить метку «${l.name}»? С задач она тоже снимется.`)){ S.labels = S.labels.filter(x => x !== l); S.issues.forEach(i => { if ((i.labels || []).includes(l.id)) i.labels = i.labels.filter(x => x !== l.id); }); if (ui.f.lab) ui.f.lab = ui.f.lab.filter(x => x !== l.id); return commit(); } return; } }
  { const b = e.target.closest?.('[data-duepick]'); if (b){ const i = S.issues.find(x => x.id === b.dataset.duepick); if (i) datePop(b, i.due || '', v => { applyProp(i, 'due', v); commit(); }); return; } }
  const q = s => e.target.closest(s); let b;
  if (q('[data-scrim]') && e.target.matches('[data-scrim]')) return closeModal();
  if (q('[data-cancel]')) return closeModal();
  if ((b = q('[data-side]'))){ ui.side = !ui.side; return paintSide(); }
  if ((b = q('[data-go]'))){ ui.view = b.dataset.go; ui.sel = null; ui.side = false; ui.q = ''; ui.group = ui.view.startsWith('dir:') ? 'proj' : savedGroup(); if (ui.view === 'week') ui.wkSel = 0; ui.tlScroll = true; ui.planScroll = true; return render(); }
  if ((b = q('[data-new]'))){ let pre = {}; try { pre = JSON.parse(b.dataset.new || '{}'); } catch (x) {} return newIssueModal(pre); }
  if (q('[data-palette]')) return palette();
  if (q('[data-newdir]')) return newDirModal();
  if ((b = q('[data-editdir]'))) return newDirModal(dirById(b.dataset.editdir));
  if ((b = q('[data-newproj]'))) return projModal(null, b.dataset.newproj);
  if ((b = q('[data-editproj]'))) return projModal(projById(b.dataset.editproj));
  if ((b = q('[data-pick]'))){ e.stopPropagation(); return togglePick(b.dataset.pick); }
  if ((b = q('[data-row]')) && (e.shiftKey || e.metaKey || e.ctrlKey) && !q('select')){ e.preventDefault(); return togglePick(b.dataset.row); }
  if (q('[data-bulkclr]')){ ui.pick.clear(); return render(); }
  if (q('[data-bulkdel]')){ const n = ui.pick.size; if (confirm(`Удалить ${n} ${plural(n, 'задачу', 'задачи', 'задач')}? Это нельзя отменить.`)){ S.issues = S.issues.filter(i => !ui.pick.has(i.id)); ui.pick.clear(); if (!S.issues.some(i => i.id === ui.sel)) ui.sel = null; commit(); } return; }
  if ((b = q('[data-open]'))) return openIssue(b.dataset.open);
  if ((b = q('[data-row]')) && !q('select') && !q('.ico')) return openIssue(b.dataset.row);
  if (q('[data-closedr]')){ ui.sel = null; return render(); }
  if ((b = q('[data-group]'))){ ui.group = b.dataset.group; return render(); }
  if ((b = q('[data-layout]'))){ ui.layout = b.dataset.layout; saveView(); return render(); }
  if ((b = q('[data-dtab]'))){ ui.dtab = b.dataset.dtab; return render(); }
  if ((b = q('[data-wk]'))){ ui.wkSel = +b.dataset.wk; return render(); }
  if ((b = q('[data-wksel]'))){ ui.wkSel = +b.dataset.wksel; return render(); }
  if ((b = q('[data-gowk]'))){ ui.view = 'week'; ui.wkSel = +b.dataset.gowk; return render(); }
  if ((b = q('[data-close]'))) return closeWeekModal(+b.dataset.close);
  if (q('[data-plan]')) return planModal();
  if ((b = q('[data-tlz]'))){ ui.tlz = +b.dataset.tlz; ui.tlScroll = true; return render(); }
  if (q('[data-tltoday]')){ ui.tlScroll = true; return render(); }
  if ((b = q('[data-metric]'))) return metricModal(dirById(b.dataset.metric));
  if ((b = q('[data-metricv]'))) return metricModal(dirById(b.dataset.metricv), true);
  if ((b = q('[data-stage]'))){ const [di, si] = b.dataset.stage.split(':'); const s = dirById(di)?.stages.find(x => x.id === si); if (s){ s.paused = !s.paused; commit(); } return; }
  if ((b = q('[data-upd]'))) return updModal(dirById(b.dataset.upd));
  if ((b = q('[data-labdel]'))){ const i = S.issues.find(x => x.id === ui.sel); if (i){ i.labels = (i.labels || []).filter(x => x !== b.dataset.labdel); commit(); } return; }
  if ((b = q('[data-subdel]'))){ const { i, s } = findSub(b.dataset.subdel); if (i){ i.subs.splice(i.subs.indexOf(s), 1); commit(); } return; }
  if ((b = q('[data-regdel]'))){ const { d, r } = findReg(b.dataset.regdel); if (d){ d.regular.splice(d.regular.indexOf(r), 1); commit(); } return; }
  if ((b = q('[data-newreg]'))){ const d = dirById(b.dataset.newreg); (d.regular = d.regular || []).push({ id:uid(), t:'Новая регулярная задача' }); commit(); setTimeout(() => { const el = $$('[data-regt]').at(-1); el?.focus(); el?.select(); }, 0); return; }
  if ((b = q('[data-idel]'))){ const i = S.issues.find(x => x.id === b.dataset.idel); if (i && confirm(`Удалить задачу «${i.title}»?`)){ S.issues.splice(S.issues.indexOf(i), 1); ui.sel = null; commit(); } return; }
  if ((b = q('[data-dirdel]'))){ const d = dirById(b.dataset.dirdel); const n = S.issues.filter(i => i.dir === d.id).length;
    if (d && confirm(`Удалить направление «${d.name}»${n ? ` и ${n} ${plural(n, 'задачу', 'задачи', 'задач')}` : ''}? Это нельзя отменить.`)){ S.dirs.splice(S.dirs.indexOf(d), 1); S.issues = S.issues.filter(i => i.dir !== d.id); ui.view = 'week'; closeModal(); commit(); } return; }
  if ((b = q('[data-projdel]'))){ const p = projById(b.dataset.projdel), d = dirOfProj(p.id); if (confirm(`Удалить блок «${p.name}»? Задачи останутся в направлении без блока.`)){ d.projects.splice(d.projects.indexOf(p), 1); S.issues.forEach(i => { if (i.proj === p.id) i.proj = ''; }); closeModal(); commit(); } return; }
  if ((b = q('[data-me]'))){ S.me = b.dataset.me; return commit(); }
  if ((b = q('[data-pdel]'))){ const p = person(b.dataset.pdel); if (p && confirm(`Удалить «${p.name}» из команды? Задачи останутся без исполнителя.`)){ S.people.splice(S.people.indexOf(p), 1); S.issues.forEach(i => { if (i.who === p.id) i.who = ''; }); if (S.me === p.id) S.me = ''; commit(); } return; }
});
document.addEventListener('change', e => {
  const el = e.target, ds = el.dataset;
  if (ds.lname){ const l = labById(ds.lname), n = el.value.trim(); if (l && n){ l.name = n; return commit(); } return render(); }
  if (ds.set && ds.id){ const ids = ui.pick?.has(ds.id) && ds.bulk != null ? [...ui.pick] : [ds.id]; let v = el.value; if (ds.set === 'pri' || ds.set === 'wk') v = +v;
    for (const id of ids){ const i = S.issues.find(x => x.id === id); if (i) applyProp(i, ds.set, v); }
    return commit(); }
  if (ds.labadd){ const i = S.issues.find(x => x.id === ds.labadd); let id = el.value; if (!i || !id) return;
    if (id === '_new'){ const n = prompt('Название метки (например, Reels, Пост, Найм)'); const l = labelByName(n, true); if (!l) return render(); id = l.id; }
    i.labels = [...new Set([...(i.labels || []), id])]; logIt(i, `Метка: ${labById(id)?.name}`); return commit(); }
  if (ds.bulklab != null && el.matches('select[data-bulklab]')){ const id = el.value; ui.pick.forEach(pid => { const i = S.issues.find(x => x.id === pid); if (i && !(i.labels || []).includes(id)){ i.labels = [...(i.labels || []), id]; logIt(i, `Метка: ${labById(id)?.name}`); } }); return commit(); }
  if (ds.labf != null && el.matches('select[data-labf]')){ ui.lab = el.value; return render(); }
  if (ds.prif != null && el.matches('select[data-prif]')){ ui.pri = el.value; return render(); }
  if (ds.dstat){ dirById(ds.dstat).status = el.value; return commit(); }
  if (ds.pstat){ projById(ds.pstat).status = el.value; return commit(); }
  if (ds.who != null && el.matches('select[data-who]')){ ui.who = el.value; return render(); }
  if (ds.wkgoal){ wk(+ds.wkgoal).goal = el.value.trim(); return save(); }
  if (ds.regt){ const { r } = findReg(ds.regt); if (r){ r.t = el.value.trim(); save(); } return; }
  if (ds.regck){ const { r } = findReg(ds.regck); if (r){ if (el.checked) r.done = ui.wkSel || defWeek(); else delete r.done; commit(); } return; }
  if (ds.subck){ const { i, s } = findSub(ds.subck); if (s){ s.done = el.checked; if (el.checked) logIt(i, `Готово: ${s.t}`); if (i.subs.every(x => x.done) && i.status !== 'done') setStatus(i, 'done'); else if (!el.checked && i.status === 'done') setStatus(i, 'doing'); else if (el.checked && ['todo', 'backlog'].includes(i.status)) setStatus(i, 'doing'); commit(); } return; }
  if (ds.subt){ const { s } = findSub(ds.subt); if (s){ s.t = el.value.trim(); save(); } return; }
  if (ds.f){ const i = S.issues.find(x => x.id === ui.sel); if (i){ i[ds.f] = el.value.trim(); save(); render(); } return; }
  if (ds.cyc != null && el.value){ S.cycle.start = mondayOf(el.value); return commit(); }
  if (ds.imp != null){ const f = el.files?.[0]; if (f) f.text().then(t => { ui.impText = t; const ta = $('[data-imptext]'); if (ta) ta.value = t; impPreview(); }); el.value = ''; }
  if (ds.impdir != null){ ui.impDir = el.value; ui.impProj = ''; return impPreview(); } if (ds.impnd != null){ ui.impNd = el.value; return; } if (ds.impproj != null){ ui.impProj = el.value; return; } if (ds.impwk != null){ ui.impWk = el.value; return; }
});
// одно изменение свойства задачи — с записью в историю
function applyProp(i, k, v, by = 'me'){
  if (k === 'status') return setStatus(i, v, by);
  if (String(i[k] ?? '') === String(v ?? '')) return false;
  const name = { kind:'Тип', pri:'Приоритет', wk:'Неделя', due:'Срок', who:'Исполнитель', dir:'Направление', proj:'Блок', st:'Этап' }[k] || k;
  const show = x => k === 'kind' ? (x === 'strat' ? 'стратегическая' : 'обычная') : k === 'pri' ? PRI.find(p => p[1] === +x)?.[0] : k === 'wk' ? (+x ? `неделя ${x}` : 'не в неделе') : k === 'due' ? (x ? fmt(x) : 'без срока') : k === 'who' ? (person(x)?.name || 'не назначен') : k === 'dir' ? dirById(x)?.name : k === 'proj' ? (projById(x)?.name || 'без блока') : k === 'st' ? (dirById(i.dir)?.stages || []).find(z => z.id === x)?.name || 'без этапа' : x;
  logIt(i, `${name}: ${show(v) ?? '—'}`, by); i[k] = v;
  if (k === 'dir'){ i.proj = ''; i.st = ''; } if (k === 'wk' && v && i.status === 'backlog') i.status = 'todo';
  return true;
}
// перетаскивание карточек между колонками
let dragId = null;
document.addEventListener('dragstart', e => { const c = e.target.closest?.('[data-card]'); if (!c) return; dragId = c.dataset.card; try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); } catch (x) {} setTimeout(() => c.classList.add('drag'), 0); });
document.addEventListener('dragend', () => { dragId = null; $$('.kc.drag').forEach(x => x.classList.remove('drag')); $$('.kcol.over').forEach(x => x.classList.remove('over')); });
document.addEventListener('dragover', e => { const col = e.target.closest?.('[data-drop]'); if (!col || !dragId) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; $$('.kcol.over').forEach(x => x !== col && x.classList.remove('over')); col.classList.add('over'); });
document.addEventListener('drop', e => { const col = e.target.closest?.('[data-drop]'); if (!col || !dragId) return; e.preventDefault(); moveCard(dragId, col.dataset.drop); dragId = null; });
function moveCard(id, drop){
  const i = S.issues.find(x => x.id === id); if (!i) return; const [k, v] = [drop.slice(0, drop.indexOf(':')), drop.slice(drop.indexOf(':') + 1)];
  if (k === 'status'){ if (!setStatus(i, v)) return render(); }
  else if (k === 'proj'){ if ((i.proj || '') === v) return render(); i.proj = v; if (v) i.dir = dirOfProj(v)?.id || i.dir; }
  else if (k === 'dir'){ if (i.dir === v) return render(); i.dir = v; i.proj = ''; i.st = ''; }
  else if (k === 'pri'){ if ((+i.pri || 0) === +v) return render(); applyProp(i, 'pri', +v); }
  else if (k === 'who'){ if ((i.who || '') === v) return render(); applyProp(i, 'who', v); }
  else if (k === 'wk'){ if ((+i.wk || 0) === +v) return render(); applyProp(i, 'wk', +v); }
  else if (k === 'kind'){ if ((i.kind || '') === v) return render(); applyProp(i, 'kind', v); }
  else return render();
  commit();
}
document.addEventListener('input', e => {
  if (e.target.dataset.imptext != null){ ui.impText = e.target.value; return impPreview(); }
  if (e.target.dataset.q != null){ ui.q = e.target.value; const pos = e.target.selectionStart; render(); const el = $('[data-q]'); if (el){ el.focus(); el.setSelectionRange(pos, pos); } }
  if (e.target.classList.contains('dr-ttl')){ e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; }
});
document.addEventListener('submit', e => {
  if (e.target.matches('[data-mset]')){ e.preventDefault(); const d = dirById(e.target.dataset.mset), f = n => e.target.elements[n].value.trim(); const st = num(f('s')) || 0, tg = num(f('t'));
    if (!(tg > st)) return toast('Цель должна быть больше, чем сейчас'); d.metric = { name:f('n'), unit:f('u'), start:st, target:tg, log:[] }; commit(); return toast(`Цель задана: ${d.metric.name} → ${nf(tg)}`); }
  if (e.target.matches('[data-mval]')){ e.preventDefault(); const v = num(e.target.elements.v.value); if (!isFinite(v)) return; return setMetricVal(dirById(e.target.dataset.mval), v); }
  if (e.target.matches('[data-cmt]')){ e.preventDefault(); const t = e.target.t.value.trim(); const i = S.issues.find(x => x.id === ui.sel); if (i && t){ logIt(i, t, 'me', true); commit(); setTimeout(() => { const a = $('.dr-main'); if (a) a.scrollTop = a.scrollHeight; }, 0); } return; }
  if (e.target.matches('[data-ladd]')){ e.preventDefault(); const l = labelByName(e.target.n.value, true); if (l) commit(); return; }
  if (e.target.matches('[data-padd]')){ e.preventDefault(); const n = e.target.n.value.trim(); if (!n) return; const p = { id:uid(), name:n }; S.people.push(p); if (!S.me) S.me = p.id; commit(); }
});
document.addEventListener('keydown', e => {
  const t = e.target; const typing = t.matches?.('input,textarea,select,[contenteditable]');
  if (t.dataset?.subnew != null && e.key === 'Enter'){ e.preventDefault(); const i = S.issues.find(x => x.id === ui.sel); const v = t.value.trim(); if (i && v){ (i.subs = i.subs || []).push({ id:uid(), t:v, done:false }); commit(); setTimeout(() => $('[data-subnew]')?.focus(), 0); } return; }
  if (t.classList?.contains('dr-ttl') && e.key === 'Enter'){ e.preventDefault(); t.blur(); return; }
  if (t.closest?.('[data-cmt]') && e.key === 'Enter' && (e.metaKey || e.ctrlKey)){ e.preventDefault(); t.closest('form').requestSubmit(); return; }
  if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'л' || e.code === 'KeyK')){ e.preventDefault(); return palette(); }
  if ((e.metaKey || e.ctrlKey) && (e.key === 'j' || e.key === 'о' || e.code === 'KeyJ')){ e.preventDefault(); return window.kzAgent?.toggle(); }
  if (e.key === 'Escape'){ if ($('#dpop')) return closeDatePop(); if ($('#layer .scrim')) return closeModal(); if (ui.sel){ ui.sel = null; return render(); } if (ui.pick.size){ ui.pick.clear(); return render(); } }
  if (typing || e.metaKey || e.ctrlKey || e.altKey || $('#layer .scrim')) return;
  const code = e.code;
  if (code === 'KeyC'){ e.preventDefault(); return newIssueModal(); }
  if (code === 'Slash'){ const q = $('[data-q]'); if (q){ e.preventDefault(); q.focus(); } return; }
  if (code === 'KeyJ' || code === 'KeyK' || e.key === 'ArrowDown' || e.key === 'ArrowUp'){
    const ids = $$('#body [data-row]').map(x => x.dataset.row); if (!ids.length) return; e.preventDefault();
    const k = ids.indexOf(ui.cur), dn = code === 'KeyJ' || e.key === 'ArrowDown'; ui.cur = ids[k < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, k + (dn ? 1 : -1)))];
    $$('#body .cur').forEach(x => x.classList.remove('cur')); const el = $(`#body [data-row="${ui.cur}"]`); el?.classList.add('cur'); el?.scrollIntoView?.({ block:'nearest' });
    if (ui.sel) openIssue(ui.cur); return; }
  if ((e.key === 'Enter' || code === 'KeyO') && ui.cur){ e.preventDefault(); return openIssue(ui.cur); }
  if (code === 'KeyX' && ui.cur){ e.preventDefault(); return togglePick(ui.cur); }
});

// ---------- запуск ----------
async function boot(){
  try { S = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
  if (!S) S = blank();
  if (!window.claude){ syncNote = 'Только на этом устройстве'; render(); return; }
  syncNote = 'Подключаюсь…';
  try {
    const db = await window.claude.use('db'); const user = await window.claude.use('user'); const id = await user.id();
    ref = db.doc(`data/users/${id}/app/state`);
    const snap = await ref.get(); const remote = snap.exists ? snap.data() : null;
    if (remote && remote.v) S = remote; else if (S.dirs.length || S.issues.length) await ref.set(S);
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
    syncNote = 'Сохранено'; render();
    ref.onSnapshot(s => { const r = s.exists ? s.data() : null; if (!r || dirty) return; if (JSON.stringify(r) === JSON.stringify(S)) return; S = r; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} render(); });
  } catch (e) { console.warn(e); syncNote = 'Нет связи с облаком — работаю на устройстве'; render(); }
}
render.last = null;
window.kzApp = { isStrat, parseList, get S(){ return S; }, ui, render, commit, save, toast, parseMd, importMd, newIssue, weekNow, defWeek, weekStart, weekEnd, closed, issueKey, findIssue, dirById, projById, person,
  setStatus, applyProp, logIt, labelByName, labById, addUpdate, lastUpd, HEALTH, STATUS, DSTAT, PRI, metricNow, metricPct, tierOf, keyOf, uid, today, fmt, palette, openIssue, COLORS,
  replaceState(x){ S = x; commit(); }, snapshot(){ return JSON.parse(JSON.stringify(S)); } };
boot();
})();
