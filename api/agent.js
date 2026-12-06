// Vercel-функция: AI-агент /app на Claude. Один шаг разговора: принимает историю, отдаёт ответ Claude.
// Инструменты агента (создать задачу, поменять статус, написать обновление…) выполняются в браузере человека,
// над его данными, — сервер их только описывает. Ключ ANTHROPIC_API_KEY живёт в переменных Vercel, в браузер не попадает;
// свой ключ человека («Настройки → AI» в KaizenHub) приходит заголовком x-anthropic-key. Доступ — только после входа.

const LIMIT_COUNT = 80;               // шагов агента
const LIMIT_WINDOW = 10 * 60 * 1000;  // за 10 минут на человека (в пределах одного экземпляра функции)
const MAX_BODY = 900000;              // символов JSON истории
const MAX_MESSAGES = 120;
const buckets = new Map();

const fail = (code, message) => ({ error: { code, message } });
const send = (res, status, body) => { res.status(status).json(body); };

function limited(uid) {
  const now = Date.now();
  const arr = (buckets.get(uid) || []).filter(t => now - t < LIMIT_WINDOW);
  if (arr.length >= LIMIT_COUNT) { buckets.set(uid, arr); return true; }
  arr.push(now); buckets.set(uid, arr); return false;
}

async function whoIs(token) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !token) return null;
  try {
    const r = await fetch(url.replace(/\/$/, '') + '/auth/v1/user', { headers: { apikey: key, Authorization: 'Bearer ' + token } });
    if (!r.ok) return null;
    const u = await r.json();
    return u && u.id ? u.id : null;
  } catch (e) { return null; }
}

const SYSTEM = `Ты — AI-агент внутри трекера задач KaizenHub /app (как Linear), который помогает человеку выполнить план на 12 недель.
Отвечай по-русски, коротко и по делу, без markdown-заголовков; списки — простыми строками с «•».

Как устроены данные:
• Направления (например, «Построение медиахолдинга») с ключом (ПМ), статусом (active — в работе, pause — на паузе, hold — на холде, wait — ждёт), целью, цифрой цели (метрика: старт → цель, текущее значение) и обновлениями (health: on — в графике, risk — под риском, off — отстаём).
• Внутри направления — блоки (проекты, например «Контент-ферма») с датами начала и конца для таймлайна, этапы («Этап 1…», может быть на паузе) и регулярные задачи на каждую неделю.
• Задачи с ключом вида ПМ-12: статус (backlog — бэклог, todo — к выполнению, doing — в работе, done — готово, canceled — отменено), приоритет (0 — нет, 1 — срочно, 2 — высокий, 3 — средний, 4 — низкий), неделя цикла 1–12 (0 — не взята в неделю), срок YYYY-MM-DD, исполнитель, метки, подзадачи.
• Цикл — 12 недель с понедельника старта. Задача попадает в неделю, только когда её «взяли» в неделю. Неделю закрывает сам человек кнопкой «Закрыть неделю».

В начале каждого сообщения человека приходит блок <состояние> — актуальные данные на этот момент; опирайся на него, а не на память. Подробности задачи (описание, подзадачи, историю) даёт get_issue.

Правила:
• Чтобы что-то поменять, вызывай инструменты; не говори «сделал», пока инструмент не вернул успех. Несколько однотипных изменений — одним вызовом со списком.
• Используй только существующие ключи задач и названия направлений/блоков из состояния. Если просьба неоднозначна (непонятно, какое направление или задача), коротко уточни.
• Удаляй только по прямой просьбе; человек подтверждает удаление в окне браузера.
• Когда просят спланировать неделю — предложи 5–10 конкретных задач из плана с учётом приоритетов, этапов (на паузе не бери), направлений на холде (не бери) и цели недели, и возьми их в неделю.
• Когда присылают план, список задач или поток мыслей — разбери его целиком: создай недостающие направления (create_direction) и блоки (upsert_block), затем задачи с подзадачами (create_issues; больше 40 — несколькими вызовами). Задачи, которые уже есть в состоянии (то же по смыслу), не создавай повторно. Если в тексте есть сроки или недели — проставь их.
• Когда просят «разложить по неделям»: распредели задачи без недели (активные направления, не на холде, не готовые) по неделям от текущей до 12 через update_issues с полем week — сначала срочные и высокий приоритет, этап 2 после этапа 1, равномерно 5–10 задач в неделю. Потом задай блокам даты (upsert_block start/end) от понедельника первой до воскресенья последней недели их задач. В конце — сводка по неделям одной строкой на неделю.
• Задачи бывают стратегические (★ в состоянии — двигают цель направления и цикла: запуск, найм ключевого человека, новый канал, система) и обычные (операционка, рутина, мелочи). Ставь strategic:true при создании, если задача явно стратегическая или человек так сказал. При планировании недели сначала бери 1–3 стратегические, остальное — обычные; в сводках называй стратегические отдельно.
• Даты считай от сегодняшней даты из состояния. После изменений одной-двумя строками скажи, что сделано.`;

