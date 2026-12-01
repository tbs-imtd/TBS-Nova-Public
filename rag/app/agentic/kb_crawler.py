"""
KB Crawler: Scraper for Canada.ca collective agreements and TBS policies.

Fetches the index page, discovers all collective agreements/policy links, and downloads each
page into markdown files for the RAG knowledge base.
"""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import parse_qs, urljoin, urlparse

import requests
from bs4 import BeautifulSoup
import html2text

from app.agentic import COLLECTIVE_AGREEMENTS, KnowledgeBaseName, TBS_POLICIES
from app.config import logger


def get_base_url(index_url: str) -> str:
    """Return the origin (scheme + netloc) of index_url for resolving relative links."""
    p = urlparse(index_url)
    return f"{p.scheme}://{p.netloc}" if p.netloc else ""


# Selectors for main content (Canada.ca / GC design system)
MAIN_CONTENT_SELECTORS = [
    "main#main",
    "main",
    "#main-content",
    '[role="main"]',
]

# Polite defaults for requests
REQUEST_HEADERS = {
    "User-Agent": "crawler/1.0 Government Crawler",
    "Accept": "text/html,application/xhtml+xml",
    "Accept-Language": "en-CA,en;q=0.9",
}
REQUEST_TIMEOUT = 60


def get_session() -> requests.Session:
    """Return a requests session with shared settings."""
    s = requests.Session()
    s.headers.update(REQUEST_HEADERS)
    return s


def fetch_html(session: requests.Session, url: str) -> str:
    """Fetch a URL and return response text. Raises on failure."""
    resp = session.get(url, timeout=REQUEST_TIMEOUT)
    resp.raise_for_status()
    return resp.text


def parse_index_collective_agreements(html: str, base_url: str) -> list[dict]:
    """
    Parse the collective agreements index page and return a list of agreement entries.

    Each entry has: abbreviation, group_name, url, group_code, union, signing_date, expiry_date
    """
    soup = BeautifulSoup(html, "html.parser")
    entries = []

    # Find the table; Canada.ca uses <table class="table"> or similar
    table = soup.find("table")
    if not table:
        return entries

    rows = table.find_all("tr")
    if not rows:
        return entries

    # Assume first row is header
    for row in rows[1:]:
        cells = row.find_all(["td", "th"])
        if len(cells) < 2:
            continue

        # First cell: abbreviation e.g. "(PA)" or "(IT)(CS)"
        abbr_cell = cells[0].get_text(strip=True) if cells else ""
        # Second cell usually has the link to the agreement page
        link_cell = cells[1]
        link = link_cell.find("a", href=True)
        if not link:
            continue

        href = link["href"].strip()
        if not href or href.startswith("#"):
            continue

        group_name = link.get_text(strip=True)
        full_url = urljoin(base_url, href)

        # Slug for filename: last path component without .html (e.g. pa, it)
        path = urlparse(full_url).path
        slug = Path(path).stem if path else "unknown"

        # Extract abbreviation codes from first column, e.g. "(PA)" -> "PA", "(IT)(CS)" -> "IT"
        abbr_match = re.search(r"\(([A-Z]{2,4})\)", abbr_cell)
        abbreviation = abbr_match.group(1) if abbr_match else slug.upper()

        entry = {
            "abbreviation": abbreviation,
            "group_name": group_name,
            "slug": slug,
            "url": full_url,
            "abbr_cell": abbr_cell,
        }
        # Optional columns if present
        if len(cells) > 2:
            entry["group_and_subgroup"] = cells[2].get_text(strip=True)
        if len(cells) > 3:
            entry["code"] = cells[3].get_text(strip=True)
        if len(cells) > 4:
            entry["union"] = cells[4].get_text(strip=True)
        if len(cells) > 5:
            entry["signing_date"] = cells[5].get_text(strip=True)
        if len(cells) > 6:
            entry["expiry_date"] = cells[6].get_text(strip=True)

        entries.append(entry)

    return entries


def parse_index_tbs_policies(html: str, base_url: str, index_url: str | None = None) -> list[dict]:
    """
    Parse the TBS policies hierarchy page and return a list of policy entries.

    Each entry has: slug, group_name, url (and optional fields as None).
    Extracts links from main content that point to same-host /pol/ pages.

    Uses index_url for resolving relative links (e.g. doc-eng.aspx?id=123).
    TBS policy links use doc-eng.aspx?id=XXX; slug uses id for uniqueness.
    """
    soup = BeautifulSoup(html, "html.parser")
    entries = []
    seen_urls: set[str] = set()

    main = extract_main_content(soup)
    if not main:
        main = soup.find("body") or soup

    parsed_base = urlparse(base_url)
    base_netloc = parsed_base.netloc or "www.tbs-sct.canada.ca"
    # Use index_url for urljoin so relative links (e.g. doc-eng.aspx?id=123) resolve correctly
    resolve_base = index_url if index_url else base_url

    for link in main.find_all("a", href=True):
        href = link["href"].strip()
        if not href or href.startswith("#") or href.lower().startswith("javascript:"):
            continue
        full_url = urljoin(resolve_base, href)
        parsed = urlparse(full_url)
        if parsed.netloc and parsed.netloc != base_netloc:
            continue
        if "/pol/" not in parsed.path:
            continue
        if full_url in seen_urls:
            continue
        seen_urls.add(full_url)
        group_name = link.get_text(strip=True) or "Policy"
        path = parsed.path
        path_stem = Path(path).stem if path else "unknown"
        if path_stem in ("hierarch", "index", "info", "a-z"):
            continue
        # TBS policy pages use doc-eng.aspx?id=XXX; use id for unique slug
        slug = path_stem
        if path_stem in ("doc-eng", "doc-fra") and parsed.query:
            qs = parse_qs(parsed.query)
            if ids := qs.get("id"):
                slug = f"{path_stem}-{ids[0]}"
        entry = {
            "abbreviation": slug.upper()[:20],
            "group_name": group_name,
            "slug": slug,
            "url": full_url,
        }
        entries.append(entry)

    return entries


