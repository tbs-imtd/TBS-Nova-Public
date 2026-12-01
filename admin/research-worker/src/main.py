import asyncio
import os
import re
import time
import uuid
from typing import Any, Literal

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field


SearchProvider = Literal["nova_searxng", "azure_web_search"]
SourceType = Literal["web", "file", "knowledge_base"]
RunStatus = Literal["completed", "failed", "cancelled"]
ReportDepth = Literal["brief", "standard", "deep"]
ResearchMode = Literal["lite", "default", "full"]
SourceProfile = Literal["broad", "canada_first"]
SearchContextSize = Literal["low", "medium", "high"]


class ResearchSource(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    type: SourceType
    title: str | None = None
    url: str | None = None
    file_id: str | None = None
    knowledge_base_id: str | None = None
    snippet: str | None = None
    content: str | None = None
    source_badge: str | None = Field(default=None, alias="sourceBadge")
    source_domain: str | None = Field(default=None, alias="sourceDomain")


class EvidenceItem(BaseModel):
    source_id: str
    source_type: SourceType
    claim: str
    quote: str
    support: Literal["supports", "partial", "contradicts", "context"] = "context"
    confidence: float = Field(default=0.5, ge=0, le=1)
    relevance: float = Field(default=0.5, ge=0, le=1)


class ResearchStep(BaseModel):
    id: str
    label: str
    status: Literal["pending", "running", "completed", "failed"] = "completed"
    detail: str | None = None


class ResearchMetrics(BaseModel):
    elapsed_ms: int
    search_count: int = 0
    source_count: int = 0
    token_usage: dict[str, Any] | None = None


class AzureModelProfile(BaseModel):
    summarization_model: str | None = None
    research_model: str | None = None
    compression_model: str | None = None
    final_report_model: str | None = None


class WebSearchLocation(BaseModel):
    type: Literal["approximate"] = "approximate"
    country: str | None = None
    region: str | None = None
    city: str | None = None


class WebSearchOptions(BaseModel):
    search_context_size: SearchContextSize = "medium"
    user_location: WebSearchLocation | None = None


class ResearchRunRequest(BaseModel):
    query: str = Field(min_length=1)
    conversation_id: str
    message_id: str
    user_id: str
    search_provider: SearchProvider = "nova_searxng"
    include_web: bool = True
    mode: ResearchMode = "full"
    report_depth: ReportDepth = "deep"
    source_profile: SourceProfile = "canada_first"
    web_search: WebSearchOptions = Field(default_factory=WebSearchOptions)
    sources: list[ResearchSource] = Field(default_factory=list)
    azure: AzureModelProfile = Field(default_factory=AzureModelProfile)
    metadata: dict[str, Any] = Field(default_factory=dict)


class ResearchRunResponse(BaseModel):
    id: str
    status: RunStatus
    markdown: str
    sources: list[ResearchSource]
    evidence: list[EvidenceItem]
    steps: list[ResearchStep]
    metrics: ResearchMetrics
    error: str | None = None


app = FastAPI(title="Nova Research Worker", version="0.1.0")
EVIDENCE_QUOTE_LIMIT = int(os.getenv("DEEP_RESEARCH_EVIDENCE_QUOTE_LIMIT", "420"))
QUERY_TERM_STOPWORDS = {
    "about",
    "after",
    "again",
    "could",
    "first",
    "from",
    "have",
    "into",
    "more",
    "over",
    "that",
    "their",
    "there",
    "these",
    "this",
    "what",
    "when",
    "where",
    "which",
    "with",
    "would",
}


def configure_azure_openai_environment() -> None:
    api_key = os.getenv("AZURE_OPENAI_API_KEY") or os.getenv("AZGPT54_APIKEY")
    api_version = (
        os.getenv("OPENAI_API_VERSION")
        or os.getenv("AZURE_OPENAI_API_VERSION")
        or os.getenv("AZGPT54_VERSION")
    )
    instance_name = os.getenv("AZURE_OPENAI_INSTANCE_NAME") or os.getenv("AZGPT54_INST_NAME")
    endpoint = os.getenv("AZURE_OPENAI_ENDPOINT")

    if api_key and not os.getenv("AZURE_OPENAI_API_KEY"):
        os.environ["AZURE_OPENAI_API_KEY"] = api_key
    if api_version:
        os.environ.setdefault("OPENAI_API_VERSION", api_version)
        os.environ.setdefault("AZURE_OPENAI_API_VERSION", api_version)
    if instance_name and not endpoint:
        os.environ["AZURE_OPENAI_ENDPOINT"] = f"https://{instance_name}.openai.azure.com/"


def require_worker_key(x_nova_research_key: str | None) -> None:
    expected_key = os.getenv("RESEARCH_WORKER_API_KEY")
    if expected_key and x_nova_research_key != expected_key:
        raise HTTPException(status_code=401, detail="Invalid research worker API key")


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/runs", response_model=ResearchRunResponse)
async def run_research(
    request: ResearchRunRequest,
    x_nova_research_key: str | None = Header(default=None),
) -> ResearchRunResponse:
    require_worker_key(x_nova_research_key)
    started_at = time.perf_counter()
    run_id = str(uuid.uuid4())
    steps = [
        ResearchStep(id="brief", label="Research brief created"),
        ResearchStep(id="plan", label="Research plan generated"),
        ResearchStep(id="search", label="Sources gathered", detail=request.search_provider),
        ResearchStep(id="evidence", label="Evidence synthesized"),
        ResearchStep(id="report", label="Final report generated"),
    ]

    try:
        if os.getenv("OPEN_DEEP_RESEARCH_ENABLED", "true").lower() in {"1", "true", "yes"}:
            result = await run_open_deep_research(request)
        else:
            result = build_fallback_result(request)

        elapsed_ms = int((time.perf_counter() - started_at) * 1000)
        return ResearchRunResponse(
            id=run_id,
            status="completed",
            markdown=result["markdown"],
            sources=result["sources"],
            evidence=result["evidence"],
            steps=steps,
            metrics=ResearchMetrics(
                elapsed_ms=elapsed_ms,
                search_count=result.get("search_count", 0),
                source_count=len(result["sources"]),
                token_usage=result.get("token_usage"),
            ),
        )
    except asyncio.CancelledError:
        elapsed_ms = int((time.perf_counter() - started_at) * 1000)
        return ResearchRunResponse(
            id=run_id,
            status="cancelled",
            markdown="Research was cancelled before a report could be generated.",
            sources=[],
            evidence=[],
            steps=[step.model_copy(update={"status": "failed"}) for step in steps],
            metrics=ResearchMetrics(elapsed_ms=elapsed_ms),
            error="cancelled",
        )
    except Exception as exc:
        if os.getenv("OPEN_DEEP_RESEARCH_FALLBACK_ON_ERROR", "true").lower() in {"1", "true", "yes"}:
            fallback = build_fallback_result(request, error=str(exc))
            elapsed_ms = int((time.perf_counter() - started_at) * 1000)
            return ResearchRunResponse(
                id=run_id,
                status="completed",
                markdown=fallback["markdown"],
                sources=fallback["sources"],
                evidence=fallback["evidence"],
                steps=steps,
                metrics=ResearchMetrics(
                    elapsed_ms=elapsed_ms,
                    search_count=fallback.get("search_count", 0),
                    source_count=len(fallback["sources"]),
                ),
                error=str(exc),
            )
        raise HTTPException(status_code=500, detail=str(exc)) from exc


async def run_open_deep_research(request: ResearchRunRequest) -> dict[str, Any]:
    configure_azure_openai_environment()

    from langchain_core.messages import HumanMessage
    from open_deep_research.deep_researcher import deep_researcher

    configurable: dict[str, Any] = {
        "allow_clarification": False,
        "search_api": "none"
        if not request.include_web or request.search_provider == "nova_searxng"
        else "openai",
        "max_concurrent_research_units": int(os.getenv("OPEN_DEEP_RESEARCH_CONCURRENCY", "3")),
        "max_researcher_iterations": int(os.getenv("OPEN_DEEP_RESEARCH_ITERATIONS", "4")),
        "max_react_tool_calls": int(os.getenv("OPEN_DEEP_RESEARCH_TOOL_CALLS", "8")),
    }
    configurable.update(model_config_from_request(request))

    prompt = build_research_prompt(request)
    result = await deep_researcher.ainvoke(
        {"messages": [HumanMessage(content=prompt)]},
        config={"configurable": configurable},
    )
    markdown = result.get("final_report") or result.get("messages", [{}])[-1].content
    sources = request.sources
    evidence = build_evidence_from_sources(request, markdown)
    return {
        "markdown": markdown,
        "sources": sources,
        "evidence": evidence,
        "search_count": 1
        if request.include_web and request.search_provider == "azure_web_search"
        else 0,
    }


def model_config_from_request(request: ResearchRunRequest) -> dict[str, Any]:
    defaults = {
        "summarization_model": os.getenv("DEEP_RESEARCH_SUMMARIZATION_MODEL", "azure_openai:gpt-4o-mini"),
        "research_model": os.getenv("DEEP_RESEARCH_RESEARCH_MODEL", "azure_openai:gpt-5.2"),
        "compression_model": os.getenv("DEEP_RESEARCH_COMPRESSION_MODEL", "azure_openai:gpt-5.1"),
        "final_report_model": os.getenv("DEEP_RESEARCH_FINAL_REPORT_MODEL", "azure_openai:gpt-5.1"),
    }
    overrides = request.azure.model_dump(exclude_none=True)
    return {**defaults, **overrides}


def build_research_prompt(request: ResearchRunRequest) -> str:
    source_lines = [
        format_source_for_prompt(index, source)
        for index, source in enumerate(request.sources, start=1)
    ]
    selected_sources = "\n".join(source_lines) or (
        "- Public web research only." if request.include_web else "- No selected sources."
    )
    report_instructions = report_depth_instructions(request.report_depth)
    source_instructions = source_profile_instructions(request.source_profile)
    web_search_state = "enabled" if request.include_web else "disabled"
    return (
        "Conduct a Nova Deep Research assessment.\n\n"
        f"Question:\n{request.query}\n\n"
        f"Mode:\n{request.mode}\n\n"
        f"Report depth:\n{request.report_depth}\n\n"
        f"Source profile:\n{request.source_profile}\n\n"
        f"Web search:\n{web_search_state}\n\n"
        "Selected sources:\n"
        f"{selected_sources}\n\n"
        "Use only the source excerpts above for factual claims unless native web search is enabled. "
        "When citing web sources, use clickable markdown citation links in this form: "
        "[1](https://example.test). Do not cite a source number unless the claim is supported by "
        "that source excerpt. "
        f"{source_instructions} "
        f"{report_instructions} "
        "Always include a Sources section with markdown links. "
        "Do not add an evidence table; Nova will render structured evidence separately."
    )


def source_profile_instructions(source_profile: SourceProfile) -> str:
    if source_profile == "canada_first":
        return (
            "For web research, prefer official Government of Canada, canada.ca, gc.ca, and "
            "Canadian public-sector sources when they are relevant. Use credible external "
            "sources when official or public-sector sources are unavailable, incomplete, or "
            "needed for comparison, and identify that limitation in the source assessment."
        )
    return "Use broad web research and assess source quality explicitly."


def report_depth_instructions(report_depth: ReportDepth) -> str:
    if report_depth == "brief":
        return (
            "Return a short cited research brief with an executive summary, 3-5 key findings, "
            "source assessment, and limitations. If the user asks for bullets or a short answer, "
            "honor that requested shape."
        )
    if report_depth == "standard":
        return (
            "Return a cited research report with these sections: Executive Summary, Scope and "
            "Methodology, Key Findings, Analysis, Source Assessment, Gaps and Limitations, and "
            "Sources. Use enough detail to explain the evidence and tradeoffs."
        )
    return (
        "Return a substantive cited deep-dive report, not a concise summary. Use these sections: "
        "Executive Summary, Research Question and Scope, Methodology, Key Findings, Detailed "
        "Analysis, Evidence Assessment, Gaps and Limitations, Implications, and Sources. When the "
        "available evidence supports it, develop the analysis in depth with concrete facts, "
        "comparisons, uncertainties, and implications. If the user explicitly requests a short "
        "format, honor that output constraint while preserving citations and source assessment."
    )


def format_source_for_prompt(index: int, source: ResearchSource) -> str:
    locator = source.url or source.file_id or source.knowledge_base_id or source.id
    source_note = f"\n  Source badge: {source.source_badge}" if source.source_badge else ""
    domain_note = f"\n  Source domain: {source.source_domain}" if source.source_domain else ""
    excerpt = source.content or source.snippet or ""
    excerpt_block = f"\n  Excerpt: {excerpt[:5000]}" if excerpt else "\n  Excerpt: Not available."
    return (
        f"- [{index}] {source.type}: {source.title or source.id}\n"
        f"  Locator: {locator}{source_note}{domain_note}{excerpt_block}"
    )


def build_fallback_result(request: ResearchRunRequest, error: str | None = None) -> dict[str, Any]:
    sources = request.sources
    evidence = build_evidence_from_sources(request, request.query)
    source_count = len(sources)
    source_text = "selected sources" if source_count else "the configured web provider"
    warning = f"\n\n> OpenDeepResearch fallback was used: {error}" if error else ""
    markdown = (
        f"# Deep Research Report\n\n"
        f"## Research Brief\n\n{request.query}\n\n"
        f"## Assessment\n\n"
        f"This run was prepared for assessment against {source_text}. "
        "The full OpenDeepResearch graph is available in the worker image; this fallback keeps local and CI smoke tests deterministic when model credentials are unavailable.\n\n"
        "## Evidence\n\n"
        f"{format_evidence_table(evidence)}"
        f"{warning}"
    )
    return {
        "markdown": markdown,
        "sources": sources,
        "evidence": evidence,
        "search_count": 0,
    }


def build_evidence_from_sources(request: ResearchRunRequest, markdown: str) -> list[EvidenceItem]:
    if not request.sources:
        return [
            EvidenceItem(
                source_id="web",
                source_type="web",
                claim="The report requires web-backed evidence.",
                quote="No selected file or knowledge-base sources were provided.",
                support="context",
                confidence=0.4,
                relevance=0.5,
            )
        ]
    return [
        EvidenceItem(
            source_id=source.id,
            source_type=source.type,
            claim=f"Selected source considered for: {request.query[:120]}",
            quote=best_evidence_quote(source, request.query, markdown),
            support="context",
            confidence=0.6,
            relevance=0.7,
        )
        for source in request.sources
    ]


def compact_text(value: str | None) -> str:
    return " ".join((value or "").split())


def truncate_text(value: str | None, limit: int = EVIDENCE_QUOTE_LIMIT) -> str:
    text = re.sub(r"\s*\.{0,3}\s*Missing:.*$", "", compact_text(value), flags=re.IGNORECASE)
    return text if len(text) <= limit else f"{text[: limit - 3].rstrip()}..."


def query_terms(query: str) -> set[str]:
    return {
        term
        for term in re.findall(r"[a-z0-9][a-z0-9-]{3,}", query.lower())
        if term not in QUERY_TERM_STOPWORDS
    }


def content_excerpt(content: str | None, query: str) -> str:
    text = compact_text(content)
    if not text:
        return ""

    terms = query_terms(query)
    sentences = [sentence.strip() for sentence in re.split(r"(?<=[.!?])\s+", text) if sentence.strip()]
    if not sentences or not terms:
        return truncate_text(text)

    best_index = 0
    best_score = 0
    for index, sentence in enumerate(sentences[:80]):
        sentence_lower = sentence.lower()
        score = sum(1 for term in terms if term in sentence_lower)
        if score > best_score:
            best_index = index
            best_score = score

    if best_score == 0:
        return truncate_text(text)

    excerpt = sentences[best_index]
    if len(excerpt) < 160 and best_index + 1 < len(sentences):
        excerpt = f"{excerpt} {sentences[best_index + 1]}"
    return truncate_text(excerpt)


def best_evidence_quote(source: ResearchSource, query: str, markdown: str) -> str:
    content_quote = content_excerpt(source.content, query)
    for candidate in (source.snippet, content_quote, source.title, markdown[:240]):
        quote = truncate_text(candidate)
        if quote:
            return quote
    return "No concise evidence excerpt was available for this source."


def format_evidence_table(evidence: list[EvidenceItem]) -> str:
    rows = ["| Source | Evidence |", "|---|---|"]
    for item in evidence:
        quote = item.quote.replace("\n", " ")[:220]
        rows.append(f"| {item.source_id} | {quote} |")
    return "\n".join(rows)
