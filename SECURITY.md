# Security policy / Politique de sécurité

## Reporting a vulnerability

Please report suspected security vulnerabilities **privately** through GitHub's
[private vulnerability reporting](../../security/advisories/new) ("Report a vulnerability"
on this repository's **Security** tab).

Do **not** open a public issue, discussion or pull request for a security problem, and do
not include exploit details in public channels.

Please include, where possible:

- the affected component (`nova/`, `admin/`, `rag/` or `code-executer/`) and file or endpoint;
- a description of the issue and its potential impact;
- steps to reproduce or a proof of concept;
- any suggested fix or mitigation.

## What to expect

The Treasury Board of Canada Secretariat (TBS) Nova team and TBS IT Security aim to:

1. acknowledge your report within **5 business days**;
2. assess and prioritize it by severity (CVSS) and impact on deployed services;
3. keep you informed of progress, and agree on a disclosure date with you;
4. credit you in the security advisory, if you wish.

Fixes are prioritized by severity; critical and high-severity issues are addressed first.

## Scope

In scope: the code in this repository. Out of scope: TBS production systems and data,
social engineering, denial-of-service testing and findings in third-party dependencies
that are already publicly known (please report those upstream). Do not access, modify or
retain data that is not yours, and do not test against any Government of Canada service.

## Supported versions

Only the latest export on the `main` branch is supported.

---

## Signaler une vulnérabilité

Veuillez signaler toute vulnérabilité **en privé** au moyen de la fonction de
[signalement privé des vulnérabilités](../../security/advisories/new) de GitHub (onglet
**Security**, « Report a vulnerability »). N'ouvrez pas d'enjeu (issue), de discussion ou de
demande de tirage (pull request) publique pour un problème de sécurité.

L'équipe Nova du SCT et la Sécurité des TI du SCT visent à accuser réception de votre
signalement dans un délai de **5 jours ouvrables**, à l'évaluer selon sa gravité et à
convenir avec vous d'une date de divulgation.
