# Local models

The RAG API uses three open models that are **not** included in this repository (they are
large, and each has its own licence). Download them into the paths the service expects
before building the `Dockerfile` image or running locally.

| Path | Model | Licence |
|---|---|---|
| `embedding_models/all-MiniLM-L6-v2/` | [sentence-transformers/all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) | Apache 2.0 |
| `models/nlp/_spacy_pkgs/en_core_web_lg/` | [spaCy en_core_web_lg 3.8.0](https://github.com/explosion/spacy-models/releases/tag/en_core_web_lg-3.8.0) | MIT |
| `models/nlp/_spacy_pkgs/fr_core_news_lg/` | [spaCy fr_core_news_lg 3.8.0](https://github.com/explosion/spacy-models/releases/tag/fr_core_news_lg-3.8.0) | LGPL-LR |

From the `rag/` folder:

```bash
# Embedding model used when EMBEDDINGS_PROVIDER=huggingface
pip install "huggingface_hub>=0.23"
python -c "from huggingface_hub import snapshot_download; snapshot_download('sentence-transformers/all-MiniLM-L6-v2', local_dir='embedding_models/all-MiniLM-L6-v2')"

# spaCy models used by Presidio for English and French PII detection
pip install --no-deps --target models/nlp/_spacy_pkgs \
  https://github.com/explosion/spacy-models/releases/download/en_core_web_lg-3.8.0/en_core_web_lg-3.8.0-py3-none-any.whl \
  https://github.com/explosion/spacy-models/releases/download/fr_core_news_lg-3.8.0/fr_core_news_lg-3.8.0-py3-none-any.whl
```

The spaCy paths can be overridden with `PRESIDIO_SPACY_MODEL`, `PRESIDIO_SPACY_MODEL_EN` and
`PRESIDIO_SPACY_MODEL_FR` (see the README). `Dockerfile.lite` builds an image without the
bundled models.
