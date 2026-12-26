// CHAOS ARENA: game rules. Runs identically on the server and in the browser.
// Nothing in here may touch the DOM, the network or the clock.

export const TICK = 60, DT = 1 / TICK;
export const BTN = { jump: 1, attack: 2, dash: 4, shield: 8, shock: 16, over: 32 } as const;

/** Every balance number lives here, so playtest changes happen in one place. */
export const T = {
  run: 7, chargeRun: 3.5, groundAccel: 75, airAccel: 30, friction: 60, overspeedDrag: 14,
  gravity: 22, jump: 9.4, jump2: 8.1, coyote: 0.1, buffer: 0.1,
  dashDist: 6, dashTime: 0.18, dashCd: 4,
  shieldTime: 1.2, shieldCd: 10, shockCd: 12, shockWind: 0.4, shockR: 5,
  tap: 0.18, charge: 0.8, jabCd: 0.32, jabRange: 3.2, pulseRange: 6.3,
  jabGrip: 10, pulseGrip: 25, shockGrip: 15, heatGrip: 25, hailGrip: 30, ghostGrip: 10,
  anchorRate: 15, anchorR: 1.4, respawn: 3, protect: 2, credit: 5, maxStun: 0.6,
  killY: -16, warn: 3, hailR: 2.7, ghostCd: 15,
  tilt: 3.4, tiltTime: 9, lowGrav: 0.42, gravTime: 10,
  termR: 1.7, termTime: 1.5, termLife: 14, overHold: 12, rockGrip: 20, rockLife: 16,
};

export type PlatState = 0 | 1 | 2; // solid, cracking, gone
export interface Plat {
  id: number; name: string; kind: 'box' | 'disc'; group: string;
  x: number; z: number; hx: number; hz: number; r: number; top: number; th: number;
  st: PlatState; heat: 0 | 1 | 2; t: number; ht: number; perma: boolean; owner?: number;
}
export interface Input { seq: number; mx: number; mz: number; yaw: number; b: number }

export const ANCHORS = [{ x: 0, z: 0 }, { x: 0, z: -23.5 }, { x: 0, z: 23.5 }];
export const GHOST_POINTS = [[0, -5], [0, 5], [5, 0], [-5, 0], [23, 0], [-23, 0], [3, -23], [-3, 23]];

export function makeArena(): Plat[] {
  const out: Plat[] = [];
  const box = (name: string, group: string, x: number, z: number, hx: number, hz: number, top = 0) =>
    out.push({ id: out.length, name, kind: 'box', group, x, z, hx, hz, r: 0, top, th: 1.2, st: 0, heat: 0, t: 0, ht: 0, perma: false });
  out.push({ id: 0, name: 'Core', kind: 'disc', group: 'core', x: 0, z: 0, hx: 0, hz: 0, r: 9, top: 0, th: 1.6, st: 0, heat: 0, t: 0, ht: 0, perma: false });
  box('North deck', 'n', 0, -23.5, 6, 6); box('South deck', 's', 0, 23.5, 6, 6);
  box('West deck', 'w', -23.5, 0, 6, 6); box('East deck', 'e', 23.5, 0, 6, 6);
  box('North bridge', 'n', 0, -13, 1.7, 4.6); box('South bridge', 's', 0, 13, 1.7, 4.6);
  box('West bridge', 'w', -13, 0, 4.6, 1.7); box('East bridge', 'e', 13, 0, 4.6, 1.7);
  box('North-east perch', 'pne', 16, -16, 4.2, 4.2, 3); box('South-west perch', 'psw', -16, 16, 4.2, 4.2, 3);
  box('North-west ledge', 'lnw', -15.5, -15.5, 3.6, 3.6, -3); box('South-east ledge', 'lse', 15.5, 15.5, 3.6, 3.6, -3);
  return out;
}

/** Station-wide conditions. tx/tz: how fast the tilted floor drags you, in m/s. g: gravity multiplier. */
export interface Env { tx: number; tz: number; g: number }
export const CALM: Env = { tx: 0, tz: 0, g: 1 };

export const solid = (p: Plat) => p.st !== 2 && (p.kind === 'box' || p.r > 0.3);
export function inside(p: Plat, x: number, z: number, m: number) {
  return p.kind === 'box' ? Math.abs(x - p.x) <= p.hx + m && Math.abs(z - p.z) <= p.hz + m
    : Math.hypot(x - p.x, z - p.z) <= p.r + m;
}
export function groundAt(plats: Plat[], x: number, z: number, y = 99, m = 0.3): Plat | null {
  let best: Plat | null = null;
  for (const p of plats) if (solid(p) && p.top <= y && inside(p, x, z, m) && (!best || p.top > best.top)) best = p;
  return best;
}

// ---------- One player's body. Everything here is predicted on the client. ----------
export const PKEYS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'gr', 'coy', 'buf', 'dj', 'stun', 'dashT', 'dashCd', 'dashUsed',
  'ddx', 'ddz', 'shieldT', 'shieldCd', 'shockCd', 'shockW', 'hold', 'jabCd', 'mT', 'mx', 'my', 'mz', 'mox', 'moy', 'moz', 'prot', 'pb', 'grip', 'st', 'ghostCd'] as const;
export type Body = Record<(typeof PKEYS)[number], number>;
/** st: 0 playing, 1 waiting to respawn, 2 ghost, 3 disconnected */
export function newBody(): Body {
  const b = {} as Body; for (const k of PKEYS) b[k] = 0;
  b.hold = -1; b.grip = 100; return b;
}
export const wrapDir = (yaw: number) => ({ fx: -Math.sin(yaw), fz: -Math.cos(yaw), rx: Math.cos(yaw), rz: -Math.sin(yaw) });

export type Act = 'jump' | 'djump' | 'land' | 'dash' | 'shield' | 'shockwind' | 'shock' | 'jab' | 'pulse' | 'fizzle' | 'mantle' | 'ghost';

