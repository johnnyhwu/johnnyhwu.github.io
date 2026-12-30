#!/usr/bin/env python3
"""Unit tests for scripts/syndicate_en.py. No outside network: HTTP is mocked, except one redirect test on localhost.

Usage:  python3 tests/test_syndicate_en.py
"""
import contextlib
import http.server
import io
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import syndicate_en as s  # noqa: E402

DEVTO_KEY, HASH_KEY, PUB_ID = "devto-key-value", "hashnode-key-value", "pub123"
URL = "https://datasciocean.com/en/paper-intro/demo/"
ASSETS = "https://datasciocean.com/paper-intro/demo/"
FRONT = '''---
title: "Demo: \\"Quoted\\" Title"
subtitle: "A subtitle"
draft: false
url: "paper-intro/:contentbasename"
description: "What it says."
tags: ["Large Language Model", "Agent Harness", "Text-to-SQL", "Multi-Agent", "Coding Agent", "Benchmark"]
featuredImage: "cover.png"
---
'''


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.post = self.root / "content/posts/paper-intro/demo"
        (self.post / "diagrams").mkdir(parents=True)
        for name in ("cover.png", "fig 1.png", "fig2.png", "diagrams/a.svg"):
            (self.post / name).write_bytes(b"x")
        self.log = self.root / "log.json"
        self.env = self.root / ".env"
        for patcher in (mock.patch.object(s, "ROOT", self.root),
                        mock.patch.dict(os.environ, {}, clear=True),
                        mock.patch("urllib.request.OpenerDirector.open", side_effect=self.answer)):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.requests, self.answers = [], []
        self.write("Body.")

    def answer(self, request, timeout=None):
        self.requests.append(request)
        if not self.answers:
            raise AssertionError(f"unexpected request to {request.full_url}")
        result = self.answers.pop(0)
        if isinstance(result, Exception):
            raise result
        return io.BytesIO(result if isinstance(result, bytes) else json.dumps(result).encode())

    def write(self, body, front=FRONT):
        (self.post / "index.en.md").write_text(front + body, encoding="utf-8")

    def page(self, slug="paper-intro/demo"):
        return s.Page(slug, self.root)

    def md(self, body, target="devto"):
        self.write(body)
        text = s.to_markdown(self.page(), target)
        return text[:text.rindex("\n\n---\n")]

    def keys(self, *names):
        values = {"DEVTO_API_KEY": DEVTO_KEY, "HASHNODE_API_KEY": HASH_KEY, "HASHNODE_PUBLICATION_ID": PUB_ID}
        self.env.write_text("".join(f"{k}={values[k]}\n" for k in names or values))

    def cli(self, *args):
        out = io.StringIO()
        real_page = s.Page
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out), \
                mock.patch.object(s, "Page", lambda slug: real_page(slug, self.root)):
            code = s.main(["paper-intro/demo", "--env-file", str(self.env), "--log", str(self.log), *args])
        for secret in (DEVTO_KEY, HASH_KEY):
            self.assertNotIn(secret, out.getvalue())
        return code, out.getvalue()

    def entries(self):
        return json.loads(self.log.read_text()) if self.log.exists() else []


