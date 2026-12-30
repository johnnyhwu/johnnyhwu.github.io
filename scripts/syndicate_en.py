#!/usr/bin/env python3
"""Cross-post an English post or tool page to Dev.to and Hashnode, always pointing back to the canonical URL.

  python3 scripts/syndicate_en.py paper-intro/harness-tax                     # dry run: no network, no log
  python3 scripts/syndicate_en.py paper-intro/harness-tax --draft --confirm   # create drafts
  python3 scripts/syndicate_en.py paper-intro/harness-tax --confirm           # publish

Credentials come from the environment or .env (see .env.example) and are never printed. Everything sent is recorded in
seo/syndication_log.json; an item already there is skipped unless --force is given. Standard library only.
Exit 0 = done (or dry run), 1 = something failed, 2 = bad arguments.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import textwrap
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://datasciocean.com"
SITE_NAME = "DataSci Ocean"
LOG_PATH = ROOT / "seo" / "syndication_log.json"

DEVTO_API = "https://dev.to/api/articles"
# gql.hashnode.com was retired in 2026 (it redirects to an announcement page); this is the documented endpoint.
HASHNODE_API = "https://gql-beta.hashnode.com/"
USER_AGENT = "syndicate-en/1.0"

DEVTO_KEYS = ("DEVTO_API_KEY",)
HASHNODE_KEYS = ("HASHNODE_API_KEY", "HASHNODE_PUBLICATION_ID")
ENV_KEYS = DEVTO_KEYS + HASHNODE_KEYS

DEVTO_TITLE_MAX = 128
HASHNODE_REQUEST_MAX = 100 * 1024

# Established Dev.to tags for our longest or most common ones; anything else is lowercased and stripped to a-z0-9.
DEVTO_TAG_ALIASES = {
    "large language model": "llm",
    "retrieval-augmented generation": "rag",
    "single-agent": "agents",
    "multi-agent": "agents",
    "coding agent": "agents",
    "python tip": "python",
}
DEFAULT_TAGS = ["AI", "Programming"]  # for pages without tags (tools)


class SyndicationError(Exception):
    """An expected failure, shown to the user without a traceback."""


# --- Source page ------------------------------------------------------------------------------------------------


def _scalar(value: str):
    value = value.strip()
    if value.startswith("[") and value.endswith("]"):
        return [_scalar(m) for m in re.findall(r'"(?:\\.|[^"\\])*"|\'(?:\'\'|[^\'])*\'|[^,\s][^,]*', value[1:-1])]
    if len(value) >= 2 and value[0] == value[-1] == '"':
        return re.sub(r'\\(["\\])', r"\1", value[1:-1])
    if len(value) >= 2 and value[0] == value[-1] == "'":
        return value[1:-1].replace("''", "'")
    return {"true": True, "false": False}.get(value.lower(), value)


def parse_front_matter(text: str) -> tuple[dict, str]:
    """Read the YAML subset our posts use: top-level scalars, inline lists and `- item` lists (nested maps ignored)."""
    m = re.match(r"\ufeff?---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)", text, re.S)
    if not m:
        raise SyndicationError("no YAML front matter found")
    fm: dict = {}
    key = None
    for line in m.group(1).splitlines():
        top = re.match(r"([A-Za-z_][\w-]*):(?:\s+(.*)|\s*)$", line)
        item = re.match(r"\s*-\s+(.*)$", line)
        if top:
            key = top.group(1)
            fm[key] = _scalar(top.group(2)) if top.group(2) else []
        elif item and key and isinstance(fm[key], list):
            fm[key].append(_scalar(item.group(1)))
    return fm, text[m.end():]


def normalize_slug(raw: str) -> str:
    """Accept `section/slug`, a content path or a site URL; return `section/slug`."""
    slug = raw.strip()
    if slug.startswith(SITE):
        slug = urllib.parse.urlsplit(slug).path
    slug = re.sub(r"/index\.[\w-]+\.md$", "", slug).strip("/")
    slug = re.sub(r"^(content/)?(posts/|en/)?", "", slug)
    if not re.fullmatch(r"[A-Za-z0-9_][\w.-]*/[A-Za-z0-9_][\w.-]*", slug):
        raise SyndicationError(f"expected <section>/<slug>, got {raw!r}")
    return slug


class Page:
    def __init__(self, slug: str, root: Path = ROOT):
        self.slug = normalize_slug(slug)
        self.section, self.name = self.slug.split("/")
        self.is_tool = self.section == "tools"
        self.dir = root / "content" / ("" if self.is_tool else "posts") / self.slug
        source = self.dir / "index.en.md"
        if not source.is_file():
            raise SyndicationError(f"{source.relative_to(root)} not found")
        self.meta, self.body = parse_front_matter(source.read_text(encoding="utf-8"))
        if self.meta.get("draft") is True:
            raise SyndicationError(f"{self.slug} is a draft; publish it on the blog first")
        self.title = str(self.meta.get("title") or "")
        if not self.title:
            raise SyndicationError(f"{self.slug} has no title")
        self.description = str(self.meta.get("description") or "")
        path = str(self.meta.get("url") or self.slug).replace(":contentbasename", self.name).strip("/")
        path = re.sub(r"^en/", "", path)
        self.canonical_url = f"{SITE}/en/{path}/"
        # Hugo publishes bundle files once, under the default-language path (no /en/).
        self.asset_base = f"{SITE}/{path}/"
        tags = self.meta.get("tags")
        self.tags = [str(t) for t in tags] if isinstance(tags, list) else []

    def asset_url(self, name: str) -> str:
        if re.match(r"https?://", name):
            return name
        if name.startswith("/"):
            return SITE + urllib.parse.quote(name)
        name = re.sub(r"^\./", "", name)
        if not (self.dir / name).is_file():
            raise SyndicationError(f"{self.slug}: {name} does not exist in the post folder")
        return self.asset_base + urllib.parse.quote(name)

    @property
    def cover_url(self) -> str:
        cover = self.meta.get("featuredImage")
        return self.asset_url(str(cover)) if cover else ""


# --- Hugo -> Markdown --------------------------------------------------------------------------------------------

SHORTCODE_RE = re.compile(r"\{\{(?P<open>[<%])\s*(?P<close>/?)\s*(?P<name>[A-Za-z][\w-]*)(?P<args>.*?)\s*/?\s*[>%]\}\}", re.S)
ARG_RE = re.compile(r'(?:([\w-]+)=)?(?:"((?:\\.|[^"\\])*)"|`([^`]*)`|([^\s"`]+))')
STASH_RE = re.compile(r"\x00([CM])(\d+)\x00")
LEAF = {"image", "diagram", "widget", "agent-cost"}
PAIRED = {"kpi-grid", "kpi", "fold", "admonition", "compare", "compare-item", "tabs", "tab"}


class Converter:
    """Turn a page body into standard Markdown. `target` only decides how math and literal braces are written:
    devto (KaTeX Liquid tags) or hashnode ($$ and \\\\( \\\\))."""

    def __init__(self, page: Page, target: str):
        if target not in ("devto", "hashnode"):
            raise ValueError(target)
        self.page = page
        self.target = target
        self.stash: list[str] = []

    def convert(self) -> str:
        text = self.page.body.replace("\r\n", "\n").replace("\x00", "")
        text = self._protect_code(text)
        text = self._protect_math(text)
        text = self._shortcodes(text)
        text = self._links(text)
        text = re.sub(r"^(#{1,6} .*?)[ \t]*\{#[\w-]+\}[ \t]*$", r"\1", text, flags=re.M)
        text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
        if self.target == "devto":  # literal {{ or {% would be run as Liquid
            text = re.sub(r"\{\{|\{%", lambda m: m.group().replace("{", "&#123;"), text)
        text = re.sub(r"\n{3,}", "\n\n", self._tidy(text)).strip()
        text = re.sub(r"\A(?:-{3,}\s*\n+)+", "", text)  # a leading --- would be read as front matter
        text = self._restore(text)
        return f"{text}\n\n{self.footer()}\n"

    def footer(self) -> str:
        return f"---\n\n*Originally published at [{SITE_NAME}]({self.page.canonical_url}).*"

    # Code and math are set aside first, so nothing inside them is rewritten.

    def _keep(self, kind: str, value: str) -> str:
        self.stash.append(value)
        return f"\x00{kind}{len(self.stash) - 1}\x00"

    def _protect_code(self, text: str) -> str:
        out: list[str] = []
        block: list[str] | None = None
        fence = indent = ""
        for line in text.split("\n"):
            if block is None:
                m = re.match(r"([ \t]*(?:>[ \t]?)*)(`{3,}|~{3,})([^`]*)$", line)
                if m:
                    indent, fence = m.group(1), m.group(2)
                    block = [fence + re.sub(r"\s*\{.*\}\s*$", "", m.group(3)).strip()]  # drop Hugo {lineNos=...}
                else:
                    out.append(line)
                continue
            body = line[len(indent):] if line.startswith(indent) else line.lstrip()
            if re.fullmatch(re.escape(fence[0]) + "{%d,}" % len(fence), body.strip()):
                block.append(fence)
                out.append(indent + self._keep("C", "\n".join(block)))
                block = None
            else:
                block.append(body)
        if block is not None:
            raise SyndicationError(f"{self.page.slug}: unclosed code fence")
        return re.sub(r"(?<!`)(`+)(?!`)((?:(?!\n[ \t]*\n).)+?)(?<!`)\1(?!`)", lambda m: self._keep("C", m.group()),
                      "\n".join(out), flags=re.S)

    def _protect_math(self, text: str) -> str:
        def put(m: re.Match) -> str:
            block = m.group(1) if m.group(1) is not None else m.group(2)
            return self._keep("M", self._math(block, True) if block is not None else self._math(m.group(3), False))

        return re.sub(r"\$\$(.+?)\$\$|\\\[(.+?)\\\]|\\\((.+?)\\\)", put, text, flags=re.S)

    def _math(self, tex: str, block: bool) -> str:
        lines = [ln.strip() for ln in tex.strip().split("\n") if ln.strip()]
        if self.target == "devto":
            safe = "\n".join(lines).replace("{{", "{ {").replace("{%", "{ %")
            return f"{{% katex %}}\n{safe}\n{{% endkatex %}}" if block else f"{{% katex inline %}} {' '.join(safe.split())} {{% endkatex %}}"
        return "$$\n" + "\n".join(lines) + "\n$$" if block else rf"\\({' '.join(lines)}\\)"

    def _restore(self, text: str) -> str:
        """Put code and math back, repeating the line's indent or `> ` prefix on every line of a block."""
        for _ in range(5):
            if not STASH_RE.search(text):
                return text
            out = []
            for line in text.split("\n"):
                prefix = re.match(r"[ \t]*(?:>[ \t]?)*", line).group()
                out.append(STASH_RE.sub(lambda m: self.stash[int(m.group(2))].replace("\n", "\n" + prefix), line))
            text = "\n".join(out)
        raise SyndicationError("nested code or math could not be restored")

    def _plain(self, text: str) -> str:
        """One line of plain text (for alt text and titles): no links, emphasis or placeholders."""
        def raw(m: re.Match) -> str:
            value = self.stash[int(m.group(2))]
            return re.sub(r"\{% (?:end)?katex(?: inline)? %\}|^\$\$|\$\$$|\\\\[()]|`", "", value).strip()

        text = STASH_RE.sub(raw, STASH_RE.sub(raw, text))
        text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text).replace("**", "")
        return " ".join(text.split())

    def _tidy(self, text: str) -> str:
        return "\n".join(ln.rstrip() if not ln.endswith("  ") or not ln.strip() else ln for ln in text.split("\n"))

    # Shortcodes

    def _shortcodes(self, text: str) -> str:
        rendered, pos = self._render_until(text, 0, None)
        if re.search(r"\{\{[<%]", rendered):
            raise SyndicationError(f"{self.page.slug}: a shortcode could not be parsed")
        return rendered

    def _render_until(self, text: str, pos: int, closing: str | None) -> tuple[str, int]:
        out = ""
        while True:
            m = SHORTCODE_RE.search(text, pos)
            if not m:
                if closing:
                    raise SyndicationError(f"{self.page.slug}: {closing} shortcode is never closed")
                return out + text[pos:], len(text)
            out += text[pos:m.start()]
            name = m.group("name")
            pos = m.end()
            if m.group("close"):
                if name != closing:
                    raise SyndicationError(f"{self.page.slug}: unexpected closing shortcode {name}")
                return out, pos
            named, positional = self._args(m.group("args"))
            inner = ""
            if name in PAIRED:
                inner, pos = self._render_until(text, pos, name)
                inner = textwrap.dedent(inner.strip("\n")).strip()
            elif name not in LEAF:
                # Stop instead of posting broken text on another site.
                raise SyndicationError(f"{self.page.slug}: no Markdown conversion for the {name!r} shortcode")
            block = getattr(self, "_sc_" + name.replace("-", "_"))(named, positional, inner)
            indent = out[out.rfind("\n") + 1:]
            out += block.replace("\n", "\n" + indent) if not indent.strip() else block

    @staticmethod
    def _args(raw: str) -> tuple[dict, list]:
        named, positional = {}, []
        for key, quoted, tick, bare in ARG_RE.findall(raw):
            value = re.sub(r'\\(["\\])', r"\1", quoted) if quoted else tick or bare
            if key:
                named[key] = value
            else:
                positional.append(value)
        return named, positional

    @staticmethod
    def _arg(named: dict, positional: list, key: str, index: int, default: str = "") -> str:
        return named.get(key) or (positional[index] if len(positional) > index else "") or default

    def _picture(self, url: str, alt: str, caption: str) -> str:
        alt = (self._plain(alt) or self._plain(caption) or "Figure").replace("[", r"\[").replace("]", r"\]")
        return f"![{alt}]({url})" + (f"\n\n*{caption.strip()}*" if caption.strip() else "")

    def _sc_image(self, named, positional, _inner):
        src = self._arg(named, positional, "src", 0)
        return self._picture(self.page.asset_url(src), self._arg(named, positional, "alt", 1),
                             self._arg(named, positional, "caption", 2))

    def _sc_diagram(self, named, _positional, _inner):
        return self._picture(self.page.asset_url(named.get("desktop") or named.get("src") or ""), "",
                             named.get("caption", ""))

    def _sc_kpi_grid(self, _named, _positional, inner):
        return re.sub(r"\n\s*\n(?=- \*\*)", "\n", inner)

    def _sc_kpi(self, named, _positional, inner):
        note = " ".join(inner.split())
        return f"- **{named.get('value', '')}**: {named.get('label', '')}" + (f". {note}" if note else "")

    def _sc_fold(self, named, positional, inner):
        return f"**{self._arg(named, positional, 'title', 0, 'More details')}**\n\n{inner}"

    def _sc_admonition(self, named, positional, inner):
        kind = self._arg(named, positional, "type", 0, "note")
        title = self._arg(named, positional, "title", 1, kind.capitalize())
        return self._quote(f"**{title}**\n\n{inner}")

    def _sc_compare(self, _named, _positional, inner):
        return inner

    def _sc_compare_item(self, named, _positional, inner):
        return f"**{named.get('title', '')}**\n\n{inner}\n" if named.get("title") else inner + "\n"

    def _sc_tabs(self, _named, _positional, inner):
        return inner

    def _sc_tab(self, named, positional, inner):
        return f"**{self._arg(named, positional, 'label', 0, 'Tab')}**\n\n{inner}\n"

    def _sc_widget(self, named, positional, _inner):
        name = self._arg(named, positional, "name", 0)
        links = [("Open it in the original article", self.page.canonical_url)]
        if named.get("tool"):
            links.append(("or use the standalone calculator",
                          f"{SITE}/en/tools/agent-cost/?calc={urllib.parse.quote(named['tool'])}"))
        return self._cta(named.get("title") or name.replace("-", " "), named.get("hint", ""), links)

    def _sc_agent_cost(self, _named, _positional, _inner):
        return self._cta(self.page.title, "The calculator runs in the browser.",
                         [("Open the calculator", self.page.canonical_url)])

    def _cta(self, title: str, hint: str, links: list) -> str:
        title = re.sub(r"^Interactive:\s*", "", title)
        hint = hint.rstrip(".") + ". " if hint else ""
        return self._quote(f"**▶ Interactive: {title}**\n\n{hint}" + ", ".join(f"[{t}]({u})" for t, u in links) + ".")

    @staticmethod
    def _quote(text: str) -> str:
        return "\n".join(f"> {ln}".rstrip() for ln in text.split("\n"))

    def _links(self, text: str) -> str:
        def fix(m: re.Match) -> str:
            bang, label, url, title = m.group(1), m.group(2), m.group(3), m.group(4) or ""
            if re.match(r"[a-zA-Z][\w+.-]*:", url):
                return m.group()
            is_file = not url.startswith(("#", "/", "..")) and (self.page.dir / url).is_file()
            if bang:
                return self._picture(self.page.asset_url(url), label, "")
            if is_file:
                return f"[{label}]({self.page.asset_url(url)}{title})"
            if url.startswith(("#", "/", "./", "../")):
                return f"[{label}]({urllib.parse.urljoin(self.page.canonical_url, url)}{title})"
            return m.group()

        return re.sub(r'(!?)\[((?:\\.|[^\[\]\\])*)\]\(([^()\s]+)(\s+"[^"]*")?\)', fix, text)


