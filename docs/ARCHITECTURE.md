# OUMUA Architecture (v0.1)

## 1. Environment and technology choices

| Decision | Choice | Why |
|---|---|---|
| Implementation language | TypeScript (strict) on Node ≥ 20 | Same code can later run in a browser worker (Playground, Studio) and on servers (Cloud). |
| Runtime dependencies | **None** | Dev-only: `typescript`, `@types/node`. Keeps the toolchain auditable and installable offline. |
| Test runner | `node:test` (built in) | No extra dependency. |
| Execution | Own bytecode + own VM | OUMUA semantics are defined by the VM, not borrowed from JavaScript. |

## 2. Pipeline

```
 .oum source
   │  lexer.ts        tokens (+ template parts, newline flags, comments for the formatter)
   ▼
   │  parser.ts       AST (ast.ts) with spans; error recovery; contextual keywords
   ▼
   │  checker.ts      name resolution, type inference (unification), generics + bounds,
   │                  classes/interfaces, closures/captures, match exhaustiveness,
   │                  return-path + mutability checks. Annotates the AST with targets.
   ▼
   │  ir.ts           typed, label-based stack IR (one IRFunction per function/lambda/
   │                  module-init/test) + peephole pass + `--emit ir` printer
   ▼
   │  bytecode.ts     assembler (labels → offsets, constant pool, native table, line table),
   │                  binary .oumb writer/reader, structural verifier, disassembler
   ▼
   │  runtime/vm.ts   stack VM with cooperative fibers (async/await), panics + stack traces
      runtime/natives.ts   host-implemented primitives, named by string in the bytecode
      runtime/host.ts      Host interface (I/O, fs, net, clock) — the only platform seam
      host/node.ts         Node implementation used by the CLI
```

`compiler.ts` drives the pipeline and loads modules through an injected `CompilerIO`, so the
compiler itself has no file-system dependency. The standard prelude (`src/std/prelude.oum`) is
embedded into the build by `scripts/embed-std.mjs`.

**Platform independence.** Only `src/host/node.ts` and `src/cli.ts` import Node modules. The
compiler, IR, bytecode and VM run unchanged in a browser worker — that is the Playground's path.

## 3. Type system implementation

* Types (`types.ts`) are immutable records plus mutable inference variables (`var` with `ref`).
* `unify` binds variables with an occurs check and **undoes partial bindings on failure**,
  so a failed check never corrupts later inference.
* Bidirectional checking: every `checkExpr` takes an optional expected type. This is what lets
  `[]`, `#{}`, `{}`, `None`, `Err(e)` and un-annotated lambda parameters be typed from context.
* Unresolved variables are reported at the end of each function (`E0310`), which allows
  `var xs = []` followed by `xs.push(1)`.
* Generics are erased. Bounded type parameters dispatch through `CALL_METHOD` by name.
* Built-in methods live in `extend` blocks in the prelude; most are written in OUMUA.

## 4. Runtime value model

| OUMUA | Runtime | Notes |
|---|---|---|
| Integer | `bigint` | Checked after every op; overflow panics. Distinct from Float at runtime. |
| Float | `number` | IEEE-754; printed with a decimal point. |
| String | `string` | Indexed/measured by code point. |
| List / Map / Set | `Array` / `Map` / `Set` | Map/Set keys restricted to primitives, so JS key equality matches OUMUA equality. |
| Optional / Result | `OSome`, `NONE`, `OOk`, `OErr` | |
| Class instance | `OObject { cls, fields[] }` | Fields start as `UNINIT`; reading one panics. |
| Closure | `OClosure { fn, cells[] }` | Captured locals are boxed into `Cell`s (shared, by reference). |
| Task | `OTask` | Completed by a fiber return or by host I/O. |

## 5. Bytecode format (`.oumb`, version 1)

All integers are LEB128 varints (signed ones zig-zag encoded).

