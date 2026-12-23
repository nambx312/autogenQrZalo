// Vercel function: GET /api/invite -> { inviteLink, expiredTime, qr }
const QRCode = require('qrcode');

const BASE = 'https://miniapp.zaloplatforms.com';
// Module scope survives between calls only while the instance is warm; that's fine, it's just a cache.
let jwt = null, jwtExp = 0, invite = null;

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, opts);
  const body = await res.json().catch(() => ({ err: res.status, msg: res.statusText }));
  if (body.err !== 0) throw new Error(`${path}: ${body.msg} (err ${body.err})`);
  return body.data;
}

async function getJwt() {
  if (jwt && Date.now() < jwtExp - 60_000) return jwt;
  // Dashboard pastes often carry spaces, quotes or the "KEY=" prefix; strip them.
  const clean = (v, k) => (v || '').replace(/["'\s]/g, '').replace(new RegExp(`^${k}=`), '');
  const ZPL_SK = clean(process.env.ZPL_SK, 'ZPL_SK'), APP_ID = clean(process.env.APP_ID, 'APP_ID');
  if (!ZPL_SK || !APP_ID) throw new Error('Thiếu biến môi trường ZPL_SK hoặc APP_ID');
  console.log(`zpl_sk len=${ZPL_SK.length} prefix=${ZPL_SK.slice(0, 5)} region=${process.env.VERCEL_REGION}`); // expect len=62 prefix=DwOS.
  const data = await call(`/admin/get-user-info?appId=${APP_ID}`, { headers: { cookie: `zpl_sk=${ZPL_SK}` } })
    .catch(e => { throw new Error(`Cookie zpl_sk hết hạn hoặc sai, lấy lại từ trình duyệt. ${e.message}`); });
  jwt = data.jwt;
  jwtExp = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).exp * 1000;
  return jwt;
}

async function getInvite() {
  // Reuse the current link while it has >2 min left, so concurrent testers share one link.
  if (invite && Date.now() < invite.expiredTime - 120_000) return invite;
  const data = await call('/app/init-invite-token', {
    method: 'POST',
    headers: { 'x-custom-authorization': `Bearer ${await getJwt()}`, 'content-length': '0' },
  });
  invite = { ...data, qr: await QRCode.toDataURL(data.inviteLink, { width: 360, margin: 2 }) };
  return invite;
}

module.exports = async (req, res) => {
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  // The URL is public on Vercel: if ACCESS_KEY is set, only people with ?key=... can generate invites.
  const key = new URL(req.url, 'http://x').searchParams.get('key');
  if (process.env.ACCESS_KEY && key !== process.env.ACCESS_KEY) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: 'Sai hoặc thiếu key' }));
  }
  try {
    res.end(JSON.stringify(await getInvite()));
  } catch (e) {
    console.error(e);
    res.statusCode = 502;
    res.end(JSON.stringify({ error: e.message }));
  }
};
