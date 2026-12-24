from lessonlib import lesson, code
B = "beginner"

lesson("beginner-01-hello-world", "Hello, world", B, 10,
 "Every journey starts with one line of output. In this lesson you write, run and change your first OUMUA program.",
 ["Run an OUMUA program in Studio, the Playground or the CLI", "Print text with `print`", "Insert values into text with `${...}`"],
 ["None — this is the first lesson.", "Either OUMUA Studio (desktop or web), the Playground, or the CLI installed."],
 [("Print a line", f"""Open the Playground or create a project in Studio with the **Hello** template, and replace the code with:

{code('print("Hello, world!")')}

Press **Run** (Ctrl+Enter). `print` writes a value followed by a new line."""),
  ("Print several lines", f"""Statements run from top to bottom, one per line. There are no semicolons.

{code('''print("Hello, world!")
print("I'm learning OUMUA.")''')}"""),
  ("Insert values", f"""Inside double quotes, `${{expression}}` inserts the value of any expression:

{code('''let name = "Ada"
print("Hello, ${name}!")
print("2 + 3 = ${2 + 3}")''')}

`let` gives a value a name. You'll learn more about it in the next lesson."""),
  ("Comments", f"""Text after `--` is a comment; the compiler ignores it.

{code('''-- This program greets the world.
print("Hello")   -- comments can follow code''')}""")],
 '''-- My first OUMUA program
let name = "Ada"
let language = "OUMUA"
print("Hello, world!")
print("Hello, ${name}! Welcome to ${language}.")
print("2 + 3 = ${2 + 3}")''',
 '''Hello, world!
Hello, Ada! Welcome to OUMUA.
2 + 3 = 5''',
 ["Using single quotes: strings use double quotes `\"...\"`.", "Writing `$name` instead of `${name}` — the braces are required.", "Misspelling `print` (for example `Print`): names are case-sensitive, and the compiler reports `undefined name`."],
 ["Print your own name and your favourite food on two lines.", "Print the result of `7 * 6` inside a sentence: `Seven times six is 42`."],
 [('''print("My name is Grace.")
print("My favourite food is pasta.")''', '''My name is Grace.
My favourite food is pasta.'''),
  ('''print("Seven times six is ${7 * 6}")''', "Seven times six is 42")],
 [("Your first program", "getting-started/first-program"), ("Running programs", "getting-started/running"), ("Syntax", "language/syntax")],
 ["beginner-02-variables-and-types"], tags=("basics",))

lesson("beginner-02-variables-and-types", "Variables and types", B, 15,
 "Programs remember things in variables. OUMUA checks the type of every value before the program runs.",
 ["Create immutable bindings with `let` and mutable ones with `var`", "Recognise the basic types: Integer, Float, String, Boolean", "Read type errors from the compiler"],
 ["[Hello, world](#/beginner-01-hello-world)"],
 [("let and var", f"""{code('''let city = "Lisbon"      -- can't change
var visitors = 10       -- can change
visitors = visitors + 5
print("${city} has ${visitors} visitors")''')}

Assigning to a `let` binding is a compile-time error."""),
  ("Basic types", f"""The compiler infers each type from the value:

{code('''let count = 3          -- Integer
let price = 2.5        -- Float
let title = "Tea"      -- String
let inStock = true     -- Boolean
print("${count} x ${title} at ${price}: ${inStock}")''')}"""),
  ("Annotations", f"""You can write the type yourself after a colon:

{code('''let year: Integer = 2026
var temperature: Float = 21.5
temperature = 23.0
print("${year} ${temperature}")''')}"""),
  ("Types don't mix silently", f"""`Integer` and `Float` never convert automatically. Convert explicitly:

{code('''let items = 3
let unitPrice = 2.5
let total = items.toFloat() * unitPrice
print(total)''')}""")],
 '''let shop = "Corner Café"
let cups = 4
let pricePerCup = 2.25
var stamps = 7
stamps = stamps + cups
let total = cups.toFloat() * pricePerCup
let freeCoffee = stamps >= 10
print("${shop}: ${cups} cups cost ${total}")
print("Stamps: ${stamps}, free coffee: ${freeCoffee}")''',
 '''Corner Café: 4 cups cost 9.0
Stamps: 11, free coffee: true''',
 ["Changing a `let` binding — use `var` if the value must change.", "Multiplying an `Integer` by a `Float` without `.toFloat()` — the compiler reports a type error.", "Expecting `7 / 2` to be `3.5`: integer division gives `3`. Use `7.0 / 2.0`."],
 ["Create a `var score` starting at 0, add 10 three times, and print it.", "Compute the average of the integers 4, 8 and 9 as a Float and print it."],
 [('''var score = 0
score = score + 10
score = score + 10
score = score + 10
print(score)''', "30"),
  ('''let a = 4
let b = 8
let c = 9
let average = (a + b + c).toFloat() / 3.0
print(average)''', "7.0")],
 [("Variables", "language/variables"), ("Types and inference", "language/types")],
 ["beginner-01-hello-world", "beginner-03-strings"], tags=("basics", "types"))

