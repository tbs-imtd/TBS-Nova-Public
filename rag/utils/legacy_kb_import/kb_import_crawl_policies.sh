# Crawls and imports all available policies
# extract_format: "markdown" (default) or "json"
curl -X POST http://localhost:8000/kb-import \
  -H "Content-Type: application/json" \
  -d '{
        "container_name": "kb-data",
        "path": "policies",
        "extract_format": "markdown",
        "policy_crawler": {
          "base_url": "https://www.tbs-sct.canada.ca/pol/",
          "index_url": "a-z-eng.aspx"
        },
        "export_local_file": {
          "path": "kb-export-files",
          "enabled": "true"
        },
        "azure_blob_upload_enabled": "true"
      }'