def to_markdown(page: Page, target: str) -> str:
    return Converter(page, target).convert()


# --- Tags and payloads -------------------------------------------------------------------------------------------


def devto_tags(tags: list) -> list:
    """At most 4 unique tags of lowercase letters and digits (max 30 characters each)."""
    out: list[str] = []
    for tag in tags or DEFAULT_TAGS:
        clean = DEVTO_TAG_ALIASES.get(tag.strip().lower()) or re.sub(r"[^a-z0-9]", "", tag.lower())
        if clean and len(clean) <= 30 and clean not in out:
            out.append(clean)
    return out[:4]


def hashnode_tags(tags: list) -> list:
    out: dict[str, str] = {}
    for tag in tags or DEFAULT_TAGS:
        slug = re.sub(r"[^a-z0-9]+", "-", tag.lower()).strip("-")
        if slug:
            out.setdefault(slug, tag.strip())
    return [{"slug": s, "name": n} for s, n in list(out.items())[:15]]


def devto_payload(page: Page, draft: bool, tags: list | None = None, ai_disclosure: str | None = None) -> dict:
    article = {
        "title": page.title[:DEVTO_TITLE_MAX],
        "body_markdown": to_markdown(page, "devto"),
        "published": not draft,
        "canonical_url": page.canonical_url,
        "description": page.description,
        "tags": devto_tags(tags or page.tags),
    }
    if page.cover_url:
        article["main_image"] = page.cover_url
    if ai_disclosure:
        article["ai_disclosure_level"] = ai_disclosure
    return {"article": article}


