# Linkline

Linkline shortens URLs and shows click analytics. Guests can shorten and copy a link from the homepage. Sign in with email and password or Google to create, copy, and deactivate links in **My Links**, or open **Analytics** to see click counts and visit history.

The frontend uses HTML, CSS, and JavaScript modules. FastAPI serves the API and public redirects. PostgreSQL stores users, links, and clicks. Redis caches active links and enforces a limit of 10 creation requests per minute per account.

## Run locally

Install Python 3.13 and have PostgreSQL and Redis available. Create a PostgreSQL database before starting the API. From the repository root, set up the backend in PowerShell.

```powershell
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

On macOS or Linux, use `venv/bin/python` in place of `.\venv\Scripts\python.exe` and `cp .env.example .env` to create the environment file.

Set `DATABASE_URL` and `REDIS_URL` in `.env`. Use a random value for `SECRET_KEY`, for example one generated with `python -c "import secrets; print(secrets.token_urlsafe(32))"`. FastAPI creates the tables at startup.

```powershell
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Start the frontend from the repository root in a second terminal.

```powershell
python frontend/serve.py
```

Open [Linkline](http://127.0.0.1:5173/) or the [interactive API docs](http://127.0.0.1:8000/docs). To try analytics, create a short link in **My Links**, visit it, and open **Analytics**.

## Google sign-in and password recovery

- Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to enable Google sign-in. Use a Google OAuth **Web application** client and add `http://127.0.0.1:5173/auth/google/callback` as an authorized redirect URI. Open Linkline on the origin configured in `FRONTEND_PUBLIC_URL`.
- To connect a Google identity to an existing Linkline account, confirm that account's password. A Google-connected user can choose **Set or change password** in **My Links** to enable password sign-in.
- Set `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM_EMAIL` to enable **Forgot password?**. Supply `SMTP_USERNAME` and `SMTP_PASSWORD` when your relay requires authentication. Use `SMTP_SECURITY=starttls` for STARTTLS, `tls` for implicit TLS, or `none` for an unencrypted local test relay. Reset links expire after 30 minutes and can be used once.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Health check |
| POST | `/auth/register` | Create an email and password account |
| POST | `/auth/login` | Sign in and receive a bearer token |
| GET | `/auth/me` | Get the signed-in user |
| POST | `/auth/password/forgot` | Request a password reset link |
| POST | `/auth/password/reset` | Reset a password |
| POST | `/links/guest` | Create a short link without signing in |
| POST | `/links/` | Create a short link |
| GET | `/links/` | List the signed-in user's links |
| GET | `/links/{id}/stats` | Get click analytics for a link you own |
| PATCH | `/links/{id}/deactivate` | Deactivate a link you own |
| GET | `/{code}` | Redirect to the destination with HTTP 302 |

The interactive API docs also list the Google sign-in and account-linking endpoints. Link management requires a bearer token. Guest creation accepts five attempts per IP per minute and returns HTTP 503 if Redis is unavailable. Rate-limited requests return HTTP 429 with a `Retry-After` header. Public redirects fall back to PostgreSQL if Redis is unavailable. Click analytics are recorded for account-owned links.

## Deploy on Render

GitHub Actions tests pull requests and pushes to `main` against disposable PostgreSQL and Redis instances and runs a browser smoke test. For the first guest rollout, deploy the API before the homepage.

1. Give Render access to the private repository. On an existing database, apply [the guest link migration](migrations/001_guest_links.sql) to the confirmed production Neon database before deploying the new API. The migration allows an empty owner while retaining existing links. Render Free requires running this step separately. A new database takes its schema from the app on startup.
2. Reuse the existing API web service to keep the public short-link hostname. Link it to `main` from the repository root. Use `pip install -r requirements.txt` as the build command, `uvicorn app.main:app --host 0.0.0.0 --port $PORT` as the start command, and `/health` as the health check. Keep the Neon and Upstash credentials in Render. Set `GUEST_TRUST_RENDER_CLIENT_IP=true` on the public Render API and verify guest creation and redirects before deploying the homepage.
3. Create a Static Site linked to `main`. Set the root directory to `frontend`, the build command to `node build.mjs`, and the publish directory to `dist`. Set `LINKLINE_API_URL` to the existing API's HTTPS origin and add a rewrite from `/*` to `/index.html`. Only the public API origin is written into the browser build.
4. Set `FRONTEND_PUBLIC_URL` to the deployed frontend origin and include it in `FRONTEND_ORIGINS` as a JSON array. If Google sign-in is enabled, register that origin's `/auth/google/callback` URL with Google. Render Free blocks common SMTP ports, so Gmail SMTP requires another hosting or email delivery option.
5. Test guest shortening, copy, redirects, and sign-in from the published site. Enable **After CI Checks Pass** for both services after the first rollout. If guest creation needs to pause, set `GUEST_LINKS_ENABLED=false`. Keep a guest-aware API deployed so existing guest links can keep redirecting without analytics.