lesson("beginner-03-strings", "Working with text", B, 15,
 "Strings are everywhere: names, messages, files. OUMUA strings come with many useful methods.",
 ["Combine strings with `+` and interpolation", "Use string methods such as `upper`, `trim`, `split` and `replace`", "Convert text to numbers safely"],
 ["[Variables and types](#/beginner-02-variables-and-types)"],
 [("Joining text", f"""{code('''let first = "Ada"
let last = "Lovelace"
let full = first + " " + last
print(full)
print("Name length: ${full.length()}")''')}"""),
  ("String methods", f"""Methods are called with a dot:

{code('''let raw = "  Hello OUMUA  "
print(raw.trim())
print(raw.trim().upper())
print(raw.contains("OUMUA"))
print(raw.trim().replace("Hello", "Hi"))''')}"""),
  ("Splitting", f"""`split` breaks a string into a list:

{code('''let csv = "red,green,blue"
let colors = csv.split(",")
print(colors)
print(colors.length())''')}"""),
  ("Text to numbers", f"""`parseInteger` returns an optional (`Integer?`) because the text might not be a number. `??` supplies a fallback:

{code('''let age = "42".parseInteger() ?? 0
let bad = "forty".parseInteger() ?? 0
print(age + 1)
print(bad)''')}""")],
 '''let input = "  ada lovelace,36,London  "
let parts = input.trim().split(",")
let name = parts[0]
let age = parts[1].parseInteger() ?? 0
let city = parts[2]
let initials = name.split(" ").map(fn(w) => w.substring(0, 1).upper()).join("")
print("Name: ${name.upper()}")
print("Initials: ${initials}")
print("Next year ${name} will be ${age + 1}")
print("Lives in ${city.lower()} (${city.length()} letters)")''',
 '''Name: ADA LOVELACE
Initials: AL
Next year ada lovelace will be 37
Lives in london (6 letters)''',
 ["Forgetting the parentheses on methods: `name.length` instead of `name.length()`.", "Using a parsed number without handling `None` — use `?? fallback` or `match`.", "Off-by-one with `substring(start, end)`: `end` is exclusive."],
 ["Turn `\"hello world\"` into `\"Hello World\"`.", "Count how many times the letter `a` appears in `\"banana bread\"`."],
 [('''let words = "hello world".split(" ")
let titled = words.map(fn(w) => w.substring(0, 1).upper() + w.substring(1, w.length())).join(" ")
print(titled)''', "Hello World"),
  ('''print("banana bread".count("a"))''', "4")],
 [("Standard library tour", "advanced/stdlib"), ("Standard library reference", "reference/stdlib")],
 ["beginner-02-variables-and-types", "beginner-04-numbers"], tags=("strings",))

