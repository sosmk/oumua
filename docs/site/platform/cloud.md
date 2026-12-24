# OUMUA Cloud

OUMUA Cloud runs OUMUA programs as long-lived apps: HTTP services, background actions, workflows and schedules. Use the dashboard at [/cloud/](/cloud/), the Cloud panel in Studio Desktop, or the CLI.

## The app contract

An app is a project whose entry file defines a request handler:

```oumua
var requests = 0

function handle(req: HttpRequest) -> HttpResponse {
    requests = requests + 1
    if req.path == "/health" {
        return HttpResponse(200, {"content-type": "text/plain"}, "ok")
    }
    let name = req.query.get("name") ?? "world"
    return HttpResponse(200, {"content-type": "text/plain"}, "Hello, ${name}! (request #${requests})")
}
```

- `HttpRequest` has `method`, `path`, `query` (decoded), `headers` (lowercase names) and `body` (text).
- `HttpResponse(status, headers, body)`; bodies are text (binary responses are not supported yet).
- Top-level code runs once when the release starts; module variables persist between requests until the next restart.
- `handle` may be `async`. Requests are handled one at a time per app instance.
- An app without `handle` can still expose **actions** (below).

## In this section

- [Deployments](#/platform/deployments) — releases, health checks, rollbacks, custom domains
- [Workflows and scheduling](#/platform/workflows) — actions, multi-step workflows, cron
- [Secrets and environment](#/platform/secrets)
- [Storage](#/platform/storage) — the `store` key-value API
- [Monitoring](#/platform/monitoring) — logs, metrics, alerts

## Limits

| | Free | Pro |
|---|---|---|
| Apps | 1 | 5 |
| Memory per app | up to 128 MB | up to 256 MB |
| AI assistant | 20,000 tokens/day | 100,000 tokens/day |
| Request timeout | 10 s | 10 s |
| Request body | 1 MB | 1 MB |
| Storage | 1000 keys × 64 KB per app | same |

Each server's operator decides which plans are offered.

## Isolation

Each app runs in its own process with a memory limit, no access to the platform's database or secrets, and (by default) no outbound network. The server operator chooses the isolation level — Linux namespaces or containers — see [Security](#/reference/security).
