# DEBUG specific policy by URL
# extract_format: "markdown" (default) or "json"
curl -X POST http://localhost:8000/kb-import \
  -H "Content-Type: application/json" \
  -d '{
        "container_name": "kb-data",
        "path": "policies",
        "extract_format": "json",
        "policy_urls": [
          "https://www.tbs-sct.canada.ca/pol/doc-eng.aspx?id=13697&section=html"
        ],
        "export_local_file": {
          "path": "kb-export-files",
          "enabled": "true"
        },
        "azure_blob_upload_enabled": "false"
      }'
