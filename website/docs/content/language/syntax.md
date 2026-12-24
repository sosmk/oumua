# Syntax

OUMUA source files are UTF-8 text with the `.oum` extension. Statements end at the end of a line; there are no semicolons. Blocks use braces.

## Comments

```oumua
-- a line comment
--- a doc comment, attached to the next declaration (shown in hover and given to AI models for tools)
--[ a block comment
    that spans lines ]--
let x = 1   -- comments can follow code
print(x)
```

## Identifiers and keywords

Identifiers start with a letter or `_` and contain letters, digits and `_`. By convention, types use `PascalCase`, everything else `camelCase`.

Keywords: `let var function return if else while for in break continue true false class interface implements init self import export as match async await extend namespace native fn`. Contextual keywords (ordinary identifiers everywhere else): `from` (in imports), `test` (before a string at top level), `ai` with `task`/`agent` (at top level) and `tool` (before `function`). `Some`, `None`, `Ok` and `Err` are standard constructors.

## Literals

```oumua
let i = 42                 -- Integer (64-bit, checked)
let big = 1_000_000        -- underscores for readability
let mask = 0xFF            -- hex; 0b1010 is binary
let f = 3.14               -- Float; 1.0e-9 and 2e10 also work
let s = "line\tone\n"      -- escapes: \n \t \r \0 \\ \" \$ \u{1F600}
let name = "OUMUA"
let t = "Hello ${name}, 2 + 2 = ${2 + 2}"   -- interpolation
let b = true               -- Boolean
let none: Integer? = None  -- the empty optional
let list = [1, 2, 3]
let map = {"a": 1, "b": 2}
let set = #{"red", "green"}
print(t)
```

## Statements and expressions

`if`, `while`, `for`, bindings and assignments are statements. `match`, calls, operators, literals and lambdas are expressions. A long expression may continue on the next line after an operator, a comma or an opening bracket.

```oumua
let total = 1 +
    2 +
    3
let words = [
    "alpha",
    "beta",
]
print("${total} ${words}")
```

## Formatting

`oumua format` (Shift+Alt+F in Studio) applies the standard style: four-space indentation, one statement per line, trailing commas in multi-line lists and match arms.

See the formal grammar in the [specification](#/reference/spec).
