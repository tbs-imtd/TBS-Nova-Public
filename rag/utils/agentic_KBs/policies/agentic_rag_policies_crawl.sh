#!/usr/bin/env bash
#
# Manual crawl script for TBS policies (English + French).
#
# Automated alternative: boot the server with AGENTIC_KB_DEPLOY_ON_STARTUP=true
# instead of running this script and agentic_rag_policies_load.sh manually. On
# startup the API crawls, indexes, and verifies both agentic knowledge bases
# (collective agreements and TBS policies, EN + FR) before accepting traffic.
# See README.md.

set -e

BASE_URL="${1:-http://localhost:8000}"
BASE_URL="${BASE_URL%/}" # Strip trailing slash

echo "=== Testing Agentic RAG: ${BASE_URL} Policies Load ==="

# --- POST /agentic/crawl-export ---
# Runs the knowledgeBase loader (fetches all agreement pages, saved as .md).
# KEYWORD PARAMS:
#   knowledge_base_name: tbs-policies-en | tbs-policies-fr

echo ""
echo "--- POST /agentic/crawl-export for TBS Policies (English) ---"
curl -s -X POST "${BASE_URL}/agentic/crawl-export" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d '{
      "knowledge_base_name": "tbs-policies",
      "crawler_definition": {
        "description": "TBS Policies (English)",
        "index_url": "https://www.tbs-sct.canada.ca/pol/hierarch-eng.aspx"
      },
      "output": {
        "overwrite": true,
        "storage": {
          "enabled": false,
          "container_name": "kb-data",
          "container_path": "policies-en"
        },
        "files": {
          "enabled": true,
          "local_path": "data-kb/policies-en"
        }
      }
    }'

echo ""
echo "--- POST /agentic/crawl-export for TBS Policies (French) ---"
curl -s -X POST "${BASE_URL}/agentic/crawl-export" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d '{
      "knowledge_base_name": "tbs-policies",
      "crawler_definition": {
        "description": "Politiques du SCT (français)",
        "index_url": "https://www.tbs-sct.canada.ca/pol/hierarch-fra.aspx"
      },
      "output": {
        "overwrite": true,
        "storage": {
          "enabled": false,
          "container_name": "kb-data",
          "container_path": "policies-fr"
        },
        "files": {
          "enabled": true,
          "local_path": "data-kb/policies-fr"
        }
      }
    }'
