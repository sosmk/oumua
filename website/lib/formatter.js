// `oumua format`: a token-based formatter. It re-indents by bracket depth, normalises spacing
// between tokens, collapses blank lines, and preserves comments and the author's line breaks.
// (An AST-based formatter with comment attachment is planned for Phase 3.)
import { DiagnosticBag } from "./diagnostics.js";
import { lex } from "./lexer.js";
const OPEN = new Set(["(", "[", "{", "#{"]);
const CLOSE = new Set([")", "]", "}"]);
const SPACED_BINARY = new Set(["=", "==", "!=", "<=", ">=", "&&", "||", "+=", "-=", "*=", "/=", "%=", "??", "->", "=>", "+", "/", "%"]);
const RANGE = new Set(["..", "..="]);
export function format(source, file = "<input>") {
    const diags = new DiagnosticBag();
    const tokens = lex(source, file, diags, { keepComments: true });
    if (diags.hasErrors)
        return { ok: false, output: source, errors: diags.items.map((d) => `${d.span.line}:${d.span.col}: ${d.message}`) };
    // Group tokens into source lines.
    const lines = [];
    let prevEndLine = 0;
    for (const t of tokens) {
        if (t.kind === "eof")
            break;
        if (!lines.length || t.newlineBefore) {
            lines.push({ tokens: [], blankBefore: lines.length > 0 && t.span.line - prevEndLine > 1 });
        }
        lines[lines.length - 1].tokens.push(t);
        prevEndLine = t.span.line + (t.raw ?? "").split("\n").length - 1;
    }
    const out = [];
    let depth = 0;
    for (const line of lines) {
        // Dedent for leading closers.
        let lead = 0;
        for (const t of line.tokens) {
            if (t.kind === "punct" && CLOSE.has(t.value))
                lead++;
            else
                break;
        }
        const indent = Math.max(0, depth - lead);
        if (line.blankBefore && out.length && out[out.length - 1] !== "")
            out.push("");
        out.push("    ".repeat(indent) + renderLine(line.tokens));
        for (const t of line.tokens) {
            if (t.kind !== "punct")
                continue;
            if (OPEN.has(t.value))
                depth++;
            else if (CLOSE.has(t.value))
                depth = Math.max(0, depth - 1);
        }
    }
    while (out.length && out[out.length - 1] === "")
        out.pop();
    return { ok: true, output: out.join("\n") + "\n", errors: [] };
}
function isValueEnd(t) {
    if (!t)
        return false;
    if (t.kind === "ident" || t.kind === "int" || t.kind === "float" || t.kind === "string" || t.kind === "template")
        return true;
    if (t.kind === "keyword")
        return ["true", "false", "self"].includes(t.value);
    return t.kind === "punct" && (t.value === ")" || t.value === "]" || t.value === "}" || t.value === "?");
}
function renderLine(tokens) {
    let s = "";
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        const text = t.raw ?? t.value;
        if (i === 0) {
            s += text;
            continue;
        }
        const p = tokens[i - 1];
        s += spaceBetween(p, t, tokens[i - 2]) ? " " + text : text;
    }
    return s.replace(/[ \t]+$/, "");
}
function hadSpace(a, b) {
    return b.span.offset > a.span.offset + a.span.length;
}
function spaceBetween(p, t, pp) {
    if (t.kind === "comment")
        return true;
    const pv = p.kind === "punct" ? p.value : "";
    const tv = t.kind === "punct" ? t.value : "";
    // Never a space before these.
    if ([",", ";", ":", ".", ")", "]"].includes(tv))
        return false;
    if (tv === "?")
        return !isValueEnd(p) && hadSpace(p, t);
    if (tv === "}")
        return pv !== "{" && pv !== "#{";
    // Never a space after these.
    if (pv === "." || pv === "(" || pv === "[")
        return false;
    if (pv === "{" || pv === "#{")
        return tv !== "}";
    if (pv === "," || pv === ";" || pv === ":")
        return true;
    // Unary operators.
    if ((pv === "-" || pv === "!") && !isValueEnd(pp))
        return false;
    // Calls and indexing bind tightly.
    if ((tv === "(" || tv === "[") && (isValueEnd(p) || (p.kind === "punct" && p.value === ">" && !hadSpace(p, t))))
        return false;
    if (tv === "(" && p.kind === "keyword" && p.value === "fn")
        return false;
    if (tv === "(" && p.kind === "keyword" && p.value === "init")
        return false;
    // Ranges are written tight: 0..10
    if (RANGE.has(tv) || RANGE.has(pv))
        return false;
    // Generic angle brackets vs comparison: keep the author's choice.
    if (tv === "<" || tv === ">" || pv === "<" || pv === ">")
        return hadSpace(p, t);
    if (tv === "*" || pv === "*")
        return true;
    if (SPACED_BINARY.has(tv) || SPACED_BINARY.has(pv))
        return true;
    if (tv === "-")
        return isValueEnd(p) ? true : hadSpace(p, t);
    if (tv === "!")
        return true;
    return true;
}