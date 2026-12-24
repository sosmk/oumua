# Interfaces and composition
<!-- lesson: {"id": "intermediate-05-interfaces", "title": "Interfaces and composition", "level": "intermediate", "order": 5, "minutes": 25, "tags": ["interfaces"], "related": ["intermediate-04-classes", "intermediate-06-lambdas-and-pipelines"], "docs": ["advanced/classes"], "ai": false} -->

An interface describes what something can do. Different classes can implement the same interface, and code that uses the interface works with all of them.

## Objectives

- Declare an interface and implement it
- Store different classes in one list through an interface
- Reuse behaviour with composition instead of inheritance

## Prerequisites

- [Classes](#/intermediate-04-classes)

## Steps

### 1. Declaring an interface

```oumua
interface Shape {
    function area() -> Float
    function name() -> String
}
```

### 2. Implementing it

```oumua
interface Shape {
    function area() -> Float
}
class Square implements Shape {
    let side: Float
    function area() -> Float { return self.side * self.side }
}
let s: Shape = Square(2.0)
print(s.area())
```

The compiler checks every method is present with the same signature (`E0704`).

### 3. Composition

OUMUA has no class inheritance. Give a class another object to do part of the work:

```oumua
class Formatter {
    let currency: String
    function money(cents: Integer) -> String { return "${cents / 100} ${self.currency}" }
}
class Invoice {
    let total: Integer
    let fmt: Formatter
    function show() -> String { return "Total: ${self.fmt.money(self.total)}" }
}
print(Invoice(4200, Formatter("EUR")).show())
```

## The complete program

```oumua
interface Notifier {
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
print("Email attempts: ${email.sent}")
```

## Expected output

```text
["email"]
["sms"]
Email attempts: 2
```

## Common mistakes

- Forgetting `implements` — interfaces are nominal, so matching methods alone aren't enough.
- Implementing a method with a different signature.
- Looking for `extends`: compose objects instead.

## Exercises

1. Add a `PushNotifier` that delivers only to users whose name starts with `app:` and add it to the list.
2. Write an interface `Priced` with `price() -> Integer`, two classes implementing it, and a function that sums a `List<Priced>`.

## Solutions

### Exercise 1

```oumua
interface Notifier {
    function send(user: String) -> Boolean
}
class PushNotifier implements Notifier {
    function send(user: String) -> Boolean { return user.startsWith("app:") }
}
let n: Notifier = PushNotifier()
print(n.send("app:ada"))
```

Output:

```text
true
```

### Exercise 2

```oumua
interface Priced {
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
print(total([Book(), Pen(), Pen()]))
```

Output:

```text
26
```

## Learn more

- [Classes and interfaces](/docs/#/advanced/classes)

## Related tutorials

- [intermediate-04-classes](#/intermediate-04-classes)
- [intermediate-06-lambdas-and-pipelines](#/intermediate-06-lambdas-and-pipelines)
