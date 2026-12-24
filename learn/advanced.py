from lessonlib import lesson, code
A = "advanced"

lesson("advanced-01-generics", "Generics", A, 25,
 "Generic code works with many types while staying fully type-checked. You write it once with type parameters like `<T>`.",
 ["Write generic functions and classes", "Constrain type parameters with interface bounds", "Know where generics aren't allowed"],
 ["[Testing your code](#/intermediate-09-testing)", "[Interfaces and composition](#/intermediate-05-interfaces)"],
 [("A generic function", f"""{code('''function lastOr<T>(items: List<T>, fallback: T) -> T {
    return items.last() ?? fallback
}
print(lastOr([1, 2, 3], 0))
print(lastOr(["a"], "none"))''')}

`T` is inferred from the arguments."""),
  ("A generic class", f"""{code('''class Pair<A, B> {
    let first: A
    let second: B
}
let p = Pair<String, Integer>("age", 36)
print("${p.first}=${p.second}")''')}"""),
  ("Bounds", f"""`<T: Interface>` lets you call the interface's methods on `T`:

{code('''interface Named {
    function name() -> String
}
class Dog implements Named {
    function name() -> String { return "Rex" }
}
function greetAll<T: Named>(items: List<T>) -> List<String> {
    return items.map(fn(i) => "Hi ${i.name()}")
}
print(greetAll([Dog()]))''')}"""),
  ("Limits", "AI declarations can't be generic (`E0344`), and generic code is checked once against its bounds, so errors point at the generic definition rather than each use.")],
 '''interface Identified {
    function id() -> String
}

class Cache<T: Identified> {
    var items: Map<String, T> = {}
    var hits: Integer = 0
    var misses: Integer = 0

    function put(item: T) { self.items.set(item.id(), item) }

    function get(key: String) -> T? {
        let found = self.items.get(key)
        match found {
            Some(_) => { self.hits += 1 },
            None => { self.misses += 1 },
        }
        return found
    }

    function stats() -> String { return "${self.items.length()} items, ${self.hits} hits, ${self.misses} misses" }
}

class User implements Identified {
    let username: String
    let email: String
    function id() -> String { return self.username }
}

class Product implements Identified {
    let sku: String
    let priceCents: Integer
    function id() -> String { return self.sku }
}

let users = Cache<User>()
users.put(User("ada", "ada@example.com"))
users.put(User("linus", "linus@example.com"))
let products = Cache<Product>()
products.put(Product("TEA-1", 350))

print(users.get("ada").map(fn(u) => u.email) ?? "not found")
print(users.get("grace").map(fn(u) => u.email) ?? "not found")
print(products.get("TEA-1").map(fn(p) => p.priceCents) ?? 0)
print("users: ${users.stats()}")
print("products: ${products.stats()}")''',
 '''ada@example.com
not found
350
users: 2 items, 1 hits, 1 misses
products: 1 items, 1 hits, 0 misses''',
 ["Calling a method on `T` without a bound — add `<T: SomeInterface>`.", "Trying to make an `ai task` generic.", "Over-generalising: write the concrete version first, then extract the generic one."],
 ["Write `maxBy<T>(items: List<T>, key: (T) -> Integer) -> T?`.", "Write a generic `Stack<T>` class with `push`, `pop` and `peek` (returning `T?`)."],
 [('''function maxBy<T>(items: List<T>, key: (T) -> Integer) -> T? {
    return items.sortBy(fn(a, b) => key(a) > key(b)).first()
}
print(maxBy(["fig", "banana", "kiwi"], fn(s) => s.length()) ?? "")''', "banana"),
  ('''class Stack<T> {
    var items: List<T> = []
    function push(x: T) { self.items.push(x) }
    function pop() -> T? { return self.items.pop() }
    function peek() -> T? { return self.items.last() }
}
let s = Stack<Integer>()
s.push(1)
s.push(2)
print(s.peek() ?? 0)
print(s.pop() ?? 0)
print(s.pop() ?? 0)
print(s.pop() ?? 0)''', '''2
2
1
0''')],
 [("Generics", "advanced/generics")],
 ["intermediate-09-testing", "advanced-02-async-tasks"], tags=("generics",))

