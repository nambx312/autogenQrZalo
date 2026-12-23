// Zalo Mini App tester invite: GET / -> QR + link, GET /api -> JSON.
const http = require('node:http');
const QRCode = require('qrcode');

try { process.loadEnvFile(); } catch {} // .env is optional if vars are set in the environment
const { ZPL_SK, APP_ID, PORT = 3000 } = process.env;
if (!ZPL_SK || !APP_ID) throw new Error('Missing ZPL_SK or APP_ID (see .env.example)');

const BASE = 'https://miniapp.zaloplatforms.com';
let jwt = null, jwtExp = 0, invite = null;

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, opts);
  const body = await res.json().catch(() => ({ err: res.status, msg: res.statusText }));
  if (body.err !== 0) throw new Error(`${path}: ${body.msg} (err ${body.err})`);
  return body.data;
}

async function getJwt() {
  if (jwt && Date.now() < jwtExp - 60_000) return jwt;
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

const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    const { inviteLink, expiredTime, qr } = await getInvite();
    if (url.pathname === '/api') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ inviteLink, expiredTime }));
    }
    const exp = new Date(expiredTime).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mời test Mini App</title>
<body style="font-family:system-ui;text-align:center;padding:24px">
<h2>Quét QR bằng Zalo để tham gia test</h2>
<img src="${qr}" alt="QR mời tham gia test Mini App" width="360" height="360" style="max-width:100%;height:auto">
<p><a href="${esc(inviteLink)}">${esc(inviteLink)}</a></p>
<p>Hết hạn lúc ${exp} · <a href="/">Tải lại</a></p></body></html>`);
  } catch (e) {
    console.error(e);
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Lỗi: ' + e.message);
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
