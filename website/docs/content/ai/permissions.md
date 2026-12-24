# Permissions and approval

OUMUA follows least privilege for AI: a model can only do what your declaration allows.

## Which tools

An agent can call exactly the tools in its `tools` list. A task can't call any.

## What tools can touch: `allow`

While an agent runs, its tools execute with the capabilities listed in `allow` — nothing more:

| Capability | Grants |
|---|---|
| `"fs.read"` | `fs.readFile`, `fs.exists`, `fs.listDir`, `process.cwd` |
| `"fs.write"` | `fs.writeFile`, `fs.appendFile`, `fs.mkdir`, `fs.remove` |
| `"net"` | `http.get`, `http.post` |
| `"process"` | `process.run` |
| `"env"` | `env.get` |

```oumua
--- Fetches a web page and returns its text.
tool async function fetchPage(url: String) -> Result<String, String> {
    return await http.get(url)
}

ai agent researcher(topic: String) -> String {
    instructions: "Research ${topic} using fetchPage and summarise it."
    tools: [fetchPage]
    allow: ["net"]
    maxSteps: 5
}
```

The host's own permissions still apply on top (for example `--deny-net` or a Cloud app without outbound network).

## Human approval: `approve`

Tools in `approve` require a yes for **each** call.

- **CLI:** asks in the terminal. In non-interactive runs (CI), approval-gated calls are denied unless you pass `--ai-approve=all`; `--ai-approve=none` denies them all.
- **Studio Desktop:** pauses the program and shows Allow and Deny buttons.
- **Hosted runs:** approval-gated calls are denied (there is nobody to ask) and the model is told so.
- A denied call is reported to the model as denied; if the agent can't finish, it fails with kind `denied`.

## Disabling AI

`oumua run --no-ai` makes every AI call return `Err` with kind `disabled`. Use it to check that code handles AI being unavailable.