const S = { type: 'string' }, N = { type: 'number' }, SA = { type: 'array', items: { type: 'string' } };
const ISSUE_FIELDS = {
  title: S, description: S,
  status: { type: 'string', enum: ['backlog', 'todo', 'doing', 'done', 'canceled'] },
  priority: { type: 'integer', minimum: 0, maximum: 4 },
  strategic: { type: 'boolean', description: 'true — стратегическая задача (двигает цель направления/цикла), false — обычная операционная' },
  week: { type: 'integer', minimum: 0, maximum: 12, description: '0 — убрать из недели' },
  due: { type: 'string', description: 'YYYY-MM-DD или пустая строка — убрать срок' },
  assignee: { type: 'string', description: 'имя человека из команды или пустая строка' },
  block: { type: 'string', description: 'название блока направления или пустая строка' },
  stage: { type: 'string', description: 'название этапа, например «Этап 1», или пустая строка' }
};
const TOOLS = [
  { name: 'create_issues', description: 'Создать одну или несколько задач.',
    input_schema: { type: 'object', additionalProperties: false, required: ['issues'], properties: { issues: { type: 'array', minItems: 1, maxItems: 40, items: { type: 'object', additionalProperties: false, required: ['title', 'direction'],
      properties: { ...ISSUE_FIELDS, direction: { type: 'string', description: 'название или ключ направления' }, subtasks: SA, labels: SA } } } } } },
  { name: 'update_issues', description: 'Изменить задачи по ключам: поля, подзадачи, метки, комментарий. Передавай только то, что меняешь.',
    input_schema: { type: 'object', additionalProperties: false, required: ['updates'], properties: { updates: { type: 'array', minItems: 1, maxItems: 60, items: { type: 'object', additionalProperties: false, required: ['key'],
      properties: { key: { type: 'string', description: 'например ПМ-12' }, ...ISSUE_FIELDS, direction: S, add_subtasks: SA, complete_subtasks: { type: 'array', items: { type: 'string' }, description: 'текст или начало текста подзадач, которые отметить сделанными' }, add_labels: SA, remove_labels: SA, comment: S } } } } } },
  { name: 'delete_issues', description: 'Удалить задачи (человек подтверждает в браузере).',
    input_schema: { type: 'object', additionalProperties: false, required: ['keys'], properties: { keys: { type: 'array', minItems: 1, items: S } } } },
  { name: 'get_issue', description: 'Получить задачу целиком: описание, подзадачи, историю и комментарии.',
    input_schema: { type: 'object', additionalProperties: false, required: ['key'], properties: { key: S } } },
  { name: 'set_week_goal', description: 'Задать цель недели цикла.',
    input_schema: { type: 'object', additionalProperties: false, required: ['week', 'goal'], properties: { week: { type: 'integer', minimum: 1, maximum: 12 }, goal: S } } },
  { name: 'create_direction', description: 'Создать направление.',
    input_schema: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: S, goal: S, status: { type: 'string', enum: ['active', 'pause', 'hold', 'wait'] } } } },
  { name: 'update_direction', description: 'Изменить направление (название, цель, статус) и/или опубликовать обновление о том, как оно идёт.',
    input_schema: { type: 'object', additionalProperties: false, required: ['direction'], properties: { direction: S, name: S, goal: S, status: { type: 'string', enum: ['active', 'pause', 'hold', 'wait'] },
      health: { type: 'string', enum: ['on', 'risk', 'off'], description: 'для обновления: в графике / под риском / отстаём' }, update_text: { type: 'string', description: 'текст обновления' } } } },
  { name: 'upsert_block', description: 'Создать блок направления или изменить существующий (по названию).',
    input_schema: { type: 'object', additionalProperties: false, required: ['direction', 'name'], properties: { direction: S, name: S, new_name: S, status: { type: 'string', enum: ['active', 'pause', 'hold', 'wait', 'done'] }, start: { type: 'string', description: 'YYYY-MM-DD' }, end: { type: 'string', description: 'YYYY-MM-DD' }, note: S } } },
  { name: 'set_stage', description: 'Поставить этап направления на паузу или вернуть в работу.',
    input_schema: { type: 'object', additionalProperties: false, required: ['direction', 'stage', 'paused'], properties: { direction: S, stage: S, paused: { type: 'boolean' } } } },
  { name: 'set_metric', description: 'Задать цифру цели направления и/или записать текущее значение.',
    input_schema: { type: 'object', additionalProperties: false, required: ['direction'], properties: { direction: S, name: S, unit: S, start: N, target: N, value: N } } },
  { name: 'add_regular', description: 'Добавить регулярную (еженедельную) задачу направлению.',
    input_schema: { type: 'object', additionalProperties: false, required: ['direction', 'text'], properties: { direction: S, text: S, group: S } } },
  { name: 'open_view', description: 'Открыть человеку экран приложения.',
    input_schema: { type: 'object', additionalProperties: false, required: ['view'], properties: { view: { type: 'string', enum: ['week', 'my', 'all', 'road', 'tl', 'rank', 'direction', 'issue'] }, direction: S, key: S, week: { type: 'integer', minimum: 1, maximum: 12 } } } }
];

