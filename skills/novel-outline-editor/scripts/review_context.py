"""DeepSeek 评审材料筛选：纯函数、无副作用；只读传入的 v3 大纲，不发请求。"""
import json as _json

__all__ = ["build_context"]


def build_context(book, spec):
    """按 spec 返回 {"label", "material"}；无效或空目标抛出 ValueError。"""
    if not isinstance(spec, dict):
        raise ValueError("筛选参数无效。")
    scope = spec.get("scope")
    if scope not in ("all", "level", "item", "selection"):
        raise ValueError("不支持的筛选范围。")
    context = spec.get("context", False)
    if not isinstance(context, bool):
        raise ValueError("context 必须为布尔值。")
    levels = _levels(book)
    if scope == "all":
        return _all(book, levels)
    if scope == "level":
        return _level_scope(book, levels, _find_level(levels, spec.get("level")), context)
    if scope == "item":
        level, item, index = _find_item(levels, spec.get("item"), spec.get("level"))
        return _item_scope(book, levels, level, item, index, context)
    return _selection_scope(book, levels, spec, context)


def _text(value):
    return value if isinstance(value, str) and value.strip() else ""


def _id(obj):
    return _text(obj.get("id"))


def _levels(book):
    if not isinstance(book, dict) or book.get("formatVersion", 3) != 3:
        raise ValueError("只支持 v3 大纲数据。")
    levels = book.get("levels")
    if not isinstance(levels, list) or any(not isinstance(lv, dict) for lv in levels):
        raise ValueError("大纲层级数据无效。")
    return levels


def _level_name(level):
    return _text(level.get("name")) or _id(level) or "未命名层级"


def _plan(value):
    if not isinstance(value, dict):
        return {}
    return {name: text for name, text in value.items()
            if isinstance(name, str) and isinstance(text, str) and text.strip()}


def _has_content(item):
    return bool(_text(item.get("title")) or _text(item.get("text")) or _plan(item.get("plan")))


def _item_data(item):
    out = {"条目ID": _id(item)}
    parents = [_id(link) for link in item.get("sources", []) if isinstance(link, dict) and _id(link)]
    if parents:
        out["关联上层ID"] = parents
    for key, label in (("status", "状态"), ("title", "标题"), ("text", "正文")):
        value = _text(item.get(key))
        if value:
            out[label] = value
    plan = _plan(item.get("plan"))
    if plan:
        out["计划"] = plan
    return out


def _level_payload(level, exclude=()):
    out, has_content = {"层级ID": _id(level)}, False
    name, summary = _text(level.get("name")), _text(level.get("summary"))
    plan = _plan(level.get("plan"))
    if name:
        out["层级名称"] = name
    if summary:
        out["提要"], has_content = summary, True
    if plan:
        out["计划"], has_content = plan, True
    rows, items = [], level.get("items")
    if isinstance(items, list):
        for item in items:
            if isinstance(item, dict) and _id(item) not in exclude and _has_content(item):
                rows.append(_item_data(item))
    if rows:
        out["条目"], has_content = rows, True
    return out if has_content else None


def _phase_payload(level):
    out = {"层级ID": _id(level), "层级名称": _level_name(level)}
    summary, plan = _text(level.get("summary")), _plan(level.get("plan"))
    if summary:
        out["提要"] = summary
    if plan:
        out["计划"] = plan
    return out if len(out) > 2 else None


def _locate_item(levels, item_id):
    hits = []
    for level in levels:
        items = level.get("items")
        if isinstance(items, list):
            hits.extend((level, item, i) for i, item in enumerate(items)
                        if isinstance(item, dict) and _id(item) == item_id)
    if len(hits) > 1:
        raise ValueError("条目 id 不唯一。")
    return hits[0] if hits else None


def _find_level(levels, level_id):
    if not isinstance(level_id, str) or not level_id.strip():
        raise ValueError("请提供有效的层级 id。")
    hits = [lv for lv in levels if lv.get("id") == level_id]
    if not hits:
        raise ValueError("找不到指定层级。")
    if len(hits) > 1:
        raise ValueError("层级 id 不唯一。")
    return hits[0]


def _find_item(levels, item_id, wanted_level=None):
    if not isinstance(item_id, str) or not item_id.strip():
        raise ValueError("请提供有效的条目 id。")
    found = _locate_item(levels, item_id)
    if found is None:
        raise ValueError("找不到指定条目。")
    if wanted_level not in (None, "") and _id(found[0]) != wanted_level:
        raise ValueError("条目不属于指定层级。")
    return found


