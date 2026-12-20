# -*- coding: utf-8 -*-
"""把官方 ESR 里剩下的 Firefox 品牌资源全部换成莲阅：图标、插画、品牌文案、Windows 磁贴、exe 图标。

为什么单独一个脚本（而不是塞进 patch-omni.py）：
  patch-omni.py 只管「文本/小文件覆盖 + 新增 chrome://lianyue 内容包」，
  这里是**按尺寸生成图片**（PIL 缩放主图）+ **保留原 viewBox 重绘 SVG** + **改 PE 资源**（rcedit），
  工具链和失败面都不一样，失败时能单独重跑。

做五件事：
  1. browser/omni.ja 的 branding 目录：about-logo(192/384) / about.png(300x236) /
     icon16~128 / document.ico / about-wordmark.svg / firefox-wordmark.svg
  2. omni.ja 里所有「名字带 firefox/fox」的图形（两个 jar 都扫）：标签条上的 Firefox View 图标、
     侧栏图标、newtab 首页 Logo、about:home 的 splash-logo、onboarding 的 fox-with-* 插画、
     devtools 的 aboutdebugging 图标、PDF 错误页插画 confused_fox.pdf ……
     —— 一律用「保留原 width/height/viewBox，把莲阅莲花按比例居中放进去」的方式重绘，
     这样布局尺寸不变，只是换了品牌图形。
  3. 品牌文案：localization/{zh-CN,en-US}/branding/brand.ftl + chrome/*/locale/branding/brand.properties
  4. 磁盘上的 Windows 磁贴：browser/VisualElements/*.png（300/142）+ *.VisualElementsManifest.xml 背景色
  5. 所有 exe 的图标（lianyue-core.exe / plugin-container.exe ...）→ rcedit
     —— 内核在流水线的 kernel 步骤里已改名，这里只管按名字挨个换图，不关心叫什么

用法：
  python scripts/patch-brand.py --package .cache/p3/build1
  python scripts/patch-brand.py --package .cache/p3/build1 --check
  python scripts/patch-brand.py --package .cache/p3/build1 --dry-run
"""
from __future__ import annotations

import argparse
import io
import json
import os
import re
import struct
import subprocess
import sys

from PIL import Image

_HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, _HERE)

# patch-omni.py 文件名带连字符，不能直接 import；用 importlib 按路径加载，复用它的 apply_jar。
import importlib.util as _ilu  # noqa: E402

_spec = _ilu.spec_from_file_location("patch_omni", os.path.join(_HERE, "patch-omni.py"))
omni = _ilu.module_from_spec(_spec)
_spec.loader.exec_module(omni)

ROOT = os.path.dirname(_HERE)
ICON_DIR = os.path.join(ROOT, "assets", "icon")
MASTER = os.path.join(ICON_DIR, "preview-512.png")     # 512x512 RGBA 主图（0.1 线莲阅·清「清荷」商标；1.0 线是五瓣尖莲）
ICO = os.path.join(ICON_DIR, "lianyue.ico")
SVG_LOGO = os.path.join(ICON_DIR, "lianyue.svg")
SVG_WORD = os.path.join(ICON_DIR, "lianyue-wordmark.svg")
RCEDIT = os.path.join(ROOT, ".cache", "rcedit.exe")

BRAND = {
    "short": "莲阅",
    "full": "莲阅浏览器",
    "ascii": "LianYue",
    "vendor": "LianYue",
}

# ---------------------------------------------------------------- PNG

