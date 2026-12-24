from lessonlib import lesson, code
I = "intermediate"

lesson("intermediate-01-optionals", "Optionals: values that might be missing", I, 20,
 "OUMUA has no `null`. When a value might be absent, its type says so: `String?` is either `Some(text)` or `None`. The compiler makes you handle both.",
 ["Recognise optional types (`T?`)", "Provide defaults with `??`", "Handle both cases with `match`, `map` and `isSome`"],
 ["[Maps and sets](#/beginner-09-maps-and-sets)"],
 [("Where optionals come from", f"""Lookups that can fail return optionals:

{code('''let ages = {"ada": 36}
let a = ages.get("ada")        -- Integer?
let b = ages.get("bob")        -- None
let first = [3, 4].first()     -- Integer?
let n = "12".parseInteger()    -- Integer?
print("${a ?? 0} ${b ?? 0} ${first ?? 0} ${n ?? 0}")''')}"""),
  ("Defaults with ??", f"""{code('''let nickname: String? = None
print(nickname ?? "friend")''')}"""),
  ("Matching", f"""{code('''let found = ["ada", "grace"].find(fn(n) => n.startsWith("g"))
match found {
    Some(name) => print("found ${name}"),
    None => print("nobody"),
}''')}"""),
  ("Transforming", f"""`map` transforms the value if there is one:

{code('''let price: Integer? = Some(400)
let withTax = price.map(fn(p) => p * 120 / 100)
print(withTax ?? 0)
print(price.isSome())''')}""")],
 '''class Contact {
    let name: String
    let email: String?
    let phone: String?
}

function reach(c: Contact) -> String {
    return match c.email {
        Some(e) => "email ${e}",
        None => match c.phone {
            Some(p) => "call ${p}",
            None => "no contact details",
        },
    }
}

let book = [
    Contact("Ada", Some("ada@example.com"), None),
    Contact("Grace", None, Some("555-0100")),
    Contact("Linus", None, None),
]
for c in book { print("${c.name}: ${reach(c)}") }
let domain = book[0].email.map(fn(e) => e.split("@")[1])
print("Ada's domain: ${domain ?? "unknown"}")''',
 '''Ada: email ada@example.com
Grace: call 555-0100
Linus: no contact details
Ada's domain: example.com''',
 ["Calling `unwrap()` without being sure there's a value — it stops the program on `None`.", "Forgetting the annotation on `let x: String? = None`.", "Trying to use a `String?` where a `String` is needed; handle `None` first."],
 ["Write `initial(name: String?) -> String` returning the first letter in upper case, or `?` when there is no name.", "From `{\"a\": 1, \"c\": 3}` print the values for keys `a`, `b`, `c`, using 0 for missing ones."],
 [('''function initial(name: String?) -> String {
    return name.map(fn(n) => n.substring(0, 1).upper()) ?? "?"
}
print(initial(Some("grace")))
print(initial(None))''', '''G
?'''),
  ('''let m = {"a": 1, "c": 3}
for k in ["a", "b", "c"] { print("${k}=${m.get(k) ?? 0}") }''', '''a=1
b=0
c=3''')],
 [("Errors and optionals", "language/errors"), ("Pattern matching", "language/pattern-matching")],
 ["beginner-10-first-project", "intermediate-02-results-and-errors"], tags=("optionals", "errors"))

