# Modules and packages
<!-- lesson: {"id": "intermediate-07-modules-and-packages", "title": "Modules and packages", "level": "intermediate", "order": 7, "minutes": 25, "tags": ["modules", "packages"], "related": ["intermediate-06-lambdas-and-pipelines", "intermediate-08-json"], "docs": ["advanced/modules", "platform/packages", "reference/manifest"], "ai": false} -->

As programs grow, split them into files. Each file is a module; `export` shares declarations. Packages from the Marketplace are modules too.

## Objectives

- Export and import declarations between files
- Add a package with `oumua add` or Studio
- Understand `oumua.toml` and `oumua.lock`

## Prerequisites

- [Lambdas and data pipelines](#/intermediate-06-lambdas-and-pipelines)

## Steps

### 1. Export from one file

`src/money.oum`:

```oumua
export function formatCents(cents: Integer) -> String {
    let euros = cents / 100
    let rest = (cents % 100).toString().padStart(2, "0")
    return "${euros}.${rest} EUR"
}

function helper() -> Integer { return 1 }   -- private to this file
```

### 2. Import into another

`src/main.oum`:

```text
import { formatCents } from "./money"
import { formatCents as money } from "./money"

print(formatCents(1999))
```

Paths are relative and leave out `.oum`. Renaming with `as` avoids name clashes.

### 3. Add a package

```sh
oumua add jsonkit          # or Studio: Packages → add package
oumua install --frozen     # in CI: install exactly what's in oumua.lock
```

`oumua add` writes the version range to `oumua.toml`, the exact version and SHA-256 hash to `oumua.lock`, and the files to `oumua_modules/`. Installing never runs package code. Then import by name: `import { decode } from "jsonkit"`.

### 4. Publishing your own

Fill in `[package]` (name, version, entry, description, license), verify your email, `oumua login` with an API key, then `oumua publish --dry-run` and `oumua publish`.

## The complete program

```oumua
-- In a real project this would be src/money.oum (exported) and src/main.oum (importing it).
-- Here both live in one file so you can run it in the Playground.
function formatCents(cents: Integer) -> String {
    let euros = cents / 100
    let rest = (cents % 100).toString().padStart(2, "0")
    return "${euros}.${rest} EUR"
}

function vat(cents: Integer, percent: Integer) -> Integer {
    return cents * percent / 100
}

let net = 12550
print("Net:   ${formatCents(net)}")
print("VAT:   ${formatCents(vat(net, 20))}")
print("Gross: ${formatCents(net + vat(net, 20))}")
```

## Expected output

```text
Net:   125.50 EUR
VAT:   25.10 EUR
Gross: 150.60 EUR
```

## Common mistakes

- Importing a name that isn't exported — add `export` in the other file.
- Writing the `.oum` extension or an absolute path in an import.
- Committing `oumua_modules/` instead of `oumua.lock`.

## Exercises

1. Write a module function `slug(title: String) -> String` (lower case, spaces become dashes) and use it.
2. Explain in one sentence what `oumua install --frozen` protects you from (answer in a comment), then print `ok`.

## Solutions

### Exercise 1

```oumua
function slug(title: String) -> String {
    return title.trim().lower().split(" ").filter(fn(w) => !w.isEmpty()).join("-")
}
print(slug("  Hello   OUMUA World "))
```

Output:

```text
hello-oumua-world
```

### Exercise 2

```oumua
-- --frozen installs exactly what oumua.lock records and fails instead of silently changing versions.
print("ok")
```

Output:

```text
ok
```

## Learn more

- [Modules](/docs/#/advanced/modules)
- [Package manager](/docs/#/platform/packages)
- [Project and package manifests](/docs/#/reference/manifest)

## Related tutorials

- [intermediate-06-lambdas-and-pipelines](#/intermediate-06-lambdas-and-pipelines)
- [intermediate-08-json](#/intermediate-08-json)
