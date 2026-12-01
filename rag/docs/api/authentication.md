# Authentication

The API uses optional JWT Bearer token authentication. When enabled, all routes except `/health`, `/docs`, and `/openapi.json` require a valid token.

![Authentication flow](../diagrams/auth-flow.png)

> Editable source: [`auth-flow.drawio`](../diagrams/auth-flow.drawio)

## Configuration

| Variable | Required | Description |
|----------|----------|-------------|
| `JWT_SECRET` | No | HS256 secret for token verification. If unset, auth is bypassed (with a warning log). |

The API only **verifies** tokens — it does not issue them. Tokens are expected to be signed elsewhere (e.g. by LibreChat) using the same `JWT_SECRET`.

## Request flow

1. **Public paths** — `/health`, `/docs`, `/openapi.json` pass through without authentication.
2. **No secret configured** — If `JWT_SECRET` is not set, all requests are allowed (logged as a warning).
3. **Token required** — When `JWT_SECRET` is set:
   - Client must send `Authorization: Bearer <token>` header
   - Token is decoded with HS256 algorithm
   - Expiration (`exp` claim) is checked against current UTC time
   - Valid payload is stored in `request.state.user`

## Token format

```
Authorization: Bearer <Token>...
```

Expected JWT claims:
- `exp` — expiration timestamp (checked if present)
- Additional claims are passed through in `request.state.user`

## Error responses

| Status | Condition | Response body |
|--------|-----------|---------------|
| `401` | Missing or malformed `Authorization` header | `{"detail": "Missing or invalid Authorization header"}` |
| `401` | Expired token | `{"detail": "Token has expired"}` |
| `401` | Invalid signature or decode error | `{"detail": "Invalid token: ..."}` |

## Implementation

Authentication is implemented in `app/middleware.py` as a Starlette middleware function (`security_middleware`) registered in `main.py`.

```python
# Public paths bypass auth
if request.url.path in {"/docs", "/openapi.json", "/health"}:
    return await call_next(request)

# No secret = open access
jwt_secret = os.getenv("JWT_SECRET")
if not jwt_secret:
    return await call_next(request)

# Verify Bearer token
payload = jwt.decode(token, jwt_secret, algorithms=["HS256"])
request.state.user = payload
```

## LibreChat integration

When integrating with LibreChat:

1. Set the same `JWT_SECRET` in both LibreChat and the RAG API
2. LibreChat signs JWTs for its users; the RAG API verifies them
3. Use `RAG_OPENAI_API_KEY` instead of `OPENAI_API_KEY` to avoid conflicts with LibreChat's OpenAI configuration

See [LibreChat integration](../integration/librechat.md) for proxy and compose configuration.

## Security considerations

- **No token issuance** — This API does not expose login or token generation endpoints
- **HS256 only** — Only symmetric HS256 verification is supported
- **Fail-open without secret** — When `JWT_SECRET` is unset, the API is fully open; always set this in production
- **No role-based access** — Token payload is stored but not used for authorization decisions beyond authentication