def _facts(book):
    facts = book.get("facts")
    return [f for f in facts if isinstance(f, str) and f.strip()] if isinstance(facts, list) else []


def _threads(book, allowed=None):
    threads = book.get("threads")
    if not isinstance(threads, list):
        return []
    out = []
    for thread in threads:
        if not isinstance(thread, dict):
            continue
        row = {}
        for key, label in (("type", "类型"), ("title", "标题")):
            value = _text(thread.get(key))
            if value:
                row[label] = value
        events = []
        raw = thread.get("events")
        if isinstance(raw, list):
            for event in raw:
                if not isinstance(event, dict):
                    continue
                item_id = _text(event.get("itemId"))
                if allowed is not None and item_id not in allowed:
                    continue
                status, text = _text(event.get("status")), _text(event.get("text"))
                if not status and not text:
                    continue
                entry = {}
                if item_id:
                    entry["条目ID"] = item_id
                if status:
                    entry["状态"] = status
                if text:
                    entry["内容"] = text
                events.append(entry)
        if events:
            row["事件"] = events
        if allowed is not None and not events:
            continue
        if row:
            out.append(row)
    return out


def _old_diff(item, link):
    raw = link.get("snapshot")
    if not isinstance(raw, str) or not raw:
        return False
    try:
        old = _json.loads(raw)
    except (TypeError, ValueError):
        return False
    plan = item.get("plan") if isinstance(item.get("plan"), dict) else {}
    sources = item.get("sources") if isinstance(item.get("sources"), list) else []
    ids = [src.get("id") for src in sources if isinstance(src, dict)]
    return old != [item.get("title", ""), item.get("text", ""), plan, ids]


def _field_value(owner, field, level_field):
    if level_field and field == "summary":
        return _text(owner.get("summary")), "提要"
    if not level_field and field in ("title", "text"):
        return _text(owner.get(field)), "标题" if field == "title" else "正文"
    if field.startswith("plan.") and len(field) > 5:
        key = field[5:]
        plan = owner.get("plan")
        if not isinstance(plan, dict) or key not in plan:
            raise ValueError("找不到所选计划字段。")
        value = plan[key]
        if not isinstance(value, str):
            raise ValueError("所选计划字段不是普通文本。")
        return _text(value), "计划·" + key
    raise ValueError("该目标不支持此选段字段。")


def _phase_of(level_id):
    for phase in ("early", "middle", "late"):
        if level_id.startswith(phase + "-"):
            return phase + "-arc"
    return ""


def _background(book, levels, target_level, target_items, target_ids, *,
                level_is_target, selection_level_field):
    target_level_id = _id(target_level)
    visited, involved = set(target_ids), set(target_ids)
    catalog = {_id(item): (level, item) for level in levels for item in level.get("items", [])}
    queue = list(target_items)
    linked, missing, stale = [], [], []
    for parent_level, parent_item in queue:
        for link in parent_item.get("sources", []):
            if not isinstance(link, dict) or not _text(link.get("id")):
                continue
            source_id = link["id"]
            point = {"所在条目": _id(parent_item), "来源ID": source_id}
            if source_id not in catalog:
                missing.append(point)
                continue
            source_level, source_item = catalog[source_id]
            source_level_id = _id(source_level)
            if source_level_id in ("draft", target_level_id, _id(parent_level)):
                continue
            if _old_diff(source_item, link):
                stale.append(point)
            if source_id in visited:
                continue
            visited.add(source_id)
            involved.add(source_id)
            if _has_content(source_item):
                linked.append({"层级ID": source_level_id, "层级名称": _level_name(source_level),
                               "条目": _item_data(source_item)})
            queue.append((source_level, source_item))

    bg = {}
    facts = _facts(book)
    if facts:
        bg["作者设定"] = facts
    whole = next((lv for lv in levels if _id(lv) == "whole"), None)
    whole_is_target = target_level_id == "whole" and (level_is_target or selection_level_field)
    if whole is not None and not whole_is_target:
        payload = _phase_payload(whole)
        if payload:
            bg["总纲"] = payload
    direct_phase = _phase_of(target_level_id)
    phase_ids = [direct_phase] if direct_phase else []
    if not phase_ids:
        for entry in linked:
            phase = _phase_of(entry["层级ID"])
            if phase and phase not in phase_ids:
                phase_ids.append(phase)
    order = ("early-arc", "middle-arc", "late-arc")
    phase_ids.sort(key=lambda pid: order.index(pid) if pid in order else len(order))
    phases = []
    for phase_id in phase_ids:
        if phase_id == target_level_id and (level_is_target or selection_level_field):
            continue
        phase_level = next((lv for lv in levels if _id(lv) == phase_id), None)
        payload = _phase_payload(phase_level) if phase_level is not None else None
        if payload:
            phases.append(payload)
    if phases:
        bg["所在阶段"] = phases
    if linked:
        bg["关联大纲"] = linked
    if missing:
        bg["来源缺失"] = missing
    if stale:
        bg["旧设差异"] = stale
    threads = _threads(book, involved)
    if threads:
        bg["线索事件"] = threads
    return bg