export function stepBody(p: Body, i: Input, plats: Plat[], frozen: boolean, env: Env, act: (a: Act, v?: number) => void) {
  const pressed = i.b & ~p.pb, released = ~i.b & p.pb;
  p.pb = i.b; p.yaw = i.yaw;
  const d = wrapDir(i.yaw);
  let wx = d.rx * i.mx + d.fx * i.mz, wz = d.rz * i.mx + d.fz * i.mz;
  const wl = Math.hypot(wx, wz); if (wl > 1) { wx /= wl; wz /= wl; }

  for (const k of ['stun', 'dashCd', 'shieldT', 'shieldCd', 'shockCd', 'jabCd', 'prot', 'coy', 'buf', 'ghostCd'] as const) if (p[k] > 0) p[k] = Math.max(0, p[k] - DT);

  if (p.st === 2) { // ghost: free flight, no collision
    const up = (i.b & BTN.jump ? 1 : 0) - (i.b & BTN.shield ? 1 : 0), s = i.b & BTN.dash ? 26 : 14;
    p.vx += (wx * s - p.vx) * 0.12; p.vz += (wz * s - p.vz) * 0.12; p.vy += (up * 10 - p.vy) * 0.12;
    p.x = clamp(p.x + p.vx * DT, -70, 70); p.y = clamp(p.y + p.vy * DT, -14, 40); p.z = clamp(p.z + p.vz * DT, -70, 70);
    if (pressed & BTN.attack && p.ghostCd <= 0) { p.ghostCd = T.ghostCd; act('ghost'); }
    return;
  }
  if (p.st !== 0) return;
  if (frozen) { wx = wz = 0; p.buf = 0; }

  // Pulling up onto a ledge
  if (p.mT > 0) {
    p.mT = Math.max(0, p.mT - DT);
    const k = 1 - p.mT / 0.26, up = Math.min(1, k * 1.7), over = Math.max(0, (k - 0.35) / 0.65);
    p.x = p.mox + (p.mx - p.mox) * over; p.z = p.moz + (p.mz - p.moz) * over; p.y = p.moy + (p.my - p.moy) * up;
    p.vx = p.vy = p.vz = 0;
    if (p.mT === 0) { p.gr = 1; p.dj = 0; p.dashUsed = 0; }
    return;
  }

  const free = p.stun <= 0 && !frozen;
  // --- abilities
  if (free && pressed & BTN.dash && p.dashCd <= 0 && !p.dashUsed) {
    const l = Math.hypot(wx, wz); p.ddx = l > 0.1 ? wx / l : d.fx; p.ddz = l > 0.1 ? wz / l : d.fz;
    p.dashT = T.dashTime; p.dashCd = T.dashCd; p.dashUsed = p.gr ? 0 : 1; p.hold = -1; act('dash');
  }
  if (free && pressed & BTN.shield && p.shieldCd <= 0) { p.shieldT = T.shieldTime; p.shieldCd = T.shieldCd; p.hold = -1; act('shield'); }
  if (free && pressed & BTN.shock && p.shockCd <= 0 && p.shieldT <= 0) { p.shockW = T.shockWind; p.shockCd = T.shockCd; p.hold = -1; p.prot = 0; act('shockwind'); }
  if (p.shockW > 0) { p.shockW -= DT; if (p.shockW <= 0) { p.shockW = 0; act('shock'); } }
  if (free && p.shieldT <= 0 && p.shockW <= 0) {
    if (pressed & BTN.attack && p.jabCd <= 0) p.hold = 0;
    else if (p.hold >= 0 && i.b & BTN.attack) p.hold = Math.min(T.charge, p.hold + DT);
    if (released & BTN.attack && p.hold >= 0) {
      p.prot = 0;
      if (p.hold >= T.charge - 1e-6) { act('pulse'); p.jabCd = 0.45; } else if (p.hold <= T.tap) { act('jab'); p.jabCd = T.jabCd; } else act('fizzle');
      p.hold = -1;
    }
  } else if (p.stun > 0) p.hold = -1;

  // --- horizontal movement
  if (p.dashT > 0) {
    p.dashT -= DT; const s = T.dashDist / T.dashTime;
    p.vx = p.ddx * s; p.vz = p.ddz * s; p.vy = 0;
    if (p.dashT <= 0) { p.dashT = 0; p.vx = p.ddx * 8; p.vz = p.ddz * 8; }
  } else {
    if (p.stun <= 0) {
      const max = p.hold > T.tap ? T.chargeRun : T.run, sp = Math.hypot(p.vx, p.vz);
      const has = wl > 0.05 && !frozen, slip = p.gr ? 1 : 0, tx = wx * max + env.tx * slip, tz = wz * max + env.tz * slip;
      let a = p.gr ? (has ? T.groundAccel : T.friction) : (has ? T.airAccel : 6);
      if (sp > T.run + 0.5 + Math.hypot(env.tx, env.tz) * slip) a = p.gr ? 38 : T.overspeedDrag + (has ? 6 : 0);
      const ex = tx - p.vx, ez = tz - p.vz, el = Math.hypot(ex, ez), m = Math.min(1, a * DT / Math.max(el, 1e-6));
      p.vx += ex * m; p.vz += ez * m;
    } else if (p.gr) { const sp = Math.hypot(p.vx, p.vz), k = sp > 0 ? Math.max(0, sp - 16 * DT) / sp : 0; p.vx *= k; p.vz *= k; }
    if (!p.gr) p.vy = Math.max(-34, p.vy - T.gravity * env.g * DT);
  }

  // --- jumping
  if (pressed & BTN.jump) p.buf = T.buffer + DT;
  if (free && p.buf > 0) {
    if (p.gr || p.coy > 0) { p.vy = T.jump; p.gr = 0; p.coy = 0; p.buf = 0; p.dashT = 0; act('jump'); }
    else if (!p.dj && pressed & BTN.jump) { p.vy = T.jump2; p.dj = 1; p.buf = 0; p.dashT = 0; act('djump'); }
  }

  // --- move and collide
  const py = p.y, was = p.gr, fall = p.vy;
  p.x += p.vx * DT; p.z += p.vz * DT; p.y += p.vy * DT;
  for (const pl of plats) {
    if (!solid(pl)) continue;
    const bottom = pl.top - pl.th;
    if (p.vy > 0 && py + 1.8 <= bottom + 0.05 && p.y + 1.8 > bottom && inside(pl, p.x, p.z, 0.2)) { p.y = bottom - 1.8; p.vy = 0; }
    if (p.y < pl.top - 0.35 && p.y + 1.8 > bottom + 0.05 && inside(pl, p.x, p.z, 0.45)) {
      if (pl.kind === 'disc') {
        const dx = p.x - pl.x, dz = p.z - pl.z, l = Math.hypot(dx, dz) || 1, r = pl.r + 0.45;
        p.x = pl.x + dx / l * r; p.z = pl.z + dz / l * r;
        const vn = (p.vx * dx + p.vz * dz) / l; if (vn < 0) { p.vx -= vn * dx / l; p.vz -= vn * dz / l; }
      } else {
        const ox = pl.hx + 0.45 - Math.abs(p.x - pl.x), oz = pl.hz + 0.45 - Math.abs(p.z - pl.z);
        if (ox < oz) { p.x += Math.sign(p.x - pl.x) * ox; p.vx = 0; } else { p.z += Math.sign(p.z - pl.z) * oz; p.vz = 0; }
      }
    }
  }
  let g: Plat | null = null;
  if (p.vy <= 0) for (const pl of plats) if (solid(pl) && inside(pl, p.x, p.z, 0.28) && py >= pl.top - 0.36 && p.y <= pl.top + (was ? 0.02 : 0) && (!g || pl.top > g.top)) g = pl;
  if (g) {
    p.y = g.top; p.vy = 0; p.gr = 1; p.dj = 0; p.dashUsed = 0; p.coy = T.coyote;
    if (!was && fall < -3) act('land', -fall);
  } else { if (was) p.coy = p.vy <= 0 ? T.coyote : 0; p.gr = 0; }

  // --- grab a ledge
  if (!p.gr && p.stun <= 0 && p.dashT <= 0 && p.vy < 2.5 && wl > 0.2) for (const pl of plats) {
    if (!solid(pl) || pl.st === 1 && pl.t < 0.3) continue;
    const dy = pl.top - p.y; if (dy < 0.3 || dy > 1.9 || !inside(pl, p.x, p.z, 0.95)) continue;
    let nx: number, nz: number, tx: number, tz: number;
    if (pl.kind === 'disc') { const l = Math.hypot(p.x - pl.x, p.z - pl.z) || 1; nx = (pl.x - p.x) / l; nz = (pl.z - p.z) / l; tx = pl.x - nx * (pl.r - 0.7); tz = pl.z - nz * (pl.r - 0.7); }
    else { tx = clamp(p.x, pl.x - pl.hx + 0.6, pl.x + pl.hx - 0.6); tz = clamp(p.z, pl.z - pl.hz + 0.6, pl.z + pl.hz - 0.6); const l = Math.hypot(tx - p.x, tz - p.z) || 1; nx = (tx - p.x) / l; nz = (tz - p.z) / l; }
    if (nx * wx + nz * wz < 0.3) continue;
    p.mT = 0.26; p.mox = p.x; p.moy = p.y; p.moz = p.z; p.mx = tx; p.my = pl.top; p.mz = tz; p.vx = p.vy = p.vz = 0; p.hold = -1; act('mantle'); break;
  }
}
/** The platform an Override points at: whichever lies closest to where you are looking. */
export function aimPlat(plats: Plat[], b: { x: number; z: number; yaw: number }): Plat | null {
  const d = wrapDir(b.yaw), own = groundAt(plats, b.x, b.z); let best: Plat | null = null, bs = 1.6;
  for (const p of plats) {
    if (!solid(p) || p.name.includes('bridge') || p === own) continue;
    const dx = p.x - b.x, dz = p.z - b.z, l = Math.hypot(dx, dz) || 1, a = Math.acos(clamp((dx * d.fx + dz * d.fz) / l, -1, 1)), s = a * 1.6 + l / 70;
    if (s < bs) { bs = s; best = p; }
  }
  return best ?? own;
}
export const OVERS = ['drop', 'fling', 'burn'] as const; export type Over = (typeof OVERS)[number];
export function clamp(v: number, a: number, b: number) { return v < a ? a : v > b ? b : v; }

