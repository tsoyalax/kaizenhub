// Vercel-функция: расшифровка голоса (Whisper). Приложение записывает звук (MediaRecorder) и присылает его сюда в base64.
// Ключ OPENAI_API_KEY — только в переменных окружения Vercel (тот же, что у Telegram-бота). Доступ — только вошедшим, с ограничением частоты.
const MAX_B64 = 9000000;               // ~6.5 МБ звука
const LIMIT_COUNT = 20, LIMIT_WINDOW = 10 * 60 * 1000;
const buckets = new Map();
const fail = (code, message) => ({ error: { code, message } });
function limited(uid) { const now = Date.now(); const arr = (buckets.get(uid) || []).filter(t => now - t < LIMIT_WINDOW); if (arr.length >= LIMIT_COUNT) { buckets.set(uid, arr); return true; } arr.push(now); buckets.set(uid, arr); return false; }
async function whoIs(token) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !token) return null;
  try { const r = await fetch(url.replace(/\/$/, '') + '/auth/v1/user', { headers: { apikey: key, Authorization: 'Bearer ' + token } }); if (!r.ok) return null; const u = await r.json(); return u && u.id ? u.id : null; } catch (e) { return null; }
}
const EXT = { 'audio/webm':'webm', 'audio/ogg':'ogg', 'audio/mp4':'mp4', 'audio/mpeg':'mp3', 'audio/wav':'wav', 'audio/x-m4a':'m4a', 'audio/aac':'m4a' };
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json(fail('method_not_allowed', 'Только POST'));
  if (!process.env.OPENAI_API_KEY) return res.status(400).json(fail('no_stt', 'Расшифровка голоса не настроена (нет OPENAI_API_KEY)'));
  const uid = await whoIs(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!uid) return res.status(401).json(fail('not_granted', 'Нужно войти в аккаунт'));
  if (limited(uid)) return res.status(429).json(fail('rate_limited', 'Слишком много запросов подряд. Подождите несколько минут.'));
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const audio = typeof b.audio === 'string' ? b.audio.replace(/^data:[^,]*,/, '') : '';
  if (!audio || audio.length > MAX_B64) return res.status(400).json(fail('bad_audio', audio ? 'Запись слишком длинная' : 'Нет записи'));
  const mime = String(b.mime || 'audio/webm').split(';')[0].toLowerCase();
  const ext = EXT[mime] || 'webm';
  try {
    const form = new FormData();
    form.append('file', new Blob([Buffer.from(audio, 'base64')], { type: mime }), 'voice.' + ext);
    form.append('model', 'whisper-1'); form.append('language', 'ru');
    const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY }, body: form });
    if (!r.ok) return res.status(502).json(fail('stt_failed', 'Не получилось расшифровать запись. Попробуйте ещё раз.'));
    const j = await r.json();
    return res.status(200).json({ text: String(j.text || '').trim() });
  } catch (e) { return res.status(502).json(fail('stt_failed', 'Не получилось расшифровать запись. Попробуйте ещё раз.')); }
};
