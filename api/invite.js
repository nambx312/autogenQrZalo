// Vercel function: GET /api/invite -> { inviteLink, expiredTime, qr }
const QRCode = require('qrcode');

const BASE = 'https://miniapp.zaloplatforms.com';
// Module scope survives between calls only while the instance is warm; that's fine, it's just a cache.
let invite = null;
const RENEW = 'Chạy "npx zmp-cli login", quét QR, rồi dán ZMP_TOKEN mới lên Vercel và Redeploy.';

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, opts);
  const body = await res.json().catch(() => ({ err: res.status, msg: res.statusText }));
  if (body.err !== 0) throw new Error(`${path}: ${body.msg} (err ${body.err})`);
  return body.data;
}

// ZMP_TOKEN comes from `zmp-cli login` and lives 24h; it already carries the appId.
function getJwt() {
  // Dashboard pastes often carry spaces, quotes or the "ZMP_TOKEN=" prefix; strip them.
  const jwt = (process.env.ZMP_TOKEN || '').replace(/["'\s]/g, '').replace(/^ZMP_TOKEN=/, '');
  if (!jwt) throw new Error('Thiếu biến môi trường ZMP_TOKEN. ' + RENEW);
  let exp;
  try { exp = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).exp * 1000; }
  catch { throw new Error('ZMP_TOKEN không hợp lệ. ' + RENEW); }
  if (Date.now() > exp) {
    const at = new Date(exp).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    throw new Error(`ZMP_TOKEN đã hết hạn lúc ${at}. ${RENEW}`);
  }
  return jwt;
}

async function getInvite() {
  // Reuse the current link while it has >2 min left, so concurrent testers share one link.
  if (invite && Date.now() < invite.expiredTime - 120_000) return invite;
  const data = await call('/app/init-invite-token', {
    method: 'POST',
    headers: { 'x-custom-authorization': `Bearer ${getJwt()}`, 'content-length': '0' },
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