```
magic   "OUMB"            4 bytes
version u8                = 1
consts  n, n × (tag u8: 0 Integer(decimal string) | 1 Float(f64 LE) | 2 String(utf8))
natives n, n × string     names bound by the runtime at load time (e.g. "List.push")
files   n, n × string
globals n, n × string     names, for error messages
classes n, n × { name, fields[n×string], methods[n×(name, fnIndex)], initFn(svarint) }
funcs   n, n × { name, file, arity, nlocals, async u8, code[n × svarint], lines[RLE (line, count)] }
entry   fnIndex
tests   n, n × { name, file, fnIndex }
```

**Instruction set** (operands in brackets): `CONST[k] NIL TRUE FALSE POP DUP DUP2`,
`LOAD_LOCAL/STORE_LOCAL[slot] LOAD_GLOBAL/STORE_GLOBAL[g]`,
`BOX[slot] LOAD_CELL/STORE_CELL[slot] LOAD_UPVAL/STORE_UPVAL[i]`,
`ADD_I SUB_I MUL_I DIV_I MOD_I NEG_I ADD_F SUB_F MUL_F DIV_F MOD_F NEG_F CONCAT`,
`EQ NE LT LE GT GE NOT`, `JUMP JUMP_IF_FALSE JUMP_IF_TRUE[target]`,
`CALL[fn, argc] CALL_NATIVE[native, argc] CALL_CLOSURE[argc] CALL_METHOD[nameConst, argc] RETURN`,
`CLOSURE[fn, n, n×(kind, index)]`, `NEW_LIST/NEW_SET/NEW_MAP[n] INDEX_GET INDEX_SET`,
`NEW_OBJECT[class] GET_FIELD/SET_FIELD[i]`, `SOME NONE OK ERR IS_SOME IS_OK UNWRAP`,
`STRINGIFY ITER_ARRAY LEN ARRAY_GET AWAIT`.

Integer arithmetic is typed at compile time (`ADD_I` vs `ADD_F`), so the VM never inspects
operand types for arithmetic. Calling an `async` function (any call opcode) spawns a fiber and
pushes its `Task`.

**Verification.** `deserialize` runs `verify()`: every opcode known, every constant/local/global/
function/native/class index in range, no truncated instruction, every jump lands on an
instruction boundary. A hostile `.oumb` cannot index outside VM tables.

## 6. Concurrency

Each task is a `Fiber` with its own value stack and frame stack. `AWAIT` on a pending task parks
the fiber in the task's waiter list and returns to the scheduler; completion pushes the value onto
each waiter and re-queues it. Host I/O (`sleep`, `http`) creates *external tasks* that complete
from host callbacks; the scheduler awaits a wake-up promise only when no fiber is runnable. The
program ends when the run queue is empty and no external task is pending.

## 7. Security and sandboxing

* **Capabilities through the host.** File system and network exist only if the host provides them.
  The CLI honours `[permissions]` in `oumua.toml` and `--deny-fs` / `--deny-net`. Denied access
  panics (`fs`) or returns `Err` (`http`) — never silently succeeds.
* **Resource limits.** `VMOptions.instructionBudget` (counted on calls and backward jumps) and
  `maxFrames` (default 20 000) stop runaway programs; `range()` and `String.repeat` refuse huge
  allocations. These are the hooks the Playground/Cloud sandbox will use.
* **Bytecode verification** as above.
* **Not yet production-grade isolation.** The VM runs in the host process. Untrusted code must
  additionally run in a separate worker/process with OS-level memory and time limits — required
  before Playground or Cloud execution is offered (see Risks).
* **AI keys (Phase 2 design).** Keys are read by the host at call time from env/keychain, never
  compiled into bytecode, never shipped to a browser front end.

## 8. Technical risks and dependencies

| Risk | Impact | Mitigation |
|---|---|---|
| Interpreter speed (bigint Integers, JS-hosted VM) | CPU-heavy programs slower than native | Typed opcodes already; next: small-int fast path, register VM or WebAssembly backend from the same IR. |
| Erased generics + structural `==` | Cannot specialise containers | Acceptable for v0.1; monomorphisation possible later from typed IR. |
| No `Hashable` bound | User generics can't be generic over Map keys/Set elements | Add a built-in `Hashable` constraint in v0.2. |
| Token-based formatter | Cannot reflow long lines; `<`/`>` spacing follows author | AST formatter with comment attachment (Phase 3). |
| In-process sandbox | Unsafe for hostile code as-is | Worker/process isolation + budgets before any public execution. |
| AI provider churn | API changes break adapters | Provider adapter interface; language never names a vendor. |
| Package ecosystem trust | Supply-chain attacks | Lockfile with hashes, signed publishes, permission declarations per package (Phase 4). |

