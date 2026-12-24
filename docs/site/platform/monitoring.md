# Monitoring

```sh
oumua apps releases my-api
oumua rollback my-api            # previous live release (or: oumua rollback my-api v3)
oumua logs my-api --follow
oumua cloud status
```

The dashboard shows per-minute requests, errors, response time and memory, the build log of every release, and live logs (stdout, stderr, requests, system events, workflows).

## Metrics

Per minute, for each app: requests, errors (status 500 or above, or a crash), average and slowest response time, and memory. The dashboard charts the last hour and day.

## Logs

Log streams: `stdout` (`print`), `stderr` (`log.*`), `request` (method, path, status, duration), `system` (starts, stops, crashes, health checks) and `workflow`. `oumua logs <app> --follow` streams them.

## Alerts

Failed deployments and apps stopped after repeated crashes trigger an email to the app owner (see [Deployments](#/platform/deployments)). Server operators can also watch `/api/health` and the admin dashboard.
