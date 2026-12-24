# Compatibility and versioning

OUMUA follows [semantic versioning](https://semver.org) from 1.0.0.

## What 1.x promises

Within 1.x:

- **Source compatibility.** Programs that compile with 1.0 keep compiling and behave the same, except where the old behaviour was a bug that contradicted the specification. New keywords are only introduced as contextual keywords.
- **Diagnostic codes** keep their meaning. Messages may get clearer.
- **Bytecode.** `.oumb` files built by 1.x run on later 1.x VMs. (The VM also still loads format v1 files from 0.x.)
- **Standard library.** Functions aren't removed or changed incompatibly; deprecated ones keep working until 2.0 with a warning.
- **Manifests and lockfiles.** `oumua.toml` keys and `lockfileVersion: 1` stay valid.
- **HTTP API.** Existing endpoints and fields keep working; new fields may be added to responses.

Breaking changes wait for 2.0 and are announced in the changelog with a migration guide.

## Supported environments

| Component | Supported |
|---|---|
| CLI and toolchain | Node.js 22.5 or later on macOS, Windows and Linux |
| Studio Desktop | macOS 12+, Windows 10 1809+ (x64, ARM64), 64-bit Linux with glibc 2.31+ |
| Web Studio, Playground, website | current Chrome, Edge, Firefox and Safari |
| Platform server | Linux (namespaces or Docker for isolation); macOS for development |

## Upgrading from 0.9

- Projects, packages and lockfiles from 0.9 work unchanged.
- The platform database migrates automatically on start (migration 10 adds Learning Center progress). Back up first: `npm run backup`.
- New setting `OUMUA_SANDBOX` (default `auto`). Public Playground execution now refuses to start without namespace or container isolation.
- Desktop users install Studio Desktop; Web Studio projects can be pulled into it with sync.

See the [upgrade guide](#/reference/upgrade) for step-by-step instructions.
