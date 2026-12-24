# AI agents

An `ai agent` lets the model call your `tool function`s, in a loop, before it produces a typed answer.

```oumua
class Answer {
    let text: String
    let sources: List<String>
}

--- Searches the product handbook and returns matching paragraphs.
tool function searchHandbook(query: String) -> List<String> {
    return ["Returns are accepted within 30 days with a receipt."]
}

--- Looks up the status of an order by its number.
tool function orderStatus(orderNumber: String) -> String? {
    return Some("shipped")
}

ai agent helpdesk(question: String) -> Answer {
    instructions: "Answer the customer's question using the tools. Cite handbook paragraphs you used."
    tools: [searchHandbook, orderStatus]
    maxSteps: 6
    budgetUsd: 0.05
    timeoutMs: 20000
}

match await helpdesk("Can I return my order 1042?") {
    Ok(a) => print(a.text),
    Err(e) => print("helpdesk failed: ${e.kind}"),
}
```

## Agent fields

Everything a task accepts, plus:

| Field | Meaning | Default |
|---|---|---|
| `tools` | The `tool function`s the model may call | `[]` |
| `approve` | The subset of `tools` that needs a human yes for each call | `[]` |
| `allow` | Capabilities granted to tools while this agent runs: `"fs.read"`, `"fs.write"`, `"net"`, `"process"`, `"env"` | `[]` |
| `maxSteps` | Model calls before failing with `max_steps` | 8 |

## The loop

1. The model receives the instructions, the arguments and the tool descriptions (from doc comments).
2. It either calls tools or returns the final answer.
3. Tool arguments are validated against the tool's parameter types. Invalid calls are returned to the model as errors without running any code.
4. Tools in `approve` are only run after approval.
5. Tool results go back to the model; the loop continues until there's a valid `T` or a limit is reached.

## Good practice

- Give each tool a precise doc comment. It's what the model reads.
- Keep tools small and side-effect free where you can; put risky actions behind `approve`.
- Set `maxSteps` and `budgetUsd` so a confused model can't loop for long.