def extract_main_content(soup: BeautifulSoup) -> BeautifulSoup | None:
    """Extract the main content container from a Canada.ca page."""
    for selector in MAIN_CONTENT_SELECTORS:
        node = soup.select_one(selector)
        if node:
            return node
    return None


def html_to_markdown(html: str) -> str:
    """Convert main content HTML to markdown."""
    soup = BeautifulSoup(html, "html.parser")
    main = extract_main_content(soup)
    if not main:
        # Fallback: use body
        main = soup.find("body") or soup

    # Remove script, style, nav, footer
    for tag in main.find_all(["script", "style", "nav", "footer", "header"]):
        tag.decompose()

    h = html2text.HTML2Text()
    h.ignore_links = False
    h.ignore_images = True
    h.body_width = 0
    h.ignore_emphasis = False
    return h.handle(str(main))


def fetch_agreement_content(session: requests.Session, url: str) -> str:
    """Fetch an agreement page and return its main content as markdown."""
    html = fetch_html(session, url)
    return html_to_markdown(html)


def build_document_markdown(
    content: str,
    *,
    group_name: str,
    abbreviation: str,
    slug: str,
    url: str,
    union: str | None = None,
    signing_date: str | None = None,
    expiry_date: str | None = None,
) -> str:
    """Build a single markdown document with a short metadata header and the scraped content."""
    lines = [
        f"# {group_name}",
        "",
        f"**Abbreviation:** {abbreviation}",
        f"**Source:** {url}",
    ]
    if union:
        lines.append(f"**Union:** {union}")
    if signing_date:
        lines.append(f"**Signing date:** {signing_date}")
    if expiry_date:
        lines.append(f"**Expiry date:** {expiry_date}")
    lines.extend(["", "---", "", content])
    return "\n".join(lines)


def process_entries(
    session: requests.Session,
    entry: dict,
    output_dir: Path,
    overwrite: bool = True,
) -> tuple[Path | None, bool]:
    """
    Fetch one agreement and save it to output_dir as {slug}.md.
    Returns (path, failed): path of saved file or None if skipped/failed; failed=True if fetch raised.
    """
    slug = entry.get("slug", "unknown")
    out_path = output_dir / f"{slug}.md"

    if not overwrite and out_path.exists():
        return (None, False)

    try:
        logger.debug("kb_crawler: fetching url=%s", entry["url"])
        content = fetch_agreement_content(session, entry["url"])
    except Exception as e:
        logger.warning("kb_crawler: failed to fetch url=%s error=%s", entry["url"], str(e))
        return (None, True)

    doc = build_document_markdown(
        content,
        group_name=entry.get("group_name", slug),
        abbreviation=entry.get("abbreviation", slug.upper()),
        slug=slug,
        url=entry["url"],
        union=entry.get("union"),
        signing_date=entry.get("signing_date"),
        expiry_date=entry.get("expiry_date"),
    )

    output_dir.mkdir(parents=True, exist_ok=True)
    out_path.write_text(doc, encoding="utf-8")
    return (out_path, False)


def run(
    knowledge_base_name: KnowledgeBaseName,
    crawler_definition: dict,
    output: dict,
    session: requests.Session | None = None,
) -> tuple[list[Path], list[str]]:
    """
    Run the full load: fetch index, then each collective agreement/policy page, and save to output_dir.

    knowledge_base_name: e.g. "collective-agreements" or "tbs-policies"
    crawler_definition: dict with "index_url" (and optionally "description")
    output: dict with "overwrite" and "files" (dict with "local_path")

    Returns (saved file paths, failed URLs).
    """
    index_url = crawler_definition["index_url"]
    overwrite = output.get("overwrite", True)
    files = output.get("files") or {}
    local_path = files.get("local_path") if isinstance(files, dict) else getattr(files, "local_path", None)
    output_dir = Path(local_path if local_path else knowledge_base_name)

    session = session or get_session()

    logger.info(
        "kb_crawler: fetching index knowledge_base=%s index_url=%s output_dir=%s",
        knowledge_base_name,
        index_url,
        output_dir,
    )
    index_html = fetch_html(session, index_url)
    base_url = get_base_url(index_url)

    if knowledge_base_name == TBS_POLICIES:
        entries = parse_index_tbs_policies(index_html, base_url=base_url, index_url=index_url)
    elif knowledge_base_name == COLLECTIVE_AGREEMENTS:
        entries = parse_index_collective_agreements(index_html, base_url=base_url)
    else:
        raise ValueError(f"Unknown knowledge_base_name: {knowledge_base_name!r}")

    if not entries:
        logger.warning("kb_crawler: no entries found for knowledge_base=%s index_url=%s", knowledge_base_name, index_url)
        return ([], [])

    logger.info("kb_crawler: processing %d entries for knowledge_base=%s", len(entries), knowledge_base_name)
    saved: list[Path] = []
    failed_urls: list[str] = []
    for entry in entries:
        path, failed = process_entries(session, entry, output_dir, overwrite=overwrite)
        if failed:
            failed_urls.append(entry["url"])
        elif path:
            saved.append(path)
    logger.info(
        "kb_crawler: completed knowledge_base=%s saved=%d failed=%d",
        knowledge_base_name,
        len(saved),
        len(failed_urls),
    )
    return (saved, failed_urls)
