# TBS Nova Admin

Standalone admin center and admin API for Nova.

This repository was extracted from the Nova LibreChat fork so custom administration
features can evolve outside the main chat application and reduce upstream merge
conflicts. It keeps Nova's existing admin functionality and data model, but runs in
its own container with its own Express API entrypoint.

## What Runs Here

- Admin web UI from Nova's `AdminCenter`.
- Admin API under `/api/admin/*`.
- OIDC/SAML admin login routes, including Entra ID OpenID Connect.
- Admin-only local login at `/api/admin/login/local`; public registration is not mounted.
- Shared Nova packages and models needed by the admin API.

The default backend script starts `api/server/adminIndex.js`, which mounts only the
admin/auth/config routes and the small set of shared read APIs needed by the admin UI.

## Entra ID / OIDC

Use the same OIDC environment model as Nova. For local development, register this
admin app's redirect URI separately from the chat app:

```text
http://localhost:3081/api/admin/oauth/openid/callback
```

For production, configure the redirect URI with the deployed admin host:

```text
https://<admin-host>/api/admin/oauth/openid/callback
```

Required settings are the same names used by Nova, including:

- `ALLOW_SOCIAL_LOGIN=true`
- `OPENID_CLIENT_ID`
- `OPENID_CLIENT_SECRET` when not using PKCE
- `OPENID_ISSUER`
- `OPENID_SCOPE`
- `OPENID_SESSION_SECRET`
- `OPENID_ADMIN_ROLE` and related role/group settings used by the current Nova deployment
- `DOMAIN_SERVER` set to this admin API origin
- `DOMAIN_CLIENT` set to this admin UI origin
- `ADMIN_PANEL_URL` set to this admin UI origin for admin OAuth redirects

## Development

The admin app can run locally with npm. Use Docker for shared dependencies such as
MongoDB, Meilisearch, RAG services, or other Nova infrastructure if needed, but run
this admin repo itself with npm.

### Option 1: simple local npm run

This mode builds the admin UI once and serves it from the admin API on one port.

```powershell
npm ci
copy .env.admin.example .env
npm run dev:prep
npm run frontend
npm run backend:dev
```

Open `http://localhost:3081/d/admin/overview`.

### Option 2: local npm with Vite HMR

Use this while actively changing the admin UI. It avoids Nova's normal frontend
port (`3090`) by running the admin frontend on `3091`.

Terminal 1, admin API:

```powershell
copy .env.admin.example .env
npm run dev:prep
$env:PORT = "3081"
$env:DOMAIN_SERVER = "http://localhost:3081"
$env:DOMAIN_CLIENT = "http://localhost:3091"
$env:ADMIN_PANEL_URL = "http://localhost:3091"
npm run backend:dev
```

Terminal 2, admin frontend:

```powershell
$env:PORT = "3091"
$env:BACKEND_PORT = "3081"
npm run frontend:dev
```

Open `http://localhost:3091/d/admin/overview`.

For Entra ID/OIDC local testing in HMR mode, keep the Entra redirect URI pointed at
the backend callback:

```text
http://localhost:3081/api/admin/oauth/openid/callback
```

The backend then redirects back to `ADMIN_PANEL_URL`, which should be
`http://localhost:3091` in HMR mode.

Run `npm run dev:prep` again after `npm ci`, after pulling package changes, or after
editing `packages/data-provider`, `packages/data-schemas`, or `packages/api`.

The admin API expects access to the same MongoDB and supporting services as Nova.
For local development, use the same values Nova uses for `MONGO_URI`, `JWT_SECRET`,
`JWT_REFRESH_SECRET`, `CREDS_KEY`, and `CREDS_IV`.

## Docker

```bash
docker compose up --build
```

The included Dockerfile builds the client and starts `npm run backend`, which maps to
the standalone admin API entrypoint. Docker Compose uses `NOVA_DOCKER_API_BASE_URL`
to reach Nova on the host while native npm development uses `NOVA_API_BASE_URL`.
