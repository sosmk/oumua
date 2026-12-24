# Project structure

A project is a folder with an `oumua.toml` manifest.

```text
hello-app/
├── oumua.toml          project manifest (name, version, entry, dependencies, permissions, AI settings)
├── oumua.lock          exact dependency versions and integrity hashes (generated)
├── src/
│   ├── main.oum        entry file: top-level statements run from here
│   └── greeting.oum    a module; `export` makes declarations importable
├── tests/
│   ├── greeting_test.oum   `test "..." { }` blocks
│   └── ai-fixtures.json    scripted AI responses for tests (optional)
├── oumua_modules/      installed packages (generated; don't edit or commit)
├── build/              bytecode from `oumua build` (generated)
└── .oumua/             local state such as the AI audit log (generated)
```

## oumua.toml

```toml
[package]
name = "hello-app"
version = "0.1.0"
entry = "src/main.oum"
description = "My first OUMUA app"

[dependencies]
jsonkit = "^1.1.0"

[permissions]
fs = false        # file-system access from the program
net = false       # http.get / http.post
process = false   # process.run

[ai]
default = "mock:demo"
```

The full list of keys is in [Project and package manifests](#/reference/manifest).

## Modules

Each `.oum` file is a module. Imports use relative paths without the extension, or a package name:

```text
import { greet } from "./greeting"
import { parse } from "jsonkit"
```

Names that aren't exported are private to their file. Circular imports are reported as errors.

## What to commit

Commit `oumua.toml`, `oumua.lock`, `src/` and `tests/`. Don't commit `oumua_modules/`, `build/`, `.oumua/` or any `.env` file. Projects created by Studio Desktop get a `.gitignore` with these entries.
