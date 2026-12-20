#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rebuild-portable.py — 莲阅浏览器「换内核 → 出便携包」流水线

一次跑完：取内核 → 改名/品牌 → 启动器与图标 → omni 覆盖 → 策略/配置 → 出厂 profile → 打包 + 哈希。

用法
  # 只看计划（不写盘）
  python scripts/rebuild-portable.py --source "D:\\dl\\firefox-esr" --out "D:\\English_Road\\LianYue-next" --dry-run

  # 真跑
  python scripts/rebuild-portable.py --source "D:\\dl\\firefox-esr.zip" --out "D:\\English_Road\\LianYue-next"

  # 只跑某几步（P1 移植 ESR 时常用）
  python scripts/rebuild-portable.py --source ... --out ... --only brand,omni,zip

退出码：0 成功 / 1 某步失败 / 2 参数错误
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import uuid
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS = os.path.join(ROOT, "scripts")
STEPS = ["prepare", "brand", "kernel", "launcher", "omni", "icons", "policy", "profile", "zip"]
# 打包时跳过的文件名后缀：omni 覆盖留的备份、patch-omni 的临时文件
SKIP_SUFFIXES = (".orig", ".ly")

# 内核 exe 的名字：启动器 lianyue.exe 只认这个名字（同目录、去掉 lianyue- 前缀就是进程名）
CORE_NAME = "lianyue-core.exe"
UPSTREAM_CORE = "firefox.exe"

# 内核改名之后要清掉的东西：全是「安装版 / 自更新」的零件，便携包用不到，
# 而且每一样都会把用户带回原版 Firefox 的行为（第二条启动入口、第二个更新器）。
KERNEL_PRUNE = (
    "firefox.exe.sig",                        # 改名后签名对不上；留着只会让系统当成官方 Firefox
    "private_browsing.exe",                   # 另一条入口：不带 profile 直开隐私窗口（看着就是「黑屏」）
    "private_browsing.VisualElementsManifest.xml",
    "default-browser-agent.exe",              # 独立进程去注册默认浏览器，便携版不该往系统里写
    "updater.exe", "updater.ini", "update-settings.ini",
    "precomplete", "removed-files",           # 更新器收尾用的清单，没更新器就是垃圾
    "uninstall", "desktop-launcher",          # 安装器的卸载助手 / 桌面快捷方式助手
    "maintenanceservice.exe", "maintenanceservice_installer.exe",
    "installation_dir_layout",
)

BRAND = {
    "Name": "LianYue",
    "Vendor": "LianYue",
    "RemotingName": "lianyue",
    "ID": "{ec8030f7-c20a-464f-9b0e-13a3a9e97384}",
}

report: dict = {"steps": [], "warnings": [], "errors": []}


def log(msg: str) -> None:
    print(msg, flush=True)


def note(step: str, status: str, detail: str = "") -> None:
    report["steps"].append({"step": step, "status": status, "detail": detail})
    log("  [%-4s] %s %s" % (status, step, detail))


# ------------------------------------------------------------------ 工具
def run_ps(script: str, *args: str) -> int:
    cmd = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
           os.path.join(SCRIPTS, script), *args]
    log("  > " + " ".join(os.path.basename(c) if i == 5 else c for i, c in enumerate(cmd)))
    p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="ignore")
    if p.returncode != 0:
        report["errors"].append("%s 失败：%s" % (script, (p.stdout or "")[-500:] + (p.stderr or "")[-500:]))
    return p.returncode


def read_ini(path: str) -> dict:
    out, sec = {}, None
    for line in io.open(path, encoding="utf-8", errors="ignore"):
        line = line.strip()
        if line.startswith("[") and line.endswith("]"):
            sec = line[1:-1]
        elif "=" in line and sec and not line.startswith(("#", ";")):
            k, v = line.split("=", 1)
            out["%s.%s" % (sec, k.strip())] = v.strip()
    return out


def read_ini_sections(path: str) -> list[tuple[str, list[list[str]]]]:
    """读成 [[section, [[k, v], ...]], ...]，保留原始顺序与重复键位置。"""
    secs: list[tuple[str, list[list[str]]]] = []
    sec = None
    for line in io.open(path, encoding="utf-8", errors="ignore"):
        s = line.strip()
        if s.startswith("[") and s.endswith("]"):
            sec = [s[1:-1], []]
            secs.append(sec)
        elif "=" in s and sec is not None and not s.startswith(("#", ";")):
            k, v = s.split("=", 1)
            sec[1].append([k.strip(), v.strip()])
    return secs


