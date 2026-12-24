# Tutorials

Three short, complete projects. Each runs as-is.

## 1. A word-frequency tool (CLI)

```oumua
function countWords(text: String) -> Map<String, Integer> {
    let counts: Map<String, Integer> = {}
    for raw in text.lower().split(" ") {
        let w = raw.trim()
        if w.isEmpty() { continue }
        counts.set(w, (counts.get(w) ?? 0) + 1)
    }
    return counts
}

let counts = countWords("the cat and the hat and the bat")
for word in counts.keys() {
    print("${word}: ${counts.get(word) ?? 0}")
}

test "counts repeated words" {
    assertEqual(countWords("a b a").get("a") ?? 0, 2)
}
```

Save it as `src/main.oum` in a new project (`oumua new words`), then `oumua run` and `oumua test`.

## 2. Typed AI output

```oumua
class Ticket {
    let title: String
    let priority: Integer
    let tags: List<String>
}

ai task triage(message: String) -> Ticket {
    instructions: "Turn this customer message into a support ticket. Priority 1 (urgent) to 4 (low): ${message}"
    temperature: 0.2
    retries: 2
}

let result = await triage("The checkout page crashes when I pay with a card.")
match result {
    Ok(t) => print("[P${t.priority}] ${t.title} ${t.tags}"),
    Err(e) => print("could not triage (${e.kind}): ${e.message}"),
}
```

`oumua run` uses the offline mock provider (it returns the smallest valid `Ticket`). To use a real model, set a provider key and run with `--ai-model=anthropic:<model-id>` — see [AI](#/reference/ai). The output is validated against `Ticket`; invalid answers are retried, then reported as an `AiError`.

## 3. A visit counter on OUMUA Cloud

```oumua
async function handle(req: HttpRequest) -> HttpResponse {
    if req.path != "/" {
        return HttpResponse(404, {"content-type": "text/plain"}, "not found")
    }
    let current = await store.get("count")
    let n = match current {
        Ok(Some(v)) => (v.parseInteger() ?? 0) + 1,
        _ => 1,
    }
    let saved = await store.set("count", "${n}")
    let html = "<!doctype html><h1>Visit number ${n}</h1>"
    return HttpResponse(200, {"content-type": "text/html; charset=utf-8"}, html)
}
```

```sh
oumua login
oumua deploy visits --create
oumua logs visits --follow
```

Open the URL the deploy prints. The count survives restarts and redeploys because it lives in the app's store.
