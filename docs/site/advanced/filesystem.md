# Files

The `fs` namespace reads and writes files. Paths are relative to the working directory of the program.

```text
match fs.readFile("notes.txt") {
    Ok(text) => print("${text.lines().length()} lines"),
    Err(e) => print("can't read: ${e}"),
}

let saved = fs.writeFile("out/report.txt", "done\n")
if saved.isErr() { print(saved.unwrapErr()) }
```

| Function | Returns |
|---|---|
| `fs.readFile(path)` | `Result<String, String>` |
| `fs.writeFile(path, content)` | `Result<Void, String>` (replaces the file) |
| `fs.appendFile(path, content)` | `Result<Void, String>` |
| `fs.exists(path)` | `Boolean` |
| `fs.listDir(path)` | `Result<List<String>, String>` |
| `fs.mkdir(path)` | `Result<Void, String>` (creates parents) |
| `fs.remove(path)` | `Result<Void, String>` |

## A complete example

```oumua
function summarize(path: String) -> Result<String, String> {
    let text = fs.readFile(path)?
    let words = text.split(" ").filter(fn(w) => !w.trim().isEmpty())
    return Ok("${path}: ${text.lines().length()} lines, ${words.length()} words")
}

match summarize("README.md") {
    Ok(s) => print(s),
    Err(e) => print("error: ${e}"),
}
```

## Permissions

- CLI: file access is allowed unless you pass `--deny-fs` or set `[permissions] fs = false`.
- Inside AI tools: only the capabilities in the agent's `allow` list (`"fs.read"`, `"fs.write"`).
- Hosted runs (Playground, Web Studio, Cloud): no file-system writes; Cloud apps use the [store](#/platform/storage) for persistent data.

Without permission, `Result`-returning functions give `Err("permission denied: …")`; `fs.exists` panics.
