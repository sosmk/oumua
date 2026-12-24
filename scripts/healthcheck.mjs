// Checks a running platform. Usage: npm run health [-- https://your-domain]   Exit code 0 = healthy.
const base = (process.argv[2] ?? process.env.OUMUA_PUBLIC_URL ?? "http://localhost:8787").replace(/\/$/, "");
const checks = [["/api/health", (r, b) => r.ok && b.includes('"ok":true')], ["/", (r) => r.ok], ["/studio/", (r) => r.ok], ["/docs/content/nav.json", (r) => r.ok], ["/api/billing/status", (r) => r.ok], ["/api/playground/config", (r) => r.ok]];
let bad = 0;
for (const [p, test] of checks) {
  try { const r = await fetch(base + p, { signal: AbortSignal.timeout(10_000) }); const b = await r.text(); const good = test(r, b); if (!good) bad++; console.log(`${good ? "✔" : "✖"} ${p} → ${r.status}`); }
  catch (e) { bad++; console.log(`✖ ${p} → ${e.message}`); }
}
console.log(bad ? `\n${bad} check(s) failed for ${base}` : `\nall checks passed for ${base}`);
process.exit(bad ? 1 : 0);
