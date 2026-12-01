#!/usr/bin/env bash
#
# Manual load/index script for collective agreements (English + French).
#
# Automated alternative: boot the server with AGENTIC_KB_DEPLOY_ON_STARTUP=true
# instead of running agentic_rag_cba_crawl.sh and this script manually. On startup
# the API crawls, indexes, and verifies both agentic knowledge bases (collective
# agreements and TBS policies, EN + FR) before accepting traffic. See README.md.

set -e

BASE_URL="${1:-http://localhost:8000}"
BASE_URL="${BASE_URL%/}" # Strip trailing slash

echo "=== Testing Agentic RAG: ${BASE_URL} Agreements Load ==="

# --- POST /agentic/crawl-export ---
# Runs the knowledgeBase loader (fetches all agreement pages, saved as .md).
# KEYWORD PARAMS:
#   knowledge_base_name: collective-agreements-en | collective-agreements-fr

RAG_LOADER_OPTS=' "chunk_size": 3000, "overlap": 500, "batch_size": 3000 '

echo ""
echo "--- POST /agentic/rag-loader (collective agreements, English) ---"
curl -s -X POST "${BASE_URL}/agentic/rag-loader" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d "{
      \"knowledge_base_name\": \"collective-agreements\",
      \"docs_dir\": \"data-kb/collective-agreements-en\",
      $RAG_LOADER_OPTS
    }"

echo ""
echo "--- POST /agentic/rag-loader (collective agreements, French) ---"
curl -s -X POST "${BASE_URL}/agentic/rag-loader" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d "{
      \"knowledge_base_name\": \"collective-agreements\",
      \"docs_dir\": \"data-kb/collective-agreements-fr\",
      $RAG_LOADER_OPTS
    }"

