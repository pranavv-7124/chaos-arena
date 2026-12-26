import { Game, newBody, stepBody, CALM, aimPlat, makeArena, BTN, LEN, DT, type Input } from '../src/shared/sim';
import assert from 'node:assert';
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const I = (o: Partial<Input> = {}): Input => ({ seq: 0, mx: 0, mz: 0, yaw: 0, b: 0, ...o });
// jump heights
{ const p = newBody(); p.gr = 1; const pl = makeArena(); let hi = 0, hi2 = 0;
  for (let i = 0; i < 80; i++) { stepBody(p, I({ b: i === 0 ? BTN.jump : 0 }), pl, false, CALM, () => 0); hi = Math.max(hi, p.y); }
  assert(p.gr === 1); for (let i = 0; i < 120; i++) { stepBody(p, I({ b: i === 0 || i === 25 ? BTN.jump : 0 }), pl, false, CALM, () => 0); hi2 = Math.max(hi2, p.y); }
  console.log('jump', hi.toFixed(2), 'double', hi2.toFixed(2)); assert(hi > 1.8 && hi < 2.1 && hi2 > 3.2); }
// can cross from the north deck up to the perch, and from the ledge to the west deck
for (const [sx, sy, sz, yaw, top] of [[5, 0, -17.8, -Math.PI / 2, 3], [-18.5, -3, -13, 0.3 + Math.PI * 1.0, 0]] as number[][]) {
  const p = newBody(); p.gr = 1; p.x = sx; p.y = sy; p.z = sz; const pl = makeArena(); let ok = false;
  for (let i = 0; i < 160; i++) { stepBody(p, I({ yaw, mz: 1, b: i === 1 || i === 26 ? BTN.jump : i === 45 ? BTN.dash : 0 }), pl, false, CALM, () => 0); if (i > 30 && p.gr && Math.abs(p.y - top) < 0.01) { ok = true; break; } }
  console.log('gap', top, ok, p.x.toFixed(1), p.y.toFixed(1), p.z.toFixed(1)); assert(ok); }
// knockback distances
for (const grip of [100, 25]) { const g = new Game(rnd); const a = g.addPlayer(1, 'a', 0, 0), b = g.addPlayer(2, 'b', 0, 1); g.phase = 'scramble'; g.cfg.events = false;
  Object.assign(a.b, { x: 0, z: 7, y: 0, yaw: 0 }); Object.assign(b.b, { x: 0, z: 5, y: 0, grip });
  (g as any).pulse(a); for (let i = 0; i < 90 && b.b.st === 0; i++) g.step(); console.log('pulse from grip', grip, 'travel', (5 - b.b.z).toFixed(1)); }
// full bot matches
for (const [n, len] of [[2, 'quick'], [3, 'quick'], [5, 'quick'], [8, 'quick'], [4, 'full'], [8, 'full']] as [number, 'quick' | 'full'][]) {
  let dur = 0, kos = 0, falls = 0, ev = 0, self = 0; const N = 4;
  for (let k = 0; k < N; k++) {
    const g = new Game(rnd); for (let i = 0; i < n; i++) g.addPlayer(i + 1, 'b' + i, i % 4, i, true);
    g.start({ len, events: true, ghosts: true }); let ticks = 0;
    while (g.phase !== 'results' && ticks < 60 * 600) { g.step(); g.fx.length = 0; ticks++; for (const p of g.players.values()) assert(isFinite(p.b.x + p.b.y + p.b.z + p.b.vx)); }
    assert(g.phase === 'results'); assert(g.order.length === n, 'order ' + g.order); assert(ticks * DT <= LEN[len].scramble + LEN[len].final + 6);
    dur += ticks * DT; for (const p of g.players.values()) { kos += p.stats.kos; falls += p.stats.falls; ev += p.stats.eventKos; }
  }
  console.log(n, len, 'avg s', (dur / N).toFixed(0), 'falls', falls / N, 'KOs', kos / N, 'during events', (100 * ev / Math.max(1, kos)).toFixed(0) + '%');
}
// Overrides: hijack, aim north, drop the deck; the rival's fall is credited
{ const g = new Game(rnd); const a = g.addPlayer(1, 'a', 0, 0), b = g.addPlayer(2, 'b', 0, 1); g.addPlayer(3, 'c', 0, 2); g.start({ len: 'full', events: false, ghosts: true }); while (g.phase !== 'scramble') g.step();
  Object.assign(a.b, { x: 6, z: 0 }); g.term = { x: 6, y: 0, z: 0, t: 9, by: -1, prog: 0, kind: 0 }; for (let i = 0; i < 110; i++) { a.b.x = 6; g.step(); } assert.equal(a.over, 0);
  Object.assign(a.b, { x: 0, z: 0, yaw: 0 }); a.last = { ...a.last, yaw: 0, b: BTN.over }; Object.assign(b.b, { x: 1, z: -24, y: 0 }); assert.equal(aimPlat(g.plats, a.b)!.name, 'North deck');
  for (let i = 0; i < 300; i++) g.step(); assert.equal(a.stats.kos, 1); assert.equal(a.score, 2); console.log('override drop credited'); }
// Rocks: hit one into a rival
{ const g = new Game(rnd); const a = g.addPlayer(1, 'a', 0, 0), b = g.addPlayer(2, 'b', 0, 1); g.phase = 'scramble'; g.cfg.events = false; Object.assign(a.b, { x: 0, z: 7, y: 0, yaw: 0 }); Object.assign(b.b, { x: 0, z: -3, y: 0 }); g.rocks.push({ id: 1, x: 0, y: 0.6, z: 5, vx: 0, vy: 0, vz: 0, by: -1, t: 9, hot: 0 });
  (g as any).pulse(a); for (let i = 0; i < 40; i++) g.step(); assert(b.b.grip <= 80); console.log('rock hit, grip', b.b.grip); }
console.log('ok');