lesson("intermediate-02-results-and-errors", "Results and error handling", I, 25,
 "Operations that can fail return `Result<T, E>`: `Ok(value)` or `Err(error)`. Failures are values you handle, not exceptions that surprise you.",
 ["Return `Ok` and `Err` from your own functions", "Propagate errors with `?`", "Tell recoverable errors apart from panics"],
 ["[Optionals](#/intermediate-01-optionals)"],
 [("Returning a Result", f"""{code('''function divide(a: Integer, b: Integer) -> Result<Integer, String> {
    if b == 0 { return Err("cannot divide by zero") }
    return Ok(a / b)
}
print(divide(10, 2))
print(divide(1, 0))''')}"""),
  ("Handling it", f"""{code('''function divide(a: Integer, b: Integer) -> Result<Integer, String> {
    if b == 0 { return Err("cannot divide by zero") }
    return Ok(a / b)
}
match divide(9, 3) {
    Ok(v) => print("result ${v}"),
    Err(e) => print("error: ${e}"),
}
print(divide(1, 0).unwrapOr(-1))''')}"""),
  ("Propagating with ?", f"""Inside a function that returns a `Result`, `expr?` gives the `Ok` value or returns the `Err` immediately:

{code('''function parse(s: String) -> Result<Integer, String> {
    let n = s.parseInteger()
    if n.isNone() { return Err("not a number: ${s}") }
    return Ok(n.unwrap())
}
function sum(a: String, b: String) -> Result<Integer, String> {
    return Ok(parse(a)? + parse(b)?)
}
print(sum("2", "40"))
print(sum("2", "x"))''')}"""),
  ("Panics are for bugs", "A *panic* (integer overflow, a bad index, `unwrap()` on an error) stops the program. Use `Result` for things that can legitimately go wrong — bad input, missing files, network problems — and fix the code when you see a panic.")],
 '''class Transfer {
    let from: String
    let to: String
    let cents: Integer
}

function validate(t: Transfer, balances: Map<String, Integer>) -> Result<Transfer, String> {
    if t.cents <= 0 { return Err("amount must be positive") }
    let available = balances.get(t.from) ?? -1
    if available < 0 { return Err("unknown account ${t.from}") }
    if !balances.has(t.to) { return Err("unknown account ${t.to}") }
    if available < t.cents { return Err("insufficient funds in ${t.from}") }
    return Ok(t)
}

function apply(t: Transfer, balances: Map<String, Integer>) -> Result<Integer, String> {
    let ok = validate(t, balances)?
    balances.set(ok.from, (balances.get(ok.from) ?? 0) - ok.cents)
    balances.set(ok.to, (balances.get(ok.to) ?? 0) + ok.cents)
    return Ok(balances.get(ok.from) ?? 0)
}

let balances = {"alice": 5000, "bob": 1200}
let requests = [Transfer("alice", "bob", 1500), Transfer("bob", "carol", 100), Transfer("bob", "alice", 9000), Transfer("alice", "bob", 0)]
for t in requests {
    match apply(t, balances) {
        Ok(left) => print("ok: ${t.from} has ${left} left"),
        Err(e) => print("rejected: ${e}"),
    }
}
print(balances)''',
 '''ok: alice has 3500 left
rejected: unknown account carol
rejected: insufficient funds in bob
rejected: amount must be positive
{"alice": 3500, "bob": 2700}''',
 ["Using `?` in a function that doesn't return a `Result` or optional (`E0520`).", "Calling `unwrap()` on a `Result` that could be `Err`.", "Using panics for expected failures such as invalid user input."],
 ["Write `safeRoot(x: Float) -> Result<Float, String>` that rejects negative numbers.", "Write `parseAll(items: List<String>) -> Result<List<Integer>, String>` that fails on the first invalid item."],
 [('''function safeRoot(x: Float) -> Result<Float, String> {
    if x < 0.0 { return Err("negative input: ${x}") }
    return Ok(x.sqrt())
}
print(safeRoot(9.0))
print(safeRoot(-1.0))''', '''Ok(3.0)
Err("negative input: -1.0")'''),
  ('''function parseAll(items: List<String>) -> Result<List<Integer>, String> {
    var out: List<Integer> = []
    for s in items {
        let n = s.parseInteger()
        if n.isNone() { return Err("invalid: ${s}") }
        out.push(n.unwrap())
    }
    return Ok(out)
}
print(parseAll(["1", "2"]))
print(parseAll(["1", "x", "3"]))''', '''Ok([1, 2])
Err("invalid: x")''')],
 [("Errors and optionals", "language/errors"), ("Error codes", "reference/errors")],
 ["intermediate-01-optionals", "intermediate-03-pattern-matching"], tags=("errors",))

