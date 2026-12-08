# Logging

The API uses a small structured JSON logging layer designed for Cloudflare Workers and Pages Functions. Every API request produces an `http.request.completed` record with a request ID, HTTP method, matched route, status, and duration. Responses include the same value in the `x-request-id` header so a user report can be correlated with platform logs. Unhandled errors produce a separate `http.request.unhandled_error` record.

Log records are written to the Workers console as JSON and can be filtered/queried in Cloudflare's deployment logs. No request bodies, cookies, authorization headers, or query strings are recorded.

Set the optional `LOG_LEVEL` environment variable to `debug`, `info` (default), `warn`, or `error`. Configure it as a Pages environment variable or in local `.dev.vars`. Requests with 4xx responses are logged as `warn`, 5xx responses as `error`, and successful requests as `info`.
