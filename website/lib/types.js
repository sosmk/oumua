// ---------- constructors ----------
export const T = {
    Integer: { k: "prim", name: "Integer" },
    Float: { k: "prim", name: "Float" },
    String: { k: "prim", name: "String" },
    Boolean: { k: "prim", name: "Boolean" },
    Void: { k: "prim", name: "Void" },
    Never: { k: "prim", name: "Never" },
    Error: { k: "error" },
    list: (elem) => ({ k: "list", elem }),
    map: (key, value) => ({ k: "map", key, value }),
    set: (elem) => ({ k: "set", elem }),
    optional: (inner) => ({ k: "optional", inner }),
    result: (ok, err) => ({ k: "result", ok, err }),
    task: (inner) => ({ k: "task", inner }),
    func: (params, ret) => ({ k: "func", params, ret }),
};
let nextVarId = 1;
let nextParamId = 1;
export function freshVar() { return { k: "var", id: nextVarId++ }; }
export function freshParam(name, bound) { return { k: "param", name, id: nextParamId++, bound }; }
export function prune(t) {
    while (t.k === "var" && t.ref)
        t = t.ref;
    return t;
}
export function isPrim(t, name) {
    t = prune(t);
    return t.k === "prim" && t.name === name;
}
export function isHashable(t) {
    t = prune(t);
    return t.k === "prim" && (t.name === "Integer" || t.name === "Float" || t.name === "String" || t.name === "Boolean");
}
export function containsUnbound(t) {
    t = prune(t);
    switch (t.k) {
        case "var": return true;
        case "list":
        case "set": return containsUnbound(t.elem);
        case "map": return containsUnbound(t.key) || containsUnbound(t.value);
        case "optional":
        case "task": return containsUnbound(t.inner);
        case "result": return containsUnbound(t.ok) || containsUnbound(t.err);
        case "func": return t.params.some(containsUnbound) || containsUnbound(t.ret);
        case "class":
        case "iface": return t.args.some(containsUnbound);
        default: return false;
    }
}
export function occurs(v, t) {
    t = prune(t);
    if (t === v)
        return true;
    switch (t.k) {
        case "list":
        case "set": return occurs(v, t.elem);
        case "map": return occurs(v, t.key) || occurs(v, t.value);
        case "optional":
        case "task": return occurs(v, t.inner);
        case "result": return occurs(v, t.ok) || occurs(v, t.err);
        case "func": return t.params.some((p) => occurs(v, p)) || occurs(v, t.ret);
        case "class":
        case "iface": return t.args.some((a) => occurs(v, a));
        default: return false;
    }
}
/** Unify two types, binding inference variables. Undoes partial bindings on failure. */
export function unify(a, b) {
    const trail = [];
    const ok = unifyInner(a, b, trail);
    if (!ok)
        for (const v of trail)
            v.ref = undefined;
    return ok;
}
function unifyInner(a, b, trail) {
    a = prune(a);
    b = prune(b);
    if (a === b)
        return true;
    if (a.k === "error" || b.k === "error")
        return true;
    if (a.k === "var") {
        if (occurs(a, b))
            return false;
        a.ref = b;
        trail.push(a);
        return true;
    }
    if (b.k === "var")
        return unifyInner(b, a, trail);
    if (a.k !== b.k)
        return false;
    switch (a.k) {
        case "prim": return a.name === b.name;
        case "list":
        case "set": return unifyInner(a.elem, b.elem, trail);
        case "map": {
            const bb = b;
            return unifyInner(a.key, bb.key, trail) && unifyInner(a.value, bb.value, trail);
        }
        case "optional":
        case "task": return unifyInner(a.inner, b.inner, trail);
        case "result": {
            const bb = b;
            return unifyInner(a.ok, bb.ok, trail) && unifyInner(a.err, bb.err, trail);
        }
        case "func": {
            const bb = b;
            if (a.params.length !== bb.params.length)
                return false;
            return a.params.every((p, i) => unifyInner(p, bb.params[i], trail)) && unifyInner(a.ret, bb.ret, trail);
        }
        case "class":
        case "iface": {
            const bb = b;
            if (a.sym !== bb.sym)
                return false;
            return a.args.every((x, i) => unifyInner(x, bb.args[i], trail));
        }
        case "param": return a.id === b.id;
    }
    return false;
}
export function substitute(t, m) {
    if (m.size === 0)
        return t;
    t = prune(t);
    switch (t.k) {
        case "param": return m.get(t.id) ?? t;
        case "list": return T.list(substitute(t.elem, m));
        case "set": return T.set(substitute(t.elem, m));
        case "map": return T.map(substitute(t.key, m), substitute(t.value, m));
        case "optional": return T.optional(substitute(t.inner, m));
        case "task": return T.task(substitute(t.inner, m));
        case "result": return T.result(substitute(t.ok, m), substitute(t.err, m));
        case "func": return T.func(t.params.map((p) => substitute(p, m)), substitute(t.ret, m));
        case "class": return { k: "class", sym: t.sym, args: t.args.map((a) => substitute(a, m)) };
        case "iface": return { k: "iface", sym: t.sym, args: t.args.map((a) => substitute(a, m)) };
        default: return t;
    }
}
export function typeToString(t) {
    t = prune(t);
    switch (t.k) {
        case "prim": return t.name;
        case "list": return `List<${typeToString(t.elem)}>`;
        case "set": return `Set<${typeToString(t.elem)}>`;
        case "map": return `Map<${typeToString(t.key)}, ${typeToString(t.value)}>`;
        case "optional": return `${typeToString(t.inner)}?`;
        case "result": return `Result<${typeToString(t.ok)}, ${typeToString(t.err)}>`;
        case "task": return `Task<${typeToString(t.inner)}>`;
        case "func": return `(${t.params.map(typeToString).join(", ")}) -> ${typeToString(t.ret)}`;
        case "class":
        case "iface": return t.args.length ? `${t.sym.name}<${t.args.map(typeToString).join(", ")}>` : t.sym.name;
        case "param": return t.name;
        case "var": return "_";
        case "error": return "<error>";
    }
}