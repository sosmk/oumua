// Semantic versioning (subset of semver 2.0.0) and version ranges: exact, ^, ~, >=, <, *, and space-separated AND.
export interface SemVer { major: number; minor: number; patch: number; pre: string[] }

const RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export function parseVersion(v: string): SemVer | null {
  const m = RE.exec(v.trim());
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split(".") : [] };
}
export const isValidVersion = (v: string) => parseVersion(v) !== null;
export const formatVersion = (v: SemVer) => `${v.major}.${v.minor}.${v.patch}${v.pre.length ? "-" + v.pre.join(".") : ""}`;

export function compare(a: SemVer, b: SemVer): number {
  for (const k of ["major", "minor", "patch"] as const) if (a[k] !== b[k]) return a[k] - b[k];
  if (!a.pre.length && !b.pre.length) return 0;
  if (!a.pre.length) return 1; // a release ranks above any of its pre-releases
  if (!b.pre.length) return -1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny && +x !== +y) return +x - +y;
    if (nx !== ny) return nx ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
export const compareStr = (a: string, b: string) => compare(parseVersion(a)!, parseVersion(b)!);

type Cmp = { op: ">=" | ">" | "<" | "<=" | "="; v: SemVer };

/** Parses a range into comparator sets (only AND within a set; OR via "||"). Throws on invalid input. */
export function parseRange(range: string): Cmp[][] {
  const r = range.trim();
  if (r === "" || r === "*" || r === "latest") return [[]];
  return r.split("||").map((part) => part.trim().split(/\s+/).flatMap((tok): Cmp[] => {
    const m = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(tok);
    if (!m) throw new Error(`invalid version range '${range}'`);
    const v = parseVersion(m[2]);
    if (!v) throw new Error(`invalid version '${m[2]}' in range '${range}'`);
    switch (m[1]) {
      case "^": {
        const upper = v.major > 0 ? { major: v.major + 1, minor: 0, patch: 0 } : v.minor > 0 ? { major: 0, minor: v.minor + 1, patch: 0 } : { major: 0, minor: 0, patch: v.patch + 1 };
        return [{ op: ">=", v }, { op: "<", v: { ...upper, pre: ["0"] } }];
      }
      case "~": return [{ op: ">=", v }, { op: "<", v: { major: v.major, minor: v.minor + 1, patch: 0, pre: ["0"] } }];
      case undefined: case "=": return [{ op: "=", v }];
      default: return [{ op: m[1] as Cmp["op"], v }];
    }
  }));
}

export function satisfies(version: string, range: string): boolean {
  const v = parseVersion(version);
  if (!v) return false;
  return parseRange(range).some((set) => {
    // pre-releases only match ranges that mention a pre-release of the same major.minor.patch
    if (v.pre.length && !set.some((c) => c.v.pre.length && c.v.major === v.major && c.v.minor === v.minor && c.v.patch === v.patch && c.v.pre[0] !== "0")) return false;
    return set.every((c) => {
      const d = compare(v, c.v);
      return c.op === "=" ? d === 0 : c.op === ">=" ? d >= 0 : c.op === ">" ? d > 0 : c.op === "<" ? d < 0 : d <= 0;
    });
  });
}

export function maxSatisfying(versions: string[], range: string): string | undefined {
  return versions.filter((v) => satisfies(v, range)).sort(compareStr).pop();
}
export function isValidRange(range: string): boolean { try { parseRange(range); return true; } catch { return false; } }
