# Put your program inside something
<!-- lesson: {"id": "core-04-put-it-in-your-project", "title": "Put your program inside something", "level": "core", "order": 4, "minutes": 30, "tags": ["core", "c", "web", "device"], "related": ["core-03-sensors-and-motors", "core-05-talk-by-radio"], "docs": ["advanced/core", "advanced/demos"], "ai": false} -->

Oumua Core runs a finished Oumua program inside another project, such as a web page, a game or a chip. In this lesson you build a program into one small file and run it with Core.

## Objectives

- Build a program into an `.oumb` file
- Run it with Core on your own computer
- Connect it to a web page

## Prerequisites

- [Read sensors and move things](#/core-03-sensors-and-motors)
- [Download Core](/core/) and unzip it
- For step 2, a C compiler. On a Mac, run `xcode-select --install`. For step 5, the [command line version](/docs/#/getting-started/install) of Oumua.

## Steps

### 1. What Core is

Studio is where you make a program. Core is what runs it afterwards, inside something else. Core is small enough to go in the thing you're building, and it only knows about the sensors and motors you connect to it.

### 2. Fly the rocket on your computer

Open a terminal in the folder you unzipped and run:

```text
cc -O2 -o rocket examples/rocket.c oumua.c -lm
./rocket examples/rocket.oumb
```

A simulated rocket lands itself. The rocket is written in C. Its brain is `rocket.oumb`, built from the Oumua program next to it. Give it a storm and a failing engine by adding `wind=-26 gusts=11 cut=600` to the end.

### 3. See how they're connected

Open `examples/rocket.c`. The program says `device.read("altitude")`, and this C function answers:

```text
static int read(void *ctx, const char *name, double *v) {
    if (!strcmp(name, "altitude")) *v = rocket.height;
    else return 0;      /* there's no such sensor */
    return 1;
}
```

On a real device, you'd read a real sensor there. The Oumua program wouldn't change at all.

### 4. Put it in a web page

The `web` folder has a page with a temperature slider and a heater. An Oumua thermostat decides when the heater is on. Run `npx serve web`, open the address it shows, and move the slider.

### 5. Use your own program

Build it, then swap your file for the one in the example:

```text
oumua build --release my-program.oum -o my-program.oumb
```

### 6. Know its limits

- Core needs a 32-bit chip or better. An Arduino Uno is too small.
- Files, web requests and AI aren't available on Core. They give your program an `Err` it can handle.
- Core hasn't been run on a real board yet. Never use it where a mistake could hurt someone.

## The complete program

This is a program you could build for Core. It counts how often something comes close, and blinks a light.

```oumua
class Counter {
    var near: Boolean
    var count: Integer

    --- Counts once each time something arrives, not the whole time it stays.
    function look(distance: Float) {
        let isNear = distance < 30.0
        if isNear && !self.near { self.count += 1 }
        self.near = isNear
        device.write("light", match isNear { true => 1.0, false => 0.0 })
    }
}

let counter = Counter(false, 0)
for distance in [100.0, 25.0, 20.0, 90.0, 15.0, 80.0] { counter.look(distance) }
print("Someone came by ${counter.count} times")
```

## Expected output

```text
Someone came by 2 times
```

## Common mistakes

- Giving Core an `.oum` file. It runs the built `.oumb` file.
- Using a name your project doesn't know. The program stops and says so, such as `this device has no input called 'altitude'`.
- Changing the program and forgetting to build it again.

## Exercises

1. Change the counter so it only counts after something has been near for two looks in a row.
2. In `web/index.html`, add a second reading called `"humidity"`. What do you have to change?

## Solutions

### Exercise 1

```oumua
class Counter {
    var looks: Integer
    var count: Integer

    function look(distance: Float) {
        if distance < 30.0 { self.looks += 1 } else { self.looks = 0 }
        if self.looks == 2 { self.count += 1 }
    }
}

let counter = Counter(0, 0)
for distance in [100.0, 25.0, 20.0, 90.0, 15.0, 80.0] { counter.look(distance) }
print(counter.count)
```

Output:

```text
1
```

### Exercise 2

Add a slider with its own id, and give it an answer in `read`. Then use `device.read("humidity")` in your program and build it again:

```text
read: (name) => ({ temperature: Number($("t").value), humidity: Number($("u").value) })[name],
```

## Learn more

- [Put Oumua in anything](/docs/#/advanced/core)
- [How the demos work](/docs/#/advanced/demos)

## Related tutorials

- [core-03-sensors-and-motors](#/core-03-sensors-and-motors)
- [core-05-talk-by-radio](#/core-05-talk-by-radio)