lesson("beginner-04-numbers", "Numbers and math", B, 15,
 "OUMUA has two number types. Integers are exact and checked; floats are for measurements and fractions.",
 ["Do arithmetic with `+ - * / %`", "Choose between Integer and Float", "Use the `math` namespace"],
 ["[Variables and types](#/beginner-02-variables-and-types)"],
 [("Integer arithmetic", f"""{code('''print(17 + 5)
print(17 - 5)
print(17 * 5)
print(17 / 5)    -- 3: integer division
print(17 % 5)    -- 2: remainder''')}"""),
  ("Floats", f"""{code('''print(17.0 / 5.0)
print(2.5 * 4.0)
print((10.0 / 3.0).round())''')}"""),
  ("Converting", f"""{code('''let n = 7
let half = n.toFloat() / 2.0
print(half)
print(half.toInteger())''')}"""),
  ("The math namespace", f"""{code('''print(math.pi > 3.14)
print(math.sqrt(16.0))
print(math.pow(2.0, 10.0))
print(10.max(3))
print((-4).abs())''')}

Integer overflow stops the program with a panic instead of silently wrapping around.""")],
 '''let widthCm = 420
let heightCm = 297
let areaCm2 = widthCm * heightCm
let areaM2 = areaCm2.toFloat() / 10000.0
let diagonal = math.sqrt((widthCm * widthCm + heightCm * heightCm).toFloat())
let boxes = 25
let perShelf = 8
print("Area: ${areaCm2} cm² = ${areaM2} m²")
print("Diagonal: ${diagonal.round()} cm")
print("${boxes} boxes need ${(boxes + perShelf - 1) / perShelf} shelves, ${boxes % perShelf} on the last")''',
 '''Area: 124740 cm² = 12.474 m²
Diagonal: 514.0 cm
25 boxes need 4 shelves, 1 on the last''',
 ["Expecting a fraction from integer division: use floats when you need one.", "Mixing Integer and Float in one expression without converting.", "Forgetting that `round()` returns a Float; call `.toInteger()` if you need an Integer."],
 ["Convert 100 degrees Fahrenheit to Celsius: `(f - 32) * 5 / 9` with floats.", "Print whether 2027 is a leap year (divisible by 4 and not by 100, or divisible by 400)."],
 [('''let f = 100.0
let c = (f - 32.0) * 5.0 / 9.0
print(c.round())''', "38.0"),
  ('''let y = 2027
let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
print(leap)''', "false")],
 [("Operators", "language/operators"), ("Types and inference", "language/types")],
 ["beginner-03-strings", "beginner-05-conditions"], tags=("numbers",))

lesson("beginner-05-conditions", "Making decisions", B, 15,
 "Programs react to data. `if` runs code only when a condition is true; `match` chooses between values.",
 ["Write `if`, `else if` and `else`", "Combine conditions with `&&`, `||` and `!`", "Choose a value with `match`"],
 ["[Numbers and math](#/beginner-04-numbers)"],
 [("if and else", f"""{code('''let temperature = 26
if temperature > 25 {
    print("It's hot")
} else {
    print("It's fine")
}''')}"""),
  ("else if", f"""{code('''let score = 74
if score >= 90 {
    print("A")
} else if score >= 70 {
    print("B")
} else {
    print("C")
}''')}"""),
  ("Combining conditions", f"""{code('''let age = 20
let hasTicket = true
if age >= 18 && hasTicket {
    print("Welcome")
}
if !hasTicket || age < 18 {
    print("Sorry")
}''')}"""),
  ("Choosing a value with match", f"""`match` is an expression, so it produces a value:

{code('''let day = 6
let kind = match day {
    6 => "weekend",
    7 => "weekend",
    _ => "weekday",
}
print(kind)''')}

`_` matches anything else.""")],
 '''function ticketPrice(age: Integer, student: Boolean) -> Integer {
    if age < 6 {
        return 0
    } else if age < 18 || student {
        return 8
    } else if age >= 65 {
        return 9
    }
    return 14
}

function label(price: Integer) -> String {
    return match price {
        0 => "free",
        _ => "${price} EUR",
    }
}

print("Age 4: ${label(ticketPrice(4, false))}")
print("Age 16: ${label(ticketPrice(16, false))}")
print("Age 22 student: ${label(ticketPrice(22, true))}")
print("Age 40: ${label(ticketPrice(40, false))}")
print("Age 70: ${label(ticketPrice(70, false))}")''',
 '''Age 4: free
Age 16: 8 EUR
Age 22 student: 8 EUR
Age 40: 14 EUR
Age 70: 9 EUR''',
 ["Using `=` (assignment) instead of `==` (comparison).", "Writing a condition that isn't a Boolean, such as `if count { ... }` — write `if count > 0`.", "Forgetting `_` in a `match` on numbers or strings; the compiler requires a catch-all."],
 ["Print `fizz` if a number is divisible by 3, `buzz` if by 5, `fizzbuzz` if by both, otherwise the number — for 15.", "Use `match` to turn a traffic light colour (\"red\", \"yellow\", \"green\") into an action."],
 [('''let n = 15
if n % 15 == 0 {
    print("fizzbuzz")
} else if n % 3 == 0 {
    print("fizz")
} else if n % 5 == 0 {
    print("buzz")
} else {
    print(n)
}''', "fizzbuzz"),
  ('''let light = "yellow"
let action = match light {
    "red" => "stop",
    "yellow" => "slow down",
    "green" => "go",
    _ => "unknown light",
}
print(action)''', "slow down")],
 [("Conditions and loops", "language/control-flow"), ("Pattern matching", "language/pattern-matching")],
 ["beginner-04-numbers", "beginner-06-loops"], tags=("control-flow",))

