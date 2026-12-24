# Working with JSON data
<!-- lesson: {"id": "intermediate-08-json", "title": "Working with JSON data", "level": "intermediate", "order": 8, "minutes": 25, "tags": ["json", "data"], "related": ["intermediate-07-modules-and-packages", "intermediate-09-testing"], "docs": ["advanced/json"], "ai": false} -->

JSON is how programs exchange data. OUMUA converts classes to JSON and back — and checks incoming data against your types.

## Objectives

- Encode values with `json.stringify`
- Decode and validate with `json.decode<T>`
- Read validation errors

## Prerequisites

- [Modules and packages](#/intermediate-07-modules-and-packages)

## Steps

### 1. Encoding

```oumua
class Point {
    let x: Integer
    let y: Integer
}
print(json.stringify(Point(3, 4)))
print(json.stringify([1, 2, 3]))
```

### 2. Decoding

```oumua
class Point {
    let x: Integer
    let y: Integer
}
let p = json.decode<Point>("{\"x\": 1, \"y\": 2}")
match p {
    Ok(v) => print(v.x + v.y),
    Err(e) => print(e),
}
```

### 3. Validation errors

If the data doesn't match the type, you get an `Err` naming the exact path:

```oumua
class Point {
    let x: Integer
    let y: Integer
}
let bad: Result<Point, String> = json.decode("{\"x\": 1, \"y\": \"two\"}")
print(bad)
```

### 4. Optional fields

Fields of type `T?` may be missing or `null` in the JSON; they decode as `None`. Extra fields in the JSON are ignored.

## The complete program

```oumua
class LineItem {
    let sku: String
    let qty: Integer
    let unitCents: Integer
}

class Order {
    let id: String
    let customer: String
    let items: List<LineItem>
    let coupon: String?
}

function total(o: Order) -> Integer {
    let sum = o.items.reduce(0, fn(s, i) => s + i.qty * i.unitCents)
    return match o.coupon {
        Some("HALF") => sum / 2,
        _ => sum,
    }
}

let incoming = [
    "{\"id\": \"A1\", \"customer\": \"Ada\", \"items\": [{\"sku\": \"tea\", \"qty\": 2, \"unitCents\": 350}], \"coupon\": \"HALF\"}",
    "{\"id\": \"A2\", \"customer\": \"Linus\", \"items\": [{\"sku\": \"cake\", \"qty\": \"three\", \"unitCents\": 425}]}",
    "{\"id\": \"A3\", \"customer\": \"Grace\", \"items\": []}",
]

for text in incoming {
    match json.decode<Order>(text) {
        Ok(o) => print("${o.id} ${o.customer}: ${total(o)} cents"),
        Err(e) => print("rejected: ${e}"),
    }
}
print(json.stringify(LineItem("tea", 1, 350)))
```

## Expected output

```text
A1 Ada: 350 cents
rejected: $.items[0].qty: expected Integer, found string
A3 Grace: 0 cents
{"sku":"tea","qty":1,"unitCents":350}
```

## Common mistakes

- Forgetting to escape quotes inside a string literal: write `\"`.
- Using `unwrap()` on decoded data from outside your program — it can be invalid.
- Expecting decoding to fail on extra fields; they're ignored.

## Exercises

1. Decode `[{"name": "a", "score": 3}, {"name": "b", "score": 5}]` into a list of a class and print the best name.
2. Encode a `Map<String, Integer>` of three word counts with `json.stringifyPretty`.

## Solutions

### Exercise 1

```oumua
class Entry {
    let name: String
    let score: Integer
}
let list = json.decode<List<Entry>>("[{\"name\": \"a\", \"score\": 3}, {\"name\": \"b\", \"score\": 5}]").unwrapOr([])
print(list.sortBy(fn(x, y) => x.score > y.score).first().map(fn(e) => e.name) ?? "none")
```

Output:

```text
b
```

### Exercise 2

```oumua
let counts = {"tea": 3, "cake": 1, "coffee": 2}
print(json.stringifyPretty(counts))
```

## Learn more

- [JSON](/docs/#/advanced/json)

## Related tutorials

- [intermediate-07-modules-and-packages](#/intermediate-07-modules-and-packages)
- [intermediate-09-testing](#/intermediate-09-testing)
