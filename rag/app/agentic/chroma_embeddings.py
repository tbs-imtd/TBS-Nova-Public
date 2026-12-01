"""
ChromaDB embedding function that uses the app's env-configurable embeddings
(OpenAI, Azure, HuggingFace, etc.) so DSPy RAG loader and query use the same model.
"""

from chromadb.api.types import Documents, EmbeddingFunction, Embeddings


class LangChainChromaEmbeddingFunction(EmbeddingFunction):
    """
    ChromaDB embedding function backed by a LangChain Embeddings instance.
    Uses the app's env-configured embeddings (EMBEDDINGS_PROVIDER, EMBEDDINGS_MODEL).

    Example:
       EMBEDDINGS_PROVIDER=azure
       EMBEDDINGS_MODEL=text-embedding-3-small
       RAG_AZURE_OPENAI_API_KEY=<your-api-key>
       RAG_AZURE_OPENAI_ENDPOINT=<your-endpoint>
       RAG_AZURE_OPENAI_API_VERSION=<api-version> #Optional

    """

    def __init__(self, embeddings):
        """
        Args:
            embeddings: LangChain Embeddings instance (e.g. from app.config.embeddings).
        """
        self._embeddings = embeddings

    def __call__(self, input: Documents) -> Embeddings:
        if not input:
            return []
        return self._embeddings.embed_documents(list(input))
