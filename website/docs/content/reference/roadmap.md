# OUMUA roadmap

This roadmap describes direction, not promises. Dates are deliberately absent; items move when we learn more. The current state of every component is in `docs/STATUS.md`.

## Shipped in 1.0

Language, compiler, bytecode VM, standard library, native AI (tasks, agents, tools, providers, limits, audit), debugger, profiler, formatter, language service, package manager and registry, Marketplace, Playground, OUMUA Cloud (deployments, rollbacks, logs, metrics, secrets, storage, workflows, schedules, custom domains), accounts and organizations, billing integration (Free, Pro monthly and annual), email, admin and analytics, Studio for the web, Studio Desktop (Electron) with terminal, Git and Cloud, Learning Center, and process isolation with Linux namespaces or containers.

## Next (1.x)

- **Language:** user-defined enums / sum types, class field patterns in `match`, tuples, catchable task failures.
- **AI:** streaming responses, agent memory primitives, more providers.
- **Studio:** a full terminal emulator (pty), editor extensions for VS Code and others via the language service, more refactorings.
- **Cloud:** concurrent request handling per app, binary responses, WebSockets, a managed relational database.
- **Platform:** horizontal scaling beyond a single SQLite-backed server, distributed rate limiting.
- **Ecosystem:** creator payouts — only once payout infrastructure, eligibility, accounting, compliance and payment testing are complete.
- **Business:** Teams and Enterprise plans (per-seat billing, SSO).

## Later (2.0 candidates)

A WebAssembly backend from the IR, a native-code backend, and breaking cleanups collected during 1.x.

## Requires outside review before it can ship

- Anonymous public code execution (needs an independent review of the sandbox).
- Live payments and payouts (needs the operator's authorized business accounts and legal/tax setup).
