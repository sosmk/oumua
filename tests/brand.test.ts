// Brand library: every asset exists, is a vector SVG with a viewBox and title, mascot/icon files
// carry no text (the mascot is the logo; the wordmark is separate), PNG exports have the right size,
// and the web copies match the sources.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { REPO } from "./helpers.js";

const BRAND = path.join(REPO, "assets", "brand");
const svgs = fs.readdirSync(BRAND).filter((f) => f.endsWith(".svg"));
const pngSize = (f: string) => { const b = fs.readFileSync(f); assert.equal(b.toString("ascii", 1, 4), "PNG"); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

describe("brand assets", () => {
  it("ships the full SVG set", () => {
    for (const f of ["mascot.svg", "mascot-light.svg", "mascot-mono-dark.svg", "mascot-mono-light.svg", "icon.svg", "icon-light.svg", "icon-dark.svg", "icon-mono-dark.svg", "icon-mono-light.svg", "icon-maskable.svg", "favicon.svg", "wordmark.svg", "lockup-horizontal.svg", "social-avatar.svg", "social-banner.svg", "og-image.svg", "illustration-hero.svg", "illustration-loading.svg", "illustration-empty.svg", "illustration-error.svg", "illustration-success.svg"]) assert.ok(svgs.includes(f), f);
  });
  it("every SVG is well-formed vector art with an accessible title", () => {
    for (const f of svgs) {
      const s = fs.readFileSync(path.join(BRAND, f), "utf8");
      assert.match(s, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/, f);
      assert.match(s, /<title>[^<]+<\/title>/, f);
      assert.ok(!/<image\b/.test(s), `${f} must not embed raster images`);
      const open = (s.match(/<g\b[^>]*[^/]>/g) ?? []).length, close = (s.match(/<\/g>/g) ?? []).length;
      assert.equal(open, close, `${f}: balanced <g>`);
      const ids = [...s.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
      assert.equal(new Set(ids).size, ids.length, `${f}: unique ids`);
    }
  });
  it("keeps the mascot and icons free of text", () => {
    for (const f of svgs.filter((x) => x.startsWith("mascot") || x.startsWith("icon") || x.startsWith("favicon") || x.startsWith("illustration") || x === "social-avatar.svg")) {
      assert.ok(!/<text\b/.test(fs.readFileSync(path.join(BRAND, f), "utf8")), `${f} contains text`);
    }
  });
  it("exports PNG icons at their stated sizes and a multi-size favicon.ico", () => {
    for (const n of [16, 32, 48, 64, 128, 256, 512, 1024]) assert.deepEqual(pngSize(path.join(BRAND, "png", `icon-${n}.png`)), [n, n]);
    assert.deepEqual(pngSize(path.join(BRAND, "png", "og-image-1200x630.png")), [1200, 630]);
    assert.deepEqual(pngSize(path.join(BRAND, "png", "social-banner-1500x500.png")), [1500, 500]);
    const ico = fs.readFileSync(path.join(REPO, "web", "favicon.ico"));
    assert.equal(ico.readUInt16LE(2), 1); assert.equal(ico.readUInt16LE(4), 3);
    assert.deepEqual(pngSize(path.join(REPO, "desktop", "build", "icon.png")), [1024, 1024]);
  });
  it("web copies are identical to the brand sources", () => {
    for (const f of svgs) assert.equal(fs.readFileSync(path.join(REPO, "web", "design-system", "brand", f), "utf8"), fs.readFileSync(path.join(BRAND, f), "utf8"), f);
  });
});