lesson("advanced-02-async-tasks", "Async and tasks", A, 25,
 "Waiting for timers, files, networks and AI models shouldn't block everything else. OUMUA runs async work as tasks on one thread, with no data races.",
 ["Declare `async` functions and `await` their results", "Run work concurrently and wait with `awaitAll`", "Measure elapsed time"],
 ["[Generics](#/advanced-01-generics)"],
 [("async and await", f"""{code('''async function later(n: Integer) -> Integer {
    await sleep(10)
    return n * 10
}
let t = later(4)      -- starts now, returns Task<Integer>
print(await t)''')}"""),
  ("Concurrency", f"""Start several tasks, then wait:

{code('''async function job(name: String, ms: Integer) -> String {
    await sleep(ms)
    return name
}
let a = job("a", 30)
let b = job("b", 10)
print(await a)
print(await b)''')}

Both timers run at the same time, so this takes about 30 ms, not 40."""),
  ("awaitAll", f"""{code('''async function square(n: Integer) -> Integer {
    await sleep(1)
    return n * n
}
print(await awaitAll([1, 2, 3].map(fn(n) => square(n))))''')}"""),
  ("No data races", "A task only pauses at `await`. Between two `await`s, nothing else changes your variables, so you don't need locks.")],
 '''async function fetchPrice(product: String, delayMs: Integer) -> Integer {
    await sleep(delayMs)
    return match product {
        "tea" => 350,
        "cake" => 425,
        _ => 0,
    }
}

let started = time.monotonic()
let names = ["tea", "cake", "unknown"]
let prices = await awaitAll(names.map(fn(n) => fetchPrice(n, 40)))
let elapsed = time.monotonic() - started

for i in 0..names.length() { print("${names[i]}: ${prices[i]}") }
print("All three lookups ran at the same time: ${elapsed < 100.0}")
print("Total: ${prices.reduce(0, fn(a, b) => a + b)}")''',
 '''tea: 350
cake: 425
unknown: 0
All three lookups ran at the same time: true
Total: 775''',
 ["Forgetting `await` and printing a `Task` instead of its value.", "Using `await` in a non-async function (`E0510`) — mark it `async`.", "Awaiting each task right after starting it, which makes the work sequential."],
 ["Write `async function retry(times: Integer) -> Integer` that sleeps 5 ms per attempt and returns the number of attempts made.", "Start three `sleep`-based tasks of 30, 20 and 10 ms and print their names in completion order using separate awaits."],
 [('''async function retry(times: Integer) -> Integer {
    var attempts = 0
    while attempts < times {
        await sleep(5)
        attempts += 1
    }
    return attempts
}
print(await retry(3))''', "3"),
  ('''async function job(name: String, ms: Integer) -> String {
    await sleep(ms)
    print("finished ${name}")
    return name
}
let tasks = [job("slow", 30), job("medium", 20), job("fast", 10)]
let done = await awaitAll(tasks)
print(done.length())''', '''finished fast
finished medium
finished slow
3''')],
 [("Async and tasks", "advanced/async")],
 ["advanced-01-generics", "advanced-03-ai-tasks"], tags=("async",))

