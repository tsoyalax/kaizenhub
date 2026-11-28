// Бот Telegram (api/telegram.js): диалог «голосовое → список задач → правка → ок → в KaizenHub». Сеть подменена.
const assert = require('assert');
let n = 0; const ok = m => { n++; console.log('PASS ' + m); };
Object.assign(process.env, { TG_BOT_TOKEN: '1:test', TG_DB_SECRET: 'sec', SUPABASE_URL: 'https://sb.test', SUPABASE_PUBLISHABLE_KEY: 'pk', ANTHROPIC_API_KEY: 'sk-ant-test', OPENAI_API_KEY: 'sk-oa' });
const handler = require('../api/telegram.js');
const secret = require('crypto').createHash('sha256').update('wh:1:test').digest('hex').slice(0, 48);

const db = { draft: null, dropped: [], raw: [] }; const sent = []; let claudeOut = null; let claudeIn = '';
global.fetch = async (url, o = {}) => {
  const body = o.body && typeof o.body === 'string' ? JSON.parse(o.body) : {};
  const J = v => ({ ok: true, status: 200, json: async () => v });
  if (url.includes('/rest/v1/rpc/')) {
    const fn = url.split('/rpc/')[1]; assert.equal(body.p_secret, 'sec');
    if (fn === 'tg_ctx') return J(body.p_chat === 5 ? { kind: 'info', ctx: { me: 'Александр', dirs: [{ name: 'VPN', board: 'b3' }, { name: 'AntiSyllabus', board: 'b4' }], depts: ['Трафик'], people: [{ name: 'Аня', role: 'Ассистент' }], existing: [], boards: [{ id: 'b3', name: 'Неделя 3', week: 3, label: 'Неделя 3' }, { id: 'b4', name: 'Неделя 4', week: 4, label: 'Неделя 4' }, { id: 'bl', name: 'Бэклог', label: 'Бэклог' }], defBoard: 'b3' } } : null);
    if (fn === 'tg_draft_get') return J(db.draft);
    if (fn === 'tg_draft_set') { db.draft = body.p_tasks ? { tasks: body.p_tasks, msg_id: body.p_msg } : null; return J(true); }
    if (fn === 'tg_drop_tasks') { db.dropped.push(body.p_tasks); db.draft = null; return J(true); }
    if (fn === 'tg_drop') { db.raw.push(body.p_text); return J(true); }
    return J(null);
  }
  if (url.includes('api.anthropic.com')) { claudeIn = body.messages[0].content; return J({ content: [{ type: 'text', text: JSON.stringify(claudeOut) }] }); }
  if (url.includes('api.telegram.org')) { const m = url.split('/').pop(); sent.push({ m, body }); return J({ ok: true, result: { message_id: 100 + sent.length } }); }
  throw new Error('нет подмены для ' + url);
};
const post = async upd => { const res = { code: 0, status(c){ this.code = c; return this; }, json(){ return this; }, end(){ return this; } };
  await handler({ method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: upd }, res); return res; };
const msg = text => ({ channel_post: { chat: { id: 5, title: 'Kaizen Voice' }, text } });

