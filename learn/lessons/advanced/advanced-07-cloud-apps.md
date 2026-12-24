# Building a Cloud app
<!-- lesson: {"id": "advanced-07-cloud-apps", "title": "Building a Cloud app", "level": "advanced", "order": 7, "minutes": 35, "tags": ["cloud"], "related": ["advanced-06-http-and-apis", "advanced-08-persistent-data"], "docs": ["platform/cloud", "platform/deployments", "platform/monitoring"], "ai": false} -->

An OUMUA Cloud app is a program with a `handle(req: HttpRequest) -> HttpResponse` function. You can test it locally by calling `handle` yourself, then deploy it with one command.

## Objectives

- Write a request handler with routing
- Test the handler locally without a server
- Deploy, read logs and roll back

## Prerequisites

- [Calling HTTP APIs](#/advanced-06-http-and-apis)

## Steps

### 1. The handler

```oumua
function handle(req: HttpRequest) -> HttpResponse {
    return HttpResponse(200, {"content-type": "text/plain"}, "Hello from ${req.path}")
}
```

`HttpRequest` has `method`, `path`, `query`, `headers` and `body`. `HttpResponse(status, headers, body)` is what you return.

### 2. Routing

Use `match` on the method and path. Return 404 for anything you don't handle, and 400 with a clear message for bad input.

### 3. Test locally

Because `handle` is an ordinary function, you can construct `HttpRequest` values and check the responses — the program below does exactly that, so it runs anywhere.

### 4. Deploy

```sh
oumua login                     # API key from Account → API keys
oumua deploy notes-api --create # builds, starts, health-checks, then goes live
oumua logs notes-api --follow
oumua rollback notes-api        # if the new release misbehaves
```

In Studio Desktop: **Cloud** view → **Deploy this project**. A release only receives traffic after it starts and passes a health check (`GET /` by default).

## The complete program

```oumua
var notes: List<String> = []

function jsonResponse(status: Integer, body: String) -> HttpResponse {
    return HttpResponse(status, {"content-type": "application/json"}, body)
}

function handle(req: HttpRequest) -> HttpResponse {
    if req.path == "/" { return HttpResponse(200, {"content-type": "text/plain"}, "notes api ok") }
    if req.path == "/notes" && req.method == "GET" { return jsonResponse(200, json.stringify(notes)) }
    if req.path == "/notes" && req.method == "POST" {
        let text = req.body.trim()
        if text.isEmpty() { return jsonResponse(400, "{\"error\": \"note text is required\"}") }
        notes.push(text)
        return jsonResponse(201, json.stringify({"id": notes.length()}))
    }
    return jsonResponse(404, "{\"error\": \"not found\"}")
}

-- Local test: call handle() like the platform would.
function request(method: String, path: String, body: String) -> String {
    let res = handle(HttpRequest(method, path, {}, {}, body))
    return "${method} ${path} -> ${res.status} ${res.body}"
}

print(request("GET", "/", ""))
print(request("POST", "/notes", "buy milk"))
print(request("POST", "/notes", "   "))
print(request("POST", "/notes", "call Ada"))
print(request("GET", "/notes", ""))
print(request("DELETE", "/everything", ""))
```

## Expected output

```text
GET / -> 200 notes api ok
POST /notes -> 201 {"id":1}
POST /notes -> 400 {"error": "note text is required"}
POST /notes -> 201 {"id":2}
GET /notes -> 200 ["buy milk","call Ada"]
DELETE /everything -> 404 {"error": "not found"}
```

## Common mistakes

- Keeping important data only in module variables — they reset when the app restarts; use the `store` (next lesson).
- Returning 200 for errors; use 400 for bad input and 404 for unknown paths.
- Making the health-check path slow or dependent on outside services.

## Exercises

1. Add `GET /notes/count` returning `{"count": N}`.
2. Make `POST /notes` reject notes longer than 200 characters with status 413.

## Solutions

### Exercise 1

```oumua
var notes: List<String> = ["a", "b"]
function handle(req: HttpRequest) -> HttpResponse {
    if req.path == "/notes/count" { return HttpResponse(200, {}, json.stringify({"count": notes.length()})) }
    return HttpResponse(404, {}, "not found")
}
print(handle(HttpRequest("GET", "/notes/count", {}, {}, "")).body)
```

Output:

```text
{"count":2}
```

### Exercise 2

```oumua
function handle(req: HttpRequest) -> HttpResponse {
    if req.body.length() > 200 { return HttpResponse(413, {}, "note too long") }
    return HttpResponse(201, {}, "saved")
}
print(handle(HttpRequest("POST", "/notes", {}, {}, "x".repeat(300))).status)
```

Output:

```text
413
```

## Learn more

- [Cloud](/docs/#/platform/cloud)
- [Deployments](/docs/#/platform/deployments)
- [Monitoring](/docs/#/platform/monitoring)

## Related tutorials

- [advanced-06-http-and-apis](#/advanced-06-http-and-apis)
- [advanced-08-persistent-data](#/advanced-08-persistent-data)
