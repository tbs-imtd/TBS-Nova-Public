# Crawls and imports all available collective agreements
# extract_format: "markdown" (default) or "json"
curl -X POST http://localhost:8000/kb-import \
  -H "Content-Type: application/json" \
  -d '{
        "container_name": "kb-data",
        "path": "collective_agreements",
        "extract_format": "markdown",
        "crawler_definition": {
          "name": "Collective Agreements / Convention collective",
          "base_url": "https://www.canada.ca/en/treasury-board-secretariat/topics/pay/collective-agreements.html",
          "document_selector": "Find a collective agreement",
          "doc_section_selector": "Table of contents"
        },
        "export_local_file": {
          "path": "kb-export-files",
          "enabled": "true"
        },
        "azure_blob_upload_enabled": "true"
      }'
