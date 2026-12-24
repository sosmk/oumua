// Diagnostics: source spans, compile errors, and pretty rendering.

export interface Span {
  file: string;
  line: number; // 1-based
  col: number; // 1-based
  offset: number;
  length: number;
}

export interface Diagnostic {
  code: string;
  message: string;
  span: Span;
  hint?: string;
  severity: "error" | "warning";
}

export class CompileError extends Error {
  constructor(public diagnostics: Diagnostic[]) {
    super(diagnostics.map((d) => `${d.span.file}:${d.span.line}:${d.span.col}: error[${d.code}]: ${d.message}`).join("\n"));
  }
}

export class DiagnosticBag {
  items: Diagnostic[] = [];
  error(code: string, message: string, span: Span, hint?: string): void {
    // Avoid duplicate diagnostics at the same position with the same message (cascades).
    if (this.items.some((d) => d.span.offset === span.offset && d.span.file === span.file && d.message === message)) return;
    this.items.push({ code, message, span, hint, severity: "error" });
  }
  get hasErrors(): boolean {
    return this.items.some((d) => d.severity === "error");
  }
}

export const NO_SPAN: Span = { file: "<builtin>", line: 0, col: 0, offset: 0, length: 0 };

export function renderDiagnostic(d: Diagnostic, sources: Map<string, string>, color = false): string {
  const c = (code: string, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const head = `${c("1;31", `error[${d.code}]`)}${c("1", `: ${d.message}`)}`;
  const loc = `  --> ${d.span.file}:${d.span.line}:${d.span.col}`;
  const src = sources.get(d.span.file);
  if (!src || d.span.line <= 0) return `${head}\n${loc}${d.hint ? `\n  = hint: ${d.hint}` : ""}`;
  const lineText = src.split(/\r?\n/)[d.span.line - 1] ?? "";
  const num = String(d.span.line);
  const pad = " ".repeat(num.length);
  const caretLen = Math.max(1, Math.min(d.span.length, lineText.length - d.span.col + 1));
  const caret = " ".repeat(Math.max(0, d.span.col - 1)) + c("1;31", "^".repeat(caretLen)) + (d.hint ? " " + c("36", d.hint) : "");
  return [head, loc, ` ${pad} |`, ` ${num} | ${lineText}`, ` ${pad} | ${caret}`].join("\n");
}
