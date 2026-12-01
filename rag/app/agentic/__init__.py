# Agentic KB loader, RAG pipeline, and  utilities

from typing import Literal

KnowledgeBaseName = Literal["collective-agreements", "tbs-policies"]

COLLECTIVE_AGREEMENTS: KnowledgeBaseName = "collective-agreements"
TBS_POLICIES: KnowledgeBaseName = "tbs-policies"


class RAGMode:
    """RAG pipeline mode literals."""

    LOADER: Literal["loader"] = "loader"
    QUERY: Literal["query"] = "query"
