// Brings website/ up to date with the language: the compiler it runs, Oumua Core, the demo pages and Core's download.
// Run after `npm run build`. The results are committed, so the site itself needs no build step.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";
const root = join(dirname(fileURLToPath(import.meta.url)), ".."), site = join(root, "website"), from = join(root, "dist/src"), read = (p) => readFileSync(join(root, p));
const { compileSource } = await import(pathToFileURL(join(from, "compiler.js")).href), { serialize } = await import(pathToFileURL(join(from, "bytecode.js")).href);
const program = (p) => { const r = compileSource(read(p).toString(), { file: p.split("/").pop(), release: true }); if (!r.ok) throw new Error(`${p}: ${r.diagnostics[0].message}`); return serialize(r.program); };

// the language
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : f.endsWith(".js") ? [p] : []; }), lib = join(site, "lib");
for (const p of walk(lib)) writeFileSync(p, readFileSync(join(from, p.slice(lib.length)), "utf8").replace(/\n\/\/# sourceMappingURL=.*\n?$/, ""));

// the demos
const demos = JSON.parse(read("website/demos/demos.json")), esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
mkdirSync(join(site, "demos/core"), { recursive: true });
for (const f of ["core.js", "core.wasm"]) copyFileSync(join(root, "core/web", f), join(site, "demos/core", f));
const head = (title, text, url, css) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | OUMUA</title><meta name="description" content="${esc(text)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(text)}"><meta property="og:type" content="website"><meta property="og:url" content="https://oumua-lang.vercel.app${url}"><meta property="og:image" content="https://oumua-lang.vercel.app/ds/brand/og-image-1200x630.png"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/ds/favicon.svg" type="image/svg+xml"><meta name="theme-color" content="#08070D">
${css.map((c) => `<link rel="stylesheet" href="${c}">`).join("")}</head>
`;
const arrow = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4l7 11H3z"/></svg>';
for (const [i, d] of demos.entries()) {
  const next = demos[(i + 1) % demos.length]; copyFileSync(join(root, `examples/${d.example}.oum`), join(site, "demos", d.id, "program.oum"));
  writeFileSync(join(site, "demos", d.id, "index.html"), `${head(d.title, d.lead, `/demos/${d.id}/`, ["/ds/oumua.css", "/studio/studio.css", "/playground/playground.css", "/ds/site.css", "/demos/demo.css", ...(d.css ? [d.css] : [])])}<body data-demo="${d.id}"><header id="shell"></header>
<main class="rk">
<section class="rk-sky" id="stage" tabindex="-1" aria-labelledby="t"><canvas id="sky" role="img" aria-label="${esc(d.alt)}"></canvas>
<div class="rk-top"><h1 id="t">${esc(d.title)}</h1><p>${esc(d.lead)}</p></div>
<dl class="rk-num" id="nums"><div><dt></dt><dd></dd></div><div><dt></dt><dd></dd></div><div><dt></dt><dd></dd></div></dl>
<div class="rk-pad" id="pad" hidden>${["left", "up", "down", "right"].map((k) => `<button type="button" data-k="${k}" aria-label="${{ up: "Forward", down: "Back", left: "Turn left", right: "Turn right" }[k]}">${arrow}</button>`).join("")}</div>
<button class="o-btn" id="action" type="button" hidden></button>
<p class="rk-say" id="say" aria-live="polite"></p></section>
<section class="rk-code" aria-label="The program"><div class="rk-bar"><label for="option" id="option-label"></label><select class="o-input" id="option"></select><button class="o-btn" id="reset" type="button" disabled>Undo changes</button><button class="o-btn o-btn--primary" id="run" type="button">Run</button></div>
<div class="rk-controls" id="controls" role="group" aria-label="Conditions" hidden></div>
<div class="rk-edit" id="editor"></div><div class="rk-log" id="log" tabindex="0" aria-label="Messages"></div>
<p class="rk-note"><b>Try this:</b> ${d.try}<br><span id="fact"></span><a href="/docs/#/advanced/demos">How it works</a>, or go to the next one: <a href="/demos/${next.id}/">${esc(next.title)}</a>.</p></section>
</main><script type="module" src="/demos/demo.js"></script></body></html>
`);
}
writeFileSync(join(site, "demos/index.html"), `${head("Demos", "Seven programs written in Oumua: a living planet, a rocket, a rover, a satellite, a drone show, flyers that learn, and a 3D maze. Change the code and run them in your browser.", "/demos/", ["/ds/oumua.css", "/ds/site.css", "/demos/gallery.css"])}<body><header id="shell"></header>
<main class="gl"><h1>See what Oumua can&nbsp;do</h1><p class="gl-in">Seven worlds, each run by one Oumua program. Watch it, change the code beside it and run it again. It all happens in your browser.</p>
<div class="gl-list">
${demos.map((d) => `<a href="/demos/${d.id}/"><img src="/media/demos/${d.id}.webp" width="960" height="640"${d === demos[0] ? "" : ' loading="lazy"'} alt="${esc(d.alt)}"><h2>${esc(d.title)}</h2><p>${esc(d.card)}</p></a>`).join("\n")}
</div>
<section class="gl-end"><div><h2>Put Oumua in your own project</h2><p>These demos run on Oumua Core, a small engine you can add to a game, an app or a device. The worlds are simulations. The programs are real.</p></div><div class="cta"><a class="o-btn o-btn--primary big" href="/core/">Get Oumua Core</a><a class="o-btn big" href="/docs/#/advanced/demos">How the demos work</a></div></section></main>
<script type="module" src="/demos/gallery.js"></script></body></html>
`);

// Core's download: a plain .zip without compression, so the same files always give the same bytes
const version = /OUMUA_CORE_VERSION "([^"]+)"/.exec(read("core/oumua.h").toString())[1], top = `oumua-core-${version}/`;
const files = [["README.md", read("core/START.md")], ["LICENSE", read("LICENSE")], ...["oumua.h", "oumua.c", "natives.inc", "main.c", "examples/rocket.c"].map((f) => [f, read(`core/${f}`)]), ["examples/rocket_landing.oum", read("examples/rocket_landing.oum")], ["examples/rocket.oumb", Buffer.from(program("examples/rocket_landing.oum"))],
  ["web/core.js", read("core/web/core.js")], ["web/core.wasm", read("core/web/core.wasm")], ["web/index.html", read("core/web/example.html")], ["web/thermostat.oum", read("core/web/thermostat.oum")], ["web/thermostat.oumb", Buffer.from(program("core/web/thermostat.oum"))]];
const parts = [], index = []; let at = 0;
for (const [name, data] of files) {
  const n = Buffer.from(top + name), h = Buffer.alloc(30), c = Buffer.alloc(46), sum = crc32(data);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x5d99, 12); h.writeUInt32LE(sum, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(0x0314, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE((0o100644 << 16) >>> 0, 38); c.writeUInt32LE(at, 42);
  parts.push(h, n, data); index.push(c, n); at += 30 + n.length + data.length;
}
const dir = Buffer.concat(index), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
mkdirSync(join(site, "downloads"), { recursive: true }); writeFileSync(join(site, "downloads", `oumua-core-${version}.zip`), Buffer.concat([...parts, dir, end]));
console.log(`website is up to date: ${demos.length} demos, Core ${version} (${Math.round((at + dir.length) / 1000)} KB)`);