class PageTest(Base):
    def test_front_matter_and_urls(self):
        p = self.page()
        self.assertEqual(p.title, 'Demo: "Quoted" Title')
        self.assertEqual(p.canonical_url, URL)
        self.assertEqual(p.cover_url, ASSETS + "cover.png")
        self.assertEqual(len(p.tags), 6)

    def test_front_matter_block_list(self):
        fm, body = s.parse_front_matter("---\ntags:\n  - A\n  - 'B, C'\ndraft: true\n---\nx")
        self.assertEqual((fm["tags"], fm["draft"], body), (["A", "B, C"], True, "x"))

    def test_slug_forms(self):
        for raw in ("paper-intro/demo", "/paper-intro/demo/", "posts/paper-intro/demo", URL, URL + "?a=1#b",
                    "content/posts/paper-intro/demo/index.en.md"):
            self.assertEqual(s.normalize_slug(raw), "paper-intro/demo")
        for raw in ("demo", "../../etc/passwd", "paper-intro/..", "a/b/c", "https://example.com/a/b"):
            with self.assertRaises(s.SyndicationError):
                s.normalize_slug(raw)

    def test_tool_page(self):
        folder = self.root / "content/tools/calc"
        folder.mkdir(parents=True)
        (folder / "index.en.md").write_text('---\ntitle: "Calc"\n---\n{{< agent-cost >}}\n')
        p = self.page("tools/calc")
        self.assertEqual((p.canonical_url, p.cover_url), ("https://datasciocean.com/en/tools/calc/", ""))
        self.assertIn("[Open the calculator](https://datasciocean.com/en/tools/calc/)", s.to_markdown(p, "devto"))
        article = s.devto_payload(p, True)["article"]
        self.assertNotIn("main_image", article)
        self.assertEqual(article["tags"], ["ai", "programming"])

    def test_missing_and_draft_pages_are_refused(self):
        with self.assertRaisesRegex(s.SyndicationError, "not found"):
            self.page("paper-intro/none")
        self.write("x", FRONT.replace("draft: false", "draft: true"))
        with self.assertRaisesRegex(s.SyndicationError, "draft"):
            self.page()