External dependencies: Node ≥ 20 at runtime; TypeScript + `@types/node` to build. No services.

## 9. Testing strategy

| Layer | Where | What |
|---|---|---|
| Unit | `tests/unit.test.ts` | lexer, parser (precedence, newlines, recovery), checker rules, runtime semantics (overflow edges, closures, budgets, sandbox denial, stdin), bytecode round-trip + verifier rejection, formatter, manifest validation |
| Golden programs | `tests/programs/*.oum` + `.out` | Full pipeline output must match exactly; each also re-run after a serialise→deserialise round trip and after formatting |
| Expected failures | `tests/programs/fail/*.oum` + `.expect` | Each compile error code / panic message, with source position and stack trace asserted |
| Examples | `examples/*.oum` | Must compile, run without panic, and be canonically formatted |
| CLI end-to-end | `tests/cli.test.ts` | Real `oumua` processes: new, run, test (pass + fail), build + run `.oumb`, `--emit`, check, panics, args/stdin, permissions, format |

Rule for new features: a feature lands with at least one golden program and one expected-failure
case for its main error.

## 10. v0.2 additions

**Bytecode v2.** Adds per-class field type descriptors (for typed decoding) and per-function debug
info: named locals with the code range where each is in scope, plus captured-variable names. The
reader accepts v1 and v2; `--release` omits debug info.

**Type descriptors** (`src/describe.ts` at compile time, `src/runtime/typedesc.ts` at run time) are a
compact serialisable form of OUMUA types. They power `json.decode<T>`, AI output validation, AI tool
argument validation, and JSON Schema generation for providers — one implementation for all four.

**Instrumentation.** `VM.instrument` (null by default: one branch per instruction) exposes line
events, per-instruction callbacks, calls/returns, panics, and an async `paused` hook. The debugger
(`src/debug/session.ts`), tracer and profiler are all built on it, and Studio will reuse the same
`DebugSession` over a message channel.

**AI layering.**
```
OUMUA source ─ ai task/agent ─▶ checker (config, serialisability, tools) ─▶ lowering: async fn
   that calls native ai.invoke(spec JSON, instructions, args)
runtime/natives ─▶ src/ai/runtime.ts  (schemas, validation, retries, budgets, ledger, agent loop,
                                      capability-scoped tool fibers, approvals)
               ─▶ Host.ai : AiHost   (src/ai/router.ts: model profiles, keys from env, redaction,
                                      provider adapters in src/ai/providers.ts)
```
The VM never sees keys or HTTP; swapping the host (CLI, Studio worker, Cloud runner) swaps where
model calls go without changing compiled programs.

## 9. Platform (v0.9)

```
 browser ── web/ (vanilla JS, no framework)
   /           landing page          /docs/   docs viewer (content built from docs/)
   /studio/    IDE ── Web Worker: LanguageService (dist/src via /lib/) — the same compiler as the CLI
   /playground/  /marketplace/  /cloud/  /admin/  /account/  /signin/ …
        │ fetch / Server-Sent Events (same origin, CSRF header on cookie writes)
        ▼
 platform server (node:http, one process)                                   oumua CLI
   app.ts          auth, sessions, CSRF, orgs, API keys, audit, flags, metrics ◄── API key ── src/cli-pkg.ts, src/cli-cloud.ts
   projects.ts     projects and files
   registry.ts     packages, versions (archives as BLOBs), moderation
   marketplace.ts  listings, reviews, publishers, dashboard (same tables as the registry)
   billing.ts ──── payments.ts (provider interface; Stripe REST adapter, signed webhooks)
   mail.ts ─────── smtp.ts (SMTP client); durable outbox + retry worker
   playground.ts   examples, share links, save-as-project
   pkgfiles.ts     server-side resolution from oumua.lock for Studio runs and Cloud builds
   assist.ts       Studio assistant via AiRouter (returns edits; never writes)
   admin.ts        permission matrix, admin APIs, growth analytics
   runner/         RunnerService ─spawn─► worker.ts         (one short-lived process per run)
   cloud/          CloudManager  ─spawn─► app-worker.ts     (one long-lived process per live release)
                   routes.ts (apps, deploys, logs, metrics, secrets, domains, workflows, proxy)
                   workflows.ts (engine, templates, conditions, retries, cron)
   db.ts           node:sqlite, 9 versioned migrations
```

