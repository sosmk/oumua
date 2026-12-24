import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { compile, compileSource, CompileResult } from "../src/compiler.js";
import { NodeHost } from "../src/host/node.js";
import { OumuaPanic } from "../src/runtime/values.js";
import { VM, VMOptions } from "../src/runtime/vm.js";
import type { BcProgram } from "../src/bytecode.js";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** NodeHost that captures output instead of writing to stdout. */
export class CaptureHost extends NodeHost {
  out = "";
  override write(text: string) { this.out += text; }
  override flush() {}
}

export const diskIO = { readFile: (p: string) => { try { return fs.readFileSync(p, "utf8"); } catch { return undefined; } } };

export function compileFile(file: string, testMode = false): CompileResult {
  return compile({ entry: file, io: diskIO, root: path.dirname(file), testMode });
}

export interface RunOutcome { out: string; panic?: OumuaPanic; codes: string[] }

export async function runProgram(program: BcProgram, opts: VMOptions = {}): Promise<{ out: string; panic?: OumuaPanic }> {
  const host = new CaptureHost();
  try {
    await new VM(program, host, opts).run();
    return { out: host.out };
  } catch (e) {
    if (e instanceof OumuaPanic) return { out: host.out, panic: e };
    throw e;
  }
}

/** Compile and run source text; returns stdout, panic, or diagnostic codes. */
export async function run(source: string, files: Record<string, string> = {}, opts: VMOptions = {}): Promise<RunOutcome> {
  const r = compileSource(source, { files });
  if (!r.ok) return { out: "", codes: r.diagnostics.map((d) => d.code) };
  const o = await runProgram(r.program!, opts);
  return { ...o, codes: [] };
}

export function codes(source: string): string[] {
  const r = compileSource(source);
  return r.diagnostics.map((d) => d.code);
}