HASHNODE_PUBLISH = "mutation PublishPost($input: PublishPostInput!) { publishPost(input: $input) { post { id url } } }"
HASHNODE_DRAFT = "mutation CreateDraft($input: CreateDraftInput!) { createDraft(input: $input) { draft { id } } }"


def hashnode_payload(page: Page, publication_id: str, draft: bool, tags: list | None = None) -> dict:
    """The two mutations name the cover and SEO fields differently."""
    data: dict = {
        "publicationId": publication_id,
        "title": page.title,
        "contentMarkdown": to_markdown(page, "hashnode"),
        "originalArticleURL": page.canonical_url,
        "tags": hashnode_tags(tags or page.tags),
    }
    if page.meta.get("subtitle"):
        data["subtitle"] = str(page.meta["subtitle"])
    if draft:
        data["metaTags"] = {"description": page.description}
        if page.cover_url:
            data["coverImageOptions"] = {"coverImageURL": page.cover_url}
    else:
        data["metaDescription"] = page.description
        if page.cover_url:
            data["coverImage"] = page.cover_url
    return {"query": HASHNODE_DRAFT if draft else HASHNODE_PUBLISH, "variables": {"input": data}}


# --- Credentials and HTTP ----------------------------------------------------------------------------------------


def load_env(path: Path) -> dict:
    """The allow-listed keys from .env; a real environment variable wins. Values must never be printed."""
    env: dict[str, str] = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            m = re.match(r"\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$", line)
            if not m or m.group(1) not in ENV_KEYS:
                continue
            value = m.group(2)
            quoted = re.match(r"(['\"])(.*?)\1\s*(?:#.*)?$", value)
            env[m.group(1)] = quoted.group(2) if quoted else re.sub(r"(?:^|\s+)#.*$", "", value)
    env.update({k: os.environ[k] for k in ENV_KEYS if os.environ.get(k)})
    return {k: v for k, v in env.items() if v}


