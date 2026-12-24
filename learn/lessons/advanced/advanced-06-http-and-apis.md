# Calling HTTP APIs
<!-- lesson: {"id": "advanced-06-http-and-apis", "title": "Calling HTTP APIs", "level": "advanced", "order": 6, "minutes": 30, "tags": ["http", "json"], "related": ["advanced-05-ai-testing-and-limits", "advanced-07-cloud-apps"], "docs": ["advanced/http", "advanced/json"], "ai": false} -->

Real programs talk to web services. `http.get` and `http.post` return the response body as a `Result`; JSON decoding turns it into typed data.

## Objectives

- Make HTTP requests and handle failures
- Decode JSON responses into classes
- Know where network access is allowed

## Prerequisites

- [Working with JSON data](#/intermediate-08-json)
- [Async and tasks](#/advanced-02-async-tasks)

## Steps

### 1. A request

```oumua
async function status(url: String) -> String {
    let res = await http.get(url)
    return match res {
        Ok(body) => "ok: ${body.length()} bytes",
        Err(e) => "failed: ${e}",
    }
}
```

Non-2xx responses and network failures come back as `Err`.

### 2. Typed responses

Combine the request with `json.decode` and `?`:

```oumua
class Weather {
    let city: String
    let tempC: Float
}
async function weather(url: String) -> Result<Weather, String> {
    let body = (await http.get(url))?
    return json.decode<Weather>(body)
}
```

### 3. Separate fetching from parsing

Keep the parsing in a plain function that takes the body text. You can test it without a network, and the program below runs anywhere — including the Playground, which has no network access.

### 4. Permissions

The CLI allows network access unless you pass `--deny-net` or set `[permissions] net = false`. AI tools need `allow: ["net"]`. Cloud apps need **Outbound network** switched on. Without permission you get `Err("permission denied: net")`.

## The complete program

```oumua
class Forecast {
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

let sampleBody = "{\"city\": \"Lisbon\", \"days\": [{\"day\": \"Mon\", \"highC\": 27.5, \"rainChance\": 10}, {\"day\": \"Tue\", \"highC\": 19.0, \"rainChance\": 80}]}"
match parseWeather(sampleBody) {
    Ok(w) => {
        print("Forecast for ${w.city}:")
        for d in w.days { print("  ${d.day}: ${d.highC}°C, ${d.rainChance}% rain — ${advice(d)}") }
    },
    Err(e) => print("bad response: ${e}"),
}
print(parseWeather("{\"city\": \"Oslo\"}"))
```

## Expected output

```text
Forecast for Lisbon:
  Mon: 27.5°C, 10% rain — wear sunscreen
  Tue: 19.0°C, 80% rain — take an umbrella
Err("$: missing field 'days' of WeatherResponse")
```

## Common mistakes

- Assuming a request always succeeds — handle `Err`.
- Decoding into a class with the wrong field names or types; read the validation message.
- Calling `http.get` in the Playground and expecting network access.

## Exercises

1. Write `averageHigh(w: WeatherResponse) -> Float`.
2. Write an async function `fetchText(url)` that returns the body or the string `"offline"` on any error.

## Solutions

### Exercise 1

```oumua
class Forecast {
    let highC: Float
}
class WeatherResponse {
    let days: List<Forecast>
}
function averageHigh(w: WeatherResponse) -> Float {
    if w.days.isEmpty() { return 0.0 }
    return w.days.reduce(0.0, fn(s, d) => s + d.highC) / w.days.length().toFloat()
}
print(averageHigh(WeatherResponse([Forecast(20.0), Forecast(24.0)])))
```

Output:

```text
22.0
```

### Exercise 2

```oumua
async function fetchText(url: String) -> String {
    return (await http.get(url)).unwrapOr("offline")
}
print("defined")
```

Output:

```text
defined
```

## Learn more

- [HTTP](/docs/#/advanced/http)
- [JSON](/docs/#/advanced/json)

## Related tutorials

- [advanced-05-ai-testing-and-limits](#/advanced-05-ai-testing-and-limits)
- [advanced-07-cloud-apps](#/advanced-07-cloud-apps)
