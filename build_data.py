#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从 Atlas Academy 公开数据接口生成 fgo-bond 所需的 data.js。

用法:
    python build_data.py            # 国服 + 日服
    python build_data.py CN         # 只要国服
    python build_data.py --proxy http://127.0.0.1:7897

数据来源:
    https://api.atlasacademy.io/export/{region}/basic_servant.json
    https://api.atlasacademy.io/export/{region}/nice_equip.json
"""

import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# 缓存放到系统临时目录，避免把几十 MB 的原始数据留在项目文件夹里
CACHE_DIR = os.path.join(tempfile.gettempdir(), "fgo-bond-cache")
IMG_DIR = os.path.join(BASE_DIR, "img")
OUT_FILE = os.path.join(BASE_DIR, "data.js")

API = "https://api.atlasacademy.io/export/{region}/{name}"
REGIONS = ("CN", "JP")

# 职阶排序（按游戏内习惯），未知职阶排最后
CLASS_ORDER = [
    "Saber", "Archer", "Lancer", "Rider", "Caster", "Assassin", "Berserker",
    "Shielder", "Ruler", "Avenger", "MoonCancer", "Alterego", "Foreigner",
    "Pretender", "Beast", "BeastII", "BeastI", "BeastIIIR", "BeastIIIL",
    "BeastIV", "UOlgaMarie", "GrandCaster", "BeastClass",
]


def log(msg):
    print(msg, flush=True)


def build_opener(proxy):
    if proxy:
        handler = urllib.request.ProxyHandler({"http": proxy, "https": proxy})
        return urllib.request.build_opener(handler)
    return urllib.request.build_opener()


def fetch(url, opener, cache_name, use_cache=True, retries=3):
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, cache_name)
    if use_cache and os.path.exists(path) and os.path.getsize(path) > 1000:
        with open(path, "rb") as f:
            return json.loads(f.read())
    last = None
    for attempt in range(retries):
        try:
            t0 = time.time()
            with opener.open(url, timeout=300) as r:
                raw = r.read()
            with open(path, "wb") as f:
                f.write(raw)
            log("  download %-40s %6.1f MB  %4.1fs" % (cache_name, len(raw) / 1048576, time.time() - t0))
            return json.loads(raw)
        except Exception as e:  # noqa: BLE001
            last = e
            log("  retry %d: %s" % (attempt + 1, e))
            time.sleep(2)
    raise SystemExit("下载失败: %s (%s)" % (url, last))


def tidy_name(name):
    # 部分礼装名使用全角字符，保持原样即可；这里只去掉首尾空白
    return (name or "").strip()


def is_bond_func(func):
    return func.get("funcType") == "servantFriendshipUp"


def cond_label(detail):
    """从游戏内描述里提取〔...〕条件文本，作为界面上显示的"户口"。"""
    if not detail:
        return ""
    parts = re.findall(r"〔([^〕]+)〕", detail)
    if not parts:
        return "全体从者"
    return " 或 ".join(p.strip() for p in parts)


def func_value(func):
    """返回 (百分比加成 or None, 固定点数 or None)"""
    rate = None
    add = None
    for sval in func.get("svals") or []:
        if "RateCount" in sval and rate is None:
            rate = sval["RateCount"] / 10.0
        if "AddCount" in sval and add is None:
            add = sval["AddCount"]
    return rate, add


def func_conditions(func):
    """把礼装羁绊加成的作用范围解析成 DNF：[[traitId, ...], ...]

    外层是"或"，内层是"且"。空列表表示无限制（全体）。
    """
    script = func.get("script") or {}
    overwrite = script.get("overwriteTvals") or []
    groups = []
    if overwrite:
        for group in overwrite:
            ids = []
            for t in group or []:
                if isinstance(t, dict) and "id" in t:
                    ids.append(int(t["id"]))
                elif isinstance(t, int):
                    ids.append(t)
            groups.append(ids)
    else:
        fv = func.get("functvals") or []
        ids = [int(t["id"]) for t in fv if isinstance(t, dict) and "id" in t]
        # functvals 里多个特性是"或"的关系（例：〔星之力〕或〔恶〕），
        # 拆成多个单元素组，不能合成一个"且"组。
        for i in ids:
            groups.append([i])
    # 去重、去空组
    cleaned = []
    for g in groups:
        g2 = []
        for i in g:
            if i not in g2:
                g2.append(i)
        if g2 and g2 not in cleaned:
            cleaned.append(g2)
    return cleaned


def collect_ces(equips):
    """从礼装导出里挑出所有带羁绊加成的礼装，合并同 id 的多个强化阶段。"""
    by_id = {}
    for e in equips:
        funcs = []
        for skill in e.get("skills") or []:
            for func in skill.get("functions") or []:
                if is_bond_func(func):
                    funcs.append((skill, func))
        if not funcs:
            continue

        # 同一张礼装可能同时有 自身 与 队伍 两种效果（活动礼装），优先队伍
        party_funcs = [x for x in funcs if x[1].get("funcTargetType") != "self"]
        chosen = party_funcs or funcs

        has_party = any(f.get("funcTargetType") == "ptFull" for _, f in chosen)
        event_ids = set()
        conds = None
        base_rate = 0.0
        mlb_rate = 0.0
        base_add = 0
        mlb_add = 0
        target_self = not has_party
        detail_mlb = ""
        detail_base = ""

        for skill, func in chosen:
            rate, add = func_value(func)
            cond = func_conditions(func)
            if conds is None or (len(cond) and not len(conds)):
                conds = cond
            is_mlb = skill.get("condLimitCount", 0) >= 4 or skill.get("strengthStatus") == 99
            if is_mlb and skill.get("detail"):
                detail_mlb = skill["detail"]
            if not is_mlb and skill.get("detail"):
                detail_base = skill["detail"]
            if rate is not None:
                if is_mlb:
                    mlb_rate = max(mlb_rate, rate)
                else:
                    base_rate = max(base_rate, rate)
            if add is not None:
                if is_mlb:
                    mlb_add = max(mlb_add, add)
                else:
                    base_add = max(base_add, add)
            sval_event = (func.get("svals") or [{}])[0]
            if isinstance(sval_event, dict) and sval_event.get("EventId"):
                event_ids.add(sval_event["EventId"])

        # 兜底：只有一档数值的礼装（如英灵逢魔），两档视为相同
        if base_rate == 0 and mlb_rate:
            base_rate = mlb_rate / 5.0
        if mlb_rate == 0 and base_rate:
            mlb_rate = base_rate
        if base_add == 0 and mlb_add:
            base_add = mlb_add
        if mlb_add == 0 and base_add:
            mlb_add = base_add

        label = cond_label(detail_mlb or detail_base)
        if not label:
            label = "全体从者" if not conds else ""

        if event_ids:
            kind = "event"
        elif base_add or mlb_add:
            kind = "flat"
        elif conds:
            kind = "limited"
        else:
            kind = "all"

        if kind == "event" and label == "全体从者":
            label = "活动关卡内"

        faces = ((e.get("extraAssets") or {}).get("faces") or {}).get("equip") or {}
        face = next(iter(faces.values()), "")

        by_id[e["id"]] = {
            "id": e["id"],
            "no": e.get("collectionNo", 0),
            "name": tidy_name(e.get("name")),
            "rarity": e.get("rarity", 0),
            "face": "img/ce/%s.png" % e["id"],
            "faceUrl": face,
            "kind": kind,
            "label": label,
            "detail": detail_mlb or detail_base,
            "conds": conds or [],
            "base": round(base_rate, 1),
            "mlb": round(mlb_rate, 1),
            "flatBase": base_add,
            "flatMlb": mlb_add,
            "selfOnly": target_self,
            "events": sorted(event_ids),
        }
    return sorted(by_id.values(), key=lambda c: (c["no"], c["id"]))


def servant_face(s):
    """取从者头像 URL（优先第一再临）。"""
    faces = ((s.get("extraAssets") or {}).get("faces") or {})
    asc = faces.get("ascension") or {}
    for key in ("1", "2", "3", "4", "0"):
        if asc.get(key):
            return asc[key]
    for group in faces.values():
        for url in (group or {}).values():
            if url:
                return url
    return s.get("face") or ""


def collect_servants(servants, trait_names):
    """提取从者的完整特性集合。

    游戏里不少特性不在基础特性表里，而是在：
      - traitAdd：常驻追加特性（如〔兽科〕）；
      - ascensionAdd.individuality.ascension / costume：特定再临或灵衣形态下的
        整套特性（如灵衣形态的两仪式、第三再临的泳装基亚拉）。
    只看基础特性会把「兽科」这类户口严重漏算，所以这里全部合并，
    并把「只存在于特定形态」的特性单独记下来，界面上会标注。
    """
    merged = {}

    for s in servants:
        # 只保留可编成从者（排除敌人 / 试用等）
        if s.get("type") not in (None, "normal"):
            continue
        # collectionNo 为 0 的是不可编成的 NPC/战斗用副本，会在图鉴里重复出现
        if not s.get("collectionNo"):
            continue

        base = []
        for t in s.get("traits") or []:
            tid = t.get("id")
            if tid is None:
                continue
            base.append(int(tid))
            if int(tid) not in trait_names and t.get("name"):
                trait_names[int(tid)] = t["name"]

        # 常驻追加特性（跳过活动限定）
        for add in s.get("traitAdd") or []:
            if add.get("eventId"):
                continue
            if add.get("condType") not in (None, "none"):
                continue
            for t in add.get("trait") or []:
                tid = t.get("id")
                if tid is None:
                    continue
                if int(tid) not in base:
                    base.append(int(tid))
                if int(tid) not in trait_names and t.get("name"):
                    trait_names[int(tid)] = t["name"]

        # 特定再临 / 灵衣形态下的特性
        cond = {}
        add_by_form = (s.get("ascensionAdd") or {}).get("individuality") or {}
        for asc, lst in (add_by_form.get("ascension") or {}).items():
            # Atlas 的 ascension 键 0 表示初期形态（即第一再临），1~4 表示第 1~4 再临
            n = int(asc)
            label_asc = "第%d再临" % (1 if n == 0 else n)
            for t in lst or []:
                tid = int(t["id"])
                if tid not in base:
                    cond.setdefault(tid, label_asc)
        for cos, lst in (add_by_form.get("costume") or {}).items():
            for t in lst or []:
                tid = int(t["id"])
                if tid not in base:
                    cond.setdefault(tid, "灵衣")

        rec = {
            "id": s["id"],
            "no": s.get("collectionNo", 0),
            "name": s.get("name") or s.get("originalName") or "",
            "cls": s.get("className") or "",
            "clsId": s.get("classId", 0),
            "rar": s.get("rarity", 0),
            "attr": s.get("attribute") or "",
            "traits": base + [tid for tid in cond if tid not in base],
            "cond": {str(k): v for k, v in cond.items()},
            "face": "img/svt/%s.png" % s["id"],
            "faceUrl": servant_face(s),
        }

        key = rec["no"] or rec["id"]
        if key in merged:
            # 同一图鉴编号可能有多个内部 id（战斗用副本等），合并特性
            old = merged[key]
            for tid in rec["traits"]:
                if tid not in old["traits"]:
                    old["traits"].append(tid)
            for tid, form in rec["cond"].items():
                if tid not in old["cond"] and int(tid) not in old["traits"]:
                    old["cond"][tid] = form
        else:
            merged[key] = rec

    out = list(merged.values())
    out.sort(key=lambda x: (x["no"], x["id"]))
    return out


def download_images(jobs, opener):
    """jobs: [(url, 相对路径)]，已存在的跳过。返回 (成功数, 字节数, 失败数)"""
    from concurrent.futures import ThreadPoolExecutor

    todo = []
    seen = set()
    for url, rel in jobs:
        if not url or rel in seen:
            continue
        seen.add(rel)
        path = os.path.join(IMG_DIR, rel)
        if os.path.exists(path) and os.path.getsize(path) > 0:
            continue
        todo.append((url, rel, path))

    if not todo:
        return 0, 0, 0

    def one(job):
        url, rel, path = job
        try:
            with opener.open(url, timeout=60) as r:
                raw = r.read()
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(raw)
            return len(raw)
        except Exception:  # noqa: BLE001
            return -1

    ok = 0
    total = 0
    bad = 0
    with ThreadPoolExecutor(max_workers=12) as pool:
        for i, size in enumerate(pool.map(one, todo), 1):
            if size < 0:
                bad += 1
            else:
                ok += 1
                total += size
            if i % 100 == 0 or i == len(todo):
                log("  图片 %d/%d" % (i, len(todo)))
    return ok, total, bad


def build_region(region, opener):
    log("[%s] 拉取数据..." % region)
    servants_raw = fetch(API.format(region=region, name="nice_servant.json"), opener,
                         "%s_nice_servant.json" % region)
    equips_raw = fetch(API.format(region=region, name="nice_equip.json"), opener,
                       "%s_nice_equip.json" % region)

    trait_names = {}
    servants = collect_servants(servants_raw, trait_names)
    ces = collect_ces(equips_raw)

    # 图片本地化：从者头像 + 礼装卡面
    jobs = []
    for sv in servants:
        jobs.append((sv.get("faceUrl"), "svt/%s.png" % sv["id"]))
    for ce in ces:
        jobs.append((ce.get("faceUrl"), "ce/%s.png" % ce["id"]))
    log("[%s] 下载图片（已存在的跳过）..." % region)
    ok, total, bad = download_images(jobs, opener)
    log("[%s] 图片：新增 %d 张 / %.1f MB，失败 %d" % (region, ok, total / 1048576.0, bad))

    # 补全条件里出现但特性表里没有翻译的特性名
    for ce in ces:
        for group in ce["conds"]:
            for tid in group:
                trait_names.setdefault(tid, str(tid))

    log("[%s] 从者 %d 骑，羁绊礼装 %d 张" % (region, len(servants), len(ces)))
    return {
        "region": region,
        "servants": servants,
        "ces": ces,
        "traits": {str(k): v for k, v in trait_names.items()},
    }


def main():
    args = [a for a in sys.argv[1:]]
    proxy = None
    regions = []
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--proxy":
            i += 1
            proxy = args[i]
        elif a.upper() in REGIONS:
            regions.append(a.upper())
        else:
            raise SystemExit("未知参数: %s" % a)
        i += 1
    if not regions:
        regions = list(REGIONS)

    proxy = proxy or os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    opener = build_opener(proxy)
    if proxy:
        log("使用代理: %s" % proxy)

    data = {"updated": time.strftime("%Y-%m-%d"), "regions": {}}
    for region in regions:
        try:
            data["regions"][region] = build_region(region, opener)
        except SystemExit:
            if proxy:
                raise
            log("直连失败，改为尝试本地代理 127.0.0.1:7897 ...")
            proxy = "http://127.0.0.1:7897"
            opener = build_opener(proxy)
            data["regions"][region] = build_region(region, opener)

    with open(OUT_FILE, "w", encoding="utf-8") as f:
        f.write("/* 由 build_data.py 自动生成，请勿手动修改 */\n")
        f.write("window.FGO_DATA=")
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")

    log("写入 %s (%.0f KB)" % (OUT_FILE, os.path.getsize(OUT_FILE) / 1024))

    # 体检：列出覆盖人数为 0 或异常的礼装，方便发现映射问题
    for region, rd in data["regions"].items():
        trait_sets = [set(s["traits"]) for s in rd["servants"]]
        for ce in rd["ces"]:
            if ce["kind"] == "event":
                continue
            conds = ce["conds"]
            if not conds:
                count = len(rd["servants"])
            else:
                count = sum(1 for ts in trait_sets if any(all(t in ts for t in g) for g in conds))
            if count == 0:
                log("  [警告] %s %s 覆盖 0 人: %s" % (region, ce["name"], conds))


if __name__ == "__main__":
    main()
