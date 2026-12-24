export const KEYWORDS = new Set([
    "let", "var", "function", "return", "if", "else", "while", "for", "in", "break", "continue",
    "true", "false", "class", "interface", "implements", "init", "self", "import", "export",
    "as", "match", "async", "await", "extend", "namespace", "native", "fn",
]);
// Longest first.
const PUNCT = [
    "..=", "...", "->", "=>", "==", "!=", "<=", ">=", "&&", "||", "+=", "-=", "*=", "/=", "%=", "??", "..", "#{",
    "+", "-", "*", "/", "%", "=", "<", ">", "!", "(", ")", "{", "}", "[", "]", ",", ".", ":", ";", "?",
];
export function lex(source, file, diags, opts = {}) {
    const tokens = [];
    let i = 0;
    let line = opts.baseLine ?? 1;
    let col = opts.baseCol ?? 1;
    const base = opts.baseOffset ?? 0;
    let newlineBefore = true;
    let docBuf = [];
    const span = (start, sLine, sCol) => ({ file, line: sLine, col: sCol, offset: base + start, length: i - start });
    const advance = (n = 1) => {
        for (let k = 0; k < n; k++) {
            if (source[i] === "\n") {
                line++;
                col = 1;
            }
            else {
                col++;
            }
            i++;
        }
    };
    const push = (kind, value, start, sLine, sCol, extra = {}) => {
        const doc = docBuf.length ? docBuf.join("\n") : undefined;
        docBuf = [];
        tokens.push({ kind, value, span: span(start, sLine, sCol), newlineBefore, raw: source.slice(start, i), ...(doc ? { doc } : {}), ...extra });
        newlineBefore = false;
    };
    while (i < source.length) {
        const ch = source[i];
        if (ch === "\n") {
            newlineBefore = true;
            advance();
            continue;
        }
        if (ch === " " || ch === "\t" || ch === "\r") {
            advance();
            continue;
        }
        const start = i, sLine = line, sCol = col;
        // Comments: --[ block ]--, --- doc, -- line
        if (ch === "-" && source[i + 1] === "-") {
            if (source[i + 2] === "[") {
                const end = source.indexOf("]--", i + 3);
                if (end < 0) {
                    diags.error("E0101", "unterminated block comment", { file, line: sLine, col: sCol, offset: base + start, length: 3 }, "close it with ]--");
                    advance(source.length - i);
                }
                else {
                    advance(end + 3 - i);
                }
            }
            else {
                while (i < source.length && source[i] !== "\n")
                    advance();
                const text = source.slice(start, i);
                if (text.startsWith("---") && !text.startsWith("----"))
                    docBuf.push(text.slice(3).trim());
            }
            if (opts.keepComments) {
                const nl = newlineBefore;
                push("comment", source.slice(start, i), start, sLine, sCol);
                tokens[tokens.length - 1].newlineBefore = nl;
                newlineBefore = nl; // comments don't consume the newline flag for the next real token
            }
            continue;
        }
        if (isIdentStart(ch)) {
            while (i < source.length && isIdentPart(source[i]))
                advance();
            const text = source.slice(start, i);
            push(KEYWORDS.has(text) ? "keyword" : "ident", text, start, sLine, sCol);
            continue;
        }
        if (isDigit(ch)) {
            lexNumber(start, sLine, sCol);
            continue;
        }
        if (ch === '"') {
            lexString(start, sLine, sCol);
            continue;
        }
        const p = PUNCT.find((p) => source.startsWith(p, i));
        if (p) {
            advance(p.length);
            push("punct", p, start, sLine, sCol);
            continue;
        }
        advance();
        diags.error("E0102", `unexpected character '${ch}'`, span(start, sLine, sCol));
    }
    tokens.push({ kind: "eof", value: "", span: { file, line, col, offset: base + i, length: 0 }, newlineBefore: true, raw: "" });
    return tokens;
    function lexNumber(start, sLine, sCol) {
        let isFloat = false;
        if (source[i] === "0" && (source[i + 1] === "x" || source[i + 1] === "b")) {
            const radix = source[i + 1] === "x" ? 16 : 2;
            advance(2);
            const digStart = i;
            while (i < source.length && (/[0-9a-fA-F_]/.test(source[i])))
                advance();
            const digits = source.slice(digStart, i).replace(/_/g, "");
            const valid = radix === 16 ? /^[0-9a-fA-F]+$/.test(digits) : /^[01]+$/.test(digits);
            if (!valid)
                diags.error("E0103", "invalid numeric literal", span(start, sLine, sCol));
            push("int", valid ? BigInt((radix === 16 ? "0x" : "0b") + digits).toString() : "0", start, sLine, sCol);
            return;
        }
        while (i < source.length && (isDigit(source[i]) || source[i] === "_"))
            advance();
        // fractional part, but not range operator `..`
        if (source[i] === "." && isDigit(source[i + 1] ?? "")) {
            isFloat = true;
            advance();
            while (i < source.length && (isDigit(source[i]) || source[i] === "_"))
                advance();
        }
        if (source[i] === "e" || source[i] === "E") {
            const save = { i, line, col };
            advance();
            if (source[i] === "+" || source[i] === "-")
                advance();
            if (isDigit(source[i] ?? "")) {
                isFloat = true;
                while (i < source.length && isDigit(source[i]))
                    advance();
            }
            else {
                i = save.i;
                line = save.line;
                col = save.col;
            }
        }
        const text = source.slice(start, i).replace(/_/g, "");
        if (isIdentStart(source[i] ?? "")) {
            while (i < source.length && isIdentPart(source[i]))
                advance();
            diags.error("E0103", "invalid numeric literal", span(start, sLine, sCol));
        }
        push(isFloat ? "float" : "int", text, start, sLine, sCol);
    }
    function lexString(start, sLine, sCol) {
        advance(); // opening quote
        const parts = [];
        let buf = "";
        let closed = false;
        while (i < source.length) {
            const c = source[i];
            if (c === '"') {
                advance();
                closed = true;
                break;
            }
            if (c === "\n")
                break;
            if (c === "\\") {
                const escStart = i, eLine = line, eCol = col;
                advance();
                const e = source[i];
                const simple = { n: "\n", t: "\t", r: "\r", "0": "\0", "\\": "\\", '"': '"', $: "$" };
                if (e in simple) {
                    buf += simple[e];
                    advance();
                    continue;
                }
                if (e === "u" && source[i + 1] === "{") {
                    const close = source.indexOf("}", i);
                    const hex = close > 0 ? source.slice(i + 2, close) : "";
                    if (/^[0-9a-fA-F]{1,6}$/.test(hex) && parseInt(hex, 16) <= 0x10ffff) {
                        buf += String.fromCodePoint(parseInt(hex, 16));
                        advance(close + 1 - i);
                        continue;
                    }
                }
                advance();
                diags.error("E0104", `invalid escape sequence '\\${e ?? ""}'`, { file, line: eLine, col: eCol, offset: base + escStart, length: 2 });
                continue;
            }
            if (c === "$" && source[i + 1] === "{") {
                if (buf)
                    parts.push({ kind: "str", value: buf });
                buf = "";
                advance(2);
                const exprStart = i, xLine = line, xCol = col;
                let depth = 1;
                while (i < source.length && source[i] !== "\n") {
                    if (source[i] === "{")
                        depth++;
                    else if (source[i] === "}") {
                        depth--;
                        if (depth === 0)
                            break;
                    }
                    else if (source[i] === '"') { // nested string inside interpolation
                        advance();
                        while (i < source.length && source[i] !== '"' && source[i] !== "\n") {
                            if (source[i] === "\\")
                                advance();
                            advance();
                        }
                    }
                    advance();
                }
                if (source[i] !== "}") {
                    diags.error("E0105", "unterminated interpolation in string", span(start, sLine, sCol), "close it with }");
                    break;
                }
                parts.push({ kind: "expr", source: source.slice(exprStart, i), offset: base + exprStart, line: xLine, col: xCol });
                advance(); // }
                continue;
            }
            buf += c;
            advance();
        }
        if (!closed)
            diags.error("E0106", "unterminated string literal", span(start, sLine, sCol), 'add a closing "');
        if (parts.length === 0) {
            push("string", buf, start, sLine, sCol);
        }
        else {
            if (buf)
                parts.push({ kind: "str", value: buf });
            push("template", "", start, sLine, sCol, { parts });
        }
    }
}
function isDigit(c) { return c >= "0" && c <= "9"; }
function isIdentStart(c) { return (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_"; }
function isIdentPart(c) { return isIdentStart(c) || isDigit(c); }