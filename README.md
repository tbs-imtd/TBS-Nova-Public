# Nova

Nova is the Treasury Board of Canada Secretariat's (TBS) bilingual AI assistant platform for
the Government of Canada. This repository publishes the open source application code of
Nova's four components so that other departments, partners and the public can reuse it,
review it and suggest improvements.

| Folder | Component | Based on | Licence |
|---|---|---|---|
| [`nova/`](nova/) | Chat application (web client, API, agents, file handling, classification controls) | [LibreChat](https://github.com/danny-avila/LibreChat) | MIT |
| [`admin/`](admin/) | Administration centre and admin API | LibreChat | MIT |
| [`rag/`](rag/) | Retrieval-augmented generation (RAG) API: document ingestion, embeddings and search | [LibreChat rag_api](https://github.com/danny-avila/rag_api) | MIT |
| [`code-executer/`](code-executer/) | Sandboxed code execution service | [LibreChat Code Interpreter](https://github.com/LibreChat-AI/code-interpreter) | Apache 2.0 |

Each folder keeps its own `LICENSE` (and `NOTICE` where applicable). See [NOTICE.md](NOTICE.md).

## What is and is not in this repository

This repository contains generic, unclassified application code and examples only. It is
produced automatically from TBS's internal repositories by an export that:

- removes deployment pipelines, environment configuration, infrastructure details,
  operational runbooks and internal documentation;
- replaces organization-specific values (hostnames, tenant and resource identifiers, system
  prompts) with neutral placeholders;
- blocks publication if any secret, credential or internal identifier is detected.

As a result, you must supply your own configuration (identity provider, model endpoints,
storage, secrets and system prompts) to run Nova. Start from each component's README and
its example configuration (`.env.example` or `.env.admin.example`; the RAG API documents
its variables in `rag/docs/configuration/environment-variables.md`).

Commit history in this repository starts from the first public export; it does not include
the internal development history.

## Getting started

Each component is independent and has its own README:

- [`nova/README.md`](nova/README.md)
- [`admin/README.md`](admin/README.md)
- [`rag/README.md`](rag/README.md)
- [`code-executer/README.md`](code-executer/README.md)

## Security

Please do **not** report security vulnerabilities through public issues, discussions or
pull requests. Follow [SECURITY.md](SECURITY.md).

## Contributing

Issues and pull requests are welcome. Because this repository is a published copy of the
internal source, accepted changes are applied internally and then appear here in the next
export. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

# Nova (français)

Nova est la plateforme d'assistant d'IA bilingue du Secrétariat du Conseil du Trésor du
Canada (SCT) pour le gouvernement du Canada. Ce dépôt publie le code source ouvert des
quatre composants de Nova afin que d'autres ministères, nos partenaires et le public puissent
le réutiliser, l'examiner et proposer des améliorations.

Ce dépôt ne contient que du code d'application générique et non classifié. Il est produit
automatiquement à partir des dépôts internes du SCT : les pipelines de déploiement, la
configuration des environnements, les détails d'infrastructure, les procédures internes et
les invites système sont retirés ou remplacés par des valeurs neutres, et la publication est
bloquée si un secret ou un identifiant interne est détecté.

Pour signaler une vulnérabilité, consultez [SECURITY.md](SECURITY.md). Ne la signalez pas
dans un enjeu (issue) public.
