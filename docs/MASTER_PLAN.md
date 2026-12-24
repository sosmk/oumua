# OUMUA Master Plan — whole-ecosystem architecture and status

This is the single source of truth for what exists, what works, and what comes next.
Status vocabulary (used everywhere): **Complete and tested** · **Implemented but not fully tested** ·
**Partially implemented** · **Requires external configuration** · **Not implemented**.

## 1. Architecture

One compiler/runtime core; every product is a client of it. Products talk to each other only through
the interfaces named on the arrows.

```
                         ┌──────────────────────── core (src/) ─────────────────────────┐
                         │ lexer → parser → checker → IR → bytecode(.oumb) → VM          │
                         │ std prelude (OUMUA) · natives · Host interface · AI runtime   │
                         └───────▲───────────▲────────────▲────────────▲─────────────────┘
                                 │ compile/run│ DebugSession│ Host impls │ AI providers
   ┌──────────┐   ┌──────────────┴─┐  ┌───────┴──────┐  ┌──┴─────────┐ ┌┴──────────────────┐
   │ CLI      │   │ Studio         │  │ Playground   │  │ Cloud      │ │ anthropic/openai/ │
   │ (Node)   │   │ (web + desktop)│  │ (web)        │  │ runners    │ │ ollama/mock       │
   └────┬─────┘   └──────┬─────────┘  └──────┬───────┘  └────┬───────┘ └───────────────────┘
        │ registry API     │ backend API        │ sandbox API     │ deploy API
        ▼                  ▼                    ▼                 ▼
   ┌───────────────────────────── backend/ (one service, HTTP+JSON) ───────────────────────┐
   │ accounts & sessions · projects · package registry (= marketplace data) · usage ·     │
   │ billing (provider abstraction) · admin (RBAC) · audit log          — SQLite → Postgres │
   └──────────────────────────────────────────────────────────────────────────────────────┘
        ▲ public pages                ▲ private
   ┌────┴──────────────┐       ┌──────┴─────┐
   │ Developer Hub     │       │ Admin       │
   └───────────────────┘       └────────────┘
```

Rules: (1) nothing re-implements compilation — Studio/Playground/Cloud import `src/compiler.ts` and
`src/runtime/vm.ts`; (2) the Marketplace is a UI over the same registry the CLI uses; (3) untrusted
code never runs in the backend process — only in isolated runner processes/workers with budgets.

## 2. Repository layout (current and planned)

| Path | Product | State |
|---|---|---|
| `src/` lexer, parser, checker, ir, bytecode, compiler | Compiler | exists |
| `src/runtime/` vm, natives, values, host | Runtime | exists |
| `src/std/prelude.oum` | Standard library | exists |
| `src/host/node.ts`, `src/cli.ts` | CLI | exists |
| `src/debug/` | Debugger + profiler | Stage 2 |
| `src/ai/` | AI runtime + providers | Stage 3 |
| `studio/` | OUMUA Studio | Stage 4 |
| `backend/` | Accounts, registry, projects, usage, billing, admin API | Stage 5 |
| `web/hub`, `web/playground`, `web/admin`, `web/design-system` | Web products | Stages 5–6 |
| `cloud/` | Runners, deployments, scheduler | Stage 7 |
| `infrastructure/` | Docker, env templates, deploy configs | Stages 5–8 |

## 3. Technology decisions

| Area | Decision | Reason |
|---|---|---|
| Core | TypeScript, zero runtime deps | Runs in Node, browsers and workers unchanged. |
| Backend DB | `node:sqlite` now, Postgres-compatible schema | Zero-dependency local dev; same SQL on a managed Postgres later. |
| Backend HTTP | `node:http` + small router | No framework lock-in; minimal attack surface. |
| Editor | Monaco (Studio), loaded from a pinned CDN build or vendored | Established editor, as required. Not installable in this build sandbox (no network). |
| Isolation | Separate OS process per run (`child_process` + VM budgets + memory cap); containers in Cloud | Never execute user code in the server process. |
| Payments | Provider abstraction; Stripe adapter first | Disabled until legal/merchant setup is done. |

## 4. Status board

See `docs/STATUS.md` (updated every session).
