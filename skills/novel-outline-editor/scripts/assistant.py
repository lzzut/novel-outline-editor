"""One explicit review request, using the official DeepSeek chat API."""
import http.client
import json
import os
import socket
import ssl
import threading
from pathlib import Path

from review_context import build_context

ROOT = Path(__file__).resolve().parent.parent
MODES = {"evaluate": "评价", "check": "校对大纲与设定，给出纠偏取舍", "organize": "整理",
         "continue": "写作建议或试写", "custom": "按作者的问题作答"}
MODELS = ("deepseek-flash", "deepseek-v4-pro")
MAX_INPUT = 720_000


class ReviewError(Exception):
    def __init__(self, message, status=400):
        self.status = status
        super().__init__(message)


def configured_key():
    key = os.getenv("DEEPSEEK_API_KEY", "")
    if not key and os.name == "nt":
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as env:
                key = winreg.QueryValueEx(env, "DEEPSEEK_API_KEY")[0]
        except OSError:
            pass
    return key.strip() if usable(key) else ""


def usable(key):
    if not isinstance(key, str):
        return False
    value = key.strip()
    return (value.startswith("sk-") and not value.startswith(("sk-sp-", "sk-ws-"))
            and 12 <= len(value) <= 512 and value.isascii() and value.isprintable()
            and not any(char.isspace() for char in value))


def prepare(book, spec):
    if not isinstance(spec, dict) or spec.get("scope") not in ("all", "level", "item", "selection"):
        raise ReviewError("请选择分析范围。")
    if spec.get("mode") not in MODES or spec.get("model") not in MODELS:
        raise ReviewError("请选择助手任务和模型。")
    if not all(isinstance(spec.get(key, ""), str) for key in ("item", "level", "field", "excerpt", "prompt")):
        raise ReviewError("范围格式不正确。")
    if type(spec.get("context")) is not bool:
        raise ReviewError("请选择是否带上关联材料。")
    prompt = spec.get("prompt", "").strip()
    if len(prompt) > 8000 or (spec["mode"] == "custom" and not prompt):
        raise ReviewError("请输入你的问题（最多 8000 字）。")
    try:
        context = build_context(book, spec)
    except ValueError as exc:
        raise ReviewError(str(exc)) from None
    decisions = []
    seen_decisions = set()

    def remember(answer):
        if not isinstance(answer, dict):
            return
        proposal = answer.get("proposal")
        if not isinstance(proposal, str) or not proposal.strip():
            return
        if answer.get("state") == "declined":
            label = "不要重复的提案"
        elif answer.get("state") == "accepted" and answer.get("custom"):
            label = "已被作者改写的提案，旧说法作废"
        else:
            return
        key = (label, proposal)
        if key in seen_decisions:
            return
        seen_decisions.add(key)
        decisions.append({label: proposal[:450]})

    if spec.get("context"):
        prior_requests = book.get("requests")
        for record in reversed(prior_requests if isinstance(prior_requests, list) else []):
            if not isinstance(record, dict):
                continue
            previous = record.get("spec", {})
            if not isinstance(previous, dict):
                continue
            if spec["scope"] != "all" and previous.get("level") != spec.get("level"):
                continue
            if spec["scope"] in ("item", "selection") and previous.get("item") != spec.get("item"):
                continue
            if spec["scope"] == "selection" and (
                    previous.get("field") != spec.get("field") or previous.get("excerpt") != spec.get("excerpt")):
                continue
            answers = record.get("decisions")
            if not isinstance(answers, dict):
                continue
            for answer in answers.values():
                remember(answer)
                if len(decisions) >= 8:
                    break
            if len(decisions) >= 8:
                break
        notes = book.get("notes")
        if len(decisions) < 8 and (spec["scope"] == "all" or (spec["scope"] == "level" and spec.get("level") == "whole")):
            for note in (notes if isinstance(notes, list) else []):
                if not isinstance(note, dict):
                    continue
                answers = note.get("decisions")
                if not isinstance(answers, dict):
                    continue
                for answer in answers.values():
                    remember(answer)
                    if len(decisions) >= 8:
                        break
                if len(decisions) >= 8:
                    break
    if decisions:
        context["material"]["作者取舍（仅供避开旧提案，以当前原稿为准）"] = decisions
    text = json.dumps({"任务": MODES[spec["mode"]], "范围": context["label"],
                       "作者的问题": prompt, "材料": context["material"]},
                      ensure_ascii=False, separators=(",", ":"))
    if len(text) > MAX_INPUT:
        raise ReviewError("本次材料太长，请分卷或选定章节再发送。没有截断，也没有调用模型。")
    return context["label"], text