lesson("advanced-03-ai-tasks", "AI tasks with typed results", A, 30,
 "An `ai task` asks a model for an answer of a specific type. The runtime validates the answer, retries when it doesn't fit, and gives you a `Result` you must handle.",
 ["Declare an `ai task` with instructions and an output class", "Handle `Ok` and `Err` results and error kinds", "Run AI code offline with the mock provider"],
 ["[Async and tasks](#/advanced-02-async-tasks)", "[Working with JSON data](#/intermediate-08-json)"],
 [("Declare the output type", f"""The output must be serialisable: primitives, collections, optionals and classes made of them.

{code('''class Triage {
    let category: String
    let urgent: Boolean
    let summary: String
}''')}"""),
  ("Declare the task", f"""{code('''class Triage {
    let category: String
    let urgent: Boolean
    let summary: String
}
ai task triage(message: String) -> Triage {
    instructions: "Classify this support message as billing, technical or other, decide if it is urgent, and summarise it in one sentence: ${message}"
    temperature: 0.0
    retries: 2
}''')}"""),
  ("Call it and handle the result", f"""Calling the task starts it; `await` gives a `Result<Triage, AiError>`. Without a configured model the Playground and `oumua test` use the offline mock provider, which returns the smallest valid value — or the scripted answers in `tests/ai-fixtures.json`, like the ones below."""),
  ("Use a real model", "Set a provider key in your environment (for example `ANTHROPIC_API_KEY`), and a model in `oumua.toml` under `[ai] default = \"anthropic:<model-id>\"`, or run with `--ai-model=...`. The program doesn't change.")],
 '''class Triage {
    let category: String
    let urgent: Boolean
    let summary: String
}

ai task triage(message: String) -> Triage {
    instructions: "Classify this support message as billing, technical or other, decide if it is urgent, and summarise it in one sentence: ${message}"
    temperature: 0.0
    retries: 2
}

let messages = ["I was charged twice this month!", "How do I change my avatar?"]
for m in messages {
    match await triage(m) {
        Ok(t) => print("[${t.category}${match t.urgent { true => ", URGENT", false => "" }}] ${t.summary}"),
        Err(e) => print("could not triage (${e.kind}): ${e.message}"),
    }
}
print("AI calls made: ${ai.usage().calls}")''',
 '''[billing, URGENT] Customer was charged twice and wants a refund.
[other] Customer asks how to change their profile picture.
AI calls made: 2''',
 ["Forgetting to handle `Err` — AI calls can always fail (network, limits, invalid output).", "Putting secrets or personal data in instructions without checking you're allowed to send them to the provider.", "Trusting the meaning of a typed answer: the type guarantees shape, not truth."],
 ["Add a field `confidence: Float` to `Triage` and print it (update the fixtures to include it).", "Write an `ai task` that returns `List<String>` of three tags for a message, and print them joined with commas."],
 [('''class Triage {
    let category: String
    let confidence: Float
}
ai task triage(message: String) -> Triage {
    instructions: "Classify: ${message}"
}
match await triage("Refund please") {
    Ok(t) => print("${t.category} ${t.confidence}"),
    Err(e) => print(e.kind),
}''', None),
  ('''ai task tags(message: String) -> List<String> {
    instructions: "Give three short tags for: ${message}"
}
match await tags("My parcel arrived damaged") {
    Ok(ts) => print(ts.join(", ")),
    Err(e) => print("failed: ${e.kind}"),
}''', None)],
 [("AI architecture", "ai/overview"), ("AI tasks", "ai/tasks"), ("Structured outputs", "ai/structured-outputs"), ("Providers", "ai/providers")],
 ["advanced-02-async-tasks", "advanced-04-ai-agents-and-tools"],
 fixtures={"triage": [{"respond": {"category": "billing", "urgent": True, "summary": "Customer was charged twice and wants a refund."}}, {"respond": {"category": "other", "urgent": False, "summary": "Customer asks how to change their profile picture."}}]},
 tags=("ai",))

lesson("advanced-04-ai-agents-and-tools", "AI agents and tools", A, 35,
 "An agent can call the tools you give it — ordinary OUMUA functions — before producing a typed answer. You decide exactly which tools it may use and what they may touch.",
 ["Write `tool function`s with good descriptions", "Declare an `ai agent` with `tools`, `approve` and `maxSteps`", "Understand capability scoping with `allow`"],
 ["[AI tasks with typed results](#/advanced-03-ai-tasks)"],
 [("Tools are functions", f"""The `---` doc comment is what the model reads.

{code('''--- Returns the shipping status of an order, or None if the order doesn't exist.
tool function orderStatus(orderId: String) -> String? {
    let orders = {"1042": "shipped", "1043": "processing"}
    return orders.get(orderId)
}
print(orderStatus("1042") ?? "unknown")''')}"""),
  ("The agent", f"""{code('''--- Returns the shipping status of an order, or None if the order doesn't exist.
tool function orderStatus(orderId: String) -> String? {
    return Some("shipped")
}
ai agent support(question: String) -> String {
    instructions: "Answer the customer's question. Use orderStatus to look up orders."
    tools: [orderStatus]
    maxSteps: 4
}''')}"""),
  ("Risky tools need approval", "Put tools that spend money, delete data or contact people in `approve: [...]`. The CLI asks you in the terminal for each call; hosted runs deny them. Tools only get file, network, process or environment access when the agent lists it in `allow`, for example `allow: [\"net\"]`."),
  ("How the loop runs", "The model may call tools (arguments are type-checked first), sees their results, and repeats until it returns a valid answer or reaches `maxSteps`. The fixtures below script that conversation for the offline mock provider.")],
 '''class Reply {
    let text: String
    let refundCents: Integer
}

--- Returns the shipping status of an order, or None if the order doesn't exist.
tool function orderStatus(orderId: String) -> String? {
    print("  [tool] orderStatus(${orderId})")
    let orders = {"1042": "lost in transit", "1043": "processing"}
    return orders.get(orderId)
}

--- Issues a refund in cents for an order. Requires human approval.
tool function refund(orderId: String, cents: Integer) -> Boolean {
    print("  [tool] refund(${orderId}, ${cents})")
    return true
}

ai agent support(question: String) -> Reply {
    instructions: "Resolve the customer's problem. Look orders up before answering. Refund lost orders in full."
    tools: [orderStatus, refund]
    approve: [refund]
    maxSteps: 5
}

print("Customer: My order 1042 never arrived.")
match await support("My order 1042 never arrived.") {
    Ok(r) => {
        print("Agent: ${r.text}")
        print("Refunded: ${r.refundCents} cents")
    },
    Err(e) => print("Agent failed (${e.kind}): ${e.message}"),
}''',
 '''Customer: My order 1042 never arrived.
  [tool] orderStatus(1042)
  [tool] refund(1042, 2599)
Agent: Sorry, order 1042 was lost in transit. I've refunded it in full.
Refunded: 2599 cents''',
 ["Vague tool descriptions — the model can only use a tool well if the doc comment says what it does and when to use it.", "Giving tools more capabilities than they need in `allow`.", "No `maxSteps`: a confused model could keep calling tools until the default limit."],
 ["Add a tool `faq(topic: String) -> String` and a fixture step where the agent calls it.", "Change the agent so `orderStatus` is the only tool, and print the reply text."],
 [('''--- Answers frequently asked questions about a topic.
tool function faq(topic: String) -> String {
    return "Returns are free within 30 days."
}
ai agent helper(question: String) -> String {
    instructions: "Answer using faq."
    tools: [faq]
    maxSteps: 3
}
match await helper("Can I return shoes?") {
    Ok(t) => print(t),
    Err(e) => print(e.kind),
}''', None),
  ('''--- Returns the shipping status of an order.
tool function orderStatus(orderId: String) -> String? {
    return Some("shipped")
}
ai agent support(question: String) -> String {
    instructions: "Answer questions about orders."
    tools: [orderStatus]
    maxSteps: 3
}
match await support("Where is 1043?") {
    Ok(t) => print(t),
    Err(e) => print(e.kind),
}''', None)],
 [("AI agents", "ai/agents"), ("Tools", "ai/tools"), ("Permissions and approval", "ai/permissions"), ("AI security", "ai/security")],
 ["advanced-03-ai-tasks", "advanced-05-ai-testing-and-limits"],
 fixtures={"support": [{"call": [{"name": "orderStatus", "input": {"orderId": "1042"}}]}, {"call": [{"name": "refund", "input": {"orderId": "1042", "cents": 2599}}]}, {"respond": {"text": "Sorry, order 1042 was lost in transit. I've refunded it in full.", "refundCents": 2599}}]},
 tags=("ai", "agents"))

