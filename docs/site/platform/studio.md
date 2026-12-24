# OUMUA Studio

Studio is the IDE for OUMUA. It runs in the browser at [/studio/](/studio/) and as a desktop app ([Studio Desktop](#/platform/studio-desktop)). Everything in it uses the same compiler, runtime, debugger and profiler as the CLI.

## Projects

- **New project** from a template (Hello, AI, Library), **Import** an exported project, or save a Playground program.
- In Web Studio, files live on the server; in Studio Desktop they're folders on your disk. Studio autosaves (toggle in Settings).
- **Export** downloads the project as JSON; **Fork** copies it.

## Editing

| Feature | How |
|---|---|
| Diagnostics | live, from the real type checker; Problems tab lists them |
| Completion | type or press Ctrl+Space |
| Hover | point at a name |
| Go to definition | F12 or Ctrl/Cmd+click |
| References / rename | context commands in the palette (Ctrl+Shift+P) |
| Format | Shift+Alt+F |
| Search and replace | the Search panel |

Editor engines (Settings → Editor engine): **Monaco** when its CDN is reachable, otherwise the bundled **CodeMirror** editor (works offline), or the lightweight built-in editor.

## Run, test, debug, profile

- **Run** (Ctrl+Enter) compiles and runs the entry file in an isolated sandbox process with time, memory and output limits.
- **Test** runs `test` blocks under `tests/`.
- **Debug**: click the gutter to set breakpoints, then step over/into/out, inspect locals and the call stack.
- **Profile** shows instruction counts and time per function and line.

## AI assistant

Explain, generate, refactor, fix diagnostics, write tests or docs, review, or ask a question. The assistant **never changes files by itself**: proposed edits appear as diffs that you **Apply** or **Reject**. Usage counts against your plan's daily token allowance. On servers without a configured AI provider the assistant uses an offline mock and says so.

## Packages

Open the command palette (Ctrl+Shift+P) → **Packages: add package** or **Packages: show dependencies**. The server resolves versions and writes `oumua.toml` and `oumua.lock`; completion and diagnostics see the package sources, and runs and Cloud deployments install from the lockfile.

## Keyboard shortcuts

Ctrl+Enter run · F5 debug · F10/F11/Shift+F11 step · Ctrl+S save · Ctrl+Shift+P command palette · F12 definition · Shift+F12 references · F2 rename · Shift+Alt+F format · Ctrl+B sidebar · Ctrl+J panel · Ctrl+` terminal (desktop). On macOS use Cmd for Ctrl.

## Desktop-only features

The integrated terminal, Git, opening folders from disk, Cloud deployment from the editor and project sync are described in [Studio Desktop](#/platform/studio-desktop).