def redact(text: str, env: dict) -> str:
    for value in sorted(env.values(), key=len, reverse=True):
        text = text.replace(value, "***")
    return text


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """urllib would replay a redirected POST as a GET, credentials included. Treat any redirect as an error."""

    def redirect_request(self, *args, **kwargs):
        return None


def http_json(url: str, data: bytes, headers: dict, env: dict) -> dict:
    """The only function that touches the network. No retries: a repeated POST could publish twice."""
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"User-Agent": USER_AGENT, "Accept": "application/json", **headers})
    host = urllib.parse.urlsplit(url).netloc
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=60) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as e:
        detail = redact(e.read(2000).decode("utf-8", "replace"), env)
        raise SyndicationError(f"{host} answered HTTP {e.code}: {' '.join(detail.split())[:400]}") from None
    except OSError as e:
        reason = redact(str(getattr(e, "reason", e)), env)
        raise SyndicationError(f"{host}: {reason}. The post may still have gone through; "
                               "check the site before trying again.") from None
    try:
        result = json.loads(raw)
    except ValueError:
        result = None
    if not isinstance(result, dict):
        raise SyndicationError(f"{host}: unexpected answer. Check the site before trying again.")
    return result


def send_devto(page: Page, env: dict, draft: bool, tags: list | None, ai_disclosure: str | None) -> str:
    body = json.dumps(devto_payload(page, draft, tags, ai_disclosure)).encode()
    result = http_json(DEVTO_API, body, {"Content-Type": "application/json", "api-key": env["DEVTO_API_KEY"],
                                         "Accept": "application/vnd.forem.api-v1+json"}, env)
    for warning in result.get("warnings") or []:
        print(f"  Dev.to warning: {redact(str(warning), env)[:300]}")
    if not result.get("url"):
        raise SyndicationError("dev.to returned no URL. Check the site before trying again.")
    return result["url"]


