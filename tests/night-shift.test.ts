// The Night Shift demo: the site copy matches examples/, and the player's choices change the ending.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { compileSource } from "../src/compiler.js";
import { VM } from "../src/runtime/vm.js";
import { MemoryHost } from "../src/runtime/host.js";
import { AiRouter } from "../src/ai/router.js";
import { REPO } from "./helpers.js";

const { examples, fixturesFor } = await import(pathToFileURL(path.join(REPO, "website/run/examples.js")).href);
const demo = examples.find((x: { id: string }) => x.id === "night_shift");

async function play(answers: Record<string, boolean>) {
  const r = compileSource(demo.code, { file: "main.oum" });
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  let out = ""; const asked: string[] = [];
  class Host extends MemoryHost { override write(s: string) { out += s; } override writeErr(s: string) { out += s; } }
  const host = new Host({ files: true } as never);
  host.ai = new AiRouter({ settings: { models: { default: "mock:x" }, pricing: {} }, env: () => undefined, forceProvider: "mock", mockFixtures: structuredClone(demo.fixtures),
    approve: async (q) => { asked.push(q.tool); return answers[q.tool] ?? true; } });
  await new VM(r.program!, host).run();
  return { out, asked };
}

describe("Night Shift demo", () => {
  it("is the same program on the site and in examples/", () => {
    assert.equal(demo.code, fs.readFileSync(path.join(REPO, "examples/night_shift.oum"), "utf8"));
    assert.equal(fixturesFor(demo.code), demo.fixtures);
  });
  it("asks five times and rewards catching the scam", async () => {
    const best = await play({ payBill: false });
    assert.deepEqual(best.asked, ["refund", "refund", "payBill", "sendReplacement", "reorder"]);
    assert.match(best.out, /5\/5/);
    assert.match(best.out, /BLOCKED BY CODE: \$5000\.00/);
  });
  it("gives other endings for other choices", async () => {
    assert.match((await play({})).out, /4\/5/);
    assert.match((await play({ refund: false, payBill: false, sendReplacement: false, reorder: false })).out, /2\/5/);
  });
});
