import { TAU, clamp, fit, glow, mix, still } from "../art.js";
import { drawBody } from "./body.js";
import { Ui } from "./ui.js";
import { TALL, WIDE } from "./world.js";
// The globe is drawn on the graphics chip from four numbers per square: height, food, warmth and rain. Creatures are drawn on top.
const VERTEX = `#version 300 es
in vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec2 size, mid; uniform float radius, sea, time, dust, crisp; uniform mat3 spin; uniform sampler2D ground; out vec4 color;
const vec2 GRID = vec2(${WIDE}., ${TALL}.); const vec3 SUN = normalize(vec3(-.62, .42, .66));
float hash(vec3 p) { p = fract(p * vec3(.1031, .1103, .0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float rough(vec3 p) { return noise(p) * .5 + noise(p * 2.1 + 3.) * .27 + noise(p * 4.3 + 7.) * .15 + noise(p * 9.1) * .08; }
vec4 cell(vec2 uv) { // smooth between squares, so nobody can see the grid
  vec2 p = uv * GRID - .5, i = floor(p), f = fract(p), a = (1. - f) * (1. - f) * (1. - f) / 6., d = f * f * f / 6., b = 2. / 3. - f * f * (2. - f) * .5, c = 1. - a - b - d, s = a + b, t = c + d, u, v;
  u = (i - 1. + b / s + .5) / GRID; v = (i + 1. + d / t + .5) / GRID;
  return mix(mix(texture(ground, v), texture(ground, vec2(u.x, v.y)), s.x), mix(texture(ground, vec2(v.x, u.y)), texture(ground, u), s.x), s.y);
}
vec2 place(vec3 q) { return vec2(atan(q.z, q.x) / 6.2831853, asin(clamp(q.y, -1., 1.)) / 3.1415927 + .5); }
float tall(vec3 q) { return cell(place(q)).r + (noise(q * 7.) * .55 + noise(q * 14.7 + 3.) * .3 + noise(q * 30. + 7.) * .15 - .5) * .2; }
void main() {
  vec2 p = (gl_FragCoord.xy - mid) / radius; float d = length(p), px = 1.5 / radius;
  vec2 g = gl_FragCoord.xy / crisp; vec2 k = floor(g / 26.); float star = hash(vec3(k, 5.)); vec2 o = (k + .2 + .6 * vec2(hash(vec3(k, 1.)), hash(vec3(k, 2.)))) * 26.;
  vec3 sky = mix(vec3(.031, .027, .051), vec3(.075, .05, .15), smoothstep(1.5, 0., length(gl_FragCoord.xy / size - vec2(.6, .1)))) + step(.62, star) * smoothstep(1.5 * star, 0., length(g - o)) * (.25 + .6 * hash(vec3(k, 9.)));
  float day = dot(normalize(vec3(p / max(d, 1e-4), .25)), SUN); vec3 airy = mix(vec3(.42, .56, 1.), vec3(.85, .48, .3), dust);
  sky += airy * exp(-max(d - 1., 0.) * 13.) * smoothstep(-.35, .8, day) * .62 * step(1. - px, d);
  if (d > 1. + px) { color = vec4(sky, 1.); return; }
  vec3 n = vec3(p, sqrt(max(0., 1. - d * d))), q = spin * n; vec4 c = cell(place(q)); float bumps = rough(q * 7.) - .5, fine = rough(q * 26.) - .5, h = c.r + bumps * .2 + fine * .035, up = h - sea, heat = c.b + bumps * .14 - max(up, 0.) * .1, food = clamp(c.g + bumps * .5 + fine * .3, 0., 1.);
  vec3 east = normalize(cross(vec3(0., 1., .001), q)), north = cross(q, east); float e = .016; vec2 slope = vec2(0.); if (up > 0.) { float at = tall(q); slope = vec2(tall(normalize(q + east * e)) - at, tall(normalize(q + north * e)) - at) / e; }
  bool wet = up < 0.; vec3 m = wet ? q : normalize(q - (east * slope.x + north * slope.y) * .11), lamp = spin * SUN, base; float light = dot(m, lamp), shine = 0.;
  if (wet) {
    float deep = smoothstep(0., .5, -up); base = mix(vec3(.13, .47, .6), vec3(.028, .085, .27), pow(deep, .55)); base = mix(base, vec3(.1, .56, .43), c.g * (1. - deep) * .55);
    base += smoothstep(-.022, 0., up) * .16; shine = pow(max(dot(reflect(-SUN, n), vec3(0., 0., 1.)), 0.), 60.) * .55;
  } else {
    vec3 bare = mix(vec3(.80, .60, .40), vec3(.60, .42, .36), clamp(up * 1.7 + bumps, 0., 1.)); bare = mix(bare, vec3(.44, .40, .47), smoothstep(.35, .75, up + bumps * .3));
    base = mix(bare, mix(vec3(.50, .63, .25), vec3(.09, .36, .19), food), smoothstep(.04, .42, food)); base = mix(vec3(.86, .77, .57), base, smoothstep(0., .035, up)); base *= .92 + fine * .7;
  }
  float cold = smoothstep(wet ? .1 : .21, wet ? .03 : .11, heat + fine * .1); base = mix(base, wet ? vec3(.60, .73, .84) : vec3(.80, .84, .90), cold); shine *= 1. - cold;
  vec3 w = q * 3.1 + vec3(time * .021, 0., time * .013); float swirl = rough(w * 1.3 + rough(w * 1.1) * 1.9), cloud = smoothstep(.56, .78, swirl + (c.a - .5) * .13) * .8;
  float sun = smoothstep(-.12, .5, light), flat_ = smoothstep(-.12, .55, dot(n, SUN));
  vec3 lit = base * (.035 + sun * 1.12) + shine * flat_ * vec3(1., .93, .8); lit = mix(lit, vec3(.95, .96, 1.) * (.04 + flat_), cloud * (1. - dust));
  lit = mix(lit, vec3(.40, .27, .20) * (.05 + flat_ * .9), dust * (.45 + .45 * swirl)); lit += vec3(.02, .018, .06) * (1. - flat_);
  float rim = pow(1. - n.z, 3.); lit = mix(lit, airy * (.05 + flat_ * 1.05), rim * .75);
  color = vec4(mix(lit, sky, smoothstep(1. - px, 1. + px, d)), 1.);
}`;
/** Ready to draw, or null where the browser has no WebGL 2. */
function globe(canvas) {
  const g = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" }); if (!g) return null;
  const p = g.createProgram(); for (const [t, src] of [[g.VERTEX_SHADER, VERTEX], [g.FRAGMENT_SHADER, FRAGMENT]]) { const s = g.createShader(t); g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) { console.error(g.getShaderInfoLog(s)); return null; } g.attachShader(p, s); }
  g.linkProgram(p); g.useProgram(p); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); const a = g.getAttribLocation(p, "a"); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
  g.bindTexture(g.TEXTURE_2D, g.createTexture()); for (const [k, v] of [[g.TEXTURE_WRAP_S, g.REPEAT], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR]]) g.texParameteri(g.TEXTURE_2D, k, v);
  const at = Object.fromEntries(["size", "mid", "radius", "sea", "time", "dust", "crisp", "spin"].map((n) => [n, g.getUniformLocation(p, n)]));
  return (u, ground) => {
    if (ground) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, WIDE, TALL, 0, g.RGBA, g.FLOAT, ground);
    g.viewport(0, 0, canvas.width, canvas.height); g.uniform2f(at.size, canvas.width, canvas.height); g.uniform2f(at.mid, ...u.mid); for (const k of ["radius", "sea", "time", "dust", "crisp"]) g.uniform1f(at[k], u[k]); g.uniformMatrix3fv(at.spin, false, u.spin); g.drawArrays(g.TRIANGLES, 0, 3);
  };
}
const SUN = [-0.62, 0.42, 0.66].map((v) => v / Math.hypot(0.62, 0.42, 0.66)), CLOSEST = 11; // the same light as in the picture above
const angle = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