lesson("beginner-06-loops", "Loops", B, 15,
 "Loops repeat work: once per item in a list, once per number in a range, or while a condition holds.",
 ["Iterate with `for ... in`", "Use ranges `a..b` and `a..=b`", "Repeat with `while`, and stop early with `break` and `continue`"],
 ["[Making decisions](#/beginner-05-conditions)"],
 [("for over a list", f"""{code('''let fruits = ["apple", "banana", "cherry"]
for fruit in fruits {
    print("I like ${fruit}")
}''')}"""),
  ("Ranges", f"""`1..4` is 1, 2, 3; `1..=4` includes 4.

{code('''for i in 1..=3 {
    print("Round ${i}")
}''')}"""),
  ("while", f"""{code('''var balance = 100
var months = 0
while balance > 0 {
    balance -= 30
    months += 1
}
print("Money lasts ${months} months")''')}"""),
  ("break and continue", f"""{code('''for n in 1..20 {
    if n % 2 == 0 { continue }   -- skip even numbers
    if n > 9 { break }           -- stop the loop
    print(n)
}''')}""")],
 '''let prices = [12, 7, 30, 4, 18]
var total = 0
var expensive = 0
for p in prices {
    total += p
    if p > 15 { expensive += 1 }
}
print("Total: ${total}")
print("Expensive items: ${expensive}")

print("Countdown:")
var n = 3
while n > 0 {
    print(n)
    n -= 1
}
print("Lift off!")

for row in 1..=3 {
    print("*".repeat(row))
}''',
 '''Total: 71
Expensive items: 2
Countdown:
3
2
1
Lift off!
*
**
***''',
 ["Forgetting to change the variable in a `while` loop, which then never ends (hosted runs stop it at the time limit).", "Off-by-one with ranges: `0..3` stops at 2.", "Modifying a list while looping over it — build a new list instead."],
 ["Print the multiplication table of 7 from 7 × 1 to 7 × 5.", "Find the first number above 100 that is divisible by 17, using `while`."],
 [('''for i in 1..=5 {
    print("7 x ${i} = ${7 * i}")
}''', '''7 x 1 = 7
7 x 2 = 14
7 x 3 = 21
7 x 4 = 28
7 x 5 = 35'''),
  ('''var n = 101
while n % 17 != 0 {
    n += 1
}
print(n)''', "102")],
 [("Conditions and loops", "language/control-flow")],
 ["beginner-05-conditions", "beginner-07-functions"], tags=("control-flow", "loops"))