lesson("intermediate-03-pattern-matching", "Pattern matching", I, 20,
 "`match` checks a value against patterns and runs the first arm that fits. The compiler makes sure you didn't forget a case.",
 ["Match literals, bindings and `_`", "Match nested optionals and results", "Use block arms for side effects"],
 ["[Results and error handling](#/intermediate-02-results-and-errors)"],
 [("Literals and catch-alls", f"""{code('''function sizeName(n: Integer) -> String {
    return match n {
        0 => "empty",
        1 => "single",
        _ => "many",
    }
}
print(sizeName(1))
print(sizeName(7))''')}"""),
  ("Binding the value", f"""A name in a pattern captures the value:

{code('''let command = "jump"
let reply = match command {
    "quit" => "bye",
    other => "unknown: ${other}",
}
print(reply)''')}"""),
  ("Nested patterns", f"""{code('''let r: Result<Integer?, String> = Ok(None)
print(match r {
    Ok(Some(v)) => "value ${v}",
    Ok(None) => "nothing",
    Err(e) => "error ${e}",
})''')}"""),
  ("Exhaustiveness", "A `match` on a Boolean, optional or result must cover every case; other types need a `_` arm. Remove the `Err(e)` arm above and the compiler reports `E0601`.")],
 '''function respond(input: String) -> String {
    let words = input.trim().lower().split(" ")
    let verb = words.first() ?? ""
    let arg = words.get(1)
    return match verb {
        "hello" => "Hi there!",
        "add" => match arg {
            Some(item) => "Added ${item} to your list.",
            None => "Add what?",
        },
        "count" => match arg.map(fn(a) => a.parseInteger()) {
            Some(Some(n)) => "Counting to ${n}: ${range(1, n, true)}",
            Some(None) => "That's not a number.",
            None => "Count to what?",
        },
        "" => "Say something!",
        other => "I don't know how to ${other}.",
    }
}

for line in ["Hello", "add milk", "add", "count 4", "count lots", "dance", "  "] {
    print("> ${line.trim()}")
    print(respond(line))
}''',
 '''> Hello
Hi there!
> add milk
Added milk to your list.
> add
Add what?
> count 4
Counting to 4: [1, 2, 3, 4]
> count lots
That's not a number.
> dance
I don't know how to dance.
> 
Say something!''',
 ["Forgetting the catch-all arm on strings or numbers.", "Putting `_` first — later arms then never run.", "Expecting block arms to produce a value; block arms have type `Void`."],
 ["Write `quadrant(x: Integer, y: Integer) -> String` using a `match` on `x > 0` with nested matches on `y > 0`.", "Match a `Result<Integer, String>` and print `even`, `odd` or the error."],
 [('''function quadrant(x: Integer, y: Integer) -> String {
    return match x > 0 {
        true => match y > 0 { true => "I", false => "IV" },
        false => match y > 0 { true => "II", false => "III" },
    }
}
print(quadrant(3, -2))''', "IV"),
  ('''let r: Result<Integer, String> = Ok(7)
print(match r {
    Ok(n) => match n % 2 == 0 { true => "even", false => "odd" },
    Err(e) => e,
})''', "odd")],
 [("Pattern matching", "language/pattern-matching")],
 ["intermediate-02-results-and-errors", "intermediate-04-classes"], tags=("match",))

