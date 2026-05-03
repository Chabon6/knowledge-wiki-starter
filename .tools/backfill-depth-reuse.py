"""Phase 2 backfill: 為 concept/entity 頁面新增 depth 與 reuse_score 欄位。

執行方式::

    python .tools/backfill-depth-reuse.py

分類來源：``backfill-classifications.json``（不存在則跳過所有頁面）。
範例見 ``backfill-classifications.example.json``。
"""

import json
import re
import sys
from pathlib import Path

WIKI_ROOT = Path(__file__).parent.parent / "wiki"
CLASSIFICATIONS_FILE = Path(__file__).parent / "backfill-classifications.json"
EXAMPLE_FILE = Path(__file__).parent / "backfill-classifications.example.json"

FRONTMATTER_END = re.compile(r"^---\s*$", re.MULTILINE)


def load_classifications() -> dict[str, tuple[str, str]]:
    """讀取本地分類檔；不存在則回傳空 dict。"""
    if not CLASSIFICATIONS_FILE.exists():
        print(
            f"[skip] {CLASSIFICATIONS_FILE.name} not found. "
            f"Copy {EXAMPLE_FILE.name} → {CLASSIFICATIONS_FILE.name} "
            f"and fill in your pages."
        )
        return {}

    with CLASSIFICATIONS_FILE.open(encoding="utf-8") as fh:
        data = json.load(fh)

    return {
        key: (value[0], value[1])
        for key, value in data.items()
        if not key.startswith("_") and isinstance(value, list) and len(value) == 2
    }


def backfill(path: Path, depth: str, reuse_score: str) -> bool:
    """在 YAML frontmatter 結尾前插入 depth 和 reuse_score 欄位。

    若兩欄位皆已存在則跳過。回傳 True 表示已修改。
    """
    text = path.read_text(encoding="utf-8")

    if "depth:" in text and "reuse_score:" in text:
        print(f"  SKIP (already has fields): {path.name}")
        return False

    matches = list(FRONTMATTER_END.finditer(text))
    if len(matches) < 2:
        print(f"  WARN (no valid frontmatter): {path.name}")
        return False

    end_pos = matches[1].start()
    insert_lines: list[str] = []
    if "depth:" not in text:
        insert_lines.append(f"depth: {depth}")
    if "reuse_score:" not in text:
        insert_lines.append(f"reuse_score: {reuse_score}")

    new_text = text[:end_pos] + "\n".join(insert_lines) + "\n" + text[end_pos:]
    path.write_text(new_text, encoding="utf-8")
    print(f"  OK: {path.name} -> depth={depth}, reuse_score={reuse_score}")
    return True


def main() -> int:
    assignments = load_classifications()
    if not assignments:
        return 0

    updated = 0
    skipped = 0
    for rel_path, (depth, reuse_score) in assignments.items():
        full_path = WIKI_ROOT / rel_path
        if not full_path.exists():
            print(f"  MISSING: {rel_path}")
            continue
        if backfill(full_path, depth, reuse_score):
            updated += 1
        else:
            skipped += 1

    print(f"\n完成：已更新 {updated} 頁，跳過 {skipped} 頁。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
