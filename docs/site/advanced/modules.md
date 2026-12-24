# Modules and imports

Every `.oum` file is a module. Declarations are private to their file unless marked `export`.

```text
-- src/geometry.oum
export class Point {
    let x: Float
    let y: Float
}

export function distance(a: Point, b: Point) -> Float {
    let dx = a.x - b.x
    let dy = a.y - b.y
    return (dx * dx + dy * dy).sqrt()
}

function helper() { }          -- not visible outside this file

-- src/main.oum
import { Point, distance } from "./geometry"
import { distance as dist } from "./geometry"     -- rename on import

print(distance(Point(0.0, 0.0), Point(3.0, 4.0)))   -- 5.0
```

## Paths

- `"./name"` and `"../dir/name"` are relative to the importing file; the `.oum` extension is added for you.
- A bare name such as `"jsonkit"` refers to an installed package (`oumua_modules/jsonkit`), which exposes the exports of its entry file.
- Absolute paths aren't allowed.

## Initialization order

Each module's top-level code runs once, the first time the module is imported, before the importing module continues. Circular imports are reported as a compile error with the cycle.

## What can be exported

Functions, classes, interfaces, `let`/`var` bindings, `ai task`/`ai agent` declarations and `tool function`s.

## Packages

Packages are modules published to the registry. See [Package manager](#/platform/packages) and [Project and package manifests](#/reference/manifest).