lesson("advanced-05-ai-testing-and-limits", "Testing AI code and setting limits", A, 30,
 "AI code must be testable without a network and safe against runaway costs. OUMUA gives you scripted fixtures, error simulation and enforced limits.",
 ["Script model answers and failures with fixtures", "Handle each `AiError` kind deliberately", "Configure retries, timeouts and spending limits"],
 ["[AI agents and tools](#/advanced-04-ai-agents-and-tools)"],
 [("Fixtures", "`oumua test` never calls a real model unless you pass `--live-ai`. Put scripted answers in `tests/ai-fixtures.json`, keyed by declaration name. Entries are used in order: `respond` gives an answer, `call` makes an agent call tools, `error` simulates a provider failure, and `text` returns unstructured text to exercise correction rounds."),
  ("Handle error kinds", f"""{code('''ai task headline(text: String) -> String {
    instructions: "Write a headline for: ${text}"
}
match await headline("Local team wins") {
    Ok(h) => print(h),
    Err(e) => match e.kind {
        "timeout" => print("try again later"),
        "budget" => print("over budget"),
        "provider" => print("provider problem: ${e.message}"),
        _ => print("failed: ${e.kind}"),
    },
}''')}"""),
  ("Limits", f"""Per declaration: `retries`, `timeoutMs`, `maxTokens`, `budgetUsd` (and `maxSteps` for agents). For the whole run, in `oumua.toml`:

{code('''[ai]
maxCostUsd = 1.0
maxTotalTokens = 200000

[ai.pricing]
"anthropic:<model-id>" = "3.00/15.00"   # copy current prices from your provider''', "toml")}

Money limits need prices: with a real provider, a `budgetUsd` without pricing for the model fails with kind `config` — OUMUA won't guess prices. The offline mock provider costs nothing, so budgets never stop it. The program below simulates a provider outage with an `error` fixture."""),
  ("A test", f"""{code('''class Label {
    let label: String
}
ai task classify(text: String) -> Label {
    instructions: "Classify: ${text}"
}
test "classify returns a label" {
    let r = await classify("great")
    assert(r.isOk(), "expected Ok")
}''')}""")],
 '''ai task summarize(text: String) -> String {
    instructions: "Summarise in one sentence: ${text}"
    retries: 0
    timeoutMs: 5000
}

ai task expensive(text: String) -> String {
    instructions: "Write a long essay about: ${text}"
    budgetUsd: 0.01
}

function report(label: String, r: Result<String, AiError>) {
    match r {
        Ok(s) => print("${label}: ${s}"),
        Err(e) => print("${label}: ${e.kind} error"),
    }
}

report("first call", await summarize("OUMUA has typed AI."))
report("second call", await summarize("Providers sometimes fail."))
report("budgeted call", await expensive("space"))
let u = ai.usage()
print("Model calls: ${u.calls}, estimated cost: ${u.costUsd ?? 0.0} USD")''',
 '''first call: OUMUA makes AI results typed.
second call: provider error
budgeted call: Space is big, dark and mostly empty.
Model calls: 3, estimated cost: 0.0 USD''',
 ["Running tests against real providers in CI and paying for it — keep `--live-ai` for manual checks.", "Catching every error the same way; a timeout and a budget stop need different responses.", "Setting `budgetUsd` without adding pricing, then being surprised by a `config` error."],
 ["Add a fixture entry `{\"text\": \"not json\"}` before a valid answer and explain (in a comment) why the task still succeeds with `retries: 1`.", "Write a function that turns an `AiError` kind into a user-friendly message for `timeout`, `budget`, `denied` and anything else."],
 [('''-- With retries: 1, the runtime sends the validation error back to the model and asks again;
-- the second fixture entry is valid, so the call succeeds.
print("explained")''', "explained"),
  ('''function friendly(kind: String) -> String {
    return match kind {
        "timeout" => "The AI service is slow right now. Please try again.",
        "budget" => "This feature has reached its spending limit.",
        "denied" => "That action needs approval.",
        _ => "Something went wrong with the AI service.",
    }
}
print(friendly("budget"))
print(friendly("provider"))''', '''This feature has reached its spending limit.
Something went wrong with the AI service.''')],
 [("Testing AI code", "ai/testing"), ("Retries, timeouts, spending limits", "ai/limits"), ("Usage and audit", "ai/usage-audit")],
 ["advanced-04-ai-agents-and-tools", "advanced-06-http-and-apis"],
 fixtures={"summarize": [{"respond": "OUMUA makes AI results typed."}, {"error": "service unavailable", "retryable": False}], "expensive": [{"respond": "Space is big, dark and mostly empty."}]},
 tags=("ai", "testing"))

