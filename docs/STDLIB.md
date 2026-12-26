# OUMUA standard library (v0.1)

Generated from `src/std/prelude.oum`. Members marked *native* are implemented by the runtime; the rest are written in OUMUA.

## Global functions

- `print<T>(value: T)` *native*
- `input(prompt: String) -> String?` *native*
- `panic(message: String) -> Never` *native*
- `toString<T>(value: T) -> String` *native*
- `sleep(ms: Integer) -> Task<Void>` *native*
- `range(start: Integer, end: Integer, inclusive: Boolean) -> List<Integer>` *native*
- `assert(condition: Boolean, message: String)`
- `assertEqual<T>(actual: T, expected: T)`
- `async awaitAll<T>(tasks: List<Task<T>>) -> List<T>`

## Integer

- `toFloat() -> Float` *native*
- `toString() -> String` *native*
- `pow(exponent: Integer) -> Integer` *native*
- `abs() -> Integer`
- `min(other: Integer) -> Integer`
- `max(other: Integer) -> Integer`
- `clamp(low: Integer, high: Integer) -> Integer`

## Float

- `toInteger() -> Integer` *native*
- `toString() -> String` *native*
- `abs() -> Float` *native*
- `floor() -> Float` *native*
- `ceil() -> Float` *native*
- `round() -> Float` *native*
- `sqrt() -> Float` *native*
- `isNaN() -> Boolean` *native*
- `min(other: Float) -> Float`
- `max(other: Float) -> Float`

## Boolean

- `toString() -> String` *native*

## String

- `length() -> Integer` *native*
- `upper() -> String` *native*
- `lower() -> String` *native*
- `trim() -> String` *native*
- `contains(part: String) -> Boolean` *native*
- `startsWith(prefix: String) -> Boolean` *native*
- `endsWith(suffix: String) -> Boolean` *native*
- `split(separator: String) -> List<String>` *native*
- `replace(target: String, replacement: String) -> String` *native*
- `indexOf(part: String) -> Integer?` *native*
- `substring(start: Integer, end: Integer) -> String` *native*
- `chars() -> List<String>` *native*
- `repeat(count: Integer) -> String` *native*
- `parseInteger() -> Integer?` *native*
- `parseFloat() -> Float?` *native*
- `toString() -> String` *native*
- `isEmpty() -> Boolean`
- `padStart(width: Integer, fill: String) -> String` *native*
- `padEnd(width: Integer, fill: String) -> String` *native*
- `trimStart() -> String` *native*
- `trimEnd() -> String` *native*
- `count(part: String) -> Integer` *native*
- `isBlank() -> Boolean`
- `lines() -> List<String>`

## List<T>

- `length() -> Integer` *native*
- `push(item: T)` *native*
- `pop() -> T?` *native*
- `get(index: Integer) -> T?` *native*
- `set(index: Integer, item: T)` *native*
- `insert(index: Integer, item: T)` *native*
- `removeAt(index: Integer) -> T` *native*
- `contains(item: T) -> Boolean` *native*
- `indexOf(item: T) -> Integer?` *native*
- `slice(start: Integer, end: Integer) -> List<T>` *native*
- `reverse() -> List<T>` *native*
- `concat(other: List<T>) -> List<T>` *native*
- `join(separator: String) -> String` *native*
- `clear()` *native*
- `distinct() -> List<T>` *native*
- `isEmpty() -> Boolean`
- `take(n: Integer) -> List<T>`
- `drop(n: Integer) -> List<T>`
- `flatMap<U>(transform: (T) -> List<U>) -> List<U>`
- `first() -> T?`
- `last() -> T?`
- `map<U>(transform: (T) -> U) -> List<U>`
- `filter(keep: (T) -> Boolean) -> List<T>`
- `reduce<U>(initial: U, combine: (U, T) -> U) -> U`
- `forEach(action: (T) -> Void)`
- `any(test: (T) -> Boolean) -> Boolean`
- `all(test: (T) -> Boolean) -> Boolean`
- `find(test: (T) -> Boolean) -> T?`
- `count(test: (T) -> Boolean) -> Integer`
- `sortBy(before: (T, T) -> Boolean) -> List<T>` — Stable merge sort. `before(a, b)` returns true when a must come before b.

## Map<K, V>

- `length() -> Integer` *native*
- `get(key: K) -> V?` *native*
- `set(key: K, value: V)` *native*
- `has(key: K) -> Boolean` *native*
- `remove(key: K) -> Boolean` *native*
- `keys() -> List<K>` *native*
- `values() -> List<V>` *native*
- `clear()` *native*
- `isEmpty() -> Boolean`
- `getOr(key: K, fallback: V) -> V`

## Set<T>

- `length() -> Integer` *native*
- `add(item: T)` *native*
- `has(item: T) -> Boolean` *native*
- `remove(item: T) -> Boolean` *native*
- `toList() -> List<T>` *native*
- `isEmpty() -> Boolean`
- `union(other: Set<T>) -> Set<T>`
- `intersection(other: Set<T>) -> Set<T>`

## Optional<T>

- `isSome() -> Boolean`
- `isNone() -> Boolean`
- `unwrap() -> T`
- `unwrapOr(fallback: T) -> T`
- `map<U>(transform: (T) -> U) -> U?`