// ---------- The match ----------
export type Phase = 'lobby' | 'count' | 'scramble' | 'final' | 'results';
export interface Cfg { len: 'full' | 'quick'; events: boolean; ghosts: boolean }
export interface Meteor { id: number; x: number; z: number; r: number; t: number; ghost: boolean }
export interface Rock { id: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; by: number; t: number; hot: number }
export interface Term { x: number; y: number; z: number; t: number; by: number; prog: number; kind: number }
export interface Stats { overs: number; kos: number; falls: number; eventKos: number; saves: number; launches: number; longest: number; assists: number }
export interface Pl {
  id: number; name: string; kind: number; color: number; bot: boolean; conn: boolean;
  b: Body; q: Input[]; last: Input; ack: number;
  score: number; lives: number; out: number; respawnT: number; burnCd: number; hurtT: number; combo: number; comboT: number;
  hits: Map<number, number>; stats: Stats; nem: Map<number, number>; launchFrom: { x: number; z: number; by: number } | null;
  over: number; overT: number; streak: number; bigT: number;
  ai: { t: number; target: number; hold: number; strafe: number; skill: number; jt: number };
}
export type Fx = (string | number)[];
const newStats = (): Stats => ({ overs: 0, kos: 0, falls: 0, eventKos: 0, saves: 0, launches: 0, longest: 0, assists: 0 });
export const LEN = { full: { scramble: 330, final: 150 }, quick: { scramble: 90, final: 60 } };
const OUTER = ['lnw', 'lse', 'pne', 'psw', 'w', 'e', 'n', 's'];

export class Game {
  plats = makeArena(); players = new Map<number, Pl>(); meteors: Meteor[] = []; fx: Fx[] = [];
  phase: Phase = 'lobby'; t = 0; tick = 0; cfg: Cfg = { len: 'full', events: true, ghosts: true };
  crown = -1; winner = -1; order: number[] = []; awards: { id: number; title: string; why: string }[] = [];
  rocks: Rock[] = []; term: Term | null = null; nextTerm = 0; tilt = { a: 0, t: 0 }; grav = 0; env: Env = { ...CALM }; orders: { pl: Plat; kind: Over; t: number; by: number }[] = []; private quiet = 0; private first = true;
  nextEvent = 0; lastEvents: string[] = []; outerDone = 0; coreWarned = false; mid = 1; protected calm = 0;
  constructor(public rnd: () => number = Math.random) { }

  addPlayer(id: number, name: string, kind: number, color: number, bot = false): Pl {
    const p: Pl = {
      id, name, kind, color, bot, conn: true, b: newBody(), q: [], last: { seq: 0, mx: 0, mz: 0, yaw: 0, b: 0 }, ack: 0, score: 0, lives: 0, out: 0,
      respawnT: 0, burnCd: 0, hurtT: 9, combo: 0, comboT: 0, hits: new Map(), stats: newStats(), nem: new Map(), launchFrom: null, over: -1, overT: 0, streak: 0, bigT: 0,
      ai: { t: 0, target: -1, hold: 0, strafe: 1, skill: 0.55 + this.rnd() * 0.3, jt: 0 },
    };
    this.players.set(id, p);
    if (this.phase === 'final') { p.b.st = 2; p.b.y = 14; p.b.z = 20; } else if (this.phase === 'results') { p.b.st = 2; p.b.y = 14; } else this.spawn(p, this.players.size);
    return p;
  }
  removePlayer(id: number) { this.players.delete(id); this.order = this.order.filter(o => o !== id); }

  spawn(p: Pl, slot = -1) {
    const b = newBody(); b.pb = p.b.pb; b.yaw = p.b.yaw; b.ghostCd = p.b.ghostCd; p.b = b;
    if (slot >= 0) { const a = slot / 8 * Math.PI * 2; b.x = Math.cos(a) * 6; b.z = Math.sin(a) * 6; b.yaw = Math.atan2(b.x, b.z); b.gr = 1; }
    else {
      let best = -1, bx = 0, bz = 0;
      for (const pl of this.plats) {
        if (!solid(pl) || pl.st === 1 || pl.heat || pl.name.includes('bridge') || pl.name.includes('ledge')) continue;
        for (let k = 0; k < 4; k++) {
          const s = pl.kind === 'disc' ? pl.r * 0.65 : pl.hx * 0.6, x = pl.x + (this.rnd() * 2 - 1) * s, z = pl.z + (this.rnd() * 2 - 1) * s;
          let near = 40; for (const o of this.players.values()) if (o !== p && o.b.st === 0) near = Math.min(near, Math.hypot(o.b.x - x, o.b.z - z));
          for (const m of this.meteors) if (Math.hypot(m.x - x, m.z - z) < m.r + 1.5) near = -1;
          if (near > best) { best = near; bx = x; bz = z; b.y = pl.top + 7; }
        }
      }
      if (best < 0) b.y = 7;
      b.x = bx; b.z = bz; b.prot = T.protect + 0.8;
    }
    p.hits.clear(); p.launchFrom = null; p.hurtT = 9;
    this.fx.push(['spawn', p.id, b.x, b.y, b.z]);
  }

  start(cfg: Cfg) {
    this.cfg = cfg; this.plats = makeArena(); this.meteors = []; this.phase = 'count'; this.t = 0; this.crown = -1; this.winner = -1; this.order = []; this.awards = [];
    this.rocks = []; this.term = null; this.nextTerm = cfg.len === 'full' ? 18 : 8; this.tilt = { a: 0, t: 0 }; this.grav = 0; this.orders = []; this.first = true; this.quiet = 0;
    this.lastEvents = []; this.outerDone = 0; this.coreWarned = false; this.nextEvent = cfg.len === 'full' ? 30 : 12;
    let s = 0; for (const p of this.players.values()) { p.score = 0; p.lives = 0; p.out = 0; p.stats = newStats(); p.nem.clear(); p.over = -1; p.streak = 0; p.b = newBody(); if (p.conn) this.spawn(p, s++ * 8 / Math.max(1, this.players.size)); else p.b.st = 3; }
    this.say('Welcome to Stormworks Zero. Please enjoy your remaining time.');
  }
  toLobby() { this.phase = 'lobby'; this.plats = makeArena(); this.meteors = []; this.rocks = []; this.term = null; this.orders = []; this.tilt.t = this.grav = 0; this.crown = -1; let s = 0; for (const p of this.players.values()) if (p.conn) this.spawn(p, s++); }
  say(t: string) { this.fx.push(['say', t]); }
  line(a: string[]) { this.say(a[Math.floor(this.rnd() * a.length)]); }
  timeLeft() { const L = LEN[this.cfg.len]; return this.phase === 'count' ? 3 - this.t : this.phase === 'scramble' ? L.scramble - this.t : this.phase === 'final' ? L.final - this.t : 0; }
  get live() { return this.phase === 'scramble' || this.phase === 'final'; }

  step() {
    this.tick++; this.t += DT;
    const L = LEN[this.cfg.len];
    if (this.phase === 'count' && this.t >= 3) { this.phase = 'scramble'; this.t = 0; this.fx.push(['go']); }
    else if (this.phase === 'scramble') { this.runEvents(); if (this.t >= L.scramble) this.beginFinal(); }
    else if (this.phase === 'final') { this.runCollapse(L.final); this.runEvents(); }
    this.stepEnv(); this.stepPlats(); this.stepMeteors(); this.stepRocks(); if (this.live) this.stepOverrides(); this.quiet -= DT;
    for (const p of this.players.values()) this.stepPlayer(p);
    this.anchors();
    if (this.phase === 'final') this.checkWinner(L.final);
  }