lesson("advanced-06-http-and-apis", "Calling HTTP APIs", A, 30,
 "Real programs talk to web services. `http.get` and `http.post` return the response body as a `Result`; JSON decoding turns it into typed data.",
 ["Make HTTP requests and handle failures", "Decode JSON responses into classes", "Know where network access is allowed"],
 ["[Working with JSON data](#/intermediate-08-json)", "[Async and tasks](#/advanced-02-async-tasks)"],
 [("A request", f"""{code('''async function status(url: String) -> String {
    let res = await http.get(url)
    return match res {
        Ok(body) => "ok: ${body.length()} bytes",
        Err(e) => "failed: ${e}",
    }
}''')}

Non-2xx responses and network failures come back as `Err`."""),
  ("Typed responses", f"""Combine the request with `json.decode` and `?`:

{code('''class Weather {
    let city: String
    let tempC: Float
}
async function weather(url: String) -> Result<Weather, String> {
    let body = (await http.get(url))?
    return json.decode<Weather>(body)
}''')}"""),
  ("Separate fetching from parsing", "Keep the parsing in a plain function that takes the body text. You can test it without a network, and the program below runs anywhere — including the Playground, which has no network access."),
  ("Permissions", "The CLI allows network access unless you pass `--deny-net` or set `[permissions] net = false`. AI tools need `allow: [\"net\"]`. Cloud apps need **Outbound network** switched on. Without permission you get `Err(\"permission denied: net\")`.")],
 '''class Forecast {
    let day: String
    let highC: Float
    let rainChance: Integer
}

class WeatherResponse {
    let city: String
    let days: List<Forecast>
}

-- Parsing is separate from fetching, so it can be tested offline.
function parseWeather(body: String) -> Result<WeatherResponse, String> {
    return json.decode<WeatherResponse>(body)
}

-- In a real program: let body = (await http.get(url))?
function advice(f: Forecast) -> String {
    if f.rainChance >= 60 { return "take an umbrella" }
    if f.highC >= 25.0 { return "wear sunscreen" }
    return "enjoy the day"
}

let sampleBody = "{\\"city\\": \\"Lisbon\\", \\"days\\": [{\\"day\\": \\"Mon\\", \\"highC\\": 27.5, \\"rainChance\\": 10}, {\\"day\\": \\"Tue\\", \\"highC\\": 19.0, \\"rainChance\\": 80}]}"
match parseWeather(sampleBody) {
    Ok(w) => {
        print("Forecast for ${w.city}:")
        for d in w.days { print("  ${d.day}: ${d.highC}°C, ${d.rainChance}% rain — ${advice(d)}") }
    },
    Err(e) => print("bad response: ${e}"),
}
print(parseWeather("{\\"city\\": \\"Oslo\\"}"))''',
 '''Forecast for Lisbon:
  Mon: 27.5°C, 10% rain — wear sunscreen
  Tue: 19.0°C, 80% rain — take an umbrella
Err("$: missing field 'days' of WeatherResponse")''',
 ["Assuming a request always succeeds — handle `Err`.", "Decoding into a class with the wrong field names or types; read the validation message.", "Calling `http.get` in the Playground and expecting network access."],
 ["Write `averageHigh(w: WeatherResponse) -> Float`.", "Write an async function `fetchText(url)` that returns the body or the string `\"offline\"` on any error."],
 [('''class Forecast {
    let highC: Float
}
class WeatherResponse {
    let days: List<Forecast>
}
function averageHigh(w: WeatherResponse) -> Float {
    if w.days.isEmpty() { return 0.0 }
    return w.days.reduce(0.0, fn(s, d) => s + d.highC) / w.days.length().toFloat()
}
print(averageHigh(WeatherResponse([Forecast(20.0), Forecast(24.0)])))''', "22.0"),
  ('''async function fetchText(url: String) -> String {
    return (await http.get(url)).unwrapOr("offline")
}
print("defined")''', "defined")],
 [("HTTP", "advanced/http"), ("JSON", "advanced/json")],
 ["advanced-05-ai-testing-and-limits", "advanced-07-cloud-apps"], tags=("http", "json"))

