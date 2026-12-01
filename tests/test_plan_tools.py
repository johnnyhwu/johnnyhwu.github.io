"""Tests for the Step 3 / Step 4 plan tooling: validate_plan.py, views.py, brief.py and render_post.py.

Run from the repo root:  uv run python -m unittest discover -s tests -v
They use the tiny fixture in tests/fixtures/mini (a zh plan, its en twin, an article, a manifest) and need no network.
"""
import copy
import json
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / "tests" / "fixtures" / "mini"
PLANNER = ROOT / ".agents" / "skills" / "blog-planner" / "scripts"
PUBLISHER = ROOT / ".agents" / "skills" / "hugo-publisher" / "scripts"
sys.path.insert(0, str(PLANNER))
sys.path.insert(0, str(PUBLISHER))
import render_post  # noqa: E402


def make_png(path, w, h):
    raw = b"".join(b"\x00" + b"\xff" * (w * 3) for _ in range(h))

    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    Path(path).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                           + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, ignore_errors=True)
        self.base = self.tmp / "base"
        shutil.copytree(FIX, self.base)
        make_png(self.base / "img-001.png", 1000, 500)
        self.zh = json.loads((self.base / "post.zh.json").read_text(encoding="utf-8"))
        self.en = json.loads((self.base / "post.en.json").read_text(encoding="utf-8"))

    def write(self, name, obj):
        p = self.base / name
        p.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
        return p

    def run_cli(self, script, *args):
        r = subprocess.run([sys.executable, str(script), *map(str, args)], capture_output=True, text=True, cwd=ROOT)
        return r.returncode, r.stdout + r.stderr

    def validate(self, plan=None, stage="draft", en=None, article=None):
        article = article or self.base / "article.md"
        common = ["--article", article, "--manifest", self.base / "image-manifest.json"]
        if en is not None:
            return self.run_cli(PLANNER / "validate_plan.py", self.write("e.json", en), "--zh",
                                self.write("z.json", plan or self.zh), *common)
        return self.run_cli(PLANNER / "validate_plan.py", self.write("p.json", plan or self.zh), "--stage", stage, *common)