lesson("beginner-07-functions", "Functions", B, 20,
 "Functions name a piece of logic so you can reuse it. In OUMUA, parameter and return types are always written out.",
 ["Declare functions with parameters and return types", "Return values and call functions", "Split a problem into small functions"],
 ["[Loops](#/beginner-06-loops)"],
 [("Declaring a function", f"""{code('''function greet(name: String) -> String {
    return "Hello, ${name}!"
}
print(greet("Grace"))''')}"""),
  ("Several parameters", f"""{code('''function area(width: Float, height: Float) -> Float {
    return width * height
}
print(area(3.0, 4.5))''')}"""),
  ("No return value", f"""A function without `->` returns nothing (`Void`):

{code('''function announce(message: String) {
    print("*** ${message} ***")
}
announce("Sale today")''')}"""),
  ("Functions calling functions", f"""{code('''function isEven(n: Integer) -> Boolean {
    return n % 2 == 0
}
function describe(n: Integer) -> String {
    if isEven(n) { return "${n} is even" }
    return "${n} is odd"
}
print(describe(7))''')}""")],
 '''function celsiusToFahrenheit(c: Float) -> Float {
    return c * 9.0 / 5.0 + 32.0
}

function describe(c: Float) -> String {
    if c < 0.0 { return "freezing" }
    if c < 20.0 { return "cool" }
    return "warm"
}

function report(city: String, c: Float) {
    print("${city}: ${c}°C / ${celsiusToFahrenheit(c)}°F, ${describe(c)}")
}

report("Oslo", -3.0)
report("London", 12.5)
report("Lisbon", 25.0)''',
 '''Oslo: -3.0°C / 26.6°F, freezing
London: 12.5°C / 54.5°F, cool
Lisbon: 25.0°C / 77.0°F, warm''',
 ["Leaving out a parameter type — every parameter needs one.", "Forgetting `return` on some path of a function that returns a value (`E0501`).", "Calling a function with arguments in the wrong order or of the wrong type."],
 ["Write `max3(a, b, c)` that returns the largest of three integers.", "Write `isPalindrome(word)` that checks whether a word reads the same backwards (use `chars()` and `reverse()`)."],
 [('''function max3(a: Integer, b: Integer, c: Integer) -> Integer {
    return a.max(b).max(c)
}
print(max3(4, 11, 7))''', "11"),
  ('''function isPalindrome(word: String) -> Boolean {
    let w = word.lower()
    return w.chars().reverse().join("") == w
}
print(isPalindrome("Level"))
print(isPalindrome("OUMUA"))''', '''true
false''')],
 [("Functions and lambdas", "language/functions")],
 ["beginner-06-loops", "beginner-08-lists"], tags=("functions",))

lesson("beginner-08-lists", "Lists", B, 20,
 "A list holds many values of the same type in order. Lists grow as you add items.",
 ["Create lists and read items by index", "Add, remove and search items", "Transform lists with `map`, `filter` and `reduce`"],
 ["[Functions](#/beginner-07-functions)"],
 [("Creating and reading", f"""{code('''let planets = ["Mercury", "Venus", "Earth"]
print(planets[0])
print(planets.length())
print(planets.get(10) ?? "no such planet")''')}

`list[i]` stops the program if `i` is out of range; `list.get(i)` returns an optional instead."""),
  ("Changing a list", f"""{code('''let todo = ["shop"]
todo.push("cook")
todo.push("clean")
todo.removeAt(0)
print(todo)
print(todo.contains("cook"))''')}"""),
  ("map, filter, reduce", f"""These take a small function (a lambda) written `fn(x) => ...`:

{code('''let nums = [3, 8, 1, 6]
print(nums.map(fn(n) => n * 2))
print(nums.filter(fn(n) => n > 4))
print(nums.reduce(0, fn(sum, n) => sum + n))''')}"""),
  ("Sorting", f"""{code('''let words = ["pear", "fig", "banana"]
print(words.sortBy(fn(a, b) => a.length() < b.length()))''')}""")],
 '''let scores = [72, 95, 58, 88, 64, 91]
let passed = scores.filter(fn(s) => s >= 60)
let total = scores.reduce(0, fn(sum, s) => sum + s)
let average = total.toFloat() / scores.length().toFloat()
let best = scores.sortBy(fn(a, b) => a > b).take(3)
let curved = scores.map(fn(s) => (s + 5).min(100))
print("Passed: ${passed.length()} of ${scores.length()}")
print("Average: ${average}")
print("Top three: ${best}")
print("Curved: ${curved}")''',
 '''Passed: 5 of 6
Average: 78.0
Top three: [95, 91, 88]
Curved: [77, 100, 63, 93, 69, 96]''',
 ["Indexing past the end with `list[i]` — check `length()` or use `get(i)`.", "Expecting `map` to change the list in place: it returns a new list.", "Mixing types in one list such as `[1, \"two\"]` — a list has one element type."],
 ["From `[\"ada\", \"grace\", \"linus\"]`, print the names in upper case joined by `, `.", "Return the second-largest number of `[4, 9, 2, 9, 7]` (ignore duplicates with `distinct`)."],
 [('''let names = ["ada", "grace", "linus"]
print(names.map(fn(n) => n.upper()).join(", "))''', "ADA, GRACE, LINUS"),
  ('''let nums = [4, 9, 2, 9, 7]
let sorted = nums.distinct().sortBy(fn(a, b) => a > b)
print(sorted.get(1) ?? 0)''', "7")],
 [("Collections", "language/collections"), ("Standard library reference", "reference/stdlib")],
 ["beginner-07-functions", "beginner-09-maps-and-sets"], tags=("collections",))

