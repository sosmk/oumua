# Storage

Each app has a persistent key-value store (string values up to 64 KB, 1000 keys):

```oumua
async function handle(req: HttpRequest) -> HttpResponse {
    let previous = await store.get("visits")
    let n = match previous {
        Ok(Some(v)) => (v.parseInteger() ?? 0) + 1,
        _ => 1,
    }
    let saved = await store.set("visits", "${n}")
    return HttpResponse(200, {}, "visits: ${n}")
}
```

`store.get`, `store.set`, `store.delete` and `store.keys(prefix)` return `Result`s; use `json.stringify` and `json.decode<T>` for structured data.

## Structured values

```oumua
class Profile {
    let name: String
    let visits: Integer
}

async function handle(req: HttpRequest) -> HttpResponse {
    let key = "profile:" + (req.query.get("user") ?? "anon")
    let stored = await store.get(key)
    let current = match stored {
        Ok(Some(text)) => json.decode<Profile>(text).unwrapOr(Profile("anon", 0)),
        _ => Profile(req.query.get("user") ?? "anon", 0),
    }
    let next = Profile(current.name, current.visits + 1)
    let saved = await store.set(key, json.stringify(next))
    return HttpResponse(200, {"content-type": "application/json"}, json.stringify(next))
}
```

The dashboard's **Storage** tab lists keys with previews and lets you delete them. Outside Cloud, every `store` call returns `Err`.