lesson("intermediate-04-classes", "Classes", I, 25,
 "Classes bundle data and the functions that work on it. You construct an instance by calling the class name.",
 ["Declare classes with `let` and `var` fields", "Write methods that use `self`", "Write a custom `init`"],
 ["[Pattern matching](#/intermediate-03-pattern-matching)"],
 [("Fields and construction", f"""{code('''class Book {
    let title: String
    let pages: Integer
}
let b = Book("Dune", 412)
print("${b.title} has ${b.pages} pages")''')}

Without an `init`, the constructor takes the fields without defaults, in order."""),
  ("Methods and self", f"""{code('''class Counter {
    var value: Integer = 0
    function increment() { self.value += 1 }
}
let c = Counter()
c.increment()
c.increment()
print(c.value)''')}"""),
  ("Custom init", f"""{code('''class Rectangle {
    let width: Float
    let height: Float
    init(side: Float) {
        self.width = side
        self.height = side
    }
    function area() -> Float { return self.width * self.height }
}
print(Rectangle(3.0).area())''')}"""),
  ("Objects are shared", f"""Assigning an instance doesn't copy it:

{code('''class Box {
    var items: Integer = 0
}
let a = Box()
let b = a
b.items = 5
print(a.items)''')}""")],
 '''class Item {
    let name: String
    let priceCents: Integer
    var quantity: Integer
}

class Cart {
    var items: List<Item> = []

    function add(name: String, priceCents: Integer) {
        let existing = self.items.find(fn(i) => i.name == name)
        match existing {
            Some(i) => { i.quantity += 1 },
            None => { self.items.push(Item(name, priceCents, 1)) },
        }
    }

    function totalCents() -> Integer {
        return self.items.reduce(0, fn(sum, i) => sum + i.priceCents * i.quantity)
    }

    function receipt() -> String {
        let lines = self.items.map(fn(i) => "${i.quantity} x ${i.name}")
        return "${lines.join(", ")} = ${self.totalCents() / 100}.${(self.totalCents() % 100).toString().padStart(2, "0")}"
    }
}

let cart = Cart()
cart.add("tea", 350)
cart.add("cake", 425)
cart.add("tea", 350)
print(cart.receipt())
print("Items: ${cart.items.length()}")''',
 '''2 x tea, 1 x cake = 11.25
Items: 2''',
 ["Assigning to a `let` field outside `init`.", "Forgetting `self.` when reading a field inside a method.", "Expecting `let b = a` to copy an object."],
 ["Add a method `remove(name)` to a small `Cart` class that removes an item and returns `Boolean`.", "Write a `Temperature` class with `init(fahrenheit: Float)` and a `celsius` field."],
 [('''class Cart {
    var names: List<String> = []
    function remove(name: String) -> Boolean {
        let i = self.names.indexOf(name)
        if i.isNone() { return false }
        self.names.removeAt(i.unwrap())
        return true
    }
}
let c = Cart()
c.names.push("tea")
print(c.remove("tea"))
print(c.remove("tea"))''', '''true
false'''),
  ('''class Temperature {
    let celsius: Float
    init(fahrenheit: Float) { self.celsius = (fahrenheit - 32.0) * 5.0 / 9.0 }
}
print(Temperature(212.0).celsius)''', "100.0")],
 [("Classes and interfaces", "advanced/classes")],
 ["intermediate-03-pattern-matching", "intermediate-05-interfaces"], tags=("classes",))

