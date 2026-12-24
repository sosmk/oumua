# Tools

A `tool function` is an ordinary function that agents can be allowed to call. You can also call it directly from your code.

```oumua
--- Converts an amount between currencies using today's fixed rates.
--- Use ISO currency codes such as "USD" or "EUR".
tool function convert(amount: Float, fromCode: String, toCode: String) -> Float {
    let rates = {"USD": 1.0, "EUR": 0.92, "GBP": 0.79}
    let a = rates.get(fromCode) ?? 1.0
    let b = rates.get(toCode) ?? 1.0
    return amount / a * b
}

print(convert(100.0, "USD", "EUR"))
```

## Rules

- The doc comment (`---`) is the tool description sent to the model.
- Parameter and result types must be serialisable (`E0341`).
- A tool can be async (`tool async function`) and can return `Result` or an optional; errors are reported back to the model.
- A tool only reaches files, network, processes or environment variables if the calling agent's `allow` list grants that capability. Without it, `Result`-returning functions give `Err("permission denied: …")` and others panic.
- Async work a tool starts inherits its capability scope.

## Tools that change things

Put any tool that spends money, deletes data or contacts people in the agent's `approve` list:

```oumua
--- Issues a refund for an order. Amount in cents.
tool function refund(orderId: String, cents: Integer) -> Boolean {
    print("refunding ${cents} for ${orderId}")
    return true
}

ai agent support(message: String) -> String {
    instructions: "Resolve the customer's issue. Refunds need approval."
    tools: [refund]
    approve: [refund]
    maxSteps: 4
}
```

See [Permissions and approval](#/ai/permissions).
