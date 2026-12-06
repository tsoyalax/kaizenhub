// KaizenHub /app — контент в стиле Linear. Два раздела:
//   «План-факт» — KPI недели по направлениям (как KPI на неделю в «Контенте» KaizenHub): видео (сценарии, снято, опубликовано)
//                 и подписчики (план прироста против факта). Без циклов: неделя ‹ ›, таблица недель, итог месяца.
//   «Производство» — ролики по этапам: идея → сценарий → съёмка → монтаж → готово → опубликовано.
// Направления (VPN, личный блог…) — со своими аккаунтами (Instagram, YouTube, Telegram, TikTok); подписчики обновляются сами
// через /api/metrics (window.claude.use('metrics')), без ключа — вручную. Данные — data/users/<id>/app/content.
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const uid = () => Math.random().toString(36).slice(2, 10);
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const diff = (a, b) => Math.round((parse(a) - parse(b)) / 864e5);
const mondayOf = s => { const d = parse(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return iso(d); };
const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const DOW = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const fmt = s => { if (!s) return ''; const d = parse(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const fmtAt = s => { if (!s) return ''; const d = new Date(s); return `${fmt(iso(d))}, ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const num = n => n == null ? '—' : Math.round(n).toLocaleString('ru-RU').replace(/\s/g, ' ');
const sgn = n => n == null ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + num(Math.abs(n));
const plural = (n, a, b, c) => { n = Math.abs(n) % 100; const k = n % 10; return n > 10 && n < 20 ? c : k > 1 && k < 5 ? b : k === 1 ? a : c; };
const rolW = n => plural(n, 'ролик', 'ролика', 'роликов');

// ---------- данные ----------
const STAGES = [['idea', 'Идея', '#6B6B74'], ['script', 'Сценарий', '#9B9BA3'], ['shoot', 'Съёмка', '#F2994A'], ['edit', 'Монтаж', '#F2C94C'],
  ['ready', 'Готово к выходу', '#26B5CE'], ['pub', 'Опубликовано', '#4CB782']];
const ST = Object.fromEntries(STAGES.map(([k, l, c], i) => [k, { k, l, c, i }]));
const COLORS = ['#5E6AD2', '#F2994A', '#4CB782', '#BB87FC', '#EB5757', '#26B5CE', '#F2C94C', '#E066A6'];
const PLAT = { instagram:['Instagram', 'IG', '#E1306C'], youtube:['YouTube', 'YT', '#FF3B30'], telegram:['Telegram', 'TG', '#2AABEE'], tiktok:['TikTok', 'TT', '#69C9D0'] };
const PERR = { not_configured:'автообновление не подключено', not_found:'аккаунт не найден', hidden:'число скрыто владельцем', bad_handle:'проверьте ник', manual:'только вручную', api_error:'сервис не ответил' };
const KEY = 'kz-content-state', AUTO_MS = 10 * 60 * 1000;
let S = null, ref = null, saveT = null, dirty = false, syncNote = '', metricsApi = null, pulling = false;
// plan — KPI недели по умолчанию { направление | '_': { vid, subs } }, weeks — своё на конкретную неделю { понедельник: { направление: {vid, subs} } }
const blank = () => ({ v:2, dirs:[], items:[], plan:{}, weeks:{}, seq:0 });
function fix(x){
  x = x && typeof x === 'object' ? x : blank(); const b = blank();
  for (const k of Object.keys(b)) if (x[k] == null || typeof x[k] !== typeof b[k]) x[k] = b[k];
  for (const k of ['dirs', 'items']) if (!Array.isArray(x[k])) x[k] = [];
  x.dirs.forEach(d => { if (!Array.isArray(d.accounts)) d.accounts = []; d.accounts.forEach(a => { if (!Array.isArray(a.log)) a.log = []; }); });
  if (x.perWeek != null && !Object.keys(x.plan).length){ x.plan._ = { vid:+x.perWeek || 0, subs:0 }; } delete x.perWeek;   // первая версия /app
  if (x.weekPlans){ for (const [w, n] of Object.entries(x.weekPlans)) (x.weeks[w] = x.weeks[w] || {})._ = { vid:+n || 0, subs:0 }; delete x.weekPlans; }
  if (Array.isArray(x.series) && !x.dirs.length){ x.dirs = x.series.map(s => ({ ...s, accounts:[] })); x.items.forEach(i => { if (i.ser){ i.dir = i.ser; delete i.ser; } }); } delete x.series;
  return x;
}
const ui = Object.assign({ view:'pf', layout:'board', dir:'', q:'', sel:null, side:false, ws:null },
  (() => { try { return JSON.parse(localStorage.getItem('kz-content-ui') || '{}'); } catch (e) { return {}; } })(), { sel:null, side:false, ws:null });
const saveUi = () => { try { localStorage.setItem('kz-content-ui', JSON.stringify({ view:ui.view, layout:ui.layout, dir:ui.dir })); } catch (e) {} };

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
const toast = m => { $('.toast')?.remove(); const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); };

// ---------- ролики ----------
const itemById = id => S.items.find(i => i.id === id);
const dirById = id => S.dirs.find(d => d.id === id);
const keyOf = i => 'R-' + i.n;
function newItem(o = {}){
  const it = { id:uid(), n:++S.seq, title:String(o.title || '').trim() || 'Без названия', stage:ST[o.stage] ? o.stage : 'idea', dir:o.dir || '', due:o.due || '',
    scr:'', shot:'', pub:'', url:'', notes:'', created:today() };
  S.items.push(it); setStage(it, it.stage); return it;
}
// этап двигает факт: ушёл со «Сценария» — сценарий написан, прошёл «Съёмку» — снято, «Опубликовано» — вышел; откат снимает отметки
function setStage(it, st){
  if (!ST[st]) return; it.stage = st; const k = ST[st].i;
  if (k >= ST.shoot.i){ if (!it.scr) it.scr = today(); } else it.scr = '';
  if (k >= ST.edit.i){ if (!it.shot) it.shot = today(); } else it.shot = '';
  if (st === 'pub'){ if (!it.pub) it.pub = today(); } else it.pub = '';
}
function delItem(id){ S.items = S.items.filter(i => i.id !== id); if (ui.sel === id) ui.sel = null; }

// ---------- KPI недели ----------
const planKeys = () => S.dirs.length ? S.dirs.map(d => d.id) : ['_'];
const planOne = (ws, k) => { const own = S.weeks[ws]?.[k] || {}, def = S.plan[k] || {}; return { vid:+(own.vid ?? def.vid) || 0, subs:+(own.subs ?? def.subs) || 0 }; };
const planOf = (ws, f = '') => (f ? [f] : planKeys()).reduce((s, k) => { const p = planOne(ws, k); return { vid:s.vid + p.vid, subs:s.subs + p.subs }; }, { vid:0, subs:0 });
const light = (f, p) => p <= 0 ? 'n' : f / p >= 1 ? 'g' : f / p >= 0.8 ? 'y' : 'r';
const VERD = { g:'Успеваем', y:'Немного отстаём', r:'Отстаём', n:'Плана нет' };
const elapsedOf = (a, b) => { const t = today(); return t < a ? 0 : t > b ? diff(b, a) + 1 : diff(t, a) + 1; };
// контент за период [a, b] по направлению f ('' — все)
function ctStats(a, b, f = ''){
  const its = S.items.filter(i => !f || i.dir === f), inR = d => !!d && d >= a && d <= b;
  return { scr:its.filter(i => inR(i.scr)).length, shot:its.filter(i => inR(i.shot)).length, pub:its.filter(i => inR(i.pub)).length };
}
function weekStats(ws, f = ''){
  const we = addDays(ws, 6), p = planOf(ws, f), c = ctStats(ws, we, f), el = elapsedOf(ws, we), pace = p.vid * el / 7, s = subStats(ws, we, f), space = p.subs * el / 7;
  return { ws, we, plan:p.vid, ...c, left:Math.max(0, p.vid - c.pub), pct:p.vid ? Math.round(c.pub / p.vid * 100) : 0, el, pace, light:el ? light(c.pub, pace) : 'n',
    subPlan:p.subs, subFact:s.fact, subNow:s.now, subPace:space, subLight:el && s.fact != null ? light(s.fact, space) : 'n' };
}

// ---------- подписчики ----------
const accById = id => { for (const d of S.dirs){ const a = d.accounts.find(x => x.id === id); if (a) return { d, a }; } return {}; };
const lastOf = a => a.log[a.log.length - 1];
const valAt = (a, d) => { let v = null; for (const r of a.log){ if (r.d <= d) v = r.v; else break; } return v; };
function setReading(a, v, src = 'manual', d = today()){
  v = Math.max(0, Math.round(+v)); if (!Number.isFinite(v)) return;
  const r = { d, v, src, at:new Date().toISOString() }, k = a.log.findIndex(x => x.d === d);
  if (k >= 0) a.log[k] = r; else { a.log.push(r); a.log.sort((x, y) => x.d < y.d ? -1 : 1); }
  if (a.log.length > 400) a.log.splice(0, a.log.length - 400);
}
const accsOf = f => S.dirs.filter(d => !f || d.id === f).flatMap(d => d.accounts);
// прирост за период: цифра на конец (или сегодня) минус цифра накануне начала (нет — первая внутри периода)
const baseOf = (a, from, to) => { const v = valAt(a, addDays(from, -1)); if (v != null) return v; const r = a.log.find(x => x.d >= from && x.d <= to); return r ? r.v : null; };
function subStats(from, to, f = ''){
  const accs = accsOf(f), end = to < today() ? to : today(); let fact = null, now = null;
  if (from <= today()) for (const a of accs){ const b = baseOf(a, from, end), v = valAt(a, end); if (b != null && v != null) fact = (fact || 0) + v - b; }
  for (const a of accs){ const v = valAt(a, today()); if (v != null) now = (now || 0) + v; }
  return { fact, now, accs };
}
// автообновление: Telegram/YouTube/Instagram через сервер; TikTok — вручную
async function pullMetrics(force = false){
  if (!metricsApi || pulling) return false;
  const all = S.dirs.flatMap(d => d.accounts).filter(a => a.handle && a.platform !== 'tiktok' && (force || !a.at || Date.now() - new Date(a.at) > AUTO_MS));
  if (!all.length) return false;
  pulling = true; paintPull();
  try {
    const r = await metricsApi(all.map(a => ({ platform:a.platform, handle:a.handle })));
    (r.results || []).forEach((x, k) => { const a = all[k]; if (!a) return; a.at = new Date().toISOString();
      if (Number.isFinite(x.followers)){ setReading(a, x.followers, 'auto'); a.err = ''; } else a.err = x.error || 'api_error'; });
    save(); render(); return true;
  } catch (e) { if (force) toast(e.message || 'Не удалось обновить'); return false; }
  finally { pulling = false; paintPull(); }
}
const paintPull = () => $$('[data-pull]').forEach(b => { b.disabled = pulling; b.textContent = pulling ? 'Обновляю…' : '↻ Обновить'; });

// ---------- иконки ----------
const I = {
  pf:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.5 13.5h11"/><path d="M4.5 11V8M8 11V4.5M11.5 11V6.5"/></svg>',
  prod:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="2.5" width="3.5" height="11" rx="1"/><rect x="6.25" y="2.5" width="3.5" height="7" rx="1"/><rect x="10.5" y="2.5" width="3.5" height="9" rx="1"/></svg>',
  list:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3 4h10M3 8h10M3 12h10"/></svg>',
  set:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2"/></svg>',
  menu:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/></svg>',
  acc:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="6" cy="5.5" r="2.5"/><path d="M1.5 13.5c.6-2.4 2.3-3.6 4.5-3.6s3.9 1.2 4.5 3.6"/><path d="M11 3.2a2.4 2.4 0 0 1 0 4.6M12.4 9.9c1.2.5 1.9 1.6 2.2 3.6"/></svg>',
  search:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>',
};
function stIco(st){
  const s = ST[st] || ST.idea, c = s.c;
  if (st === 'idea') return `<svg viewBox="0 0 14 14" width="14" height="14"><circle cx="7" cy="7" r="5.5" fill="none" stroke="${c}" stroke-width="1.5" stroke-dasharray="1.8 1.6"/></svg>`;
  if (st === 'pub') return `<svg viewBox="0 0 14 14" width="14" height="14"><circle cx="7" cy="7" r="6" fill="${c}"/><path d="M4.4 7.2l1.8 1.8 3.4-3.6" fill="none" stroke="#0F0F11" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return `<svg viewBox="0 0 14 14" width="14" height="14"><circle cx="7" cy="7" r="5.5" fill="none" stroke="${c}" stroke-width="1.5"/><circle cx="7" cy="7" r="2.25" fill="none" stroke="${c}" stroke-width="4.5" stroke-dasharray="${(s.i / 5 * 14.14).toFixed(2)} 14.14" transform="rotate(-90 7 7)"/></svg>`;
}
const platIco = p => { const x = PLAT[p] || PLAT.instagram; return `<span class="plat" style="--pc:${x[2]}" title="${x[0]}">${x[1]}</span>`; };
const stOpts = cur => STAGES.map(([k, l]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${l}</option>`).join('');
const dirOpts = cur => `<option value="">Без направления</option>` + S.dirs.map(d => `<option value="${d.id}"${d.id === cur ? ' selected' : ''}>${esc(d.name)}</option>`).join('');
const dirChip = i => { const d = dirById(i.dir); return d ? `<span class="chip"><span class="ser-dot" style="background:${d.color}"></span>${esc(d.name)}</span>` : ''; };
const dueChip = i => i.stage === 'pub' ? (i.pub ? `<span class="chip">вышел ${fmt(i.pub)}</span>` : '')
  : i.due ? `<span class="chip${i.due < today() ? ' late' : ''}">выход ${fmt(i.due)}</span>` : '';
const ltHtml = (l, txt) => `<span class="lt ${l}"><i></i>${txt || VERD[l]}</span>`;
const barC = l => l === 'g' ? 'var(--ok)' : l === 'y' ? 'var(--warn)' : l === 'r' ? 'var(--bad)' : 'var(--acc)';
const pctOf = (a, b) => b ? Math.max(0, Math.min(100, Math.round(a / b * 100))) : 0;

// ---------- боковая панель ----------
function paintSide(){
  const w = weekStats(mondayOf(today())), inWork = S.items.filter(i => i.stage !== 'pub').length;
  const nav = (v, ic, label, cnt) => `<button class="nav${ui.view === v ? ' on' : ''}" data-go="${v}">${ic}${label}${cnt !== '' && cnt != null ? `<span class="cnt">${cnt}</span>` : ''}</button>`;
  $('#side').className = 'side' + (ui.side ? ' open' : '');
  $('#side').innerHTML = `<div class="ws"><i>K</i>KaizenHub<span class="mut" style="font-weight:400;margin-left:2px">· Контент</span></div>
    <button class="newbtn" data-new>＋ Новый ролик <kbd>C</kbd></button>
    ${nav('pf', I.pf, 'План-факт', w.plan ? `${w.pub}/${w.plan}` : '')}${nav('prod', I.prod, 'Производство', inWork || '')}${nav('acc', I.acc, 'Аккаунты', w.subFact != null ? sgn(w.subFact) : '')}
    <div class="sh">Направления <button data-newdir title="Новое направление" aria-label="Новое направление">＋</button></div>
    ${S.dirs.map(d => `<button class="nav${ui.dir === d.id && ui.view !== 'settings' ? ' on' : ''}" data-dir="${d.id}"><span class="dot" style="background:${d.color};border-radius:50%;width:9px;height:9px"></span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.name)}</span><span class="cnt">${d.accounts.map(a => PLAT[a.platform]?.[1] || '').join(' ')}</span></button>`).join('')
      || '<div class="sync">Например: VPN, личный блог</div>'}
    <div class="foot">${nav('settings', I.set, 'Настройки', '')}<div class="sync" id="syncNote">${esc(syncNote)}</div></div>`;
}
const topHtml = (title, extra = '') => `<button class="tbtn gh mtop" data-side aria-label="Меню">${I.menu}</button><h1>${title}</h1><span class="sp"></span>${extra}`;
const dirBar = (right = '') => S.dirs.length ? `<div class="vbar"><span class="seg dsel"><button class="${!ui.dir ? 'on' : ''}" data-dsel="">Все направления</button>${S.dirs.map(d => `<button class="${ui.dir === d.id ? 'on' : ''}" data-dsel="${d.id}"><span class="ser-dot" style="background:${d.color}"></span>${esc(d.name)}</button>`).join('')}</span><span class="sp"></span>${right}</div>`
  : right ? `<div class="vbar"><span class="sp"></span>${right}</div>` : '';

// ---------- общее для недель ----------
const curWs = () => ui.ws || mondayOf(today());
function weekNav(title, extra = ''){
  const cur = mondayOf(today()), ws = curWs(), isCur = ws === cur;
  const lab = isCur ? 'Эта неделя' : ws === addDays(cur, -7) ? 'Прошлая неделя' : ws === addDays(cur, 7) ? 'Следующая неделя' : '';
  $('#top').innerHTML = topHtml(title, `<span class="wnav"><button class="tbtn gh" data-wk="-1" aria-label="Неделя назад">‹</button><b>${fmt(ws)} – ${fmt(addDays(ws, 6))}${lab ? ` · ${lab}` : ''}</b><button class="tbtn gh" data-wk="1" aria-label="Неделя вперёд">›</button>${isCur ? '' : '<button class="tbtn" data-wk="0">Сегодня</button>'}</span>${extra}`);
}
const tile = (lab, v, of, bar, sub = '') => `<div class="pf-k"><small>${lab}</small><div class="v">${v}${of != null ? `<span>из ${num(of)}</span>` : ''}</div>${bar != null ? `<div class="pbar"><i style="width:${bar}%"></i></div>` : ''}${sub ? `<em>${sub}</em>` : ''}</div>`;
// недели для таблицы: с первой активности, 8 последних + следующая
function weekRows(f, kind){
  const cur = mondayOf(today()), ws = curWs();
  const dates = kind === 'subs' ? accsOf(f).flatMap(a => a.log.map(r => r.d)) : S.items.filter(i => !f || i.dir === f).flatMap(i => [i.created, i.pub, i.shot]);
  const w0 = mondayOf(dates.filter(Boolean).reduce((a, b) => a < b ? a : b, today())), out = [];
  for (let k = -7; k <= 1; k++){ const s = addDays(cur, k * 7); if (s < w0 && s !== ws) continue; out.push(s); }
  return out;
}

// ---------- план-факт (контент) ----------
function viewPf(){
  if (ui.dir && !dirById(ui.dir)) ui.dir = '';
  const cur = mondayOf(today()), ws = curWs(), f = ui.dir, w = weekStats(ws, f), isCur = ws === cur, past = ws < cur;
  weekNav('План-факт', '<button class="tbtn" data-kpi="vid">KPI недели</button>');
  const daysLeft = Math.max(1, 7 - w.el + (isCur ? 1 : 0));
  const verd = !w.plan ? '<button class="lnk" data-kpi="vid">Задать KPI видео</button>' : w.left === 0 ? ltHtml('g', 'План недели выполнен') : past ? ltHtml(w.light, `Не добрали ${w.left}`) : w.el ? ltHtml(w.light) : ltHtml('n', 'Неделя впереди');
  const its = S.items.filter(i => !f || i.dir === f);
  const days = Array.from({ length:7 }, (_, k) => { const d = addDays(ws, k);
    return `<div class="day${d === today() ? ' t' : ''}${d > today() ? ' f' : ''}"><small>${DOW[k]}, ${fmt(d)}</small><b>${its.filter(i => i.pub === d).length}</b><span>вышло</span><div class="mut" style="font-size:11px;margin-top:2px">снято ${its.filter(i => i.shot === d).length}</div></div>`; }).join('');
  const dash = '<span class="mut">—</span>';
  const rows = weekRows(f, 'vid').map(s => { const x = weekStats(s, f), fut = s > cur;
    return `<tr class="go${s === ws ? ' cur' : ''}" data-pickwk="${s}"><td>${fmt(s)} – ${fmt(x.we)}${s === cur ? ' <span class="mut">· сейчас</span>' : ''}</td><td>${x.plan}</td><td class="hm">${fut ? dash : x.scr}</td><td class="hm">${fut ? dash : x.shot}</td><td>${fut ? dash : x.pub}</td>
      <td>${fut ? '' : `${x.pct}%<span class="bar"><i style="width:${Math.min(100, x.pct)}%;background:${barC(x.light)}"></i></span>`}</td></tr>`; }).join('');
  const m = monthStats(past ? w.we : today(), f);
  const byDir = !f && S.dirs.length > 1 ? `<div class="pf-sec"><div class="pf-sh">По направлениям</div><table class="pf-tab"><thead><tr><th>Направление</th><th>План</th><th class="hm">Снято</th><th>Вышло</th><th>Выполнение</th></tr></thead><tbody>
    ${S.dirs.map(d => { const x = weekStats(ws, d.id); return `<tr class="go" data-dsel="${d.id}"><td><span class="ser-dot" style="background:${d.color}"></span> ${esc(d.name)}</td><td>${x.plan}</td><td class="hm">${x.shot}</td><td>${x.pub}</td><td>${x.pct}%<span class="bar"><i style="width:${Math.min(100, x.pct)}%;background:${barC(x.light)}"></i></span></td></tr>`; }).join('')}</tbody></table></div>` : '';
  $('#body').innerHTML = dirBar() + `<div class="page">
    <div class="pf-sh" style="border:0;padding:0 0 12px">KPI ${w.plan} ${rolW(w.plan)} на неделю<span class="sp"></span>${verd}</div>
    <div class="pf-hero five">${tile('План', w.plan, null, null, w.el && w.el < 7 && w.plan ? `к сегодня по темпу ${Math.round(w.pace)}` : '')}${tile('Сценарии', w.scr, w.plan, pctOf(w.scr, w.plan))}${tile('Снято', w.shot, w.plan, pctOf(w.shot, w.plan))}${tile('Опубликовано', w.pub, w.plan, pctOf(w.pub, w.plan), `${w.pct}%`)}${tile('Осталось', w.left, null, null, w.left && isCur ? `≈${Math.ceil(w.left / daysLeft)} в день` : '')}</div>
    <div class="days">${days}</div>
    ${byDir}
    <div class="pf-sec"><div class="pf-sh">По неделям<span class="mut">${m.name}: вышло ${m.pub} из ${m.plan}</span></div>
      <table class="pf-tab"><thead><tr><th>Неделя</th><th>План</th><th class="hm">Сценарии</th><th class="hm">Снято</th><th>Вышло</th><th>Выполнение</th></tr></thead><tbody>${rows}</tbody></table></div>
  </div>`;
}
function monthStats(d0, f = ''){
  const d = parse(d0), a = iso(new Date(d.getFullYear(), d.getMonth(), 1)), b = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  let plan = 0, sp = 0; for (let x = a; x <= b; x = addDays(x, 1)){ const p = planOf(mondayOf(x), f); plan += p.vid / 7; sp += p.subs / 7; }
  return { name:MONTHS[d.getMonth()], plan:Math.round(plan), subPlan:Math.round(sp), ...ctStats(a, b, f), subFact:subStats(a, b, f).fact };
}

// ---------- аккаунты (подписчики) ----------
function viewAcc(){
  if (ui.dir && !dirById(ui.dir)) ui.dir = '';
  const cur = mondayOf(today()), ws = curWs(), f = ui.dir, w = weekStats(ws, f), ss = subStats(ws, w.we, f), isCur = ws === cur;
  weekNav('Аккаунты', S.dirs.length ? '<button class="tbtn" data-kpi="subs">План подписчиков</button><button class="tbtn" data-pull>↻ Обновить</button>' : '');
  if (!S.dirs.length){ $('#body').innerHTML = `<div class="empty"><h3>Сначала направление</h3><p>Создайте направление — например, «VPN» — и привяжите к нему аккаунты:<br>Instagram, YouTube, Telegram или TikTok. Здесь будет план-факт по подписчикам.</p><div class="acts"><button class="tbtn pri" data-newdir>＋ Направление</button></div></div>`; return; }
  const end = w.we < today() ? w.we : today(), daysLeft = Math.max(1, 7 - w.el + (isCur ? 1 : 0)), left = w.subPlan && w.subFact != null ? Math.max(0, w.subPlan - w.subFact) : null;
  const verd = !w.subPlan ? '<button class="lnk" data-kpi="subs">Задать план прироста</button>' : w.subFact == null ? ltHtml('n', 'Нет цифр') : w.subFact >= w.subPlan ? ltHtml('g', 'План выполнен') : ltHtml(w.subLight);
  const groups = S.dirs.filter(d => !f || d.id === f).map(d => { const t = subStats(ws, w.we, d.id);
    return `<div class="agrp"><div class="agh"><span class="ser-dot" style="background:${d.color}"></span><b>${esc(d.name)}</b><span class="mut">${num(t.now)} · ${sgn(t.fact)} за неделю</span><span class="sp"></span><button class="tbtn gh" data-addopen="${d.id}">＋ Аккаунт</button></div>
      ${d.accounts.map(a => { const r = lastOf(a), b = baseOf(a, ws, end), v = valAt(a, end);
        return `<div class="acc">${platIco(a.platform)}<div class="an"><b>@${esc(a.handle)}</b><small>${PLAT[a.platform][0]} · ${r ? `${r.src === 'auto' ? 'авто' : 'вручную'}, ${r.at ? fmtAt(r.at) : fmt(r.d)}` : 'цифр ещё нет'}${a.err && a.platform !== 'tiktok' ? ` · <span class="warn">${PERR[a.err] || a.err}</span>` : ''}</small></div>
          <div class="av"><b>${num(r?.v ?? null)}</b><small>${b != null && v != null ? `${sgn(v - b)} за неделю` : 'подписчиков'}</small></div>
          <input type="number" min="0" inputmode="numeric" placeholder="Внести" data-accval="${a.id}" aria-label="Подписчиков сейчас у @${esc(a.handle)}"><button class="tbtn gh ic danger" data-adel="${a.id}" aria-label="Отвязать @${esc(a.handle)}">✕</button></div>`; }).join('')}
      ${ui.addOpen === d.id || !d.accounts.length ? `<form class="acc addacc" data-addacc="${d.id}"><select name="p" aria-label="Площадка">${Object.entries(PLAT).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select><input type="text" name="h" placeholder="@ник или ссылка на аккаунт" aria-label="Ник аккаунта"><button class="tbtn">Привязать</button></form>` : ''}</div>`; }).join('');
  const rows = weekRows(f, 'subs').map(s => { const x = weekStats(s, f), fut = s > cur, dlt = x.subFact == null ? null : x.subFact - x.subPlan;
    return `<tr class="go${s === ws ? ' cur' : ''}" data-pickwk="${s}"><td>${fmt(s)} – ${fmt(x.we)}${s === cur ? ' <span class="mut">· сейчас</span>' : ''}</td><td>${sgn(x.subPlan)}</td><td>${fut ? '<span class="mut">—</span>' : sgn(x.subFact)}</td>
      <td>${fut || dlt == null || !x.subPlan ? '' : `<span style="color:${dlt >= 0 ? '#7ED3A6' : '#F08A8A'}">${sgn(dlt)}</span>`}</td><td>${fut || x.subFact == null || !x.subPlan ? '' : `${Math.round(x.subFact / x.subPlan * 100)}%<span class="bar"><i style="width:${pctOf(x.subFact, x.subPlan)}%;background:${barC(light(x.subFact, x.subPlan))}"></i></span>`}</td></tr>`; }).join('');
  $('#body').innerHTML = dirBar() + `<div class="page">
    <div class="pf-sh" style="border:0;padding:0 0 12px">${w.subPlan ? `План прироста ${sgn(w.subPlan)} за неделю` : 'План прироста не задан'}<span class="sp"></span>${verd}</div>
    <div class="pf-hero">${tile('План прироста', sgn(w.subPlan), null, null, w.subPlan && w.el && w.el < 7 ? `к сегодня по темпу ${sgn(Math.round(w.subPace))}` : '')}${tile('Набрано', sgn(w.subFact), w.subPlan || null, w.subPlan && w.subFact != null ? pctOf(w.subFact, w.subPlan) : null, w.subPlan && w.subFact != null ? `${Math.round(w.subFact / w.subPlan * 100)}%` : '')}${tile('Сейчас всего', num(ss.now), null, null, `${ss.accs.length} ${plural(ss.accs.length, 'аккаунт', 'аккаунта', 'аккаунтов')}`)}${tile('Осталось', num(left), null, null, left && isCur ? `≈${num(Math.ceil(left / daysLeft))} в день` : '')}</div>
    <div class="pf-sec">${groups}</div>
    <div class="pf-sec"><div class="pf-sh">По неделям</div>
      <table class="pf-tab"><thead><tr><th>Неделя</th><th>План</th><th>Факт</th><th>Разница</th><th>Выполнение</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="mut" style="font-size:12px;line-height:1.5;margin-top:18px">Цифры обновляются сами каждые 10 минут, пока страница открыта: Telegram — публичные каналы через бота Kaizen AI; YouTube и Instagram — когда в Vercel заданы ключи. TikTok — вручную, полем «Внести».</p>
  </div>`;
  paintPull();
}

// ---------- KPI недели ----------
function kpiModal(kind = 'vid'){
  closeModal(); const ws = curWs(), keys = kind === 'subs' ? S.dirs.map(d => d.id) : planKeys(), own = keys.some(k => S.weeks[ws]?.[k]?.[kind] != null);
  const L = $('#layer'), m = document.createElement('div'); m.className = 'scrim'; m.dataset.modal = 'kpi'; m.dataset.kind = kind;
  m.innerHTML = `<div class="modal" role="dialog" aria-label="${kind === 'subs' ? 'План подписчиков' : 'KPI недели'}"><div class="mh">${kind === 'subs' ? 'План прироста подписчиков на неделю' : 'Сколько видео выпускать в неделю'}</div>
    <div class="mb"><table class="pf-tab"><thead><tr><th>Направление</th><th>${kind === 'subs' ? 'Прирост' : 'Видео'}</th></tr></thead><tbody>
      ${keys.map(k => { const d = dirById(k); return `<tr><td>${d ? `<span class="ser-dot" style="background:${d.color}"></span> ${esc(d.name)}` : 'Весь контент'}</td><td><input type="number" min="0" style="width:90px" data-kv="${k}" value="${planOne(ws, k)[kind]}"></td></tr>`; }).join('')}</tbody></table>
      <label class="kscope"><input type="radio" name="ksc" value="all"${own ? '' : ' checked'}> Для всех недель</label>
      <label class="kscope"><input type="radio" name="ksc" value="one"${own ? ' checked' : ''}> Только для недели ${fmt(ws)} – ${fmt(addDays(ws, 6))}</label>
      ${own ? '<button class="lnk" data-kreset style="margin:4px 0 6px 22px">Вернуть общий план для этой недели</button>' : ''}</div>
    <div class="mf"><span class="sp"></span><button class="tbtn gh" data-mclose>Отмена</button><button class="tbtn pri" data-ksave>Сохранить</button></div></div>`;
  L.appendChild(m);
}
function kpiSave(){
  const m = $('[data-modal="kpi"]'); if (!m) return; const kind = m.dataset.kind, ws = curWs(), one = $('input[name="ksc"]:checked', m)?.value === 'one';
  $$('[data-kv]', m).forEach(i => { const k = i.dataset.kv, v = Math.max(0, Math.round(+i.value) || 0);
    if (one){ const w = (S.weeks[ws] = S.weeks[ws] || {}); w[k] = { ...(w[k] || {}), [kind]:v }; }
    else { S.plan[k] = { ...(S.plan[k] || {}), [kind]:v }; if (S.weeks[ws]?.[k]) delete S.weeks[ws][k][kind]; } });
  closeModal(); commit(); toast(one ? 'План этой недели сохранён' : 'План на неделю сохранён');
}
function kpiReset(){ const m = $('[data-modal="kpi"]'), kind = m?.dataset.kind, w = S.weeks[curWs()]; if (w) Object.values(w).forEach(x => delete x[kind]); closeModal(); commit(); }

// ---------- производство ----------
function rowHtml(i){
  return `<div class="row${i.stage === 'pub' ? ' done' : ''}${ui.sel === i.id ? ' sel' : ''}" data-row="${i.id}">
    <span class="ico" title="${ST[i.stage].l}">${stIco(i.stage)}<select data-st="${i.id}" aria-label="Этап">${stOpts(i.stage)}</select></span>
    <span class="id">${keyOf(i)}</span><span class="ttl" data-open="${i.id}">${esc(i.title)}</span>${dirChip(i)}${dueChip(i)}</div>`;
}
const cardHtml = i => `<div class="kc${i.stage === 'pub' ? ' done' : ''}${ui.sel === i.id ? ' sel' : ''}" draggable="true" data-card="${i.id}" data-open="${i.id}">
  <div class="kid">${keyOf(i)}</div><div class="kc-t"><span class="ico">${stIco(i.stage)}</span><span class="tt">${esc(i.title)}</span></div>
  ${dirChip(i) || dueChip(i) ? `<div class="kc-m">${dirChip(i)}${dueChip(i)}</div>` : ''}</div>`;
function shownItems(){
  const q = ui.q.trim().toLowerCase();
  return S.items.filter(i => (!ui.dir || i.dir === ui.dir) && (!q || i.title.toLowerCase().includes(q) || keyOf(i).toLowerCase() === q))
    .sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : b.n - a.n);
}
function viewProd(){
  if (ui.dir && !dirById(ui.dir)) ui.dir = '';
  $('#top').innerHTML = topHtml('Производство', `<span class="seg lay"><button class="${ui.layout === 'board' ? 'on' : ''}" data-lay="board">${I.prod}Доска</button><button class="${ui.layout === 'list' ? 'on' : ''}" data-lay="list">${I.list}Список</button></span><button class="tbtn pri" data-new>＋ Ролик</button>`);
  const items = shownItems();
  const bar = dirBar(`<label class="vsearch${ui.q ? ' on' : ''}">${I.search}<input data-q placeholder="Поиск" value="${esc(ui.q)}"></label><span class="mut" style="font-size:12px">${items.length} ${rolW(items.length)}</span>`);
  if (!S.items.length){ $('#body').innerHTML = `<div class="empty"><h3>Роликов пока нет</h3><p>Добавьте первый — он появится в колонке «Идея».<br>Двигайте его по этапам, а «План-факт» сам посчитает сценарии, съёмки и выход.</p><div class="acts"><button class="tbtn pri" data-new>＋ Новый ролик</button></div></div>`; return; }
  if (ui.layout === 'list'){
    $('#body').innerHTML = bar + STAGES.map(([k, l]) => { const g = items.filter(i => i.stage === k); if (!g.length) return '';
      return `<div class="grp"><span class="ico">${stIco(k)}</span>${l}<span class="n">${g.length}</span><button class="add" data-new="${k}" aria-label="Добавить в «${l}»">＋</button></div>${g.map(rowHtml).join('')}`; }).join('')
      + (items.length ? '' : '<div class="empty"><p>Ничего не нашлось</p></div>');
    return;
  }
  $('#body').innerHTML = bar + `<div class="kb">${STAGES.map(([k, l]) => { const g = items.filter(i => i.stage === k);
    return `<div class="kcol" data-col="${k}"><div class="kcol-h"><span class="ico">${stIco(k)}</span><b>${l}</b><span class="n">${g.length}</span><span class="sp" style="flex:1"></span><button class="add" data-new="${k}" aria-label="Добавить в «${l}»">＋</button></div>
      <div class="kcol-b">${g.map(cardHtml).join('')}<button class="kc-add" data-new="${k}">＋ Добавить</button></div></div>`; }).join('')}</div>`;
}

// ---------- настройки: направления и аккаунты ----------
function viewSettings(){
  $('#top').innerHTML = topHtml('Настройки');
  $('#body').innerHTML = `<div class="page" style="max-width:720px">
    <div class="pf-sec" style="margin-top:0"><div class="pf-sh">Направления<span class="sp"></span><button class="tbtn" data-newdir>＋ Направление</button></div>
      ${S.dirs.map(d => `<div class="srow"><span class="ser-dot" style="background:${d.color}"></span><input type="text" value="${esc(d.name)}" data-dname="${d.id}" aria-label="Название направления">
          <span class="cols">${COLORS.map(c => `<button style="background:${c};color:${c}" class="${c === d.color ? 'on' : ''}" data-dcol="${d.id}" data-c="${c}" aria-label="Цвет"></button>`).join('')}</span>
          <small>${d.accounts.length} ${plural(d.accounts.length, 'аккаунт', 'аккаунта', 'аккаунтов')}</small><button class="tbtn gh danger" data-ddel="${d.id}" aria-label="Удалить направление">✕</button></div>`).join('')
      || '<div class="note" style="padding:10px 0;border:0">Направлений нет. Направление — проект контента: VPN, личный блог, кейсы. Аккаунты привязываются в разделе «Аккаунты».</div>'}</div>
    <div class="pf-sec"><div class="pf-sh">Данные</div>
      <div class="srow"><span style="flex:1">Скачать всё одним файлом (JSON)</span><button class="tbtn" data-export>Скачать</button></div>
      <div class="srow"><span style="flex:1">Удалить все ролики<div class="mut" style="font-size:12px">Направления, аккаунты и планы останутся</div></span><button class="tbtn danger" data-wipe>Очистить</button></div></div>
  </div>`;
}
function addDir(){
  const name = (prompt('Название направления', '') || '').trim(); if (!name) return;
  const d = { id:uid(), name, color:COLORS[S.dirs.length % COLORS.length], accounts:[] }; S.dirs.push(d);
  // KPI «весь контент» переходит к первому направлению
  if (S.dirs.length === 1){ if (S.plan._){ S.plan[d.id] = S.plan._; delete S.plan._; } Object.values(S.weeks).forEach(w => { if (w._){ w[d.id] = w._; delete w._; } }); }
  ui.dir = d.id; saveUi(); commit();
}

// ---------- карточка ролика ----------
function drawer(){
  const it = ui.sel && itemById(ui.sel), L = $('#layer'), old = $('.drawer', L);
  if (!it){ old?.remove(); return; }
  const dv = (k, lab) => `<div class="prop"><span>${lab}</span><label class="pv">${it[k] ? `<b>${fmt(it[k])}</b>` : '<b class="mut">—</b>'}<input type="date" value="${it[k] || ''}" data-date="${k}" aria-label="${lab}"></label></div>`;
  const d = dirById(it.dir);
  const side = `<div class="prop"><span>Этап</span><label class="pv"><span class="ico">${stIco(it.stage)}</span><b>${ST[it.stage].l}</b><select data-st="${it.id}" aria-label="Этап">${stOpts(it.stage)}</select></label></div>
      <div class="prop"><span>Направление</span><label class="pv">${d ? `<span class="ser-dot" style="background:${d.color}"></span><b>${esc(d.name)}</b>` : '<b class="mut">Без направления</b>'}<select data-ddir aria-label="Направление">${dirOpts(it.dir)}</select></label></div>
      <hr>${dv('due', 'Выход')}${dv('shot', 'Снято')}${dv('pub', 'Вышел')}
      <hr><div class="mut" style="font-size:11.5px;padding:0 8px">Создан ${fmt(it.created)}. «Снято» и «Вышел» ставятся сами, когда ролик проходит монтаж и публикацию.</div>
      <hr><button class="tbtn gh danger" data-del="${it.id}" style="justify-content:flex-start">Удалить ролик</button>`;
  const a = document.activeElement;
  if (old && old.dataset.id === it.id && a && old.contains(a) && a.matches('textarea,input[data-f]')){ $('.dr-side', old).innerHTML = side; return; }
  const html = `<div class="dr-main"><div class="dr-top">${keyOf(it)}<span class="sp"></span><button class="tbtn gh" data-close aria-label="Закрыть">✕</button></div>
      <textarea class="dr-ttl" rows="1" data-f="title" placeholder="Название ролика">${esc(it.title)}</textarea>
      <textarea class="dr-desc" data-f="notes" placeholder="Сценарий, хук, заметки…">${esc(it.notes)}</textarea>
      <div class="subs"><h4>Ссылка на публикацию</h4><input class="lnkin" data-f="url" placeholder="https://instagram.com/reel/…" value="${esc(it.url)}">
      ${/^https?:\/\//.test(it.url) ? `<div style="margin-top:6px"><a class="lnk" href="${esc(it.url)}" target="_blank" rel="noopener">Открыть ↗</a></div>` : ''}</div></div>
    <div class="dr-side">${side}</div>`;
  const el = old || document.createElement('aside'); el.className = 'drawer' + (old ? ' still' : ''); el.dataset.id = it.id; el.innerHTML = html; if (!old) L.appendChild(el);
}

// ---------- новый ролик ----------
function newModal(stage = 'idea'){
  closeModal();
  const dir = ui.dir;
  const L = $('#layer'), m = document.createElement('div'); m.className = 'scrim'; m.dataset.modal = 'new';
  m.innerHTML = `<div class="modal" role="dialog" aria-label="Новый ролик"><div class="mh">Новый ролик</div>
    <div class="mb"><input class="big" data-nt placeholder="Название ролика" autocomplete="off"><textarea data-nn placeholder="Идея, хук, заметки (необязательно)"></textarea></div>
    <div class="chips"><label class="pick"><span data-nsl>${stIco(stage)} ${ST[stage].l}</span><select data-ns>${stOpts(stage)}</select></label>
      <label class="pick"><span data-ndirl>${esc(dirById(dir)?.name || 'Без направления')}</span><select data-ndir>${dirOpts(dir)}</select></label>
      <label class="pick"><span data-ndl>Дата выхода</span><input type="date" data-nd></label></div>
    <div class="mf"><span class="mut" style="font-size:12px">Enter — создать, Esc — закрыть</span><span class="sp"></span><button class="tbtn gh" data-mclose>Отмена</button><button class="tbtn pri" data-create>Создать</button></div></div>`;
  L.appendChild(m); setTimeout(() => $('[data-nt]', m)?.focus(), 0);
}
const closeModal = () => $$('[data-modal]').forEach(x => x.remove());
function createFromModal(){
  const m = $('[data-modal="new"]'); if (!m) return; const t = $('[data-nt]', m).value.trim();
  if (!t){ $('[data-nt]', m).focus(); return toast('Введите название'); }
  const it = newItem({ title:t, stage:$('[data-ns]', m).value, dir:$('[data-ndir]', m).value, due:$('[data-nd]', m).value });
  it.notes = $('[data-nn]', m).value; closeModal(); commit(); toast(`${keyOf(it)} создан`);
}

// ---------- отрисовка ----------
function render(){
  if (!S) return;
  if (!['pf', 'prod', 'acc', 'settings'].includes(ui.view)) ui.view = 'pf';
  const b = $('#body'), keep = b.scrollTop, same = render.last === ui.view + ui.dir; render.last = ui.view + ui.dir;
  paintSide();
  if (ui.view === 'prod') viewProd(); else if (ui.view === 'acc') viewAcc(); else if (ui.view === 'settings') viewSettings(); else viewPf();
  b.className = 'body';
  if (same) b.scrollTop = keep;
  drawer();
}

// ---------- события ----------
const cleanHandle = h => { let s = String(h || '').trim().replace(/^https?:\/\/(www\.)?[^/]+\//i, '').replace(/^@/, '').split(/[/?#]/)[0]; if (s.startsWith('@')) s = s.slice(1); return /^[A-Za-z0-9._-]{1,64}$/.test(s) ? s : ''; };
document.addEventListener('click', e => {
  const t = e.target, c = s => t.closest?.(s);
  if (c('[data-side]')){ ui.side = !ui.side; return paintSide(); }
  { const b = c('[data-go]'); if (b){ ui.view = b.dataset.go; ui.side = false; ui.sel = null; saveUi(); return render(); } }
  { const b = c('[data-dir]'); if (b){ ui.dir = b.dataset.dir; if (ui.view === 'settings') ui.view = 'pf'; ui.side = false; saveUi(); return render(); } }
  { const b = c('[data-dsel]'); if (b){ ui.dir = b.dataset.dsel; saveUi(); return render(); } }
  if (c('[data-newdir]')) return addDir();
  { const b = c('[data-new]'); if (b){ ui.side = false; return newModal(ST[b.dataset.new] ? b.dataset.new : 'idea'); } }
  if (c('[data-create]')) return createFromModal();
  if (c('[data-ksave]')) return kpiSave();
  if (c('[data-kreset]')) return kpiReset();
  { const b = c('[data-kpi]'); if (b) return kpiModal(b.dataset.kpi === 'subs' ? 'subs' : 'vid'); }
  { const b = c('[data-addopen]'); if (b){ ui.addOpen = ui.addOpen === b.dataset.addopen ? '' : b.dataset.addopen; render(); $(`[data-addacc="${b.dataset.addopen}"] input`)?.focus(); return; } }
  if (c('[data-mclose]') || t.matches?.('.scrim')) return closeModal();
  { const b = c('[data-wk]'); if (b){ const cur = mondayOf(today()), k = +b.dataset.wk; ui.ws = k ? addDays(ui.ws || cur, k * 7) : null; if (ui.ws === cur) ui.ws = null; return render(); } }
  { const r = c('[data-pickwk]'); if (r){ ui.ws = r.dataset.pickwk === mondayOf(today()) ? null : r.dataset.pickwk; render(); $('#body').scrollTop = 0; return; } }
  if (c('[data-pull]')){ if (!metricsApi) return toast('Автообновление работает после входа в аккаунт'); pullMetrics(true).then(ok => ok && toast('Цифры обновлены')); return; }
  { const b = c('[data-lay]'); if (b){ ui.layout = b.dataset.lay; saveUi(); return render(); } }
  if (c('[data-close]')){ ui.sel = null; return render(); }
  { const b = c('[data-del]'); if (b){ const it = itemById(b.dataset.del); if (it && confirm(`Удалить «${it.title}»?`)){ delItem(it.id); commit(); toast('Ролик удалён'); } return; } }
  { const b = c('[data-dcol]'); if (b){ const d = dirById(b.dataset.dcol); if (d){ d.color = b.dataset.c; commit(); } return; } }
  { const b = c('[data-ddel]'); if (b){ const d = dirById(b.dataset.ddel); if (d && confirm(`Удалить направление «${d.name}»? Ролики останутся без направления, аккаунты и их цифры удалятся.`)){
    S.dirs = S.dirs.filter(x => x !== d); S.items.forEach(i => { if (i.dir === d.id) i.dir = ''; }); delete S.plan[d.id]; Object.values(S.weeks).forEach(w => delete w[d.id]); if (ui.dir === d.id) ui.dir = ''; commit(); } return; } }
  { const b = c('[data-adel]'); if (b){ const { d, a } = accById(b.dataset.adel); if (a && confirm(`Отвязать @${a.handle}? Его цифры удалятся.`)){ d.accounts = d.accounts.filter(x => x !== a); commit(); } return; } }
  if (c('[data-export]')){ const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], { type:'application/json' })); a.download = `kaizen-content-${today()}.json`; a.click(); return; }
  if (c('[data-wipe]')){ if (confirm('Удалить все ролики? Это нельзя отменить.')){ S.items = []; S.seq = 0; ui.sel = null; commit(); toast('Очищено'); } return; }
  if (c('select,input,a,.ico,form')) return;
  { const o = c('[data-open]'); if (o){ ui.sel = o.dataset.open; return render(); } }
  if (ui.sel && !c('.drawer') && !c('[data-modal]') && c('.body')){ ui.sel = null; render(); }
});
document.addEventListener('submit', e => {
  const f = e.target.closest('[data-addacc]'); if (!f) return; e.preventDefault();
  const d = dirById(f.dataset.addacc), p = f.elements.p.value, h = cleanHandle(f.elements.h.value);
  if (!d || !PLAT[p]) return; if (!h) return toast('Введите ник или ссылку на аккаунт');
  if (d.accounts.some(a => a.platform === p && a.handle.toLowerCase() === h.toLowerCase())) return toast('Этот аккаунт уже привязан');
  d.accounts.push({ id:uid(), platform:p, handle:h, log:[], at:'', err:'' }); ui.addOpen = ''; commit(); pullMetrics();
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.matches('[data-st]')){ const it = itemById(t.dataset.st); if (it){ setStage(it, t.value); commit(); if (t.value === 'pub') toast(`${keyOf(it)} опубликован — засчитан в факт`); } return; }
  if (t.matches('[data-accval]')){ const { a } = accById(t.dataset.accval); if (a && t.value !== ''){ setReading(a, t.value, 'manual'); a.err = ''; commit(); toast('Цифра сохранена'); } return; }
  if (t.matches('[data-dname]')){ const d = dirById(t.dataset.dname); if (d && t.value.trim()){ d.name = t.value.trim(); commit(); } return; }
  const it = ui.sel && itemById(ui.sel);
  if (it && t.matches('[data-ddir]')){ it.dir = t.value; return commit(); }
  if (it && t.matches('[data-date]')){ const k = t.dataset.date; it[k] = t.value || '';
    if (k === 'pub'){ if (it.pub){ it.stage = 'pub'; if (!it.shot) it.shot = it.pub; if (!it.scr) it.scr = it.shot; } else if (it.stage === 'pub') it.stage = 'ready'; }
    if (k === 'shot' && !it.shot && ST[it.stage].i >= ST.edit.i){ it.stage = 'shoot'; it.pub = ''; }
    if (k === 'shot' && it.shot){ if (ST[it.stage].i < ST.edit.i) it.stage = 'edit'; if (!it.scr) it.scr = it.shot; }
    return commit(); }
  if (it && t.matches('[data-f]')){ it[t.dataset.f] = t.dataset.f === 'title' ? (t.value.trim() || 'Без названия') : t.value; return commit(); }
  const m = t.closest('[data-modal="new"]');
  if (m){ if (t.matches('[data-ns]')) $('[data-nsl]', m).innerHTML = `${stIco(t.value)} ${ST[t.value].l}`;
    if (t.matches('[data-ndir]')) $('[data-ndirl]', m).textContent = dirById(t.value)?.name || 'Без направления';
    if (t.matches('[data-nd]')) $('[data-ndl]', m).textContent = t.value ? 'Выход ' + fmt(t.value) : 'Дата выхода'; }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.matches('[data-q]')){ ui.q = t.value; const p = t.selectionStart; render(); const n = $('[data-q]'); if (n){ n.focus(); n.setSelectionRange(p, p); } return; }
  const it = ui.sel && itemById(ui.sel);
  if (it && t.matches('textarea[data-f],input[data-f]')){ it[t.dataset.f] = t.value; save(); if (t.dataset.f === 'title') $$(`[data-open="${it.id}"] .tt, .ttl[data-open="${it.id}"]`).forEach(x => x.textContent = t.value); }
});
// перетаскивание карточек между этапами
let dragId = null;
document.addEventListener('dragstart', e => { const k = e.target.closest?.('[data-card]'); if (!k) return; dragId = k.dataset.card; k.classList.add('drag'); try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
document.addEventListener('dragend', () => { dragId = null; $$('.kc.drag').forEach(x => x.classList.remove('drag')); $$('.kcol.over').forEach(x => x.classList.remove('over')); });
document.addEventListener('dragover', e => { const col = e.target.closest?.('[data-col]'); if (!col || !dragId) return; e.preventDefault(); $$('.kcol.over').forEach(x => x !== col && x.classList.remove('over')); col.classList.add('over'); });
document.addEventListener('drop', e => { const col = e.target.closest?.('[data-col]'); if (!col || !dragId) return; e.preventDefault(); const it = itemById(dragId); dragId = null;
  if (it && it.stage !== col.dataset.col){ setStage(it, col.dataset.col); commit(); if (it.stage === 'pub') toast(`${keyOf(it)} опубликован — засчитан в факт`); } else render(); });
document.addEventListener('keydown', e => {
  const typing = e.target.closest?.('input,textarea,select,[contenteditable]');
  if (e.key === 'Escape'){ if ($('[data-modal]')) return closeModal(); if (ui.sel){ ui.sel = null; return render(); } if (ui.side){ ui.side = false; return paintSide(); } return; }
  if (e.key === 'Enter' && e.target.matches?.('[data-nt]')){ e.preventDefault(); return createFromModal(); }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'KeyC'){ e.preventDefault(); return newModal(); }
  if (e.key === '1'){ ui.view = 'pf'; saveUi(); return render(); }
  if (e.key === '2'){ ui.view = 'prod'; saveUi(); return render(); }
});
setInterval(() => { if (!document.hidden) pullMetrics(); }, 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) pullMetrics(); });

// ---------- запуск ----------
async function boot(){
  try { S = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
  S = fix(S);
  if (!window.claude){ syncNote = 'Только на этом устройстве'; render(); return; }
  syncNote = 'Подключаюсь…'; render();
  try {
    const db = await window.claude.use('db'); const user = await window.claude.use('user'); const id = await user.id();
    try { metricsApi = await window.claude.use('metrics'); } catch (e) {}
    ref = db.doc(`data/users/${id}/app/content`);
    const snap = await ref.get(); const remote = snap.exists ? snap.data() : null;
    if (remote && remote.v) S = fix(remote); else if (S.items.length || S.dirs.length) await ref.set(S);
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
    syncNote = 'Сохранено'; render(); pullMetrics();
    ref.onSnapshot(s => { const r = s.exists ? s.data() : null; if (!r || !r.v || dirty) return; if (JSON.stringify(r) === JSON.stringify(S)) return; S = fix(r); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} render(); });
  } catch (e) { console.warn(e); syncNote = 'Нет связи с облаком — работаю на устройстве'; render(); }
}
render.last = null;
window.kzApp = { get S(){ return S; }, ui, render, commit, newItem, setStage, delItem, weekStats, monthStats, subStats, planOf, setReading, pullMetrics, cleanHandle,
  mondayOf, addDays, today, keyOf, STAGES, setMetricsApi(f){ metricsApi = f; }, replaceState(x){ S = fix(x); commit(); } };
boot();
})();
