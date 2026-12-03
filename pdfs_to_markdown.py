#!/usr/bin/env python3
"""Convert PDFs in a folder tree into sibling Markdown files.

Install the local PDF converter with:
    python -m pip install 'markitdown[pdf]'

Then run:
    python pdfs_to_markdown.py /path/to/folder
"""

import argparse
import sys
from pathlib import Path


def convert_folder(folder: Path) -> int:
    pdf_files = sorted(
        (path for path in folder.rglob("*") if path.is_file() and path.suffix.lower() == ".pdf"),
        key=lambda path: str(path).casefold(),
    )
    if not pdf_files:
        print(f"No PDF files found in {folder}")
        return 0

    try:
        from markitdown import MarkItDown
    except ImportError:
        print(
            "MarkItDown is not installed. Install it with: "
            "python -m pip install 'markitdown[pdf]'",
            file=sys.stderr,
        )
        return 2

    converter = MarkItDown()
    failures = 0
    for pdf_path in pdf_files:
        markdown_path = pdf_path.with_suffix(".md")
        try:
            result = converter.convert(str(pdf_path))
            markdown_path.write_text(result.text_content, encoding="utf-8")
            print(f"Converted {pdf_path} -> {markdown_path}")
        except Exception as error:
            print(f"Could not convert {pdf_path}: {error}", file=sys.stderr)
            failures += 1

    return 1 if failures else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert PDFs in a folder tree to Markdown.")
    parser.add_argument("folder", type=Path, help="Folder to scan, including its subfolders")
    args = parser.parse_args()

    if not args.folder.is_dir():
        parser.error(f"not a folder: {args.folder}")

    return convert_folder(args.folder)


if __name__ == "__main__":
    raise SystemExit(main())