lesson("intermediate-05-interfaces", "Interfaces and composition", I, 25,
 "An interface describes what something can do. Different classes can implement the same interface, and code that uses the interface works with all of them.",
 ["Declare an interface and implement it", "Store different classes in one list through an interface", "Reuse behaviour with composition instead of inheritance"],
 ["[Classes](#/intermediate-04-classes)"],
 [("Declaring an interface", f"""{code('''interface Shape {
    function area() -> Float
    function name() -> String
}''')}"""),
  ("Implementing it", f"""{code('''interface Shape {
    function area() -> Float
}
class Square implements Shape {
    let side: Float
    function area() -> Float { return self.side * self.side }
}
let s: Shape = Square(2.0)
print(s.area())''')}

The compiler checks every method is present with the same signature (`E0704`)."""),
  ("Composition", f"""OUMUA has no class inheritance. Give a class another object to do part of the work:

{code('''class Formatter {
    let currency: String
    function money(cents: Integer) -> String { return "${cents / 100} ${self.currency}" }
}
class Invoice {
    let total: Integer
    let fmt: Formatter
    function show() -> String { return "Total: ${self.fmt.money(self.total)}" }
}
print(Invoice(4200, Formatter("EUR")).show())''')}""")],
 '''interface Notifier {
    function send(user: String, message: String) -> Boolean
    function channel() -> String
}

class EmailNotifier implements Notifier {
    var sent: Integer = 0
    function send(user: String, message: String) -> Boolean {
        self.sent += 1
        return user.contains("@")
    }
    function channel() -> String { return "email" }
}

class SmsNotifier implements Notifier {
    function send(user: String, message: String) -> Boolean { return user.startsWith("+") }
    function channel() -> String { return "sms" }
}

function broadcast(channels: List<Notifier>, user: String, message: String) -> List<String> {
    var delivered: List<String> = []
    for c in channels {
        if c.send(user, message) { delivered.push(c.channel()) }
    }
    return delivered
}

let email = EmailNotifier()
let channels: List<Notifier> = [email, SmsNotifier()]
print(broadcast(channels, "ada@example.com", "Your order shipped"))
print(broadcast(channels, "+44 20 7946 0000", "Your order shipped"))
print("Email attempts: ${email.sent}")''',
 '''["email"]
["sms"]
Email attempts: 2''',
 ["Forgetting `implements` — interfaces are nominal, so matching methods alone aren't enough.", "Implementing a method with a different signature.", "Looking for `extends`: compose objects instead."],
 ["Add a `PushNotifier` that delivers only to users whose name starts with `app:` and add it to the list.", "Write an interface `Priced` with `price() -> Integer`, two classes implementing it, and a function that sums a `List<Priced>`."],
 [('''interface Notifier {
    function send(user: String) -> Boolean
}
class PushNotifier implements Notifier {
    function send(user: String) -> Boolean { return user.startsWith("app:") }
}
let n: Notifier = PushNotifier()
print(n.send("app:ada"))''', "true"),
  ('''interface Priced {
    function price() -> Integer
}
class Book implements Priced {
    function price() -> Integer { return 20 }
}
class Pen implements Priced {
    function price() -> Integer { return 3 }
}
function total(items: List<Priced>) -> Integer {
    return items.reduce(0, fn(s, i) => s + i.price())
}
print(total([Book(), Pen(), Pen()]))''', "26")],
 [("Classes and interfaces", "advanced/classes")],
 ["intermediate-04-classes", "intermediate-06-lambdas-and-pipelines"], tags=("interfaces",))

lesson("intermediate-06-lambdas-and-pipelines", "Lambdas and data pipelines", I, 25,
 "Functions are values. Combined with `map`, `filter`, `reduce` and friends, they let you express data processing as a readable pipeline.",
 ["Write lambdas with `fn(x) => ...` and block bodies", "Pass functions as arguments and return them", "Chain collection operations into pipelines"],
 ["[Interfaces and composition](#/intermediate-05-interfaces)"],
 [("Lambda syntax", f"""{code('''let double = fn(x: Integer) => x * 2
let describe = fn(x: Integer) -> String {
    let parity = match x % 2 == 0 { true => "even", false => "odd" }
    return "${x} is ${parity}"
}
print(double(21))
print(describe(7))''')}"""),
  ("Functions as parameters", f"""{code('''function applyTwice(f: (Integer) -> Integer, x: Integer) -> Integer {
    return f(f(x))
}
print(applyTwice(fn(n) => n + 3, 10))''')}"""),
  ("Closures", f"""A lambda can use and change variables from where it was created:

{code('''function makeCounter() -> () -> Integer {
    var count = 0
    return fn() {
        count += 1
        return count
    }
}
let next = makeCounter()
next()
print(next())''')}"""),
  ("Pipelines", f"""{code('''let words = ["Kiwi", "apple", "Banana", "cherry", "apple"]
let result = words
    .map(fn(w) => w.lower())
    .distinct()
    .filter(fn(w) => w.length() > 4)
    .sortBy(fn(a, b) => a < b)
print(result)''')}""")],
 '''class Sale {
    let region: String
    let product: String
    let units: Integer
    let priceCents: Integer
}

let sales = [
    Sale("north", "tea", 10, 350),
    Sale("south", "tea", 4, 350),
    Sale("north", "cake", 3, 425),
    Sale("east", "coffee", 12, 300),
    Sale("south", "cake", 7, 425),
]

let revenue = fn(s: Sale) => s.units * s.priceCents
let total = sales.map(revenue).reduce(0, fn(a, b) => a + b)
let big = sales.filter(fn(s) => revenue(s) > 2000).map(fn(s) => "${s.region}/${s.product}")
let regions = sales.map(fn(s) => s.region).distinct().sortBy(fn(a, b) => a < b)
let byRegion = regions.map(fn(r) => "${r}: ${sales.filter(fn(s) => s.region == r).map(revenue).reduce(0, fn(a, b) => a + b)}")
let best = sales.sortBy(fn(a, b) => revenue(a) > revenue(b)).first()

print("Total revenue: ${total}")
print("Big sales: ${big}")
print(byRegion.join(" | "))
print("Best: ${best.map(fn(s) => s.product) ?? "none"}")''',
 '''Total revenue: 12750
Big sales: ["north/tea", "east/coffee", "south/cake"]
east: 3600 | north: 4775 | south: 4375
Best: coffee''',
 ["Forgetting that lambdas with block bodies need `return` when they produce a value.", "Long chains on one line — break them across lines starting each with `.`.", "Recomputing an expensive value inside a lambda in a loop; compute it once outside."],
 ["From `[1..=10]` (use `range(1, 10, true)`), compute the sum of the squares of the odd numbers.", "Write `compose(f, g)` that returns a function applying `g` then `f`."],
 [('''let result = range(1, 10, true).filter(fn(n) => n % 2 == 1).map(fn(n) => n * n).reduce(0, fn(a, b) => a + b)
print(result)''', "165"),
  ('''function compose(f: (Integer) -> Integer, g: (Integer) -> Integer) -> (Integer) -> Integer {
    return fn(x) => f(g(x))
}
let incThenDouble = compose(fn(x) => x * 2, fn(x) => x + 1)
print(incThenDouble(4))''', "10")],
 [("Functions and lambdas", "language/functions"), ("Collections", "language/collections")],
 ["intermediate-05-interfaces", "intermediate-07-modules-and-packages"], tags=("functions", "collections"))

