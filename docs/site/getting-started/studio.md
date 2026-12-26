# Using Studio

OUMUA Studio is the IDE for OUMUA. It comes in two forms with the same editor:

- **Studio Desktop** for macOS, Windows and Linux. Projects are folders on your computer; it works offline. See [Studio Desktop](#/platform/studio-desktop).
- **Web Studio** at [/studio/](/studio/). Projects live in your account.

## The window

| Area | What's there |
|---|---|
| Activity bar (left) | Explorer, Search, Source control (desktop), Cloud (desktop), Run and debug, Outline, AI assistant, Settings |
| Editor | Tabs, completion, hover, diagnostics, breakpoints in the gutter |
| Bottom panel | Output, Problems, Tests, Profiler, Terminal (desktop) |
| Status bar | Editor engine, cursor position, language |

## Connect an AI

In Studio Desktop, click **Connect AI** in the top bar. You can use a free model on your own computer, or your own Claude or OpenAI key. It powers your AI tasks and agents, and the assistant. Until then, AI code runs with made-up sample answers. See [Providers and configuration](#/ai/providers).

## Try a device program

When a program uses `device`, Studio 1.2 and newer show a slider above the output for everything it reads and a meter for everything it sets. It keeps running until you press Stop. See [Put Oumua in anything](#/advanced/core).

## Everyday keys

| Action | Shortcut |
|---|---|
| Run | Ctrl+Enter |
| Debug / continue | F5 |
| Step over / into / out | F10 / F11 / Shift+F11 |
| Save all | Ctrl+S |
| Command palette | Ctrl+Shift+P (or F1) |
| Go to definition / references | F12 / Shift+F12 |
| Rename symbol | F2 |
| Format document | Shift+Alt+F |
| Toggle sidebar / panel | Ctrl+B / Ctrl+J |
| New terminal (desktop) | Ctrl+` |

On macOS, Cmd works wherever Ctrl is listed.

More detail: [Studio reference](#/platform/studio).
