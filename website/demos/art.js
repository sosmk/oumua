// Small drawing helpers shared by the demos.
export const TAU = Math.PI * 2, mix = (a, b, k) => a + (b - a) * k, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const rng = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
export const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Fits the canvas to its box and the screen's sharpness. Returns null while it has no size. */
export function fit(c, g) {
  const dpr = Math.min(devicePixelRatio || 1, 2), W = c.clientWidth, H = c.clientHeight; if (!W || !H) return null;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); return { W, H };
}
const r0 = rng(77), STARS = Array.from({ length: 190 }, () => ({ x: r0(), y: r0() * 0.92, s: 0.4 + r0() * 1.3, a: 0.25 + r0() * 0.7 }));
export function stars(g, W, H, { below = Infinity, fade = 1, dy = 0, dx = 0 } = {}) { g.fillStyle = "#F7F4FC"; for (const s of STARS) { const y = s.y * H + dy, x = ((((s.x * W - dx * s.s) % W) + W) % W); if (y > below) continue; g.globalAlpha = s.a * fade * (below === Infinity ? 1 : clamp((below - y) / 160, 0, 1)); g.beginPath(); g.arc(x, y, s.s, 0, TAU); g.fill(); } g.globalAlpha = 1; }
export function sky(g, W, H, low = "#3A2468") { const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, "#08070D"); s.addColorStop(0.62, "#150E2A"); s.addColorStop(1, low); g.fillStyle = s; g.fillRect(0, 0, W, H); }
export function glow(g, x, y, r, rgb, a) { if (r <= 0) return; const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${rgb},${a})`); q.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
