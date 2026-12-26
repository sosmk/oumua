# Standard library tour

The standard library is available in every file without imports. Most of it is written in OUMUA; a small native core provides I/O. The complete list of functions is in the [reference](#/reference/stdlib).

| Area | Highlights |
|---|---|
| Globals | `print`, `input`, `panic`, `toString`, `sleep`, `range`, `assert`, `assertEqual`, `awaitAll` |
| Strings | `length`, `upper`, `lower`, `trim`, `split`, `replace`, `contains`, `indexOf`, `substring`, `padStart`, `lines`, `parseInteger`, `parseFloat` |
| Collections | `map`, `filter`, `reduce`, `find`, `any`, `all`, `sortBy`, `distinct`, `join`, `slice`, `take`, `drop`, `flatMap` |
| Optionals and results | `isSome`, `unwrapOr`, `map`, `isOk`, `ok`, `unwrapErr` |
| `math` | `pi`, `e`, `sqrt`, trigonometry, `log`, `exp`, `pow`, `random`, `randomInt` |
| `time` | `now`, `monotonic`, `parseIso`, `toIso`, `utc` |
| `json` | `stringify`, `stringifyPretty`, `decode<T>`, `isValid` |
| `http` | `get`, `post` (need the `net` permission) |
| `fs` | `readFile`, `writeFile`, `appendFile`, `exists`, `listDir`, `mkdir`, `remove` (need `fs` permissions) |
| `env` | `args`, `get` |
| `device` | `read`, `write`, `send`, `receive` (see [Put Oumua in anything](#/advanced/core)) |
| `process` | `run`, `cwd` (`process.run` needs the `process` permission) |
| `log` | `debug`, `info`, `warn`, `error` to standard error (level from `OUMUA_LOG`) |
| `crypto` | `sha256`, `hmacSha256`, `randomHex`, `uuid`, `constantTimeEquals` |
| `encoding` | base64, hex and URL encoding |
| `ai` | `usage()` — tokens and cost of AI calls so far |

```oumua
let words = "the quick brown fox".split(" ")
let longest = words.sortBy(fn(a, b) => a.length() > b.length()).first() ?? ""
print(longest)                                   -- quick
print(math.sqrt(2.0) > 1.41)                     -- true
print(crypto.sha256("abc").substring(0, 8))      -- ba7816bf
print(encoding.base64Encode("OUMUA"))            -- T1VNVUE=
print(time.toIso(0))                             -- 1970-01-01T00:00:00.000Z
```
