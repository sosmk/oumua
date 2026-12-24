// Example programs. `fixtures` are the scripted AI answers.
export const examples = [
 {
  "id": "hello",
  "title": "Hello",
  "code": "let name: String = \"OUMUA\"\nlet version: Float = 1.0\n\nfunction greet(name: String) -> String {\n    return \"Hello, \" + name\n}\n\nprint(greet(\"World\"))\nprint(\"${name} v${version}\")\n",
  "fixtures": {}
 },
 {
  "id": "refund",
  "title": "AI agent that asks first",
  "code": "--- Issues a refund.\ntool function refund(orderId: String, cents: Integer) -> String {\n    print(\"REFUND SENT: ${cents} cents for ${orderId}\")\n    return \"done\"\n}\n\nai agent support(message: String) -> String {\n    instructions: \"Resolve the customer's issue.\"\n    tools: [refund]\n    approve: [refund]\n    maxSteps: 6\n}\n\nmatch await support(\"Please refund order A-1042\") {\n    Ok(reply) => print(reply),\n    Err(e) => print(\"stopped (${e.kind}): ${e.message}\"),\n}\n",
  "fixtures": {
   "support": [
    {
     "call": [
      {
       "name": "refund",
       "input": {
        "orderId": "A-1042",
        "cents": 1900
       }
      }
     ]
    },
    {
     "respond": "Thanks for waiting. I've finished looking at order A-1042."
    }
   ]
  }
 },
 {
  "id": "typed",
  "title": "AI with a return type",
  "code": "class Ticket {\n    let title: String\n    let priority: Integer\n}\n\nai task classify(message: String) -> Ticket {\n    instructions: \"Turn this message into a support ticket.\"\n}\n\nmatch await classify(\"The app crashes on login\") {\n    Ok(t) => print(\"${t.title} (p${t.priority})\"),\n    Err(e) => print(\"AI failed: ${e.message}\"),\n}\n",
  "fixtures": {
   "classify": [
    {
     "respond": {
      "title": "App crashes on login",
      "priority": 1
     }
    }
   ]
  }
 },
 {
  "id": "support_desk",
  "title": "AI support desk",
  "code": "class Ticket {\n    let title: String\n    let priority: Integer\n    let team: String\n    let tags: List<String>\n}\n\nlet knowledgeBase: Map<String, String> = {\n    \"login\": \"Reset the session cache, then sign in again.\",\n    \"billing\": \"Invoices are regenerated nightly.\",\n}\n\n--- Searches the internal knowledge base for an article about a topic.\ntool function searchArticles(topic: String) -> String? {\n    return knowledgeBase.get(topic.lower())\n}\n\nai task classify(message: String) -> Ticket {\n    instructions: \"Turn this customer message into a support ticket. Priority 1 is the most urgent.\"\n    temperature: 0.1\n    retries: 2\n}\n\nai agent answer(message: String) -> String {\n    instructions: \"Answer the customer using only the knowledge base. Say so if nothing relevant exists.\"\n    tools: [searchArticles]\n    maxSteps: 5\n}\n\nlet message = \"I can't log in since this morning!\"\nmatch await classify(message) {\n    Ok(t) => print(\"ticket: ${t.title} (p${t.priority}, ${t.team}) ${t.tags}\"),\n    Err(e) => print(\"could not classify (${e.kind}): ${e.message}\"),\n}\nmatch await answer(message) {\n    Ok(reply) => print(\"reply: ${reply}\"),\n    Err(e) => print(\"could not answer (${e.kind}): ${e.message}\"),\n}\nlet usage = ai.usage()\nprint(\"AI calls: ${usage.calls}, tokens: ${usage.inputTokens + usage.outputTokens}\")\n",
  "fixtures": {
   "classify": [
    {
     "respond": {
      "title": "Can't log in since this morning",
      "priority": 1,
      "team": "accounts",
      "tags": [
       "login"
      ]
     }
    }
   ],
   "answer": [
    {
     "call": [
      {
       "name": "searchArticles",
       "input": {
        "topic": "login"
       }
      }
     ]
    },
    {
     "respond": "Reset the session cache, then sign in again."
    }
   ]
  }
 },
 {
  "id": "bank",
  "title": "Bank accounts",
  "code": "--- Classes, interfaces and Result-based error handling.\ninterface Account {\n    function balance() -> Integer\n    function describe() -> String\n}\n\nclass Checking implements Account {\n    let owner: String\n    var cents: Integer = 0\n\n    function deposit(amount: Integer) -> Result<Integer, String> {\n        if amount <= 0 { return Err(\"deposit must be positive\") }\n        self.cents += amount\n        return Ok(self.cents)\n    }\n\n    function withdraw(amount: Integer) -> Result<Integer, String> {\n        if amount > self.cents {\n            return Err(\"insufficient funds: have ${self.cents}, need ${amount}\")\n        }\n        self.cents -= amount\n        return Ok(self.cents)\n    }\n\n    function balance() -> Integer { return self.cents }\n    function describe() -> String { return \"${self.owner}'s checking\" }\n}\n\nfunction transfer(from: Checking, to: Checking, amount: Integer) -> Result<Void, String> {\n    from.withdraw(amount)?\n    to.deposit(amount)?\n    return Ok()\n}\n\nlet ada = Checking(\"Ada\")\nlet bob = Checking(\"Bob\")\nada.deposit(10_000)\n\nmatch transfer(ada, bob, 2_500) {\n    Ok(_) => print(\"transfer ok\"),\n    Err(e) => print(\"transfer failed: ${e}\"),\n}\nmatch transfer(bob, ada, 99_999) {\n    Ok(_) => print(\"transfer ok\"),\n    Err(e) => print(\"transfer failed: ${e}\"),\n}\n\nlet accounts: List<Account> = [ada, bob]\nfor a in accounts {\n    print(\"${a.describe()}: ${a.balance()}\")\n}\n",
  "fixtures": {}
 },
 {
  "id": "generics",
  "title": "Generics",
  "code": "--- Generic classes, bounded generics and higher-order functions.\nclass Stack<T> {\n    var items: List<T> = []\n\n    function push(item: T) { self.items.push(item) }\n    function pop() -> T? { return self.items.pop() }\n    function size() -> Integer { return self.items.length() }\n}\n\ninterface Scored {\n    function score() -> Integer\n}\n\nclass Player implements Scored {\n    let name: String\n    let points: Integer\n    function score() -> Integer { return self.points }\n}\n\nfunction best<T: Scored>(items: List<T>) -> T? {\n    var top: T? = None\n    for it in items {\n        top = match top {\n            Some(t) => match it.score() > t.score() { true => Some(it), false => Some(t) },\n            None => Some(it),\n        }\n    }\n    return top\n}\n\nlet s = Stack<String>()\ns.push(\"a\")\ns.push(\"b\")\nprint(s.pop())\nprint(s.size())\n\nlet players = [Player(\"ada\", 7), Player(\"lin\", 12), Player(\"sam\", 3)]\nmatch best(players) {\n    Some(p) => print(\"best: ${p.name}\"),\n    None => print(\"nobody\"),\n}\n",
  "fixtures": {}
 },
 {
  "id": "tasks",
  "title": "Async tasks",
  "code": "--- Concurrent tasks with async/await. Tasks start when called and run cooperatively.\nasync function download(name: String, ms: Integer) -> String {\n    await sleep(ms)\n    return \"${name} (${ms}ms)\"\n}\n\nlet started = time.monotonic()\nlet jobs = [download(\"alpha\", 60), download(\"beta\", 20), download(\"gamma\", 40)]\nlet results = await awaitAll(jobs)\nfor r in results {\n    print(\"finished ${r}\")\n}\nlet elapsed = time.monotonic() - started\nprint(\"ran concurrently: ${elapsed < 110.0}\")\n",
  "fixtures": {}
 },
 {
  "id": "word_frequency",
  "title": "Word frequency",
  "code": "--- Counts word frequencies and prints the top entries.\nlet text = \"the quick brown fox jumps over the lazy dog the fox\"\n\nlet counts: Map<String, Integer> = {}\nfor word in text.split(\" \") {\n    counts[word] = counts.getOr(word, 0) + 1\n}\n\nlet ranked = counts.keys().sortBy(fn(a, b) => counts[a] > counts[b])\nfor word in ranked.slice(0, 3) {\n    print(\"${word}: ${counts[word]}\")\n}\n",
  "fixtures": {}
 }
];

/** Scripted AI answers for code that still declares the same AI tasks as one of the examples. */
const aiNames = (c) => [...c.matchAll(/\bai\s+(?:task|agent)\s+(\w+)\s*\([^)]*\)\s*->\s*([^\n{]+)/g)].map((m) => m[0].replace(/\s+/g, " ")).join("|");
export const fixturesFor = (code) => examples.find((x) => Object.keys(x.fixtures).length && aiNames(x.code) === aiNames(code))?.fixtures;