def _all(book, levels):
    layers = []
    for level in levels:
        payload = _level_payload(level)
        if payload is not None:
            layers.append(payload)
    facts, threads = _facts(book), _threads(book)
    if not layers and not facts and not threads:
        raise ValueError("全书没有可评审的材料。")
    target = {}
    if _text(book.get("title")):
        target["书名"] = book["title"]
    if layers:
        target["层级"] = layers
    if facts:
        target["作者设定"] = facts
    if threads:
        target["线索"] = threads
    return {"label": "全书", "material": {"定位": {"范围": "全书"}, "评价对象": target}}


def _level_scope(book, levels, level, context):
    payload = _level_payload(level)
    if payload is None:
        raise ValueError("所选层级没有可评审的材料。")
    material = {
        "定位": {"层级ID": _id(level), "层级名称": _level_name(level)},
        "评价对象": {"层级": payload},
    }
    if context:
        items = level.get("items")
        targets = ([(level, item) for item in items
                    if isinstance(item, dict) and _has_content(item)]
                   if isinstance(items, list) else [])
        material["核对背景"] = _background(
            book, levels, level, targets, {_id(item) for _, item in targets},
            level_is_target=True, selection_level_field=False)
    return {"label": _level_name(level), "material": material}


def _item_scope(book, levels, level, item, index, context):
    if not _has_content(item):
        raise ValueError("所选条目没有可评审的材料。")
    material = {
        "定位": {"层级ID": _id(level), "层级名称": _level_name(level)},
        "评价对象": {"条目": _item_data(item)},
    }
    if context:
        material["核对背景"] = _background(
            book, levels, level, [(level, item)], {_id(item)},
            level_is_target=False, selection_level_field=False)
    title = _text(item.get("title"))
    body = _text(item.get("text"))
    display = title.strip()[:40] if title else body.strip()[:24] if body else f"第{index + 1}条"
    return {"label": f"{_level_name(level)} · {display}", "material": material}


def _selection_scope(book, levels, spec, context):
    field, excerpt = spec.get("field"), spec.get("excerpt")
    if not isinstance(field, str) or not field:
        raise ValueError("请选择要评审的字段。")
    if not isinstance(excerpt, str) or not excerpt.strip():
        raise ValueError("选段不能为空。")
    item_id = spec.get("item")
    if item_id not in (None, ""):
        level, item, index = _find_item(levels, item_id, spec.get("level"))
        value, field_label = _field_value(item, field, False)
        loc = {"层级ID": _id(level), "层级名称": _level_name(level),
               "条目ID": _id(item), "字段": field_label}
        targets, target_ids, selection_level = [(level, item)], {_id(item)}, False
        label = f"{_level_name(level)} · 第{index + 1}条 · {field_label}选段"
    else:
        level = _find_level(levels, spec.get("level"))
        value, field_label = _field_value(level, field, True)
        loc = {"层级ID": _id(level), "层级名称": _level_name(level), "字段": field_label}
        targets, target_ids, selection_level = [], set(), True
        label = f"{_level_name(level)} · {field_label}选段"
    if not value or excerpt not in value:
        raise ValueError("选段未在所选字段的当前内容中找到。")
    material = {"定位": loc, "评价对象": {"选段": excerpt}}
    if context:
        material["核对背景"] = _background(
            book, levels, level, targets, target_ids,
            level_is_target=False, selection_level_field=selection_level)
    return {"label": label, "material": material}