lesson("intermediate-07-modules-and-packages", "Modules and packages", I, 25,
 "As programs grow, split them into files. Each file is a module; `export` shares declarations. Packages from the Marketplace are modules too.",
 ["Export and import declarations between files", "Add a package with `oumua add` or Studio", "Understand `oumua.toml` and `oumua.lock`"],
 ["[Lambdas and data pipelines](#/intermediate-06-lambdas-and-pipelines)"],
 [("Export from one file", f"""`src/money.oum`:

{code('''export function formatCents(cents: Integer) -> String {
    let euros = cents / 100
    let rest = (cents % 100).toString().padStart(2, "0")
    return "${euros}.${rest} EUR"
}

function helper() -> Integer { return 1 }   -- private to this file''')}"""),
  ("Import into another", f"""`src/main.oum`:

{code('''import { formatCents } from "./money"
import { formatCents as money } from "./money"

print(formatCents(1999))''', "text")}

Paths are relative and leave out `.oum`. Renaming with `as` avoids name clashes."""),
  ("Add a package", f"""{code('''oumua add jsonkit          # or Studio: Packages → add package
oumua install --frozen     # in CI: install exactly what's in oumua.lock''', "sh")}

`oumua add` writes the version range to `oumua.toml`, the exact version and SHA-256 hash to `oumua.lock`, and the files to `oumua_modules/`. Installing never runs package code. Then import by name: `import {{ decode }} from "jsonkit"`."""),
  ("Publishing your own", "Fill in `[package]` (name, version, entry, description, license), verify your email, `oumua login` with an API key, then `oumua publish --dry-run` and `oumua publish`.")],
 '''-- In a real project this would be src/money.oum (exported) and src/main.oum (importing it).
-- Here both live in one file so you can run it in the Playground.
function formatCents(cents: Integer) -> String {
    let euros = cents / 100
    let rest = (cents % 100).toString().padStart(2, "0")
    return "${euros}.${rest} EUR"
}

function vat(cents: Integer, percent: Integer) -> Integer {
    return cents * percent / 100
}

let net = 12550
print("Net:   ${formatCents(net)}")
print("VAT:   ${formatCents(vat(net, 20))}")
print("Gross: ${formatCents(net + vat(net, 20))}")''',
 '''Net:   125.50 EUR
VAT:   25.10 EUR
Gross: 150.60 EUR''',
 ["Importing a name that isn't exported — add `export` in the other file.", "Writing the `.oum` extension or an absolute path in an import.", "Committing `oumua_modules/` instead of `oumua.lock`."],
 ["Write a module function `slug(title: String) -> String` (lower case, spaces become dashes) and use it.", "Explain in one sentence what `oumua install --frozen` protects you from (answer in a comment), then print `ok`."],
 [('''function slug(title: String) -> String {
    return title.trim().lower().split(" ").filter(fn(w) => !w.isEmpty()).join("-")
}
print(slug("  Hello   OUMUA World "))''', "hello-oumua-world"),
  ('''-- --frozen installs exactly what oumua.lock records and fails instead of silently changing versions.
print("ok")''', "ok")],
 [("Modules", "advanced/modules"), ("Package manager", "platform/packages"), ("Project and package manifests", "reference/manifest")],
 ["intermediate-06-lambdas-and-pipelines", "intermediate-08-json"], tags=("modules", "packages"))