class MarkdownTest(Base):
    def test_kpis(self):
        self.assertEqual(self.md('{{< kpi-grid cols="2" >}}\n{{< kpi label="Tax" value="5×" tone="blue" >}}\nOnly 36\npairs.\n'
                                 '{{< /kpi >}}\n{{< kpi label="Tools" value="4" >}}\n{{< /kpi >}}\n{{< /kpi-grid >}}'),
                         "- **5×**: Tax. Only 36 pairs.\n- **4**: Tools")

    def test_fold_positional_and_named(self):
        for args in ('"The title" "info"', 'title="The title" tone="info"'):
            self.assertEqual(self.md("{{< fold %s >}}\nInside.\n{{< /fold >}}" % args), "**The title**\n\nInside.")

    def test_images(self):
        self.assertEqual(self.md('{{< image src="fig 1.png" alt="A [b] (n>1)" caption="See **this**" width="50%" >}}'),
                         f"![A \\[b\\] (n>1)]({ASSETS}fig%201.png)\n\n*See **this***")
        self.assertEqual(self.md("![alt](fig2.png)"), f"![alt]({ASSETS}fig2.png)")
        with self.assertRaisesRegex(s.SyndicationError, "gone.png"):
            self.md('{{< image src="gone.png" >}}')

    def test_diagram_uses_desktop_svg(self):
        self.assertEqual(self.md('{{< diagram desktop="diagrams/a.svg" mobile="diagrams/b.svg" caption="Flow" >}}'),
                         f"![Flow]({ASSETS}diagrams/a.svg)\n\n*Flow*")

    def test_widget_becomes_call_to_action(self):
        out = self.md('{{< widget name="calc" tool="tax" title="Interactive: Try it" hint="Drag it" >}}')
        self.assertTrue(out.startswith("> **▶ Interactive: Try it**\n>\n> Drag it. "))
        self.assertIn(f"]({URL})", out)
        self.assertIn("/en/tools/agent-cost/?calc=tax)", out)

    def test_admonition_nested_in_a_list_keeps_indent(self):
        out = self.md('* Item\n\n    {{< admonition tip "Note" >}}\n\n    Text\n\n    ```py {lineNos=true}\n    a\n    ```\n    {{< /admonition >}}')
        self.assertEqual(out, "* Item\n\n    > **Note**\n    >\n    > Text\n    >\n    > ```py\n    > a\n    > ```")

    def test_compare_and_tabs(self):
        self.assertEqual(self.md('{{< compare >}}\n{{< compare-item title="A" >}}\none\n{{< /compare-item >}}\n'
                                 '{{< compare-item title="B" >}}\ntwo\n{{< /compare-item >}}\n{{< /compare >}}'),
                         "**A**\n\none\n\n**B**\n\ntwo")
        self.assertEqual(self.md('{{< tabs >}}{{< tab label="L" >}}x{{< /tab >}}{{< /tabs >}}'), "**L**\n\nx")

    def test_unknown_or_unbalanced_shortcodes_stop(self):
        for bad in ("{{< mystery >}}", '{{< fold "x" >}} never closed', "{{< /fold >}}", "{{< image"):
            with self.assertRaises(s.SyndicationError):
                self.md(bad)

    def test_links(self):
        out = self.md("[a](../other/) [b](../../ai-concept/x/#y) [c](/en/about/) [d](#part) [e](https://x.org/) [f](fig2.png)")
        for url in ("https://datasciocean.com/en/paper-intro/other/", "https://datasciocean.com/en/ai-concept/x/#y",
                    "https://datasciocean.com/en/about/", URL + "#part", "https://x.org/", ASSETS + "fig2.png"):
            self.assertIn(f"]({url})", out)

    def test_code_is_untouched(self):
        code = "```\n{{< image src=\"no.png\" >}} \\(x\\) [a](../b/)\n```\n\nInline `{{ x }}` and `[a](../b/)`"
        self.assertEqual(self.md(code), code)

    def test_math(self):
        body = "Let \\(a_b\\).\n\n$$x^2$$\n\n\\[ y \\]"
        self.assertEqual(self.md(body), "Let {% katex inline %} a_b {% endkatex %}.\n\n{% katex %}\nx^2\n{% endkatex %}"
                                        "\n\n{% katex %}\ny\n{% endkatex %}")
        self.assertEqual(self.md(body, "hashnode"), "Let \\\\(a_b\\\\).\n\n$$\nx^2\n$$\n\n$$\ny\n$$")
        self.assertIn("![value a_b here]", self.md('{{< image src="fig2.png" alt="value \\(a_b\\) here" >}}'))

    def test_literal_braces_do_not_run_as_liquid(self):
        self.assertEqual(self.md("Use {{ name }} now"), "Use &#123;&#123; name }} now")
        self.assertEqual(self.md("Use {{ name }} now", "hashnode"), "Use {{ name }} now")

    def test_leading_rule_removed_and_footer_added(self):
        self.write("---\n\nHello")
        self.assertEqual(s.to_markdown(self.page(), "devto"),
                         f"Hello\n\n---\n\n*Originally published at [DataSci Ocean]({URL}).*\n")

    def test_every_real_post_converts(self):
        real = Path(s.__file__).resolve().parent.parent
        done = 0
        for source in [*real.glob("content/posts/*/*/index.en.md"), *real.glob("content/tools/*/index.en.md")]:
            if s.parse_front_matter(source.read_text(encoding="utf-8"))[0].get("draft") is True:
                continue
            page = s.Page("/".join(source.parts[-3:-1]), real)
            with self.subTest(page.slug):
                for target in ("devto", "hashnode"):
                    self.assertNotIn("\x00", s.to_markdown(page, target))
                self.assertTrue(1 <= len(s.devto_tags(page.tags)) <= 4)
                done += 1
        self.assertGreater(done, 100)


