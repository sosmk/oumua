# Secrets and environment variables

```sh
oumua env set my-api GREETING=hello LOG_LEVEL=info
oumua secrets set my-api STRIPE_KEY        # prompts for the value; never put secrets on the command line
oumua apps restart my-api                  # apply changes
```

Read both with `env.get("NAME")` (returns `String?`). Secrets are encrypted at rest (AES-256-GCM) and never shown again after you set them.

Settings: memory (64 MB up to your plan's limit), outbound network (off by default; enables `http.get`/`http.post`), the AI model for `ai task`/`ai agent` (offline mock unless you set one and add the provider key as a secret), and the health-check path.

## In Studio Desktop

Cloud view → your app → **Environment** to edit variables, **Add secret** to store a secret. Secret values are sent once and can't be read back.

## Rules

- Variable names are `UPPER_CASE` letters, digits and `_`.
- Environment variables are visible to collaborators on the app; use secrets for credentials.
- Changes apply on the next deploy or restart.
- Never put secrets in source code, `oumua.toml` or command-line arguments.
