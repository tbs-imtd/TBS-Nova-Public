#!/usr/bin/env python3

import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import gen_api_index


SKILL_ROOT = Path(__file__).resolve().parent.parent
MAX_LINES = 70
# The signature block now ships inside SKILL.md, which every run pays for: keep it tight.
MAX_BLOCK_LINES = {"xlsx": 45, "docx": 20, "tbs-communications": 15}


class GenApiIndexTests(unittest.TestCase):
    def test_every_api_index_is_current(self) -> None:
        for skill in gen_api_index.SKILLS:
            target = SKILL_ROOT / skill / "scripts" / "API.md"
            with self.subTest(skill=skill):
                self.assertTrue(target.exists(), f"{target} is missing")
                self.assertEqual(
                    target.read_text(encoding="utf-8"),
                    gen_api_index.render(SKILL_ROOT, skill),
                    f"{target} is stale; run python3 skill/scripts/gen_api_index.py",
                )

    def test_every_api_index_stays_short_enough_to_read_instead_of_the_source(self) -> None:
        for skill in gen_api_index.SKILLS:
            target = SKILL_ROOT / skill / "scripts" / "API.md"
            with self.subTest(skill=skill):
                self.assertLessEqual(len(target.read_text(encoding="utf-8").splitlines()), MAX_LINES)

    def test_the_index_lists_every_public_helper_exactly_once(self) -> None:
        for skill, modules in gen_api_index.SKILLS.items():
            text = (SKILL_ROOT / skill / "scripts" / "API.md").read_text(encoding="utf-8")
            for stem, alias, _ in modules:
                path = SKILL_ROOT / skill / "scripts" / f"{stem}.py"
                for line in gen_api_index.module_lines(path, alias):
                    with self.subTest(skill=skill, line=line):
                        self.assertEqual(text.count(line), 1)

    def test_every_skill_md_signature_block_is_current(self) -> None:
        """The block inside SKILL.md is the runtime index: it may never drift from the modules."""
        for skill in gen_api_index.SKILLS:
            target = SKILL_ROOT / skill / "SKILL.md"
            with self.subTest(skill=skill):
                text = target.read_text(encoding="utf-8")
                self.assertIn(gen_api_index.START, text)
                self.assertIn(gen_api_index.END, text)
                self.assertEqual(
                    gen_api_index.apply_block(text, gen_api_index.render_block(SKILL_ROOT, skill)),
                    text,
                    f"{target} block is stale; run python3 skill/scripts/gen_api_index.py",
                )

    def test_every_skill_md_signature_block_stays_within_its_line_budget(self) -> None:
        for skill, budget in MAX_BLOCK_LINES.items():
            block = gen_api_index.render_block(SKILL_ROOT, skill)
            with self.subTest(skill=skill):
                self.assertLessEqual(len(block.splitlines()), budget)

    def test_the_skill_md_block_lists_every_public_helper_exactly_once(self) -> None:
        for skill, modules in gen_api_index.SKILLS.items():
            text = (SKILL_ROOT / skill / "SKILL.md").read_text(encoding="utf-8")
            for stem, alias, _ in modules:
                path = SKILL_ROOT / skill / "scripts" / f"{stem}.py"
                for line in gen_api_index.module_lines(path, alias):
                    with self.subTest(skill=skill, line=line):
                        self.assertEqual(text.count(line), 1)

    def test_the_skill_md_tells_the_model_not_to_read_api_md(self) -> None:
        """The whole point of the in-SKILL.md block: no per-run API.md read."""
        for skill in gen_api_index.SKILLS:
            text = (SKILL_ROOT / skill / "SKILL.md").read_text(encoding="utf-8")
            with self.subTest(skill=skill):
                self.assertIn("do not\nread the module source or API.md", text)

    def test_apply_block_refuses_a_skill_md_without_markers(self) -> None:
        with self.assertRaises(SystemExit):
            gen_api_index.apply_block("# no markers here\n", "block")

    def test_apply_block_replaces_only_the_marked_region(self) -> None:
        current = f"before\n{gen_api_index.START}\nold\n{gen_api_index.END}\nafter\n"
        block = f"{gen_api_index.START}\nnew\n{gen_api_index.END}"

        self.assertEqual(
            gen_api_index.apply_block(current, block),
            f"before\n{gen_api_index.START}\nnew\n{gen_api_index.END}\nafter\n",
        )

    def test_the_skill_md_helper_list_matches_the_modules_exactly(self) -> None:
        """SKILL.md names what exists; API.md and help() carry the signatures. Neither may drift."""
        for skill, modules in gen_api_index.SKILLS.items():
            text = (SKILL_ROOT / skill / "SKILL.md").read_text(encoding="utf-8")
            for stem, alias, _ in modules:
                bullet = re.search(
                    rf"^- `{stem}` \(`{alias}`\).*?(?=\n(?:- `|\n))", text, re.DOTALL | re.MULTILINE
                )
                with self.subTest(skill=skill, module=stem):
                    self.assertIsNotNone(bullet, f"{skill}/SKILL.md has no `- `{stem}` (`{alias}`)` bullet")
                    listed = set(re.findall(r"`([A-Za-z_][A-Za-z0-9_]*)`", bullet.group(0)))
                    listed -= {stem, alias}
                    declared = set(
                        gen_api_index.public_names(SKILL_ROOT / skill / "scripts" / f"{stem}.py")
                    )
                    self.assertEqual(listed, declared)

    def test_check_mode_reports_a_stale_skill_md_block(self) -> None:
        target = SKILL_ROOT / "docx" / "SKILL.md"
        original = target.read_text(encoding="utf-8")
        self.addCleanup(target.write_text, original, "utf-8")
        target.write_text(
            gen_api_index.apply_block(
                original, f"{gen_api_index.START}\nstale\n{gen_api_index.END}"
            ),
            encoding="utf-8",
        )
        argv = sys.argv
        sys.argv = ["gen_api_index.py", "--check"]
        try:
            self.assertEqual(gen_api_index.main(), 1)
        finally:
            sys.argv = argv

    def test_check_mode_passes_on_the_committed_files(self) -> None:
        argv = sys.argv
        sys.argv = ["gen_api_index.py", "--check"]
        try:
            self.assertEqual(gen_api_index.main(), 0)
        finally:
            sys.argv = argv


if __name__ == "__main__":
    unittest.main()
