import { clamp, fit, glow } from "../art.js";
import { COLUMNS } from "./world.js";
export class Scene {
  constructor(c) { this.c = c; this.g = c.getContext("2d"); }
  reset() {}
  draw(w) {
    const g = this.g, size = fit(this.c, g); if (!size) return; const { W, H } = size, mid = H * 0.47, cw = W / COLUMNS, unit = Math.min(H * 0.86, W * 0.98);
    const up = g.createLinearGradient(0, 0, 0, mid); up.addColorStop(0, "#1A1233"); up.addColorStop(1, "#08070D"); g.fillStyle = up; g.fillRect(0, 0, W, mid); const dn = g.createLinearGradient(0, mid, 0, H); dn.addColorStop(0, "#0A0812"); dn.addColorStop(1, "#33255A"); g.fillStyle = dn; g.fillRect(0, mid, W, H - mid);
    let gem = null;
    for (const q of w.front) {
      const h = q.size * unit, x = q.column * cw, L = clamp(q.light, 0, 1.2);
      if (q.kind === "wall") { g.fillStyle = `hsl(${q.color} 46% ${L * 62}%)`; g.fillRect(x, mid - h / 2, cw + 0.7, h); g.fillStyle = `rgba(212,192,255,${L * 0.5})`; g.fillRect(x, mid - h / 2, cw + 0.7, Math.max(1, h * 0.018)); }
      else { g.fillStyle = `hsl(${q.color} 80% ${L * 70}%)`; g.fillRect(x, mid - h / 2, cw + 0.7, h); if (!gem || q.size > gem.size) gem = { size: q.size, x, h }; }
    }
    if (gem) { g.globalCompositeOperation = "lighter"; glow(g, gem.x, mid, gem.h * 1.3, "74,222,155", 0.28); g.globalCompositeOperation = "source-over"; }
  }
}