lesson("beginner-09-maps-and-sets", "Maps and sets", B, 20,
 "A map looks values up by key, like a dictionary. A set remembers which values you've seen, without duplicates.",
 ["Create maps, read and update entries", "Loop over map keys", "Use sets to remove duplicates and test membership"],
 ["[Lists](#/beginner-08-lists)"],
 [("Maps", f"""{code('''let capitals = {"France": "Paris", "Japan": "Tokyo"}
capitals.set("Kenya", "Nairobi")
print(capitals.get("Japan") ?? "?")
print(capitals.get("Peru") ?? "unknown")
print(capitals.has("France"))''')}

`get` returns an optional because the key might be missing."""),
  ("Updating counts", f"""{code('''let counts: Map<String, Integer> = {}
for word in ["a", "b", "a"] {
    counts.set(word, (counts.get(word) ?? 0) + 1)
}
print(counts)''')}

An empty map needs a type annotation, because there's nothing to infer the types from."""),
  ("Looping over a map", f"""{code('''let stock = {"apples": 3, "pears": 0}
for item in stock.keys() {
    print("${item}: ${stock.get(item) ?? 0}")
}''')}"""),
  ("Sets", f"""Set literals use `#{{...}}`:

{code('''let tags = #{"news", "sport"}
tags.add("news")      -- already there
tags.add("weather")
print(tags.length())
print(tags.has("sport"))''')}""")],
 '''let text = "the cat and the dog and the bird"
let counts: Map<String, Integer> = {}
let unique: Set<String> = #{}
for word in text.split(" ") {
    counts.set(word, (counts.get(word) ?? 0) + 1)
    unique.add(word)
}
print("Words: ${text.split(" ").length()}, unique: ${unique.length()}")
for word in counts.keys() {
    let n = counts.get(word) ?? 0
    if n > 1 { print("${word} appears ${n} times") }
}
print("Contains 'fish': ${unique.has("fish")}")''',
 '''Words: 8, unique: 5
the appears 3 times
and appears 2 times
Contains 'fish': false''',
 ["Using `map[key]` for a key that might be missing — it stops the program; use `get(key) ?? default`.", "Forgetting the type annotation on an empty map or set.", "Expecting a set to keep duplicates or a particular sort order (it keeps insertion order)."],
 ["Build a map from fruit to price and print the total price of `[\"apple\", \"pear\", \"apple\"]`.", "Given two lists of guests, print the names that appear in both (use sets)."],
 [('''let prices = {"apple": 2, "pear": 3}
var total = 0
for f in ["apple", "pear", "apple"] {
    total += prices.get(f) ?? 0
}
print(total)''', "7"),
  ('''let monday = #{"ada", "grace", "linus"}
let tuesday = #{"linus", "ada", "alan"}
print(monday.intersection(tuesday).toList())''', '''["ada", "linus"]''')],
 [("Collections", "language/collections")],
 ["beginner-08-lists", "beginner-10-first-project"], tags=("collections",))

