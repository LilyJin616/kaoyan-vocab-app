# -*- coding: utf-8 -*-
"""
整合 2027 考研红宝书完整词库 + KyleBing 考研搭配库 + 近 10 年考研重点词义与熟词僻义标注，
生成供移动端 App 离线加载的高效 JSON 词库：www/data/kaoyan_words.json
"""
import json
import os
import re
import unicodedata
from kaoyan_10y_annotations import KAOYAN_10Y_ANNOTATIONS

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(BASE_DIR, "raw_data")
OUT_DIR = os.path.join(BASE_DIR, "www", "data")
os.makedirs(OUT_DIR, exist_ok=True)

REDBOOK_PATH = os.path.join(RAW_DIR, "kaoyan_redbook_5500.json")
KYLEBING_PATH = os.path.join(RAW_DIR, "kaoyan_kylebing_simple.json")
OUT_JSON_PATH = os.path.join(OUT_DIR, "kaoyan_words.json")
OUT_META_PATH = os.path.join(OUT_DIR, "kaoyan_meta.json")


def normalize_kangxi(s: str) -> str:
    """将 PDF 提取中混入的康熙部首（U+2F00-U+2FDF 等）规范化为标准汉字，同时保留中文全角标点。"""
    out = []
    for ch in s:
        cp = ord(ch)
        if 0x2F00 <= cp <= 0x2FDF or 0x2E80 <= cp <= 0x2EFF or 0xF900 <= cp <= 0xFAFF:
            out.append(unicodedata.normalize("NFKC", ch))
        else:
            out.append(ch)
    return "".join(out)


