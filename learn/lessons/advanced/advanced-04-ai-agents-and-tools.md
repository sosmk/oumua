# AI agents and tools
<!-- lesson: {"id": "advanced-04-ai-agents-and-tools", "title": "AI agents and tools", "level": "advanced", "order": 4, "minutes": 35, "tags": ["ai", "agents"], "related": ["advanced-03-ai-tasks", "advanced-05-ai-testing-and-limits"], "docs": ["ai/agents", "ai/tools", "ai/permissions", "ai/security"], "ai": true} -->

An agent can call the tools you give it — ordinary OUMUA functions — before producing a typed answer. You decide exactly which tools it may use and what they may touch.

## Objectives

- Write `tool function`s with good descriptions
- Declare an `ai agent` with `tools`, `approve` and `maxSteps`
- Understand capability scoping with `allow`

## Prerequisites

- [AI tasks with typed results](#/advanced-03-ai-tasks)

## Steps

### 1. Tools are functions

The `---` doc comment is what the model reads.

```oumua
--- Returns the shipping status of an order, or None if the order doesn't exist.
tool function orderStatus(orderId: String) -> String? {
    let orders = {"1042": "shipped", "1043": "processing"}
    return orders.get(orderId)
}
print(orderStatus("1042") ?? "unknown")
```

### 2. The agent

```oumua
--- Returns the shipping status of an order, or None if the order doesn't exist.
tool function orderStatus(orderId: String) -> String? {
    return Some("shipped")
}
ai agent support(question: String) -> String {
    instructions: "Answer the customer's question. Use orderStatus to look up orders."
    tools: [orderStatus]
    maxSteps: 4
}
```

### 3. Risky tools need approval

Put tools that spend money, delete data or contact people in `approve: [...]`. The CLI asks you in the terminal for each call; hosted runs deny them. Tools only get file, network, process or environment access when the agent lists it in `allow`, for example `allow: ["net"]`.

### 4. How the loop runs

The model may call tools (arguments are type-checked first), sees their results, and repeats until it returns a valid answer or reaches `maxSteps`. The fixtures below script that conversation for the offline mock provider.

## AI fixtures

The offline mock provider uses these scripted answers (save them as `tests/ai-fixtures.json` to use them in tests):

```json
{
  "support": [
    {
      "call": [
        {
          "name": "orderStatus",
          "input": {
            "orderId": "1042"
          }
        }
      ]
    },
    {
      "call": [
        {
          "name": "refund",
          "input": {
            "orderId": "1042",
            "cents": 2599
          }
        }
      ]
    },
    {
      "respond": {
        "text": "Sorry, order 1042 was lost in transit. I've refunded it in full.",
        "refundCents": 2599
      }
    }
  ]
}
```

## The complete program

```oumua
class Reply {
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
}
```

## Expected output

With the offline mock provider and the fixtures above:

```text
Customer: My order 1042 never arrived.
  [tool] orderStatus(1042)
  [tool] refund(1042, 2599)
Agent: Sorry, order 1042 was lost in transit. I've refunded it in full.
Refunded: 2599 cents
```

## Common mistakes

- Vague tool descriptions — the model can only use a tool well if the doc comment says what it does and when to use it.
- Giving tools more capabilities than they need in `allow`.
- No `maxSteps`: a confused model could keep calling tools until the default limit.

## Exercises

1. Add a tool `faq(topic: String) -> String` and a fixture step where the agent calls it.
2. Change the agent so `orderStatus` is the only tool, and print the reply text.

## Solutions

### Exercise 1

```oumua
--- Answers frequently asked questions about a topic.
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
}
```

### Exercise 2

```oumua
--- Returns the shipping status of an order.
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
}
```

## Learn more

- [AI agents](/docs/#/ai/agents)
- [Tools](/docs/#/ai/tools)
- [Permissions and approval](/docs/#/ai/permissions)
- [AI security](/docs/#/ai/security)

## Related tutorials

- [advanced-03-ai-tasks](#/advanced-03-ai-tasks)
- [advanced-05-ai-testing-and-limits](#/advanced-05-ai-testing-and-limits)
