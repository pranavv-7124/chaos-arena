// Starts the real server and plays through it with fake clients, including 80 ms of delay each way.
import { spawn } from 'node:child_process'; import assert from 'node:assert'; import { WebSocket } from 'ws';
const srv = spawn('node', ['dist/server.mjs'], { env: { ...process.env, PORT: '3111' }, stdio: 'inherit' }); await new Promise(r => setTimeout(r, 700));
const wait = (f, n, ms = 6000) => new Promise((ok, no) => { const t0 = Date.now(), i = setInterval(() => { if (f()) { clearInterval(i); ok(); } else if (Date.now() - t0 > ms) { clearInterval(i); no(new Error('timeout: ' + n)); } }, 10); });
function client(code, name, token, lag = 0) { const c = { ws: new WebSocket('ws://localhost:3111/ws'), snaps: 0, bytes: 0, fx: [] }; c.send = m => setTimeout(() => c.ws.readyState === 1 && c.ws.send(JSON.stringify(m)), lag); c.ws.on('open', () => c.send({ t: 'join', code, name, kind: 1, color: 0, token })); c.ws.on('message', d => { c.bytes += d.length; const m = JSON.parse(d); if (m.t === 'hi') Object.assign(c, { id: m.id, code: m.code, token: m.token }); else if (m.t === 'room') c.info = m; else if (m.t === 's') { c.s = m; c.snaps++; c.fx.push(...m.fx); } else if (m.t === 'err' || m.t === 'bye') c.err = m.why; }); return c; }
try {
  const a = client('', 'Host\u202e<b>'); await wait(() => a.code && a.info, 'create'); assert.match(a.code, /^[A-Z]{5}$/); assert.equal(a.info.players[0].name, 'Host<b>');
  const b = client(a.code.toLowerCase(), 'B', undefined, 80), c = client(a.code, 'C'); await wait(() => b.info && c.info?.players.length === 3, 'join'); assert.equal(new Set(c.info.players.map(p => p.color)).size, 3);
  const bad = client('ZZZZZ', 'x'); await wait(() => bad.err, 'bad room');
  b.send({ t: 'start' }); b.send({ t: 'cfg', v: { len: 'quick' } }); await new Promise(r => setTimeout(r, 300)); assert.equal(a.info.phase, 'lobby', 'only the host can start');
  for (let i = 0; i < 5; i++) a.send({ t: 'bot', v: 1 }); await wait(() => a.info.players.length === 8, 'bots'); const d = client(a.code, 'D'); await wait(() => d.info, 'friend replaces bot'); assert.equal(d.info.players.length, 8); assert.equal(d.info.players.filter(p => p.bot).length, 4);
  a.send({ t: 'cfg', v: { len: 'quick' } }); a.send({ t: 'start' }); await wait(() => a.s?.ph === 'scramble', 'match starts');
  a.ws.send('garbage'); a.ws.send(JSON.stringify({ t: 'i', a: [[1, 9999, 'x', null, 1e9], null, 5] }));
  let seq = 100; const drive = setInterval(() => { const q = []; for (let k = 0; k < 2; k++) q.push([++seq, 0, 1, Math.PI / 2, 0]); b.send({ t: 'i', a: q }); }, 1000 / 30); const n0 = b.snaps, by = b.bytes; await new Promise(r => setTimeout(r, 3000)); clearInterval(drive);
  console.log('snapshots/s', ((b.snaps - n0) / 3).toFixed(1), 'KB/s per player', ((b.bytes - by) / 3 / 1024).toFixed(1), 'acked', b.s.ack, 'sent', seq); assert(b.s.ack > 150); for (const p of a.s.ps) assert(p.every(Number.isFinite));
  b.ws.close(); await wait(() => a.info.players.find(p => p.id === b.id)?.conn === false, 'away'); const b2 = client(a.code, 'B', b.token); await wait(() => b2.id === b.id && a.info.players.find(p => p.id === b.id)?.conn, 'rejoin keeps the same player');
  a.ws.close(); await wait(() => c.info.players.some(p => p.host && p.id !== a.id), 'host moves on'); assert.equal(c.s.ph, 'scramble', 'match keeps going');
  console.log('network ok');
} catch (e) { console.error(e); process.exitCode = 1; } finally { srv.kill(); process.exit(); }
