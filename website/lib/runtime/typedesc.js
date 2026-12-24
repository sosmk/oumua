import { NONE, OErr, OObject, OOk, OSome, INT_MAX, INT_MIN } from "./values.js";
export class DecodeError extends Error {
}
const cache = new Map();
export function parseDesc(text) {
    let d = cache.get(text);
    if (!d) {
        d = JSON.parse(text);
        cache.set(text, d);
    }
    return d;
}
function subst(d, args) {
    if (typeof d === "string")
        return d;
    switch (d[0]) {
        case "p": return args[d[1]] ?? "v";
        case "c": return ["c", d[1], d[2].map((a) => subst(a, args))];
        case "m":
        case "r": return [d[0], subst(d[1], args), subst(d[2], args)];
        default: return [d[0], subst(d[1], args)];
    }
}
export function descToString(d, classes) {
    if (typeof d === "string")
        return { i: "Integer", f: "Float", s: "String", b: "Boolean", v: "Void" }[d];
    switch (d[0]) {
        case "l": return `List<${descToString(d[1], classes)}>`;
        case "S": return `Set<${descToString(d[1], classes)}>`;
        case "m": return `Map<${descToString(d[1], classes)}, ${descToString(d[2], classes)}>`;
        case "o": return `${descToString(d[1], classes)}?`;
        case "r": return `Result<${descToString(d[1], classes)}, ${descToString(d[2], classes)}>`;
        case "c": return classes[d[1]].name + (d[2].length ? `<${d[2].map((a) => descToString(a, classes)).join(", ")}>` : "");
        case "p": return `T${d[1]}`;
    }
}
/** Parse JSON text keeping exact integer literals (no 2^53 precision loss). */
export function parseJsonExact(text) {
    return JSON.parse(text, function (_key, value, ctx) {
        if (typeof value === "number" && ctx?.source && /^-?\d+$/.test(ctx.source) && !Number.isSafeInteger(value)) {
            return { __oumuaBigInt: ctx.source };
        }
        return value;
    });
}
function kindOf(v) {
    if (v === null)
        return "null";
    if (Array.isArray(v))
        return "array";
    return typeof v;
}
/** Convert parsed JSON into an OUMUA value of the described type, or throw DecodeError with a JSON path. */
export function decodeValue(json, d, classes, path = "$") {
    const fail = (what) => { throw new DecodeError(`${path}: expected ${what}, found ${kindOf(json)}`); };
    if (typeof d === "string") {
        switch (d) {
            case "i": {
                let n;
                if (typeof json === "number" && Number.isInteger(json))
                    n = BigInt(json);
                else if (json && typeof json === "object" && "__oumuaBigInt" in json)
                    n = BigInt(json.__oumuaBigInt);
                else if (typeof json === "string" && /^-?\d+$/.test(json))
                    n = BigInt(json);
                else
                    return fail("Integer");
                if (n > INT_MAX || n < INT_MIN)
                    throw new DecodeError(`${path}: integer out of 64-bit range`);
                return n;
            }
            case "f":
                if (typeof json === "number")
                    return json;
                if (json && typeof json === "object" && "__oumuaBigInt" in json)
                    return Number(json.__oumuaBigInt);
                return fail("Float");
            case "s": return typeof json === "string" ? json : fail("String");
            case "b": return typeof json === "boolean" ? json : fail("Boolean");
            case "v": return null;
        }
    }
    switch (d[0]) {
        case "l": {
            if (!Array.isArray(json))
                return fail("List (JSON array)");
            return json.map((x, i) => decodeValue(x, d[1], classes, `${path}[${i}]`));
        }
        case "S": {
            if (!Array.isArray(json))
                return fail("Set (JSON array)");
            return new Set(json.map((x, i) => decodeValue(x, d[1], classes, `${path}[${i}]`)));
        }
        case "m": {
            if (!json || typeof json !== "object" || Array.isArray(json))
                return fail("Map (JSON object)");
            const m = new Map();
            for (const [k, v] of Object.entries(json)) {
                let key;
                switch (d[1]) {
                    case "s":
                        key = k;
                        break;
                    case "i":
                        if (!/^-?\d+$/.test(k))
                            throw new DecodeError(`${path}: map key '${k}' is not an Integer`);
                        key = BigInt(k);
                        break;
                    case "f":
                        if (Number.isNaN(Number(k)))
                            throw new DecodeError(`${path}: map key '${k}' is not a Float`);
                        key = Number(k);
                        break;
                    case "b":
                        if (k !== "true" && k !== "false")
                            throw new DecodeError(`${path}: map key '${k}' is not a Boolean`);
                        key = k === "true";
                        break;
                    default: throw new DecodeError(`${path}: unsupported map key type`);
                }
                m.set(key, decodeValue(v, d[2], classes, `${path}.${k}`));
            }
            return m;
        }
        case "o": return json === null || json === undefined ? NONE : new OSome(decodeValue(json, d[1], classes, path));
        case "r": {
            if (json && typeof json === "object" && !Array.isArray(json)) {
                const o = json;
                if ("ok" in o)
                    return new OOk(decodeValue(o.ok, d[1], classes, `${path}.ok`));
                if ("err" in o)
                    return new OErr(decodeValue(o.err, d[2], classes, `${path}.err`));
            }
            return fail('Result ({"ok": ...} or {"err": ...})');
        }
        case "c": {
            const cls = classes[d[1]];
            if (!json || typeof json !== "object" || Array.isArray(json))
                return fail(`${cls.name} (JSON object)`);
            if (!cls.fieldTypes)
                throw new DecodeError(`${path}: class ${cls.name} cannot be decoded`);
            const o = json;
            const fields = cls.fields.map((name, i) => {
                const fd = subst(cls.fieldTypes[i], d[2]);
                if (!(name in o) && !(Array.isArray(fd) && fd[0] === "o"))
                    throw new DecodeError(`${path}: missing field '${name}' of ${cls.name}`);
                return decodeValue(o[name], fd, classes, `${path}.${name}`);
            });
            return new OObject(cls, fields);
        }
        case "p": throw new DecodeError(`${path}: unresolved type parameter`);
    }
}
/** JSON Schema (draft 2020-12 subset) for a descriptor — used to request structured AI output. */
export function descToJsonSchema(d, classes, depth = 0) {
    if (depth > 12)
        return {};
    if (typeof d === "string") {
        return { i: { type: "integer" }, f: { type: "number" }, s: { type: "string" }, b: { type: "boolean" }, v: { type: "null" } }[d];
    }
    switch (d[0]) {
        case "l":
        case "S": return { type: "array", items: descToJsonSchema(d[1], classes, depth + 1) };
        case "m": return { type: "object", additionalProperties: descToJsonSchema(d[2], classes, depth + 1) };
        case "o": return { anyOf: [descToJsonSchema(d[1], classes, depth + 1), { type: "null" }] };
        case "r": return { oneOf: [
                { type: "object", properties: { ok: descToJsonSchema(d[1], classes, depth + 1) }, required: ["ok"], additionalProperties: false },
                { type: "object", properties: { err: descToJsonSchema(d[2], classes, depth + 1) }, required: ["err"], additionalProperties: false },
            ] };
        case "c": {
            const cls = classes[d[1]];
            const properties = {};
            cls.fields.forEach((f, i) => { properties[f] = descToJsonSchema(subst(cls.fieldTypes[i], d[2]), classes, depth + 1); });
            return { type: "object", properties, required: [...cls.fields], additionalProperties: false };
        }
        case "p": return {};
    }
}