lesson("advanced-07-cloud-apps", "Building a Cloud app", A, 35,
 "An OUMUA Cloud app is a program with a `handle(req: HttpRequest) -> HttpResponse` function. You can test it locally by calling `handle` yourself, then deploy it with one command.",
 ["Write a request handler with routing", "Test the handler locally without a server", "Deploy, read logs and roll back"],
 ["[Calling HTTP APIs](#/advanced-06-http-and-apis)"],
 [("The handler", f"""{code('''function handle(req: HttpRequest) -> HttpResponse {
    return HttpResponse(200, {"content-type": "text/plain"}, "Hello from ${req.path}")
}''')}

`HttpRequest` has `method`, `path`, `query`, `headers` and `body`. `HttpResponse(status, headers, body)` is what you return."""),
  ("Routing", "Use `match` on the method and path. Return 404 for anything you don't handle, and 400 with a clear message for bad input."),
  ("Test locally", "Because `handle` is an ordinary function, you can construct `HttpRequest` values and check the responses — the program below does exactly that, so it runs anywhere."),
  ("Deploy", f"""{code('''oumua login                     # API key from Account → API keys
oumua deploy notes-api --create # builds, starts, health-checks, then goes live
oumua logs notes-api --follow
oumua rollback notes-api        # if the new release misbehaves''', "sh")}

In Studio Desktop: **Cloud** view → **Deploy this project**. A release only receives traffic after it starts and passes a health check (`GET /` by default).""")],
 '''var notes: List<String> = []

function jsonResponse(status: Integer, body: String) -> HttpResponse {
    return HttpResponse(status, {"content-type": "application/json"}, body)
}

function handle(req: HttpRequest) -> HttpResponse {
    if req.path == "/" { return HttpResponse(200, {"content-type": "text/plain"}, "notes api ok") }
    if req.path == "/notes" && req.method == "GET" { return jsonResponse(200, json.stringify(notes)) }
    if req.path == "/notes" && req.method == "POST" {
        let text = req.body.trim()
        if text.isEmpty() { return jsonResponse(400, "{\\"error\\": \\"note text is required\\"}") }
        notes.push(text)
        return jsonResponse(201, json.stringify({"id": notes.length()}))
    }
    return jsonResponse(404, "{\\"error\\": \\"not found\\"}")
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
print(request("DELETE", "/everything", ""))''',
 '''GET / -> 200 notes api ok
POST /notes -> 201 {"id":1}
POST /notes -> 400 {"error": "note text is required"}
POST /notes -> 201 {"id":2}
GET /notes -> 200 ["buy milk","call Ada"]
DELETE /everything -> 404 {"error": "not found"}''',
 ["Keeping important data only in module variables — they reset when the app restarts; use the `store` (next lesson).", "Returning 200 for errors; use 400 for bad input and 404 for unknown paths.", "Making the health-check path slow or dependent on outside services."],
 ["Add `GET /notes/count` returning `{\"count\": N}`.", "Make `POST /notes` reject notes longer than 200 characters with status 413."],
 [('''var notes: List<String> = ["a", "b"]
function handle(req: HttpRequest) -> HttpResponse {
    if req.path == "/notes/count" { return HttpResponse(200, {}, json.stringify({"count": notes.length()})) }
    return HttpResponse(404, {}, "not found")
}
print(handle(HttpRequest("GET", "/notes/count", {}, {}, "")).body)''', '''{"count":2}'''),
  ('''function handle(req: HttpRequest) -> HttpResponse {
    if req.body.length() > 200 { return HttpResponse(413, {}, "note too long") }
    return HttpResponse(201, {}, "saved")
}
print(handle(HttpRequest("POST", "/notes", {}, {}, "x".repeat(300))).status)''', "413")],
 [("Cloud", "platform/cloud"), ("Deployments", "platform/deployments"), ("Monitoring", "platform/monitoring")],
 ["advanced-06-http-and-apis", "advanced-08-persistent-data"], tags=("cloud",))