def set_ini(secs: list[tuple[str, list[list[str]]]], section: str, key: str, value: str) -> None:
    for name, kvs in secs:
        if name != section:
            continue
        for kv in kvs:
            if kv[0] == key:
                kv[1] = value
                return
        kvs.append([key, value])
        return
    secs.append([section, [[key, value]]])


def emit_ini(secs: list[tuple[str, list[list[str]]]]) -> str:
    merged: list[tuple[str, list[list[str]]]] = []
    index: dict[str, int] = {}
    for name, kvs in secs:                     # 同名段合并，避免二次运行时出现重复 [App]
        if name not in index:
            index[name] = len(merged)
            merged.append((name, [list(kv) for kv in kvs]))
        else:
            merged[index[name]][1].extend(list(kv) for kv in kvs)
    out = []
    for name, kvs in merged:
        out.append("[%s]" % name)
        seen = set()
        for k, v in kvs:
            if k in seen:                      # 同段内同名键只留第一个
                continue
            seen.add(k)
            out.append("%s=%s" % (k, v))
        out.append("")
    return "\n".join(out).rstrip("\n") + "\n"


def ini_block(pairs: list[tuple[str, str]]) -> str:
    lines, last = [], None
    for k, v in pairs:
        if "." in k:
            s, key = k.split(".", 1)
            if s != last:
                lines.append("[%s]" % s)
                last = s
            lines.append("%s=%s" % (key, v))
        else:
            lines.append("%s=%s" % (k, v))
    return "\n".join(lines) + "\n"


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest().upper()


# ------------------------------------------------------------------ 步骤
def step_prepare(src: str, out: str, force: bool) -> None:
    if os.path.isdir(out) and os.listdir(out) and not force:
        note("prepare", "SKIP", "输出目录已存在且非空（加 --force 覆盖）")
        return
    if src.lower().endswith(".zip"):
        os.makedirs(out, exist_ok=True)
        with zipfile.ZipFile(src) as z:
            z.extractall(out)
        # 有些便携包自带一层顶层目录
        top = [d for d in os.listdir(out) if os.path.isdir(os.path.join(out, d))]
        if len(top) == 1 and not os.path.exists(os.path.join(out, "xul.dll")):
            inner = os.path.join(out, top[0])
            for name in os.listdir(inner):
                shutil.move(os.path.join(inner, name), os.path.join(out, name))
            os.rmdir(inner)
        note("prepare", "OK", "解压自 %s（%.1f MB）" % (os.path.basename(src), os.path.getsize(src) / 1048576))
        return
    if os.path.isdir(src):
        if os.path.isdir(out):
            shutil.rmtree(out)
        shutil.copytree(src, out)
        note("prepare", "OK", "复制自 %s" % src)
        return
    raise SystemExit("源既不是目录也不是 zip：%s" % src)


def step_brand(out: str, version: str) -> None:
    app = os.path.join(out, "application.ini")
    if not os.path.exists(app):
        note("brand", "FAIL", "缺少 application.ini")
        return
    secs = read_ini_sections(app)
    src_milestone = read_ini(app).get("App.Version", "0")
    plat = os.path.join(out, "platform.ini")
    if os.path.exists(plat):
        src_milestone = read_ini(plat).get("Build.Milestone", src_milestone)

    for k, v in (("Name", BRAND["Name"]), ("Vendor", BRAND["Vendor"]),
                 ("RemotingName", BRAND["RemotingName"]), ("ID", BRAND["ID"]),
                 ("Version", src_milestone),
                 ("SourceRepository", "https://github.com/mozilla-firefox/firefox")):
        set_ini(secs, "App", k, v)
    with io.open(app, "w", encoding="utf-8", newline="\n") as f:
        f.write(emit_ini(secs))

    # build-info.json：记录「我们的版本 / 上游内核」
    bi = {
        "product": "莲阅浏览器",
        "appName": "lianyue",
        "version": version,
        "buildRoute": "A+B (rename + PE resources + omni.ja repack, no compile)",
        "upstreamProduct": "Firefox ESR",
        "upstreamVersion": src_milestone,
        "upstreamGecko": src_milestone,
        "homepage": "moz-extension://4d8de53f-0d9b-5634-bbfc-79336c7bca69/newtab.html",
        "upstreamGeckoSrc": "https://github.com/mozilla-firefox/firefox",
        "license": "MPL-2.0",
    }
    with io.open(os.path.join(out, "build-info.json"), "w", encoding="utf-8") as f:
        json.dump(bi, f, ensure_ascii=False, indent=2)
    note("brand", "OK", "application.ini 品牌=LianYue，内核沿用 %s" % src_milestone)