(async () => {
  // задачи из одного сообщения — по разным направлениям, у каждой своя доска
  claudeOut = { tasks: [{ title: 'Настроить сервер', board: 'VPN' }, { title: 'Записать урок', board: 'AntiSyllabus' }, { title: 'Купить домен', board: 'VPN' }], board: null };
  await post(msg('Для VPN настроить сервер и купить домен, а в AntiSyllabus записать урок'));
  assert.deepEqual(db.draft.tasks.map(t => t.board), ['b3', 'b4', 'b3']); ok('бот: задачи раскладываются по направлениям — у каждой своя доска');
  assert.ok(/свой «board»|РАЗНЫМ доскам/.test(claudeIn)); ok('бот: Claude знает, что у задач могут быть разные доски');
  { const l = sent.filter(s => s.m === 'sendMessage' && s.body.reply_markup).pop(); assert.ok(/разложены по доскам: Неделя 3 \(2\), Неделя 4 \(1\)/.test(l.body.text) && /📋 Неделя 4/.test(l.body.text)); } ok('бот: в списке видно, какая задача в какую доску');
  sent.length = 0; await post(msg('ок'));
  assert.deepEqual(db.dropped[0].map(t => t.board), ['b3', 'b4', 'b3']); assert.ok(sent.some(s => /по доскам: «Неделя 3» — 2, «Неделя 4» — 1/.test(s.body.text || ''))); ok('бот: «ок» — каждая задача уходит в свою доску');
  db.draft = null; db.dropped.length = 0;
  claudeOut = { tasks: [{ title: 'Настроить сервер', board: 'VPN' }, { title: 'Позвонить юристу', board: null }], board: null };
  sent.length = 0; await post(msg('Для VPN настроить сервер. И позвонить юристу'));
  assert.deepEqual(db.draft.tasks.map(t => t.board || null), ['b3', null]);
  sent.length = 0; await post(msg('ок')); assert.ok(sent.some(s => /У части задач не выбрана доска/.test(s.body.text || '')) && !db.dropped.length); ok('бот: если у части задач доска не названа — спрашивает, а не кладёт куда попало');
  db.draft = null; sent.length = 0;
  claudeOut = { tasks: [{ title: 'Снять 3 ролика', dept: 'Трафик', type: 'oper', due: '2099-01-09', time: '15:00', who: 'Аня' }, { title: 'Позвонить амбассадору', type: 'strat', who: 'Ассистенты' }] };
  await post(msg('Надо снять три ролика до пятницы, это ассистентам. И позвонить амбассадору.'));
  const list = sent.find(s => s.m === 'sendMessage' && s.body.reply_markup);
  assert.ok(list && /1\. Снять 3 ролика/.test(list.body.text) && /👤 Аня/.test(list.body.text) && /до 09\.01/.test(list.body.text)); assert.ok(/⏰ 09\.01 в 14:50/.test(list.body.text) && /Ассистенты \(нет в «Команде»\)/.test(list.body.text)); ok('бот: прислал список задач с ответственным и сроком и кнопками ✅/✖');
  assert.ok(/Аня \(Ассистент\)/.test(claudeIn)); ok('бот: Claude знает команду и роли пространства');
  assert.equal(db.draft.tasks.length, 2); ok('бот: черновик сохранён');
  assert.ok(list.body.reply_markup.inline_keyboard.flat().some(b => b.callback_data === 'tg_q:oa') && /В какую доску отправить/.test(list.body.text) && !list.body.reply_markup.inline_keyboard.flat().some(b => /●/.test(b.text)) && db.draft.tasks.every(x => !x.board)); ok('бот: спрашивает, в какую доску отправить, под списком кнопки досок');
  sent.length = 0; await post(msg('ок')); assert.ok(sent.some(s => /Сначала выберите доску/.test(s.body.text || '')) && db.dropped.length === 0); ok('бот: без выбранной доски «ок» не отправляет');
  sent.length = 0; await post({ callback_query: { id: 'q0', data: 'tg_b:b4', message: { chat: { id: 5 } } } });
  assert.ok(db.draft.tasks.every(x => x.board === 'b4') && sent.some(s => s.m === 'editMessageText' && /Доска: Неделя 4/.test(s.body.text))); ok('бот: кнопка доски — задачи переезжают на «Неделя 4», список обновлён');
  claudeOut = { tasks: db.draft.tasks, board: 'Бэклог' }; sent.length = 0; await post(msg('отправь в бэклог'));
  assert.ok(db.draft.tasks.every(x => x.board === 'bl'));
  claudeOut = { tasks: db.draft.tasks, board: 'VPN', changed: true }; await post(msg('это в VPN'));
  assert.ok(db.draft.tasks.every(x => x.board === 'b3') && /VPN → Неделя 3/.test(claudeIn) && /Руководитель \(кто пишет боту\): Александр/.test(claudeIn)); ok('бот: «это в VPN» — текущая доска направления VPN; «на меня» = руководитель');
  claudeOut = { tasks: db.draft.tasks, board: 'Бэклог' }; await post(msg('нет, всё же в бэклог'));
  assert.ok(db.draft.tasks.every(x => x.board === 'bl')); ok('бот: «отправь в бэклог» словами — доска меняется');

  claudeOut = { tasks: [{ title: 'Снять 3 ролика', dept: 'Трафик', type: 'oper', due: '2099-01-10', who: 'Аня' }] };
  sent.length = 0; await post(msg('вторую убери, срок у первой суббота'));
  assert.ok(/Сообщение руководителя: «вторую убери/.test(claudeIn) && /Позвонить амбассадору/.test(claudeIn)); ok('бот: правка уходит Claude вместе с текущим списком');
  assert.ok(sent.some(s => s.m === 'editMessageReplyMarkup') && sent.some(s => /Поправил/.test(s.body.text || ''))); ok('бот: старые кнопки убраны, новый список прислан');

  claudeOut = { answer: '1 — операционная, 2 — стратегическая', changed: false, tasks: db.draft.tasks };
  const before = JSON.stringify(db.draft.tasks); sent.length = 0; await post(msg('какие из них стратегические?'));
  assert.ok(sent.some(s => /💬 1 — операционная, 2 — стратегическая/.test(s.body.text || '')) && JSON.stringify(db.draft.tasks) === before && !sent.some(s => s.m === 'editMessageReplyMarkup')); ok('бот: на вопрос отвечает, список и кнопки не трогает');
  claudeOut = { answer: 'Стратегическая: 2', changed: false, tasks: db.draft.tasks }; sent.length = 0;
  await post({ callback_query: { id: 'qq', data: 'tg_q:st', message: { chat: { id: 5 } } } });
  assert.ok(/Какие из этих задач стратегические/.test(claudeIn) && sent.some(s => /💬 Стратегическая: 2/.test(s.body.text || ''))); ok('бот: кнопка «⭐ Какие стратегические?» — задаёт вопрос и присылает ответ');
  sent.length = 0; await post(msg('ок'));
  assert.equal(db.dropped.length, 1); assert.equal(db.dropped[0][0].due, '2099-01-10'); assert.ok(sent.some(s => /Отправлено: 1/.test(s.body.text || ''))); ok('бот: «ок» — задачи уходят в KaizenHub');
  assert.ok(db.draft && db.draft.tasks.every(x => x.sent && x.sid)); ok('бот: после отправки помнит, какие задачи ушли');
  { const s0 = db.draft.tasks[0];
    claudeOut = { intent: 'edit', answer: 'Назначил на вас', tasks: [{ ...s0, sent: undefined, sentAt: undefined, who: 'Александр' }] }; sent.length = 0; await post(msg('сделай меня ответственным'));
    assert.ok(/Отправленные задачи/.test(claudeIn) && sent.some(s => /Правка уже отправленных задач/.test(s.body.text || '') && /— изменена/.test(s.body.text) && /Обновить в KaizenHub/.test(JSON.stringify(s.body.reply_markup)))); ok('бот: правка после отправки относится к отправленным задачам');
    sent.length = 0; await post(msg('ок'));
    const op = db.dropped[1][0]; assert.ok(op.op === 'upd' && op.sid === s0.sid && op.who === 'Александр' && sent.some(s => /Обновил в KaizenHub/.test(s.body.text || ''))); ok('бот: «ок» — в KaizenHub уходит только изменение (по sid)');
    claudeOut = { intent: 'edit', tasks: [] }; sent.length = 0; await post(msg('убери её'));
    assert.ok(sent.some(s => /— удалить/.test(s.body.text || ''))); await post(msg('ок')); assert.equal(db.dropped[2][0].op, 'rm'); ok('бот: «убери» после отправки — задача удаляется в KaizenHub'); }

  claudeOut = { tasks: [{ title: 'Запустить рекламу' }] }; await post(msg('запустить рекламу'));
  await post({ callback_query: { id: 'qb', data: 'tg_b:b3', message: { chat: { id: 5 } } } });
  sent.length = 0; await post({ callback_query: { id: 'q1', data: 'tg_ok', message: { chat: { id: 5 } } } });
  assert.equal(db.dropped.length, 4); assert.ok(sent.some(s => s.m === 'answerCallbackQuery')); ok('бот: кнопка ✅ тоже отправляет');

  claudeOut = { tasks: [{ title: 'Что-то' }] }; await post(msg('что-то сделать'));
  await post(msg('отмена')); assert.equal(db.draft, null); assert.equal(db.dropped.length, 4); ok('бот: «отмена» стирает черновик');

  process.env.ANTHROPIC_API_KEY = ''; await post(msg('купить микрофон')); assert.deepEqual(db.raw, ['купить микрофон']); ok('бот: без Claude текст уходит во «Входящие», как раньше');

  sent.length = 0; await post({ message: { chat: { id: 77, type: 'private', first_name: 'А' }, text: '/start' } });
  assert.ok(sent.some(s => /Подключить Telegram/.test(s.body.text || '')) && sent.some(s => s.m === 'sendPhoto' && /voice-welcome\.jpg$/.test(s.body.photo))); ok('бот в личке: /start — картинка и объяснение, как подключить');
  assert.ok(sent.some(s => s.body.reply_markup && s.body.reply_markup.keyboard)); ok('бот в личке: внизу постоянные кнопки');
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test'; claudeOut = { tasks: [{ title: 'Позвонить' }] }; await post(msg('позвонить партнёру')); sent.length = 0;
  await post(msg('📝 Текущий список')); assert.ok(sent.some(s => /Текущий список \(1\)/.test(s.body.text || '') && s.body.reply_markup)); ok('бот: «📝 Текущий список» присылает список ещё раз');
  await post(msg('✖ Отменить список')); assert.equal(db.draft, null); ok('бот: «✖ Отменить список» стирает черновик');
  const r = await handler({ method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'wrong' }, body: msg('x') }, { status(c){ this.code = c; return this; }, end(){ return this; }, json(){ return this; } });
  assert.equal(r.code, 401); ok('бот: чужой вебхук без секрета не принимается');
  console.log(`\nИтого: ${n} проверок прошло`); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