  private stepPlayer(p: Pl) {
    if (p.b.st === 3) return;
    let i: Input;
    if (p.bot) { i = botInput(this, p); p.ack = i.seq; }
    else {
      while (p.q.length > 10) { const d = p.q.shift()!; p.q[0].b |= d.b & ~p.b.pb; }
      const n = p.q.shift(); if (n) { p.last = n; p.ack = n.seq; i = n; } else i = p.last;
    }
    if (p.b.st === 1) { p.b.pb = i.b; p.b.yaw = i.yaw; p.respawnT -= DT; if (p.respawnT <= 0) this.spawn(p); return; }
    const frozen = this.phase === 'count';
    p.burnCd = Math.max(0, p.burnCd - DT); p.hurtT += DT; if (p.comboT > 0 && (p.comboT -= DT) <= 0) p.combo = 0;
    const acts: [Act, number][] = [];
    const pb = p.b.pb; stepBody(p.b, i, this.plats, frozen, this.env, (a, v = 0) => acts.push([a, v]));
    for (const [a, v] of acts) {
      if (a === 'jab') this.jab(p); else if (a === 'pulse') this.pulse(p); else if (a === 'shock') this.shock(p);
      else if (a === 'ghost') { this.ghostHazard(p); continue; }
      else if (a === 'mantle' && p.launchFrom) { p.stats.saves++; }
      this.fx.push(['act', p.id, a, r2(v)]);
    }
    const b = p.b;
    if (b.st !== 0) return;
    if (p.over >= 0) { p.overT -= DT; if (i.b & ~pb & BTN.over && b.stun <= 0 && this.live) this.command(p); else if (p.overT <= 0) { p.over = -1; this.fx.push(['overlost', p.id]); } }
    if (p.launchFrom && b.gr && b.stun <= 0) {
      const dist = Math.hypot(b.x - p.launchFrom.x, b.z - p.launchFrom.z), a = this.players.get(p.launchFrom.by);
      if (a) a.stats.longest = Math.max(a.stats.longest, dist); p.launchFrom = null;
    }
    if (b.gr) { // standing on something hot
      const g = this.plats.find(pl => solid(pl) && pl.heat === 2 && Math.abs(pl.top - b.y) < 0.05 && inside(pl, b.x, b.z, 0.28));
      if (g && p.burnCd <= 0 && !(g.owner === p.id)) {
        p.burnCd = 0.5; const o = this.players.get(g.owner ?? -1); if (o && o !== p) this.credit(o, p); if (b.prot <= 0) { b.grip = Math.max(0, b.grip - T.heatGrip); p.hurtT = 0; }
        b.vy = 11; b.gr = 0; b.coy = 0; b.dj = 0; b.hold = -1; this.fx.push(['burn', p.id, r2(b.x), r2(b.y), r2(b.z)]);
      }
    }
    if (b.y < T.killY) this.fallOut(p);
  }

  // --- combat
  private targets(a: Pl) { return [...this.players.values()].filter(o => o !== a && o.b.st === 0); }
  private knockRocks(a: Pl, range: number, dot: number, speed: number, radial = false) {
    const d = wrapDir(a.b.yaw);
    for (const k of this.rocks) {
      const dx = k.x - a.b.x, dz = k.z - a.b.z, l = Math.hypot(dx, dz) || 1; if (l > range + 0.5 || Math.abs(k.y - a.b.y) > 2.6 || l > 1 && (dx * d.fx + dz * d.fz) / l < dot) continue;
      const nx = radial ? dx / l : d.fx, nz = radial ? dz / l : d.fz; k.vx = nx * speed; k.vz = nz * speed; k.vy = 3.2; k.by = a.id; k.hot = 1.6; k.t = Math.max(k.t, 5);
      this.fx.push(['rockhit', r2(k.x), r2(k.y), r2(k.z), speed]);
    }
  }
  private jab(a: Pl) {
    const d = wrapDir(a.b.yaw); this.knockRocks(a, T.jabRange, 0.35, 17); let best: Pl | null = null, bd = 9;
    for (const o of this.targets(a)) {
      const dx = o.b.x - a.b.x, dz = o.b.z - a.b.z, l = Math.hypot(dx, dz);
      if (l > T.jabRange || Math.abs(o.b.y - a.b.y) > 2.1 || l > 0.8 && (dx * d.fx + dz * d.fz) / l < 0.45) continue;
      if (l < bd) { bd = l; best = o; }
    }
    if (!best) return;
    a.combo = a.comboT > 0 ? a.combo + 1 : 1; a.comboT = 1.1;
    const third = a.combo >= 3; if (third) a.combo = 0;
    this.hit(a, best, 'jab', d.fx, d.fz, third ? 9.5 : 5.5, third ? 5.5 : 2.8, T.jabGrip, 0.18);
  }
  private pulse(a: Pl) {
    const d = wrapDir(a.b.yaw); this.knockRocks(a, T.pulseRange, 0.75, 30);
    for (const o of this.targets(a)) {
      const dx = o.b.x - a.b.x, dz = o.b.z - a.b.z, l = Math.hypot(dx, dz);
      if (l > T.pulseRange || Math.abs(o.b.y - a.b.y) > 3 || l > 1 && (dx * d.fx + dz * d.fz) / l < 0.8) continue;
      const nx = l > 0.3 ? (dx / l + d.fx) / 2 : d.fx, nz = l > 0.3 ? (dz / l + d.fz) / 2 : d.fz, nl = Math.hypot(nx, nz) || 1;
      this.hit(a, o, 'pulse', nx / nl, nz / nl, 11.5, 6.5, T.pulseGrip, 0.35);
    }
  }
  private shock(a: Pl) {
    this.knockRocks(a, T.shockR, -2, 20, true);
    for (const o of this.targets(a)) {
      const dx = o.b.x - a.b.x, dz = o.b.z - a.b.z, l = Math.hypot(dx, dz), dy = o.b.y - a.b.y;
      if (l > T.shockR + 0.4 || dy > 1.3 || dy < -2) continue; // jump over it
      this.hit(a, o, 'shock', l > 0.1 ? dx / l : 1, l > 0.1 ? dz / l : 0, 11, 6, T.shockGrip, 0.3);
    }
  }
  private hit(a: Pl, o: Pl, type: string, dx: number, dz: number, h: number, up: number, grip: number, stun: number) {
    const b = o.b;
    if (b.prot > 0) { this.fx.push(['immune', o.id, a.id]); return; }
    if (b.shieldT > 0) {
      if (type !== 'pulse') {
        this.fx.push(['block', o.id, a.id]);
        if (type === 'jab') { this.launch(a, -dx, -dz, 7, 3, 0.25); this.credit(o, a); }
        return;
      }
      b.shieldT = 0; b.grip = Math.max(0, b.grip - grip); this.launch(o, dx, dz, 5, 3, 1); this.credit(a, o);
      this.fx.push(['break', o.id, a.id]); return;
    }
    b.grip = Math.max(0, b.grip - grip);
    const m = Math.sqrt(1 + 2 * (1 - b.grip / 100)); // about 3x the distance at zero Grip
    this.launch(o, dx, dz, h * m, up * m, Math.min(T.maxStun, stun + (1 - b.grip / 100) * 0.25)); this.credit(a, o);
    a.stats.launches++; if (type !== 'jab') o.launchFrom = { x: b.x, z: b.z, by: a.id };
    this.fx.push(['hit', o.id, a.id, r2(b.x), r2(b.y + 1), r2(b.z), r2(dx), r2(dz), r2(h * m), type]);
  }
  private credit(a: Pl, o: Pl) { o.hits.delete(a.id); o.hits.set(a.id, this.tick); o.hurtT = 0; }
  private launch(o: Pl, dx: number, dz: number, h: number, up: number, stun: number) {
    const b = o.b; b.vx = dx * h; b.vz = dz * h; b.vy = up; b.gr = 0; b.coy = 0; b.stun = stun; b.hold = -1; b.dashT = 0; b.mT = 0; b.shockW = 0;
    if (b.dj) b.dj = 0; // always one more way to save yourself
  }