### Responsibilities

| Concern | Module | Notes |
|---|---|---|
| Compiler and runtime | `src/` | one implementation used by CLI, server workers and the browser language service |
| Studio / Playground front ends | `web/studio`, `web/playground` | no second compiler: diagnostics come from the shared language service |
| Authentication | `platform/auth.ts`, `app.ts` | scrypt, hashed session tokens, API keys |
| Database | `platform/db.ts` | single SQLite file, WAL mode, online backups |
| Registry / Marketplace | `registry.ts`, `marketplace.ts` | one data model |
| Playground workers / Cloud workers | `runner/`, `cloud/` | separate OS processes with Node's permission model; optional container wrapper |
| Email | `mail.ts`, `smtp.ts` | provider abstraction (`MailProvider`) |
| Billing | `billing.ts`, `payments.ts` | provider abstraction (`PaymentProvider`) |
| Administration | `admin.ts`, `web/admin` | server-side permissions; UI hides only for convenience |
| Documentation site | `docs/site`, `scripts/build-site.mjs`, `web/hub/docs` | samples compiled by tests |

### Cloud request path

`GET /apps/<name>/x` (or `<name>.<OUMUA_APPS_DOMAIN>`, or a verified custom domain) → `app.hooks.proxy` → `CloudManager.request` → JSON line to the app's worker → `VM.invoke(handle, [HttpRequest])` → reply. Requests are serialized per app (one VM thread). A request that exceeds 10 s kills and restarts the instance. Apps on the platform origin get `Content-Security-Policy: sandbox` and never see or set platform cookies.

### Deploy path

Build (files + packages from `oumua.lock`, integrity-checked) → spawn worker → compile inside the sandbox → module init → `ready` → health check → swap → stop the previous release. Failure at any step leaves the previous release serving.

## 10. SQLite: fit and migration path

**Fit for the next stage:** yes, for one server with up to roughly thousands of active users. SQLite in WAL mode handles many concurrent readers and one writer at a time; every request here is short, and the heavy work (compiling and running user code) happens in worker processes, not in the database.

**Limits:** one machine (no horizontal scaling of the API), writes serialize, package archives and Cloud logs live in the same file (they grow it), and in-memory state (rate limits, run registry, Cloud instances) assumes one server process.

**Migration path when needed** (signals: sustained write contention, DB file > ~10 GB, need for a second API server or zero-downtime failover):
1. Move package archives to object storage (keep integrity hashes in the DB).
2. Move app logs/metrics to a log store or a time-series table with retention.
3. Introduce a `Db` implementation for PostgreSQL (the `Db` class is the only place SQL executes; queries use standard SQL apart from a few SQLite functions such as `json_extract` and `strftime`, which need equivalents).
4. Move rate limiting and run/instance registries to Redis or the database; run Cloud workers on dedicated worker hosts that pull jobs from a queue.
5. Put the API behind a load balancer.

## 11. Scaling limitations (honest)

| Resource | Current limit | Why |
|---|---|---|
| API servers | 1 process | SQLite + in-memory state |
| Concurrent sandboxed runs | `OUMUA_RUNNER_CONCURRENCY` (default 4) + queue of 50 | each run is an OS process |
| Live Cloud apps | bounded by the host's memory (each app is a Node process with its own heap limit, typically 40–100 MB RSS plus the configured heap) | one process per app on the same host |
| Requests per app | one at a time | single-threaded VM per app |
| Request/response bodies | 1 MB request, text responses | proxy design |
| Logs | last ~5,000 lines per app | pruned automatically |

These are fine for launch and early growth; they are not "unlimited users".