lesson("intermediate-08-json", "Working with JSON data", I, 25,
 "JSON is how programs exchange data. OUMUA converts classes to JSON and back — and checks incoming data against your types.",
 ["Encode values with `json.stringify`", "Decode and validate with `json.decode<T>`", "Read validation errors"],
 ["[Modules and packages](#/intermediate-07-modules-and-packages)"],
 [("Encoding", f"""{code('''class Point {
    let x: Integer
    let y: Integer
}
print(json.stringify(Point(3, 4)))
print(json.stringify([1, 2, 3]))''')}"""),
  ("Decoding", f"""{code('''class Point {
    let x: Integer
    let y: Integer
}
let p = json.decode<Point>("{\\"x\\": 1, \\"y\\": 2}")
match p {
    Ok(v) => print(v.x + v.y),
    Err(e) => print(e),
}''')}"""),
  ("Validation errors", f"""If the data doesn't match the type, you get an `Err` naming the exact path:

{code('''class Point {
    let x: Integer
    let y: Integer
}
let bad: Result<Point, String> = json.decode("{\\"x\\": 1, \\"y\\": \\"two\\"}")
print(bad)''')}"""),
  ("Optional fields", "Fields of type `T?` may be missing or `null` in the JSON; they decode as `None`. Extra fields in the JSON are ignored.")],
 '''class LineItem {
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
    "{\\"id\\": \\"A1\\", \\"customer\\": \\"Ada\\", \\"items\\": [{\\"sku\\": \\"tea\\", \\"qty\\": 2, \\"unitCents\\": 350}], \\"coupon\\": \\"HALF\\"}",
    "{\\"id\\": \\"A2\\", \\"customer\\": \\"Linus\\", \\"items\\": [{\\"sku\\": \\"cake\\", \\"qty\\": \\"three\\", \\"unitCents\\": 425}]}",
    "{\\"id\\": \\"A3\\", \\"customer\\": \\"Grace\\", \\"items\\": []}",
]

for text in incoming {
    match json.decode<Order>(text) {
        Ok(o) => print("${o.id} ${o.customer}: ${total(o)} cents"),
        Err(e) => print("rejected: ${e}"),
    }
}
print(json.stringify(LineItem("tea", 1, 350)))''',
 '''A1 Ada: 350 cents
rejected: $.items[0].qty: expected Integer, found string
A3 Grace: 0 cents
{"sku":"tea","qty":1,"unitCents":350}''',
 ["Forgetting to escape quotes inside a string literal: write `\\\"`.", "Using `unwrap()` on decoded data from outside your program — it can be invalid.", "Expecting decoding to fail on extra fields; they're ignored."],
 ["Decode `[{\"name\": \"a\", \"score\": 3}, {\"name\": \"b\", \"score\": 5}]` into a list of a class and print the best name.", "Encode a `Map<String, Integer>` of three word counts with `json.stringifyPretty`."],
 [('''class Entry {
    let name: String
    let score: Integer
}
let list = json.decode<List<Entry>>("[{\\"name\\": \\"a\\", \\"score\\": 3}, {\\"name\\": \\"b\\", \\"score\\": 5}]").unwrapOr([])
print(list.sortBy(fn(x, y) => x.score > y.score).first().map(fn(e) => e.name) ?? "none")''', "b"),
  ('''let counts = {"tea": 3, "cake": 1, "coffee": 2}
print(json.stringifyPretty(counts))''', None)],
 [("JSON", "advanced/json")],
 ["intermediate-07-modules-and-packages", "intermediate-09-testing"], tags=("json", "data"))

