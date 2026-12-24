# JSON

## Encoding

`json.stringify` turns any serialisable value into compact JSON; `json.stringifyPretty` indents it.

```oumua
class Order {
    let id: String
    let items: List<String>
    let total: Integer
    let note: String?
}

let o = Order("A-17", ["tea", "cake"], 950, None)
print(json.stringify(o))
```

Output:

```text
{"id":"A-17","items":["tea","cake"],"total":950,"note":null}
```

Optionals become the value or `null`; results become `{"ok": …}` or `{"err": …}`.

## Decoding with validation

`json.decode<T>(text)` parses and **validates** against `T`. Errors include the JSON path that failed.

```oumua
class User {
    let name: String
    let age: Integer
    let email: String?
}

let good = json.decode<User>("{\"name\": \"Ada\", \"age\": 36}")
match good {
    Ok(u) => print("${u.name} is ${u.age}, email ${u.email ?? "unknown"}"),
    Err(e) => print(e),
}

let bad: Result<User, String> = json.decode("{\"name\": \"Ada\", \"age\": \"old\"}")
match bad {
    Ok(u) => print(u.name),
    Err(e) => print("invalid: ${e}"),
}
```

Output:

```text
Ada is 36, email unknown
invalid: $.age: expected Integer, found string
```

- Missing optional fields decode as `None`; extra fields are ignored.
- Integers keep full 64-bit precision.
- Types that can't be represented in JSON (functions, tasks, interfaces) are a compile error (`E0340`).

## Untyped checks

`json.isValid(text)` tells you whether text is syntactically valid JSON without decoding it.

## Maps and lists

```oumua
let counts = json.decode<Map<String, Integer>>("{\"a\": 1, \"b\": 2}")
print(counts.unwrapOr({}).get("b") ?? 0)       -- 2
let nums = json.decode<List<Integer>>("[1, 2, 3]").unwrapOr([])
print(nums.length())                          -- 3
```