def step_kernel(out: str) -> None:
    """把内核 exe 从官方名 firefox.exe 改成 lianyue-core.exe，并清掉安装版零件。

    为什么必须在流水线里做（而不是手工改一次）：启动器 lianyue.exe 写死了找同目录的
    lianyue-core.exe。少了它，双击出来的就是「程序目录不完整，请重新解压整个压缩包」，
    用户看到的却是「压缩路径有问题」。改名 + 清残留都在这里做，重建就不会再漏。
    """
    core = os.path.join(out, CORE_NAME)
    src = os.path.join(out, UPSTREAM_CORE)
    if os.path.exists(core) and not os.path.exists(src):
        note("kernel", "SKIP", "内核已经是 %s" % CORE_NAME)
    elif not os.path.exists(src):
        note("kernel", "FAIL", "既没有 %s 也没有 %s（包目录不完整）" % (UPSTREAM_CORE, CORE_NAME))
    else:
        os.replace(src, core)                  # 同一分区内的原子改名
        note("kernel", "OK", "%s → %s（%.1f MB）" % (
            UPSTREAM_CORE, CORE_NAME, os.path.getsize(core) / 1048576))

    # 磁贴清单：Windows 只认「和 exe 同基名」的 <exe>.VisualElementsManifest.xml
    old_ve = os.path.join(out, "firefox.VisualElementsManifest.xml")
    new_ve = os.path.join(out, os.path.splitext(CORE_NAME)[0] + ".VisualElementsManifest.xml")
    if os.path.exists(old_ve):
        os.replace(old_ve, new_ve)
        note("kernel", "OK", "磁贴清单 → %s" % os.path.basename(new_ve))

    gone = []
    for name in KERNEL_PRUNE:
        p = os.path.join(out, name)
        if os.path.isdir(p):
            shutil.rmtree(p, ignore_errors=True)
            gone.append(name + "/")
        elif os.path.exists(p):
            os.remove(p)
            gone.append(name)
    if gone:
        note("kernel", "OK", "清掉安装版零件 %d 项：%s%s" % (
            len(gone), ", ".join(gone[:8]), "…" if len(gone) > 8 else ""))
    else:
        note("kernel", "SKIP", "安装版零件已清过")

    # 自检：包里不允许再有 firefox 名字的东西（这一条正是用户肉眼看到的问题）
    left = []
    for base, dnames, fnames in os.walk(out):
        for n in list(fnames) + list(dnames):
            if "firefox" in n.lower():
                left.append(os.path.relpath(os.path.join(base, n), out))
    if left:
        note("kernel", "FAIL", "仍有 firefox 命名的文件/目录：%s" % ", ".join(left[:6]))
    else:
        note("kernel", "OK", "包内已无 firefox 命名的文件/目录")


def step_launcher(out: str, version: str) -> None:
    if not os.path.exists(os.path.join(SCRIPTS, "build-launcher.ps1")):
        note("launcher", "SKIP", "没有 build-launcher.ps1")
        return
    rc = run_ps("build-launcher.ps1", "-App", out, "-Version", version)
    note("launcher", "OK" if rc == 0 else "FAIL", "lianyue.exe + 图标" if rc == 0 else "见 errors")


def step_omni(out: str) -> None:
    jar = os.path.join(out, "browser", "omni.ja")
    if not os.path.exists(jar):
        note("omni", "FAIL", "缺少 browser/omni.ja")
        return
    # 换内核后走 Python 版覆盖层：官方 ESR 的 omni.ja 是「优化布局」，.NET ZipFile 打不开，
    # 而且新版还要往 root omni.ja 里**新增**条目（chrome://lianyue/ 内容包）。
    script = os.path.join(ROOT, "scripts", "patch-omni.py")
    # --no-backup：不写 omni.ja.orig。这些备份会被后面的 zip 步骤一起收走（~32 MB），
    # 而产物是可复现重建的，要回滚重跑一次比留着备份更干净。
    rc = subprocess.call([sys.executable, script, "--package", out, "--no-backup"])
    note("omni", "OK" if rc == 0 else "FAIL",
         "品牌覆盖 + chrome://lianyue 内容包 + preferences 补丁" if rc == 0 else "见上方输出")