export class Scene {
  constructor(c) {
    this.c = c; this.g = c.getContext("2d"); this.back = document.createElement("canvas"); c.before(this.back); this.paint = globe(this.back);
    Object.assign(this, { yaw: 0.6, pitch: 0.32, zoom: 1, wanted: 1, seen: -1, last: 0, idle: 0, clouds: 0, pace: 0.016, frames: 0, sharp: Math.min(devicePixelRatio || 1, 1.5) }); this.touch(); this.ui = new Ui(this); this.reset();
  }
  reset() { this.seen = -1; this.bangs = []; this.falling = null; this.ui.reset(); this.sea = undefined; this.faced = 0; }
  /** Turns to the side with the most to look at: land at first, then the place where life begins. */
  face(w) {
    if (this.faced === 0 && w.drawn) { let best = -1; for (let x = 0; x < WIDE; x += 3) { let sum = 0; for (let dx = -14; dx <= 14; dx++) for (let y = 13; y < 32; y++) if (w.ground[(y * WIDE + ((x + dx + WIDE) % WIDE)) * 4] > w.set.sea) sum += 1 - Math.abs(dx) / 20; if (sum > best) { best = sum; this.yaw = angle((x / WIDE) * TAU); } } this.pitch = 0.32; this.faced = 1; }
    if (this.faced === 1 && w.life.size) { const c = w.life.values().next().value; this.aim = { x: c.x, y: c.y, left: 3 }; this.faced = 2; }
  }
  /** Drag to turn it, scroll or pinch to come closer, and tap a creature to follow it. */
  touch() {
    const c = this.c, held = new Map(); let moved = 0, gap = 0; c.style.touchAction = "none"; c.style.cursor = "grab";
    const spread = () => { const [a, b] = [...held.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    c.addEventListener("pointerdown", (e) => { held.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { c.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } if (held.size === 1) moved = 0; else if (held.size === 2) gap = spread(); });
    c.addEventListener("pointermove", (e) => {
      const p = held.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy); this.idle = 4; this.aim = null;
      if (held.size === 2) { const now = spread(); this.wanted = clamp((this.wanted * now) / (gap || now), 0.8, CLOSEST); gap = now; moved = 99; return; }
      if (moved < 7) return; if (this.w && this.w.following >= 0) this.w.following = -1; this.yaw = angle(this.yaw - dx / this.radius); this.pitch = clamp(this.pitch + dy / this.radius, -1.35, 1.35);
    });
    const end = (e) => { if (!held.delete(e.pointerId) || e.type !== "pointerup" || moved >= 7) return; this.pick(e); }; c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
    c.addEventListener("wheel", (e) => { e.preventDefault(); this.wanted = clamp(this.wanted * Math.exp(-e.deltaY * 0.0015), 0.8, CLOSEST); this.idle = 4; }, { passive: false });
  }
  pick(e) {
    const w = this.w; if (!w) return; const b = this.c.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; if (this.ui.armed) { const at = this.under(x, y); if (at) this.ui.use(at); return; } let best = Math.max(26, this.radius * 0.02), who = -1;
    for (const c of w.life.values()) { const s = this.spot(...this.now(c)), d = Math.hypot(s.x - x, s.y - y); if (s.z > 0.1 && d < best) { best = d; who = c.id; } }
    if (who < 0 && w.following >= 0) this.wanted = 1; if (who >= 0) this.wanted = Math.max(this.wanted, 5); w.following = who; w.about = null;
  }
  letGo() { this.w.following = -1; this.wanted = 1; }
  /** The square under a place on the screen, or null beside the planet. The opposite of `spot`. */
  under(sx, sy) {
    const X = (sx - this.mx) / this.radius, Y = (this.my - sy) / this.radius, d = X * X + Y * Y; if (d >= 1) return null; const Z = Math.sqrt(1 - d), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), y0 = Y * cp + Z * sp, z0 = Z * cp - Y * sp;
    return { x: ((((this.yaw + Math.atan2(X, z0)) / TAU) * WIDE) % WIDE + WIDE) % WIDE, y: clamp((Math.asin(clamp(y0, -1, 1)) / Math.PI + 0.5) * TALL, 1, TALL - 1.01) };
  }
  /** Uses a power on a place. A rock takes a moment to arrive. */
  strike(what, at, more) { if (what === "rock") this.falling = { ...at, start: performance.now() }; else { this.w.ask(what, at, more); this.bangs.push({ ...at, t: performance.now(), what }); } }
  /** How lit a place on the screen is, from 0 at night to 1. */
  light(p) { const x = (p.x - this.mx) / this.radius, y = (this.my - p.y) / this.radius; return clamp((x * SUN[0] + y * SUN[1] + p.z * SUN[2]) * 2 + 0.15, 0, 1); }
  /** Where a creature is on the way from its last place to its next one. */
  now(c) { let dx = c.x - c.fx; if (dx > WIDE / 2) dx -= WIDE; if (dx < -WIDE / 2) dx += WIDE; const k = clamp((this.w.ms - this.w.at) / 200, 0, 1); return [c.fx + dx * k, mix(c.fy, c.y, k)]; }
  /** From a square on the planet to a place on the screen. z is above 0 on the side facing us. */
  spot(x, y, lift = 1) {
    const lon = (x / WIDE) * TAU, lat = (y / TALL - 0.5) * Math.PI, cl = Math.cos(lat), a = lon - this.yaw, X = -cl * Math.sin(a), Z0 = cl * Math.cos(a), Y0 = Math.sin(lat), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    return { x: this.mx - X * this.radius * lift, y: this.my - (Y0 * cp - Z0 * sp) * this.radius * lift, z: Z0 * cp + Y0 * sp };
  }
  draw(w, dt) {
    const g = this.g, size = fit(this.c, g); if (!size) return; const { W, H } = size, t = performance.now(), real = Math.min(0.05, (t - this.last) / 1000), small = W < 560; this.last = t; this.w = w;
    if (real > 0 && real < 0.05) this.pace = mix(this.pace, real, 0.05); if (++this.frames > 45) { if (this.pace > 0.024 && this.sharp > 0.45) this.sharp *= 0.8; this.frames = 0; } // slower computers get a slightly softer planet
    const bw = Math.round(W * this.sharp), bh = Math.round(H * this.sharp); if (this.back.width !== bw || this.back.height !== bh) { this.back.width = bw; this.back.height = bh; this.seen = -1; }
    this.face(w); const focus = w.life.get(w.following), ease = (k) => (still ? 1 : 1 - Math.exp(-real * k)); this.zoom = mix(this.zoom, this.wanted, ease(5)); this.idle -= real; this.clouds += still ? 0 : real;
    this.mx = W * 0.5; this.my = H * (small ? 0.47 : 0.5); this.radius = Math.min(W * 0.42, H * (small ? 0.33 : 0.37)) * this.zoom;
    if (focus) { const [x, y] = this.now(focus); this.yaw = angle(this.yaw + angle((x / WIDE) * TAU - this.yaw) * ease(4)); this.pitch = mix(this.pitch, clamp((y / TALL - 0.5) * Math.PI, -1.35, 1.35), ease(4)); } else if (this.aim?.left > 0) { this.aim.left -= real; this.yaw = angle(this.yaw + angle((this.aim.x / WIDE) * TAU - this.yaw) * ease(2)); this.pitch = mix(this.pitch, clamp((this.aim.y / TALL - 0.5) * Math.PI, -0.9, 0.9), ease(2)); } else if (this.idle < 0 && !still) this.yaw = angle(this.yaw + (real * 0.07) / this.zoom);
    this.sea = this.sea === undefined ? w.set.sea : mix(this.sea, w.set.sea, ease(6));
    g.clearRect(0, 0, W, H);
    if (this.paint) { const s = bw / W, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch); this.paint({ mid: [this.mx * s, (H - this.my) * s], radius: this.radius * s, crisp: s, sea: this.sea, time: this.clouds, dust: w.dust * 0.8, spin: new Float32Array([-sy, 0, cy, -sp * cy, cp, -sp * sy, cp * cy, sp, cp * sy]) }, w.drawn !== this.seen ? w.ground : null); this.seen = w.drawn; } else this.plain(w);
    for (const h of w.homes) this.home(h, t); for (const c of w.life.values()) if (c !== focus) this.creature(c, t); if (focus) this.creature(focus, t, true); this.paths(w, t); this.rock(w, t, W, H);
    const near = clamp((this.zoom - 1.05) * 3, 0, 1); if (near) for (const [a, b] of [[H, H - 190], [0, 120]]) { const q = g.createLinearGradient(0, a, 0, b); q.addColorStop(0, `rgba(8,7,13,${near * 0.85})`); q.addColorStop(1, "rgba(8,7,13,0)"); g.fillStyle = q; g.fillRect(0, Math.min(a, b), W, Math.abs(a - b)); }
    if (this.snap) this.save(w, W, H); if (!(small && focus)) this.list(w, W, H, small); this.ui.update(t);
  }
  /** From far away a creature is a simple shape. Up close it's drawn from all of its genes. */
  creature(c, t, chosen = false) {
    const g = this.g, [x, y] = this.now(c), p = this.spot(x, y), W = this.c.clientWidth, H = this.c.clientHeight; if (p.z < 0.06 || p.x < -60 || p.y < -60 || p.x > W + 60 || p.y > H + 60) return; let dx = c.x - c.fx; if (Math.abs(dx) > WIDE / 2) dx -= Math.sign(dx) * WIDE;
    if (Math.abs(dx) + Math.abs(c.y - c.fy) > 0.004) { const q = this.spot(x + dx, y + c.y - c.fy), a = Math.atan2(q.y - p.y, q.x - p.x); c.turn = c.turn === undefined ? a : c.turn + angle(a - c.turn) * (still ? 1 : 0.12); } c.turn ??= c.id;
    const [swims, hunts, , size] = c.genes, k = c.kind, s = this.radius * 0.0108 * (0.7 + size * 1.05) * Math.min(1, 0.45 + (this.w.ms - c.born) / 5000) / Math.pow(this.zoom, 0.22);
    if (c.fire && this.light(p) < 0.6) glow(g, p.x, p.y, s * 3.4, "255,170,90", (0.6 - this.light(p)) * 0.9); g.save(); g.globalAlpha = clamp((p.z - 0.06) * 6, 0, 1); g.translate(p.x, p.y); if (chosen) { g.strokeStyle = "#F7F4FC"; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, s * 3.1, 0, TAU); g.stroke(); } if (c.sick) { g.fillStyle = "rgba(150,255,90,.35)"; g.beginPath(); g.arc(0, 0, s * 2.1, 0, TAU); g.fill(); } g.rotate(c.turn);
    if (s > 5) drawBody(g, c.genes, k.color, s, t, c.id);
    else {
      const wave = Math.sin(t / 110 + c.id * 1.7), ink = `hsl(${k.color} 95% 68%)`; g.fillStyle = ink; g.strokeStyle = `hsl(${k.color} 60% 16%)`; g.lineWidth = Math.max(0.8, s * 0.2); g.lineJoin = "round";
      if (swims > 0.5) { g.beginPath(); g.moveTo(-s * 0.7, 0); g.lineTo(-s * 1.9, -s * 0.7 + wave * s * 0.45); g.lineTo(-s * 1.55, wave * s * 0.35); g.lineTo(-s * 1.9, s * 0.7 + wave * s * 0.45); g.closePath(); g.stroke(); g.fill(); } else { g.strokeStyle = ink; g.lineWidth = Math.max(0.9, s * 0.3); g.beginPath(); for (const [lx, ph] of [[0.45, 1], [-0.45, -1]]) for (const side of [1, -1]) { g.moveTo(s * lx, 0); g.lineTo(s * (lx + wave * ph * side * 0.25), side * s * 1.12); } g.stroke(); g.strokeStyle = `hsl(${k.color} 60% 16%)`; g.lineWidth = Math.max(0.8, s * 0.2); }
      g.beginPath(); if (hunts > 0.5) { g.moveTo(s * 1.75, 0); g.quadraticCurveTo(s * 0.5, -s * 0.95, -s * 1.05, -s * 0.5); g.quadraticCurveTo(-s * 1.3, 0, -s * 1.05, s * 0.5); g.quadraticCurveTo(s * 0.5, s * 0.95, s * 1.75, 0); } else g.ellipse(0, 0, s * 1.12, s * 0.8, 0, 0, TAU); g.stroke(); g.fill();
    } g.restore();
  }
  /** A few huts, more of them when more live there. The windows light up at night. */
  home(h, t) {
    const g = this.g, p = this.spot(h.x, h.y); if (p.z < 0.08 || !h.kind || !h.people) return; const n = clamp(Math.ceil(h.people / 4), 1, 12), u = (this.radius * 0.017) / Math.pow(this.zoom, 0.15), dark = 1 - this.light(p); g.save(); g.globalAlpha = clamp((p.z - 0.08) * 5, 0, 1); if (dark > 0.3) glow(g, p.x, p.y, u * (2.6 + n * 0.35), "255,176,92", dark * 0.55);
    const huts = Array.from({ length: n }, (_, i) => { const a = i * 2.4 + h.x, r = i ? Math.sqrt(i) * 0.42 : 0; const x = h.x + (Math.cos(a) * r) / Math.max(0.3, Math.cos((h.y / TALL - 0.5) * Math.PI)), y = h.y + Math.sin(a) * r, dry = this.w.ground[(clamp(Math.floor(y), 0, TALL - 1) * WIDE + ((Math.floor(x) % WIDE) + WIDE) % WIDE) * 4] > this.w.set.sea + 0.02; return (dry || !i) && this.spot(x, y); }).filter(Boolean).sort((a, b) => a.y - b.y); g.lineJoin = "round"; g.lineWidth = Math.max(0.7, u * 0.09); g.strokeStyle = "#1B1220";
    for (const q of huts) { g.fillStyle = "#E9D7B5"; g.beginPath(); g.rect(q.x - u * 0.42, q.y - u * 0.42, u * 0.84, u * 0.5); g.fill(); g.stroke(); g.fillStyle = `hsl(${h.kind.color} 70% 52%)`; g.beginPath(); g.moveTo(q.x - u * 0.62, q.y - u * 0.38); g.lineTo(q.x, q.y - u * 1.05); g.lineTo(q.x + u * 0.62, q.y - u * 0.38); g.closePath(); g.fill(); g.stroke(); g.fillStyle = dark > 0.35 ? "#FFC46B" : "#4A3324"; g.fillRect(q.x - u * 0.12, q.y - u * 0.26, u * 0.24, u * 0.34); }
    if (this.zoom > 1.7 || h.people > 19) { g.font = `600 ${this.zoom > 1.7 ? 14 : 12}px Inter, sans-serif`; g.textAlign = "center"; g.lineWidth = 3; g.strokeStyle = "rgba(8,7,13,.8)"; g.fillStyle = "#FFF3DC"; const y = Math.min(...huts.map((q) => q.y)) - u * 1.25; g.strokeText(h.name, p.x, y); g.fillText(h.name, p.x, y); g.textAlign = "left"; } g.restore();
  }
  /** Trades, attacks and lightning. */
  paths(w, t) {
    const g = this.g; w.paths = w.paths.filter((q) => { q.start ??= t; return t - q.start < (q.what === "lightning" ? 420 : 1900); });
    for (const q of w.paths) {
      const k = (t - q.start) / (q.what === "lightning" ? 420 : 1900), a = this.spot(q.p[0], q.p[1]), b = this.spot(q.p[2], q.p[3]); if (a.z < 0.05 || b.z < 0.05) continue;
      if (q.what === "lightning") { const l = this.radius * 0.16, r = (i) => Math.sin(q.start * 0.7 + i * 5.1) * l * 0.14; g.globalAlpha = 1 - k; glow(g, a.x, a.y, l * 0.8, "200,215,255", 0.7 * (1 - k)); g.lineJoin = "round"; for (const [wd, col] of [[5, "rgba(150,170,255,.5)"], [2, "#fff"]]) { g.lineWidth = wd; g.strokeStyle = col; g.beginPath(); g.moveTo(a.x + r(9), a.y - l); for (let i = 1; i < 5; i++) g.lineTo(a.x + r(i), a.y - l + (l * i) / 5); g.lineTo(a.x, a.y); g.stroke(); } g.globalAlpha = 1; continue; }
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - Math.hypot(a.x - b.x, a.y - b.y) * 0.35, war = q.what === "war", at = (u) => [(1 - u) * (1 - u) * a.x + 2 * u * (1 - u) * mx + u * u * b.x, (1 - u) * (1 - u) * a.y + 2 * u * (1 - u) * my + u * u * b.y]; g.globalAlpha = Math.min(1, (1 - k) * 3); g.strokeStyle = war ? "#FF6B5E" : "#FFD98A"; g.lineWidth = 1.6; g.setLineDash(war ? [] : [3, 5]); g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo(mx, my, b.x, b.y); g.stroke(); g.setLineDash([]); g.fillStyle = war ? "#FF6B5E" : "#FFE9B8";
      for (const o of war ? [0, 0.06, 0.12] : [0]) { const u = clamp(k * 1.25 - o, 0, 1); for (const v of war ? [u] : [u, 1 - u]) { const [x, y] = at(v); g.beginPath(); g.arc(x, y, 3, 0, TAU); g.fill(); } } if (war && k > 0.7) glow(g, b.x, b.y, this.radius * 0.07, "255,90,60", (1 - k) * 2.4); g.globalAlpha = 1;
    }
  }
  /** Saves what you see as a picture, with the planet's number on it. */
  save(w, W, H) {
    this.snap = false; const s = this.c.width / W, o = document.createElement("canvas"); o.width = this.c.width; o.height = this.c.height; const g = o.getContext("2d"); if (this.paint) g.drawImage(this.back, 0, 0, o.width, o.height); g.drawImage(this.c, 0, 0); g.scale(s, s); const q = g.createLinearGradient(0, H, 0, H - 130); q.addColorStop(0, "rgba(8,7,13,.9)"); q.addColorStop(1, "rgba(8,7,13,0)"); g.fillStyle = q; g.fillRect(0, H - 130, W, 130);
    g.fillStyle = "#F7F4FC"; g.font = "800 26px Inter, sans-serif"; g.fillText(`Planet ${w.seed}, year ${Math.floor(w.year)}`, 24, H - 48); g.font = "500 15px Inter, sans-serif"; g.fillStyle = "#CFC6DE"; g.fillText("Evolved by itself in Oumua. oumua-lang.vercel.app/demos/planet", 24, H - 24, W - 48);
    o.toBlob((b) => { if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `planet-${w.seed}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, "image/png");
  }
  /** The biggest families alive right now. */
  list(w, W, H, small) {
    const g = this.g, top = [...w.kinds.values()].filter((k) => k.alive).sort((a, b) => b.alive - a.alive).slice(0, small ? 3 : 6); if (!top.length) return; const right = W - (small ? 18 : 28), low = H - (small ? 146 : 30); g.textAlign = "right"; g.textBaseline = "alphabetic"; g.shadowColor = "rgba(8,7,13,.95)"; g.shadowBlur = 8;
    top.forEach((k, i) => { const y = low - (top.length - 1 - i) * 24; g.font = "600 15px Inter, sans-serif"; g.fillStyle = "#CFC6DE"; g.fillText(k.alive, right, y); g.fillStyle = `hsl(${k.color} 95% 76%)`; g.fillText(k.name, right - 36, y); }); g.textAlign = "left"; g.shadowBlur = 0;
  }
  rock(w, t, W, H) {
    const g = this.g, r = this.falling; if (r) {
      const k = (t - r.start) / 900, p = this.spot(r.x, r.y); if (k < 1) { const f = 1 - k * k, x = p.x + W * 0.55 * f, y = p.y - H * 0.6 * f, tx = W * 0.2 * (0.3 + k), ty = H * 0.22 * (0.3 + k), s = this.radius * 0.035; const q = g.createLinearGradient(x, y, x + tx, y - ty); q.addColorStop(0, "rgba(255,214,150,.95)"); q.addColorStop(0.3, "rgba(255,130,70,.6)"); q.addColorStop(1, "rgba(255,110,60,0)"); g.fillStyle = q; g.beginPath(); g.moveTo(x - s * 0.7, y - s * 0.7); g.lineTo(x + tx, y - ty); g.lineTo(x + s * 0.7, y + s * 0.7); g.fill(); glow(g, x, y, s * 3, "255,190,120", 0.7); g.fillStyle = "#4A3A36"; g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill(); }
      else { this.bangs.push({ x: r.x, y: r.y, t }); w.ask("rock", r); this.falling = null; }
    }
    this.bangs = this.bangs.filter((b) => { const on = t - b.t < 2600; if (!on && b.what === "split") this.c.style.transform = this.back.style.transform = ""; return on; }); for (const b of this.bangs) { const k = (t - b.t) / 2600, p = this.spot(b.x, b.y); if (p.z < 0) continue; if (b.what === "plague" || b.what === "creature") { glow(g, p.x, p.y, this.radius * (0.06 + k * 0.1), b.what === "plague" ? "150,255,90" : "212,192,255", 1 - k); continue; } if (b.what === "lightning") continue; if (b.what === "split") { const y = Math.sin(t * 0.09) * 3 * (1 - k); this.c.style.transform = this.back.style.transform = k < 0.9 && !still ? `translate(${y}px, ${-y}px)` : ""; continue; } glow(g, p.x, p.y, this.radius * (0.25 + k * 0.5), "255,196,130", (1 - k) ** 2); g.globalAlpha = (1 - k) * 0.8; g.strokeStyle = "#FFD9A8"; g.lineWidth = 3 * (1 - k) + 0.5; g.beginPath(); g.ellipse(p.x, p.y, this.radius * k * 0.75, this.radius * k * 0.75 * Math.max(0.3, p.z), 0, 0, TAU); g.stroke(); g.globalAlpha = 1; }
  }
  /** A simple planet for browsers without WebGL 2. */
  plain(w) {
    const g = this.g; g.fillStyle = "#08070D"; g.fillRect(0, 0, this.c.clientWidth, this.c.clientHeight); g.fillStyle = "#12306A"; g.beginPath(); g.arc(this.mx, this.my, this.radius, 0, TAU); g.fill();
    for (let y = 0; y < TALL; y++) for (let x = 0; x < WIDE; x++) { const i = (y * WIDE + x) * 4, h = w.ground[i] - w.set.sea; if (h < 0) continue; const p = this.spot(x + 0.5, y + 0.5); if (p.z < 0.05) continue; g.fillStyle = w.ground[i + 2] < 0.15 ? "#EEF2FF" : `hsl(${mix(35, 130, Math.min(1, w.ground[i + 1] * 2))} 38% ${46 - w.ground[i + 1] * 18}%)`; const s = this.radius * 0.05; g.fillRect(p.x - s, p.y - s, s * 2, s * 2); }
  }
}
