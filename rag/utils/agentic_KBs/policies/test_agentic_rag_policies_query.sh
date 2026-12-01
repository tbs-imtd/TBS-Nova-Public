#!/usr/bin/env bash
#
# Test script for Agentic RAG endpoints

set -e

BASE_URL="${1:-http://localhost:8000}"
BASE_URL="${BASE_URL%/}" # Strip trailing slash

echo "=== Testing Agentic RAG: ${BASE_URL} Query TBS Policies ==="

echo ""
echo "--- POST /agentic/rag-query (TBS policies, English) ---"
curl -s -X POST "${BASE_URL}/agentic/rag-query" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d '{
      "knowledge_base_name": "tbs-policies",
      "docs_dir": "data-kb/policies-en",
      "question": "What is the policy on official languages?",
      "k": 5,
      "lm_model": "azure/gpt-5.1"
    }'

echo ""
echo "--- POST /agentic/rag-query (TBS policies, French) ---"
curl -s -X POST "${BASE_URL}/agentic/rag-query" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d '{
      "knowledge_base_name": "tbs-policies",
      "docs_dir": "data-kb/policies-fr",
      "question": "Quelle est la politique sur les langues officielles ?",
      "k": 5,
      "lm_model": "azure/gpt-5.1"
    }'
