#!/usr/bin/env bash
#
# Manual crawl script for collective agreements (English + French).
#
# Automated alternative: boot the server with AGENTIC_KB_DEPLOY_ON_STARTUP=true
# instead of running this script and agentic_rag_cba_load.sh manually. On startup
# the API crawls, indexes, and verifies both agentic knowledge bases (collective
# agreements and TBS policies, EN + FR) before accepting traffic. See README.md.

set -e

BASE_URL="${1:-http://localhost:8000}"
BASE_URL="${BASE_URL%/}" # Strip trailing slash

echo "=== Testing Agentic RAG: ${BASE_URL} Agreements Load ==="

# --- POST /agentic/crawl-export ---
# Runs the knowledgeBase loader (fetches all agreement pages, saved as .md).
# KEYWORDPARAMS:
#   knowledge_base_name: collective-agreements | tbs-policies

echo ""
echo "--- POST /agentic/crawl-export for Collective Agreements (English) ---"
curl -s -X POST "${BASE_URL}/agentic/crawl-export" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d '{
      "knowledge_base_name": "collective-agreements",
      "crawler_definition": {
        "description": "Collective Agreements (English)",
        "index_url": "https://www.canada.ca/en/treasury-board-secretariat/topics/pay/collective-agreements.html"
      },
      "output": {
        "overwrite": true,
        "storage": {
          "enabled": false,
          "container_name": "kb-data",
          "container_path": "collective-agreements-en"
        },
        "files": {
          "enabled": true,
          "local_path": "data-kb/collective-agreements-en"
        }
      }
    }'

echo ""
echo "--- POST /agentic/crawl-export for Collective Agreements (French) ---"
curl -s -X POST "${BASE_URL}/agentic/crawl-export" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d '{
      "knowledge_base_name": "collective-agreements",
      "crawler_definition": {
        "description": "Conventions collectives (français)",
        "index_url": "https://www.canada.ca/fr/secretariat-conseil-tresor/sujets/remuneration/conventions-collectives.html"
      },
      "output": {
        "overwrite": true,
        "storage": {
          "enabled": false,
          "container_name": "kb-data",
          "container_path": "collective-agreements-fr"
        },
        "files": {
          "enabled": true,
          "local_path": "data-kb/collective-agreements-fr"
        }
      }
    }'

