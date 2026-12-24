# Classes
<!-- lesson: {"id": "intermediate-04-classes", "title": "Classes", "level": "intermediate", "order": 4, "minutes": 25, "tags": ["classes"], "related": ["intermediate-03-pattern-matching", "intermediate-05-interfaces"], "docs": ["advanced/classes"], "ai": false} -->

Classes bundle data and the functions that work on it. You construct an instance by calling the class name.

## Objectives

- Declare classes with `let` and `var` fields
- Write methods that use `self`
- Write a custom `init`

## Prerequisites

- [Pattern matching](#/intermediate-03-pattern-matching)

## Steps

### 1. Fields and construction

```oumua
class Book {
    let title: String
    let pages: Integer
}
let b = Book("Dune", 412)
print("${b.title} has ${b.pages} pages")
```

Without an `init`, the constructor takes the fields without defaults, in order.

### 2. Methods and self

```oumua
class Counter {
    var value: Integer = 0
    function increment() { self.value += 1 }
}
let c = Counter()
c.increment()
c.increment()
print(c.value)
```

### 3. Custom init

```oumua
class Rectangle {
    let width: Float
    let height: Float
    init(side: Float) {
        self.width = side
        self.height = side
    }
    function area() -> Float { return self.width * self.height }
}
print(Rectangle(3.0).area())
```

### 4. Objects are shared

Assigning an instance doesn't copy it:

```oumua
class Box {
    var items: Integer = 0
}
let a = Box()
let b = a
b.items = 5
print(a.items)
```

## The complete program

```oumua
class Item {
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
print("Items: ${cart.items.length()}")
```

## Expected output

```text
2 x tea, 1 x cake = 11.25
Items: 2
```

## Common mistakes

- Assigning to a `let` field outside `init`.
- Forgetting `self.` when reading a field inside a method.
- Expecting `let b = a` to copy an object.

## Exercises

1. Add a method `remove(name)` to a small `Cart` class that removes an item and returns `Boolean`.
2. Write a `Temperature` class with `init(fahrenheit: Float)` and a `celsius` field.

## Solutions

### Exercise 1

```oumua
class Cart {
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
print(c.remove("tea"))
```

Output:

```text
true
false
```

### Exercise 2

```oumua
class Temperature {
    let celsius: Float
    init(fahrenheit: Float) { self.celsius = (fahrenheit - 32.0) * 5.0 / 9.0 }
}
print(Temperature(212.0).celsius)
```

Output:

```text
100.0
```

## Learn more

- [Classes and interfaces](/docs/#/advanced/classes)

## Related tutorials

- [intermediate-03-pattern-matching](#/intermediate-03-pattern-matching)
- [intermediate-05-interfaces](#/intermediate-05-interfaces)
