# Deployments

## Deploy an app

```sh
oumua login
oumua apps create my-api          # or: oumua deploy my-api --create
oumua deploy my-api
```

Or in the dashboard: **New app** → choose a Studio project → **Deploy**.

Every deployment:

1. installs packages from `oumua.lock` (integrity-checked),
2. compiles and starts the program in a new isolated process,
3. calls `GET <health path>` (default `/`) and requires a status below 500 within 5 seconds,
4. only then switches traffic to the new release and stops the old one.

If any step fails, the deployment is marked **failed**, its log says why, and the previous release keeps serving. A release that crashes is restarted automatically with backoff (up to 5 times in 10 minutes).

Your app is served at `/apps/<name>/` on the platform (operators can also give each app its own hostname). Apps served on the platform's own origin run in a sandboxed document: they can't set cookies or read the platform session.

From **Studio Desktop**: open the **Cloud** view, choose an app name and press **Deploy this project**. The files on your disk are uploaded; packages are installed on the server from `oumua.lock`.

## Rollbacks and history

```sh
oumua apps releases my-api       # every release with its status
oumua rollback my-api            # back to the previous live release
oumua rollback my-api v3         # or a specific one
```

Only releases that ran successfully can be rolled back to. A rollback is itself a new, health-checked release.

## Release states

| State | Meaning |
|---|---|
| `building` | Installing packages and compiling |
| `starting` | Started; waiting for the health check |
| `live` | Serving traffic |
| `superseded` | Was live; replaced by a newer release |
| `failed` | Didn't build, start or pass the health check; it never served traffic |

The dashboard never shows a release as live unless its process passed the health check.

## Custom domains

Add a hostname in **Settings → Custom domains**, create the TXT record it shows (`_oumua-verify.<host>`) and a CNAME to the address your operator provides, then **Check DNS**. TLS for custom domains is terminated by the operator's reverse proxy.

## Alerts

If a deployment fails or an app is stopped after repeated crashes, the app's owner (or an organization's owners and admins) get an email, unless they turned off **Cloud alerts** in Account → Notifications.
