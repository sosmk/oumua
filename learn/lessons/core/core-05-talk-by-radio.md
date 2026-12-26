# Make programs talk to each other
<!-- lesson: {"id": "core-05-talk-by-radio", "title": "Make programs talk to each other", "level": "core", "order": 5, "minutes": 25, "tags": ["device", "messages", "robots"], "related": ["core-03-sensors-and-motors", "intermediate-02-results-and-errors"], "docs": ["advanced/demos", "advanced/core"], "ai": false} -->

Two devices can't share a variable. They send each other messages. That's how the 48 drones in our demo agree on what to do, and it works for two robots as well.

## Objectives

- Send text with `device.send`
- Pick up messages with `device.receive`
- Understand a message safely, even a broken one

## Prerequisites

- [Read sensors and move things](#/core-03-sensors-and-motors)
- [Optionals](#/intermediate-01-optionals)

## Steps

### 1. Send something

```oumua
device.send("radio", "hello from robot 1")
```

In the Playground, the message shows up in the output.

### 2. Listen

Messages arrive when they like, so `receive` gives you one if there is one, and `None` if there isn't:

```oumua
match device.receive("radio") {
    Some(text) => print("I heard: ${text}"),
    None => print("It's quiet"),
}
```

Run it in the Playground and a box appears where you can send your program a message. To give yourself time to type, listen in a loop with `await sleep(100)`.

### 3. Agree on a format

Decide what a message looks like. Here it's a word, then a number:

```oumua
let parts = "speed 0.5".split(" ")
print(parts[0])
print(parts[1].parseFloat())
```

### 4. Expect broken messages

Radios lose things. Never trust a message until you've checked it. `parseFloat` returns `None` when the text isn't a number, so Oumua makes you decide what happens.

### 5. Watch it happen for real

Open the [drone demo](/demos/drones/) and press **Knock out the leader**. Find `function lead` in the code. When a drone hears nothing for a while, it decides to take over.

## The complete program

```oumua
class Order {
    let what: String
    let amount: Float
}

--- Turns a message into an order, or says what's wrong with it.
function understand(message: String) -> Result<Order, String> {
    let parts = message.split(" ")
    if parts.length() != 2 { return Err("expected a word and a number") }
    return match parts[1].parseFloat() {
        Some(amount) => Ok(Order(parts[0], amount)),
        None => Err("'${parts[1]}' isn't a number"),
    }
}

for message in ["speed 0.5", "turn left", "stop"] {
    match understand(message) {
        Ok(order) => {
            device.write(order.what, order.amount)
            print("Set ${order.what} to ${order.amount}")
        },
        Err(problem) => print("Ignored: ${problem}"),
    }
}
```

## Expected output

```text
Set speed to 0.5
Ignored: 'left' isn't a number
Ignored: expected a word and a number
```

## Common mistakes

- Waiting forever for a message. The other device might be switched off, so decide what to do after a while.
- Using `parts[1]` before checking that there are two parts. A short message would stop your program.

## Exercises

1. Write `reply(message: String) -> String` that answers `"ping"` with `"pong"` and anything else with `"what?"`.
2. Write `isLeader(me: Integer, others: List<Integer>) -> Boolean`: the lowest number leads.

## Solutions

### Exercise 1

```oumua
function reply(message: String) -> String {
    return match message {
        "ping" => "pong",
        _ => "what?",
    }
}
print(reply("ping"))
print(reply("hello"))
device.send("radio", reply("ping"))
```

Output:

```text
pong
what?
```

### Exercise 2

```oumua
function isLeader(me: Integer, others: List<Integer>) -> Boolean {
    return others.all(fn(other) => me < other)
}
print(isLeader(2, [5, 3, 9]))
print(isLeader(5, [2, 3, 9]))
```

Output:

```text
true
false
```

## Learn more

- [How the demos work](/docs/#/advanced/demos)
- [Put Oumua in anything](/docs/#/advanced/core)

## Related tutorials

- [core-03-sensors-and-motors](#/core-03-sensors-and-motors)
- [intermediate-02-results-and-errors](#/intermediate-02-results-and-errors)
