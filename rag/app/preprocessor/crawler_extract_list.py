"""
Crawl an index page and extract document URLs from a section identified by a heading.

Used for crawler_definition-based imports (e.g. collective agreements index).
Fetches the base_url, locates the section matching document_selector (heading text),
and extracts all links from that section. Returns a deduplicated list of full URLs.
"""

import ssl
from typing import List
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError

from lxml import html

from app.config import logger

_SSL_CONTEXT = ssl.create_default_context()


def _fetch_html(url: str) -> str:
    """Fetch URL and return response body as string."""
    req = Request(url, headers={"User-Agent": "Collective-Agreements-Crawler/1.0"})
    with urlopen(req, context=_SSL_CONTEXT, timeout=30) as resp:
        return resp.read().decode("utf-8", errors="replace")


def _resolve_url(base_url: str, path: str) -> str:
    """Turn a relative path into a full URL."""
    path = (path or "").strip()
    if not path:
        return ""
    if path.startswith(("http://", "https://")):
        return path
    return urljoin(base_url, path)


def crawler_extract_list_of_urls(base_url: str, document_selector: str) -> List[str]:
    """
    Crawl the index page at base_url, find the section with heading matching
    document_selector, and extract all document links from that section.

    Args:
        base_url: Full URL of the index page (e.g. collective agreements list).
        document_selector: Heading text that identifies the section (e.g. "Find a collective agreement").

    Returns:
        Sorted list of unique full URLs for documents in that section.
    """
    try:
        index_html = _fetch_html(base_url)
    except (URLError, HTTPError, OSError) as e:
        raise RuntimeError(f"Failed to fetch index {base_url}: {e}") from e

    tree = html.fromstring(index_html)
    base_domain = urlparse(base_url).netloc
    seen: set[str] = set()
    urls: List[str] = []

    # Find heading (h1, h2, h3, etc.) matching document_selector
    selector_lower = document_selector.lower().strip()
    for heading_tag in ("h1", "h2", "h3", "h4"):
        for el in tree.iter(heading_tag):
            text = "".join(el.itertext())
            if selector_lower in text.lower():
                # Extract links from this heading's following siblings until next heading
                for sibling in el.itersiblings():
                    # Stop at next section heading
                    if sibling.tag in ("h1", "h2", "h3", "h4"):
                        break
                    for a in sibling.iter("a"):
                        href = a.get("href")
                        if not href or href.startswith("#"):
                            continue
                        full_url = _resolve_url(base_url, href)
                        if not full_url:
                            continue
                        parsed = urlparse(full_url)
                        # Only include same-domain links (avoid external/nav links)
                        if parsed.netloc and parsed.netloc != base_domain:
                            continue
                        if full_url not in seen:
                            seen.add(full_url)
                            urls.append(full_url)
                break
        else:
            continue
        break

    logger.info(f"Crawled {len(urls)} unique URLs from section '{document_selector}'")
    return sorted(urls)