class PayloadTest(Base):
    def test_tags(self):
        self.assertEqual(s.devto_tags(self.page().tags), ["llm", "agentharness", "texttosql", "agents"])
        self.assertEqual(s.devto_tags(["C++", "日本", "x" * 31, "C"]), ["c"])
        self.assertEqual(s.hashnode_tags(["Text-to-SQL", "text to sql", "AI"]),
                         [{"slug": "text-to-sql", "name": "Text-to-SQL"}, {"slug": "ai", "name": "AI"}])

    def test_devto(self):
        a = s.devto_payload(self.page(), False)["article"]
        self.assertEqual((a["published"], a["canonical_url"], a["main_image"], a["description"]),
                         (True, URL, ASSETS + "cover.png", "What it says."))
        self.assertNotIn("ai_disclosure_level", a)
        a = s.devto_payload(self.page(), True, ["One"], "some_ai")["article"]
        self.assertEqual((a["published"], a["tags"], a["ai_disclosure_level"]), (False, ["one"], "some_ai"))

    def test_hashnode(self):
        p = s.hashnode_payload(self.page(), PUB_ID, False)
        i = p["variables"]["input"]
        self.assertIn("publishPost", p["query"])
        self.assertEqual((i["publicationId"], i["originalArticleURL"], i["coverImage"], i["subtitle"]),
                         (PUB_ID, URL, ASSETS + "cover.png", "A subtitle"))
        p = s.hashnode_payload(self.page(), PUB_ID, True)
        i = p["variables"]["input"]
        self.assertIn("createDraft", p["query"])
        self.assertEqual(i["coverImageOptions"], {"coverImageURL": ASSETS + "cover.png"})
        self.assertFalse({"coverImage", "metaDescription"} & set(i))  # not fields of CreateDraftInput