def send_hashnode(page: Page, env: dict, draft: bool, tags: list | None, _ai_disclosure: str | None) -> str:
    body = json.dumps(hashnode_payload(page, env["HASHNODE_PUBLICATION_ID"], draft, tags), ensure_ascii=False).encode()
    if len(body) > HASHNODE_REQUEST_MAX:
        raise SyndicationError(f"Hashnode accepts at most 100 KB per request; this post needs {len(body) // 1024} KB")
    result = http_json(HASHNODE_API, body, {"Content-Type": "application/json",
                                            "Authorization": f"Bearer {env['HASHNODE_API_KEY']}"}, env)
    if result.get("errors"):
        messages = "; ".join(str(e.get("message")) for e in result["errors"])
        hint = " (the Hashnode API needs a Pro publication: https://hashnode.com/pro)" if "Pro plan" in messages else ""
        raise SyndicationError(f"Hashnode: {redact(messages, env)[:400]}{hint}")
    data = result.get("data") or {}
    if draft:
        draft_id = ((data.get("createDraft") or {}).get("draft") or {}).get("id")
        url = f"https://hashnode.com/draft/{draft_id}" if draft_id else ""
    else:
        url = ((data.get("publishPost") or {}).get("post") or {}).get("url")
    if not url:
        raise SyndicationError("Hashnode returned no post. Check the site before trying again.")
    return url