function validMessages(m) {
  if (!Array.isArray(m) || !m.length || m.length > MAX_MESSAGES) return false;
  if (m[0].role !== 'user') return false;
  return m.every(x => x && (x.role === 'user' || x.role === 'assistant') && (typeof x.content === 'string' || Array.isArray(x.content)));
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return send(res, 405, fail('method_not_allowed', 'Только POST'));

  const userKey = String(req.headers['x-anthropic-key'] || '').trim();
  const ownKey = /^sk-ant-[A-Za-z0-9_\-]{20,300}$/.test(userKey);
  const apiKey = ownKey ? userKey : process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return send(res, 400, fail('no_key', 'Нет ключа Anthropic. Добавьте его в KaizenHub: «Настройки → AI».'));

  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const uid = await whoIs(token);
  if (!uid) return send(res, 401, fail('not_granted', 'Нужно войти в аккаунт'));
  if (limited(uid)) return send(res, 429, fail('rate_limited', 'Слишком много запросов подряд. Подождите несколько минут.'));

  const b = req.body && typeof req.body === 'object' ? req.body : {};
  if (!validMessages(b.messages)) return send(res, 400, fail('invalid_argument', 'Неверный формат разговора'));
  if (JSON.stringify(b.messages).length > MAX_BODY) return send(res, 413, fail('prompt_too_large', 'Разговор слишком длинный — начните новый чат'));

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 57000);
  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL_AGENT || 'claude-opus-5-5',
        max_tokens: 16000,
        thinking: { type: 'adaptive' },
        output_config: { effort: 'medium' },
        fallbacks: 'default',
        cache_control: { type: 'ephemeral' },
        system: SYSTEM,
        tools: TOOLS,
        messages: b.messages
      })
    });
  } catch (e) {
    clearTimeout(timer);
    return send(res, 504, fail('unavailable', 'Claude не ответил вовремя. Попробуйте ещё раз или разбейте просьбу на части.'));
  }
  clearTimeout(timer);

  if (!r.ok) {
    let detail = ''; try { detail = (await r.json()).error.message; } catch (e) { /* ничего */ }
    console.error('Anthropic error', r.status, detail);
    if (r.status === 401 || r.status === 403) return send(res, 400, fail(ownKey ? 'bad_key' : 'unavailable', ownKey ? 'Ключ Anthropic не подошёл. Проверьте его в «Настройки → AI».' : 'Ключ сервера не подошёл'));
    if (r.status === 429) return send(res, 429, fail('rate_limited', 'Слишком много запросов подряд. Подождите минуту.'));
    if (r.status === 413) return send(res, 413, fail('prompt_too_large', 'Разговор слишком длинный — начните новый чат'));
    if (r.status === 400) return send(res, 400, fail('bad_request', 'Claude не принял запрос: ' + String(detail).slice(0, 200)));
    return send(res, 502, fail('unavailable', 'Не удалось связаться с Claude. Попробуйте позже.'));
  }
  const data = await r.json();
  // content отдаём целиком (с блоками размышлений) — браузер вернёт его в историю без изменений
  return send(res, 200, { content: data.content || [], stop_reason: data.stop_reason, stop_details: data.stop_details || null });
};
module.exports.TOOLS = TOOLS;
module.exports.SYSTEM = SYSTEM;