def clean_text(s: str) -> str:
    if not s:
        return ""
    s = normalize_kangxi(s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def extract_concise_quiz_meaning(full_meaning: str, kb_trans: list) -> str:
    """
    提取适合四选一按钮展示的精简准确释义（约 10~34 字），避免选项过长或泄露词干。
    """
    # 优先使用红宝书的首个核心释义
    text = clean_text(full_meaning)
    if text:
        # 去掉括号内过长说明
        short = re.sub(r"[（(][^（）()]{6,}[）)]", "", text).strip()
        # 按主要分号或词性切分，保留最核心 1~2 个义项
        parts = re.split(r"[；;]", short)
        selected = parts[0].strip()
        if len(selected) < 12 and len(parts) > 1:
            selected = f"{selected}；{parts[1].strip()}"
        if len(selected) > 36:
            # 进一步按逗号截断
            sub = re.split(r"[，,]", selected)
            acc = sub[0]
            for item in sub[1:]:
                if len(acc) + len(item) + 1 <= 34:
                    acc += "，" + item
                else:
                    break
            selected = acc
        if selected:
            return selected

    # 回退到 KyleBing 结构化翻译
    if kb_trans:
        first = kb_trans[0]
        pos = first.get("type", "").strip()
        tr = clean_text(first.get("translation", ""))
        prefix = f"{pos}. " if pos else ""
        res = f"{prefix}{tr}"
        if len(res) > 36:
            res = res[:34].rstrip("，,；;")
        return res
    return "考研大纲词汇"


def detect_primary_pos(meaning: str, kb_trans: list) -> str:
    """检测词条主词性，用于生成同词性高仿真干扰项。"""
    m = re.match(r"^(vt|vi|v|n|adj|adv|prep|conj|pron|num|int|aux)\b", (meaning or "").strip().lower())
    if m:
        p = m.group(1)
        if p in ("vt", "vi"):
            return "v"
        return p
    if kb_trans:
        t = (kb_trans[0].get("type") or "").strip().lower()
        if t in ("vt", "vi"):
            return "v"
        if t in ("v", "n", "adj", "adv", "prep", "conj"):
            return t
    return "other"


def pick_best_phrases(kb_phrases: list, limit: int = 3) -> list:
    """挑选最简洁、最具考研真题价值的 3 条短语搭配。"""
    if not kb_phrases:
        return []
    scored = []
    for p in kb_phrases:
        en = clean_text(p.get("phrase", ""))
        cn = clean_text(p.get("translation", ""))
        if not en or not cn:
            continue
        if len(en) > 36 or len(cn) > 30:
            continue
        if "[" in cn or "古语" in cn or "人名" in cn:
            continue
        # 偏好 2~4 词的常见动词/介词短语
        wc = len(en.split())
        score = 10 - abs(wc - 2.5) * 2
        scored.append((score, en, cn))
    scored.sort(key=lambda x: -x[0])
    seen = set()
    result = []
    for _, en, cn in scored:
        key = en.lower()
        if key in seen:
            continue
        seen.add(key)
        result.append([en, cn])
        if len(result) >= limit:
            break
    return result


def build():
    with open(REDBOOK_PATH, "r", encoding="utf-8") as f:
        redbook = json.load(f)
    with open(KYLEBING_PATH, "r", encoding="utf-8") as f:
        kylebing = json.load(f)

    # 建 KyleBing 索引（小写 -> 合并翻译与短语）
    kb_map = {}
    for entry in kylebing:
        w = clean_text(entry.get("word", "")).lower()
        if not w:
            continue
        if w not in kb_map:
            kb_map[w] = {
                "translations": entry.get("translations") or [],
                "phrases": entry.get("phrases") or [],
            }
        else:
            if not kb_map[w]["phrases"] and entry.get("phrases"):
                kb_map[w]["phrases"] = entry.get("phrases")

    words_out = []
    seen_words = set()
    stats = {
        "total": 0,
        "tier_core_10y": 0,
        "tier_must_know": 0,
        "tier_basic": 0,
        "tier_advanced": 0,
        "familiar_uncommon": 0,
        "with_phrases": 0,
    }

    # 1. 遍历 2027 红宝书全部大纲词条
    for item in redbook:
        raw_word = clean_text(item.get("word", ""))
        if not raw_word:
            continue
        key = raw_word.lower()
        if key in seen_words:
            continue
        seen_words.add(key)

        idx = int(item.get("index", 0) or 0)
        page = int(item.get("page", 0) or 0)
        rb_meaning = clean_text(item.get("meaning", ""))
        kb = kb_map.get(key, {})
        kb_trans = kb.get("translations", [])
        phrases = pick_best_phrases(kb.get("phrases", []), limit=3)

        ann = KAOYAN_10Y_ANNOTATIONS.get(key)
        if ann:
            tier = "core_10y"
            is_10y = True
            is_fu = bool(ann["familiar_uncommon"])
            key_meaning = ann["key_meaning"]
            years = ann["years"]
            freq = ann["freq_score"]
            tip = ann["exam_tip"]
            quiz_meaning = key_meaning
        else:
            is_10y = False
            is_fu = False
            key_meaning = ""
            years = []
            tip = ""
            if idx <= 2780:
                tier = "must_know"
                freq = max(55, 84 - int(idx / 100))
            elif idx <= 5500:
                tier = "basic"
                freq = max(35, 55 - int((idx - 2780) / 140))
            else:
                tier = "advanced"
                freq = 28
            quiz_meaning = extract_concise_quiz_meaning(rb_meaning, kb_trans)

        pos = detect_primary_pos(quiz_meaning if is_10y else rb_meaning, kb_trans)

        record = {
            "id": len(words_out) + 1,
            "w": raw_word,
            "pos": pos,
            "qm": quiz_meaning,          # 选择题核心释义（近10年词优先考重点词义）
            "m": rb_meaning,             # 完整大纲释义
            "t": tier,                   # core_10y / must_know / basic / advanced
            "f": freq,                   # 考频分
            "pg": page,                  # 红宝书页码参考
        }
        if is_10y:
            record["k10"] = 1
            record["km"] = key_meaning   # 近10年重点词义高亮
            record["yrs"] = years        # 近10年高频年份
            record["tip"] = tip          # 真题考点与避坑提示
            if is_fu:
                record["fu"] = 1         # 熟词僻义徽章
        if phrases:
            record["ph"] = phrases       # [[en, cn], ...]

        words_out.append(record)

    # 2. 补充专家标注表中可能未出现在红宝书拼写中的近10年新兴高频词（如 well-being, trade-off, burnout 等）
    for key, ann in KAOYAN_10Y_ANNOTATIONS.items():
        if key in seen_words:
            continue
        seen_words.add(key)
        kb = kb_map.get(key, {})
        phrases = pick_best_phrases(kb.get("phrases", []), limit=3)
        pos = detect_primary_pos(ann["key_meaning"], kb.get("translations", []))
        record = {
            "id": len(words_out) + 1,
            "w": key,
            "pos": pos,
            "qm": ann["key_meaning"],
            "m": ann["key_meaning"],
            "t": "core_10y",
            "f": ann["freq_score"],
            "pg": 0,
            "k10": 1,
            "km": ann["key_meaning"],
            "yrs": ann["years"],
            "tip": ann["exam_tip"],
        }
        if ann["familiar_uncommon"]:
            record["fu"] = 1
        if phrases:
            record["ph"] = phrases
        words_out.append(record)

    # 按重要程度排序：近10年高频核心（按考频降序） -> 红宝书必考词 -> 大纲基础词 -> 拔高拓展词
    tier_order = {"core_10y": 0, "must_know": 1, "basic": 2, "advanced": 3}
    words_out.sort(key=lambda r: (tier_order[r["t"]], -r["f"], r["id"]))
    for new_id, rec in enumerate(words_out, start=1):
        rec["id"] = new_id
        stats["total"] += 1
        stats[f"tier_{rec['t']}"] += 1
        if rec.get("fu"):
            stats["familiar_uncommon"] += 1
        if rec.get("ph"):
            stats["with_phrases"] += 1

    with open(OUT_JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(words_out, f, ensure_ascii=False, separators=(",", ":"))

    meta = {
        "version": "2027.1",
        "title": "考研英语完整大纲词库（含近10年重点词义精注）",
        "yearsRange": "2017-2026",
        "stats": stats,
    }
    with open(OUT_META_PATH, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    size_kb = os.path.getsize(OUT_JSON_PATH) / 1024
    print(f"Built {OUT_JSON_PATH} ({size_kb:.1f} KB)")
    print("Stats:", json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    build()
