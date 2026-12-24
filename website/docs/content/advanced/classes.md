# Classes and interfaces

## Classes

A class groups fields and methods. Calling the class name constructs an instance.

```oumua
class Account {
    let owner: String
    var balance: Integer = 0

    function deposit(amount: Integer) {
        self.balance += amount
    }

    function describe() -> String {
        return "${self.owner}: ${self.balance}"
    }
}

let acct = Account("Ada")          -- memberwise initializer: fields without defaults, in order
acct.deposit(50)
print(acct.describe())             -- Ada: 50
```

- `let` fields can only be assigned in `init`; `var` fields can change anywhere.
- Fields without a default must be set by the initializer (`E0703`).
- Instances are references: assigning an instance to another binding doesn't copy it.

## Custom initializers

```oumua
class Temperature {
    let celsius: Float
    init(fahrenheit: Float) {
        self.celsius = (fahrenheit - 32.0) * 5.0 / 9.0
    }
}
let t = Temperature(212.0)
print(t.celsius)                   -- 100.0
```

## Interfaces

An interface lists method signatures. A class conforms only by declaring `implements`, and the compiler checks that every method is present with the same signature (`E0704`).

```oumua
interface Notifier {
    function send(message: String) -> Boolean
}

class ConsoleNotifier implements Notifier {
    let prefix: String
    function send(message: String) -> Boolean {
        print("${self.prefix} ${message}")
        return true
    }
}

class SilentNotifier implements Notifier {
    function send(message: String) -> Boolean { return false }
}

let channels: List<Notifier> = [ConsoleNotifier("[alert]"), SilentNotifier()]
for c in channels { c.send("disk almost full") }
```

## Composition instead of inheritance

OUMUA has no class inheritance. Share behaviour by holding another object and by implementing interfaces:

```oumua
class Logger {
    var lines: List<String> = []
    function log(s: String) { self.lines.push(s) }
}

class Service {
    let name: String
    let logger: Logger
    function start() { self.logger.log("${self.name} started") }
}

let logger = Logger()
Service("api", logger).start()
Service("worker", logger).start()
print(logger.lines)
```

## Generic classes

```oumua
class Stack<T> {
    var items: List<T> = []
    function push(item: T) { self.items.push(item) }
    function pop() -> T? { return self.items.pop() }
    function size() -> Integer { return self.items.length() }
}

let s = Stack<String>()
s.push("a")
s.push("b")
print(s.pop() ?? "empty")          -- b
print(s.size())                    -- 1
```

## Data classes and JSON

Classes whose fields are serialisable (primitives, collections, optionals, results and other such classes) can be converted to and from JSON and used as AI outputs. See [JSON](#/advanced/json).