  private fallOut(p: Pl) {
    const recent = [...p.hits].filter(([, t]) => this.tick - t <= T.credit * TICK).map(([id]) => this.players.get(id)).filter(Boolean) as Pl[];
    const killer = recent[recent.length - 1]; p.stats.falls++;
    const during = this.plats.some(x => x.st === 1 || x.heat) || this.meteors.length > 0;
    let pts = 0;
    if (this.live) {
      if (killer) {
        killer.stats.kos++; if (during) killer.stats.eventKos++;
        const revenge = (killer.nem.get(p.id) || 0) >= 2; killer.nem.set(p.id, 0); p.nem.set(killer.id, (p.nem.get(killer.id) || 0) + 1);
        if (this.phase === 'scramble') { pts = p.id === this.crown ? 3 : 2; killer.score += pts; for (const a of recent) if (a !== killer) { a.score++; a.stats.assists++; } }
        this.fx.push(['ko', p.id, killer.id, pts, revenge ? 1 : 0]); killer.streak++; p.streak = 0; this.commentKo(killer, p, revenge);
      } else { if (this.phase === 'scramble') p.score = Math.max(0, p.score - 1); this.fx.push(['ko', p.id, -1, -1, 0]); p.streak = 0; this.remark([`${p.name} has left the building. Vertically.`, `${p.name} found the emergency exit.`, `Nobody pushed ${p.name}. We checked.`, `Reminder to ${p.name}: the edge is the bad part.`], 0.7); }
      this.updateCrown();
    }
    p.hits.clear(); p.launchFrom = null; p.b.vx = p.b.vy = p.b.vz = 0;
    if (this.phase === 'final' && (--p.lives <= 0 || this.t >= LEN[this.cfg.len].final)) this.eliminate(p);
    else { p.b.st = 1; p.b.y = T.killY; p.respawnT = this.phase === 'lobby' ? 0.6 : T.respawn; }
  }
  private remark(a: string[], chance: number) { if (this.quiet > 0 || this.rnd() > chance) return; this.quiet = 6; this.line(a); }
  private commentKo(k: Pl, v: Pl, revenge: boolean) {
    if (this.first) { this.first = false; this.quiet = 0; this.remark([`First incident of the day. ${k.name}, please fill in a form.`], 1); }
    else if (k.streak >= 3 && k.streak % 2) { this.quiet = Math.min(this.quiet, 1); this.remark([`${k.name} has caused ${k.streak} incidents in a row. I am taking notes.`, `Would someone please deal with ${k.name}.`], 1); }
    else if (revenge) this.remark([`${k.name} and ${v.name} should talk to someone about this.`], 1);
    else this.remark([`${v.name} is no longer on the premises.`, `${v.name} has been moved to a lower floor.`, `Thank you, ${k.name}. We were over capacity.`, `${v.name} is now weather.`, `Lost property: one ${v.name}.`], 0.45);
  }
  eliminate(p: Pl) { p.lives = 0; p.over = -1; p.out = this.t; this.order.push(p.id); const yaw = p.b.yaw; p.b = newBody(); p.b.yaw = yaw; p.b.st = 2; p.b.y = 9; p.b.z = 14; p.b.ghostCd = 3; this.fx.push(['out', p.id]); }
  private updateCrown() {
    if (this.phase !== 'scramble') return;
    const s = [...this.players.values()].sort((a, b) => b.score - a.score); const c = s[0] && s[0].score > 0 && s[0].score > (s[1]?.score ?? -1) ? s[0].id : this.players.get(this.crown)?.score === s[0]?.score && s[0].score > 0 ? this.crown : -1;
    if (c !== this.crown) { this.crown = c; if (c >= 0) this.fx.push(['crown', c]); }
  }

  // --- final stand
  private beginFinal() {
    this.phase = 'final'; this.t = 0; this.crown = -1; this.meteors = []; this.orders = []; this.term = null; this.nextTerm = 14; this.tilt.t = this.grav = 0; this.order = [];
    const ps = [...this.players.values()].filter(p => p.conn || p.b.st !== 3), top = Math.ceil(ps.length / 2);
    for (const p of ps) { const rank = ps.filter(o => o.score > p.score).length; p.lives = rank === 0 ? (ps.length === 2 ? 2 : 3) : rank < top ? 2 : 1; if (ps.length === 2 && rank === 1) p.lives = 1; p.b.grip = 100; p.hits.clear(); }
    for (const pl of this.plats) { pl.st = 0; pl.heat = 0; pl.t = 0; pl.ht = 0; pl.owner = undefined; }
    this.nextEvent = this.cfg.len === 'full' ? 12 : 14; this.fx.push(['final']);
    this.say('Final Stand. Your points are now lives. The station is now debris.');
  }
  private runCollapse(total: number) {
    const f = this.t / total, due = Math.floor((f - 0.06) / 0.075) + 1;
    while (this.outerDone < Math.min(OUTER.length, due)) { // outer platforms go for good
      const g = OUTER[this.outerDone++]; for (const pl of this.plats) if (pl.group === g) { pl.perma = true; pl.heat = 0; pl.st = 1; pl.t = T.warn; }
      this.fx.push(['warn', 'break', g]);
    }
    if (f > 0.76 && !this.coreWarned) { this.coreWarned = true; this.fx.push(['warn', 'core', '']); this.say('The Core is now leaving. Thank you for visiting.'); }
    if (f > 0.8) this.plats[0].r = Math.max(0, 9 * (1 - (f - 0.8) / 0.2));
  }
  private checkWinner(total: number) {
    // nothing left to land on: anyone still waiting to respawn is out, last one falling wins
    if (this.t >= total) for (const p of [...this.players.values()].filter(p => p.lives > 0 && p.b.st !== 0).sort((a, b) => b.respawnT - a.respawnT).reverse()) this.eliminate(p);
    const ps = [...this.players.values()].filter(p => p.lives > 0);
    if (ps.length > 1 || (ps.length === 1 && this.players.size === 1 && this.t < total)) return;
    this.finish(ps[0]?.id ?? this.order[this.order.length - 1] ?? -1);
  }
  finish(w: number) {
    this.winner = w; this.order = [w, ...this.order.filter(o => o !== w).reverse()]; this.phase = 'results'; this.t = 0; this.meteors = []; this.term = null; this.tilt.t = this.grav = 0;
    const ps = [...this.players.values()], used = new Set<number>();
    const top = (f: (s: Stats) => number, title: string, why: (n: number) => string) => {
      const p = ps.filter(x => !used.has(x.id)).sort((a, b) => f(b.stats) - f(a.stats))[0]; if (!p || f(p.stats) <= 0) return;
      used.add(p.id); this.awards.push({ id: p.id, title, why: why(f(p.stats)) });
    };
    top(s => s.overs, 'Station Manager', n => `took over the station ${n} time${n > 1 ? 's' : ''}`);
    top(s => s.eventKos, 'Bad Influence', n => `${n} rival${n > 1 ? 's' : ''} lost during an event`);
    top(s => s.saves, 'Not Today', n => `${n} last-second ledge save${n > 1 ? 's' : ''}`);
    top(s => Math.round(s.longest), 'Express Delivery', n => `launched someone ${n} m`);
    top(s => s.kos, 'Demolition Crew', n => `${n} knockout${n > 1 ? 's' : ''}`);
    top(s => s.falls, "Gravity's Favourite", n => `fell ${n} time${n > 1 ? 's' : ''}`);
    for (const p of ps) if (!used.has(p.id)) this.awards.push({ id: p.id, title: 'Model Employee', why: 'followed most safety notices' });
    this.fx.push(['win', w]); this.say('Congratulations. Please collect your belongings from the storm.');
  }

