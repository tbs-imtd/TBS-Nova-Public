#!/usr/bin/env bash
#
# Manual load/index script for TBS policies (English + French).
#
# Automated alternative: boot the server with AGENTIC_KB_DEPLOY_ON_STARTUP=true
# instead of running agentic_rag_policies_crawl.sh and this script manually. On
# startup the API crawls, indexes, and verifies both agentic knowledge bases
# (collective agreements and TBS policies, EN + FR) before accepting traffic.
# See README.md.

set -e

BASE_URL="${1:-http://localhost:8000}"
BASE_URL="${BASE_URL%/}" # Strip trailing slash

echo "=== Testing Agentic RAG: ${BASE_URL} Policies Load ==="

# --- POST /agentic/crawl-export ---
# Runs the knowledgeBase loader (fetches all agreement pages, saved as .md).
# KEYWORDPARAMS:
#   knowledge_base_name: collective-agreements | tbs-policies

RAG_LOADER_OPTS=' "chunk_size": 2000, "overlap": 200, "batch_size": 5000 '

echo ""
echo "--- POST /agentic/rag-loader (TBS policies, English) ---"
curl -s -X POST "${BASE_URL}/agentic/rag-loader" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d "{
      \"knowledge_base_name\": \"tbs-policies\",
      \"docs_dir\": \"data-kb/policies-en\",
      $RAG_LOADER_OPTS
    }"

echo ""
echo "--- POST /agentic/rag-loader (TBS policies, French) ---"
curl -s -X POST "${BASE_URL}/agentic/rag-loader" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d "{
      \"knowledge_base_name\": \"tbs-policies\",
      \"docs_dir\": \"data-kb/policies-fr\",
      $RAG_LOADER_OPTS
    }"