def complete(key, model, text):
    guide = (ROOT / "references" / "助手纠偏.md").read_text(encoding="utf-8")
    payload = {"model": model, "messages": [
        {"role": "system", "content": guide}, {"role": "user", "content": text}],
        "response_format": {"type": "json_object"}, "thinking": {"type": "enabled"},
        "reasoning_effort": "high", "max_tokens": 16384, "stream": False}
    conn = http.client.HTTPSConnection("api.deepseek.com", timeout=180, context=ssl.create_default_context())
    try:
        conn.request("POST", "/chat/completions", json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                     {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status != 200:
            messages = {400:"模型未接受本次参数，请缩小范围或调整问题。",
                        401:"DeepSeek 未接受这把 Key，请重新配置。",
                        402:"DeepSeek 账户余额不足。", 403:"该 Key 无权使用此模型。",
                        422:"模型无法处理这份请求，请调整问题或范围。",
                        429:"DeepSeek 请求过于频繁，请稍后再试。"}
            raise ReviewError(messages.get(response.status, "DeepSeek 暂时无法处理请求，请稍后再试。"), 502)
        data = json.loads(response.read(3_000_000))
        choice = data["choices"][0]
        if choice.get("finish_reason") != "stop":
            raise ReviewError("回复未完成，请缩短材料或收窄问题后重新发送。", 502)
        raw = choice["message"]["content"]
        if not isinstance(raw, str) or not raw.strip():
            raise ReviewError("DeepSeek 未返回有效内容。", 502)
        result = json.loads(raw.replace(key, "[已隐藏]"))
        return clean_result(result)
    except (TimeoutError, socket.timeout):
        raise ReviewError("分析超时，可能已计费。没有自动重发。", 504) from None
    except (OSError, http.client.HTTPException):
        raise ReviewError("连接 DeepSeek 失败。没有自动重发，请检查网络后再试。", 502) from None
    except (ValueError, TypeError, KeyError, IndexError, AttributeError):
        raise ReviewError("回复格式不完整，无法展示；原稿未改动。", 502) from None
    finally:
        conn.close()


def clean_result(data):
    def fields(source, names):
        return {name: source[name].strip() for name in names if isinstance(source.get(name), str) and source[name].strip()}
    if not isinstance(data, dict):
        raise ReviewError("模型回复不是预期的结构。", 502)
    cleaned = fields(data, ("summary", "draft", "question"))
    for name, keys, count in [
        ("findings", ("where", "kind", "evidence", "choice", "why", "reviseText", "revisePlan"), 4),
        ("edits", ("before", "after"), 3)]:
        rows = data.get(name)
        if isinstance(rows, list):
            cleaned[name] = [fields(row, keys) for row in rows[:count] if isinstance(row, dict)]
    if not (cleaned.get("summary") or cleaned.get("draft") or any(cleaned.get("findings", []))):
        raise ReviewError("没有收到有效建议，请调整问题。", 502)
    return cleaned


class ReviewService:
    def __init__(self):
        self.lock = threading.Lock()

    def info(self):
        return {"configured": bool(configured_key()), "models": list(MODELS)}

    def handle(self, route, payload, store):
        current = store.read()
        if not isinstance(payload, dict) or payload.get("stamp") != current["stamp"]:
            raise ReviewError("稿件刚刚变动，请刷新后重新选择内容。此次未发送。", 409)
        spec = payload.get("spec")
        label, text = prepare(current["book"], spec)
        if route == "/api/assistant/preview":
            return {"label": label, "characters": len(text), "material": json.loads(text)}
        if route != "/api/assistant/send" or payload.get("send") is not True:
            raise ReviewError("尚未确认发送。")
        key = payload.get("apiKey") or configured_key()
        if not usable(key):
            raise ReviewError("请在连接设置中填写 DeepSeek 官方 API Key。")
        if not self.lock.acquire(blocking=False):
            raise ReviewError("还有一条请求正在分析，请等它完成。", 409)
        try:
            response = complete(key.strip(), spec["model"], text)
            return {"label": label, "revision": current["book"]["revision"],
                    "model": spec["model"], "result": response}
        finally:
            self.lock.release()
