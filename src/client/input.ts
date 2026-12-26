import { BTN } from '../shared/sim';
export const ACTIONS = [['fwd', 'Move forward', 'KeyW'], ['back', 'Move back', 'KeyS'], ['left', 'Move left', 'KeyA'], ['right', 'Move right', 'KeyD'], ['jump', 'Jump / double jump', 'Space'], ['attack', 'Jab (tap), Charged Pulse (hold)', 'M0'], ['dash', 'Dash', 'ShiftLeft'], ['shield', 'Shield', 'M2'], ['shock', 'Shockwave', 'KeyE'], ['over', 'Use Override', 'KeyQ'], ['follow', 'Ghost: follow a player', 'KeyF'], ['e0', 'Emote 1', 'Digit1'], ['e1', 'Emote 2', 'Digit2'], ['e2', 'Emote 3', 'Digit3'], ['e3', 'Emote 4', 'Digit4']] as const;
export type Action = (typeof ACTIONS)[number][0];
export const defaults = () => Object.fromEntries(ACTIONS.map(a => [a[0], a[2]])) as Record<Action, string>;
export const store = { get<X>(k: string, d: X): X { try { const v = localStorage.getItem('chaos.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k: string, v: unknown) { try { localStorage.setItem('chaos.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
export const keyName = (c: string) => ({ M0: 'Left click', M1: 'Middle click', M2: 'Right click', M3: 'Mouse 4', M4: 'Mouse 5', Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', AltLeft: 'Left Alt', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' } as Record<string, string>)[c] ?? c.replace(/^(Key|Digit)/, '');

export class Controls {
  binds: Record<Action, string> = { ...defaults(), ...store.get('binds', {}) }; down = new Set<string>(); hits = new Set<Action>(); yaw = 0; pitch = 0.36; sens = store.get('sens', 1); locked = false; free = false; active = false; tap = 0;
  onLock: (l: boolean) => void = () => { };
  constructor(public el: HTMLElement) {
    addEventListener('keydown', e => { if (!this.active || (e.target as HTMLElement).tagName === 'INPUT') return; if (Object.values(this.binds).includes(e.code)) e.preventDefault(); if (!e.repeat) this.press(e.code); });
    addEventListener('keyup', e => this.down.delete(e.code)); addEventListener('mousedown', e => { if (this.active && (this.locked || this.free) && e.target === el) this.press('M' + e.button); }); addEventListener('mouseup', e => this.down.delete('M' + e.button));
    el.addEventListener('contextmenu', e => e.preventDefault()); addEventListener('blur', () => this.down.clear());
    addEventListener('mousemove', e => { if (!this.active || !(this.locked || this.free) || document.activeElement?.tagName === 'INPUT') return; const m = 0.0023 * this.sens; this.yaw -= clampMove(e.movementX) * m; this.pitch = Math.min(1.25, Math.max(-0.35, this.pitch + clampMove(e.movementY) * m)); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; this.down.clear(); if (this.locked) this.free = false; this.onLock(this.locked); });
    document.addEventListener('pointerlockerror', () => { this.free = true; this.onLock(true); });
  }
  grab() { (document.activeElement as HTMLElement | null)?.blur?.(); if (!this.el.requestPointerLock) { this.free = true; this.onLock(true); return; } try { const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.((e: Error) => { if (e?.name !== 'AbortError') { this.free = true; this.onLock(true); } }); } catch { this.free = true; this.onLock(true); } }
  release() { this.free = false; this.down.clear(); if (document.pointerLockElement) document.exitPointerLock(); else this.onLock(false); }
  private press(c: string) { this.down.add(c); for (const [a] of ACTIONS) if (this.binds[a] === c) { this.hits.add(a); const b = (BTN as Record<string, number>)[a]; if (b) this.tap |= b; } }
  on(a: Action) { return this.active && this.down.has(this.binds[a]); }
  took(a: Action) { return this.hits.delete(a); }
  /** Quick taps between two steps still count as one press. */
  read() { let b = this.tap; this.tap = 0; for (const a of ['jump', 'attack', 'dash', 'shield', 'shock', 'over'] as const) if (this.on(a)) b |= BTN[a]; return { mx: (this.on('right') ? 1 : 0) - (this.on('left') ? 1 : 0), mz: (this.on('fwd') ? 1 : 0) - (this.on('back') ? 1 : 0), yaw: this.yaw, b }; }
}
const clampMove = (v: number) => Math.abs(v) > 400 ? 0 : v; // some browsers report a huge jump right after locking