class PublishTest(Base):
    def test_default_is_a_dry_run(self):
        self.keys()
        for flags in ((), ("--draft",), ("--force",)):
            code, out = self.cli(*flags)
            self.assertEqual(code, 0)
            self.assertIn("dry run", out)
        self.assertEqual((self.requests, self.log.exists()), ([], False))

    def test_publish_both_then_skip_then_force(self):
        self.keys()
        dev, hashn = {"url": "https://dev.to/u/demo"}, {"data": {"publishPost": {"post": {"id": "1", "url": "https://h.dev/demo"}}}}
        self.answers = [dev, hashn]
        self.assertEqual(self.cli("--confirm")[0], 0)
        first, second = self.requests
        self.assertEqual((first.full_url, first.get_method(), first.get_header("Api-key")), (s.DEVTO_API, "POST", DEVTO_KEY))
        self.assertTrue(json.loads(first.data)["article"]["published"])
        self.assertEqual((second.full_url, second.get_header("Authorization")), (s.HASHNODE_API, f"Bearer {HASH_KEY}"))
        self.assertEqual([(e["slug"], e["platform"], e["status"], e["url"]) for e in self.entries()],
                         [("paper-intro/demo", "devto", "published", dev["url"]),
                          ("paper-intro/demo", "hashnode", "published", "https://h.dev/demo")])
        self.assertRegex(self.entries()[0]["published_at"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")

        code, out = self.cli("--confirm")
        self.assertEqual((code, len(self.requests), out.count("already posted")), (0, 2, 2))
        self.answers = [dev]
        self.assertEqual(self.cli("--confirm", "--force", "--platform", "devto")[0], 0)
        self.assertEqual(len(self.entries()), 3)

    def test_drafts(self):
        self.keys()
        self.answers = [{"url": "https://dev.to/u/tmp"}, {"data": {"createDraft": {"draft": {"id": "d1"}}}}]
        self.assertEqual(self.cli("--draft", "--confirm")[0], 0)
        self.assertFalse(json.loads(self.requests[0].data)["article"]["published"])
        self.assertEqual([(e["status"], e["published_at"]) for e in self.entries()], [("draft", None)] * 2)
        self.assertEqual(self.entries()[1]["url"], "https://hashnode.com/draft/d1")
        self.assertIn("a draft exists", self.cli("--confirm")[1])  # publishing now would duplicate it
        self.assertEqual(len(self.requests), 2)

    def test_missing_keys(self):
        code, out = self.cli("--confirm")
        self.assertEqual((code, self.requests), (1, []))
        self.assertIn("missing DEVTO_API_KEY", out)
        self.keys("DEVTO_API_KEY")
        self.answers = [{"url": "https://dev.to/u/demo"}]
        self.assertEqual(self.cli("--confirm")[0], 0)  # Hashnode is optional
        self.assertEqual(self.cli("--confirm", "--platform", "hashnode")[0], 1)

    def test_one_failure_does_not_stop_or_log_the_other(self):
        self.keys()
        body = io.BytesIO(f"bad key {DEVTO_KEY}".encode())
        self.answers = [urllib.error.HTTPError(s.DEVTO_API, 401, "no", {}, body),
                        {"data": {"publishPost": {"post": {"url": "https://h.dev/demo"}}}}]
        code, out = self.cli("--confirm")
        self.assertEqual((code, [e["platform"] for e in self.entries()]), (1, ["hashnode"]))
        self.assertIn("HTTP 401: bad key ***", out)

    def test_bad_answers_are_failures(self):
        self.keys()
        pro = {"errors": [{"message": "Publication does not have an active Pro plan."}], "data": None}
        for platform, answer, text in (("hashnode", pro, "hashnode.com/pro"), ("hashnode", {"data": None}, "no post"),
                                       ("devto", b"<html>", "unexpected answer"), ("devto", {}, "no URL"),
                                       ("devto", TimeoutError("timed out"), "may still have gone through")):
            with self.subTest(text):
                self.answers = [answer]
                code, out = self.cli("--confirm", "--platform", platform)
                self.assertEqual((code, self.entries()), (1, []))
                self.assertIn(text, out)

    def test_hashnode_size_limit(self):
        self.keys()
        self.write("x" * s.HASHNODE_REQUEST_MAX)
        self.assertIn("100 KB", self.cli("--confirm", "--platform", "hashnode")[1])
        self.assertEqual(self.requests, [])

    def test_broken_log_blocks_sending(self):
        self.keys()
        self.log.write_text("{oops")
        code, out = self.cli("--confirm")
        self.assertEqual((code, self.requests, self.log.read_text()), (1, [], "{oops"))

    def test_unlogged_success_is_reported(self):
        self.keys()
        self.answers = [{"url": "https://dev.to/u/demo"}]
        with mock.patch.object(s, "add_entry", side_effect=OSError("disk full")):
            code, out = self.cli("--confirm", "--platform", "devto")
        self.assertEqual(code, 1)
        self.assertIn("NOT logged", out)


class EnvAndHttpTest(Base):
    def test_env_file(self):
        self.env.write_text("# c\nexport DEVTO_API_KEY='a#b' # note\nHASHNODE_API_KEY=plain # note\n"
                            "HASHNODE_PUBLICATION_ID=\nOTHER_SECRET=zzz\n")
        self.assertEqual(s.load_env(self.env), {"DEVTO_API_KEY": "a#b", "HASHNODE_API_KEY": "plain"})
        with mock.patch.dict(os.environ, {"DEVTO_API_KEY": "from-shell"}):
            self.assertEqual(s.load_env(self.env)["DEVTO_API_KEY"], "from-shell")
        self.assertEqual(s.load_env(self.root / "none"), {})

    def test_example_file_lists_every_key_without_values(self):
        lines = [ln for ln in (Path(__file__).resolve().parent.parent / ".env.example").read_text().splitlines()
                 if ln and not ln.startswith("#")]
        self.assertEqual(sorted(lines), sorted(f"{k}=" for k in s.ENV_KEYS))


class RedirectTest(unittest.TestCase):
    def test_redirect_is_an_error_and_does_not_forward_the_key(self):
        seen = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                seen.append(self.path)
                self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(301)
                self.send_header("Location", "/elsewhere")
                self.end_headers()

            def do_GET(self):
                seen.append(self.path)
                self.send_response(200)
                self.end_headers()

            def log_message(self, *_):
                pass

        server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with mock.patch.dict(os.environ, {"no_proxy": "127.0.0.1"}), \
                    self.assertRaisesRegex(s.SyndicationError, "HTTP 301"):
                s.http_json(f"http://127.0.0.1:{server.server_port}/api", b"{}", {"Authorization": "x"}, {})
        finally:
            server.shutdown()
            server.server_close()
        self.assertEqual(seen, ["/api"])


if __name__ == "__main__":
    unittest.main()
