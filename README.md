# Linkline

Linkline shortens URLs and shows click analytics. Guests can shorten and copy a link from the homepage. Sign in with email and password or Google to create, copy, and deactivate links in **My Links**, or open **Analytics** to see click counts and visit history.

The frontend uses HTML, CSS, and JavaScript modules in `public/`. FastAPI serves the API under `/api` and short-link redirects from the same origin. PostgreSQL stores users, links, and clicks. Redis caches active links and enforces a limit of 10 creation requests per minute per account.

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

Open [Linkline](http://127.0.0.1:8000/) or the [interactive API docs](http://127.0.0.1:8000/api/docs). FastAPI serves the pages in `public/` locally; there is no frontend build step. To try analytics, create a short link in **My Links**, visit it, and open **Analytics**.

## Google sign-in and password recovery

- Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to enable Google sign-in. Use a Google OAuth **Web application** client and add `http://127.0.0.1:8000/auth/google/callback` as an authorized redirect URI. Google sign-in works on the public origin (`FRONTEND_PUBLIC_URL`) and on any origin in `FRONTEND_ORIGINS`, as long as that origin's `/auth/google/callback` URL is registered with Google.
- To connect a Google identity to an existing Linkline account, confirm that account's password. A Google-connected user can choose **Set or change password** in **My Links** to enable password sign-in.
- Set `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM_EMAIL` to enable **Forgot password?**. Supply `SMTP_USERNAME` and `SMTP_PASSWORD` when your relay requires authentication. Use `SMTP_SECURITY=starttls` for STARTTLS, `tls` for implicit TLS, or `none` for an unencrypted local test relay. Reset links expire after 30 minutes and can be used once.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Health check |
| POST | `/api/auth/register` | Create an email and password account |
| POST | `/api/auth/login` | Sign in and receive a bearer token |
| GET | `/api/auth/me` | Get the signed-in user |
| POST | `/api/auth/password/forgot` | Request a password reset link |
| POST | `/api/auth/password/reset` | Reset a password |
| POST | `/api/links/guest` | Create a short link without signing in |
| POST | `/api/links/` | Create a short link |
| GET | `/api/links/` | List the signed-in user's links |
| GET | `/api/links/{id}/stats` | Get click analytics for a link you own |
| PATCH | `/api/links/{id}/deactivate` | Deactivate a link you own |
| GET | `/{code}` | Redirect to the destination with HTTP 302 |

The interactive API docs also list the Google sign-in and account-linking endpoints. Link management requires a bearer token. Guest creation accepts five attempts per IP per minute and returns HTTP 503 if Redis is unavailable. Rate-limited requests return HTTP 429 with a `Retry-After` header. Public redirects fall back to PostgreSQL if Redis is unavailable. Click analytics are recorded for account-owned links.

## Deploy on Vercel

One Vercel project serves everything. Vercel's CDN serves `public/` and the app pages listed in [vercel.json](vercel.json); every other path, including `/api/...` and short codes, goes to the FastAPI app in `app/main.py`. GitHub Actions still tests pull requests and pushes to `main`.

1. Import the repository in Vercel. Keep the root directory as the repository root; Vercel detects FastAPI and Python 3.13 (from `.python-version`). The function runs in `cle1`, next to the Neon database in `us-east-2`.
2. Add environment variables for Production and Preview:
   - `DATABASE_URL`: Neon's **pooled** connection string (host contains `-pooler`). The app opens one connection per request on Vercel.
   - `REDIS_URL`: the Upstash `rediss://` URL.
   - `SECRET_KEY` (same value as before, so existing sessions and links stay valid), `ALGORITHM=HS256`, `ACCESS_TOKEN_EXPIRE_MINUTES=60`.
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
   - Leave `FRONTEND_PUBLIC_URL` unset to use the project's production domain, or set it to a custom domain. The guest quota reads `x-vercel-forwarded-for` automatically.
3. In Google Cloud Console, open the OAuth client and add `https://<production-domain>/auth/google/callback` as an authorized redirect URI. If the OAuth consent screen is in **Testing**, only listed test users can sign in: publish it to **In production** (the `openid email` scopes need no verification).
4. Deploy, then test guest shortening, copy, redirects, email sign-in, Google sign-in (new user, linking an existing account, and **Set or change password**), and analytics on the production domain.

Google sign-in on a preview deployment is opt-in: add the preview's stable branch URL (`https://<project>-git-<branch>-<team>.vercel.app`) to `FRONTEND_ORIGINS` for that branch and register its `/auth/google/callback` URL with Google. Other previews ask you to continue on the production domain. Preview deployments use Vercel Authentication by default. Changes to environment variables apply on the next deployment.

Click tracking runs inside the redirect request, because Vercel may stop work scheduled after a response. Password reset email still sends after the response; verify outgoing mail on Vercel before relying on it.

## Short links on Render

Links created before the move use the Render hostname. [render.yaml](render.yaml) keeps the Render API service deployed from `main` so those links keep redirecting; it shares the Neon database with Vercel. Keep `GUEST_TRUST_RENDER_CLIENT_IP=true` there. Retire the old Render static site, and set `FRONTEND_PUBLIC_URL` on Render to the Vercel domain.
