"""Build a private offline outline from the author's UTF-8 working file."""
import argparse
import datetime
import json
import os
from pathlib import Path
import shutil
import tempfile


TEMPLATE = Path(__file__).resolve().parent.parent / "assets" / "outline.html"
MARKER = "__OUTLINE_DATA__"


def check(book):
    def fields(obj, names):
        if not isinstance(obj, dict) or any(not isinstance(obj.get(name), str) for name in names):
            raise ValueError("Expected text fields: " + ", ".join(names))

    def rows(obj, key):
        value = obj.get(key)
        if not isinstance(value, list):
            raise ValueError("Expected a list: " + key)
        return value

    fields(book, ["id", "title"])
    if not book["id"].strip() or not book["title"].strip():
        raise ValueError("Book id and title are required.")
    if type(book.get("revision")) is not int or book["revision"] < 1:
        raise ValueError("Revision must be a positive integer.")
    levels = rows(book, "levels")
    if len(levels) != 3 or type(book.get("focus")) is not int or not 0 <= book["focus"] < len(levels):
        raise ValueError("Three levels and a focus of 0, 1 or 2 required.")
    for level in levels:
        fields(level, ["name", "summary"])
        for item in rows(level, "items"):
            fields(item, ["title", "status", "text"])
    for note in rows(book, "notes"):
        fields(note, ["title", "text"])
    question = book.get("question")
    fields(question, ["id", "text", "hint"])
    if any(not isinstance(value, str) for value in rows(book, "facts") + rows(question, "options")):
        raise ValueError("Decisions and choices must be strings.")


def render(path):
    if path.suffix.lower() != ".json":
        raise ValueError("Pass the path to the private JSON outline.")
    book = json.loads(path.read_text(encoding="utf-8-sig"))
    check(book)
    template = TEMPLATE.read_text(encoding="utf-8")
    if template.count(MARKER) != 1:
        raise ValueError("Expected one outline marker in the template.")
    encoded = json.dumps(book, ensure_ascii=False).replace("<", "\\u003c")
    content = template.replace(MARKER, encoded)
    output = path.with_suffix(".html")
    if output.exists():
        prior = output.read_text(encoding="utf-8")
        if prior == content:
            return output
        marker = '<script id="book" type="application/json">'
        if marker not in prior:
            raise ValueError("The existing page is not an outline. Pick a different filename.")
        previous = json.loads(prior.split(marker, 1)[1].split("</script>", 1)[0])
        if previous["id"] != book["id"] or previous["revision"] > book["revision"]:
            raise ValueError("Page belongs to a different book or newer revision.")
        if previous != book and previous["revision"] == book["revision"]:
            raise ValueError("Increment revision after reconciling edits.")
        history = path.parent / "历史版本"
        history.mkdir(exist_ok=True)
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        shutil.copy2(output, history / f"{path.stem}-{stamp}.html")
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as temp:
        temp.write(content)
    try:
        os.replace(temp.name, output)
    finally:
        Path(temp.name).unlink(missing_ok=True)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    print(render(args.source.resolve()))
