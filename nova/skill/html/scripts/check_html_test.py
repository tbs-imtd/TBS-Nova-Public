#!/usr/bin/env python3

import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check_html import check_html, main

PNG_BASE64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg=="


def page(body: str, head: str = "<title>Quarterly report</title>", lang: str = ' lang="en"') -> str:
    return (
        f'<!doctype html>\n<html{lang}>\n<head>\n<meta charset="utf-8">\n{head}\n</head>\n'
        f"<body>\n{body}\n</body>\n</html>\n"
    )


GOOD_BODY = """<main>
<h1>Quarterly report</h1>
<p>Synthetic data: illustrative values only.</p>
<svg role="img" aria-labelledby="t"><title id="t">Bar chart</title>
<defs><linearGradient id="g"></linearGradient></defs>
<rect width="10" height="20" style="fill: url(#g)"></rect><use href="#g"></use></svg>
<p><a href="https://www.canada.ca/en/treasury-board-secretariat.html">Source</a></p>
<button type="button" id="toggle">Show details</button>
</main>
<script>document.getElementById('toggle').addEventListener('click', () => {});</script>"""


class CheckHtmlTests(unittest.TestCase):
    def test_self_contained_page_has_no_findings(self) -> None:
        head = "<title>Quarterly report</title><style>body { font-family: system-ui; }</style>"
        self.assertEqual(check_html(page(GOOD_BODY, head=head)), [])

    def test_visible_text_and_alt_text_starting_with_data_are_not_data_uris(self) -> None:
        body = '<p>Synthetic data: 2024 values.</p><p title="data: estimates">Data:x</p>'
        self.assertEqual(check_html(page(body)), [])

    def test_external_script_style_font_and_image_references(self) -> None:
        head = (
            "<title>Report</title>\n"
            '<link rel="stylesheet" href="https://cdn.example.com/site.css">\n'
            "<style>@font-face { src: url('https://fonts.example.com/a.woff2'); }\n"
            '@import "theme.css";</style>\n'
            '<script src="//cdn.example.com/chart.js"></script>'
        )
        body = '<p>Text</p><img src="chart.png" alt="Chart"><div style="background: url(bg.jpg)">x</div>'
        findings = check_html(page(body, head=head))
        joined = "\n".join(findings)
        for reference in (
            "https://cdn.example.com/site.css",
            "https://fonts.example.com/a.woff2",
            "theme.css",
            "//cdn.example.com/chart.js",
            "chart.png",
            "bg.jpg",
        ):
            self.assertIn(f"loads {reference} from outside the file", joined)
        self.assertEqual(len(findings), 6)

    def test_data_uris_in_attributes_css_and_scripts(self) -> None:
        body = (
            f'<p>Text</p>\n<img src="{PNG_BASE64}" alt="Logo">\n'
            '<img srcset="small.png 1x, data:image/svg+xml,%3Csvg%3E 2x" alt="Icon">\n'
            "<div style=\"background-image: url('data:image/svg+xml,%3Csvg%3E')\">x</div>\n"
            f"<script>const logo = '{PNG_BASE64}';</script>"
        )
        findings = check_html(page(body))
        self.assertEqual(sum("data: URI" in finding for finding in findings), 4)
        self.assertTrue(any(f.startswith("line 9: <img src>") for f in findings), findings)
        self.assertTrue(any("contains a base64 data: URI" in f for f in findings), findings)

    def test_inline_event_handlers_and_javascript_urls(self) -> None:
        body = (
            '<p>Text</p><button onclick="go()">Go</button>'
            '<body onload="init()"></body><a href="javascript:go()">Go</a>'
        )
        findings = check_html(page(body))
        self.assertIn("inline event handler onclick=", "\n".join(findings))
        self.assertIn("inline event handler onload=", "\n".join(findings))
        self.assertIn("<a href> uses a javascript: URL", "\n".join(findings))

    def test_meta_refresh_to_another_page_is_reported(self) -> None:
        for content in (
            "0; url=https://example.test",
            "0;URL='https://example.test'",
            "5 https://example.test",
            "0,https://example.test",
            "0; url=other.html",
            "0; url=javascript:go()",
        ):
            head = f'<title>Report</title><meta HTTP-EQUIV="Refresh" content="{content}">'
            findings = check_html(page("<p>Text</p>", head=head))
            self.assertEqual(len(findings), 1, content)
            self.assertIn('<meta http-equiv="refresh"> redirects to', findings[0])

    def test_meta_reload_fragment_refresh_and_other_meta_are_allowed(self) -> None:
        head = (
            "<title>Report</title>"
            '<meta http-equiv="refresh" content="30">'
            '<meta http-equiv="refresh" content="0; url=#summary">'
            '<meta name="description" content="0; url=https://example.test">'
            '<meta http-equiv="content-language" content="en">'
        )
        self.assertEqual(check_html(page("<p>Text</p>", head=head)), [])

    def test_missing_lang_and_title(self) -> None:
        findings = check_html(page("<p>Text</p>", head="", lang=""))
        self.assertIn('line 1: <html> has no lang attribute; add lang="en" or lang="fr"', findings)
        self.assertIn("line 1: the page has no <title> text", findings)

    def test_svg_title_does_not_count_as_page_title(self) -> None:
        body = '<svg role="img"><title>Chart</title></svg><p>Text</p>'
        self.assertEqual(
            check_html(page(body, head="")), ["line 1: the page has no <title> text"]
        )

    def test_body_readable_only_through_scripts_or_noscript_is_reported(self) -> None:
        body = (
            '<div id="app"></div><noscript>Enable scripts</noscript>'
            "<script>document.getElementById('app').textContent = 'Results';</script>"
        )
        findings = check_html(page(body))
        self.assertEqual(len(findings), 1)
        self.assertIn("the body has no readable text without scripts", findings[0])

    def test_main_prints_no_findings_or_one_line_per_finding(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            good = Path(directory) / "good.html"
            good.write_text(page(GOOD_BODY), encoding="utf-8")
            bad = Path(directory) / "bad.html"
            bad.write_text(page('<p onclick="x()">Text</p>', head=""), encoding="utf-8")

            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(main([str(good)]), 0)
            self.assertEqual(output.getvalue(), "No findings\n")

            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(main([str(bad)]), 1)
            self.assertEqual(len(output.getvalue().splitlines()), 2)

            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(main([str(Path(directory) / "absent.html")]), 2)


if __name__ == "__main__":
    unittest.main()