lesson("intermediate-09-testing", "Testing your code", I, 25,
 "Tests are part of the language. You write `test` blocks with assertions, and `oumua test` runs them.",
 ["Write `test` blocks with `assert` and `assertEqual`", "Test success and failure paths", "Run tests in Studio and the CLI"],
 ["[Working with JSON data](#/intermediate-08-json)"],
 [("A first test", f"""{code('''function add(a: Integer, b: Integer) -> Integer { return a + b }

test "add works" {
    assertEqual(add(2, 3), 5)
}''')}

Run with **Test** in Studio or `oumua test`. Test blocks are only compiled when testing."""),
  ("Testing errors", f"""{code('''function percent(s: String) -> Result<Integer, String> {
    let n = s.parseInteger() ?? -1
    if n < 0 || n > 100 { return Err("out of range") }
    return Ok(n)
}

test "valid percentage" {
    assertEqual(percent("40"), Ok(40))
}

test "invalid percentage" {
    assertEqual(percent("140"), Err("out of range"))
    assert(percent("abc").isErr(), "letters must fail")
}''')}"""),
  ("What a failure looks like", "A failing `assertEqual` prints the actual and expected values; the runner keeps going and reports all failures at the end, with a non-zero exit code for CI."),
  ("Where tests live", "Put tests in `tests/*.oum` and import the functions they check (export them from `src/`). Small modules can also keep tests next to the code.")],
 '''-- The code under test. Its tests are in the next block; run them with `oumua test`.
function password(p: String) -> Result<String, String> {
    if p.length() < 10 { return Err("too short") }
    if p.lower() == p { return Err("needs an upper-case letter") }
    if !p.chars().any(fn(c) => "0123456789".contains(c)) { return Err("needs a digit") }
    return Ok(p)
}

for p in ["short", "alllowercase1", "NoDigitsHere", "Valid1Password"] {
    print("${p}: ${password(p)}")
}''',
 '''short: Err("too short")
alllowercase1: Err("needs an upper-case letter")
NoDigitsHere: Err("needs a digit")
Valid1Password: Ok("Valid1Password")''',
 ["Testing only the happy path — add a test per kind of failure.", "Tests that depend on each other's state; each test should set up what it needs.", "Asserting on printed output instead of return values."],
 ["Write tests for `password` covering each error message and one valid password.", "Write a function `clamp(x, lo, hi)` with three tests: below, inside and above the range."],
 ['''function password(p: String) -> Result<String, String> {
    if p.length() < 10 { return Err("too short") }
    if p.lower() == p { return Err("needs an upper-case letter") }
    if !p.chars().any(fn(c) => "0123456789".contains(c)) { return Err("needs a digit") }
    return Ok(p)
}

test "too short" { assertEqual(password("Ab1"), Err("too short")) }
test "needs upper case" { assertEqual(password("abcdefghij1"), Err("needs an upper-case letter")) }
test "needs a digit" { assertEqual(password("Abcdefghijk"), Err("needs a digit")) }
test "valid" { assert(password("Abcdefghij1").isOk(), "should be valid") }''',
  '''function clamp(x: Integer, lo: Integer, hi: Integer) -> Integer {
    return x.max(lo).min(hi)
}

test "below" { assertEqual(clamp(-5, 0, 10), 0) }
test "inside" { assertEqual(clamp(5, 0, 10), 5) }
test "above" { assertEqual(clamp(50, 0, 10), 10) }'''],
 [("Testing", "advanced/testing")],
 ["intermediate-08-json", "advanced-01-generics"], tags=("testing",))