lesson("advanced-08-persistent-data", "Persistent data with the Cloud store", A, 35,
 "Cloud apps keep data across restarts in a key-value store. OUMUA has no built-in SQL database yet, so this lesson shows the store, a repository pattern that keeps your code testable, and how to handle the store being unavailable.",
 ["Read and write the `store` with `await` and `Result`", "Store structured data as JSON", "Hide storage behind an interface so code runs locally and on Cloud"],
 ["[Building a Cloud app](#/advanced-07-cloud-apps)", "[Interfaces and composition](#/intermediate-05-interfaces)"],
 [("The store API", f"""{code('''async function handle(req: HttpRequest) -> HttpResponse {
    let previous = await store.get("visits")
    let n = match previous {
        Ok(Some(v)) => (v.parseInteger() ?? 0) + 1,
        _ => 1,
    }
    let saved = await store.set("visits", "${n}")
    return HttpResponse(200, {}, "visits: ${n}")
}''')}

`store.get`, `store.set`, `store.delete` and `store.keys(prefix)` are async and return `Result`s. Values are strings up to 64 KB; each app has up to 1000 keys."""),
  ("Structured values", "Encode with `json.stringify` before `store.set`, decode with `json.decode<T>` after `store.get`. Prefix keys by type (`note:1`, `user:ada`) so `store.keys(\"note:\")` lists one kind."),
  ("A repository interface", "Put storage behind an interface with two implementations: one using `store` (on Cloud) and one in memory (tests and local runs). The app logic doesn't change."),
  ("Outside Cloud", "Every `store` call returns `Err` when the program isn't running on OUMUA Cloud. The program below detects that and falls back to memory, so you see the same behaviour in the Playground.")],
 '''class Note {
    let id: Integer
    let text: String
}

interface NoteRepository {
    async function save(note: Note) -> Boolean
    async function all() -> List<Note>
}

class MemoryRepository implements NoteRepository {
    var notes: List<Note> = []
    async function save(note: Note) -> Boolean {
        self.notes.push(note)
        return true
    }
    async function all() -> List<Note> { return self.notes }
}

class StoreRepository implements NoteRepository {
    async function save(note: Note) -> Boolean {
        let r = await store.set("note:${note.id}", json.stringify(note))
        return r.isOk()
    }
    async function all() -> List<Note> {
        let keys = (await store.keys("note:")).unwrapOr([])
        var out: List<Note> = []
        for k in keys {
            match await store.get(k) {
                Ok(Some(text)) => { out.push(json.decode<Note>(text).unwrapOr(Note(0, "?"))) },
                _ => {},
            }
        }
        return out
    }
}

async function pickRepository() -> NoteRepository {
    let probe = await store.get("probe")
    if probe.isOk() { return StoreRepository() }
    return MemoryRepository()
}

let repo = await pickRepository()
let onCloud = (await store.get("probe")).isOk()
print("Using ${match onCloud { true => "the Cloud store", false => "memory (not running on Cloud)" }}")
await repo.save(Note(1, "buy milk"))
await repo.save(Note(2, "call Ada"))
for n in await repo.all() { print("#${n.id}: ${n.text}") }''',
 '''Using memory (not running on Cloud)
#1: buy milk
#2: call Ada''',
 ["Forgetting `await` on store calls.", "Storing numbers and objects without converting to strings / JSON.", "Assuming the store is available in tests or the Playground — design for both cases."],
 ["Add `delete(id: Integer) -> Boolean` to the interface and the memory repository.", "Write a function that builds a store key for a user's settings (`settings:<username>`, lower-case) and print it for `Ada`."],
 [('''class Note {
    let id: Integer
}
class MemoryRepository {
    var notes: List<Note> = [Note(1), Note(2)]
    function delete(id: Integer) -> Boolean {
        let before = self.notes.length()
        self.notes = self.notes.filter(fn(n) => n.id != id)
        return self.notes.length() < before
    }
}
let r = MemoryRepository()
print(r.delete(1))
print(r.delete(1))
print(r.notes.length())''', '''true
false
1'''),
  ('''function settingsKey(username: String) -> String { return "settings:${username.lower()}" }
print(settingsKey("Ada"))''', "settings:ada")],
 [("Storage", "platform/storage"), ("Cloud", "platform/cloud"), ("JSON", "advanced/json")],
 ["advanced-07-cloud-apps", "advanced-09-debugging-and-profiling"], tags=("cloud", "data"))

