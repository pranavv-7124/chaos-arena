import { Game, aimPlat, CALM, OVERS, type Env, PKEYS, T, TICK, DT, makeArena, stepBody, newBody, type Act, type Body, type Input, type Plat, type Phase, type Cfg, type Stats } from '../shared/sim';
import { F, Room, type RoomPlayer } from '../shared/room';
import { View, OVER_NAME, type World, COLORS, SYMBOLS, KINDS, type Shown, type Quality } from './view';
import { ACTIONS, Controls, defaults, keyName, store, type Action } from './input';
import { apply, hush, music, sfx, speak, unlock, voice, vol, whine } from './audio';
declare const SOLO_ONLY: boolean;

const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const el = (tag: string, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
interface Info { code: string; phase: Phase; cfg: Cfg; winner: number; order: number[]; awards: { id: number; title: string; why: string }[]; stats: ({ id: number; score: number } & Stats)[]; players: RoomPlayer[] }
interface Snap { k: number; ph: Phase; tl: number; ps: number[][]; pl: number[][]; cr: number; mt: number[][]; fx: (string | number)[][]; ack: number; me: number[]; rt: number; ov: number; ot: number; rk: number[][]; tm: number[] | null; env: number[]; own: [number, number][] }

const view = new View($<HTMLCanvasElement>('c')), ctl = new Controls($('c'));
let id = -1, info: Info | null = null, snaps: Snap[] = [], cur: Snap | null = null, solo = false, ws: WebSocket | null = null, room: Room | null = null, post: (m: unknown) => void = () => { };
let body: Body = newBody(), prev: Body = newBody(), plats: Plat[] = makeArena(), pending: Input[] = [], seq = 0, err = { x: 0, y: 0, z: 0 }, outbox: number[][] = [];
let env: Env = { ...CALM }, hist: Snap[] = [], lastOut = { id: -1, k: 0 }, replay: { id: number; k: number; end: number; a: number } | null = null, demo: Game | null = null;
let offset = -1e9, snapAt = 0, stop = 0, follow = -1, stepD = 0, ping = 0, mode: 'title' | 'room' = 'title', settings = false, leaving = false, retry = 0;
const saved = { kind: store.get('kind', 0), color: store.get('color', 0) };
const pl = (i: number) => info?.players.find(p => p.id === i);

// ---------- Connection ----------
const token = { get: () => { try { return JSON.parse(sessionStorage.getItem('chaos.room') || 'null') as { code: string; token: string } | null; } catch { return null; } }, set: (v: unknown) => { try { sessionStorage.setItem('chaos.room', JSON.stringify(v)); } catch { /* fine */ } } };
function myName() { const n = $<HTMLInputElement>('name').value.trim(); store.set('name', n); return n || 'Player'; }
function reset() { hist = []; replay = null; $('cctv').hidden = true; env = { ...CALM }; snaps = []; cur = null; pending = []; outbox = []; seq = 0; offset = -1e9; follow = -1; err = { x: 0, y: 0, z: 0 }; body = newBody(); prev = newBody(); }
function connect(code: string, again = false) {
  solo = false; leaving = false; const msg = $('msg'); msg.textContent = 'Connecting to the station…'; ws?.close(); const s = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`), t = token.get();
  s.onopen = () => { reset(); s.send(JSON.stringify({ t: 'join', code, name: myName(), kind: saved.kind, color: saved.color, token: t && t.code === code ? t.token : undefined })); };
  s.onmessage = e => { if (ws === s) receive(JSON.parse(e.data)); };
  s.onclose = () => {
    if (ws !== s) return; ws = null; if (leaving || mode === 'title' && !again) { if (!msg.textContent || msg.textContent.startsWith('Connecting')) msg.textContent = "Couldn't reach the server. Try again."; return; }
    if (retry++ < 12) { flashBig('Reconnecting…', 1500); const c = info?.code ?? code; setTimeout(() => { if (!leaving && !ws) connect(c, true); }, 900 + retry * 250); } else { toTitle(); msg.textContent = 'Lost the connection to the room.'; }
  };
  post = m => { if (s.readyState === 1) s.send(JSON.stringify(m)); };
}
function startSolo() { solo = true; ws?.close(); ws = null; reset(); room = new Room('SOLO', () => performance.now(), Math.random, 2); const m = room.join({ name: myName(), kind: saved.kind, color: saved.color }, 'solo', receive as (m: unknown) => void); if (typeof m === 'string') return; for (let i = 0; i < 3; i++) room.addBot(); const r = room; post = x => r.message(m, x as Record<string, unknown>); post({ t: 'cfg', v: { len: 'quick', events: true, ghosts: true } }); }
function toTitle() { hush(); replay = null; $('cctv').hidden = true; leaving = true; ws?.close(); ws = null; room = null; mode = 'title'; info = null; snaps = []; cur = null; id = -1; ctl.active = false; ctl.release(); whine(0); music(0); for (const s of ['lobby', 'hud', 'results', 'settings', 'hint']) $(s).hidden = true; $('title').hidden = false; settings = false; if (!SOLO_ONLY) { try { history.replaceState(null, '', location.pathname); } catch { /* fine */ } } }

function receive(m: { t: string } & Record<string, unknown>) {
  if (m.t === 'hi') { id = m.id as number; retry = 0; mode = 'room'; $('msg').textContent = ''; $('title').hidden = true; if (!solo) { token.set({ code: m.code, token: m.token }); history.replaceState(null, '', '?room=' + m.code); } ctl.active = true; }
  else if (m.t === 'room') { const was = info?.phase; info = m as unknown as Info; if (was !== info.phase) phaseChanged(was); drawRoom(); }
  else if (m.t === 's') snapshot(m as unknown as Snap);
  else if (m.t === 'pong') ping = performance.now() - (m.v as number);
  else if (m.t === 'err') { const w = m.why as string; leaving = true; toTitle(); $('msg').textContent = w; }
  else if (m.t === 'bye') { toTitle(); $('msg').textContent = m.why as string; }
}
function snapshot(s: Snap) {
  const now = performance.now() / 1000; snapAt = now; const o = s.k / TICK - now; offset = o > offset || offset - o > 1 ? o : offset + (o - offset) * 0.01; // follow the fastest packets
  env = { tx: s.env[0], tz: s.env[1], g: s.env[2] }; hist.push(s); if (hist.length > 170) hist.shift();
  cur = s; snaps.push(s); if (snaps.length > 40) snaps.shift();
  s.pl.forEach((q, i) => { plats[i].st = q[0] as 0; plats[i].heat = q[1] as 0; plats[i].t = q[2]; }); plats[0].r = s.cr;
  // server truth, then replay the moves it hasn't seen yet
  const bx = body.x, by = body.y, bz = body.z, wasSt = body.st; PKEYS.forEach((k, i) => { body[k] = s.me[i]; }); pending = pending.filter(i => i.seq > s.ack);
  for (const i of pending) stepBody(body, i, plats, s.ph === 'count', env, () => { });
  const dx = bx - body.x, dy = by - body.y, dz = bz - body.z, d = Math.hypot(dx, dy, dz); if (d < 5 && wasSt === body.st) { err.x += dx; err.y += dy; err.z += dz; prev.x -= dx; prev.y -= dy; prev.z -= dz; } else { err = { x: 0, y: 0, z: 0 }; Object.assign(prev, body); }
  for (const f of s.fx) effect(f);
}

// ---------- Effects ----------
const near = (x: number, y: number, z: number) => Math.max(0, 1 - Math.hypot(x - body.x, y - body.y, z - body.z) / 42) ** 1.5;
const at = (i: number) => { if (i === id) return body; const p = cur?.ps.find(q => q[0] === i); return p ? { x: p[1], y: p[2], z: p[3], yaw: p[7] } : { x: 0, y: -99, z: 0, yaw: 0 }; };
function acted(i: number, a: Act, v = 0) {
  const p = at(i), k = i === id ? 1 : near(p.x, p.y, p.z), c = view.char(i); sfx[a]?.(k, v); const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  if (a === 'jump' || a === 'djump') { if (c) c.squash = -0.22; view.burst(p.x, p.y + 0.1, p.z, 8, 0xd8d0c0, 2.4, 0.35, 0.35); if (a === 'djump') view.ring(p.x, p.y + 0.1, p.z, 0x9fdfff, 1.3, 0.3); }
  if (a === 'land') { if (c) c.squash = Math.min(0.38, v * 0.022); view.burst(p.x, p.y + 0.1, p.z, 10, 0xcfc4b0, 3, 0.4, 0.4); if (i === id && v > 14) view.shake = Math.max(view.shake, 0.1); }
  if (a === 'dash') view.burst(p.x, p.y + 1, p.z, 16, 0xaee8ff, 3, 0.5, 0.35, 0, 0, 0, 0);
  if (a === 'jab' || a === 'pulse') { if (c) { c.punch = 1; c.punchBig = a === 'pulse'; } const n = a === 'pulse' ? 34 : 6, s = a === 'pulse' ? 22 : 12; for (let j = 0; j < n; j++) { const w = (Math.random() - 0.5) * (a === 'pulse' ? 0.9 : 0.5), q = s * (0.5 + Math.random() * 0.5); view.parts.emit(p.x + fx * 0.8, p.y + 1.1, p.z + fz * 0.8, (fx * Math.cos(w) - fz * Math.sin(w)) * q, (Math.random() - 0.4) * 4, (fz * Math.cos(w) + fx * Math.sin(w)) * q, 0xaef4ff, a === 'pulse' ? 0.8 : 0.4, 0.28); } if (a === 'pulse') { view.ring(p.x + fx * 2, p.y + 1.1, p.z + fz * 2, 0xaef4ff, 2.6, 0.3, false); if (i === id) view.shake = Math.max(view.shake, 0.14); } }
  if (a === 'shock') { view.ring(p.x, p.y + 0.15, p.z, 0xfff0c0, T.shockR + 0.6, 0.45); view.ring(p.x, p.y + 0.7, p.z, 0x9fdfff, T.shockR, 0.35); view.burst(p.x, p.y + 0.3, p.z, 40, 0xffe3a0, 13, 0.6, 0.4, 0, 1, 0, 3); view.shake = Math.max(view.shake, 0.22 * k); }
}
const WARN: Record<string, string> = { break: 'Breakaway: platforms falling', heat: 'Overheat: get off the floor', tilt: 'Tilt: the station is leaning', grav: 'Low Gravity: launches go further', hail: 'Hailfire: leave the circles', core: 'The Core is breaking up' };
let bannerT = 0, sayT = 0, bigT = 0;
function flashBig(t: string, ms: number) { $('big').textContent = t; $('big').classList.add('on'); clearTimeout(bigT); bigT = window.setTimeout(() => $('big').classList.remove('on'), ms); }
function effect(f: (string | number)[]) {
  const [t] = f, n = (i: number) => f[i] as number;
  switch (t) {
    case 'act': if (n(1) !== id || view.char(id) === undefined) acted(n(1), f[2] as Act, n(3)); break;
    case 'hit': { const s = n(8), k = near(n(3), n(4), n(5)), me = n(1) === id || n(2) === id, big = s > 9; sfx.hit(Math.max(k, me ? 1 : 0), s); view.burst(n(3), n(4), n(5), big ? 44 : 16, 0xffe9b0, big ? 9 : 5, big ? 0.75 : 0.45, 0.45, n(6) * s * 0.7, 2, n(7) * s * 0.7); view.ring(n(3), n(4), n(5), big ? 0xffd98a : 0xffffff, big ? 2.8 : 1.4, 0.28, false); const c = view.char(n(1)); if (c) c.squash = 0.3; if (me) { view.shake = Math.max(view.shake, (n(1) === id ? 0.03 : 0.014) * s); if (big) stop = 0.055; } break; }
    case 'block': { const p = at(n(1)); sfx.block(Math.max(near(p.x, p.y, p.z), n(2) === id ? 1 : 0)); view.ring(p.x, p.y + 1, p.z, 0x9fe8ff, 2, 0.3, false); break; }
    case 'break': { const p = at(n(1)); sfx.break(Math.max(0.3, near(p.x, p.y, p.z))); view.burst(p.x, p.y + 1, p.z, 50, 0x9fe8ff, 10, 0.6, 0.6); break; }
    case 'burn': sfx.burn(n(1) === id ? 1 : near(n(2), n(3), n(4))); view.burst(n(2), n(3) + 0.2, n(4), 26, 0xff7a3a, 5, 0.6, 0.6, 0, 5); if (n(1) === id) view.shake = 0.2; break;
    case 'impact': { const k = near(n(1), n(2), n(3)); sfx.impact(Math.max(0.12, k)); view.burst(n(1), n(2) + 0.3, n(3), n(4) ? 24 : 60, 0xff8a4a, 13, 0.95, 0.7, 0, 5); view.ring(n(1), n(2) + 0.1, n(3), 0xffb070, n(4) ? 3 : 5, 0.45); if (!n(4)) for (let i = 0; i < 4; i++) view.chunk(n(1), n(2) + 0.4, n(3), 0.35); view.shake = Math.max(view.shake, 0.4 * k); break; }
    case 'collapse': { const p = plats[n(1)]; view.debris(p); sfx.collapse(Math.max(0.2, near(p.x, p.top, p.z))); break; }
    case 'warn': { if (f[1] === 'break' && info?.phase === 'final') { sfx.w_break(0); break; } $('banner').style.background = ''; $('banner').textContent = WARN[f[1] as string]; $('banner').classList.add('on'); bannerT = 3.2; $('banner').style.color = ''; sfx.bell(1); sfx['w_' + (f[1] === 'core' ? 'break' : f[1])]?.(1); break; }
    case 'say': $('say').textContent = `WARDEN: ${f[1]}`; $('say').classList.add('on'); sayT = 4.5; speak(f[1] as string); break;
    case 'ko': { const v = pl(n(1)), a = pl(n(2)), li = el('li'); if (!v) break; const tag = (p: RoomPlayer) => { const s = el('b', `${SYMBOLS[p.color]} ${p.name}`); s.style.color = COLORS[p.color]; return s; }; if (a) li.append(tag(a), n(4) ? ' took revenge on ' : ' launched ', tag(v)); else li.append(tag(v), ' slipped'); $('feed').append(li); setTimeout(() => li.remove(), 5000); while ($('feed').children.length > 5) $('feed').firstChild!.remove(); if (n(2) === id) { sfx.ko(1); if (n(3) > 0) flashBig(`+${n(3)}`, 700); } else if (n(1) === id) sfx.fall(1); break; }
    case 'crown': sfx.crown(1); $('say').textContent = `${pl(n(1))?.name ?? 'Someone'} takes the crown. Knock them out for 3 points.`; $('say').classList.add('on'); sayT = 3; break;
    case 'go': sfx.go(1); flashBig('GO!', 800); break; case 'final': sfx.final(1); flashBig('FINAL STAND', 2400); break;
    case 'out': lastOut = { id: n(1), k: cur?.k ?? 0 }; if (n(1) === id) { ctl.yaw = 0; ctl.pitch = 0.55; flashBig("YOU'RE A GHOST", 1600); } break; case 'ghostwarn': sfx.w_hail(0.4); break;
    case 'term': sfx.term(1); { const li = el('li', `Override terminal: ${f[1]}`); li.style.color = '#fff3c4'; $('feed').append(li); setTimeout(() => li.remove(), 5000); } break;
    case 'hijack': { sfx.hijack(1); const p = at(n(1)), q = pl(n(1)); view.burst(p.x, p.y + 1, p.z, 60, q ? COLORS[q.color] : 0xffffff, 9, 0.8, 0.8); view.ring(p.x, p.y + 0.2, p.z, 0xfff3c4, 6, 0.6); if (n(1) === id) flashBig('STATION HIJACKED', 1100); break; }
    case 'order': { sfx.order(1); const q = pl(n(1)), t = plats[n(2)]; const b = $('banner'); b.textContent = `${q?.name ?? ''}: ${OVER_NAME[f[3] as 'drop']} the ${t.name}`; b.style.background = q ? COLORS[q.color] : ''; b.style.color = q ? '#141830' : ''; b.classList.add('on'); bannerT = 2.6; break; }
    case 'fling': { const t = plats[n(1)], k = near(t.x, t.top, t.z); view.plats[n(1)].kick = 1; sfx.fling(Math.max(0.35, k)); view.ring(t.x, t.top + 0.2, t.z, 0xffffff, (t.r || t.hx) * 1.3, 0.5); view.burst(t.x, t.top + 0.4, t.z, 60, 0xffe9b0, 9, 0.8, 0.7, 0, 8); view.shake = Math.max(view.shake, 0.3 * k); break; }
    case 'rockhit': { const k = near(n(1), n(2), n(3)); sfx.rock(k); view.burst(n(1), n(2), n(3), 22, 0xffa060, 7, 0.6, 0.45); break; }
    case 'win': (n(1) === id ? sfx.win : sfx.lose)(1); if (lastOut.id >= 0 && cur && cur.k - lastOut.k < 90 && hist[0].k < lastOut.k - 100) startReplay(); break;
    case 'emote': { const c = view.char(n(1)); if (!c) break; const k = pl(n(1))?.kind ?? 0; c.bubble = [['Hi!', 'Sign here!', 'Too slow!', 'GG!'], ['Hello.', 'So sorry!', 'Handshake?', 'GG!'], ['Fascinating!', 'More data!', 'Run!', 'GG!'], ['Tea?', 'Mind the floor.', 'How rude.', 'GG!']][k][n(2)]; c.bubbleT = 2.4; c.punch = 0.7; const p = at(n(1)); sfx.emote(n(1) === id ? 1 : near(p.x, p.y, p.z)); break; }
  }
}

// ---------- Final knockout replay ----------
function startReplay() { const p = pl(lastOut.id); replay = { id: lastOut.id, k: lastOut.k - 168, end: lastOut.k - 38, a: Math.random() * 6 }; $('cctv').hidden = false; $('cctv').querySelector('b')!.textContent = p ? `${p.name} leaves the station` : ''; $('results').hidden = true; sfx.tape(1); }
function endReplay() { if (!replay) return; replay = null; $('cctv').hidden = true; $('results').hidden = info?.phase !== 'results'; }
addEventListener('mousedown', () => { if (replay) endReplay(); }); addEventListener('keydown', e => { if (replay && ['Space', 'Enter', 'Escape'].includes(e.code)) endReplay(); });
// ---------- A real bot match plays behind the title ----------
function demoTick() {
  if (!demo || demo.phase === 'results') { demo = new Game(); for (let i = 0; i < 6; i++) demo.addPlayer(i + 1, '', i % 4, (i * 3) % 8, true); demo.start({ len: 'quick', events: true, ghosts: false }); demo.t = 3; demo.nextTerm = 3; }
  demo.step(); for (const f of demo.fx) { const n = (i: number) => f[i] as number; if (f[0] === 'hit') { view.burst(n(3), n(4), n(5), 26, 0xffe9b0, 8, 0.7, 0.45, n(6) * n(8) * 0.6, 2, n(7) * n(8) * 0.6); view.ring(n(3), n(4), n(5), 0xffd98a, 2.4, 0.3, false); } else if (f[0] === 'impact') { view.burst(n(1), n(2) + 0.3, n(3), 50, 0xff8a4a, 12, 0.95, 0.7, 0, 5); view.ring(n(1), n(2) + 0.1, n(3), 0xffb070, 5, 0.45); } else if (f[0] === 'collapse') view.debris(demo.plats[n(1)]); else if (f[0] === 'fling') view.plats[n(1)].kick = 1; else if (f[0] === 'act' && (f[2] === 'jab' || f[2] === 'pulse')) { const c = view.char(n(1)); if (c) { c.punch = 1; c.punchBig = f[2] === 'pulse'; } } } demo.fx = [];
}
// ---------- Screens ----------
function phaseChanged(was?: Phase) { if (!info) return; const p = info.phase; if (p !== 'results' && replay) endReplay(); $('lobby').hidden = p !== 'lobby'; $('results').hidden = p !== 'results' || !!replay; $('hud').hidden = p === 'lobby' || p === 'results'; if (p === 'results' || p === 'lobby' && was) { ctl.release(); $('feed').replaceChildren(); } if (p === 'count') { pending = []; if (settings) openSettings(false); ctl.grab(); } if (p === 'scramble' && was === 'count') follow = -1; hint(); }
const kbd = (a: Action) => { const k = el('kbd', keyName(ctl.binds[a])); return k; };
function hint() {
  const h = $('hint'), on = ctl.locked || ctl.free, lob = info?.phase === 'lobby'; h.hidden = !info || settings || info.phase === 'results' || (!lob && on); if (h.hidden) return; h.replaceChildren();
  h.append(el('p', on ? 'Press Esc to use the menu' : lob ? 'Click the arena to try your moves' : 'Click to play', 'go')); const row = (t: string, ...a: Action[]) => { const p = el('p'); a.forEach(x => p.append(kbd(x))); p.append(t); h.append(p); };
  row('Move', 'fwd', 'left', 'back', 'right'); row('Jump, again in the air', 'jump'); row('Tap: Jab. Hold: Charged Pulse', 'attack'); row('Dash', 'dash'); row('Shield', 'shield'); row('Shockwave', 'shock'); row('Override: aim at a platform', 'over');
}
function drawRoom() {
  if (!info) return; const me = pl(id), host = !!me?.host, lob = info.phase === 'lobby'; $('invite').hidden = solo; $('rcode').textContent = info.code; $('lobbyh').textContent = solo ? 'Practice' : 'Drop bay';
  if (lob) {
    const ul = $('plist'); ul.replaceChildren(); for (const p of info.players) { const li = el('li'), s = el('b', SYMBOLS[p.color]); s.style.color = COLORS[p.color]; li.append(s, el('span', p.name + (p.id === id ? ' (you)' : ''), 'n')); if (p.night) li.append(el('span', `${p.night} pts tonight`, 's')); li.append(el('span', p.host ? 'Host' : p.bot ? 'Bot' : p.ready ? 'Ready' : 'Not ready', 's' + (p.ready || p.host ? ' ok' : ''))); if (host && !p.bot && p.id !== id) { const mk = el('button', 'Make host'), k = el('button', 'Remove'); mk.onclick = () => post({ t: 'host', id: p.id }); k.onclick = () => post({ t: 'kick', id: p.id }); li.append(mk, k); } ul.append(li); }
    if (!solo) for (let i = info.players.length; i < 8; i++) { const li = el('li', 'Waiting for player', 'empty'); ul.append(li); }
    $('kinds').replaceChildren(...KINDS.map((k, i) => { const b = el('button', k); b.setAttribute('aria-pressed', String(me?.kind === i)); b.onclick = () => { store.set('kind', saved.kind = i); post({ t: 'me', kind: i }); }; return b; }));
    $('cols').replaceChildren(...COLORS.map((c, i) => { const b = el('button', SYMBOLS[i]) as HTMLButtonElement; b.style.setProperty('--k', c); b.setAttribute('aria-label', 'Colour ' + (i + 1)); b.setAttribute('aria-pressed', String(me?.color === i)); b.disabled = info!.players.some(p => p.color === i && p.id !== id); b.onclick = () => { store.set('color', saved.color = i); post({ t: 'me', color: i }); }; return b; }));
    $('botrow').hidden = !host; $<HTMLButtonElement>('addbot').disabled = info.players.length >= 8; $<HTMLButtonElement>('delbot').disabled = !info.players.some(p => p.bot);
    for (const b of $('len').querySelectorAll('button')) { b.setAttribute('aria-pressed', String(b.dataset.v === info.cfg.len)); b.disabled = !host; } for (const k of ['events', 'ghosts'] as const) { const c = $<HTMLInputElement>(k); c.checked = info.cfg[k]; c.disabled = !host; }
    const waiting = info.players.filter(p => !p.ready && !p.host); $('ready').hidden = host; $('ready').textContent = me?.ready ? 'Not ready' : 'Ready'; $('start').hidden = !host; $<HTMLButtonElement>('start').disabled = info.players.length < 2;
    $('lmsg').textContent = info.players.length < 2 ? 'You need at least one more player or a bot.' : host ? (waiting.length ? `Waiting for ${waiting.map(p => p.name).join(', ')}. You can start anyway.` : 'Everyone is ready.') : 'The host starts the match.';
  }
  if (info.phase === 'results') {
    const w = pl(info.winner); $('winner').textContent = w ? `${SYMBOLS[w.color]} ${w.name}` : 'Nobody'; $('winner').style.color = w ? COLORS[w.color] : ''; const head = el('li'); head.append(...['', 'Player', 'Knockouts', 'Falls', 'Best launch', 'Tonight'].map(x => el('span', x)));
    $('rank').replaceChildren(head, ...info.order.map((o, i) => { const p = pl(o), s = info!.stats.find(x => x.id === o), li = el('li'); const nm = el('span', p ? `${SYMBOLS[p.color]} ${p.name}` : 'Left the room'); if (p) nm.style.color = COLORS[p.color]; li.append(el('span', String(i + 1)), nm, el('span', String(s?.kos ?? 0)), el('span', String(s?.falls ?? 0)), el('span', `${s?.longest ?? 0} m`), el('span', p?.bot ? '' : String(p?.night ?? 0))); return li; }));
    $('awards').replaceChildren(...info.awards.map(a => { const li = el('li'), p = pl(a.id); li.append(el('b', a.title), ` ${p?.name ?? ''} `, el('small', a.why)); return li; }));
    $('again').hidden = $('back').hidden = !host; $('rmsg').textContent = host ? '' : 'Waiting for the host to choose Rematch.';
  }
  hint();
}
const ABIL: [string, Action, keyof Body, number][] = [['Dash', 'dash', 'dashCd', T.dashCd], ['Shockwave', 'shock', 'shockCd', T.shockCd], ['Shield', 'shield', 'shieldCd', T.shieldCd]];
function buildAbil() { $('abil').replaceChildren(...ABIL.map(([n, a]) => { const d = el('div', '', 'ab'); d.append(el('i', keyName(ctl.binds[a])), n); return d; })); }
let hudT = 0, lastSec = -1;
function hud(dt: number) {
  if ((bannerT -= dt) < 0) $('banner').classList.remove('on'); if ((sayT -= dt) < 0) $('say').classList.remove('on'); if (!cur || !info || (hudT -= dt) > 0) return; hudT = 0.05;
  const tl = Math.max(0, cur.tl), sec = Math.ceil(tl), me = cur.ps.find(p => p[0] === id); if (!me) return;
  if (cur.ph === 'count') { if (sec !== lastSec && sec > 0) { flashBig(String(sec), 800); sfx.tick(1); } } else if (sec !== lastSec && sec <= 5 && sec > 0 && cur.ph === 'scramble') sfx.tick(1); lastSec = sec;
  $('phase').textContent = { lobby: '', count: 'Get ready', scramble: 'Scramble: score points', final: 'Final Stand: survive', results: '' }[cur.ph]; $('clock').textContent = cur.ph === 'count' ? '' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const list = [...cur.ps].sort((a, b) => cur!.ph === 'final' ? b[10] - a[10] : b[11] - a[11]), rank = cur.ps.filter(p => p[11] > me[11]).length + 1;
  $('mine').textContent = cur.ph === 'final' ? (me[10] > 0 ? `${me[10]} ${me[10] === 1 ? 'life' : 'lives'} left` : 'Out') : `${me[11]} points, place ${rank}`;
  $('board').replaceChildren(...list.map(p => { const q = pl(p[0]), li = el('li', '', (p[0] === id ? 'me ' : '') + (cur!.ph === 'final' && p[10] <= 0 ? 'out' : '')); const s = el('b', q ? SYMBOLS[q.color] : ''); if (q) s.style.color = li.style.color = COLORS[q.color]; li.append(s, el('span', (q?.name ?? '') + (q && !q.conn ? ' (away)' : '') + (p[9] & F.crown ? ' ♛' : '')), el('b', cur!.ph === 'final' ? '♥'.repeat(Math.max(0, p[10])) : String(p[11]))); return li; }));
  const ov = $('over'), tm = cur.tm, mk = $('mark'); ov.hidden = cur.ov < 0 || body.st !== 0; if (!ov.hidden) { const t = aimPlat(plats, body), core = t?.id === 0 && cur.ov === 0; const line = el('span'), k = el('kbd', keyName(ctl.binds.over)), bar = el('i'); bar.style.width = `${100 * cur.ot / T.overHold}%`; line.append('Press ', k); ov.replaceChildren(el('b', `${OVER_NAME[core ? 'fling' : OVERS[cur.ov]]} the ${t?.name ?? ''}`), line, bar); }
  mk.hidden = !tm || body.st !== 0; if (tm && !mk.hidden) { const q = view.project(tm[0], tm[1] + 1, tm[2]), d = Math.hypot(tm[0] - body.x, tm[2] - body.z); mk.hidden = d < 5; mk.style.left = q.x * 100 + '%'; mk.style.top = q.y * 100 + '%'; mk.textContent = `Override ${Math.round(d)} m`; }
  const ghost = body.st === 2; $('bottom').hidden = ghost; $('ghostbar').hidden = !ghost; $('cross').hidden = ghost;
  if (ghost) $('ghostbar').textContent = follow >= 0 ? `Following ${pl(follow)?.name ?? ''}. ${keyName(ctl.binds.follow)}: next player. Move to fly free.` : `Ghost. ${keyName(ctl.binds.jump)}: up, ${keyName(ctl.binds.shield)}: down, ${keyName(ctl.binds.dash)}: fast, ${keyName(ctl.binds.follow)}: follow.` + (info.cfg.ghosts && cur.ph === 'final' ? ` ${keyName(ctl.binds.attack)}: drop a hazard${body.ghostCd > 0 ? ` in ${Math.ceil(body.ghostCd)} s` : ''}.` : '');
  ABIL.forEach(([, , k, max], i) => { const d = $('abil').children[i] as HTMLElement, v = body[k]; d.classList.toggle('cd', v > 0); (d.firstChild as HTMLElement).style.setProperty('--p', `${100 * (1 - v / max)}%`); });
  const g = $('grip'); (g.querySelector('i') as HTMLElement).style.width = body.grip + '%'; g.querySelector('b')!.textContent = String(Math.round(body.grip)); g.classList.toggle('low', body.grip < 30); if (body.st === 1) flashBig(String(Math.max(1, Math.ceil(cur.rt))), 200); $('net').textContent = solo ? '' : `${Math.round(ping)} ms`;
}
// ---------- Settings ----------
let waitKey: Action | null = null;
function openSettings(on: boolean) { settings = on; $('settings').hidden = !on; $('quit3').hidden = !info || info.phase === 'lobby'; $('kmsg').textContent = ''; waitKey = null; if (on) { ctl.release(); drawKeys(); } else if (info && !['lobby', 'results'].includes(info.phase)) ctl.grab(); hint(); }
function drawKeys() { const used = Object.values(ctl.binds); $('keys').replaceChildren(...ACTIONS.map(([a, n]) => { const d = el('div', n), b = el('button', waitKey === a ? 'Press a key' : keyName(ctl.binds[a])); if (waitKey === a) b.className = 'wait'; else if (used.filter(u => u === ctl.binds[a]).length > 1) b.className = 'dup'; b.onclick = e => { e.stopPropagation(); waitKey = a; drawKeys(); }; d.append(b); return d; })); }
function bind(c: string) { if (!waitKey) return; ctl.binds[waitKey] = c; const clash = ACTIONS.find(([a]) => a !== waitKey && ctl.binds[a] === c); $('kmsg').textContent = clash ? `${keyName(c)} is also used for "${clash[1]}". Change one of them.` : ''; waitKey = null; store.set('binds', ctl.binds); drawKeys(); buildAbil(); }
addEventListener('keydown', e => { if (waitKey) { e.preventDefault(); e.stopPropagation(); if (e.code === 'Escape') { waitKey = null; drawKeys(); } else bind(e.code); return; } if (e.code === 'Escape' && settings) openSettings(false); else if (e.code === 'Escape' && ctl.free) ctl.release(); }, true);
addEventListener('mousedown', e => { if (waitKey) { e.preventDefault(); e.stopPropagation(); bind('M' + e.button); } }, true); addEventListener('contextmenu', e => { if (settings) e.preventDefault(); });
const press = (list: string, v: string) => { for (const b of $(list).querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === v)); };
let autoQ = store.get('quality', '') === ''; function quality(q: Quality, save = true) { view.setQuality(q); press('qual', q); if (save) { store.set('quality', q); autoQ = false; } }

$<HTMLInputElement>('name').value = store.get('name', ''); if (SOLO_ONLY) $('online').hidden = true;
$('create').onclick = () => connect(''); $('joinf').onsubmit = e => { e.preventDefault(); const c = $<HTMLInputElement>('code').value.trim().toUpperCase(); if (c.length === 5) connect(c); else $('msg').textContent = 'A room code has 5 letters.'; }; $('solo').onclick = startSolo; $('set1').onclick = $('set2').onclick = () => openSettings(true); $('closes').onclick = () => openSettings(false);
$('quit').onclick = $('quit2').onclick = $('quit3').onclick = toTitle; $('addbot').onclick = () => post({ t: 'bot', v: 1 }); $('delbot').onclick = () => post({ t: 'bot', v: 0 }); $('ready').onclick = () => post({ t: 'ready', v: !pl(id)?.ready }); $('start').onclick = $('again').onclick = () => post({ t: 'start' }); $('back').onclick = () => post({ t: 'lobby' });
$('len').onclick = e => { const v = (e.target as HTMLElement).dataset.v; if (v) post({ t: 'cfg', v: { ...info!.cfg, len: v } }); }; for (const k of ['events', 'ghosts'] as const) $(k).onchange = () => post({ t: 'cfg', v: { ...info!.cfg, [k]: $<HTMLInputElement>(k).checked } });
$('copy').onclick = async () => { const u = `${location.origin}${location.pathname}?room=${info!.code}`; try { await navigator.clipboard.writeText(u); $('copy').textContent = 'Copied'; } catch { prompt('Copy this link', u); } setTimeout(() => { $('copy').textContent = 'Copy link'; }, 1500); };
$('resetk').onclick = () => { ctl.binds = defaults(); store.set('binds', ctl.binds); $('kmsg').textContent = ''; drawKeys(); buildAbil(); }; $('qual').onclick = e => { const v = (e.target as HTMLElement).dataset.v; if (v) quality(v as Quality); };
const slide = (i: string, v: number, f: (v: number) => void) => { const s = $<HTMLInputElement>(i); s.value = String(v); s.oninput = () => f(+s.value); }; vol.v = store.get('vol', 0.7); vol.m = store.get('mvol', 0.5); slide('sens', ctl.sens, v => { store.set('sens', ctl.sens = v); }); slide('vol', vol.v, v => { store.set('vol', vol.v = v); apply(); }); slide('mvol', vol.m, v => { store.set('mvol', vol.m = v); apply(); });
const wv = $<HTMLInputElement>('wvoice'); wv.checked = voice.on = store.get('voice', true); wv.onchange = () => { store.set('voice', voice.on = wv.checked); if (!wv.checked) hush(); };
const sh = $<HTMLInputElement>('shake'); sh.checked = view.shakeOn = store.get('shake', !matchMedia('(prefers-reduced-motion:reduce)').matches); sh.onchange = () => { store.set('shake', view.shakeOn = sh.checked); }; quality((store.get('quality', '') || 'high') as Quality, false); buildAbil();
document.addEventListener('click', e => { unlock(); if ((e.target as HTMLElement).tagName === 'BUTTON') sfx.ui(1); }); $('c').addEventListener('click', () => { if (info && info.phase !== 'results' && !settings && !ctl.locked && !ctl.free) ctl.grab(); });
let lockWant = false; ctl.onLock = l => { hint(); if (!l && lockWant && info && !['lobby', 'results'].includes(info.phase) && !settings) openSettings(true); lockWant = l; };
addEventListener('resize', () => view.resize()); setInterval(() => { if (!solo && ws) post({ t: 'ping', v: performance.now() }); }, 2000);
if (matchMedia('(hover:none) and (pointer:coarse)').matches) { $('touch').hidden = false; $('touchgo').onclick = () => { $('touch').hidden = true; }; }
const want = SOLO_ONLY ? null : new URLSearchParams(location.search).get('room'); if (want && /^[a-z]{5}$/i.test(want)) { $<HTMLInputElement>('code').value = want.toUpperCase(); if (token.get()?.code === want.toUpperCase()) connect(want.toUpperCase(), true); else { $('create').textContent = `Join room ${want.toUpperCase()}`; $('create').onclick = () => connect($<HTMLInputElement>('code').value.trim().toUpperCase()); $('name').focus(); } }

// ---------- Main loop ----------
function tick() {
  if (mode !== 'room' || !cur) { room?.tick(); if (mode === 'title') demoTick(); return; }
  const c = ctl.read(); if (body.st === 2 && follow >= 0 && (c.mx || c.mz)) { const p = at(follow); follow = -1; void p; }
  const i: Input = { seq: ++seq, mx: c.mx, mz: c.mz, yaw: Math.round(c.yaw * 1e4) / 1e4, b: c.b }; pending.push(i); if (pending.length > 120) pending.shift(); Object.assign(prev, body);
  stepBody(body, i, plats, cur.ph === 'count', env, (a, v) => acted(id, a, v)); outbox.push([i.seq, i.mx, i.mz, i.yaw, i.b]); if (solo || outbox.length >= 2) { post({ t: 'i', a: outbox }); outbox = []; }
  if (body.gr && body.st === 0) { stepD += Math.hypot(body.vx, body.vz) * DT; if (stepD > 2.1) { stepD = 0; sfx.step(1); if (body.grip < 30) sfx.slip(1); } } for (const e of [0, 1, 2, 3] as const) if (ctl.took(('e' + e) as Action)) post({ t: 'emote', v: e });
  if (ctl.took('follow') && body.st === 2) { const alive = cur.ps.filter(p => p[12] === 0 && p[0] !== id).map(p => p[0]); follow = alive.length ? alive[(alive.indexOf(follow) + 1) % alive.length] : -1; } room?.tick();
}
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function replayShown(): { shown: Shown[]; s: Snap; f: number[] } | null {
  if (!replay) return null; let i = hist.findIndex(h => h.k >= replay!.k); if (i < 1) i = 1; const a = hist[i - 1], b = hist[i]; if (!b) return null; const t = Math.min(1, Math.max(0, (replay.k - a.k) / (b.k - a.k || 1)));
  const shown = b.ps.flatMap(q => { const m = pl(q[0]), p = a.ps.find(x => x[0] === q[0]) ?? q; if (!m || q[12] !== 0) return []; const j = Math.hypot(p[1] - q[1], p[3] - q[3]) > 6 ? 1 : t; return [{ id: q[0], x: lerp(p[1], q[1], j), y: lerp(p[2], q[2], j), z: lerp(p[3], q[3], j), vx: q[4], vy: q[5], vz: q[6], yaw: q[7], grip: q[8], flags: q[9], st: q[12], hold: q[13], lives: q[10], name: m.name, kind: m.kind, color: m.color, conn: true, me: false }]; }); const v = shown.find(x => x.id === replay!.id); return { shown, s: b, f: v ? [v.x, v.y, v.z] : [0, 0, 0] };
}
function world(s: Snap | null, aim = -1): World { const L = s ? (s.ph === 'scramble' ? { full: 330, quick: 90 }[info!.cfg.len] : 1) : 1; return { rocks: s?.rk ?? [], term: s?.tm ?? null, own: s?.own ?? [], env: s?.env ?? [0, 0, 1, -99], aim, aimColor: pl(id)?.color ?? 0, mood: !s ? 0 : s.ph === 'scramble' ? 0.75 * (1 - s.tl / L) : s.ph === 'final' || s.ph === 'results' ? 1 : 0, colorOf: i => pl(i)?.color ?? 5 }; }
function remotes(): Shown[] {
  if (!cur || !info) return []; const rk = (performance.now() / 1000 + offset) * TICK - (solo ? 3 : 6); let a = snaps[0], b = snaps[snaps.length - 1]; for (let i = snaps.length - 1; i > 0; i--) if (snaps[i - 1].k <= rk) { a = snaps[i - 1]; b = snaps[i]; break; }
  const k = b.k === a.k ? 1 : Math.min(1.25, Math.max(0, (rk - a.k) / (b.k - a.k))), out: Shown[] = [];
  for (const q of b.ps) { const m = pl(q[0]); if (!m || q[0] === id) continue; const p = a.ps.find(x => x[0] === q[0]) ?? q, jump = Math.hypot(p[1] - q[1], p[2] - q[2], p[3] - q[3]) > 6, t = jump ? 1 : k; const dy = Math.atan2(Math.sin(q[7] - p[7]), Math.cos(q[7] - p[7])); out.push({ id: q[0], x: lerp(p[1], q[1], t), y: lerp(p[2], q[2], t), z: lerp(p[3], q[3], t), vx: q[4], vy: q[5], vz: q[6], yaw: p[7] + dy * t, grip: q[8], flags: q[9], st: q[12], hold: q[13], lives: q[10], name: m.name, kind: m.kind, color: m.color, conn: m.conn, me: false }); }
  return out;
}
let last = performance.now(), acc = 0, slow = 0, frames = 0, fpsT = 0; const G = window as unknown as { chaos?: unknown };
export function frame(dt: number, render = true) {
  acc = Math.min(acc + dt, 0.2); while (acc >= DT) { acc -= DT; tick(); } if (!render) return;
  if (mode === 'title' && demo) { const g = demo; const sh: Shown[] = [...g.players.values()].filter(p => p.b.st === 0).map(p => ({ id: p.id, x: p.b.x, y: p.b.y, z: p.b.z, vx: p.b.vx, vy: p.b.vy, vz: p.b.vz, yaw: p.b.yaw, grip: p.b.grip, st: 9, hold: Math.max(0, p.b.hold), lives: 0, name: '', kind: p.kind, color: p.color, conn: true, me: true, flags: (p.b.gr ? 1 : 0) | (p.b.hold > T.tap ? 2 : 0) | (p.b.shieldT > 0 ? 4 : 0) | (p.b.stun > 0 ? 8 : 0) | (p.b.dashT > 0 ? 128 : 0) }));
    view.frame(dt, sh, g.plats.map(p => [p.st, p.heat, p.st ? p.t : p.ht]), g.plats[0].r, g.meteors.map(m => [m.id, m.x, m.z, m.r, m.t, 0]), { x: 0, y: 0, z: 0, yaw: 0, pitch: 0.3, far: 0, title: true }, { rocks: g.rocks.map(k => [k.id, k.x, k.y, k.z, k.hot > 0 ? 1 : 0]), term: g.term ? [g.term.x, g.term.y, g.term.z, g.term.t, g.term.by, g.term.prog, g.term.kind] : null, own: g.orders.map(o => [o.pl.id, o.by] as [number, number]), env: [0, 0, 1, -99], aim: -1, aimColor: 0, mood: g.phase === 'final' ? 0.8 : 0, colorOf: i => g.players.get(i)?.color ?? 0 }); music(0); whine(0); return; }
  if (replay) { replay.k += dt * TICK * 0.5; replay.a += dt * 0.35; const q = replayShown(); if (!q || replay.k >= replay.end) endReplay(); else { view.frame(dt * 0.5, q.shown, q.s.pl, q.s.cr, q.s.mt, { x: q.f[0], y: q.f[1], z: q.f[2], yaw: 0, pitch: 0.3, far: 0, title: false, orbit: replay.a }, world(q.s)); whine(0); music(0); return; } }
  const k = acc / DT; for (const a of ['x', 'y', 'z'] as const) err[a] *= Math.exp(-dt * 14);
  const shown = remotes(), m = pl(id), title = mode === 'title' || !cur; let far = 0;
  const px = lerp(prev.x, body.x, k) + err.x, py = lerp(prev.y, body.y, k) + err.y, pz = lerp(prev.z, body.z, k) + err.z; const jump = Math.abs(prev.y - body.y) > 5; const me = { x: jump ? body.x : px, y: jump ? body.y : py, z: jump ? body.z : pz };
  if (m && cur) { const s = cur.ps.find(p => p[0] === id); shown.push({ id, ...me, vx: body.vx, vy: body.vy, vz: body.vz, yaw: ctl.yaw, grip: body.grip, st: body.st, hold: Math.max(0, body.hold), lives: 0, name: m.name, kind: m.kind, color: m.color, conn: true, me: true, flags: (body.gr ? 1 : 0) | (body.hold > T.tap ? 2 : 0) | (body.shieldT > 0 ? 4 : 0) | (body.stun > 0 ? 8 : 0) | (body.prot > 0 ? 16 : 0) | (body.dashCd <= 0 ? 32 : 0) | ((s?.[9] ?? 0) & 64) | (body.dashT > 0 ? 128 : 0) }); far = body.stun > 0 ? 1 : body.st === 2 ? 0.6 : 0; }
  let cx = me.x, cy = me.y, cz = me.z; if (body.st === 1 || body.st === 3) { cx = 0; cy = 2; cz = 0; far = 3.5; } if (body.st === 2 && follow >= 0) { const f = shown.find(s => s.id === follow); if (f && f.st === 0) { cx = f.x; cy = f.y; cz = f.z; } else follow = -1; }
  const since = performance.now() / 1000 - snapAt; view.frame(stop > 0 ? dt * 0.08 : dt, shown, cur?.pl ?? plats.map(() => [0, 0, 0]), cur?.cr ?? 9, (cur?.mt ?? []).map(q => [...q.slice(0, 4), Math.max(0, q[4] - Math.min(0.2, since)), q[5]]), { x: cx, y: cy, z: cz, yaw: ctl.yaw, pitch: ctl.pitch, far, title }, world(cur, cur && cur.ov >= 0 && body.st === 0 ? aimPlat(plats, body)?.id ?? -1 : -1)); stop -= dt;
  whine(body.st === 0 && body.hold > T.tap ? body.hold / T.charge : 0); music(!cur || !info ? 0 : cur.ph === 'scramble' ? (cur.tl < 60 ? 2 : 1) : cur.ph === 'final' ? 3 : 0); if (info && info.phase !== 'lobby') hud(dt); else if (bannerT > 0 || sayT > 0) hud(dt);
}
function loop(now: number) {
  requestAnimationFrame(loop); const dt = Math.min(0.2, (now - last) / 1000); last = now; frame(dt); frames++; fpsT += dt;
  if (fpsT >= 1) { const fps = frames / fpsT; frames = 0; fpsT = 0; if (settings) $('fps').textContent = `${Math.round(fps)} frames per second`; if (autoQ && document.hasFocus()) { slow = fps < 48 ? slow + 1 : 0; if (slow >= 4 && view.quality !== 'low') { slow = 0; quality(view.quality === 'high' ? 'medium' : 'low', false); } } }
}
G.chaos = { frame, view, ctl, get body() { return body; }, get cur() { return cur; }, get info() { return info; }, get room() { return room; }, get err() { return err; }, get replay() { return replay; } };
if (!/[?&]manual/.test(location.search)) document.fonts.ready.then(() => requestAnimationFrame(t => { last = t; loop(t); }));
