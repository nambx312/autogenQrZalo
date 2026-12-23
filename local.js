// Local run (npm start): serves public/index.html and the same /api/invite function Vercel uses.
const http = require('node:http');
const fs = require('node:fs');
try { process.loadEnvFile(); } catch {} // .env is optional if vars are set in the environment
const handler = require('./api/invite');
const page = fs.readFileSync(__dirname + '/public/index.html');
const PORT = process.env.PORT || 3000;

http.createServer((req, res) => {
  if (req.url.startsWith('/api/invite')) return handler(req, res);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(page);
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
