// Everything you see: arena, sky, characters, particles. Knows nothing about rules.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { OVERS, ANCHORS, makeArena, T, type Plat } from '../shared/sim';
import { F } from '../shared/room';

export const COLORS = ['#ffd23f', '#4db8ff', '#a77bff', '#9be34a', '#ff8ad8', '#f4f1e8', '#3f63ff', '#b98b5e'];
export const SYMBOLS = ['▲', '●', '■', '◆', '★', '✚', '⬟', '♣'];
export const KINDS = ['Jugni', 'Bhaari', 'Dr. Phuse', 'CH-41'];
const C = { sky: 0x1b1f3b, teal: 0x2f7f86, cream: 0xe8dcc0, amber: 0xffb347, mint: 0x6bffc8, coral: 0xff4d4d };
export interface Shown {
  id: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; grip: number; flags: number;
  st: number; hold: number; name: string; kind: number; color: number; conn: boolean; lives: number; me: boolean;
}
export interface World { rocks: number[][]; term: number[] | null; own: [number, number][]; env: number[]; aim: number; aimColor: number; mood: number; colorOf: (id: number) => number }
export const OVER_NAME = { drop: 'Drop', fling: 'Fling', burn: 'Burn' } as const;
export type Quality = 'low' | 'medium' | 'high';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
let seed = 7; const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const NOISE = `float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n(p);p=p*2.03+7.1;a*=.5;}return s;}`;