class TestValidate(Base):
    def _as_table(self, extent, keep_figure):
        plan = json.loads(json.dumps(self.zh))
        fig = next(b for b in plan["blocks"] if b["id"] == "s2.b2")
        table = {"id": "s2.t1" if keep_figure else "s2.b2", "section": "s2", "type": "table", "layer": "main",
                 "origin": "source", "ledger": ["L7"], "headers": ["左", "右"], "rows": [["知識圖譜", "流程圖"]],
                 "source_figure": "img-001", "extent": extent, "caption": "圖 1 — 知識與流程。"}
        i = plan["blocks"].index(fig)
        if keep_figure:
            plan["blocks"].insert(i, table)
            led = next(x for x in plan["ledger"] if x["id"] == "L7")
            led["dest"].append("s2.t1")
        else:
            plan["blocks"][i] = table
        return plan

    def test_full_transcription_replaces_figure(self):
        code, out = self.validate(self._as_table("full", keep_figure=False))
        self.assertEqual(code, 0, out)

    def test_same_data_twice_in_reading_line_fails(self):
        code, out = self.validate(self._as_table("excerpt", keep_figure=True))
        self.assertEqual(code, 1, out)
        self.assertIn("shows it again in the reading line", out)

    def test_caption_must_use_paper_number(self):
        plan = json.loads(json.dumps(self.zh))
        next(b for b in plan["blocks"] if b["id"] == "s2.b2")["caption"] = "圖 3 — 知識與流程。"
        code, out = self.validate(plan)
        self.assertIn("this is the paper's figure 1", out)

    def test_style_scan_flags_recap_label(self):
        plan = json.loads(json.dumps(self.zh))
        b = next(b for b in plan["blocks"] if b["id"] == "s3.b2")
        b["text"] = "小結：" + b["text"]
        code, out = self.validate(plan)
        self.assertEqual(code, 0, out)
        self.assertIn("open with a recap label", out)

    def test_good_plan_passes(self):
        code, out = self.validate()
        self.assertEqual(code, 0, out)

    def test_good_skeleton_passes(self):
        code, out = self.validate(stage="skeleton")
        self.assertEqual(code, 0, out)

    def test_good_en_passes(self):
        code, out = self.validate(en=self.en)
        self.assertEqual(code, 0, out)

    def test_ledger_item_without_block(self):
        z = copy.deepcopy(self.zh)
        z["ledger"][2]["dest"] = []
        code, out = self.validate(z)
        self.assertEqual(code, 1)
        self.assertIn("lands in no block", out)

    def test_dropped_decision_allows_missing_dest(self):
        z = copy.deepcopy(self.zh)
        z["ledger"][2]["dest"] = []
        z["blocks"][4]["ledger"] = []
        z["blocks"][4]["origin"] = "editorial"
        z["decisions"].append({"id": "D2", "kind": "dropped", "ledger": "L3", "why": "unclear in the notes",
                               "needs_human": True})
        code, out = self.validate(z)
        self.assertEqual(code, 0, out)

    def test_dropped_decision_must_flag_the_author(self):
        z = copy.deepcopy(self.zh)
        z["decisions"].append({"id": "D2", "kind": "dropped", "ledger": "L3", "why": "x", "needs_human": False})
        code, out = self.validate(z)
        self.assertIn("needs_human=true", out)

    def test_uncovered_article_line(self):
        art = self.base / "article.md"
        text = art.read_text(encoding="utf-8").replace("接下來看實驗。", "接下來看實驗。\n\n這句話沒有任何帳目。")
        art.write_text(text, encoding="utf-8")
        code, out = self.validate()
        self.assertEqual(code, 1)
        self.assertIn("in no ledger item", out)

    def test_missing_number(self):
        z = copy.deepcopy(self.zh)
        z["blocks"][1]["text"] = "先給結論：方法 A 在多數格中為正。"
        code, out = self.validate(z)
        self.assertEqual(code, 1)
        self.assertIn("missing from the post", out)

    def test_editorial_block_may_not_invent_a_number(self):
        z = copy.deepcopy(self.zh)
        z["blocks"][5]["text"] += "大約 37 個團隊都這樣做。"
        code, out = self.validate(z)
        self.assertEqual(code, 1)
        self.assertIn("introduces the number 37", out)

    def test_illustrative_number_is_allowed(self):
        z = copy.deepcopy(self.zh)
        z["blocks"][5]["text"] += "假設有 37 個團隊。"
        z["blocks"][5]["illustrative"] = True
        code, out = self.validate(z)
        self.assertEqual(code, 0, out)

    def test_term_used_before_definition(self):
        z = copy.deepcopy(self.zh)
        z["glossary"][0]["defined_in"] = "s3.b2"          # ReAct is used earlier, in s2.b1
        code, out = self.validate(z)
        self.assertEqual(code, 1)
        self.assertIn("before it is defined", out)

    def test_hidden_caveat_needs_a_decision(self):
        z = copy.deepcopy(self.zh)
        z["decisions"] = []
        code, out = self.validate(z)
        self.assertEqual(code, 1)
        self.assertIn("demoted", out)

    def test_figure_must_be_used(self):
        z = copy.deepcopy(self.zh)
        z["blocks"] = [b for b in z["blocks"] if b["id"] != "s2.b2"]
        z["ledger"][6]["dest"] = []
        z["decisions"].append({"id": "D2", "kind": "dropped", "ledger": "L7", "why": "x", "needs_human": True})
        code, out = self.validate(z)
        self.assertEqual(code, 1)
        self.assertIn("no figure block (or full transcription) uses it", out)

    def test_odd_dollar_signs(self):
        z = copy.deepcopy(self.zh)
        z["blocks"][2]["text"] += "價格是 $5。"
        code, out = self.validate(z)
        self.assertEqual(code, 1)
        self.assertIn("'$'", out)

    def test_hand_numbered_heading(self):
        z = copy.deepcopy(self.zh)
        z["outline"][1]["title"] = "二、問題"
        code, out = self.validate(z)
        self.assertIn("hand-written number", out)

    def test_en_missing_block(self):
        e = copy.deepcopy(self.en)
        e["blocks"] = [b for b in e["blocks"] if b["id"] != "s1.b1"]
        code, out = self.validate(en=e)
        self.assertEqual(code, 1)
        self.assertIn("missing block s1.b1", out)

    def test_en_number_drift(self):
        e = copy.deepcopy(self.en)
        e["blocks"][1]["text"] = e["blocks"][1]["text"].replace("23 of 24", "22 of 24")
        code, out = self.validate(en=e)
        self.assertEqual(code, 1)
        self.assertIn("numbers differ", out)

    def test_style_scan_catches_stacked_parentheticals(self):
        import style_scan
        plan = {
            "outline": [{"id": "s1", "title": "Intro"}],
            "blocks": [{
                "id": "s1.b1", "section": "s1", "type": "paragraph", "layer": "main",
                "text": "模型做一次**前向**（把輸入送進模型算一遍），讀出**隱藏狀態**（模型在該位置整理出來的特徵向量），交給**打分頭**（接在末端專門輸出分數的計分層）。",
            }],
        }
        ws = style_scan.scan(plan, "zh-tw")
        self.assertTrue(any("long parenthetical asides" in w for w in ws), ws)
        clean = {
            "outline": [{"id": "s1", "title": "Intro"}],
            "blocks": [{
                "id": "s1.b1", "section": "s1", "type": "paragraph", "layer": "main",
                "text": "模型把選項一次掃過，直接幫每個候選打分（不用逐字生成）。",
            }],
        }
        self.assertEqual(style_scan.scan(clean, "zh-tw"), [])

    def test_style_scan_help_flag(self):
        code, out = self.run_cli(PLANNER / "style_scan.py", "--help")
        self.assertEqual(code, 0, out)
        self.assertIn("usage:", out.lower())

    def test_table_role_silences_adjacent_table_image_warning(self):
        manifest = json.loads((self.base / "image-manifest.json").read_text(encoding="utf-8"))
        manifest["images"][0]["type"] = "table"
        (self.base / "image-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        z = copy.deepcopy(self.zh)
        tbl = {
            "id": "s2.b3", "section": "s2", "type": "table", "layer": "support", "origin": "editorial",
            "headers": ["Source", "Basis"], "rows": [["More rounds", "Appendix"]],
        }
        z["blocks"].append(tbl)
        code, out = self.validate(z)
        self.assertEqual(code, 0, out)
        self.assertIn("hand-written table next to table image", out)
        tbl["table_role"] = "synthesis"
        code, out = self.validate(z)
        self.assertEqual(code, 0, out)
        self.assertNotIn("hand-written table next to table image", out)
        tbl["table_role"] = "bogus"
        code, out = self.validate(z)
        self.assertEqual(code, 1)
        self.assertIn("table_role must be one of", out)
        tbl["table_role"] = "derived"
        tbl["source_figure"] = "img-001"
        tbl["extent"] = "excerpt"
        tbl["caption"] = "表 1 — 摘錄"
        code, out = self.validate(z)
        self.assertEqual(code, 1)
        self.assertIn("table_role cannot be combined with source_figure", out)


class TestNumberTokens(unittest.TestCase):
    def test_figure_label_does_not_swallow_the_next_table_cell(self):
        import plan_lib
        self.assertEqual(plan_lib.num_tokens("無圖\n58.8\n-"), ["58.8"])
        self.assertEqual(plan_lib.num_tokens("看圖 2 和表 3"), [])

    def test_plural_section_and_chinese_range_refs_stripped(self):
        import plan_lib
        self.assertEqual(
            plan_lib.num_tokens("See Figures 9 and 10, Steps 4 through 7, and §2.3 (score 88.5)."),
            ["88.5"],
        )
        self.assertEqual(
            plan_lib.num_tokens("參考第 10–20 行、第 4 到 7 步、第 1、2 步與圖 9、10，結果 0.812。"),
            ["0.812"],
        )

    def test_magnitude_units_compare_by_value(self):
        import plan_lib
        zh = plan_lib.num_tokens("270 億參數、7,970萬筆、1.5 萬", scaled=True)
        en = plan_lib.num_tokens("27B parameters, 79.7 million rows, 15K", scaled=True)
        self.assertEqual(zh, en)
        self.assertEqual(plan_lib.num_tokens("Qwen3-8B", scaled=True), ["8000000000"])


class TestViews(Base):
    def test_reader_view_hides_source(self):
        code, out = self.run_cli(PLANNER / "views.py", "reader", self.base / "post.zh.json")
        self.assertEqual(code, 0, out)
        self.assertIn("⟦s3.b2⟧", out)
        self.assertNotIn("L5", out)
        self.assertIn("COLLAPSED", out)

    def test_delta_view_shows_only_neighbours(self):
        d = self.base / "d.json"
        d.write_text(json.dumps({"round": 2, "changed": ["s3.b2"]}))
        code, out = self.run_cli(PLANNER / "views.py", "fidelity", self.base / "post.zh.json", "--article",
                                 self.base / "article.md", "--delta", d)
        self.assertEqual(code, 0, out)
        self.assertIn(">>> CHANGED ⟦s3.b2⟧", out)
        self.assertIn("⟦s3.b1⟧", out)
        self.assertIn("⟦s3.b3⟧", out)
        self.assertNotIn("⟦s1.b1⟧", out)
        self.assertIn("article.md L18-22", out)

    def test_brief_flags_the_fold(self):
        code, out = self.run_cli(PLANNER / "brief.py", self.base / "post.zh.json")
        self.assertEqual(code, 0, out)
        self.assertIn("NEEDS YOUR CALL", out)
        self.assertIn("editorial block", out)

    def test_first_screen_view_limits_to_three_blocks(self):
        code, out = self.run_cli(PLANNER / "views.py", "reader", self.base / "post.en.json", "--first-screen")
        self.assertEqual(code, 0, out)
        self.assertIn("FIRST SCREEN ONLY", out)
        self.assertIn("⟦s1.b1⟧", out)
        self.assertIn("⟦s1.b2⟧", out)
        self.assertIn("⟦s2.b1⟧", out)
        self.assertNotIn("⟦s2.b2⟧", out)
        code, _ = self.run_cli(PLANNER / "views.py", "fidelity", self.base / "post.zh.json",
                               "--article", self.base / "article.md", "--first-screen")
        self.assertNotEqual(code, 0)


class TestRender(Base):
    def render(self, *extra):
        plan_dir = self.tmp / "plan"
        plan_dir.mkdir(exist_ok=True)
        for n in ("post.zh.json", "post.en.json"):
            shutil.copy(self.base / n, plan_dir / n)
        return self.run_cli(PUBLISHER / "render_post.py", plan_dir, "--base", self.base, "--out-root", self.tmp / "out",
                            "--date", "2026-10-26", "--lastmod", "2026-10-26", *extra)

    def test_matches_golden_files(self):
        code, out = self.render()
        self.assertEqual(code, 0, out)
        bundle = self.tmp / "out" / "paper-intro" / "mini-post"
        for name in ("index.zh-tw.md", "index.en.md"):
            self.assertEqual((bundle / name).read_text(encoding="utf-8"),
                             (FIX / "expected" / name).read_text(encoding="utf-8"), name)
        self.assertTrue((bundle / "figure1.png").exists())

    def test_rerender_keeps_existing_date(self):
        self.render()
        code, out = self.run_cli(PUBLISHER / "render_post.py", self.tmp / "plan", "--base", self.base, "--out-root",
                                 self.tmp / "out", "--date", "2030-01-01", "--lastmod", "2030-01-02")
        text = (self.tmp / "out" / "paper-intro" / "mini-post" / "index.en.md").read_text(encoding="utf-8")
        self.assertIn("date: 2026-10-26", text)
        self.assertIn("lastmod: 2030-01-02", text)

    def test_link_overlay(self):
        self.render()
        (self.tmp / "plan" / "links.json").write_text(json.dumps(
            [{"block": "s2.b1", "zh": "ReAct", "en": "ReAct", "target": "../react/"}]))
        code, out = self.run_cli(PUBLISHER / "render_post.py", self.tmp / "plan", "--base", self.base, "--out-root",
                                 self.tmp / "out", "--date", "2026-10-26", "--lastmod", "2026-10-26")
        self.assertEqual(code, 0, out)
        text = (self.tmp / "out" / "paper-intro" / "mini-post" / "index.zh-tw.md").read_text(encoding="utf-8")
        self.assertIn("[ReAct](../react/)", text)

    def test_link_that_cannot_apply_fails_loud(self):
        self.render()
        (self.tmp / "plan" / "links.json").write_text(json.dumps(
            [{"block": "s2.b1", "zh": "不存在的詞", "en": "nothing", "target": "../x/"}]))
        code, out = self.run_cli(PUBLISHER / "render_post.py", self.tmp / "plan", "--base", self.base, "--out-root",
                                 self.tmp / "out")
        self.assertNotEqual(code, 0)
        self.assertIn("did not apply", out)

    def test_math_and_tildes(self):
        self.assertEqual(render_post.convert_math("設 $x_i$ 與 `$y$`"), "設 \\( x_i \\) 與 `$y$`")
        self.assertEqual(render_post.escape_tildes("從 1~250 到 251~500"), "從 1\\~250 到 251\\~500")
        self.assertEqual(render_post.escape_tildes("約 ~40% 與 0 ~ 1"), "約 ~40% 與 0 ~ 1")

    def test_width_rule(self):
        make_png(self.base / "a.png", 1000, 400)
        make_png(self.base / "b.png", 600, 400)
        make_png(self.base / "c.png", 950, 400)
        manifest = {"images": [
            {"id": "img-a", "file": "a.png", "caption": "Figure 1 | a"},
            {"id": "img-b", "file": "b.png", "caption": "Table 2 | b"},
            {"id": "img-c", "file": "c.png", "caption": "Figure 3 | c"}]}
        plan = {"blocks": [{"type": "figure", "manifest_id": i} for i in ("img-a", "img-b", "img-c")]}
        files, widths, _ = render_post.collect_figures([plan], manifest, self.base)
        self.assertEqual(files["img-b"][0], "table2.png")
        self.assertEqual(widths, {"table2.png": "75%"})      # 60% is lifted to the 75% floor; 95% needs none

    def test_table_caption_render(self):
        r = render_post.Renderer({"outline": [], "blocks": []}, "zh-tw", {}, {}, [], {"img-001": "Table 6"})
        out = r.block({"id": "x", "type": "table", "headers": ["a"], "rows": [["1"]], "source_figure": "img-001",
                       "extent": "excerpt", "caption": "表 6 — 摘錄"})
        self.assertTrue(out.endswith("*表 6 — 摘錄（摘自原始論文 Table 6。）*"), out)

    def test_diagram_render(self):
        flow = render_post.render_diagram({"kind": "flow", "direction": "LR",
                                           "nodes": [{"id": "a", "label": "Search"}, {"id": "b", "label": "Verify"}],
                                           "edges": [{"from": "a", "to": "b", "label": "ok"}]})
        self.assertIn('a["Search"]', flow)
        self.assertIn("a -->|ok| b", flow)
        mind = render_post.render_diagram({"kind": "mindmap", "tree": {"label": "Root", "children": [{"label": "A (x)"}]}})
        self.assertIn("root((Root))", mind)
        self.assertIn("A x", mind)


if __name__ == "__main__":
    unittest.main()
