#!/usr/bin/env node
// Renders PNG/ICO exports of the brand SVGs (icons, favicons, social images, desktop app icons) with
// Playwright's Chromium. Run after scripts/build-brand.mjs. PLAYWRIGHT_MODULE may point at playwright.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BRAND = path.join(ROOT, "assets", "brand");
const PNG = path.join(BRAND, "png");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const jobs = [
  ...[16, 32, 48, 64, 128, 256, 512, 1024].map((n) => ["icon.svg", n, n, `icon-${n}.png`]),
  ["favicon.svg", 16, 16, "favicon-16.png"], ["favicon.svg", 32, 32, "favicon-32.png"], ["favicon.svg", 48, 48, "favicon-48.png"],
  ["icon.svg", 180, 180, "apple-touch-icon.png"], ["icon-maskable.svg", 192, 192, "icon-maskable-192.png"], ["icon-maskable.svg", 512, 512, "icon-maskable-512.png"],
  ["icon-light.svg", 512, 512, "icon-light-512.png"], ["social-avatar.svg", 400, 400, "social-avatar-400.png"],
  ["social-banner.svg", 1500, 500, "social-banner-1500x500.png"], ["og-image.svg", 1200, 630, "og-image-1200x630.png"],
  ["mascot-on-dark.svg", 1200, 800, "mascot-1200x800.png"],
];
fs.mkdirSync(PNG, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [src, w, h, out] of jobs) {
  await page.setViewportSize({ width: w, height: h });
  fs.writeFileSync(path.join(PNG, ".render.html"), `<html><body style="margin:0;background:transparent"><img src="${pathToFileURL(path.join(BRAND, src))}" style="width:${w}px;height:${h}px;display:block"></body></html>`);
  await page.goto(pathToFileURL(path.join(PNG, ".render.html")).href);
  await page.waitForFunction(() => document.images[0].complete);
  await page.screenshot({ path: path.join(PNG, out), omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
}
fs.rmSync(path.join(PNG, ".render.html"));
await browser.close();
// favicon.ico with PNG-encoded 16/32/48 entries (supported by all current browsers and Windows Vista+).
const imgs = [16, 32, 48].map((n) => [n, fs.readFileSync(path.join(PNG, `favicon-${n}.png`))]);
const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(imgs.length, 4);
let offset = 6 + 16 * imgs.length; const dir = [];
for (const [n, buf] of imgs) { const e = Buffer.alloc(16); e[0] = n; e[1] = n; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(buf.length, 8); e.writeUInt32LE(offset, 12); offset += buf.length; dir.push(e); }
fs.writeFileSync(path.join(BRAND, "favicon.ico"), Buffer.concat([header, ...dir, ...imgs.map(([, b]) => b)]));
// Copies for the website and the desktop app build.
const WEB = path.join(ROOT, "web", "design-system", "brand");
for (const f of ["favicon-32.png", "apple-touch-icon.png", "icon-maskable-192.png", "icon-maskable-512.png", "og-image-1200x630.png"]) fs.copyFileSync(path.join(PNG, f), path.join(WEB, f));
fs.copyFileSync(path.join(BRAND, "favicon.ico"), path.join(ROOT, "web", "favicon.ico"));
const DESK = path.join(ROOT, "desktop", "build"); fs.mkdirSync(DESK, { recursive: true });
fs.copyFileSync(path.join(PNG, "icon-1024.png"), path.join(DESK, "icon.png"));
fs.copyFileSync(path.join(PNG, "icon-512.png"), path.join(DESK, "icon-512.png"));
console.log(`rendered ${jobs.length} PNGs + favicon.ico`);