def png_bytes(w: int, h: int | None = None) -> bytes:
    """从主图生成 w×h 的 PNG；非正方形按「居中贴到透明画布」处理，不拉伸变形。"""
    h = h or w
    master = Image.open(MASTER).convert("RGBA")
    if w == h:
        img = master.resize((w, h), Image.LANCZOS)
    else:
        side = min(w, h)
        logo = master.resize((side, side), Image.LANCZOS)
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        img.paste(logo, ((w - side) // 2, (h - side) // 2), logo)
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


# ---------------------------------------------------------------- SVG

_svg_src = io.open(SVG_LOGO, encoding="utf-8").read()


def _logo_body() -> str:
    """取 lianyue.svg 的 <svg> 内部内容（去掉外层标签）。"""
    start = _svg_src.index(">", _svg_src.index("<svg")) + 1
    end = _svg_src.rindex("</svg>")
    return _svg_src[start:end].strip()


_LOGO_BODY = _logo_body()
_LOGO_IDS = re.findall(r'id="([^"]+)"', _LOGO_BODY)
# 主图的深色圆角底：小尺寸 UI 图标里去掉，免得在深色侧栏/标签条上糊成一团
_BG_RECT = re.compile(r'<rect[^>]*fill="#101418"[^>]*/>')


def logo_inner(prefix: str, with_bg: bool = True) -> str:
    body = _LOGO_BODY
    if not with_bg:
        body = _BG_RECT.sub("", body, count=1)
    for _id in _LOGO_IDS:
        body = body.replace('id="%s"' % _id, 'id="%s%s"' % (prefix, _id))
        body = body.replace("url(#%s)" % _id, "url(#%s%s)" % (prefix, _id))
    return body


def svg_box(data: bytes) -> tuple[float, float, float, float]:
    """读原 SVG 的 width/height/viewBox，拿不到就假定 16x16。"""
    head = data[:3000].decode("utf-8", "replace")
    m = re.search(r'viewBox\s*=\s*["\']([^"\']+)["\']', head, re.I)
    if m:
        nums = [x for x in re.split(r"[,\s]+", m.group(1).strip()) if x]
        if len(nums) == 4:
            try:
                return tuple(float(x) for x in nums)  # type: ignore[return-value]
            except ValueError:
                pass
    w = re.search(r'\bwidth\s*=\s*["\']([\d.]+)', head)
    h = re.search(r'\bheight\s*=\s*["\']([\d.]+)', head)
    if w and h:
        return (0.0, 0.0, float(w.group(1)), float(h.group(1)))
    return (0.0, 0.0, 16.0, 16.0)


def _num(v: float) -> str:
    """数字格式化：保留 6 位小数并去掉尾随 0（几何量足够，且能和原值逐个对上）。"""
    s = ("%.6f" % v).rstrip("0").rstrip(".")
    return "0" if s in ("", "-0") else s


def logo_svg(orig: bytes, entry: str) -> bytes:
    """保留原图的画布尺寸与坐标原点，把莲花居中画进去（不改布局，只换品牌）。"""
    x, y, w, h = svg_box(orig)
    side = min(w, h)
    s = side / 512.0
    tx = x + (w - side) / 2.0
    ty = y + (h - side) / 2.0
    prefix = "ly_" + re.sub(r"\W", "_", entry) + "_"
    body = logo_inner(prefix, with_bg=side > 32)
    out = (
        "<!-- 莲阅 · 品牌图形（scripts/patch-brand.py 生成，替换上游 Firefox 图形） -->\n"
        '<svg xmlns="http://www.w3.org/2000/svg" width="%(w)s" height="%(h)s"'
        ' viewBox="%(x)s %(y)s %(w)s %(h)s">\n'
        '  <g transform="translate(%(tx)s %(ty)s) scale(%(s)s)">\n%(body)s\n  </g>\n</svg>\n'
    ) % {"x": _num(x), "y": _num(y), "w": _num(w), "h": _num(h),
         "tx": _num(tx), "ty": _num(ty), "s": _num(s), "body": body}
    return out.encode("utf-8")


# ---------------------------------------------------------------- branding 目录

def branding_images() -> dict[str, bytes]:
    """browser/omni.ja 里 branding 目录的 14 个品牌图（键 = omni 条目名）。"""
    svg_logo = io.open(SVG_LOGO, "rb").read()
    svg_word = io.open(SVG_WORD, "rb").read()
    ico = io.open(ICO, "rb").read()
    return {
        "chrome/browser/content/branding/about-logo.png": png_bytes(192),
        "chrome/browser/content/branding/about-logo@2x.png": png_bytes(384),
        "chrome/browser/content/branding/about-logo.svg": svg_logo,
        "chrome/browser/content/branding/about-logo-private.png": png_bytes(192),
        "chrome/browser/content/branding/about-logo-private@2x.png": png_bytes(384),
        "chrome/browser/content/branding/about.png": png_bytes(300, 236),
        "chrome/browser/content/branding/about-wordmark.svg": svg_word,
        "chrome/browser/content/branding/firefox-wordmark.svg": svg_word,
        "chrome/browser/content/branding/icon16.png": png_bytes(16),
        "chrome/browser/content/branding/icon32.png": png_bytes(32),
        "chrome/browser/content/branding/icon48.png": png_bytes(48),
        "chrome/browser/content/branding/icon64.png": png_bytes(64),
        "chrome/browser/content/branding/icon128.png": png_bytes(128),
        "chrome/browser/content/branding/document.ico": ico,
    }


# ---------------------------------------------------------------- 文案

def brand_ftl(locale: str) -> str:
    if locale == "zh-CN":
        return (
            "-brand-shorter-name = %(short)s\n"
            "-brand-short-name = %(short)s\n"
            "-brand-shortcut-name = %(ascii)s\n"
            "-brand-full-name = %(full)s\n"
            "-brand-product-name = %(full)s\n"
            "-vendor-short-name = %(vendor)s\n"
            "trademarkInfo = %(full)s 基于 Mozilla Gecko 构建；Firefox 与 Firefox 标志为 Mozilla 基金会的商标。\n"
        ) % BRAND
    return (
        "-brand-shorter-name = %(ascii)s\n"
        "-brand-short-name = %(ascii)s\n"
        "-brand-shortcut-name = %(ascii)s\n"
        "-brand-full-name = LianYue Browser\n"
        "-brand-product-name = LianYue Browser\n"
        "-vendor-short-name = %(vendor)s\n"
        "trademarkInfo = LianYue Browser is built on Mozilla Gecko. Firefox and the Firefox logos are trademarks of the Mozilla Foundation.\n"
    ) % BRAND


BRAND_PROPS = (
    "brandShorterName=%(short)s\n"
    "brandShortName=%(short)s\n"
    "brandFullName=%(full)s\n"
) % BRAND

BRANDING_PREFIX = "chrome/browser/content/branding/"
_FTL = re.compile(r"^localization/(zh-CN|en-US)/branding/brand\.ftl$")
_PROPS = re.compile(r"^chrome/[^/]+/locale/branding/brand\.properties$")

# ---------------------------------------------------------------- 狐狸图形清扫

# 名字里带这些词、且是图片的条目，视为「上游 Firefox 品牌图形」，换成莲花
FOX_NAME = re.compile(r"(firefox|fox)", re.I)
# 例外：wordmark 是「Firefox」字样（另有莲阅字标）、wallpaper 是风景底图（不含狐狸）
FOX_SKIP = re.compile(r"(wordmark|wallpaper)", re.I)
IMG_EXT = (".svg", ".png", ".ico")

# 名字里没有 firefox/fox、但确实是 Firefox 品牌图形的（靠手工点名）
EXTRA_IMAGES = (
    # about:home / about:welcome 的启动 Logo（就是那个橘子色圆标）
    "chrome/browser/content/activity-stream/data/content/assets/splash-logo.svg",
    # 设置页「设为默认浏览器」卡片里的狐狸吉祥物 Kit（「kit」是 Mozilla 给这只狐狸起的名字）
    "chrome/toolkit/skin/classic/global/illustrations/kit-happy.svg",
    "chrome/toolkit/skin/classic/global/illustrations/kit-concerned.svg",
    "chrome/toolkit/skin/classic/global/illustrations/kit-in-circle.svg",
    "chrome/browser/builtin-addons/newtab/data/data/content/assets/kit-in-circle.svg",
)


def is_brand_image(name: str) -> bool:
    low = name.lower()
    if name in EXTRA_IMAGES:
        return True
    base = low.rsplit("/", 1)[-1]
    return low.endswith(IMG_EXT) and bool(FOX_NAME.search(base)) and not FOX_SKIP.search(base)


def png_size(data: bytes) -> tuple[int, int]:
    return struct.unpack(">II", data[16:24])


def fox_candidates(jar: str) -> list[tuple[str, bytes]]:
    """品牌图形条目（名字像 Firefox 的 + 手工点名的），不管内容是否已经换过，供 --check 用。"""
    out = []
    for name, data in omni.iter_all(jar):
        if is_brand_image(name):
            out.append((name, data))
    return out


def brand_plan(jar: str, is_browser: bool, orig: dict[str, bytes] | None = None) -> dict[str, bytes]:
    """按 jar 内容算出替换表：branding 目录 + 所有狐狸图形 + 品牌文案。

    orig = 上游原始 jar 的条目（jar 旁边的 .orig 副本）。有它就以原始图形为几何依据重新生成，
    这样脚本可以反复重跑而结果一致（幂等），也不会因为「已经是莲阅」而漏检。
    """
    plan: dict[str, bytes] = {}
    brand = branding_images() if is_browser else {}
    orig = orig or {}
    for name, data in omni.iter_all(jar):
        low = name.lower()
        base = low.rsplit("/", 1)[-1]

        if is_browser:
            if name in brand:
                plan[name] = brand[name]
                continue
            if _FTL.match(name):
                plan[name] = brand_ftl(name.split("/")[1]).encode("utf-8")
                continue
            if _PROPS.match(name):
                plan[name] = BRAND_PROPS.encode("utf-8")
                continue
            if name.startswith(BRANDING_PREFIX):
                continue  # branding 目录里剩下的是 document_pdf.svg 这类通用图标

        if not is_brand_image(name):
            continue
        src = orig.get(name, data)
        if low.endswith(".svg"):
            if "莲阅" in src[:600].decode("utf-8", "replace"):
                continue  # 原始件本身就是我们的图（P2 覆盖层替换过，文件名沿用上游）
            plan[name] = logo_svg(src, name)
        elif low.endswith(".png"):
            w, h = png_size(src)
            plan[name] = png_bytes(w, h)
        # .ico 里没有狐狸（只有 branding/document.ico，已在上面处理）
    return plan


# ---------------------------------------------------------------- 磁盘：磁贴 / PDF 插画

# VisualElements 是 200% 图，「150/70」是逻辑尺寸
TILES = (("VisualElements_150.png", 300), ("VisualElements_70.png", 142),
         ("PrivateBrowsing_150.png", 300), ("PrivateBrowsing_70.png", 142))


def visual_elements(pkg: str, dry: bool) -> list[str]:
    """Windows 开始菜单磁贴：换图 + 把背景色从 Mozilla 紫改成图标底色。"""
    out = []
    ve_dir = os.path.join(pkg, "browser", "VisualElements")
    for f, size in TILES:
        p = os.path.join(ve_dir, f)
        if not os.path.exists(p):
            continue
        if not dry:
            with open(p, "wb") as fh:
                fh.write(png_bytes(size))
        out.append("VisualElements/" + f)

    for f in sorted(os.listdir(pkg)):
        if not f.endswith(".VisualElementsManifest.xml"):
            continue
        p = os.path.join(pkg, f)
        text = io.open(p, encoding="utf-8", errors="replace").read()
        new = re.sub(r"BackgroundColor='#[0-9a-fA-F]{6}'", "BackgroundColor='#101418'", text)
        if new != text and not dry:
            io.open(p, "w", encoding="utf-8", newline="\n").write(new)
        out.append(f)
    return out


def confused_fox_pdf() -> bytes:
    """PDF 阅读器「出错了」页面上的困惑狐狸插画 → 莲阅莲花（原页 1280x832）。"""
    page = Image.new("RGB", (1280, 832), (255, 255, 255))
    logo = Image.open(MASTER).convert("RGBA").resize((360, 360), Image.LANCZOS)
    page.paste(logo, (460, 236), logo)
    buf = io.BytesIO()
    page.save(buf, format="PDF", resolution=72)
    # PDF 里 PIL 会写当前时间；把 /CreationDate /ModDate 钉成固定值（等长替换，不动交叉引用偏移）
    return re.sub(rb"D:\d{14}Z", b"D:20260101000000Z", buf.getvalue())


def disk_images(pkg: str, dry: bool) -> list[str]:
    out = []
    p = os.path.join(pkg, "browser", "confused_fox.pdf")
    if os.path.exists(p):
        if not dry:
            with open(p, "wb") as fh:
                fh.write(confused_fox_pdf())
        out.append("confused_fox.pdf")
    return out


# ---------------------------------------------------------------- exe 图标

EXE_SKIP = {"lianyue.exe"}          # 启动器由 build-launcher.ps1 自己带图标


def exe_icons(pkg: str, dry: bool) -> list[str]:
    done = []
    if not os.path.exists(RCEDIT):
        return done
    for f in sorted(os.listdir(pkg)):
        low = f.lower()
        if not low.endswith(".exe") or low in EXE_SKIP:
            continue
        path = os.path.join(pkg, f)
        if dry:
            done.append(f + "（未执行）")
            continue
        rc = subprocess.call([RCEDIT, path, "--set-icon", ICO],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if rc == 0:
            done.append(f)
    return done


# ---------------------------------------------------------------- 主流程

def jars(pkg: str) -> tuple[str, str]:
    return os.path.join(pkg, "browser", "omni.ja"), os.path.join(pkg, "omni.ja")


def orig_entries(jar: str) -> dict[str, bytes]:
    """上游原始 jar（<jar>.orig）的条目表；没有就返回空表。"""
    p = jar + ".orig"
    return dict(omni.iter_all(p)) if os.path.exists(p) else {}


def apply(pkg: str, dry: bool) -> dict:
    bjar, rjar = jars(pkg)
    if not os.path.exists(bjar):
        raise SystemExit("缺 %s" % bjar)

    bplan = brand_plan(bjar, True, orig_entries(bjar))
    rplan = brand_plan(rjar, False, orig_entries(rjar))

    result = {
        "browser_entries": len(bplan),
        "root_entries": len(rplan),
        "browser_fox": sorted(n for n in bplan
                              if FOX_NAME.search(n.rsplit("/", 1)[-1]) and not n.startswith(BRANDING_PREFIX)),
        "root_fox": sorted(rplan),
    }
    if not dry:
        res = omni.apply_jar(bjar, bplan, "brand/browser")
        result["browser_replaced"] = len(res.get("replaced", []))
        result["browser_added"] = len(res.get("added", []))
        result["browser_bytes"] = res.get("bytes_after")
        if rplan:
            res2 = omni.apply_jar(rjar, rplan, "brand/root")
            result["root_replaced"] = len(res2.get("replaced", []))
            result["root_bytes"] = res2.get("bytes_after")

    result["disk"] = disk_images(pkg, dry) + visual_elements(pkg, dry)
    result["exe"] = exe_icons(pkg, dry)
    return result


def check_fox_entries(cur: dict[str, bytes], jar: str, orig: dict[str, bytes]) -> int:
    """验证所有「名字像 Firefox 品牌」的图形都已是莲阅，且画布尺寸没被改坏。"""
    bad = 0
    for entry, data in sorted(fox_candidates(jar)):
        low = entry.lower()
        if low.endswith(".png"):
            w, h = png_size(data)
            ok = data == png_bytes(w, h)
            print("  [%s] %-62s PNG %dx%d" % ("PASS" if ok else "FAIL", entry, w, h))
        else:
            t = data.decode("utf-8", "replace")
            ok = "莲阅" in t
            ob = orig.get(entry)
            box_ok = True
            if ob is not None and low.endswith(".svg"):
                a, b = svg_box(ob), svg_box(data)
                box_ok = all(abs(p - q) < 1e-3 for p, q in zip(a, b))
                ok = ok and box_ok
            print("  [%s] %-62s %s" % ("PASS" if ok else "FAIL",
                                       entry, "viewBox/尺寸保持" if box_ok else "尺寸被改坏"))
        bad += 0 if ok else 1
    return bad


def check(pkg: str) -> int:
    bjar, rjar = jars(pkg)
    cur_b = dict(omni.iter_all(bjar))
    cur_r = dict(omni.iter_all(rjar))
    bad = 0
    orig: dict[str, bytes] = {}
    if os.path.exists(bjar + ".orig"):
        orig.update(dict(omni.iter_all(bjar + ".orig")))
    print("== branding 目录 ==")
    for entry, want in branding_images().items():
        got = cur_b.get(entry)
        if got is None:
            print("  [FAIL] 缺条目 %s" % entry)
            bad += 1
            continue
        if entry.endswith(".png"):
            gw, gh = png_size(got)
            ww, wh = png_size(want)
            ok = (gw, gh) == (ww, wh)
            print("  [%s] %-34s %dx%d" % ("PASS" if ok else "FAIL", entry.rsplit("/", 1)[-1], gw, gh))
            bad += 0 if ok else 1
        else:
            ok = got == want
            print("  [%s] %-34s %d bytes" % ("PASS" if ok else "FAIL", entry.rsplit("/", 1)[-1], len(got)))
            bad += 0 if ok else 1

    print("\n== 狐狸图形（browser jar） ==")
    bad += check_fox_entries(cur_b, bjar, orig)
    print("\n== 狐狸图形（root jar） ==")
    bad += check_fox_entries(cur_r, rjar, orig)

    print("\n== 品牌文案 ==")
    for name, text in cur_b.items():
        if _FTL.match(name):
            t = text.decode("utf-8", "replace")
            ok = ("= Firefox" not in t) and (BRAND["short"] in t or BRAND["ascii"] in t)
            print("  [%s] %s" % ("PASS" if ok else "FAIL", name))
            bad += 0 if ok else 1
        elif _PROPS.match(name):
            t = text.decode("utf-8", "replace")
            ok = "Firefox" not in t
            print("  [%s] %s" % ("PASS" if ok else "FAIL", name))
            bad += 0 if ok else 1

    print("\n== 磁盘：磁贴 / PDF 插画 / manifest ==")
    ve_dir = os.path.join(pkg, "browser", "VisualElements")
    for f, size in TILES:
        p = os.path.join(ve_dir, f)
        if not os.path.exists(p):
            continue
        w, h = Image.open(p).size
        ok = (w, h) == (size, size)
        print("  [%s] %-24s %dx%d" % ("PASS" if ok else "FAIL", f, w, h))
        bad += 0 if ok else 1
    for f in sorted(os.listdir(pkg)):
        if not f.endswith(".VisualElementsManifest.xml"):
            continue
        t = io.open(os.path.join(pkg, f), encoding="utf-8", errors="replace").read()
        ok = "BackgroundColor='#101418'" in t
        print("  [%s] %-24s" % ("PASS" if ok else "FAIL", f))
        bad += 0 if ok else 1
    pdf = os.path.join(pkg, "browser", "confused_fox.pdf")
    if os.path.exists(pdf):
        d = open(pdf, "rb").read()
        same = d == confused_fox_pdf()
        m = re.search(rb"MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)", d)
        ok = same
        print("  [%s] confused_fox.pdf  %d bytes  MediaBox=%s"
              % ("PASS" if ok else "FAIL", len(d), m.groups() if m else "?"))
        bad += 0 if ok else 1

    print("\n== exe 图标（PE 里的 icon 组） ==")
    try:
        import pefile
    except ImportError:
        print("  [WARN] 没装 pefile，跳过 exe 检查")
        return bad
    for f in sorted(os.listdir(pkg)):
        if not f.lower().endswith(".exe"):
            continue
        p = os.path.join(pkg, f)
        try:
            pe = pefile.PE(p, fast_load=True)
            pe.parse_data_directories(
                directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_RESOURCE"]])
            groups, icons = [], 0
            for e in getattr(pe, "DIRECTORY_ENTRY_RESOURCE", []).entries:
                if e.id == 14:      # RT_GROUP_ICON
                    groups = [x.id for x in e.directory.entries]
                if e.id == 3:       # RT_ICON
                    icons = len(e.directory.entries)
            print("  [%s] %-30s 组 %-8s 图 %d" % ("PASS" if groups else "WARN", f, groups or "无", icons))
        except Exception as exc:                                  # noqa: BLE001
            print("  [WARN] %s 解析失败：%s" % (f, exc))
    return bad


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", required=True, help="已解压的便携目录")
    ap.add_argument("--check", action="store_true", help="只检查，不写")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if args.check:
        return 1 if check(args.package) else 0

    res = apply(args.package, args.dry_run)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
