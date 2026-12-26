// One private room: players, lobby, match flow and network messages.
// The online server and the solo practice mode both use this class.
import { Game, PKEYS, type Cfg, type Input, type Pl, T, TICK } from './sim';

export const MAX = 8, HOLD_MS = 60_000;
export const BOT_NAMES = ['Bolt', 'Rivet', 'Sprocket', 'Gasket', 'Fuse', 'Washer', 'Flange', 'Grommet'];
export interface Member { id: number; token: string; ready: boolean; night: number; wins: number; send: ((m: unknown) => void) | null; leftAt: number }
export interface RoomPlayer { id: number; name: string; kind: number; color: number; bot: boolean; conn: boolean; ready: boolean; host: boolean; night: number; wins: number }

const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : d);
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);
export const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 14) : '') || 'Player';

export class Room {
  game: Game; members = new Map<number, Member>(); host = -1; cfg: Cfg = { len: 'full', events: true, ghosts: true };
  private nextId = 1; private dirty = true; private scored = false; emptySince = 0;
  constructor(public code: string, private now: () => number, rnd: () => number = Math.random, private snapEvery = 3) { this.game = new Game(rnd); }

  get humans() { return [...this.members.values()].filter(m => m.send).length; }
  join(msg: Record<string, unknown>, token: string, send: (m: unknown) => void): Member | string {
    const old = typeof msg.token === 'string' && msg.token.length > 10 ? [...this.members.values()].find(m => m.token === msg.token) : undefined;
    if (old) {
      old.send?.({ t: 'bye', why: 'You opened the game in another tab.' });
      const p = this.game.players.get(old.id)!; old.send = send; old.leftAt = 0; if (!p.conn) this.game.reconnect(p); else { p.q = []; p.ack = 0; }
      this.welcome(old); return old;
    }
    if (this.game.players.size >= MAX) { // a real friend always takes a bot's place
      const bot = [...this.game.players.values()].find(p => p.bot && this.game.phase !== 'final');
      if (!bot) return 'This room already has 8 players.';
      this.game.removePlayer(bot.id);
    }
    const id = this.nextId++; this.game.addPlayer(id, cleanName(msg.name), int(msg.kind, 0, 3, 0), this.freeColor(int(msg.color, 0, 7, 0)));
    const m: Member = { id, token, ready: false, night: 0, wins: 0, send, leftAt: 0 }; this.members.set(id, m);
    if (!this.members.get(this.host)?.send) this.host = id;
    this.welcome(m); return m;
  }
  private welcome(m: Member) { m.send!({ t: 'hi', id: m.id, code: this.code, token: m.token }); this.dirty = true; }
  private freeColor(want: number, self = -1) { const used = new Set([...this.game.players.values()].filter(p => p.id !== self).map(p => p.color)); for (let k = 0; k < 8; k++) if (!used.has((want + k) % 8)) return (want + k) % 8; return want; }

  leave(m: Member, send?: unknown) {
    if (send && m.send !== send) return; // an older tab closing must not kick the new one
    m.send = null; m.leftAt = this.now(); const p = this.game.players.get(m.id); if (!p) return;
    if (this.game.phase === 'lobby') this.drop(m); else this.game.disconnect(p);
    this.pickHost(); this.dirty = true;
  }
  private drop(m: Member) { this.game.removePlayer(m.id); this.members.delete(m.id); this.dirty = true; }
  private pickHost() { if (this.members.get(this.host)?.send) return; this.host = [...this.members.values()].find(x => x.send)?.id ?? -1; }

  message(m: Member, msg: Record<string, unknown>) {
    const p = this.game.players.get(m.id); if (!p || !msg) return;
    if (msg.t === 'i') {
      if (!Array.isArray(msg.a)) return;
      for (const a of msg.a.slice(0, 12)) {
        if (!Array.isArray(a)) continue;
        const i: Input = { seq: int(a[0], 0, 1e9, 0), mx: num(a[1], -1, 1), mz: num(a[2], -1, 1), yaw: num(a[3], -1e4, 1e4), b: int(a[4], 0, 63, 0) };
        const lastSeq = p.q.length ? p.q[p.q.length - 1].seq : p.ack; if (i.seq > lastSeq && p.q.length < 40) p.q.push(i);
      }
      return;
    }
    const lobby = this.game.phase === 'lobby', host = m.id === this.host;
    switch (msg.t) {
      case 'me': if (!lobby && this.game.phase !== 'results') return; if ('name' in msg) p.name = cleanName(msg.name); if ('kind' in msg) p.kind = int(msg.kind, 0, 3, p.kind); if ('color' in msg) p.color = this.freeColor(int(msg.color, 0, 7, p.color), p.id); break;
      case 'ready': m.ready = !!msg.v; break;
      case 'cfg': { if (!host || !lobby) return; const c = (msg.v ?? {}) as Partial<Cfg>; this.cfg = { len: c.len === 'quick' ? 'quick' : 'full', events: c.events !== false, ghosts: c.ghosts !== false }; break; }
      case 'bot': if (!host || !lobby) return; if (msg.v === 1) this.addBot(); else { const b = [...this.game.players.values()].filter(x => x.bot).pop(); if (b) this.game.removePlayer(b.id); } break;
      case 'kick': { const o = this.members.get(int(msg.id, 0, 1e9, -1)); if (!host || !o || o === m) return; o.send?.({ t: 'bye', why: 'The host removed you from the room.' }); o.send = null; this.drop(o); break; }
      case 'host': { const o = this.members.get(int(msg.id, 0, 1e9, -1)); if (!host || !o?.send) return; this.host = o.id; break; }
      case 'start': if (!host || !(lobby || this.game.phase === 'results')) return; this.startMatch(); break;
      case 'lobby': if (!host || this.game.phase !== 'results') return; for (const x of this.members.values()) { x.ready = false; if (!x.send) this.drop(x); } this.game.toLobby(); break;
      case 'emote': this.game.fx.push(['emote', p.id, int(msg.v, 0, 3, 0)]); return;
      case 'ping': m.send?.({ t: 'pong', v: msg.v }); return;
      default: return;
    }
    this.dirty = true;
  }
  addBot() { const g = this.game; if (g.players.size >= MAX) return; const names = new Set([...g.players.values()].map(p => p.name)); g.addPlayer(this.nextId++, BOT_NAMES.find(n => !names.has(n)) ?? 'Bot', Math.floor(g.rnd() * 4), this.freeColor(Math.floor(g.rnd() * 8)), true); this.dirty = true; }
  startMatch() { for (const m of [...this.members.values()]) if (!m.send) this.drop(m); this.scored = false; this.game.start({ ...this.cfg }); this.dirty = true; }

