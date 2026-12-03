import http from 'node:http';
import { readFile, stat, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { BIRTHDAY_AUDIO_URL } from './src/birthday-melody.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const rootReal = await realpath(root);
const portArg = process.argv.indexOf('--port');
const port = Number(portArg >= 0 ? process.argv[portArg + 1] : process.env.PORT || 4173);
const hostArg = process.argv.indexOf('--host');
const host = hostArg >= 0 ? process.argv[hostArg + 1] || '0.0.0.0' : process.env.HOST || '127.0.0.1';
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('端口必须为 1–65535 之间的整数');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const insideRoot = file => { const relative = path.relative(rootReal, file); return !relative.startsWith('..') && !path.isAbsolute(relative); };

const server = http.createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    // 机台用此端点的 404 区分静态预览与账号服务出错。
    if (pathname === '/api/arcade') { res.writeHead(404); res.end('Not Found'); return; }
    const segments = pathname.split('/');
    // 预览仅提供公开页面资源，避免通过路径穿越或符号链接读取工作区外文件。
    if (pathname.includes('\\') || pathname.includes('\0') || segments.some(part => part.startsWith('.')) || !(/^\/(?:$|(?:index|birthday|arcade)\.html$|(?:styles|observatory)\.css$|src\/)/.test(pathname))) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!insideRoot(file)) { res.writeHead(403); res.end('Forbidden'); return; }
    const canonical = await realpath(file);
    if (!insideRoot(canonical) || !(await stat(canonical)).isFile()) { res.writeHead(403); res.end('Forbidden'); return; }
    const content = await readFile(canonical);
    const audio = pathname === BIRTHDAY_AUDIO_URL;
    const headers = { 'Content-Type': audio ? 'audio/wav' : mime[path.extname(canonical)] || 'application/octet-stream', 'Content-Length': content.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
    if (audio) headers['Accept-Ranges'] = 'bytes';
    // 移动 Safari 可能先请求头几个字节探测音频，再继续请求正文。
    if (audio && req.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      const start = match?.[1] ? Number(match[1]) : Math.max(0, content.length - Number(match?.[2]));
      const end = match?.[1] && match[2] ? Math.min(content.length - 1, Number(match[2])) : content.length - 1;
      if (!match || !(start >= 0 && start <= end)) { res.writeHead(416, { 'Content-Range': `bytes */${content.length}` }); res.end(); return; }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${content.length}`, 'Content-Length': end - start + 1 });
      res.end(req.method === 'HEAD' ? undefined : content.subarray(start, end + 1)); return;
    }
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch (error) {
    res.writeHead(error instanceof URIError ? 400 : 404);
    res.end(error instanceof URIError ? 'Bad Request' : 'Not Found');
  }
});
server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `端口 ${port} 已占用，请使用 npm run dev -- --port 4174` : error.message); process.exitCode = 1; });
server.listen(port, host, () => console.log(`生日星空已点亮：http://${host}:${port}\n按 Ctrl+C 停止服务。`));
