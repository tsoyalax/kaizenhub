// Vercel-функция: автовход в Telegram Mini App (доска Launch PRO внутри бота Kaizen AI).
// Mini App присылает initData — строку, которую Telegram подписывает токеном бота. Мы:
//   1) проверяем подпись (HMAC-SHA256 по правилам Telegram) и свежесть (не старше суток);
//   2) по id пользователя Telegram находим владельца в public.tg_links (личный чат с ботом, подключённый
//      кнопкой «Подключить Telegram»: chat_id личного чата = id пользователя);
//   3) выпускаем одноразовую ссылку входа (Supabase Admin generate_link, magiclink) и отдаём только её хэш —
//      браузер сам входит через auth.verifyOtp({ token_hash, type:'magiclink' }).
// Переменные окружения Vercel (в код и логи не попадают): TG_BOT_TOKEN, SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY (секретный ключ Supabase: sb_secret_… или service_role — только на сервере).
const crypto = require('crypto');
const env = k => process.env[k] || '';
const MAX_AGE = 24 * 3600;           // initData старше суток не принимаем
const hits = new Map();              // простой лимит: 20 попыток за 10 минут с адреса

function verify(initData, token){
  const p = new URLSearchParams(initData); const hash = p.get('hash') || ''; p.delete('hash');
  const dcs = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const calc = crypto.createHmac('sha256', secret).update(dcs).digest('hex');
  if (hash.length !== calc.length || !crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(calc, 'hex'))) return null;
  const at = +p.get('auth_date') || 0; if (!at || Date.now() / 1000 - at > MAX_AGE) return null;
  try { const u = JSON.parse(p.get('user') || 'null'); return u && u.id ? u : null; } catch (e) { return null; }
}
// новый секретный ключ (sb_secret_…) — только в apikey; старый service_role (JWT) — ещё и Bearer
const adminHeaders = key => ({ apikey: key, ...(/^eyJ/.test(key) ? { Authorization: 'Bearer ' + key } : {}), 'Content-Type': 'application/json' });
const fail = (res, st, code, message) => res.status(st).json({ error: { code, message } });

module.exports = async (req, res) => {
  if (req.method !== 'POST') return fail(res, 405, 'method', 'Только POST');
  const token = env('TG_BOT_TOKEN'), url = env('SUPABASE_URL').replace(/\/$/, ''), key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!token || !url || !key) return fail(res, 503, 'not_configured', 'Автовход через Telegram ещё не настроен на сервере');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x'; const now = Date.now();
  const h = (hits.get(ip) || []).filter(t => now - t < 600e3); h.push(now); hits.set(ip, h);
  if (h.length > 20) return fail(res, 429, 'rate_limited', 'Слишком много попыток — подождите несколько минут');
  const body = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; } })() : (req.body || {});
  const initData = String(body.initData || ''); if (!initData || initData.length > 4096) return fail(res, 400, 'bad_request', 'Нет данных Telegram');
  const user = verify(initData, token); if (!user) return fail(res, 401, 'bad_sign', 'Telegram не подтвердил вход — откройте доску заново из бота');
  try {
    const H = adminHeaders(key);
    const lr = await fetch(`${url}/rest/v1/tg_links?chat_id=eq.${encodeURIComponent(String(user.id))}&select=owner&limit=1`, { headers: H });
    const owner = lr.ok ? ((await lr.json())[0] || {}).owner : null;
    if (!owner) return fail(res, 404, 'not_linked', 'Этот Telegram ещё не подключён к KaizenHub: в приложении нажмите «Подключить Telegram» и отправьте код боту');
    const ur = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(owner)}`, { headers: H });
    const email = ur.ok ? (await ur.json()).email : '';
    if (!email) return fail(res, 404, 'no_email', 'У аккаунта нет почты — войдите обычным способом');
    const gr = await fetch(`${url}/auth/v1/admin/generate_link`, { method: 'POST', headers: H, body: JSON.stringify({ type: 'magiclink', email }) });
    const g = gr.ok ? await gr.json() : {};
    const th = g.hashed_token || (g.properties && g.properties.hashed_token);
    if (!th) return fail(res, 502, 'link_failed', 'Не получилось выполнить вход — попробуйте ещё раз');
    return res.status(200).json({ token_hash: th });
  } catch (e) {
    return fail(res, 502, 'unavailable', 'Сервер входа не ответил — попробуйте ещё раз');
  }
};