lesson("beginner-10-first-project", "Your first project: a grade book", B, 30,
 "Time to put it together. You'll build a small grade book as a real project: several functions, a test, and a report.",
 ["Structure a program as small functions", "Create a project with `oumua new` or Studio, and add a test", "Run tests and read their results"],
 ["Lessons 1–9 of the beginner path"],
 [("Create the project", f"""In Studio: **New project** → **Hello** template → name it `gradebook`. With the CLI:

{code('''oumua new gradebook
cd gradebook''', "sh")}

Your code goes in `src/main.oum`; tests go in `tests/`."""),
  ("Model the data", f"""Store each student's scores in a map from name to a list of integers:

{code('''let grades: Map<String, List<Integer>> = {
    "Ada": [92, 88, 95],
    "Linus": [70, 64, 81],
}
print(grades.keys())''')}"""),
  ("Write small functions", f"""{code('''function average(scores: List<Integer>) -> Float {
    if scores.isEmpty() { return 0.0 }
    return scores.reduce(0, fn(s, x) => s + x).toFloat() / scores.length().toFloat()
}

function letter(avg: Float) -> String {
    if avg >= 90.0 { return "A" }
    if avg >= 80.0 { return "B" }
    if avg >= 70.0 { return "C" }
    return "D"
}

print(letter(average([92, 88, 95])))''')}"""),
  ("Add a test", f"""Create `tests/grades_test.oum`. Tests are `test "name" {{ ... }}` blocks with assertions:

{code('''function average(scores: List<Integer>) -> Float {
    if scores.isEmpty() { return 0.0 }
    return scores.reduce(0, fn(s, x) => s + x).toFloat() / scores.length().toFloat()
}

test "average of an empty list is zero" {
    assertEqual(average([]), 0.0)
}

test "average of three scores" {
    assertEqual(average([90, 80, 70]), 80.0)
}''')}

Run them with **Test** in Studio or `oumua test`. In a real project you'd `export` the functions from `src/` and import them in the test file.""")],
 '''function average(scores: List<Integer>) -> Float {
    if scores.isEmpty() { return 0.0 }
    return scores.reduce(0, fn(s, x) => s + x).toFloat() / scores.length().toFloat()
}

function letter(avg: Float) -> String {
    if avg >= 90.0 { return "A" }
    if avg >= 80.0 { return "B" }
    if avg >= 70.0 { return "C" }
    return "D"
}

let grades: Map<String, List<Integer>> = {
    "Ada": [92, 88, 95],
    "Grace": [85, 79, 90],
    "Linus": [70, 64, 81],
}

var classTotal = 0.0
for name in grades.keys() {
    let avg = average(grades.get(name) ?? [])
    classTotal += avg
    print("${name.padEnd(6, " ")} ${avg.round()} ${letter(avg)}")
}
print("Class average: ${(classTotal / grades.length().toFloat()).round()}")''',
 '''Ada    92.0 A
Grace  85.0 B
Linus  72.0 C
Class average: 83.0''',
 ["Dividing by zero for a student with no scores — handle the empty list first.", "Putting tests in `src/main.oum` and forgetting they only run with `oumua test`.", "Comparing floats that went through arithmetic for exact equality in tests — round first if needed."],
 ["Add a function `best(scores)` that returns the highest score as `Integer?` and print each student's best score.", "Write a test for `letter` that checks the boundaries 90.0 and 89.9."],
 [('''function best(scores: List<Integer>) -> Integer? {
    return scores.sortBy(fn(a, b) => a > b).first()
}
print(best([70, 64, 81]) ?? 0)
print(best([]) ?? 0)''', '''81
0'''),
  '''function letter(avg: Float) -> String {
    if avg >= 90.0 { return "A" }
    if avg >= 80.0 { return "B" }
    if avg >= 70.0 { return "C" }
    return "D"
}

test "letter boundaries" {
    assertEqual(letter(90.0), "A")
    assertEqual(letter(89.9), "B")
}'''],
 [("Project structure", "getting-started/project-structure"), ("Testing", "advanced/testing")],
 ["beginner-09-maps-and-sets", "intermediate-01-optionals"], tags=("project", "testing"))