  // --- arena events
  private runEvents() {
    if (!this.cfg.events || this.t < this.nextEvent) return;
    const full = this.cfg.len === 'full', final = this.phase === 'final';
    if (final && this.plats[0].r < 8) return;
    let pool = final ? ['heat', 'hail', 'tilt', 'grav'] : ['break', 'heat', 'hail', 'tilt', 'grav'];
    const n = this.lastEvents.length; if (n > 1 && this.lastEvents[n - 1] === this.lastEvents[n - 2]) pool = pool.filter(e => e !== this.lastEvents[n - 1]);
    const e = pool[Math.floor(this.rnd() * pool.length)]; this.lastEvents.push(e); this.fire(e);
    if (full && !final && this.t > 180 && this.rnd() < 0.35) { const o = pool.filter(x => x !== e); this.fire(o[Math.floor(this.rnd() * o.length)]); }
    this.nextEvent = this.t + (!full ? 15 : final ? 18 : this.t < 120 ? 35 : 22) + this.rnd() * 4;
  }
  fire(e: string): void {
    const up = this.plats.filter(p => p.st === 0 && !p.heat);
    if (e === 'break') {
      const gs = [...new Set(up.filter(p => p.group !== 'core').map(p => p.group))]; shuffle(gs, this.rnd);
      for (const g of gs.slice(0, 1 + Math.floor(this.rnd() * 2))) for (const p of up) if (p.group === g) { p.st = 1; p.t = T.warn; p.owner = undefined; }
      this.line(['Please mind the floor. The floor is leaving.', 'Some platforms are now optional.', 'Structural review complete. We failed.', 'Kindly step off anything making that noise.']);
    } else if (e === 'heat') {
      const c = up.filter(p => !p.name.includes('bridge')); shuffle(c, this.rnd);
      const pick = c.slice(0, 2); if (this.rnd() < 0.4 && up.includes(this.plats[0]) && this.phase !== 'final' && !pick.includes(this.plats[0])) pick[0] = this.plats[0];
      if (this.phase === 'final' && c.length < 2) pick.length = 0;
      if (!pick.length) return this.fire('hail');
      for (const p of pick) { p.heat = 1; p.ht = T.warn; p.owner = undefined; }
      this.line(['Floor heating is now on. We cannot turn it off.', 'Footwear is recommended.', 'Thermal comfort has been exceeded.', 'If your boots are smoking, that is normal.']);
    } else if (e === 'tilt') {
      this.tilt = { a: this.rnd() * Math.PI * 2, t: T.warn + T.tiltTime };
      this.line(['The station is leaning. Please lean the other way.', 'Level flooring has been discontinued.', 'Loose items will slide. You are a loose item.']);
    } else if (e === 'grav') {
      this.grav = T.warn + T.gravTime;
      this.line(['Gravity is having some time off.', 'You will now weigh less. No need to thank me.', 'Please hold on to something heavier than you.']);
    } else {
      const n = 5 + Math.floor(this.rnd() * 3), alive = this.targets(null as unknown as Pl);
      for (let k = 0; k < n; k++) {
        const pls = up.filter(p => !p.name.includes('bridge')); if (!pls.length) break;
        const a = k < 3 && alive.length ? alive[Math.floor(this.rnd() * alive.length)].b : null, p = pls[Math.floor(this.rnd() * pls.length)], s = p.kind === 'disc' ? p.r * 0.7 : p.hx * 0.8;
        const x = a ? a.x + (this.rnd() - 0.5) * 4 : p.x + (this.rnd() * 2 - 1) * s, z = a ? a.z + (this.rnd() - 0.5) * 4 : p.z + (this.rnd() * 2 - 1) * s;
        if (!groundAt(this.plats, x, z) || this.meteors.some(m => Math.hypot(m.x - x, m.z - z) < 4)) continue;
        this.meteors.push({ id: this.mid++, x, z, r: T.hailR, t: T.warn + k * 0.25, ghost: false });
      }
      this.line(['Light rain expected. The rain is rocks.', 'Umbrellas will not help.', 'Incoming weather. Please look up, briefly.', 'The sky is being returned to the ground.']);
    }
    this.fx.push(['warn', e, '']);
  }
  private ghostHazard(p: Pl) {
    if (!this.cfg.ghosts || this.phase !== 'final') return;
    const c = GHOST_POINTS.filter(([x, z]) => { const g = groundAt(this.plats, x, z, 99, 0); return g && g.st === 0; }).sort((a, b) => Math.hypot(a[0] - p.b.x, a[1] - p.b.z) - Math.hypot(b[0] - p.b.x, b[1] - p.b.z))[0];
    if (!c) return; this.meteors.push({ id: this.mid++, x: c[0], z: c[1], r: 2.4, t: 1.5, ghost: true }); this.fx.push(['ghostwarn', p.id, c[0], c[1]]);
  }
  private stepPlats() {
    for (const p of this.plats) {
      if (p.st === 1 && (p.t -= DT) <= 0) { const o = this.players.get(p.owner ?? -1); if (o) for (const q of this.players.values()) if (q !== o && q.b.st === 0 && inside(p, q.b.x, q.b.z, 0.5) && Math.abs(q.b.y - p.top) < 4) this.credit(o, q); p.owner = undefined; p.st = 2; p.t = 20; p.heat = 0; this.fx.push(['collapse', p.id]); }
      else if (p.st === 2 && !p.perma && (p.t -= DT) <= 0) { p.st = 0; p.t = 0; this.fx.push(['rebuild', p.id]); }
      if (p.heat && (p.ht -= DT) <= 0) { if (p.heat === 1) { p.heat = 2; p.ht = 5; this.fx.push(['ignite', p.id]); } else { p.heat = 0; p.ht = 0; p.owner = undefined; } }
    }
  }
  private stepMeteors() {
    for (const m of this.meteors) {
      m.t -= DT; if (m.t > 0) continue;
      const g = groundAt(this.plats, m.x, m.z, 99, 0), y = g ? g.top : 0;
      this.fx.push(['impact', r2(m.x), y, r2(m.z), m.ghost ? 1 : 0]);
      if (!m.ghost && g && this.rocks.length < 6) this.rocks.push({ id: this.mid++, x: m.x, y: y + 0.6, z: m.z, vx: 0, vy: 4, vz: 0, by: -1, t: T.rockLife, hot: 0 });
      for (const p of this.players.values()) {
        const b = p.b, dx = b.x - m.x, dz = b.z - m.z, l = Math.hypot(dx, dz);
        if (b.st !== 0 || b.prot > 0 || l > m.r + 0.3 || Math.abs(b.y - y) > 3) continue;
        b.grip = Math.max(0, b.grip - (m.ghost ? T.ghostGrip : T.hailGrip)); p.hurtT = 0;
        if (!m.ghost) { const k = Math.sqrt(1 + 2 * (1 - b.grip / 100)); this.launch(p, l > 0.1 ? dx / l : 1, l > 0.1 ? dz / l : 0, 9 * k, 7 * k, 0.4); }
      }
    }
    this.meteors = this.meteors.filter(m => m.t > 0);
  }
  private stepEnv() {
    const e = this.env, T1 = T.tiltTime; if (this.tilt.t > 0) this.tilt.t -= DT; if (this.grav > 0) this.grav -= DT;
    const k = this.tilt.t > 0 && this.tilt.t < T1 ? clamp(Math.min((T1 - this.tilt.t) / 1.2, this.tilt.t / 0.8), 0, 1) : 0;
    e.tx = Math.round(Math.cos(this.tilt.a) * T.tilt * k * 100) / 100; e.tz = Math.round(Math.sin(this.tilt.a) * T.tilt * k * 100) / 100; e.g = this.grav > 0 && this.grav < T.gravTime ? T.lowGrav : 1;
  }
  private stepRocks() {
    for (const k of this.rocks) {
      k.t -= DT; k.hot = Math.max(0, k.hot - DT); k.vy -= T.gravity * this.env.g * DT; const py = k.y; k.x += k.vx * DT; k.y += k.vy * DT; k.z += k.vz * DT;
      const g = groundAt(this.plats, k.x, k.z, py - 0.55 + 0.1, 0);
      if (g && k.y - 0.6 <= g.top) { k.y = g.top + 0.6; k.vy = k.vy < -3 ? -k.vy * 0.35 : 0; const sp = Math.hypot(k.vx - this.env.tx * 1.4, k.vz - this.env.tz * 1.4), m = sp > 0 ? Math.min(1, 7 * DT / sp) : 0; k.vx += (this.env.tx * 1.4 - k.vx) * m; k.vz += (this.env.tz * 1.4 - k.vz) * m; }
      const sp = Math.hypot(k.vx, k.vz); if (sp < 7 || k.by < 0) continue; const a = this.players.get(k.by); if (!a) continue;
      for (const o of this.targets(a)) {
        if (Math.hypot(o.b.x - k.x, o.b.z - k.z) > 1.25 || Math.abs(o.b.y + 0.9 - k.y) > 1.5) continue;
        const dx = k.vx / sp, dz = k.vz / sp;
        if (o.b.shieldT > 0) { k.vx = -k.vx * 1.1; k.vz = -k.vz * 1.1; k.by = o.id; k.hot = 1.6; this.fx.push(['block', o.id, a.id]); break; } // return to sender
        this.hit(a, o, 'rock', dx, dz, 6 + sp * 0.3, 6.5, T.rockGrip, 0.35); k.vx *= -0.2; k.vz *= -0.2; k.vy = 5; break;
      }
    }
    this.rocks = this.rocks.filter(k => k.t > 0 && k.y > T.killY);
  }
  // --- Overrides: take over the station, then point at a platform
  private stepOverrides() {
    const full = this.cfg.len === 'full';
    if (!this.term && this.t >= this.nextTerm) {
      const c = [[-23.5, 0], [23.5, 0], [16, -16], [-16, 16], [6, 0], [-6, 0], [4, -23.5], [-4, 23.5]].filter(([x, z]) => { const g = groundAt(this.plats, x, z, 99, 0); return g && g.st === 0 && !g.heat && (g.id !== 0 || g.r > 7.8); });
      if (c.length) { const [x, z] = c[Math.floor(this.rnd() * c.length)], g = groundAt(this.plats, x, z, 99, 0)!; this.term = { x, y: g.top, z, t: T.termLife, by: -1, prog: 0, kind: this.phase === 'final' && this.outerDone > 5 ? 1 + Math.floor(this.rnd() * 2) : Math.floor(this.rnd() * 3) }; this.fx.push(['term', g.name]); }
      this.nextTerm = this.t + (full ? 24 : 17);
    }
    const m = this.term;
    if (m) {
      m.t -= DT; const g = groundAt(this.plats, m.x, m.z, 99, 0);
      const on = [...this.players.values()].filter(p => p.b.st === 0 && p.b.gr && Math.abs(p.b.y - m.y) < 0.3 && Math.hypot(p.b.x - m.x, p.b.z - m.z) < T.termR && p.hurtT > 0.5);
      if (on.length === 1) { if (m.by !== on[0].id) { m.by = on[0].id; m.prog = 0; } m.prog += DT / T.termTime; } else if (!on.length) m.prog = Math.max(0, m.prog - DT);
      if (m.prog >= 1) { const p = this.players.get(m.by)!; p.over = m.kind; p.overT = T.overHold; p.stats.overs++; this.term = null; this.fx.push(['hijack', p.id, m.kind]); this.quiet = 5; this.line([`${p.name} is in my systems. This is a violation.`, `${p.name}, put my platforms down.`, `Access granted to ${p.name}. I did not grant it.`]); }
      else if (m.t <= 0 || !g || g.st === 2) { this.term = null; this.fx.push(['termgone']); }
    }
    for (const o of this.orders) {
      o.t -= DT; if (o.t > 0) continue; const a = this.players.get(o.by), pl = o.pl; if (!a || !solid(pl)) continue;
      this.fx.push(['fling', pl.id, a.id]);
      for (const p of this.players.values()) {
        const b = p.b; if (p === a || b.st !== 0 || b.prot > 0 || !inside(pl, b.x, b.z, 0.5) || b.y - pl.top > 0.6 || b.y < pl.top - 0.5) continue; // jump at the right moment to dodge
        let dx = b.x - pl.x, dz = b.z - pl.z; const l = Math.hypot(dx, dz); if (l < 0.5) { dx = Math.cos(p.id); dz = Math.sin(p.id); } else { dx /= l; dz /= l; }
        b.grip = Math.max(0, b.grip - 20); const k = Math.sqrt(1 + 2 * (1 - b.grip / 100)); this.launch(p, dx, dz, 9 * k, 11 * Math.sqrt(k), 0.4); this.credit(a, p); p.launchFrom = { x: b.x, z: b.z, by: a.id };
      }
    }
    this.orders = this.orders.filter(o => o.t > 0);
  }
  private command(p: Pl) {
    const pl = aimPlat(this.plats, p.b); if (!pl || pl.st !== 0) return; let kind: Over = OVERS[p.over]; if (kind === 'drop' && (pl.id === 0 || pl.perma)) kind = 'fling';
    p.over = -1;
    if (kind === 'drop') { for (const q of this.plats) if (q.group === pl.group && q.st === 0) { q.st = 1; q.t = 1.7; q.heat = 0; q.owner = p.id; } }
    else if (kind === 'burn') { pl.heat = 1; pl.ht = 1.4; pl.owner = p.id; } else this.orders.push({ pl, kind, t: 1.1, by: p.id });
    this.fx.push(['order', p.id, pl.id, kind]);
  }
  private anchors() {
    for (const a of ANCHORS) {
      if (!groundAt(this.plats, a.x, a.z, 1, 0)) continue;
      const on = [...this.players.values()].filter(p => p.b.st === 0 && p.b.gr && Math.abs(p.b.y) < 0.1 && Math.hypot(p.b.x - a.x, p.b.z - a.z) < T.anchorR && p.b.grip < 100).sort((x, y) => y.hurtT - x.hurtT)[0];
      if (on && on.hurtT > 1) on.b.grip = Math.min(100, on.b.grip + T.anchorRate * DT);
    }
  }
  disconnect(p: Pl) { p.conn = false; p.q = []; p.last = { ...p.last, b: 0, mx: 0, mz: 0 }; if (p.b.st !== 2) { p.b.st = 3; p.b.y = -50; } }
  reconnect(p: Pl) { p.conn = true; p.ack = 0; p.last = { ...p.last, seq: 0 }; if (p.b.st === 3) { if (this.phase === 'final' && p.lives <= 0) p.b.st = 2; else if (this.phase === 'results') p.b.st = 2; else this.spawn(p); } }
  /** Away too long during the Final Stand. */
  forfeit(p: Pl) { if (this.phase === 'final' && p.lives > 0) this.eliminate(p); }
}
const r2 = (v: number) => Math.round(v * 100) / 100;
function shuffle<X>(a: X[], rnd: () => number) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } }

