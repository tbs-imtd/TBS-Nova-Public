#!/usr/bin/env bash
#
# Test script for Agentic RAG endpoints

set -e

BASE_URL="${1:-http://localhost:8000}"
BASE_URL="${BASE_URL%/}" # Strip trailing slash

echo "=== Testing Agentic RAG: ${BASE_URL} Query Collective Agreements ==="

echo ""
echo "--- POST /agentic/rag-query (collective agreements, English) ---"
curl -s -X POST "${BASE_URL}/agentic/rag-query" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d '{
      "knowledge_base_name": "collective-agreements",
      "docs_dir": "data-kb/collective-agreements-en",
      "question": "What is the current annual pay for an IT-03 step 3?",
      "k": 10,
      "lm_model": "azure/gpt-5.1"
    }' &


echo ""
echo "--- POST /agentic/rag-query (collective agreements, French) ---"
curl -s -X POST "${BASE_URL}/agentic/rag-query" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -w "\nHTTP status: %{http_code}\n" \
  -d '{
      "knowledge_base_name": "collective-agreements",
      "docs_dir": "data-kb/collective-agreements-fr",
      "question": "Quel est le salaire annuel actuel pour un IT-03 échelon 3 ?",
      "k": 10,
      "lm_model": "azure/gpt-5.1"
    }' &

  echo "Waiting for all requests to complete..."

echo "Launched all requests..."
