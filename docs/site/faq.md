# FAQ

**Is OUMUA a wrapper around JavaScript or Python?**
No. OUMUA has its own parser, type checker, IR, bytecode format and virtual machine. The toolchain is implemented in TypeScript and runs on Node.js, the same way many compilers are written in another language.

**Is it production-ready?**
The language and toolchain are tested (see the test suite in the source archive), but OUMUA is young: the package ecosystem is small and there are no third-party editor integrations yet. Read [Known limitations](#/reference/limitations) and decide whether they're acceptable for your project.

**Is it faster than X?**
We haven't published benchmarks, and we don't claim performance advantages over established languages.

**What's different about AI in OUMUA?**
AI calls are language constructs with typed results, validation, retries, budgets, capability scopes and human approval for tools, and they're testable offline with a mock provider. Plenty of libraries call AI models; OUMUA makes those properties part of the type system and runtime.

**Does installing a package run code?**
Never. Packages contain source and documentation only, and installs are integrity-checked against `oumua.lock`.

**Where does my code run in the Playground and Cloud?**
In separate sandboxed processes with resource limits and no access to server secrets. On Linux servers they also run in their own namespaces or containers. Anonymous code execution stays off until the operator's isolation has had an independent security review.

**What does it cost?**
The language, CLI, Studio and Playground are free. Some servers offer paid plans for more Cloud capacity and AI assistant usage; see your account's Plan and billing page.

**Is there a desktop app?**
Yes — OUMUA Studio Desktop for macOS, Windows and Linux. See [Downloads](#/downloads) and [Studio Desktop](#/platform/studio-desktop).

**Do I have to pay to publish packages?**
No. Publishing public packages is free.

**How do I report a security issue?**
See [Community and contact](#/community).