// ---------- Bots: practice partners, not masterminds ----------
function botInput(g: Game, p: Pl): Input {
  const b = p.b, ai = p.ai, i: Input = { seq: p.last.seq + 1, mx: 0, mz: 0, yaw: b.yaw, b: 0 }; p.last = i;
  if (b.st !== 0 || g.phase === 'count' || g.phase === 'results') return i;
  ai.t -= DT; ai.jt -= DT;
  const foes = [...g.players.values()].filter(o => o !== p && o.b.st === 0 && o.b.y > -4);
  if (ai.t <= 0) { ai.t = 0.6 + g.rnd() * 1.2; ai.strafe = g.rnd() < 0.5 ? -1 : 1; ai.target = foes.sort((x, y) => Math.hypot(x.b.x - b.x, x.b.z - b.z) - Math.hypot(y.b.x - b.x, y.b.z - b.z) + (g.rnd() - 0.5) * 8)[0]?.id ?? -1; }
  const goTo = (x: number, z: number) => { const dx = x - b.x, dz = z - b.z, l = Math.hypot(dx, dz); return l < 0.3 ? [0, 0] : [dx / l, dz / l]; };
  const cur = groundAt(g.plats, b.x, b.z, b.y + 0.6), foe = g.players.get(ai.target)?.b;
  let m = [0, 0];
  if (!cur && !b.gr) { // recover
    const pl = g.plats.filter(x => solid(x) && x.st === 0 && x.top < b.y + 3.6).sort((x, y) => edge(x, b) - edge(y, b))[0];
    if (pl) {
      m = goTo(pl.x, pl.z);
      if (b.vy < -2 && !b.dj && b.y < pl.top + 1 && !(b.pb & BTN.jump)) i.b |= BTN.jump;
      if ((b.dj || b.y < pl.top - 0.5) && b.dashCd <= 0 && b.vy < 1 && g.rnd() < 0.3 * ai.skill) i.b |= BTN.dash;
    }
    ai.hold = 0;
  } else {
    const danger = (x: number, z: number) => { const q = groundAt(g.plats, x, z, b.y + 1); return !q || q.st === 1 || q.heat > 0 || g.meteors.some(k => Math.hypot(k.x - x, k.z - z) < k.r + 0.8); };
    const here = danger(b.x, b.z), hx = foe ? foe.x : 0, hz = foe ? foe.z : 0, dist = foe ? Math.hypot(hx - b.x, hz - b.z) : 99;
    const path = (x: number, z: number) => { for (let k = 1; k <= 8; k++) { if (!groundAt(g.plats, b.x + (x - b.x) * k / 8, b.z + (z - b.z) * k / 8, b.y + 1)) return false; } return true; };
    const safe = g.plats.filter(x => solid(x) && x.st === 0 && !x.heat && !x.name.includes('ledge')).sort((x, y) => edge(x, b) - edge(y, b));
    const viaCore = () => {
      if (cur && cur.group !== 'core' && Math.abs(cur.top) < 0.1) { // decks and bridges: line up with the bridge first
        const ax = cur.group === 'n' || cur.group === 's'; const off = ax ? Math.abs(b.x) : Math.abs(b.z);
        return off > 1 ? goTo(ax ? 0 : b.x, ax ? b.z : 0) : goTo(0, 0);
      } return goTo(0, 0);
    };
    if (here) {
      const met = g.meteors.find(k => Math.hypot(k.x - b.x, k.z - b.z) < k.r + 0.8);
      if (met && cur && cur.st === 0 && !cur.heat) { const a = goTo(met.x, met.z); m = [-a[0], -a[1]]; if (!groundAt(g.plats, b.x + m[0] * 2, b.z + m[1] * 2, b.y + 1)) m = goTo(cur.x, cur.z); }
      else if (safe[0]) { m = path(safe[0].x, safe[0].z) ? goTo(safe[0].x, safe[0].z) : cur && cur.group !== 'core' ? viaCore() : goTo(safe[0].x, safe[0].z); }
      if (cur?.heat === 2 && b.gr && !(b.pb & BTN.jump)) i.b |= BTN.jump;
    } else if (g.term && ai.skill > 0.6 && Math.abs(g.term.y - b.y) < 0.4 && Math.hypot(g.term.x - b.x, g.term.z - b.z) < 30 && p.id % 2 === (g.term.kind + Math.floor(g.term.x)) % 2 * 1) m = Math.hypot(g.term.x - b.x, g.term.z - b.z) < 0.9 ? [0, 0] : path(g.term.x, g.term.z) ? goTo(g.term.x, g.term.z) : viaCore();
    else if (b.grip < 35 && dist > 7 && !danger(0, 0)) m = Math.hypot(b.x, b.z) < 1 ? [0, 0] : path(0, 0) ? goTo(0, 0) : viaCore();
    else if (foe && dist < 14 && path(hx, hz)) m = dist > 2.4 ? goTo(hx, hz) : [-(hz - b.z) / (dist || 1) * ai.strafe * 0.7, (hx - b.x) / (dist || 1) * ai.strafe * 0.7];
    else m = Math.hypot(b.x, b.z) < 5 ? [Math.cos(g.tick / 160 + p.id) * 0.5, Math.sin(g.tick / 160 + p.id) * 0.5] : viaCore();
    // look before you leap
    const lx = b.x + m[0] * 1.5 + b.vx * 0.12, lz = b.z + m[1] * 1.5 + b.vz * 0.12;
    if (b.gr && !groundAt(g.plats, lx, lz, b.y + 1)) { if (here) { if (!(b.pb & BTN.jump)) i.b |= BTN.jump; } else m = cur ? goTo(cur.kind === 'disc' || cur.name.includes('deck') ? cur.x : 0, cur.kind === 'disc' || cur.name.includes('deck') ? cur.z : 0) : [0, 0]; }
    if (foe) {
      const err = (1 - ai.skill) * Math.sin(g.tick / 23 + p.id * 9) * 0.5; i.yaw = Math.atan2(-(hx - b.x), -(hz - b.z)) + err;
      const near = Math.abs(foe.y - b.y) < 1.8;
      if (ai.hold > 0) { ai.hold -= DT; if (ai.hold > 0) i.b |= BTN.attack; }
      else if (near && dist < 2.9 && b.jabCd <= 0 && g.rnd() < 0.09 * ai.skill) ai.hold = 0.07;
      else if (near && dist > 3 && dist < 6.5 && g.rnd() < 0.022 * ai.skill) ai.hold = 0.85 + g.rnd() * 0.3;
      if (near && dist < 3.6 && b.shockCd <= 0 && g.rnd() < 0.012) i.b |= BTN.shock;
      if (dist < 4 && b.shieldCd <= 0 && b.hold < 0 && g.rnd() < 0.008) i.b |= BTN.shield;
      if (!here && dist > 6 && dist < 11 && b.dashCd <= 0 && path(hx, hz) && g.rnd() < 0.01) i.b |= BTN.dash;
      if (b.gr && ai.jt <= 0 && dist < 6 && g.rnd() < 0.008) { i.b |= BTN.jump; ai.jt = 1.5; }
    }
  }
  if (p.over >= 0 && p.overT < T.overHold - 1.2 && b.stun <= 0) { // point the station at the busiest platform
    let best = 0, by = 0; for (const pl of g.plats) { if (!solid(pl) || pl.st || pl.heat || pl.name.includes('bridge')) continue; const n = foes.filter(f => inside(pl, f.b.x, f.b.z, 0)).length; if (n > best && !inside(pl, b.x, b.z, 0.5)) { best = n; by = Math.atan2(-(pl.x - b.x), -(pl.z - b.z)); } }
    if (best) { i.yaw = by; const t = aimPlat(g.plats, { x: b.x, z: b.z, yaw: by }); if (t && foes.some(f => inside(t, f.b.x, f.b.z, 0)) && !(b.pb & BTN.over)) i.b |= BTN.over; }
  }
  // turn the world direction into stick input
  const d = wrapDir(i.yaw); i.mx = m[0] * d.rx + m[1] * d.rz; i.mz = m[0] * d.fx + m[1] * d.fz;
  return i;
}
function edge(p: Plat, b: Body) {
  if (p.kind === 'disc') return Math.max(0, Math.hypot(b.x - p.x, b.z - p.z) - p.r);
  return Math.hypot(Math.max(0, Math.abs(b.x - p.x) - p.hx), Math.max(0, Math.abs(b.z - p.z) - p.hz));
}
