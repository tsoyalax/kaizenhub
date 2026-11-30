// Автовход в Telegram Mini App (api/tgapp.js): проверка подписи Telegram, поиск владельца, одноразовая ссылка входа
const assert = require('assert'); const crypto = require('crypto');
Object.assign(process.env, { TG_BOT_TOKEN: '123:test-token', SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test' });
const handler = require('../api/tgapp.js');
let n = 0; const ok = m => { n++; console.log('PASS ' + m); };
// подписываем initData так же, как Telegram
function sign(fields, token = process.env.TG_BOT_TOKEN){
  const dcs = Object.keys(fields).sort().map(k => `${k}=${fields[k]}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = crypto.createHmac('sha256', secret).update(dcs).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}
const now = () => String(Math.floor(Date.now() / 1000));
const user = id => JSON.stringify({ id, first_name: 'Тест' });
const calls = [];
global.fetch = async (url, o = {}) => { calls.push({ url, o });
  if (/\/rest\/v1\/tg_links\?chat_id=eq\.777/.test(url)) return { ok: true, json: async () => [{ owner: 'uuid-owner' }] };
  if (/\/rest\/v1\/tg_links/.test(url)) return { ok: true, json: async () => [] };
  if (/\/auth\/v1\/admin\/users\/uuid-owner/.test(url)) return { ok: true, json: async () => ({ id: 'uuid-owner', email: 'owner@x.y' }) };
  if (/\/auth\/v1\/admin\/generate_link/.test(url)) return { ok: true, json: async () => ({ properties: { hashed_token: 'th-123' } }) };
  return { ok: false, json: async () => ({}) };
};
function call(body, ip = '1.1.1.' + Math.random()){ return new Promise(resolve => {
  const res = { code: 200, status(c){ this.code = c; return this; }, json(b){ resolve({ code: this.code, body: b }); } };
  handler({ method: 'POST', headers: { 'x-forwarded-for': ip }, body }, res); }); }
(async () => {
  let r = await call({ initData: sign({ auth_date: now(), user: user(777), query_id: 'q1' }) });
  assert.equal(r.code, 200); assert.equal(r.body.token_hash, 'th-123'); ok('верная подпись Telegram + подключённый чат → одноразовый вход');
  const gl = calls.find(c => /generate_link/.test(c.url)); assert.equal(JSON.parse(gl.o.body).email, 'owner@x.y'); assert.equal(gl.o.headers.apikey, 'sb_secret_test'); assert.ok(!gl.o.headers.Authorization); ok('ссылка выпускается на почту владельца, новый секретный ключ — только в apikey');
  assert.ok(!JSON.stringify(r.body).includes('owner@x.y')); ok('почта в ответ не уходит — только хэш ссылки');
  r = await call({ initData: sign({ auth_date: now(), user: user(777) }, '999:other-token') }); assert.equal(r.code, 401); ok('подпись чужим токеном — отказ');
  const good = sign({ auth_date: now(), user: user(777) }); r = await call({ initData: good.replace('777', '778') }); assert.equal(r.code, 401); ok('подменили id пользователя — подпись не сходится, отказ');
  r = await call({ initData: sign({ auth_date: String(Math.floor(Date.now() / 1000) - 3 * 86400), user: user(777) }) }); assert.equal(r.code, 401); ok('старше суток — отказ');
  r = await call({ initData: sign({ auth_date: now(), user: user(555) }) }); assert.equal(r.code, 404); assert.equal(r.body.error.code, 'not_linked'); ok('Telegram не подключён к KaizenHub — понятная ошибка');
  r = await call({}); assert.equal(r.code, 400); ok('без данных Telegram — 400');
  for (let i = 0; i < 20; i++) await call({}, '9.9.9.9'); r = await call({}, '9.9.9.9'); assert.equal(r.code, 429); ok('лимит попыток с одного адреса');
  const keep = process.env.SUPABASE_SERVICE_ROLE_KEY; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  r = await call({ initData: good }); assert.equal(r.code, 503); assert.equal(r.body.error.code, 'not_configured'); ok('без секретного ключа на сервере — «не настроено»'); process.env.SUPABASE_SERVICE_ROLE_KEY = keep;
  console.log(`\nИтого: ${n} проверок прошло`); process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