class PlatView {
  hl: THREE.Mesh; kick = 0; g = new THREE.Group(); over: THREE.ShaderMaterial; trim: THREE.MeshStandardMaterial; shown = 1; lastSt = 0;
  constructor(public p: Plat, top: THREE.Texture, side: THREE.Texture) {
    const { g } = this, th = p.th, disc = p.kind === 'disc';
    const topMat = new THREE.MeshStandardMaterial({ map: top, roughness: 0.72, metalness: 0.15 }), sideMat = new THREE.MeshStandardMaterial({ map: side, roughness: 0.6, metalness: 0.35 }), dark = new THREE.MeshStandardMaterial({ color: 0x23304a, roughness: 0.5, metalness: 0.5 });
    this.trim = new THREE.MeshStandardMaterial({ color: C.amber, emissive: C.amber, emissiveIntensity: 1.5, roughness: 0.4 });
    this.over = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, heat: { value: 0 }, live: { value: 0 }, crack: { value: 0 }, size: { value: new THREE.Vector2(disc ? p.r : p.hx, disc ? p.r : p.hz) }, disc: { value: disc ? 1 : 0 } },
      vertexShader: 'varying vec2 q;void main(){q=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: NOISE + `uniform float t,heat,live,crack,disc;uniform vec2 size;varying vec2 q;void main(){
        float e=disc>.5?1.-length(q)/size.x:min(1.-abs(q.x)/size.x,1.-abs(q.y)/size.y);
        float w=fbm(q*.9+vec2(t*.25,-t*.2));vec3 c=vec3(1.,.18,.14);float a=0.;
        a=max(a,smoothstep(0.,.12,heat*1.15-e)*(.45+.25*sin(t*9.)));
        if(live>.5){float v=smoothstep(.42,.62,fbm(q*1.1+w*1.8+t*.15));c=mix(vec3(.62,.03,.02),vec3(1.,.36,.05),v);a=.9+.08*v;}
        float k=abs(fbm(q*.55+3.)-.5);float line=1.-smoothstep(.0,.012+.05*crack,k);a=max(a,line*step(.01,crack));a=max(a,crack*(.18+.16*sin(t*14.)));
        gl_FragColor=vec4(c*(live>.5?1.15:1.1),a);}`,
    });
    if (disc) {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r * 0.86, th, 48, 1, true), sideMat); body.position.y = -th / 2;
      const cap = new THREE.Mesh(new THREE.CircleGeometry(p.r, 48), topMat); cap.rotation.x = -Math.PI / 2;
      const under = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.86, 2.2, 4, 24), dark); under.position.y = -th - 2;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(p.r - 0.04, 0.09, 8, 64), this.trim); ring.rotation.x = Math.PI / 2; ring.position.y = 0.0;
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1, 0.8, 20), new THREE.MeshBasicMaterial({ color: 0x8fe8ff })); eng.position.y = -th - 4.3;
      const o = new THREE.Mesh(new THREE.CircleGeometry(p.r - 0.05, 48), this.over); o.rotation.x = -Math.PI / 2; o.position.y = 0.025;
      g.add(body, cap, under, ring, eng, o); body.castShadow = cap.receiveShadow = body.receiveShadow = true;
    } else {
      const w = p.hx * 2, d = p.hz * 2, bridge = p.name.includes('bridge');
      const body = new THREE.Mesh(new RoundedBoxGeometry(w, th, d, 2, 0.12), sideMat); body.position.y = -th / 2 - 0.02; body.castShadow = body.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.16, d - 0.16), topMat); cap.rotation.x = -Math.PI / 2; cap.position.y = 0.005; cap.receiveShadow = true;
      const uv = cap.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 4, uv.getY(i) * d / 4);
      const long = bridge && p.hx > p.hz, bars: [number, number, number, number][] = bridge ? (long ? [[0, p.hz, w, 0], [0, -p.hz, w, 0]] : [[p.hx, 0, 0, d], [-p.hx, 0, 0, d]]) : [[0, p.hz, w, 0], [0, -p.hz, w, 0], [p.hx, 0, 0, d], [-p.hx, 0, 0, d]];
      for (const [x, z, lx, lz] of bars) { const b = new THREE.Mesh(new THREE.BoxGeometry(lx || 0.13, 0.1, lz || 0.13), this.trim); b.position.set(x * 0.992, -0.03, z * 0.992); g.add(b); }
      if (!bridge) {
        const under = new THREE.Mesh(new THREE.CylinderGeometry(p.hx * 0.75, p.hx * 0.3, 2, 8), dark); under.position.y = -th - 1; g.add(under);
        const eng = new THREE.Mesh(new THREE.CylinderGeometry(p.hx * 0.25, p.hx * 0.18, 0.5, 16), new THREE.MeshBasicMaterial({ color: 0x8fe8ff })); eng.position.y = -th - 2.2; g.add(eng);
        for (const s of [-1, 1]) { const pipe = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, w * 0.6, 4, 10), dark); pipe.rotation.z = Math.PI / 2; pipe.position.set(0, -th - 0.15, s * p.hz * 0.6); g.add(pipe); }
      }
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.1, d - 0.1), this.over); o.rotation.x = -Math.PI / 2; o.position.y = 0.03;
      g.add(body, cap, o);
    }
    this.hl = new THREE.Mesh(disc ? new THREE.CylinderGeometry(p.r + 0.12, p.r + 0.12, 1.5, 48, 1, true) : new THREE.CylinderGeometry(p.hx * Math.SQRT2 + 0.1, p.hx * Math.SQRT2 + 0.1, 1.5, 4, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color() }, t: { value: 0 } }, vertexShader: 'varying vec2 q;void main(){q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform vec3 c;uniform float t;varying vec2 q;void main(){gl_FragColor=vec4(c*1.3,pow(1.-q.y,1.6)*(.65+.2*sin(t*8.))+step(.94,fract(q.y*3.-t*1.4))*.35*(1.-q.y));}' })); if (!disc) this.hl.rotation.y = Math.PI / 4; this.hl.position.y = 0.72; this.hl.visible = false; g.add(this.hl);
    g.position.set(p.x, p.top, p.z);
  }
  mark(color: number, time: number, own: boolean) { this.hl.visible = color >= 0; if (color < 0) return; const u = (this.hl.material as THREE.ShaderMaterial).uniforms; u.c.value.set(COLORS[color]); u.t.value = own ? time * 2.4 : time; if (own) { this.trim.color.set(COLORS[color]); this.trim.emissive.set(COLORS[color]); } }
  update(st: number, heat: number, t: number, time: number, r: number, dt: number) {
    const u = this.over.uniforms; u.t.value = time; u.live.value = heat === 2 ? 1 : 0; u.heat.value = heat === 1 ? 1 - t / T.warn : 0; u.crack.value = st === 1 ? 0.25 + 0.75 * (1 - t / T.warn) : 0;
    const hot = st === 1 || heat > 0 || (this.p.id === 0 && r < 8.9); this.trim.color.setHex(hot ? C.coral : C.amber); this.trim.emissive.setHex(hot ? C.coral : C.amber); this.trim.emissiveIntensity = hot ? 1.8 + Math.sin(time * 14) : 1.5;
    this.shown = st === 2 ? 0 : Math.min(1, this.shown + dt * 2.5); this.g.visible = st !== 2 && r > 0.3;
    const s = this.shown < 1 ? 1 - Math.pow(1 - this.shown, 3) : 1, k = this.p.kind === 'disc' ? r / this.p.r : 1; this.g.scale.set(s * k, s, s * k);
    const sh = st === 1 ? 0.05 + 0.08 * (1 - t / T.warn) : 0; this.kick *= Math.exp(-dt * 6); this.g.position.set(this.p.x + Math.sin(time * 61) * sh, this.p.top + Math.sin(Math.min(1, this.kick) * Math.PI) * 1.1, this.p.z + Math.cos(time * 53) * sh);
  }
}

// ---------- Characters: stand-ins built from shapes, but each with its own silhouette ----------
class Char {
  root = new THREE.Group(); body = new THREE.Group(); legs: THREE.Group[] = []; arms: THREE.Group[] = []; head = new THREE.Group(); extra: THREE.Object3D[] = [];
  shield: THREE.Mesh; charge: THREE.Mesh; dashLight: THREE.Mesh; label: THREE.Sprite; labelTex: THREE.CanvasTexture; labelKey = ''; bubble = ''; bubbleT = 0;
  phase = 0; punch = 0; punchBig = false; lean = new THREE.Vector2(); spin = 0; facing = 0; squash = 0; crown: THREE.Group; mats: THREE.Material[] = [];
  constructor(public kind: number, public color: number) {
    const col = new THREE.Color(COLORS[color]), M = (c: THREE.ColorRepresentation, r = 0.6, m = 0.05, e = 0) => { const x = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, emissive: c, emissiveIntensity: e }); this.mats.push(x); return x; };
    const main = M(col), dark = M(0x2a3350), skin = M([0xb97a4e, 0x8d5a3b, 0xd79b6c, 0xd9d3c4][kind]), metal = M(0xc9ccd4, 0.35, 0.7), cream = M(C.cream), glow = M(0xaef4ff, 0.4, 0, 1.6);
    const add = (p: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; p.add(m); return m; };
    const box = (w: number, h: number, d: number, r = 0.08) => new RoundedBoxGeometry(w, h, d, 3, r), cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 5, 12), sph = (r: number) => new THREE.SphereGeometry(r, 20, 14), cyl = (a: number, b: number, h: number, n = 18) => new THREE.CylinderGeometry(a, b, h, n);
    this.root.add(this.body); const W = [0.24, 0.44, 0.34, 0.33][kind];
    if (kind === 0) add(this.body, cap(0.25, 0.3), main, 0, 0.98); else if (kind === 1) { add(this.body, box(0.95, 0.66, 0.56, 0.2), main, 0, 1.02); add(this.body, box(0.6, 0.2, 0.42), dark, 0, 0.68); }
    else if (kind === 2) { add(this.body, cyl(0.24, 0.5, 0.72, 20), main, 0, 0.95); add(this.body, cyl(0.51, 0.51, 0.06, 20), cream, 0, 0.62); } else { add(this.body, box(0.7, 0.76, 0.52, 0.1), main, 0, 0.98); add(this.body, box(0.46, 0.3, 0.05, 0.03), dark, 0, 1.02, -0.26); add(this.body, sph(0.05), glow, 0.1, 1.05, -0.29); add(this.body, sph(0.05), M(C.amber, 0.4, 0, 1), -0.1, 1.05, -0.29); }
    for (const s of [-1, 1]) {
      const leg = new THREE.Group(); leg.position.set(s * (kind === 1 ? 0.24 : 0.17), 0.62, 0); add(leg, cap(kind === 1 ? 0.13 : 0.1, 0.26), kind === 3 ? metal : dark, 0, -0.24);
      add(leg, box(0.24, 0.2, 0.4, 0.08), kind === 0 && s > 0 ? M(0xffffff, 0.5) : kind === 0 ? dark : cream, 0, -0.51, -0.06); this.body.add(leg); this.legs.push(leg);
      const arm = new THREE.Group(); arm.position.set(s * (W + 0.14), 1.2, 0); add(arm, cap(0.09, 0.26), kind === 3 ? metal : main, 0, -0.2);
      if (s > 0) { add(arm, cyl(0.17, 0.2, 0.34), metal, 0, -0.5); add(arm, new THREE.TorusGeometry(0.17, 0.04, 8, 20), glow, 0, -0.68, 0, Math.PI / 2); } else add(arm, sph(0.13), skin, 0, -0.45);
      this.body.add(arm); this.arms.push(arm);
    }
    this.head.position.set(0, kind === 1 ? 1.5 : 1.48, 0); this.body.add(this.head); const eye = M(0x141726, 0.3);
    if (kind === 3) {
      add(this.head, cyl(0.2, 0.33, 0.42), metal, 0, 0.16); add(this.head, sph(0.2), metal, 0, 0.36); add(this.head, sph(0.06), dark, 0, 0.58); add(this.head, cyl(0.045, 0.08, 0.34, 10), metal, 0, 0.2, -0.38, -0.9); add(this.head, new THREE.TorusGeometry(0.17, 0.035, 8, 18, Math.PI), dark, 0, 0.2, 0.3, 0, Math.PI / 2, -Math.PI / 2);
      for (const s of [-1, 1]) add(this.head, sph(0.05), glow, s * 0.13, 0.16, -0.26); add(this.arms[0], box(0.06, 0.34, 0.3, 0.02), cream, -0.1, -0.35);
    } else {
      add(this.head, sph(kind === 1 ? 0.24 : 0.28), skin, 0, 0.18); for (const s of [-1, 1]) add(this.head, sph(0.04), eye, s * 0.1, 0.2, kind === 1 ? -0.215 : -0.255);
      if (kind === 0) { add(this.head, sph(0.295), dark, 0, 0.24, 0.05); add(this.head, cap(0.09, 0.16), dark, 0, 0.42, 0.24, 0.9); add(this.body, new THREE.TorusGeometry(0.22, 0.1, 10, 20), M(0xffffff).clone(), 0, 1.4, 0, Math.PI / 2); for (let i = 0; i < 6; i++) this.extra.push(add(this.root, box(0.32 - i * 0.02, 0.05, 0.38, 0.02), i % 2 ? main : cream, 0, 1.4, 0.3 + i * 0.26)); }
      if (kind === 1) { add(this.head, box(0.44, 0.14, 0.44, 0.06), cream, 0, 0.36); add(this.head, box(0.34, 0.16, 0.12, 0.05), dark, 0, 0.04, -0.17); for (const s of [-1, 1]) add(this.head, new THREE.TorusGeometry(0.06, 0.014, 6, 14), metal, s * 0.09, 0.2, -0.24); const a = add(this.body, box(0.16, 1.0, 0.16, 0.04), M(C.amber, 0.5, 0.3), 0.22, 1.5, 0.4, 0.3); add(a, box(0.14, 0.7, 0.14, 0.04), metal, 0, 0.62, -0.26, -1.1); add(a, new THREE.TorusGeometry(0.12, 0.04, 8, 14, 4.4), dark, 0, 0.66, -0.68); }
      if (kind === 2) { add(this.head, new THREE.ConeGeometry(0.4, 0.34, 20), main, 0, 0.42); for (const s of [-1, 1]) { add(this.head, cyl(0.13, 0.13, 0.08), metal, s * 0.13, 0.2, -0.25, Math.PI / 2); add(this.head, cyl(0.1, 0.1, 0.09), glow, s * 0.13, 0.2, -0.26, Math.PI / 2); } add(this.body, cyl(0.03, 0.03, 1.5, 8), metal, -0.12, 1.4, 0.44, 0.15, 0, 0.35); add(this.body, new THREE.ConeGeometry(0.17, 0.8, 8), dark, -0.24, 1.72, 0.48, 0.15, 0, 0.35); add(this.body, sph(0.07), glow, -0.42, 2.2, 0.55); }
    }
    this.dashLight = add(this.body, sph(0.07), M(0xffffff, 0.4, 0, 2), 0, 1.12, W * 0.6 + 0.16);
    this.shield = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 2), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.28, wireframe: false, depthWrite: false, side: THREE.DoubleSide })); this.shield.position.y = 0.95; this.shield.add(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.26, 1)), new THREE.LineBasicMaterial({ color: 0xd8f8ff, transparent: true, opacity: 0.7 }))); this.root.add(this.shield);
    this.charge = new THREE.Mesh(sph(0.2), new THREE.MeshBasicMaterial({ color: 0xaef4ff, transparent: true, opacity: 0.9 })); this.root.add(this.charge);
    this.crown = new THREE.Group(); const gold = M(0xffd23f, 0.3, 0.7, 0.35); add(this.crown, cyl(0.2, 0.18, 0.1, 12), gold); for (let i = 0; i < 5; i++) add(this.crown, new THREE.ConeGeometry(0.06, 0.18, 6), gold, Math.cos(i * 1.257) * 0.17, 0.12, Math.sin(i * 1.257) * 0.17); this.crown.position.y = 0.62; this.head.add(this.crown);
    const c = document.createElement('canvas'); c.width = 320; c.height = 112; this.labelTex = new THREE.CanvasTexture(c); this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTex, transparent: true, depthWrite: false })); this.label.scale.set(2.3, 0.8, 1); this.root.add(this.label);
  }
  drawLabel(s: Shown) {
    const g10 = Math.round(s.grip / 4), key = [s.name, g10, s.me, this.bubble, s.lives, s.st].join('|'); if (key === this.labelKey) return; this.labelKey = key;
    const c = this.labelTex.image as HTMLCanvasElement, g = c.getContext('2d')!; g.clearRect(0, 0, 320, 112); g.textAlign = 'center'; g.lineJoin = 'round';
    if (this.bubble) { g.fillStyle = '#e8dcc0'; g.beginPath(); g.roundRect(70, 2, 180, 40, 10); g.fill(); g.fillStyle = '#1b1f3b'; g.font = '800 26px "Barlow Condensed",sans-serif'; g.fillText(this.bubble, 160, 31); }
    if (!s.me) {
      g.font = '800 32px "Barlow Condensed",sans-serif'; g.lineWidth = 7; g.strokeStyle = '#141830'; const t = `${SYMBOLS[s.color]} ${s.name}`; g.strokeText(t, 160, 76, 310); g.fillStyle = COLORS[s.color]; g.fillText(t, 160, 76, 310);
      if (s.st === 0) { g.fillStyle = '#141830'; g.fillRect(78, 88, 164, 16); g.fillStyle = s.grip > 30 ? '#6bffc8' : '#ffffff'; g.fillRect(81, 91, 158 * s.grip / 100, 10); }
    }
    this.labelTex.needsUpdate = true;
  }
  update(s: Shown, dt: number, time: number) {
    const ghost = s.st === 2, gone = s.st === 1 || s.st === 3; this.root.visible = !gone; if (gone) return;
    this.root.position.set(s.x, s.y, s.z); const sp = Math.hypot(s.vx, s.vz), fl = s.flags, air = !(fl & F.ground) && !ghost, stun = !!(fl & F.stun);
    this.punch = Math.max(0, this.punch - dt * (this.punchBig ? 2.6 : 4.5));
    const aim = !!(fl & F.charge) || this.punch > 0, want = aim || sp < 0.6 ? (aim || s.me ? s.yaw : this.facing) : Math.atan2(-s.vx, -s.vz); let d = want - this.facing; d = Math.atan2(Math.sin(d), Math.cos(d)); this.facing += d * Math.min(1, dt * (aim ? 26 : 14)); this.root.rotation.y = this.facing;
    this.phase += sp * dt * 1.9; const run = Math.min(1, sp / 6) * (air ? 0.25 : 1), sw = Math.sin(this.phase) * run, k = Math.min(1, dt * 16);
    const set = (o: THREE.Object3D, x: number, z = 0) => { o.rotation.x += (x - o.rotation.x) * k; o.rotation.z += (z - o.rotation.z) * k; };
    set(this.legs[0], air ? 0.5 : sw * 0.95); set(this.legs[1], air ? -0.45 : -sw * 0.95);
    const idle = Math.sin(time * 2.2 + s.id) * 0.05; set(this.arms[0], air ? -0.6 : -sw * 0.8 + idle, air ? -0.9 : -0.12);
    if (fl & F.charge) set(this.arms[1], 1.0 + s.hold * 0.5, 0.15); else if (this.punch > 0) { this.arms[1].rotation.x = 1.62; this.arms[1].rotation.z = 0; } else set(this.arms[1], air ? -0.6 : sw * 0.8 - idle, air ? 0.9 : 0.12);
    this.squash += (0 - this.squash) * Math.min(1, dt * 11); this.body.scale.set(1 + this.squash * 0.5, 1 - this.squash, 1 + this.squash * 0.5);
    this.spin = stun ? this.spin + dt * 11 : this.spin * Math.max(0, 1 - dt * 12); if (!stun && Math.abs(this.spin) > 0.01) this.spin = Math.atan2(Math.sin(this.spin), Math.cos(this.spin));
    this.body.position.y = Math.abs(Math.sin(this.phase)) * 0.07 * run + (ghost ? Math.sin(time * 2 + s.id) * 0.15 : 0); const lean = fl & F.dashing ? -0.75 : -run * 0.2;
    this.body.rotation.x += ((stun ? this.spin * 0.4 : lean) - this.body.rotation.x) * Math.min(1, dt * 14); this.body.rotation.z = stun ? Math.sin(this.spin) * 0.6 : 0;
    this.shield.visible = !!(fl & F.shield); this.shield.rotation.y = time * 1.5; const ch = fl & F.charge ? s.hold / T.charge : 0; this.charge.visible = ch > 0; this.charge.position.set(0.42, 1.15, -0.75); this.charge.scale.setScalar(0.4 + ch * 1.1 + (ch >= 1 ? Math.sin(time * 40) * 0.2 : 0));
    this.dashLight.visible = !!(fl & F.dash) && !ghost; this.crown.visible = !!(fl & F.crown); this.crown.rotation.z = Math.sin(time * 5) * 0.12;
    const fade = ghost ? 0.28 : fl & F.prot ? 0.55 + 0.25 * Math.sin(time * 14) : 1; for (const m of this.mats) { m.transparent = fade < 1; m.opacity = fade; m.depthWrite = !ghost; }
    if (this.kind === 0) { const back = Math.min(1, 0.25 + sp / 8); this.extra.forEach((e, i) => { const w = Math.sin(time * 9 - i * 0.8) * 0.06 * (i + 1) * 0.6; e.position.set(w, 1.4 - (1 - back) * i * 0.17 + (air ? i * 0.05 * -Math.sign(s.vy) : 0), 0.26 + i * 0.26 * back); e.rotation.x = (1 - back) * -1; }); }
    if (this.bubbleT > 0 && (this.bubbleT -= dt) <= 0) this.bubble = '';
    this.label.position.y = 2.62; this.drawLabel(s);
  }
  dispose() { this.root.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); }); this.mats.forEach(m => m.dispose()); this.labelTex.dispose(); this.root.removeFromParent(); }
}

const PMAX = 1400;
class Particles {
  pos = new Float32Array(PMAX * 3); col = new Float32Array(PMAX * 4); size = new Float32Array(PMAX); v = new Float32Array(PMAX * 3); life = new Float32Array(PMAX); max = new Float32Array(PMAX); grav = new Float32Array(PMAX); s0 = new Float32Array(PMAX); i = 0; pts: THREE.Points; geo = new THREE.BufferGeometry(); c = new THREE.Color();
  constructor(scene: THREE.Scene) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); this.geo.setAttribute('col', new THREE.BufferAttribute(this.col, 4)); this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.pts = new THREE.Points(this.geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { px: { value: 500 } }, vertexShader: 'attribute vec4 col;attribute float size;uniform float px;varying vec4 c;void main(){c=col;vec4 m=modelViewMatrix*vec4(position,1.);gl_PointSize=min(70.,size*px/-m.z);gl_Position=projectionMatrix*m;}', fragmentShader: 'varying vec4 c;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;gl_FragColor=vec4(c.rgb,c.a*.7*(1.-d)*(1.-d)*1.4);}' }));
    this.pts.frustumCulled = false; scene.add(this.pts);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.ColorRepresentation, size: number, life: number, grav = 0) { const i = this.i = (this.i + 1) % PMAX; this.pos.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.c.set(color); this.col.set([this.c.r, this.c.g, this.c.b, 1], i * 4); this.s0[i] = size; this.life[i] = this.max[i] = life; this.grav[i] = grav; }
  update(dt: number) { for (let i = 0; i < PMAX; i++) { if (this.life[i] <= 0) { this.size[i] = 0; continue; } this.life[i] -= dt; const k = Math.max(0, this.life[i] / this.max[i]), j = i * 3; this.v[j + 1] -= this.grav[i] * dt; for (let a = 0; a < 3; a++) this.pos[j + a] += this.v[j + a] * dt; this.col[i * 4 + 3] = k; this.size[i] = this.s0[i] * (0.4 + 0.6 * k); } for (const a of ['position', 'col', 'size']) this.geo.attributes[a].needsUpdate = true; }
}

export class View {
  r: THREE.WebGLRenderer; scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(66, 1, 0.1, 500); comp: EffectComposer; bloom: UnrealBloomPass; quality: Quality = 'high';
  plats: PlatView[]; chars = new Map<number, Char>(); parts: Particles; time = 0; shake = 0; shakeOn = true; sun: THREE.DirectionalLight; sky: THREE.ShaderMaterial; sea: THREE.ShaderMaterial; flash = 0; nextFlash = 4; storm: THREE.PointLight;
  rings: { m: THREE.Mesh; t: number; life: number; to: number }[] = []; chunks: { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; t: number }[] = []; met = new Map<number, { g: THREE.Group; fill: THREE.Mesh; rock: THREE.Mesh; t: number }>(); pads: THREE.Group[] = []; chunkGeo = new THREE.BoxGeometry(1, 1, 1); chunkMat = new THREE.MeshStandardMaterial({ color: C.teal, roughness: 0.7 });
  rockM = new Map<number, { m: THREE.Group; x: number; z: number; y: number }>(); termG!: THREE.Group; termRing!: THREE.Mesh; termProg = -1; termLab!: THREE.CanvasTexture; termKind = -1; rain!: THREE.LineSegments; mood = 0; roll = 0; nod = 0; sunA = new THREE.Color(0xffc27a); sunB = new THREE.Color(0x8fc4d8); fogA = new THREE.Color(0x2b2850); fogB = new THREE.Color(0x14313c); sea3!: THREE.Mesh; rockGeo = new THREE.IcosahedronGeometry(0.62, 1); rockMat = new THREE.MeshStandardMaterial({ color: 0x4d3f46, roughness: 0.9, flatShading: true, emissive: 0xffa040, emissiveIntensity: 0.12 }); hotMat = new THREE.MeshStandardMaterial({ color: 0x6b3a30, flatShading: true, emissive: 0xff4a2a, emissiveIntensity: 1.6 });
  skip = false; camPos = new THREE.Vector3(0, 14, 26); camLook = new THREE.Vector3(); dist = 6.4;
  constructor(canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.12;
    const s = this.scene; s.fog = new THREE.Fog(0x2b2850, 60, 210);
    s.add(new THREE.HemisphereLight(0x9fb4ff, 0x4a3b66, 1.5)); this.sun = new THREE.DirectionalLight(0xffc27a, 3.4); this.sun.position.set(-26, 34, 18); this.sun.castShadow = true; const sc = this.sun.shadow.camera; sc.left = sc.bottom = -38; sc.right = sc.top = 38; sc.near = 5; sc.far = 100; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.03; s.add(this.sun);
    const rim = new THREE.DirectionalLight(0x6fb8ff, 1.6); rim.position.set(24, 8, -26); s.add(rim); this.storm = new THREE.PointLight(0xa9c8ff, 0, 160, 1); this.storm.position.set(0, -22, 0); s.add(this.storm);
    this.sky = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { t: { value: 0 }, f: { value: 0 }, m: { value: 0 } }, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: NOISE + `uniform float t,f,m;varying vec3 d;void main(){vec3 n=normalize(d);float h=n.y;float a=dot(normalize(n.xz),normalize(vec2(-.8,.55)));vec3 top=vec3(.006,.008,.03),mid=vec3(.026,.027,.09),low=mix(vec3(.07,.05,.15),vec3(.95,.3,.09),smoothstep(.1,1.,a));vec3 c=mix(low,mid,smoothstep(-.02,.24,h));c=mix(c,top,smoothstep(.2,.75,h));vec2 q=n.xz/(abs(h)+.22);float cl=smoothstep(.48,.8,fbm(q*1.5+t*.012));c=mix(c,mix(vec3(.018,.019,.055),vec3(.6,.2,.12),smoothstep(.2,1.,a)*.8),cl*.75*smoothstep(0.,.12,h));vec3 sc=mix(vec3(.03,.13,.16),vec3(.004,.014,.024),smoothstep(-.05,.5,h));float an=atan(n.z,n.x),rr=length(n.xz)/max(h,.02);float sw=fbm(vec2(an*1.6+log(rr+.05)*2.4-t*.12,log(rr+.05)*2.+t*.05));sc+=vec3(.05,.17,.19)*smoothstep(.45,.85,sw)*smoothstep(0.,.2,h);sc+=vec3(.5,.85,.9)*exp(-rr*rr*9.)*step(0.,h)*.8;c=mix(c,sc,m);float st=(1.-m)*step(.9975,h>0.?fract(sin(dot(floor(n*190.),vec3(12.9,78.2,37.7)))*43758.5):0.);c+=st*(1.-cl)*smoothstep(.25,.6,h)*.8;c+=f*vec3(.12,.14,.24);gl_FragColor=vec4(c,1.);}` });
    s.add(new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), this.sky));
    this.sea = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { m: { value: 0 }, t: { value: 0 }, f: { value: 0 }, fp: { value: new THREE.Vector2() } }, vertexShader: 'varying vec2 q;void main(){q=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: NOISE + `uniform float t,f,m;uniform vec2 fp;varying vec2 q;void main(){float r=length(q);float a=atan(q.y,q.x)+t*.02+60./(r+30.);vec2 p=vec2(cos(a),sin(a))*r*.035;float c=fbm(p+fbm(p*1.7+t*.03)*1.3);vec3 k=mix(vec3(.014,.015,.05),vec3(.15,.13,.29),smoothstep(.3,.8,c));k=mix(k,mix(vec3(.004,.022,.03),vec3(.07,.24,.27),smoothstep(.3,.8,c)),m);k+=vec3(.6,.72,1.)*f*exp(-length(q-fp)*.045)*(.4+c);k=mix(k,mix(vec3(.07,.055,.15),vec3(.02,.09,.11),m),smoothstep(90.,230.,r));gl_FragColor=vec4(k,1.-smoothstep(230.,300.,r));}` });
    const sea = new THREE.Mesh(new THREE.CircleGeometry(300, 48), this.sea); sea.rotation.x = -Math.PI / 2; sea.position.y = -30; s.add(sea); this.sea3 = sea;
    const rp = new Float32Array(700 * 6); for (let i = 0; i < 700; i++) { const x = (rand() - 0.5) * 60, y = rand() * 34, z = (rand() - 0.5) * 60; rp.set([x, y, z, x + 0.12, y + 1.1, z + 0.05], i * 6); } const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0x9fd0dc, transparent: true, opacity: 0, depthWrite: false })); this.rain.frustumCulled = false; s.add(this.rain);
    this.termG = new THREE.Group(); { const w = 0xfff3c4, basic = (o: number) => new THREE.MeshBasicMaterial({ color: w, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide }), flat = (m: THREE.Mesh, y: number) => { m.rotation.x = -Math.PI / 2; m.position.y = y; this.termG.add(m); return m; };
      flat(new THREE.Mesh(new THREE.RingGeometry(T.termR - 0.14, T.termR, 40), basic(1)), 0.07); flat(new THREE.Mesh(new THREE.CircleGeometry(T.termR, 40), basic(0.18)), 0.06); this.termRing = flat(new THREE.Mesh(new THREE.RingGeometry(0.01, 0.02, 3), basic(0.95)), 0.09);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 26, 20, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying float y;void main(){y=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float y;void main(){gl_FragColor=vec4(1.,.93,.7,pow(1.-y,2.4)*.2);}' })); beam.position.y = 13; this.termG.add(beam);
      const con = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.16, 0.5, 2, 0.05), new THREE.MeshStandardMaterial({ color: C.cream, roughness: 0.5 })); con.position.y = 0.12; con.castShadow = true; this.termG.add(con);
      const c = document.createElement('canvas'); c.width = 256; c.height = 128; this.termLab = new THREE.CanvasTexture(c); this.termLab.colorSpace = THREE.SRGBColorSpace; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.termLab, transparent: true, depthWrite: false, depthTest: false })); sp.renderOrder = 9; sp.scale.set(2.6, 1.3, 1); sp.position.y = 2.9; this.termG.add(sp); } this.termG.visible = false; s.add(this.termG);
    const top = canvasTex(512, 512, g => {
      g.fillStyle = '#3b8b91'; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const v = rand(); g.fillStyle = v < 0.16 ? '#e0d3b4' : v < 0.45 ? '#34808a' : v < 0.6 ? '#43969b' : '#3b8b91'; g.fillRect(i * 128 + 3, j * 128 + 3, 122, 122); g.fillStyle = 'rgba(15,30,50,.55)'; for (const [a, b] of [[14, 14], [114, 14], [14, 114], [114, 114]]) { g.beginPath(); g.arc(i * 128 + a, j * 128 + b, 3.4, 0, 7); g.fill(); } }
      g.strokeStyle = 'rgba(18,34,54,.7)'; g.lineWidth = 5; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 512); g.moveTo(0, i * 128); g.lineTo(512, i * 128); g.stroke(); }
      for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${rand() < 0.5 ? '235,230,210' : '15,28,45'},${0.05 + rand() * 0.14})`; g.fillRect(rand() * 512, rand() * 512, 2 + rand() * 34, 1 + rand() * 3); }
    });
    const side = canvasTex(256, 128, g => { g.fillStyle = '#28616b'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#e8dcc0'; g.fillRect(0, 0, 256, 26); g.fillStyle = '#26314e'; for (let i = -1; i < 9; i++) { g.beginPath(); g.moveTo(i * 32, 26); g.lineTo(i * 32 + 16, 26); g.lineTo(i * 32 + 32, 0); g.lineTo(i * 32 + 16, 0); g.fill(); } g.fillStyle = 'rgba(12,22,40,.45)'; for (let i = 0; i < 4; i++) g.fillRect(i * 64 + 6, 52, 50, 50); });
    const coreTop = canvasTex(1024, 1024, g => {
      g.fillStyle = '#2f7f86'; g.fillRect(0, 0, 1024, 1024); g.translate(512, 512); const ring = (r: number, w: number, c: string) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); };
      for (let i = 0; i < 24; i++) { g.fillStyle = i % 2 ? '#38898f' : '#2f7a82'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 470, i * Math.PI / 12, (i + 1) * Math.PI / 12); g.fill(); } g.strokeStyle = 'rgba(15,30,50,.6)'; g.lineWidth = 5; for (let i = 0; i < 24; i++) { g.beginPath(); g.moveTo(Math.cos(i * Math.PI / 12) * 190, Math.sin(i * Math.PI / 12) * 190); g.lineTo(Math.cos(i * Math.PI / 12) * 505, Math.sin(i * Math.PI / 12) * 505); g.stroke(); }
      ring(490, 34, '#e8dcc0'); g.setLineDash([42, 42]); ring(490, 34, '#26314e'); g.setLineDash([]); ring(338, 8, 'rgba(15,30,50,.6)'); g.fillStyle = '#e8dcc0'; g.beginPath(); g.arc(0, 0, 192, 0, 7); g.fill(); ring(192, 12, '#26314e'); g.fillStyle = '#26314e'; g.font = '92px "Saira Stencil One",Impact,sans-serif'; g.textAlign = 'center'; for (let i = 0; i < 4; i++) { g.save(); g.rotate(i * Math.PI / 2); g.fillText('ZERO', 0, 442); g.restore(); }
      for (let i = 0; i < 420; i++) { g.fillStyle = `rgba(${rand() < 0.5 ? '235,230,210' : '15,28,45'},${0.05 + rand() * 0.12})`; g.fillRect(rand() * 1024 - 512, rand() * 1024 - 512, 3 + rand() * 50, 1 + rand() * 4); }
    }, false);
    this.plats = makeArena().map(p => { const v = new PlatView(p, p.kind === 'disc' ? coreTop : top, side); s.add(v.g); return v; });
    ANCHORS.forEach((a, i) => { const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: C.mint, transparent: true, opacity: 0.95 }); const t = new THREE.Mesh(new THREE.TorusGeometry(T.anchorR, 0.08, 8, 40), m); t.rotation.x = Math.PI / 2; const d = new THREE.Mesh(new THREE.CircleGeometry(T.anchorR, 32), new THREE.MeshBasicMaterial({ color: C.mint, transparent: true, opacity: 0.22, depthWrite: false })); d.rotation.x = -Math.PI / 2; const b = new THREE.Mesh(new THREE.CylinderGeometry(T.anchorR, T.anchorR, 3.4, 32, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying float y;void main(){y=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float y;void main(){gl_FragColor=vec4(.42,1.,.78,pow(1.-y,2.)*.32);}' })); b.position.y = 1.7; g.add(t, d, b); g.position.set(a.x, 0.05, a.z); g.userData.plat = i; s.add(g); this.pads.push(g); });
    // far-off station ruins
    const ruin = new THREE.MeshStandardMaterial({ color: 0x2b2f55, roughness: 1 }), lamp = new THREE.MeshBasicMaterial({ color: C.amber });
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2 + rand() * 0.3, r = 85 + rand() * 65, h = 14 + rand() * 34, w = 5 + rand() * 9, m = new THREE.Group(), y = -26 + rand() * 24; const t = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.55, w * 0.75, h, 8), ruin), d = new THREE.Mesh(new THREE.CylinderGeometry(w * 1.5, w * 1.1, 2.4, 10), ruin), an = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.4, h * 0.6, 5), ruin); d.position.y = h * (0.1 + rand() * 0.35); an.position.y = h * 0.8; m.add(t, d, an); for (let k = 0; k < 5; k++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.5), lamp), q = rand() * 7; l.position.set(Math.cos(q) * w * 0.66, (rand() - 0.4) * h * 0.7, Math.sin(q) * w * 0.66); m.add(l); } m.position.set(Math.cos(a) * r, y, Math.sin(a) * r); m.rotation.set((rand() - 0.5) * 0.24, 0, (rand() - 0.5) * 0.24); s.add(m); }
    this.parts = new Particles(s);
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }); this.comp = new EffectComposer(this.r, rt); this.comp.addPass(new RenderPass(s, this.cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.26, 0.5, 0.95); this.comp.addPass(this.bloom); this.comp.addPass(new OutputPass());
    this.resize();
  }
  setQuality(q: Quality) { this.quality = q; this.sun.shadow.mapSize.setScalar(q === 'low' ? 1024 : 2048); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.resize(); }
  resize() { const w = innerWidth, h = innerHeight, pr = this.quality === 'low' ? Math.min(0.75, devicePixelRatio) : Math.min(this.quality === 'high' ? 1.5 : 1, devicePixelRatio); this.r.setPixelRatio(pr); this.r.setSize(w, h, false); this.comp.setPixelRatio(pr); this.comp.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); (this.parts.pts.material as THREE.ShaderMaterial).uniforms.px.value = h * pr * 0.75; }
  char(id: number) { return this.chars.get(id); }
  ring(x: number, y: number, z: number, color: number, to: number, life = 0.4, flat = true) { const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.set(x, y, z); if (flat) m.rotation.x = -Math.PI / 2; else m.lookAt(this.cam.position); this.scene.add(m); this.rings.push({ m, t: 0, life, to }); }
  burst(x: number, y: number, z: number, n: number, color: THREE.ColorRepresentation, sp: number, size = 0.35, life = 0.5, dx = 0, dy = 0, dz = 0, grav = 9) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, u = Math.random() * 2 - 1, q = Math.sqrt(1 - u * u), v = sp * (0.4 + Math.random() * 0.6); this.parts.emit(x, y, z, Math.cos(a) * q * v + dx, u * v + dy, Math.sin(a) * q * v + dz, color, size * (0.6 + Math.random() * 0.7), life * (0.6 + Math.random() * 0.6), grav); } }
  debris(p: Plat) { const n = p.kind === 'disc' ? 22 : 14; for (let i = 0; i < n; i++) this.chunk(p.x + (Math.random() * 2 - 1) * (p.hx || p.r * 0.7), p.top - 0.5, p.z + (Math.random() * 2 - 1) * (p.hz || p.r * 0.7), 1 + Math.random() * 1.9); this.burst(p.x, p.top, p.z, 40, 0xcfc4b0, 6, 0.9, 1, 0, 2, 0, 4); }
  chunk(x: number, y: number, z: number, s: number) { if (this.chunks.length > 90) return; const m = new THREE.Mesh(this.chunkGeo, this.chunkMat); m.position.set(x, y, z); m.scale.set(s, 0.6 + Math.random() * 0.6, s * (0.6 + Math.random() * 0.6)); this.scene.add(m); this.chunks.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4), w: new THREE.Vector3(Math.random() * 3, Math.random() * 3, Math.random() * 3), t: 0 }); }

  frame(dt: number, shown: Shown[], plats: number[][], coreR: number, meteors: number[][], cam: { x: number; y: number; z: number; yaw: number; pitch: number; far: number; title: boolean; orbit?: number }, w: World) {
    this.time += dt; const t = this.time; this.sky.uniforms.t.value = this.sea.uniforms.t.value = t;
    if ((this.nextFlash -= dt) <= 0) { this.nextFlash = 3 + Math.random() * 8; this.flash = 1; const a = Math.random() * 6.28; this.sea.uniforms.fp.value.set(Math.cos(a) * 60, Math.sin(a) * 60); this.storm.position.set(Math.cos(a) * 40, -20, -Math.sin(a) * 40); } this.flash *= Math.exp(-dt * 5); const f = this.flash * (0.6 + 0.4 * Math.sin(t * 50)); this.sky.uniforms.f.value = f; this.sea.uniforms.f.value = f * 1.6; this.storm.intensity = f * 420;
    this.plats.forEach((p, i) => { const q = plats[i]; if (q) p.update(q[0], q[1], q[2], t, i === 0 ? coreR : 1, dt); });
    const owned = new Map(w.own); this.plats.forEach((p, i) => { const o = owned.get(i); p.mark(o !== undefined ? w.colorOf(o) : w.aim === i ? w.aimColor : -1, t, o !== undefined); });
    this.living(dt, w, cam); this.pads.forEach((g, i) => { g.visible = this.plats[[0, 1, 2][i]].g.visible && (i > 0 || coreR > 2); g.children[2].scale.y = 1 + Math.sin(t * 2 + i) * 0.12; });
    const seen = new Set<number>(); for (const s of shown) { seen.add(s.id); let c = this.chars.get(s.id); if (!c || c.kind !== s.kind || c.color !== s.color) { c?.dispose(); c = new Char(s.kind, s.color); c.facing = s.yaw; this.chars.set(s.id, c); this.scene.add(c.root); } c.update(s, dt, t); if (s.flags & F.dashing || (s.flags & F.stun && Math.hypot(s.vx, s.vy, s.vz) > 9)) this.parts.emit(s.x, s.y + 0.6 + Math.random() * 0.8, s.z, 0, 0, 0, COLORS[s.color], 0.7, 0.35); if (s.kind === 3 && s.st === 0 && Math.random() < 0.05 + (100 - s.grip) / 260) this.parts.emit(s.x, s.y + 2.1, s.z, (Math.random() - 0.5) * 0.4, 1.4, (Math.random() - 0.5) * 0.4, 0x8a93a8, 0.4, 0.9, -0.5); }
    for (const [id, c] of this.chars) if (!seen.has(id)) { c.dispose(); this.chars.delete(id); }
    const mids = new Set<number>(); for (const [id, x, z, r, mt, ghost] of meteors) {
      mids.add(id); let m = this.met.get(id); const y = (this.groundY(x, z, plats, coreR) ?? 0) + 0.06;
      if (!m) { const g = new THREE.Group(), mat = (o: number) => new THREE.MeshBasicMaterial({ color: C.coral, transparent: true, opacity: o, depthWrite: false }); const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.16, r, 40), mat(1)), fill = new THREE.Mesh(new THREE.CircleGeometry(r, 40), mat(0.45)); ring.rotation.x = fill.rotation.x = -Math.PI / 2; ring.position.y = 0.01; const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(ghost ? 0.4 : 0.9, 0), new THREE.MeshStandardMaterial({ color: 0x5a3b3b, emissive: 0xff5a2a, emissiveIntensity: 1.2, flatShading: true })); g.add(ring, fill, rock); g.position.set(x, y, z); this.scene.add(g); m = { g, fill, rock, t: mt }; this.met.set(id, m); }
      const total = ghost ? 1.5 : T.warn + 1.5; m.fill.scale.setScalar(Math.max(0.02, 1 - mt / total)); const h = mt * 42; m.rock.visible = mt < 1.3; m.rock.position.set(h * 0.3, h, h * 0.18); m.rock.rotation.set(t * 5, t * 4, 0); if (m.rock.visible) this.parts.emit(x + h * 0.3, y + h, z + h * 0.18, 0, 4, 0, 0xff8a3a, ghost ? 0.7 : 1.6, 0.4);
    }
    for (const [id, m] of this.met) if (!mids.has(id)) { m.g.removeFromParent(); m.g.traverse(o => { const q = o as THREE.Mesh; q.geometry?.dispose(); (q.material as THREE.Material)?.dispose?.(); }); this.met.delete(id); }
    if (coreR < 8.9 && coreR > 0.5 && Math.random() < dt * 9) { const a = Math.random() * 6.28; this.chunk(Math.cos(a) * coreR, -0.4, Math.sin(a) * coreR, 0.8 + Math.random()); }
    this.rings = this.rings.filter(r => { r.t += dt; const k = r.t / r.life; if (k >= 1) { r.m.removeFromParent(); r.m.geometry.dispose(); (r.m.material as THREE.Material).dispose(); return false; } r.m.scale.setScalar(0.2 + (r.to - 0.2) * (1 - (1 - k) ** 3)); (r.m.material as THREE.MeshBasicMaterial).opacity = 1 - k; return true; });
    this.chunks = this.chunks.filter(c => { c.t += dt; c.v.y -= 20 * dt; c.m.position.addScaledVector(c.v, dt); c.m.rotation.x += c.w.x * dt; c.m.rotation.z += c.w.z * dt; if (c.t > 2.6) { c.m.removeFromParent(); return false; } return true; });
    this.parts.update(dt);
    if (cam.title) { const a = t * 0.07; this.cam.position.set(Math.cos(a) * 34, 13 + Math.sin(t * 0.2) * 2, Math.sin(a) * 34); this.cam.lookAt(0, -1, 0); }
    else {
      this.dist += ((6.4 + cam.far * 3.2) - this.dist) * Math.min(1, dt * 5); const cp = Math.cos(cam.pitch), sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw); const tx = cam.x + cy * 0.55, ty = cam.y + 1.75, tz = cam.z - sy * 0.55;
      this.camPos.set(tx + sy * cp * this.dist, ty + Math.sin(cam.pitch) * this.dist, tz + cy * cp * this.dist); this.camLook.set(tx - sy * 4 * cp, ty - Math.sin(cam.pitch) * 4, tz - cy * 4 * cp);
      this.shake *= Math.exp(-dt * 9); const k = this.shakeOn ? this.shake : 0; this.cam.position.set(this.camPos.x + Math.sin(t * 71) * k, this.camPos.y + Math.sin(t * 83) * k, this.camPos.z + Math.cos(t * 67) * k); this.cam.lookAt(this.camLook);
      if (cam.orbit !== undefined) { const a = cam.orbit; this.cam.position.set(cam.x * 0.75 + Math.cos(a) * 7.5, Math.max(cam.y, -5) + 3.4, cam.z * 0.75 + Math.sin(a) * 7.5); this.cam.lookAt(cam.x, cam.y + 0.9, cam.z); }
    }
    const [tx, tz] = w.env, k = Math.min(1, dt * 2.2), sn = Math.sin(cam.yaw), cs = Math.cos(cam.yaw); this.roll += ((cam.title ? 0 : tx * cs - tz * sn) * 0.042 - this.roll) * k; this.nod += ((cam.title ? 0 : -(tx * sn + tz * cs)) * 0.024 - this.nod) * k; this.cam.rotateZ(this.roll); this.cam.rotateX(-this.nod);
    if (this.skip) return;
    if (this.quality === 'high') this.comp.render(); else this.r.render(this.scene, this.cam);
  }
  /** Weather, rocks and the Override terminal. */
  living(dt: number, w: World, cam: { x: number; y: number; z: number }) {
    const t = this.time, m = this.mood += (w.mood - this.mood) * Math.min(1, dt * 0.7); this.sky.uniforms.m.value = this.sea.uniforms.m.value = m; this.sun.color.lerpColors(this.sunA, this.sunB, m); this.sun.intensity = 3.4 - m * 0.9; (this.scene.fog as THREE.Fog).color.lerpColors(this.fogA, this.fogB, m); this.sea3.position.y = -30 + m * 12.5; if (m > 0.4) this.nextFlash -= dt * m * 1.6;
    const ra = this.rain, wet = Math.max(0, m - 0.3) * 0.62; ra.visible = wet > 0.02; (ra.material as THREE.LineBasicMaterial).opacity = wet; if (ra.visible) { const a = ra.geometry.attributes.position as THREE.BufferAttribute, q = a.array as Float32Array; for (let i = 0; i < q.length; i += 6) { const d = 32 * dt; q[i + 1] -= d; q[i + 4] -= d; if (q[i + 1] < 0) { q[i + 1] += 34; q[i + 4] += 34; } } a.needsUpdate = true; ra.position.set(cam.x, cam.y - 13, cam.z); }
    if (w.env[2] < 1 && Math.random() < dt * 50) { const a = Math.random() * 6.28, r = Math.random() * 26; this.parts.emit(Math.cos(a) * r, -1 + Math.random() * 3, Math.sin(a) * r, 0, 2.4, 0, 0xb9a6ff, 0.5, 2, -0.6); }
    const ids = new Set<number>(); for (const [id, x, y, z, hot] of w.rocks) { ids.add(id); let k = this.rockM.get(id); if (!k) { const g = new THREE.Group(), me = new THREE.Mesh(this.rockGeo, this.rockMat); me.castShadow = true; g.add(me); g.position.set(x, y, z); this.scene.add(g); k = { m: g, x, y, z }; this.rockM.set(id, k); } const f = Math.min(1, dt * 22), px = k.m.position.x, pz = k.m.position.z; k.m.position.x += (x - px) * f; k.m.position.y += (y - k.m.position.y) * f; k.m.position.z += (z - pz) * f; const me = k.m.children[0] as THREE.Mesh; me.material = hot ? this.hotMat : this.rockMat; const dx = k.m.position.x - px, dz = k.m.position.z - pz; if (Math.hypot(dx, dz) > 1e-4) me.rotateOnWorldAxis(new THREE.Vector3(dz, 0, -dx).normalize(), Math.hypot(dx, dz) / 0.62); if (hot) this.parts.emit(k.m.position.x, k.m.position.y, k.m.position.z, 0, 0.5, 0, 0xff7a3a, 1.1, 0.35); }
    for (const [id, k] of this.rockM) if (!ids.has(id)) { k.m.removeFromParent(); this.rockM.delete(id); }
    const g = this.termG; g.visible = !!w.term; if (w.term) { const [x, y, z, , by, pr, kind] = w.term; g.position.set(x, y, z); if (Math.abs(pr - this.termProg) > 0.02) { this.termProg = pr; this.termRing.geometry.dispose(); this.termRing.geometry = new THREE.RingGeometry(0.75, T.termR - 0.2, 40, 1, 0, Math.max(0.001, pr * Math.PI * 2)); } (this.termRing.material as THREE.MeshBasicMaterial).color.set(by >= 0 ? COLORS[w.colorOf(by)] ?? '#fff' : '#fff3c4'); if (kind !== this.termKind) { this.termKind = kind; const c = this.termLab.image as HTMLCanvasElement, q = c.getContext('2d')!; q.clearRect(0, 0, 256, 128); q.textAlign = 'center'; q.lineJoin = 'round'; q.strokeStyle = '#141830'; q.fillStyle = '#ffb347'; q.lineWidth = 8; q.font = '600 30px "Barlow Condensed",sans-serif'; q.strokeText('Override', 128, 34); q.fillText('Override', 128, 34); q.fillStyle = '#fff'; q.font = '60px "Saira Stencil One",Impact,sans-serif'; const n = OVER_NAME[OVERS[kind]].toUpperCase(); q.strokeText(n, 128, 96); q.fillText(n, 128, 96); this.termLab.needsUpdate = true; } g.children[5].position.y = 2.9 + Math.sin(t * 2.4) * 0.12; }
  }
  /** Where a world point sits on screen, pinned to the edge when it is out of view. */
  project(x: number, y: number, z: number) { const v = new THREE.Vector3(x, y, z).applyMatrix4(this.cam.matrixWorldInverse), back = v.z > 0; v.applyMatrix4(this.cam.projectionMatrix); let a = v.x, b = v.y; if (back) { a = -a; b = -b; } const off = back || Math.abs(a) > 0.9 || Math.abs(b) > 0.8; if (off) { const q = Math.max(Math.abs(a) / 0.9, Math.abs(b) / 0.72, 1e-3); a /= q; b /= q; } return { x: (a + 1) / 2, y: (1 - b) / 2, off }; }
  groundY(x: number, z: number, plats: number[][], coreR: number): number | null { let y: number | null = null; this.plats.forEach(({ p }, i) => { if (plats[i]?.[0] === 2) return; const ok = p.kind === 'disc' ? Math.hypot(x, z) < coreR : Math.abs(x - p.x) < p.hx && Math.abs(z - p.z) < p.hz; if (ok && (y === null || p.top > y)) y = p.top; }); return y; }
}
