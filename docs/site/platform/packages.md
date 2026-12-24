# Package manager

OUMUA packages are versioned source libraries published to the registry and listed on the [Marketplace](/marketplace/). Installing a package never runs code: archives contain only source and documentation files, and every install is checked against a SHA-256 integrity hash in `oumua.lock`.

## Use a package

```sh
oumua search json
oumua add jsonkit            # adds jsonkit = "^<latest>" to oumua.toml, writes oumua.lock, installs into oumua_modules/
oumua install --frozen       # reproducible install from oumua.lock (use this in CI)
oumua update jsonkit         # newest version within the range
oumua audit                  # re-verifies installed files; flags yanked or deprecated versions
oumua list                   # dependency tree
oumua remove jsonkit
```

Then import it by name:

```text
import { decodeUser } from "jsonkit"
```

In **Studio**, use the command palette → **Packages: add package**. The server resolves versions and writes `oumua.toml` and `oumua.lock`; Studio runs and Cloud builds install packages from the lockfile.

## Version ranges

| Range | Meaning |
|---|---|
| `^1.2.3` | `>=1.2.3 <2.0.0` (default for `oumua add`) |
| `~1.2.3` | `>=1.2.3 <1.3.0` |
| `>=1.0.0 <3.0.0` | explicit bounds |
| `1.2.3` or `=1.2.3` | exactly this version |
| `*` | any version |
| `a || b` | either range |

Resolution is flat: one version of each package per project. If requirements conflict, the error lists who requires what and which versions exist.

## Publish a package

`oumua.toml`:

```toml
[package]
name = "jsonkit"
version = "1.0.0"
entry = "src/lib.oum"
description = "Typed JSON helpers"
category = "library"        # library, extension, tool, ai-agent, ai-tool, integration, template, starter, ui-component
keywords = ["json", "parsing"]
license = "MIT"
repository = "https://example.com/you/jsonkit"
# private = true            # only maintainers (and the org's members) can see and install it
# org = "acme"              # publish under an organization you belong to

[dependencies]
```

```sh
oumua login                  # paste an API key created in Account → API keys (verified email required)
oumua test
oumua publish --dry-run      # shows exactly which files would be published
oumua publish
```

Rules enforced by the registry:

- Versions are immutable. Publish a new version to change anything.
- The archive may contain only `.oum .md .toml .json .txt`, `README` and `LICENSE` files (max 5 MB, 500 files).
- Uploads are scanned for private keys and API keys and rejected if any are found.
- Local `path:` dependencies can't be published.

## Maintain a package

```sh
# from the API or the Marketplace item page (Maintainer box)
POST /api/registry/packages/<name>/<version>/yank        # hide from new resolution; locked installs keep working
POST /api/registry/packages/<name>/<version>/deprecate   # {"message": "use 2.x"}
POST /api/registry/packages/<name>/maintainers           # {"username": "..."}
```

## On the Marketplace

Every public package gets a Marketplace listing. See [Marketplace](#/platform/marketplace) for listings, reviews, reports and paid items.
