"""Apply review data to the open local editor without replacing the outline."""
import argparse
import json
from pathlib import Path
import urllib.error
import urllib.request


def feedback(path, reply, port):
    host = f"http://127.0.0.1:{port}"
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with client.open(host + "/api/book", timeout=5) as response:
        current = json.load(response)
    book = current["book"]
    if Path(current["path"]).resolve() != path.resolve():
        raise ValueError("打开的不是这本书。")
    if reply["revision"] != book["revision"] or reply["id"] != book["id"]:
        raise ValueError("书稿已变化，请重读后再回应。")
    notes = reply["notes"]
    if not isinstance(notes, list) or not all(isinstance(note.get("text"), str) and
            isinstance(note.get("title"), str) for note in notes):
        raise ValueError("建议须为包含 title 和 text 的数组。")
    book["notes"] = notes
    question = reply.get("question", "")
    if not isinstance(question, str):
        raise ValueError("问题须为文字。")
    book["question"] = {"id": str(book["revision"]), "text": question, "options": [], "hint": ""}
    if reply.get("request"):
        request = next((entry for entry in book["requests"] if entry["id"] == reply["request"]), None)
        if not request or request["status"] != "待看":
            raise ValueError("本次请求已处理或不存在。")
        request.update(status="已回复", reply={"notes": notes, "question": question})
    payload = {"stamp": current["stamp"], "book": book, "checkpoint": True}
    update = urllib.request.Request(host + "/api/book",
                data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                headers={"Content-Type": "application/json", "Origin": host})
    with client.open(update, timeout=8) as response:
        return json.load(response)["revision"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("reply", type=Path)
    parser.add_argument("--port", type=int, default=59573)
    args = parser.parse_args()
    try:
        print("已写入助手建议，版本", feedback(args.source,
                  json.loads(args.reply.read_text(encoding="utf-8-sig")), args.port))
    except urllib.error.HTTPError as error:
        raise SystemExit("书稿已变化，请重新读取。" if error.code == 409 else f"写入失败：{error.code}")
    except urllib.error.URLError:
        raise SystemExit("请先打开本机大纲本。")
