# Deploying EduTrack backend

The backend ships as a standard Docker container (`Dockerfile`). Nothing in the
code depends on a particular host, so moving between Railway, Render, Fly.io or
any Docker host is a settings change, not a rewrite.

## Architecture

| Piece | Service | Why it is separate from the host |
| --- | --- | --- |
| API | Railway (today) | Swappable: Render, Fly.io, any Docker host |
| Database | Neon PostgreSQL | Independent of the host, so it stays put when the API moves |
| File storage | Cloudflare R2 | Same reason; S3-compatible |
| Email | Resend | Same reason |
| Error monitoring | Sentry | Same reason; configured only by `SENTRY_DSN` |

The Flutter app and web dashboard only know the API base URL. When the API
moves, change that one URL.

## What runs on deploy

| Step | Command |
| --- | --- |
| Build | `docker build .` (the host does this; installs, generates Prisma client, `npm run build`) |
| Migrate + start | container `CMD`: `npx prisma migrate deploy && node dist/main` |
| Health check path | `/` (public, returns a welcome message) |

Without Docker the equivalents are `npm ci && npm run build` and `npm run start:prod`.

## First-time setup on Railway

1. **Database.** Create a Neon project. Copy the **direct** connection string
   (the one *without* `-pooler` in the host name). Prisma migrations take
   advisory locks, which fail through Neon's pooled endpoint.
2. **R2 bucket.** Create a Cloudflare R2 bucket and an API token with read/write
   on it. Endpoint: `https://<account-id>.r2.cloudflarestorage.com`, region `auto`.
3. **Resend.** Verify your sending domain, create an API key.
4. **Railway.** New project, deploy from GitHub repo `Davidon101/Edutrack-Backend`,
   branch `main`. Railway detects the `Dockerfile` automatically.
5. **Variables.** Add every value in the table below to the Railway service.
6. **Networking.** Generate a public domain for the service, set the health check
   path to `/`. Put that domain in `CORS_ORIGINS` only if a web dashboard calls
   the API (native Flutter apps ignore CORS).
7. **Spending.** Set a usage limit and alert in Railway's billing settings.

## Environment variables

Required (the app refuses to start without them):

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | Neon direct connection string, with `sslmode=require` |
| `JWT_SECRET` | 32+ characters, generate with `openssl rand -base64 48` |
| `JWT_REFRESH_SECRET` | A *different* value, same rules |

Recommended:

| Variable | Notes |
| --- | --- |
| `NODE_ENV` | `production` |
| `RESEND_API_KEY`, `MAIL_FROM` | Without both, password-reset emails are not sent |
| `RESET_PASSWORD_URL` | Optional link base in the reset email |
| `STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | Without them imports still work but no error report is saved |
| `SENTRY_DSN` | Enables error reporting (see below); empty means off |
| `CORS_ORIGINS` | Comma-separated origins, only for web clients |
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | Only if you seed the first admin |

Railway sets `PORT` itself; the app reads it.

## Error monitoring (Sentry)

Create a Sentry project of type **Nest.js**, copy its DSN into `SENTRY_DSN`.
Only server errors (HTTP 5xx and unexpected exceptions) are reported. Request
bodies, headers, cookies and IP addresses are never sent, because this API
handles passwords, tokens and pupils' records. Set an alert rule in Sentry so you
are emailed on new errors. Optional `SENTRY_RELEASE` (a commit SHA) groups errors
per deploy.

## Moving to Render (or anywhere else) later

1. Create a Render web service from the same repo, runtime **Docker**.
2. Copy the same environment variables across. `DATABASE_URL` stays the same
   because Neon is independent.
3. Deploy, check `/api/docs` and a login, then point the Flutter app and
   dashboard at the new URL and delete the Railway service.

If the database is ever moved off Neon: `pg_dump` the old database, restore into
the new one, change `DATABASE_URL`.

## Things to know

- **Neon free tier suspends idle databases**, so the first request after a quiet
  period can take a few seconds. Fine for development; for real school use,
  check Neon's current plans.
- **Migrations run on every start.** `migrate deploy` only applies pending
  migrations and is safe to repeat. If two instances start together, Prisma's
  lock makes one wait for the other.
- **Rollbacks:** Prisma does not undo migrations. Take a Neon branch or backup
  before deploying a migration that changes existing data.
