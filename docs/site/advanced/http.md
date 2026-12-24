# HTTP

`http.get` and `http.post` make HTTPS/HTTP requests and return `Task<Result<String, String>>` with the response body.

```text
let res = await http.get("https://api.example.com/status")
match res {
    Ok(body) => print(body),
    Err(e) => print("request failed: ${e}"),
}

let created = await http.post("https://api.example.com/items", json.stringify({"name": "tea"}))
```

Combine with [JSON decoding](#/advanced/json) to get typed data:

```oumua
class Status {
    let ok: Boolean
    let version: String
}

async function fetchStatus(url: String) -> Result<Status, String> {
    let body = (await http.get(url))?
    return json.decode<Status>(body)
}
```

## Permissions

Network access needs the `net` permission:

- CLI: allowed unless you pass `--deny-net` or set `[permissions] net = false`.
- Inside an AI tool: only when the agent lists `"net"` in `allow`.
- OUMUA Cloud: off by default per app; enable **Outbound network** in the app's settings.
- Playground and Studio runs on a hosted server: no network.

A request without permission returns `Err("permission denied: net")` rather than panicking.

## Responses

The result is the body text for any successful HTTP status. Non-2xx statuses are returned as `Err` with the status code in the message. Binary bodies aren't supported yet.

## Serving HTTP

To *serve* HTTP, deploy an app with a `handle(req: HttpRequest) -> HttpResponse` function to [OUMUA Cloud](#/platform/cloud).