# --- Log ---------------------------------------------------------------------------------------------------------


def read_log(path: Path) -> list:
    if not path.is_file():
        return []
    try:
        entries = json.loads(path.read_text(encoding="utf-8"))
    except ValueError:
        entries = None
    if not isinstance(entries, list) or not all(isinstance(e, dict) for e in entries):
        raise SyndicationError(f"{path.name} is not a JSON list; fix it first (it prevents double posting)")
    return entries


def find_entry(path: Path, slug: str, platform: str) -> dict | None:
    return next((e for e in reversed(read_log(path)) if e.get("slug") == slug and e.get("platform") == platform), None)


def add_entry(path: Path, slug: str, platform: str, url: str, draft: bool = False) -> None:
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    entries = read_log(path) + [{"slug": slug, "platform": platform, "status": "draft" if draft else "published",
                                 "url": url, "published_at": None if draft else now}]
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(entries, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def record(path: Path, slug: str, platform: str, url: str, draft: bool = False) -> None:
    """Log a successful post. If that fails, say so loudly: the next run would post it again."""
    try:
        add_entry(path, slug, platform, url, draft)
    except (OSError, SyndicationError) as e:
        raise SyndicationError(f"{platform} accepted the post ({url}) but it was NOT logged: {e}. Add it by hand.") from None


def already_sent(path: Path, slug: str, platform: str, force: bool) -> bool:
    entry = find_entry(path, slug, platform)
    if not entry or force:
        return False
    if entry.get("status") == "draft":
        print(f"{platform}: skipped, a draft exists at {entry.get('url')}. Publish it there, or use --force to send a new one.")
    else:
        print(f"{platform}: skipped, already posted at {entry.get('url')}. Use --force to post it again.")
    return True


# --- Command line ----------------------------------------------------------------------------------------------------

PLATFORMS = {"devto": (DEVTO_KEYS, send_devto), "hashnode": (HASHNODE_KEYS, send_hashnode)}


def run(args) -> int:
    page = Page(args.slug)
    env = load_env(args.env_file)
    tags = [t for t in (args.tags or "").split(",") if t.strip()] or None
    chosen = list(PLATFORMS) if args.platform == "all" else [args.platform]
    mode = "draft" if args.draft else "publish"
    print(f"{page.title}\n  canonical: {page.canonical_url}\n  mode: {mode}{'' if args.confirm else ' (dry run: nothing is sent or logged)'}")
    failed = sent = skipped = 0
    for name in chosen:
        keys, send = PLATFORMS[name]
        if already_sent(args.log, page.slug, name, args.force):
            skipped += 1
            continue
        missing = [k for k in keys if k not in env]
        if not args.confirm:
            payload = (devto_payload(page, args.draft, tags, args.ai_disclosure) if name == "devto"
                       else hashnode_payload(page, "<HASHNODE_PUBLICATION_ID>", args.draft, tags))
            size = len(json.dumps(payload, ensure_ascii=False).encode())
            shown = devto_tags(tags or page.tags) if name == "devto" else [t["slug"] for t in hashnode_tags(tags or page.tags)]
            print(f"{name}: would {mode} {size // 1024} KB, tags {', '.join(shown)}, cover {page.cover_url or 'none'}"
                  + (f"; still missing {', '.join(missing)}" if missing else ""))
            if name == "hashnode" and size > HASHNODE_REQUEST_MAX:
                print("  warning: over Hashnode's 100 KB request limit, so it would be rejected")
            if args.show_body:
                print("\n" + to_markdown(page, name))
            continue
        if missing:
            print(f"{name}: not sent, missing {', '.join(missing)} (see .env.example)")
            failed += args.platform != "all"
            continue
        try:
            url = send(page, env, args.draft, tags, args.ai_disclosure)
            sent += 1
            print(f"{name}: {'draft created' if args.draft else 'published'} at {url}")
            record(args.log, page.slug, name, url, args.draft)
        except SyndicationError as e:
            print(f"{name}: FAILED. {e}", file=sys.stderr)
            failed += 1
    if not args.confirm:
        print("Add --confirm to send.")
        return 0
    if sent:
        print(f"Commit {args.log.name} so that other sessions do not post this again.")
    return 1 if failed or not (sent or skipped) else 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("slug", help="e.g. paper-intro/harness-tax or tools/agent-cost")
    parser.add_argument("--platform", choices=["all", *PLATFORMS], default="all")
    parser.add_argument("--draft", action="store_true", help="create drafts instead of public posts")
    parser.add_argument("--confirm", action="store_true", help="really send; without it everything is a dry run")
    parser.add_argument("--force", action="store_true", help="send again even if the log has it")
    parser.add_argument("--tags", help="comma-separated tags to use instead of the page's own")
    parser.add_argument("--ai-disclosure", choices=["not_disclosed", "no_ai", "some_ai", "fully_autonomous"],
                        help="Dev.to's AI usage label")
    parser.add_argument("--show-body", action="store_true", help="print the converted Markdown (dry run)")
    parser.add_argument("--env-file", type=Path, default=ROOT / ".env")
    parser.add_argument("--log", type=Path, default=LOG_PATH, help=argparse.SUPPRESS)
    return parser


def main(argv: list | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return run(args)
    except SyndicationError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