  tick() {
    const g = this.game, ph = g.phase; g.step();
    for (const m of [...this.members.values()]) if (!m.send && this.now() - m.leftAt > HOLD_MS) { const p = g.players.get(m.id); if (p && g.phase === 'final') g.forfeit(p); if (g.phase !== 'final') this.drop(m); }
    if (g.phase === 'results' && !this.scored) { this.scored = true; g.order.forEach((id, k) => { const m = this.members.get(id); if (m) { m.night += Math.max(0, g.order.length - 1 - k); if (k === 0) m.wins++; } }); }
    if (ph !== g.phase) this.dirty = true;
    if (this.dirty) { this.dirty = false; this.cast(this.info()); }
    if (g.tick % this.snapEvery === 0) this.snap();
  }
  private cast(m: unknown) { for (const x of this.members.values()) x.send?.(m); }
  private info() {
    const g = this.game;
    return {
      t: 'room', code: this.code, phase: g.phase, cfg: this.cfg, winner: g.winner, order: g.order, awards: g.awards,
      stats: g.phase === 'results' ? [...g.players.values()].map(p => ({ id: p.id, score: p.score, ...p.stats, longest: Math.round(p.stats.longest) })) : [],
      players: [...g.players.values()].map(p => { const m = this.members.get(p.id); return { id: p.id, name: p.name, kind: p.kind, color: p.color, bot: p.bot, conn: p.conn, ready: p.bot || !!m?.ready, host: p.id === this.host, night: m?.night ?? 0, wins: m?.wins ?? 0 }; }),
    };
  }
  private snap() {
    const g = this.game, r = (v: number) => Math.round(v * 100) / 100, fx = g.fx; g.fx = [];
    const ps = [...g.players.values()].map(p => { const b = p.b; return [p.id, r(b.x), r(b.y), r(b.z), r(b.vx), r(b.vy), r(b.vz), r(b.yaw), Math.round(b.grip), flags(p, g), p.lives, p.score, b.st, r(Math.max(0, b.hold))]; });
    const base = { t: 's', k: g.tick, ph: g.phase, tl: r(g.timeLeft()), ps, pl: g.plats.map(p => [p.st, p.heat, r(p.st ? p.t : p.ht)]), cr: r(g.plats[0].r), mt: g.meteors.map(m => [m.id, r(m.x), r(m.z), m.r, r(m.t), m.ghost ? 1 : 0]), rk: g.rocks.map(k => [k.id, r(k.x), r(k.y), r(k.z), k.hot > 0 ? 1 : 0]), tm: g.term ? [g.term.x, g.term.y, g.term.z, r(g.term.t), g.term.by, r(Math.min(1, g.term.prog)), g.term.kind] : null, env: [g.env.tx, g.env.tz, g.env.g, r(g.tilt.t > T.tiltTime ? g.tilt.a : -99)], own: g.plats.filter(p => p.owner !== undefined && (p.st === 1 || p.heat)).map(p => [p.id, p.owner!]).concat(g.orders.map(o => [o.pl.id, o.by])), fx };
    for (const m of this.members.values()) { if (!m.send) continue; const p = g.players.get(m.id)!; m.send({ ...base, ack: p.ack, me: PKEYS.map(k => Math.round(p.b[k] * 1e4) / 1e4), rt: r(p.respawnT), ov: p.over, ot: r(p.overT) }); }
  }
}
export const F = { ground: 1, charge: 2, shield: 4, stun: 8, prot: 16, dash: 32, crown: 64, dashing: 128, wind: 256, mantle: 512 };
function flags(p: Pl, g: Game) {
  const b = p.b; return (b.gr ? 1 : 0) | (b.hold > T.tap ? 2 : 0) | (b.shieldT > 0 ? 4 : 0) | (b.stun > 0 ? 8 : 0) | (b.prot > 0 ? 16 : 0) | (b.dashCd <= 0 ? 32 : 0) | (g.crown === p.id ? 64 : 0) | (b.dashT > 0 ? 128 : 0) | (b.shockW > 0 ? 256 : 0) | (b.mT > 0 ? 512 : 0);
}
export { TICK };
