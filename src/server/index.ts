// CHAOS ARENA server: serves the game files and runs every private room.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { Room, TICK, type Member } from '../shared/room';

const PORT = Number(process.env.PORT) || 3000, MAX_ROOMS = Number(process.env.MAX_ROOMS) || 40;
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const files: Record<string, [string, string]> = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/game.js': ['game.js', 'text/javascript; charset=utf-8'], '/game.css': ['game.css', 'text/css; charset=utf-8'] };

const http = createServer(async (req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  if (url === '/health') { res.end('ok'); return; }
  const f = files[url]; if (!f || req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(404).end('Not found'); return; }
  try { const body = await readFile(path.join(root, f[0])); res.writeHead(200, { 'content-type': f[1], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }).end(body); } catch { res.writeHead(500).end('Run "npm run build" first'); }
});

const rooms = new Map<string, Room>(), ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O
function newCode() { for (; ;) { let c = ''; for (let i = 0; i < 5; i++) c += ABC[randomInt(ABC.length)]; if (!rooms.has(c)) return c; } }

const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws: WebSocket) => {
  let room: Room | null = null, me: Member | null = null, budget = 200, alive = true;
  const send = (m: unknown) => { if (ws.readyState === ws.OPEN && ws.bufferedAmount < 262144) ws.send(JSON.stringify(m)); };
  const refill = setInterval(() => { budget = Math.min(200, budget + 90); }, 1000);
  const beat = setInterval(() => { if (!alive) { ws.terminate(); return; } alive = false; ws.ping(); }, 10_000);
  ws.on('pong', () => { alive = true; });
  ws.on('error', () => ws.terminate());
  ws.on('close', () => { clearInterval(refill); clearInterval(beat); if (room && me) room.leave(me, send); });
  ws.on('message', raw => {
    if (--budget < 0) { ws.close(1008, 'Too many messages'); return; }
    let m: Record<string, unknown>; try { m = JSON.parse(String(raw)); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (room && me) { room.message(me, m); return; }
    if (m.t !== 'join') return;
    const code = typeof m.code === 'string' ? m.code.toUpperCase().slice(0, 5) : '';
    let r: Room | undefined;
    if (code) { r = rooms.get(code); if (!r) { send({ t: 'err', why: `Room ${code.replace(/[^A-Z]/g, '')} doesn't exist or has closed.` }); return; } }
    else { if (rooms.size >= MAX_ROOMS) { send({ t: 'err', why: 'All rooms are busy. Try again in a few minutes.' }); return; } const c = newCode(); r = new Room(c, Date.now); rooms.set(c, r); }
    const got = r.join(m, randomBytes(18).toString('base64url'), send);
    if (typeof got === 'string') { send({ t: 'err', why: got }); return; }
    room = r; me = got;
  });
});

// Fixed 60 steps a second, catching up if the machine was briefly busy
let last = performance.now(), acc = 0;
setInterval(() => {
  const now = performance.now(); acc = Math.min(acc + now - last, 250); last = now;
  while (acc >= 1000 / TICK) {
    acc -= 1000 / TICK;
    for (const [c, r] of rooms) {
      if (r.humans) { r.emptySince = 0; try { r.tick(); } catch (e) { console.error('room', c, e); rooms.delete(c); } }
      else { r.emptySince ||= Date.now(); if (Date.now() - r.emptySince > 90_000) rooms.delete(c); }
    }
  }
}, 4);
http.listen(PORT, () => console.log(`CHAOS ARENA is running: http://localhost:${PORT}`));