lesson("advanced-09-debugging-and-profiling", "Debugging and profiling", A, 30,
 "When a program misbehaves, the debugger shows you what it's really doing. When it's slow, the profiler shows where the time goes.",
 ["Set breakpoints, step through code and inspect variables", "Read a stack trace from a panic", "Find hot spots with the profiler and fix one"],
 ["[Generics](#/advanced-01-generics)", "Comfortable with Studio or the CLI"],
 [("Breakpoints in Studio", "Click the gutter next to a line, press **Debug** (F5). When it pauses, the **Run and debug** view shows variables and the call stack. Step over (F10), into (F11), out (Shift+F11), or continue (F5)."),
  ("The terminal debugger", f"""{code('''oumua debug --break 12
(oumua-dbg) locals        # variables in the current function
(oumua-dbg) p total       # one variable
(oumua-dbg) bt            # call stack
(oumua-dbg) n             # next line
(oumua-dbg) c             # continue''', "text")}"""),
  ("Reading a panic", "A panic prints the message and a stack trace with file and line for each frame — start at the top frame in your own code. Common causes: a bad list index, `unwrap()` on `None`, integer overflow."),
  ("Profiling", f"""{code('''oumua profile           # or the Profile button in Studio''', "sh")}

The report lists functions by the share of VM instructions they executed, call counts and time, then the hottest lines. Compare instruction counts before and after a change; they're stable between runs, unlike times.""")],
 '''-- A slow version: recomputes the same values again and again.
var slowCalls = 0
function slowFib(n: Integer) -> Integer {
    slowCalls += 1
    if n < 2 { return n }
    return slowFib(n - 1) + slowFib(n - 2)
}

-- The profiler points at slowFib; remembering results fixes it.
var fastCalls = 0
let memo: Map<Integer, Integer> = {}
function fastFib(n: Integer) -> Integer {
    fastCalls += 1
    if n < 2 { return n }
    let known = memo.get(n)
    if known.isSome() { return known.unwrap() }
    let v = fastFib(n - 1) + fastFib(n - 2)
    memo.set(n, v)
    return v
}

print("slowFib(20) = ${slowFib(20)} after ${slowCalls} calls")
print("fastFib(20) = ${fastFib(20)} after ${fastCalls} calls")
print("fastFib(80) = ${fastFib(80)}")''',
 '''slowFib(20) = 6765 after 21891 calls
fastFib(20) = 6765 after 39 calls
fastFib(80) = 23416728348467685''',
 ["Optimising before measuring — profile first.", "Comparing timings from single runs; compare instruction counts or average several runs.", "Leaving `print` debugging in finished code; use the debugger or `log.debug` (shown only with `OUMUA_LOG=debug`)."],
 ["Run `oumua profile` on the slow version only and note which line is hottest (answer in a comment), then print `done`.", "The function below panics for an empty list. Fix it to return `None` instead."],
 [('''-- The hottest lines are the base case check and the recursive call inside slowFib.
print("done")''', "done"),
  ('''function firstWord(words: List<String>) -> String? {
    return words.first()
}
print(firstWord([]) ?? "none")
print(firstWord(["hi"]) ?? "none")''', '''none
hi''')],
 [("Debugging", "advanced/debugging"), ("Profiling", "advanced/profiling"), ("Error codes", "reference/errors")],
 ["advanced-08-persistent-data", "beginner-01-hello-world"], tags=("tools", "performance"))