## Result<T, E>

- `isOk() -> Boolean`
- `isErr() -> Boolean`
- `unwrap() -> T`
- `unwrapErr() -> E`
- `unwrapOr(fallback: T) -> T`
- `ok() -> T?`
- `map<U>(transform: (T) -> U) -> Result<U, E>`

## namespace math

- `pi: Float` — constant
- `e: Float` — constant
- `sqrt(x: Float) -> Float` *native*
- `sin(x: Float) -> Float` *native*
- `cos(x: Float) -> Float` *native*
- `tan(x: Float) -> Float` *native*
- `atan2(y: Float, x: Float) -> Float` *native*
- `log(x: Float) -> Float` *native*
- `exp(x: Float) -> Float` *native*
- `pow(base: Float, exponent: Float) -> Float` *native*
- `random() -> Float` *native*
- `randomInt(low: Integer, high: Integer) -> Integer` *native*

## namespace fs

- `readFile(path: String) -> Result<String, String>` *native*
- `writeFile(path: String, content: String) -> Result<Void, String>` *native*
- `appendFile(path: String, content: String) -> Result<Void, String>` *native*
- `exists(path: String) -> Boolean` *native*
- `listDir(path: String) -> Result<List<String>, String>` *native*
- `remove(path: String) -> Result<Void, String>` *native*
- `mkdir(path: String) -> Result<Void, String>` *native*

## namespace time

- `now() -> Integer` *native* — Milliseconds since 1970-01-01T00:00:00Z.
- `monotonic() -> Float` *native* — High-resolution milliseconds for measuring durations.
- `parseIso(text: String) -> Integer?` *native* — Parses an ISO-8601 / RFC 3339 timestamp into epoch milliseconds.
- `utc(ms: Integer) -> DateParts` — Splits epoch milliseconds into UTC calendar fields (proleptic Gregorian calendar).
- `toIso(ms: Integer) -> String` — Formats epoch milliseconds as ISO-8601 UTC, e.g. 2026-12-17T21:46:00.000Z

## namespace log

- `debug(message: String)` *native* — Structured logging to standard error. Level threshold comes from OUMUA_LOG (debug|info|warn|error; default info).
- `info(message: String)` *native*
- `warn(message: String)` *native*
- `error(message: String)` *native*

## namespace crypto

- `sha256(text: String) -> String` *native* — SHA-256 of the UTF-8 text, as lowercase hex.
- `hmacSha256(key: String, text: String) -> String` *native* — HMAC-SHA-256 of the UTF-8 text with the given key, as lowercase hex.
- `randomHex(byteCount: Integer) -> String` *native* — Cryptographically secure random bytes, hex encoded.
- `uuid() -> String` *native* — A random (version 4) UUID.
- `constantTimeEquals(a: String, b: String) -> Boolean` *native* — Compares two strings in constant time (for secrets and signatures).

## namespace encoding

- `base64Encode(text: String) -> String` *native*
- `base64Decode(text: String) -> Result<String, String>` *native*
- `hexEncode(text: String) -> String` *native*
- `urlEncode(text: String) -> String` *native*
- `urlDecode(text: String) -> Result<String, String>` *native*

## namespace process

- `run(program: String, args: List<String>, timeoutMs: Integer) -> Task<Result<ProcessResult, String>>` *native* — Fails with Err if the program cannot start or exceeds timeoutMs.
- `cwd() -> String` *native* — Current working directory. Requires the `fs.read` permission.

## namespace device

- `read(name: String) -> Float` *native* — Reads a number, such as a sensor. device.read("altitude")
- `write(name: String, value: Float)` *native* — Sets a number, such as a motor or a light. device.write("engine", 0.7)
- `send(name: String, text: String)` *native* — Sends text, such as over a radio or a cable.
- `receive(name: String) -> String?` *native* — Takes the next text that has arrived, or None when nothing has.

## namespace env

- `args() -> List<String>` *native*
- `get(name: String) -> String?` *native*

## namespace json

- `stringify<T>(value: T) -> String` *native* — Encodes any value as compact JSON. Optionals become the value or null; Results become {"ok": ...} / {"err": ...}.
- `stringifyPretty<T>(value: T) -> String` *native* — Encodes any value as indented JSON.
- `decode<T>(text: String) -> Result<T, String>` *native* — Parses JSON text and validates it against T. Errors name the failing path, e.g. "$.items[2].name: expected String, found number".
- `isValid(text: String) -> Boolean` *native* — True when the text is syntactically valid JSON.

## namespace http

- `get(url: String) -> Task<Result<String, String>>` *native*
- `post(url: String, body: String) -> Task<Result<String, String>>` *native*

## namespace ai

- `usage() -> AiUsage` *native* — Usage so far in this run (all tasks and agents).

## namespace store

- `get(key: String) -> Task<Result<String?, String>>` *native* — json.stringify / json.decode for structured data). Outside Cloud every call returns Err.
- `set(key: String, value: String) -> Task<Result<Void, String>>` *native*
- `delete(key: String) -> Task<Result<Void, String>>` *native*
- `keys(prefix: String) -> Task<Result<List<String>, String>>` *native* — Keys that start with `prefix` (at most 1000), sorted.
