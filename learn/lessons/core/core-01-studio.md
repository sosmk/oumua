# Your first project in Studio
<!-- lesson: {"id": "core-01-studio", "title": "Your first project in Studio", "level": "core", "order": 1, "minutes": 15, "tags": ["studio", "desktop"], "related": ["beginner-10-first-project", "core-02-fix-it-in-studio"], "docs": ["getting-started/studio"], "ai": false} -->

Studio is the full editor for Oumua. It runs on your own computer, works offline, and keeps each project in a folder.

## Objectives

- Install Studio and open a project
- Run a program and read its output
- Find your way around the window

## Prerequisites

- A Mac, Windows or Linux computer. [Download Studio](/#download) for free.
- [Hello, world](#/beginner-01-hello-world)

## Steps

### 1. Make a project

The first time you open Studio, it takes you on a short tour and opens a small starter project. To make your own later, choose **New project** and give it a name. Each project is a folder, and your program goes in `src/main.oum`.

### 2. Find your way around

| Where | What it's for |
|---|---|
| Left edge | Files, search, and running step by step |
| Middle | Your code. Mistakes are underlined while you type |
| Bottom | Output, problems and test results |
| Top | Run, Test and Debug |

### 3. Write something and run it

Replace what's in `src/main.oum` with this:

```oumua
let planets = ["Mercury", "Venus", "Earth"]
for planet in planets {
    print("Hello, ${planet}")
}
```

Press **Run**, or Ctrl+Enter (Cmd+Enter on a Mac). The answer shows up in Output at the bottom.

### 4. Let Studio help you type

Type `planets.` and stop. Studio lists everything a list can do. Rest your mouse on a name to see its type.

### 5. Save

Press Ctrl+S (Cmd+S on a Mac). Your files are ordinary files in an ordinary folder, so you can copy or back them up like anything else.

## The complete program

```oumua
let planets = ["Mercury", "Venus", "Earth", "Mars"]

function describe(name: String, position: Integer) -> String {
    return "${position}. ${name}, ${name.length()} letters"
}

for i in 0..planets.length() {
    print(describe(planets[i], i + 1))
}
```

## Expected output

```text
1. Mercury, 7 letters
2. Venus, 5 letters
3. Earth, 5 letters
4. Mars, 4 letters
```

## Common mistakes

- Looking for the output before pressing Run. Studio checks your code while you type, but it only runs when you ask.
- Your computer may warn you the first time you open Studio, because it isn't signed by a big company. The download section on the homepage shows what to press.

## Exercises

1. Add Jupiter to the list and run it again.
2. Print only the planets with more than 5 letters.

## Solutions

### Exercise 1

```oumua
let planets = ["Mercury", "Venus", "Earth", "Mars", "Jupiter"]
print(planets.length())
print(planets.last().unwrap())
```

Output:

```text
5
Jupiter
```

### Exercise 2

```oumua
let planets = ["Mercury", "Venus", "Earth", "Mars"]
for planet in planets.filter(fn(p) => p.length() > 5) { print(planet) }
```

Output:

```text
Mercury
```

## Learn more

- [Using Studio](/docs/#/getting-started/studio)

## Related tutorials

- [beginner-10-first-project](#/beginner-10-first-project)
- [core-02-fix-it-in-studio](#/core-02-fix-it-in-studio)
