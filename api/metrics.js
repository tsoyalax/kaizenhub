// Vercel-функция: число подписчиков аккаунтов для /app («План-факт → Подписчики»). Только после входа.
// Принимает { accounts:[{ platform, handle }] }, отдаёт { results:[{ platform, handle, followers, error }] }.
//   telegram  — публичный канал/группа: Bot API getChatMemberCount (TG_BOT_TOKEN, бот Kaizen AI уже есть).
//   youtube   — канал по @handle: YouTube Data API v3 (YOUTUBE_API_KEY).
//   instagram — бизнес/авторский аккаунт по нику: Instagram Graph API business_discovery
//               (IG_GRAPH_TOKEN — токен своего бизнес-аккаунта, IG_GRAPH_USER — его Instagram user id).
//   tiktok    — открытого API нет: только вручную.
// Ключи живут в переменных Vercel, в браузер не попадают. Нет ключа — error 'not_configured', цифру вносят вручную.

const LIMIT_COUNT = 40, LIMIT_WINDOW = 10 * 60 * 1000, MAX_ACC = 40;
const buckets = new Map();
const env = k => process.env[k] || '';

function limited(uid) {
  const now = Date.now(), arr = (buckets.get(uid) || []).filter(t => now - t < LIMIT_WINDOW);
  if (arr.length >= LIMIT_COUNT) { buckets.set(uid, arr); return true; }
  arr.push(now); buckets.set(uid, arr); return false;
}
async function whoIs(token) {
  const url = env('SUPABASE_URL'), key = env('SUPABASE_PUBLISHABLE_KEY');
  if (!url || !key || !token) return null;
  try {
    const r = await fetch(url.replace(/\/$/, '') + '/auth/v1/user', { headers: { apikey: key, Authorization: 'Bearer ' + token } });
    if (!r.ok) return null; const u = await r.json(); return u && u.id ? u.id : null;
  } catch (e) { return null; }
}
// ник из ссылки или «@ника»; только безопасные символы
function cleanHandle(h) {
  let s = String(h || '').trim().replace(/^https?:\/\/(www\.)?[^/]+\//i, '').replace(/^@/, '').split(/[/?#]/)[0];
  if (s.startsWith('@')) s = s.slice(1);
  return /^[A-Za-z0-9._-]{1,64}$/.test(s) ? s : '';
}
async function getJson(url) { const r = await fetch(url); let b = null; try { b = await r.json(); } catch (e) {} return { ok: r.ok, status: r.status, body: b }; }

async function one(platform, handle) {
  const h = cleanHandle(handle);
  if (!h) return { error: 'bad_handle' };
  if (platform === 'telegram') {
    const t = env('TG_BOT_TOKEN'); if (!t) return { error: 'not_configured' };
    const r = await getJson(`https://api.telegram.org/bot${t}/getChatMemberCount?chat_id=${encodeURIComponent('@' + h)}`);
    return r.body && r.body.ok && Number.isFinite(r.body.result) ? { followers: r.body.result } : { error: 'not_found' };
  }
  if (platform === 'youtube') {
    const k = env('YOUTUBE_API_KEY'); if (!k) return { error: 'not_configured' };
    const r = await getJson(`https://www.googleapis.com/youtube/v3/channels?part=statistics&forHandle=${encodeURIComponent('@' + h)}&key=${encodeURIComponent(k)}`);
    const st = r.body && r.body.items && r.body.items[0] && r.body.items[0].statistics;
    if (!st) return { error: r.ok ? 'not_found' : 'api_error' };
    if (st.hiddenSubscriberCount) return { error: 'hidden' };
    return { followers: +st.subscriberCount || 0 };
  }
  if (platform === 'instagram') {
    const t = env('IG_GRAPH_TOKEN'), u = env('IG_GRAPH_USER'); if (!t || !u) return { error: 'not_configured' };
    const r = await getJson(`https://graph.facebook.com/v21.0/${encodeURIComponent(u)}?fields=${encodeURIComponent(`business_discovery.username(${h}){followers_count}`)}&access_token=${encodeURIComponent(t)}`);
    const bd = r.body && r.body.business_discovery;
    return bd && Number.isFinite(bd.followers_count) ? { followers: bd.followers_count } : { error: r.ok ? 'not_found' : 'api_error' };
  }
  return { error: 'manual' };
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.status(405).json({ error: { code: 'method' } }); return; }
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const uid = await whoIs(token);
  if (!uid) { res.status(401).json({ error: { code: 'auth', message: 'Нужно войти' } }); return; }
  if (limited(uid)) { res.status(429).json({ error: { code: 'rate', message: 'Слишком часто, подождите пару минут' } }); return; }
  let body = req.body; if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  const list = body && Array.isArray(body.accounts) ? body.accounts.slice(0, MAX_ACC) : null;
  if (!list) { res.status(400).json({ error: { code: 'bad_request' } }); return; }
  const results = await Promise.all(list.map(async a => {
    const platform = String(a && a.platform || ''), handle = String(a && a.handle || '');
    try { return { platform, handle, ...(await one(platform, handle)) }; } catch (e) { return { platform, handle, error: 'api_error' }; }
  }));
  res.status(200).json({ results });
};
module.exports.cleanHandle = cleanHandle;
module.exports._one = one;
