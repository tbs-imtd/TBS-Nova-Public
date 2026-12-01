"""
Crawl TBS policy index and collect printer-friendly links for each policy sub-topic.

Index: https://www.tbs-sct.canada.ca/pol/index-eng.aspx
For each "Browse instruments by policy topic" sub-topic, fetches the topic page,
collects all policy document links (doc-eng.aspx?id=...), and builds the
corresponding printer-friendly URL (doc-eng.aspx?id=...&section=html).
Returns a deduplicated list of full printer-friendly URLs.
"""

import re
import ssl
from typing import List
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError
from app.config import logger
# Topic links under "Browse instruments by policy topic" (e.g. topic-sujet-eng.aspx?ta=40)
TOPIC_LINK_PATTERN = re.compile(
    r'href=["\']?(topic-sujet-eng\.aspx\?ta=\d+)["\'\s>]',
    re.IGNORECASE,
)
# Document links on a topic page (e.g. doc-eng.aspx?id=12084)
DOC_LINK_PATTERN = re.compile(
    r'href=["\']?(doc-eng\.aspx\?id=(\d+))["\'\s>]',
    re.IGNORECASE,
)

# Use default SSL context (verify certs)
_SSL_CONTEXT = ssl.create_default_context()

def _fetch_html(url: str) -> str:
    """Fetch URL and return response body as string."""
    req = Request(url, headers={"User-Agent": "TBS-Policy-Crawler/1.0"})
    with urlopen(req, context=_SSL_CONTEXT, timeout=30) as resp:
        return resp.read().decode("utf-8", errors="replace")

def _resolve_url(base_url: str, path: str) -> str:
    """Turn a relative path (e.g. doc-eng.aspx?id=12084) into a full URL."""
    path = path.strip()
    if path.startswith("http"):
        return path
    return base_url.rstrip("/") + "/" + path.lstrip("/")

def tbs_policies_links_ordered_list(base_url: str, index_url: str) -> List[str]:
    """
    Crawl the TBS policy A-Z alphabetical index page; collect every unique
    policy document's printer-friendly link.

    Index: https://www.tbs-sct.canada.ca/pol/a-z-eng.aspx

    Returns:
        Sorted list of unique full URLs for printer-friendly policy documents
        (doc-eng.aspx?id=...&section=html).
    """
    # A-Z alphabetical index page
    a_z_index_url = f"{base_url}{index_url}"
        
    seen_doc_ids: set[int] = set()
    printer_friendly_urls: List[str] = []

    try:
        index_html = _fetch_html(a_z_index_url)
    except (URLError, HTTPError, OSError) as e:
        raise RuntimeError(f"Failed to fetch A-Z index {a_z_index_url}: {e}") from e

    for _full_match, doc_id in DOC_LINK_PATTERN.findall(index_html):
        doc_id_int = int(doc_id)
        if doc_id_int in seen_doc_ids:
            continue
        seen_doc_ids.add(doc_id_int)
        print_path = f"doc-eng.aspx?id={doc_id}&section=html"
        printer_friendly_urls.append(_resolve_url(base_url,print_path))
    # log the number of printer-friendly URLs found
    logger.info(f"Crawled {len(printer_friendly_urls)} unique URLs")
    return sorted(printer_friendly_urls)
