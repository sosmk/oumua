# Your first program

This page takes you from an empty folder to a running, tested program.

## 1. Create a project

In **Studio** (desktop or web): **New project** → template **Hello** → **Create**.

With the **CLI**:

```sh
oumua new hello-app
cd hello-app
```

## 2. Write some code

Replace `src/main.oum` with:

```oumua
function greet(name: String) -> String {
    return "Hello, ${name}!"
}

let names = ["Ada", "Grace", "Linus"]
for n in names {
    print(greet(n))
}
```

- `function` declares a function; parameter and return types are required.
- `let` creates an immutable binding. Its type (`List<String>`) is inferred.
- `"${expr}"` interpolates any value into a string.

## 3. Run it

Press **Run** (Ctrl+Enter) in Studio, or:

```sh
oumua run
```

Expected output:

```text
Hello, Ada!
Hello, Grace!
Hello, Linus!
```

## 4. Add a test

Create `tests/greet_test.oum`:

```text
import { greet } from "../src/main"
```

Tests import exported declarations, so mark the function `export function greet(...)` in `src/main.oum`. A complete, self-contained test looks like this:

```oumua
function greet(name: String) -> String {
    return "Hello, ${name}!"
}

test "greet includes the name" {
    assertEqual(greet("Ada"), "Hello, Ada!")
}
```

Run it with **Test** in Studio or `oumua test`.

## 5. Make a mistake on purpose

Change `greet(n)` to `greet(42)`. Studio underlines it immediately and `oumua check` prints:

```text
error[E0301]: type mismatch: expected String, found Integer
  --> src/main.oum:7:17
   |
 7 |     print(greet(42))
   |                 ^^ convert with .toString() or use interpolation "${value}"
```

Every diagnostic has a stable code; see [Error codes](#/reference/errors).

## Next

- [Project structure](#/getting-started/project-structure)
- [Learning Center](/learn/) lesson 1 covers this page in more depth, with exercises.
