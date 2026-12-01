<p align="center">
  <img src="client/public/assets/novalogo/tbs-nova_logo_horizontal_transparent.png" height="120" alt="Nova">
</p>

<h1 align="center">Nova</h1>

<p align="center">
  <strong>A secure, bilingual AI assistant for the Government of Canada</strong><br>
  Treasury Board of Canada Secretariat (TBS-SCT)
</p>

---

## What is Nova?

Nova is the Treasury Board of Canada Secretariat's self-hosted AI chat platform. It gives public servants a single, privacy-respecting interface to approved AI models, with controls built for the Government of Canada context: bilingual (English/French) UI, document classification handling (up to Protected B), Entra ID authentication, and auditable, on-premises/cloud deployment under TBS control.

Nova is built on the open-source [LibreChat](https://github.com/danny-avila/LibreChat) project and adapted for GC requirements.

## Key capabilities

- **Bilingual by design** — English and French UI, Canada's two official languages, with EN/FR content parity enforced.
- **Document classification** — Upload policy and enforcement aligned to GC classification (Unclassified, Protected A, Protected B).
- **Secure access** — Entra ID (Azure AD) authentication; multi-user with role-based controls.
- **Curated models and agents** — Recommended Terra, Sol, and Luna models plus an agent builder, marketplace, prompts, and memories.
- **Chat / Work modes** — Terra defaults to everyday Chat; Sol defaults to document, spreadsheet, presentation, and code work while users retain model choice.
- **Files & knowledge** — File upload, retrieval-augmented generation (RAG), and source-linked answers.
- **Audit & compliance** — Audit logging and evidence collection mapped to RADIA / ITSG-33 controls.
- **Admin Center** — Enterprise administration for users, models, and configuration.
## Configuration

Nova needs your own configuration to run; none of TBS's environment configuration is
published. Start from:

- [`.env.example`](.env.example) — environment variables. Generate your own values for
  `CREDS_KEY`, `CREDS_IV`, `JWT_SECRET`, `JWT_REFRESH_SECRET` and `MEILI_MASTER_KEY`
  (for example `openssl rand -hex 32`).
- [`librechat.example.yaml`](librechat.example.yaml) — endpoints, models, interface and
  document-classification settings. The sensitivity-label GUIDs in the examples are
  placeholders: replace them with your tenant's Microsoft Purview label IDs.
- The default agent and system prompts in `packages/api/src/agents/novaPrompts.ts` and
  `config/setup-default-agents.js` are placeholders: supply the prompts approved for your
  organization.

The guardrail evaluation service used by TBS's deployment is not part of this
publication; Nova calls it through the HTTP client in `packages/api/src/guardrails/`.

## Development

Nova is a monorepo (API, client, and shared packages). Common workflow:

```bash
npm ci            # install dependencies
npm run frontend  # build the client
npm run backend   # run the API
```

`docker-compose.yml` runs Nova and its dependencies locally. Deployment to your own
infrastructure is up to you; [`helm/`](helm/) contains the upstream LibreChat chart.

## Contributing & support

See the repository-level [CONTRIBUTING.md](../CONTRIBUTING.md) and, for vulnerabilities,
[SECURITY.md](../SECURITY.md).

## License & attribution

Nova is distributed under the terms of the [LICENSE](LICENSE) file (MIT). It is derived from
[LibreChat](https://github.com/danny-avila/LibreChat) by Danny Avila and contributors,
licensed under MIT. See the repository-level [NOTICE.md](../NOTICE.md).
