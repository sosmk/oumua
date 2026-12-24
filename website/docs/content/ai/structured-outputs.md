# Structured outputs

The output type of an AI declaration is a contract. The runtime turns it into a JSON Schema for the model and validates the response with the same decoder as `json.decode<T>`.

```oumua
class Step {
    let title: String
    let minutes: Integer
}

class Recipe {
    let name: String
    let servings: Integer
    let steps: List<Step>
    let vegetarian: Boolean
    let notes: String?
}

ai task planRecipe(ingredients: List<String>) -> Recipe {
    instructions: "Suggest one recipe using only: ${ingredients}"
    retries: 2
}

match await planRecipe(["eggs", "spinach", "feta"]) {
    Ok(r) => print("${r.name}: ${r.steps.length()} steps"),
    Err(e) => print(e.kind),
}
```

## What validation guarantees

- Every non-optional field is present with the right type.
- Optional fields may be missing or `null` (they become `None`).
- Integers are whole numbers; floats accept integers.
- Nested classes, lists and maps are validated recursively.

When validation fails, the runtime sends the model the exact problem (for example `$.steps[1].minutes: expected Integer, found string`) and asks again, up to `retries` times. If it still doesn't fit, the result is `Err` with kind `invalid_output`.

## Primitive outputs

`-> String`, `-> Integer`, `-> Boolean` and `-> List<String>` work too. The runtime wraps them as `{"value": …}` for the model and unwraps the result.

## Validating semantics

Types check shape, not meaning. Check business rules yourself:

```oumua
class Score {
    let value: Integer
}

ai task rate(text: String) -> Score {
    instructions: "Rate the clarity of this text from 1 to 5: ${text}"
}

async function clarity(text: String) -> Result<Integer, String> {
    let r = await rate(text)
    match r {
        Ok(s) => {
            if s.value < 1 || s.value > 5 { return Err("score out of range: ${s.value}") }
            return Ok(s.value)
        },
        Err(e) => { return Err(e.message) },
    }
}
```