def step_icons(out: str) -> None:
    """把所有 Firefox 品牌图换成莲阅：omni.ja 里的 branding/狐狸插画、磁贴、PDF 插画、exe 图标。

    必须在 omni 之后跑——那一遍写的是文本和样式，这一遍才动图形与 PE 资源；
    顺序反了的话 patch-omni 的整包重写会把这里刚写好的图再搬一遍（虽然内容一样，但没必要）。
    """
    script = os.path.join(ROOT, "scripts", "patch-brand.py")
    if not os.path.exists(script):
        note("icons", "SKIP", "没有 patch-brand.py")
        return
    rc = subprocess.call([sys.executable, script, "--package", out])
    note("icons", "OK" if rc == 0 else "FAIL",
         "branding PNG/SVG + 狐狸插画 + 磁贴 + exe 图标" if rc == 0 else "见上方输出")


def step_policy(out: str, version: str = "") -> None:
    src = os.path.join(ROOT, "distribution", "policies.json")
    dst_dir = os.path.join(out, "distribution")
    os.makedirs(dst_dir, exist_ok=True)
    if not os.path.exists(src):
        note("policy", "FAIL", "仓库里没有 distribution/policies.json")
        return
    shutil.copy2(src, os.path.join(dst_dir, "policies.json"))
    cfg = os.path.join(ROOT, "lianyue.cfg")
    if os.path.exists(cfg):
        # lianyue.cfg 里的产品版本号在打包时跟着 --version 走，避免设置页
        # 「关于莲阅」显示的还是上一次的版本（源码里永远是对外发布前的占位值）。
        text = io.open(cfg, encoding="utf-8").read()
        if version:
            text, n = re.subn(r'pref\("lianyue\.version",\s*"[^"]*"\)',
                              'pref("lianyue.version", "%s")' % version,
                              text, count=1)
            if not n:
                note("policy", "WARN", "lianyue.cfg 里没找到 lianyue.version")
        dst_cfg = os.path.join(out, "lianyue.cfg")
        with io.open(dst_cfg, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
    # 来源/许可说明：解压就能看到，不必先开浏览器去 about:license 里翻
    for name in ("NOTICE.md", "LICENSE", "LICENSE-ghostery-adblocker"):
        src_doc = os.path.join(ROOT, name)
        if os.path.exists(src_doc):
            shutil.copy2(src_doc, os.path.join(out, name))
        else:
            note("policy", "WARN", "缺 %s（来源说明不完整）" % name)

    auto = os.path.join(ROOT, "defaults", "pref", "lianyue-autoconfig.js")
    if os.path.exists(auto):
        pref_dir = os.path.join(out, "defaults", "pref")
        os.makedirs(pref_dir, exist_ok=True)
        shutil.copy2(auto, os.path.join(pref_dir, "lianyue-autoconfig.js"))
    else:
        note("policy", "WARN", "缺 defaults/pref/lianyue-autoconfig.js → AutoConfig 不会生效")
        return
    try:
        json.load(io.open(src, encoding="utf-8-sig"))
    except Exception as exc:                                  # noqa: BLE001
        note("policy", "FAIL", "policies.json 不是合法 JSON：%s" % exc)
        return
    note("policy", "OK", "policies.json + lianyue.cfg")


def pin_uuids(prof: str) -> None:
    """把随包扩展的 moz-extension UUID 固定下来（写 profile/user.js）。

    Add-on 装进 profile 后 UUID 是随机生成的，而 policies.json 里的主页地址
    （moz-extension://<uuid>/newtab.html）是写死的 → 不钉住就白屏。
    这里用 uuid5(命名空间, 'lianyue:' + 扩展ID) 生成稳定 UUID，只要扩展 ID 不变就永远一致。
    """
    ext_dir = os.path.join(prof, "extensions")
    if not os.path.isdir(ext_dir):
        return
    uuids = {}
    for f in sorted(os.listdir(ext_dir)):
        if not f.endswith(".xpi"):
            continue
        try:
            with zipfile.ZipFile(os.path.join(ext_dir, f)) as z:
                mf = json.loads(z.read("manifest.json").decode("utf-8-sig"))
            eid = (mf.get("browser_specific_settings", {}).get("gecko", {}) or {}).get("id")
        except Exception as exc:                       # noqa: BLE001
            note("profile", "WARN", "读不出 %s 的扩展 ID：%s" % (f, exc))
            continue
        if not eid:
            continue
        uuids[eid] = str(uuid.uuid5(uuid.NAMESPACE_URL, "lianyue:" + eid))
    if not uuids:
        return
    payload = json.dumps(uuids, ensure_ascii=False, separators=(",", ":"))
    lines = [
        "// 莲阅浏览器出厂 profile —— 由 scripts/rebuild-portable.py 生成，勿手改",
        'user_pref("extensions.webextensions.uuids", %s);' % json.dumps(payload),
        'user_pref("extensions.autoDisableScopes", 0);',
        # 启动骨架屏（窗口画出来之前那张「大图标 + 灰块」）。内核默认值在
        # patch-omni 里改成了 false，这里再写一遍 user 分支 —— 出厂 profile 里
        # 有这条，用户换内核/换包也不会又冒出来。
        'user_pref("browser.startup.preXulSkeletonUI", false);',
        "",
    ]
    with io.open(os.path.join(prof, "user.js"), "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines))
    note("profile", "OK", "已在 user.js 钉住 %d 个扩展 UUID（新标签页 UUID=%s）" % (
        len(uuids), uuids.get("lianyue@lianyue.local", "?")))


# 出厂 profile 用**白名单**收拾：构建机只要跑过一遍浏览器，profile 里就会长出几十个
# 运行时文件（prefs.js / places.sqlite / logins.db / parent.lock / gmp-widevinecdm …）。
# 最坑的是 prefs.js —— 它会把「侧栏被收起了 / 已经纠正过了 / 上次停在哪一页」这类
# 一次性状态一起发给用户（0.1beta「侧栏展开没有」就是这么来的）。
# 所以只保留这三样，其余一律删掉：
PROFILE_KEEP = ("chrome", "extensions", "user.js")


def step_profile(out: str, ext_dir: str | None) -> None:
    prof = os.path.join(out, "profile")
    os.makedirs(os.path.join(prof, "chrome"), exist_ok=True)
    os.makedirs(os.path.join(prof, "extensions"), exist_ok=True)
    for css in ("userChrome.css", "userContent.css"):
        p = os.path.join(ROOT, "chrome", css)
        if os.path.exists(p):
            shutil.copy2(p, os.path.join(prof, "chrome", css))
    # 外观开关层：chrome/lianyue/（appearance.css + ui-registry.json）
    # userChrome.css 里用 @import url("lianyue/appearance.css") 引它，
    # AutoConfig 从同一目录读 ui-registry.json 决定根元素上的 class。
    src_ui = os.path.join(ROOT, "chrome", "lianyue")
    dst_ui = os.path.join(prof, "chrome", "lianyue")
    n_ui = 0
    if os.path.isdir(src_ui):
        os.makedirs(dst_ui, exist_ok=True)
        for f in os.listdir(src_ui):
            s = os.path.join(src_ui, f)
            if os.path.isfile(s):
                shutil.copy2(s, os.path.join(dst_ui, f))
                n_ui += 1
    if n_ui:
        note("profile", "OK", "chrome/lianyue: %d files" % n_ui)
    n = 0
    if ext_dir and os.path.isdir(ext_dir):
        for f in os.listdir(ext_dir):
            if f.endswith(".xpi"):
                shutil.copy2(os.path.join(ext_dir, f), os.path.join(prof, "extensions", f))
                n += 1
    note("profile", "OK" if n else "WARN", "chrome/ 两份 CSS + %d 个 XPI" % n)
    pin_uuids(prof)

    # 抹掉构建机留下的运行时状态（白名单之外全删，见 PROFILE_KEEP 注释）
    gone = []
    for name in os.listdir(prof):
        if name in PROFILE_KEEP:
            continue
        fp = os.path.join(prof, name)
        if os.path.isdir(fp):
            shutil.rmtree(fp, ignore_errors=True)
        else:
            try:
                os.remove(fp)
            except OSError:
                continue
        gone.append(name)
    if gone:
        note("profile", "OK", "清掉构建机运行时状态 %d 项（含 prefs.js / *.sqlite / gmp-*）：%s" % (
            len(gone), ", ".join(sorted(gone)[:6]) + ("…" if len(gone) > 6 else "")))
    # extensions/ 里只留 XPI（解包目录、临时文件都不该进包）
    ext_dir_in_prof = os.path.join(prof, "extensions")
    for name in os.listdir(ext_dir_in_prof):
        if not name.endswith(".xpi"):
            fp = os.path.join(ext_dir_in_prof, name)
            if os.path.isdir(fp):
                shutil.rmtree(fp, ignore_errors=True)
            else:
                try:
                    os.remove(fp)
                except OSError:
                    pass


def step_zip(out: str) -> None:
    zp = out.rstrip("\\/") + ".zip"
    if os.path.exists(zp):
        os.remove(zp)
    files = dirs = 0
    with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for base, dnames, fnames in os.walk(out):
            rel = os.path.relpath(base, out)
            if rel != ".":
                dirs += 1
            for f in fnames:
                if f.endswith(SKIP_SUFFIXES) or "startupcache" in rel.lower():
                    continue
                full = os.path.join(base, f)
                arc = os.path.relpath(full, out).replace("\\", "/")
                z.write(full, arc)
                files += 1
    size = os.path.getsize(zp)
    digest = sha256_file(zp)
    note("zip", "OK", "%s（%d 文件 / %d 目录 / %s 字节 / sha256 %s）" % (
        os.path.basename(zp), files, dirs, "{:,}".format(size), digest))
    report["artifact"] = {"path": zp, "bytes": size, "sha256": digest, "files": files, "dirs": dirs}


# ------------------------------------------------------------------ main
def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True, help="Firefox ESR 目录或 zip")
    ap.add_argument("--out", required=True, help="输出目录")
    ap.add_argument("--version", default="1.0beta", help="产品版本（写进 build-info.json / PE）")
    ap.add_argument("--ext-dir", default=os.path.join(ROOT, "build", "xpi"), help="XPI 目录")
    ap.add_argument("--only", default="", help="逗号分隔，仅跑指定步骤：%s" % ",".join(STEPS))
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    todo = [s for s in STEPS if not args.only or s in args.only.split(",")]
    unknown = [s for s in args.only.split(",") if s and s not in STEPS]
    if unknown:
        print("未知步骤：%s（可选：%s）" % (unknown, STEPS))
        return 2

    log("莲阅换内核流水线  源=%s  输出=%s  版本=%s" % (args.source, args.out, args.version))
    log("步骤：%s%s" % (", ".join(todo), "（dry-run）" if args.dry_run else ""))

    if args.dry_run:
        plan = {
            "prepare": "解压/复制上游内核到输出目录",
            "brand": "写 application.ini（LianYue）+ build-info.json",
            "kernel": "firefox.exe → lianyue-core.exe + 清掉安装版/自更新零件",
            "launcher": "build-launcher.ps1（lianyue.exe + rcedit 图标/版本）",
            "omni": "apply-omni-overrides.ps1（26 处覆盖）",
            "icons": "patch-brand.py（品牌图/狐狸插画/磁贴/exe 图标）",
            "policy": "拷 distribution/policies.json + lianyue.cfg",
            "profile": "拷 chrome/*.css + XPI 到 profile/",
            "zip": "打包 + sha256 + 体积统计",
        }
        for s in todo:
            log("  - %-9s %s" % (s, plan[s]))
        warn = []
        if not os.path.exists(args.source):
            warn.append("源不存在：%s" % args.source)
        if not os.path.exists(os.path.join(ROOT, "distribution", "policies.json")):
            warn.append("缺少 distribution/policies.json")
        for w in warn:
            log("  ! " + w)
        report["warnings"] = warn
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0

    try:
        for s in todo:
            log("→ %s" % s)
            if s == "prepare":
                step_prepare(args.source, args.out, args.force)
            elif s == "brand":
                step_brand(args.out, args.version)
            elif s == "kernel":
                step_kernel(args.out)
            elif s == "launcher":
                step_launcher(args.out, args.version)
            elif s == "omni":
                step_omni(args.out)
            elif s == "icons":
                step_icons(args.out)
            elif s == "policy":
                step_policy(args.out, args.version)
            elif s == "profile":
                step_profile(args.out, args.ext_dir)
            elif s == "zip":
                step_zip(args.out)
    except SystemExit:
        raise
    except Exception as exc:                                  # noqa: BLE001
        report["errors"].append("%s: %s" % (type(exc).__name__, exc))
        log("  [FAIL] %s" % exc)

    log("\n结果：%d 步，%d 个错误" % (len(report["steps"]), len(report["errors"])))
    rows = report["steps"]
    print(json.dumps({"artifact": report.get("artifact"), "errors": report["errors"]},
                     ensure_ascii=False, indent=2))
    out_json = os.path.join(ROOT, "build", "rebuild-report.json")
    os.makedirs(os.path.dirname(out_json), exist_ok=True)
    with io.open(out_json, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    return 0 if not report["errors"] and all(r["status"] != "FAIL" for r in rows) else 1


if __name__ == "__main__":
    sys.exit(main())
