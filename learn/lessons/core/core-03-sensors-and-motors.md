# Read sensors and move things
<!-- lesson: {"id": "core-03-sensors-and-motors", "title": "Read sensors and move things", "level": "core", "order": 3, "minutes": 25, "tags": ["device", "sensors", "robots"], "related": ["advanced-02-async-tasks", "core-04-put-it-in-your-project"], "docs": ["advanced/core", "advanced/async"], "ai": false} -->

With `device`, a program can read a sensor or run a motor. You don't need any hardware to start: the Playground gives you a pretend device with sliders.

## Objectives

- Read a number from outside your program with `device.read`
- Control something with `device.write`
- Keep a program running and reacting

## Prerequisites

- [Loops](#/beginner-06-loops)
- [Async and tasks](#/advanced-02-async-tasks)

## Steps

### 1. Read a sensor

```oumua
let temperature = device.read("temperature")
print("It's ${temperature} degrees")
```

Open this in the Playground and run it. A slider called `temperature` appears above the output. You choose the names, and every number is a `Float`. A new slider starts at 0.

### 2. Control something

```oumua
let temperature = device.read("temperature")
if temperature < 20.0 {
    device.write("heater", 1.0)
} else {
    device.write("heater", 0.0)
}
```

`heater` gets a meter that shows what your program sent. Most people use 0 for off and 1 for on, but any number works.

### 3. Keep watching

A real device never stops looking. Put the check in a loop, and wait a moment each time around:

```oumua
async function thermostat(times: Integer) {
    for _ in 0..times {
        let cold = device.read("temperature") < 20.0
        device.write("heater", match cold { true => 1.0, false => 0.0 })
        await sleep(100)
    }
}
await thermostat(5)
```

Change `for _ in 0..times` to `while true` and it runs until you press **Stop**. Now move the slider and watch the heater turn on and off.

### 4. Stop it from flickering

At exactly 20 degrees, that heater would switch on and off all the time. Real thermostats leave a gap: on below 20, off above 22. The complete program does that.

### 5. The same thing in Studio

Studio 1.2 and newer show the same sliders and meters above the output when you press Run. On the command line, choose the values yourself with `oumua run --device=temperature=12 my-program.oum`.

## The complete program

```oumua
class Thermostat {
    var on: Boolean

    --- On below 20, off above 22, and no change in between.
    function decide(temperature: Float) -> Boolean {
        if temperature < 20.0 { self.on = true }
        if temperature > 22.0 { self.on = false }
        return self.on
    }
}

let thermostat = Thermostat(false)
for temperature in [18.0, 19.5, 21.0, 22.5, 21.0, 19.0] {
    let on = thermostat.decide(temperature)
    device.write("heater", match on { true => 1.0, false => 0.0 })
    print("${temperature}: heater ${match on { true => "on", false => "off" }}")
}
```

## Expected output

```text
18.0: heater on
19.5: heater on
21.0: heater on
22.5: heater off
21.0: heater off
19.0: heater on
```

## Common mistakes

- Writing `device.write("heater", 1)`. Device numbers are Floats, so use `1.0`.
- A `while true` loop without `await sleep(...)`. The program runs flat out and never gives the sliders a chance.
- Spelling a name two ways. `"Heater"` and `"heater"` are different.

## Exercises

1. Write `brightness(light: Float) -> Float` for a night light: full brightness (1.0) in the dark, off when the light sensor reads 100, and in between otherwise.
2. Make a car stop: write 0.0 to `"motor"` when `"distance"` is under 20, and 1.0 otherwise.

## Solutions

### Exercise 1

```oumua
function brightness(light: Float) -> Float {
    return (1.0 - light / 100.0).max(0.0).min(1.0)
}
for light in [0.0, 25.0, 100.0, 140.0] { print(brightness(light)) }
device.write("lamp", brightness(device.read("light")))
```

Output:

```text
1.0
0.75
0.0
0.0
```

### Exercise 2

```oumua
function motorFor(distance: Float) -> Float {
    if distance < 20.0 { return 0.0 }
    return 1.0
}
print(motorFor(5.0))
print(motorFor(80.0))
device.write("motor", motorFor(device.read("distance")))
```

Output:

```text
0.0
1.0
```

## Learn more

- [Put Oumua in anything](/docs/#/advanced/core)
- [Async and tasks](/docs/#/advanced/async)

## Related tutorials

- [advanced-02-async-tasks](#/advanced-02-async-tasks)
- [core-04-put-it-in-your-project](#/core-04-put-it-in-your-project)
