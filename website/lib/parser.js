import { DiagnosticBag } from "./diagnostics.js";
import { lex } from "./lexer.js";
class ParseAbort extends Error {
}
const ASSIGN_OPS = new Set(["=", "+=", "-=", "*=", "/=", "%="]);
export function parse(source, file, diags) {
    const tokens = lex(source, file, diags);
    return new Parser(tokens, file, diags).parseProgram();
}
export class Parser {
    tokens;
    file;
    diags;
    pos = 0;
    stdMode = false;
    constructor(tokens, file, diags) {
        this.tokens = tokens;
        this.file = file;
        this.diags = diags;
    }
    setStdMode(v) { this.stdMode = v; return this; }
    // ---------- token helpers ----------
    get tok() { return this.tokens[this.pos]; }
    atEof() { return this.tokens[this.pos].kind === "eof"; }
    peek(n = 1) { return this.tokens[Math.min(this.pos + n, this.tokens.length - 1)]; }
    is(value, kind) {
        const t = this.tok;
        return t.value === value && (kind ? t.kind === kind : t.kind === "punct" || t.kind === "keyword");
    }
    next() { const t = this.tok; if (t.kind !== "eof")
        this.pos++; return t; }
    eat(value) { if (this.is(value)) {
        this.pos++;
        return true;
    } return false; }
    expect(value, what) {
        if (this.is(value))
            return this.next();
        this.fail("E0201", `expected '${value}'${what ? " " + what : ""}, found ${describe(this.tok)}`, this.tok.span);
    }
    expectIdent(what) {
        if (this.tok.kind === "ident")
            return this.next();
        this.fail("E0202", `expected ${what}, found ${describe(this.tok)}`, this.tok.span);
    }
    fail(code, msg, span, hint) {
        this.diags.error(code, msg, span, hint);
        throw new ParseAbort();
    }
    join(a, b) {
        return { file: a.file, line: a.line, col: a.col, offset: a.offset, length: Math.max(a.length, b.offset + b.length - a.offset) };
    }
    prevSpan() { return this.tokens[Math.max(0, this.pos - 1)].span; }
    // Synchronise after an error: skip to the start of the next plausible item/statement.
    recover(depthStart) {
        let depth = depthStart;
        while (this.tok.kind !== "eof") {
            const t = this.next();
            if (t.value === "{" && t.kind === "punct")
                depth++;
            if (t.value === "}" && t.kind === "punct") {
                depth--;
                if (depth <= 0)
                    return;
            }
            if (depth === 0 && this.tok.newlineBefore)
                return;
        }
    }
    endStatement() {
        if (this.eat(";"))
            return;
        if (this.tok.newlineBefore || this.is("}") || this.tok.kind === "eof")
            return;
        this.fail("E0203", `expected end of statement, found ${describe(this.tok)}`, this.tok.span, "put each statement on its own line or separate with ';'");
    }
    // ---------- program ----------
    parseProgram() {
        const items = [];
        while (this.tok.kind !== "eof") {
            const start = this.pos;
            try {
                const item = this.parseItem();
                if (item)
                    items.push(item);
            }
            catch (e) {
                if (!(e instanceof ParseAbort))
                    throw e;
                if (this.pos === start)
                    this.next();
                this.recover(0);
            }
        }
        return { file: this.file, items };
    }
    parseItem() {
        const t = this.tok;
        if (this.eat(";"))
            return null;
        if (t.kind === "keyword") {
            switch (t.value) {
                case "export": {
                    this.next();
                    if (t.doc && !this.tok.doc)
                        this.tok.doc = t.doc;
                    const item = this.parseItem();
                    if (!item || !("kind" in item) || !["function", "class", "interface", "let", "ai"].includes(item.kind)) {
                        this.fail("E0204", "only functions, classes, interfaces, AI declarations and bindings can be exported", t.span);
                    }
                    item.exported = true;
                    return item;
                }
                case "async":
                case "function": return this.parseFunction(false);
                case "class": return this.parseClass();
                case "interface": return this.parseInterface();
                case "import": return this.parseImport();
                case "extend": return this.parseExtend();
                case "namespace": return this.parseNamespace();
                case "native":
                    if (!this.stdMode)
                        this.fail("E0205", "'native' declarations are only allowed in the standard library", t.span);
                    this.next();
                    return this.parseFunction(true);
            }
        }
        if (t.kind === "ident" && t.value === "test" && this.peek().kind === "string")
            return this.parseTest();
        if (t.kind === "ident" && t.value === "tool" && (this.peek().value === "function" || this.peek().value === "async") && this.peek().kind === "keyword") {
            this.next();
            const f = this.parseFunction(false, true, t.doc);
            f.isTool = true;
            return f;
        }
        if (t.kind === "ident" && t.value === "ai" && this.peek().kind === "ident" && (this.peek().value === "task" || this.peek().value === "agent")) {
            return this.parseAiDecl();
        }
        return this.parseStatement();
    }
    parseAiDecl() {
        const start = this.next().span; // ai
        const aiKind = this.next().value;
        const name = this.expectIdent(`${aiKind} name`);
        if (this.is("<"))
            this.fail("E0344", `AI ${aiKind}s cannot be generic`, this.tok.span);
        if (!this.is("("))
            this.fail("E0354", `ai ${aiKind} '${name.value}' needs a parameter list and an output type`, this.tok.span, `write: ai ${aiKind} ${name.value}(input: String) -> Output { instructions: "..." }`);
        const params = this.parseParams();
        if (!this.is("->"))
            this.fail("E0345", `ai ${aiKind} '${name.value}' needs an output type`, this.tok.span, `write: ai ${aiKind} ${name.value}(...) -> OutputType { ... }`);
        this.next();
        const ret = this.parseType();
        this.expect("{", `to start the ${aiKind} configuration`);
        const fields = [];
        while (!this.is("}") && !this.atEof()) {
            if (this.eat(",") || this.eat(";"))
                continue;
            const f = this.tok;
            if (f.kind !== "ident" && f.kind !== "keyword")
                this.fail("E0346", `expected a configuration field name, found ${describe(f)}`, f.span);
            this.next();
            this.expect(":", `after '${f.value}'`);
            const value = this.parseExpr();
            fields.push({ name: f.value, value, span: f.span });
            if (!this.is("}") && !this.is(",") && !this.is(";") && !this.tok.newlineBefore)
                this.fail("E0346", `expected a new line after field '${f.value}'`, this.tok.span);
        }
        this.expect("}", `to close the ${aiKind} configuration`);
        return { kind: "ai", aiKind, name: name.value, params, ret, fields, exported: false, span: this.join(start, name.span) };
    }
    skipBalanced() {
        while (this.tok.kind !== "eof" && !this.is("{")) {
            if (this.tok.newlineBefore && this.pos > 0)
                return;
            this.next();
        }
        if (!this.is("{"))
            return;
        let depth = 0;
        do {
            const t = this.next();
            if (t.value === "{")
                depth++;
            else if (t.value === "}")
                depth--;
        } while (depth > 0 && this.tok.kind !== "eof");
    }
    parseTypeParams() {
        const out = [];
        if (!this.eat("<"))
            return out;
        do {
            const n = this.expectIdent("type parameter name");
            const bound = this.eat(":") ? this.parseType() : undefined;
            out.push({ name: n.value, bound, span: n.span });
        } while (this.eat(","));
        this.expect(">", "to close type parameters");
        return out;
    }
    parseParams(allowUntyped = false) {
        const params = [];
        this.expect("(");
        if (!this.is(")")) {
            do {
                if (this.is(")"))
                    break;
                const n = this.expectIdent("parameter name");
                let type;
                if (this.eat(":"))
                    type = this.parseType();
                else if (!allowUntyped)
                    this.fail("E0206", `parameter '${n.value}' needs a type annotation`, n.span, `write ${n.value}: Type`);
                params.push({ name: n.value, type, span: n.span });
            } while (this.eat(","));
        }
        this.expect(")", "to close parameter list");
        return params;
    }
    parseFunction(isNative, requireBody = true, doc) {
        doc ??= this.tok.doc;
        const start = this.tok.span;
        const isAsync = this.eat("async");
        this.expect("function");
        const name = this.expectIdent("function name");
        const typeParams = this.parseTypeParams();
        const params = this.parseParams();
        const ret = this.eat("->") ? this.parseType() : undefined;
        let body;
        if (!isNative && requireBody)
            body = this.parseBlock();
        else if (!isNative && this.is("{"))
            body = this.parseBlock();
        return { kind: "function", name: name.value, typeParams, params, ret, body, isAsync, isNative, exported: false, doc, span: this.join(start, name.span) };
    }
    parseClass() {
        const start = this.next().span;
        const name = this.expectIdent("class name");
        const typeParams = this.parseTypeParams();
        const impls = [];
        if (this.eat("implements")) {
            do
                impls.push(this.parseType());
            while (this.eat(","));
        }
        this.expect("{", "to start class body");
        const cls = { kind: "class", name: name.value, typeParams, implements: impls, fields: [], methods: [], exported: false, span: this.join(start, name.span) };
        while (!this.is("}") && this.tok.kind !== "eof") {
            if (this.eat(";"))
                continue;
            const t = this.tok;
            if (this.is("let") || this.is("var")) {
                const mutable = this.next().value === "var";
                const fname = this.expectIdent("field name");
                this.expect(":", "(fields need a type annotation)");
                const type = this.parseType();
                const init = this.eat("=") ? this.parseExpr() : undefined;
                cls.fields.push({ name: fname.value, mutable, type, init, span: fname.span });
                this.endStatement();
            }
            else if (this.is("init")) {
                if (cls.init)
                    this.diags.error("E0207", "a class can have only one init", t.span);
                this.next();
                const params = this.parseParams();
                const body = this.parseBlock();
                cls.init = { kind: "function", name: "init", typeParams: [], params, body, isAsync: false, isNative: false, exported: false, span: t.span };
            }
            else if (this.is("function") || this.is("async")) {
                cls.methods.push(this.parseFunction(false));
            }
            else {
                this.fail("E0208", `expected field, init or method in class body, found ${describe(t)}`, t.span);
            }
        }
        this.expect("}", "to close class body");
        return cls;
    }
    parseInterface() {
        const start = this.next().span;
        const name = this.expectIdent("interface name");
        const typeParams = this.parseTypeParams();
        this.expect("{");
        const methods = [];
        while (!this.is("}") && this.tok.kind !== "eof") {
            if (this.eat(";"))
                continue;
            const f = this.parseFunction(false, false);
            if (f.body)
                this.diags.error("E0209", "interface methods cannot have a body in v0.1", f.span);
            methods.push(f);
        }
        this.expect("}");
        return { kind: "interface", name: name.value, typeParams, methods, exported: false, span: this.join(start, name.span) };
    }
    parseExtend() {
        const start = this.next().span;
        if (!this.stdMode)
            this.fail("E0205", "'extend' blocks are only allowed in the standard library in v0.1", start);
        const target = this.parseType();
        this.expect("{");
        const methods = [];
        while (!this.is("}") && this.tok.kind !== "eof") {
            if (this.eat(";"))
                continue;
            const native = this.eat("native");
            methods.push(this.parseFunction(native));
        }
        this.expect("}");
        return { kind: "extend", target, methods, span: start };
    }
    parseNamespace() {
        const start = this.next().span;
        if (!this.stdMode)
            this.fail("E0205", "'namespace' blocks are only allowed in the standard library in v0.1", start);
        const name = this.expectIdent("namespace name");
        this.expect("{");
        const ns = { kind: "namespace", name: name.value, functions: [], bindings: [], span: start };
        while (!this.is("}") && this.tok.kind !== "eof") {
            if (this.eat(";"))
                continue;
            if (this.is("let")) {
                ns.bindings.push(this.parseLet());
                continue;
            }
            const native = this.eat("native");
            ns.functions.push(this.parseFunction(native));
        }
        this.expect("}");
        return ns;
    }
    parseImport() {
        const start = this.next().span;
        this.expect("{", "after import");
        const names = [];
        if (!this.is("}")) {
            do {
                if (this.is("}"))
                    break;
                const n = this.expectIdent("imported name");
                const alias = this.eat("as") ? this.expectIdent("alias").value : n.value;
                names.push({ name: n.value, alias, span: n.span });
            } while (this.eat(","));
        }
        this.expect("}");
        if (!(this.tok.kind === "ident" && this.tok.value === "from"))
            this.fail("E0201", `expected 'from', found ${describe(this.tok)}`, this.tok.span);
        this.next();
        const p = this.next();
        if (p.kind !== "string")
            this.fail("E0210", "expected module path string", p.span, 'e.g. import { x } from "./utils"');
        this.endStatement();
        return { kind: "import", names, path: p.value, span: start };
    }
    parseTest() {
        const start = this.next().span;
        const name = this.next();
        if (name.kind !== "string")
            this.fail("E0211", "expected test name string", name.span);
        return { kind: "test", name: name.value, body: this.parseBlock(), span: start };
    }
    // ---------- types ----------
    parseType() {
        let t = this.parseBaseType();
        while (this.is("?") && !this.tok.newlineBefore) {
            const q = this.next();
            t = { kind: "optional", inner: t, span: this.join(t.span, q.span) };
        }
        return t;
    }
    parseBaseType() {
        const start = this.tok.span;
        if (this.eat("(")) {
            const params = [];
            if (!this.is(")")) {
                do
                    params.push(this.parseType());
                while (this.eat(","));
            }
            this.expect(")");
            this.expect("->", "in function type");
            const ret = this.parseType();
            return { kind: "func", params, ret, span: this.join(start, ret.span) };
        }
        const name = this.expectIdent("type name");
        const args = [];
        if (this.is("<") && !this.tok.newlineBefore) {
            this.next();
            do
                args.push(this.parseType());
            while (this.eat(","));
            this.expect(">", "to close type arguments");
        }
        return { kind: "named", name: name.value, args, span: this.join(start, this.prevSpan()) };
    }
    // ---------- statements ----------
    parseBlock() {
        const open = this.expect("{", "to start block");
        const stmts = [];
        while (!this.is("}") && this.tok.kind !== "eof") {
            const start = this.pos;
            try {
                const s = this.parseStatement();
                if (s)
                    stmts.push(s);
            }
            catch (e) {
                if (!(e instanceof ParseAbort))
                    throw e;
                if (this.pos === start)
                    this.next();
                // skip to the next line inside this block
                while (!this.atEof() && !this.tok.newlineBefore && !this.is("}"))
                    this.next();
            }
        }
        const close = this.expect("}", "to close block");
        return { kind: "block", stmts, span: this.join(open.span, close.span) };
    }
    parseLet() {
        const kw = this.next();
        const name = this.expectIdent("variable name");
        const type = this.eat(":") ? this.parseType() : undefined;
        if (!this.is("="))
            this.fail("E0212", `binding '${name.value}' must be initialised`, name.span, `write ${kw.value} ${name.value} = value`);
        this.next();
        const init = this.parseExpr();
        this.endStatement();
        return { kind: "let", name: name.value, mutable: kw.value === "var", type, init, exported: false, span: this.join(kw.span, name.span) };
    }
    parseStatement() {
        const t = this.tok;
        if (this.eat(";"))
            return null;
        if (t.kind === "keyword") {
            switch (t.value) {
                case "let":
                case "var": return this.parseLet();
                case "return": {
                    this.next();
                    let value;
                    if (!this.tok.newlineBefore && !this.is("}") && !this.is(";") && this.tok.kind !== "eof")
                        value = this.parseExpr();
                    this.endStatement();
                    return { kind: "return", value, span: t.span };
                }
                case "break":
                    this.next();
                    this.endStatement();
                    return { kind: "break", span: t.span };
                case "continue":
                    this.next();
                    this.endStatement();
                    return { kind: "continue", span: t.span };
                case "if": return this.parseIf();
                case "while": {
                    this.next();
                    const cond = this.parseExpr();
                    const body = this.parseBlock();
                    return { kind: "while", cond, body, span: t.span };
                }
                case "for": {
                    this.next();
                    const name = this.expectIdent("loop variable");
                    this.expect("in");
                    const iterable = this.parseExpr();
                    const body = this.parseBlock();
                    return { kind: "for", name: name.value, iterable, body, span: this.join(t.span, name.span) };
                }
                case "function":
                case "class":
                case "interface":
                case "import":
                case "export":
                case "async":
                    this.fail("E0213", `'${t.value}' declarations are only allowed at the top level of a module`, t.span);
            }
        }
        if (this.is("{")) {
            // A bare block at statement position.
            return this.parseBlock();
        }
        const expr = this.parseExpr();
        if (this.tok.kind === "punct" && ASSIGN_OPS.has(this.tok.value) && !this.tok.newlineBefore) {
            const op = this.next().value;
            if (expr.kind !== "ident" && expr.kind !== "member" && expr.kind !== "index") {
                this.diags.error("E0214", "invalid assignment target", expr.span);
            }
            const value = this.parseExpr();
            this.endStatement();
            return { kind: "assign", target: expr, op, value, span: expr.span };
        }
        this.endStatement();
        if (expr.kind === "match")
            expr.asStatement = true;
        return { kind: "expr", expr, span: expr.span };
    }
    parseIf() {
        const t = this.next();
        const cond = this.parseExpr();
        const then = this.parseBlock();
        let els;
        if (this.is("else")) {
            this.next();
            els = this.is("if") ? this.parseIf() : this.parseBlock();
        }
        return { kind: "if", cond, then, else: els, span: t.span };
    }
    // ---------- expressions ----------
    parseExpr() {
        const lo = this.parseCoalesce();
        if ((this.is("..") || this.is("..=")) && !this.tok.newlineBefore) {
            const inclusive = this.next().value === "..=";
            const hi = this.parseCoalesce();
            return { kind: "range", lo, hi, inclusive, span: this.join(lo.span, hi.span) };
        }
        return lo;
    }
    binaryLevel(ops, nextLevel) {
        let left = nextLevel();
        while (this.tok.kind === "punct" && ops.includes(this.tok.value) && !this.tok.newlineBefore) {
            const op = this.next().value;
            const right = nextLevel();
            left = { kind: "binary", op, left, right, span: this.join(left.span, right.span) };
        }
        return left;
    }
    parseCoalesce = () => this.binaryLevel(["??"], this.parseOr);
    parseOr = () => this.binaryLevel(["||"], this.parseAnd);
    parseAnd = () => this.binaryLevel(["&&"], this.parseEquality);
    parseEquality = () => this.binaryLevel(["==", "!="], this.parseCompare);
    parseCompare = () => {
        const left = this.binaryLevel(["<", "<=", ">", ">="], this.parseAdditive);
        return left;
    };
    parseAdditive = () => this.binaryLevel(["+", "-"], this.parseTerm);
    parseTerm = () => this.binaryLevel(["*", "/", "%"], this.parseUnary);
    parseUnary = () => {
        const t = this.tok;
        if (this.is("-") || this.is("!")) {
            this.next();
            const operand = this.parseUnary();
            // Fold negative numeric literals so that -9223372036854775808 is representable.
            if (t.value === "-" && operand.kind === "int")
                return { kind: "int", value: -operand.value, span: this.join(t.span, operand.span) };
            if (t.value === "-" && operand.kind === "float")
                return { kind: "float", value: -operand.value, span: this.join(t.span, operand.span) };
            return { kind: "unary", op: t.value, operand, span: this.join(t.span, operand.span) };
        }
        if (this.is("await")) {
            this.next();
            const operand = this.parseUnary();
            return { kind: "await", operand, span: this.join(t.span, operand.span) };
        }
        return this.parsePostfix();
    };
    parsePostfix() {
        let e = this.parsePrimary();
        for (;;) {
            if (this.is("(") && !this.tok.newlineBefore) {
                this.next();
                const args = [];
                if (!this.is(")")) {
                    do {
                        if (this.is(")"))
                            break;
                        args.push(this.parseExpr());
                    } while (this.eat(","));
                }
                const close = this.expect(")", "to close argument list");
                e = { kind: "call", callee: e, args, span: this.join(e.span, close.span) };
            }
            else if (this.is(".")) {
                this.next();
                const name = this.tok;
                if (name.kind !== "ident" && name.kind !== "keyword")
                    this.fail("E0215", `expected member name after '.', found ${describe(name)}`, name.span);
                this.next();
                const member = { kind: "member", object: e, name: name.value, span: this.join(e.span, name.span) };
                if (this.is("<") && !this.tok.newlineBefore) {
                    const typeArgs = this.tryParseCallTypeArgs();
                    if (typeArgs)
                        member.typeArgs = typeArgs;
                }
                e = member;
            }
            else if (this.is("[") && !this.tok.newlineBefore) {
                this.next();
                const index = this.parseExpr();
                const close = this.expect("]");
                e = { kind: "index", object: e, index, span: this.join(e.span, close.span) };
            }
            else if (this.is("?") && !this.tok.newlineBefore) {
                const q = this.next();
                e = { kind: "try", operand: e, span: this.join(e.span, q.span) };
            }
            else
                break;
        }
        return e;
    }
    parsePrimary() {
        const t = this.tok;
        switch (t.kind) {
            case "int": {
                this.next();
                return { kind: "int", value: BigInt(t.value), span: t.span };
            }
            case "float":
                this.next();
                return { kind: "float", value: Number(t.value), span: t.span };
            case "string":
                this.next();
                return { kind: "string", value: t.value, span: t.span };
            case "template": {
                this.next();
                const parts = [];
                for (const p of t.parts) {
                    if (p.kind === "str")
                        parts.push(p.value);
                    else {
                        const sub = lex(p.source, this.file, this.diags, { baseOffset: p.offset, baseLine: p.line, baseCol: p.col });
                        const sp = new Parser(sub, this.file, this.diags);
                        if (sub.length === 1)
                            this.fail("E0216", "empty interpolation '${}'", t.span);
                        const ex = sp.parseExpr();
                        if (sp.tok.kind !== "eof")
                            this.fail("E0217", "unexpected tokens in string interpolation", sp.tok.span);
                        parts.push(ex);
                    }
                }
                return { kind: "template", parts, span: t.span };
            }
            case "ident": {
                this.next();
                // Explicit type args: Name<T, U>(...) — speculative.
                if (this.is("<") && !this.tok.newlineBefore) {
                    const typeArgs = this.tryParseCallTypeArgs();
                    if (typeArgs)
                        return { kind: "ident", name: t.value, typeArgs, span: t.span };
                }
                return { kind: "ident", name: t.value, span: t.span };
            }
            case "keyword":
                switch (t.value) {
                    case "true":
                    case "false":
                        this.next();
                        return { kind: "bool", value: t.value === "true", span: t.span };
                    case "self":
                        this.next();
                        return { kind: "self", span: t.span };
                    case "fn": return this.parseLambda();
                    case "match": return this.parseMatch();
                    case "if":
                        this.fail("E0218", "'if' is a statement in OUMUA, not an expression", t.span, "use match for value selection, e.g. match cond { true => a, false => b }");
                }
                break;
            case "punct":
                switch (t.value) {
                    case "(": {
                        this.next();
                        const e = this.parseExpr();
                        this.expect(")");
                        return e;
                    }
                    case "[": {
                        this.next();
                        const items = [];
                        while (!this.is("]") && this.tok.kind !== "eof") {
                            items.push(this.parseExpr());
                            if (!this.eat(","))
                                break;
                        }
                        const close = this.expect("]", "to close list literal");
                        return { kind: "list", items, span: this.join(t.span, close.span) };
                    }
                    case "#{": {
                        this.next();
                        const items = [];
                        while (!this.is("}") && this.tok.kind !== "eof") {
                            items.push(this.parseExpr());
                            if (!this.eat(","))
                                break;
                        }
                        const close = this.expect("}", "to close set literal");
                        return { kind: "set", items, span: this.join(t.span, close.span) };
                    }
                    case "{": {
                        this.next();
                        const entries = [];
                        while (!this.is("}") && this.tok.kind !== "eof") {
                            const key = this.parseExpr();
                            this.expect(":", "between map key and value");
                            const value = this.parseExpr();
                            entries.push({ key, value });
                            if (!this.eat(","))
                                break;
                        }
                        const close = this.expect("}", "to close map literal");
                        return { kind: "map", entries, span: this.join(t.span, close.span) };
                    }
                }
        }
        this.fail("E0219", `expected expression, found ${describe(t)}`, t.span);
    }
    tryParseCallTypeArgs() {
        const save = this.pos;
        const savedDiags = this.diags;
        const scratch = new DiagnosticBag();
        this.diags = scratch;
        try {
            this.next(); // <
            const args = [];
            do
                args.push(this.parseType());
            while (this.eat(","));
            if (!this.is(">"))
                throw new ParseAbort();
            this.next();
            if (!this.is("(") || this.tok.newlineBefore)
                throw new ParseAbort();
            return args;
        }
        catch (e) {
            if (!(e instanceof ParseAbort))
                throw e;
            this.pos = save;
            return null;
        }
        finally {
            this.diags = savedDiags;
        }
    }
    parseLambda() {
        const start = this.next().span; // fn
        const params = this.parseParams(true);
        const ret = this.eat("->") ? this.parseType() : undefined;
        let body;
        if (this.eat("=>"))
            body = this.parseExpr();
        else
            body = this.parseBlock();
        return { kind: "lambda", params, ret, body, span: this.join(start, body.span) };
    }
    parseMatch() {
        const start = this.next().span;
        const subject = this.parseExpr();
        this.expect("{", "to start match arms");
        const arms = [];
        while (!this.is("}") && this.tok.kind !== "eof") {
            const pattern = this.parsePattern();
            this.expect("=>", "after match pattern");
            const body = this.is("{") ? this.parseBlock() : this.parseExpr();
            arms.push({ pattern, body, span: pattern.span });
            if (!this.eat(",") && !this.is("}") && !this.tok.newlineBefore) {
                this.fail("E0220", `expected ',' or newline between match arms, found ${describe(this.tok)}`, this.tok.span);
            }
        }
        const close = this.expect("}", "to close match");
        if (arms.length === 0)
            this.diags.error("E0221", "match must have at least one arm", start);
        return { kind: "match", subject, arms, span: this.join(start, close.span) };
    }
    parsePattern() {
        const t = this.tok;
        if (t.kind === "ident") {
            if (t.value === "_") {
                this.next();
                return { kind: "wildcard", span: t.span };
            }
            if (t.value === "None") {
                this.next();
                return { kind: "none", span: t.span };
            }
            if ((t.value === "Some" || t.value === "Ok" || t.value === "Err") && this.peek().value === "(") {
                this.next();
                this.next();
                const inner = this.parsePattern();
                this.expect(")");
                return { kind: "variant", tag: t.value, inner, span: t.span };
            }
            this.next();
            return { kind: "bind", name: t.value, span: t.span };
        }
        if (t.kind === "int" || t.kind === "float" || t.kind === "string" || (t.kind === "keyword" && (t.value === "true" || t.value === "false")) || t.value === "-") {
            const value = this.parseUnary();
            if (!["int", "float", "string", "bool"].includes(value.kind))
                this.fail("E0222", "invalid literal pattern", value.span);
            return { kind: "literal", value, span: value.span };
        }
        this.fail("E0223", `expected pattern, found ${describe(t)}`, t.span);
    }
}
function describe(t) {
    switch (t.kind) {
        case "eof": return "end of file";
        case "ident": return `identifier '${t.value}'`;
        case "keyword": return `keyword '${t.value}'`;
        case "int":
        case "float": return `number ${t.value}`;
        case "string":
        case "template": return "string literal";
        default: return `'${t.value}'`;
    }
}