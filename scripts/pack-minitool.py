import base64
import json
import os
import subprocess
import sys
import zipfile
from PIL import Image

ROOT = r"c:\Users\shiko\Desktop\月光小镇"
DIST = os.path.join(ROOT, "dist-minitool")
OUT_ZIP = os.path.join(ROOT, "release", "drift-diary-minitool.zip")
AUDIT_PY = r"C:\Users\shiko\.gemini\antigravity\skills\minitool-zip-builder\scripts\audit_artifact.py"
AUDIT_JS = r"C:\Users\shiko\.gemini\antigravity\skills\minitool-zip-builder\scripts\audit_artifact.mjs"


def run(cmd, cwd=ROOT):
    print("+", " ".join(cmd) if isinstance(cmd, list) else cmd)
    res = subprocess.run(cmd, cwd=cwd, shell=isinstance(cmd, str))
    if res.returncode != 0:
        sys.exit(res.returncode)


def shrink_audio():
    audio_dir = os.path.join(DIST, "audio")
    if not os.path.isdir(audio_dir):
        return
    for name in os.listdir(audio_dir):
        fp = os.path.join(audio_dir, name)
        if not os.path.isfile(fp) or not name.lower().endswith(".mp3"):
            continue
        size = os.path.getsize(fp)
        if size <= 120 * 1024:
            continue
        tmp = fp + ".tmp.mp3"
        # Trim ambient loops to 15s, mono 48kbps for <10 MiB offline bundle
        res = subprocess.run(
            ["ffmpeg", "-y", "-i", fp, "-t", "15", "-ac", "1", "-b:a", "48k", tmp],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if res.returncode == 0 and os.path.exists(tmp) and os.path.getsize(tmp) < size:
            os.replace(tmp, fp)
            print(f"  audio {name}: {size // 1024}K -> {os.path.getsize(fp) // 1024}K")
        elif os.path.exists(tmp):
            os.remove(tmp)


def shrink_images():
    ui_dir = os.path.join(DIST, "ui")
    if not os.path.isdir(ui_dir):
        return
    for r, _, fs in os.walk(ui_dir):
        for name in fs:
            fp = os.path.join(r, name)
            size = os.path.getsize(fp)
            if size <= 120 * 1024:
                continue
            ext = os.path.splitext(name)[1].lower()
            if ext not in (".png", ".jpg", ".jpeg"):
                continue
            try:
                img = Image.open(fp)
                w, h = img.size
                if max(w, h) > 900:
                    scale = 900.0 / max(w, h)
                    img = img.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
                tmp = fp + ".tmp" + ext
                if ext == ".png":
                    if img.mode == "RGBA":
                        img = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE)
                    else:
                        img = img.convert("P", palette=Image.Palette.ADAPTIVE, colors=256)
                    img.save(tmp, optimize=True)
                else:
                    img.convert("RGB").save(tmp, quality=78, optimize=True)
                if os.path.exists(tmp) and os.path.getsize(tmp) < size:
                    os.replace(tmp, fp)
                    print(f"  image {name}: {size // 1024}K -> {os.path.getsize(fp) // 1024}K")
                elif os.path.exists(tmp):
                    os.remove(tmp)
            except Exception as e:
                print(f"  skip image {name}: {e}")


ALLOWED_EXTS = {
    ".html", ".css", ".js", ".png", ".jpg", ".jpeg", ".gif",
    ".webp", ".svg", ".woff", ".woff2", ".json",
}


def prune_disallowed_files():
    """移除小红书小工具容器白名单之外的文件（如 .mp3/.wav）"""
    removed = 0
    for r, _, fs in os.walk(DIST):
        for f in fs:
            ext = os.path.splitext(f)[1].lower()
            if ext not in ALLOWED_EXTS:
                os.remove(os.path.join(r, f))
                removed += 1
    # 清理空目录
    for r, dirs, fs in os.walk(DIST, topdown=False):
        if not dirs and not fs and r != DIST:
            os.rmdir(r)
    print(f"Pruned {removed} non-whitelist file(s) (e.g. .mp3/.wav)")


def make_zip():
    os.makedirs(os.path.dirname(OUT_ZIP), exist_ok=True)
    with zipfile.ZipFile(OUT_ZIP, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for r, dirs, fs in os.walk(DIST):
            dirs[:] = [d for d in dirs if not d.startswith(".")]
            for f in fs:
                if f.startswith(".") or f.endswith(".map"):
                    continue
                ext = os.path.splitext(f)[1].lower()
                if ext not in ALLOWED_EXTS:
                    continue
                fp = os.path.join(r, f)
                arc = os.path.relpath(fp, DIST).replace("\\", "/")
                zf.write(fp, arc)
    size_mb = os.path.getsize(OUT_ZIP) / (1024 * 1024)
    print(f"Created {OUT_ZIP} ({size_mb:.2f} MiB, {os.path.getsize(OUT_ZIP)} bytes)")


AMBIENT_NAMES = {"waves.mp3", "birds.mp3", "seagulls.mp3", "crickets.mp3", "cafe.mp3", "wind-chimes.mp3", "rain.mp3"}


def pack_audio_to_json():
    """将音频压缩为轻量 MP3 并打包为 assets/audio-pack.json，供 Web Audio 解码播放"""
    audio_dir = os.path.join(DIST, "audio")
    if not os.path.isdir(audio_dir):
        return
    pack = {}
    for name in sorted(os.listdir(audio_dir)):
        fp = os.path.join(audio_dir, name)
        if not os.path.isfile(fp):
            continue
        ext = os.path.splitext(name)[1].lower()
        if ext not in (".mp3", ".wav"):
            continue
        tmp = fp + ".min.mp3"
        cmd = ["ffmpeg", "-y", "-i", fp]
        if name in AMBIENT_NAMES:
            cmd += ["-t", "8", "-ac", "1", "-b:a", "32k"]
        else:
            cmd += ["-t", "3.5", "-ac", "1", "-b:a", "32k"]
        cmd.append(tmp)
        res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        src_for_b64 = tmp if (res.returncode == 0 and os.path.exists(tmp)) else fp
        with open(src_for_b64, "rb") as fh:
            pack[f"./audio/{name}"] = base64.b64encode(fh.read()).decode("ascii")
        if os.path.exists(tmp):
            os.remove(tmp)

    out_js = os.path.join(DIST, "assets", "audio-pack.js")
    os.makedirs(os.path.dirname(out_js), exist_ok=True)
    with open(out_js, "w", encoding="utf-8") as fh:
        fh.write("window.__AUDIO_PACK__=")
        json.dump(pack, fh, separators=(",", ":"))
        fh.write(";")

    index_html = os.path.join(DIST, "index.html")
    if os.path.isfile(index_html):
        with open(index_html, "r", encoding="utf-8") as fh:
            html = fh.read()
        tag = '<script defer src="./assets/audio-pack.js"></script>'
        app_tag = '<script defer src="./assets/app.js"></script>'
        if tag not in html:
            if app_tag in html:
                html = html.replace(app_tag, f"{tag}\n    {app_tag}", 1)
            elif "</head>" in html:
                html = html.replace("</head>", f"    {tag}\n  </head>", 1)
            with open(index_html, "w", encoding="utf-8") as fh:
                fh.write(html)

    print(f"Packed {len(pack)} audio tracks -> assets/audio-pack.js ({os.path.getsize(out_js) // 1024} KiB)")


def main():
    run("npx vite build --config vite.minitool.config.ts")
    print("Optimizing images, packing audio-pack.json & pruning disallowed files...")
    pack_audio_to_json()
    shrink_images()
    prune_disallowed_files()
    make_zip()
    print("--- Official Audit (Python) ---")
    run([sys.executable, AUDIT_PY, DIST])
    run([sys.executable, AUDIT_PY, OUT_ZIP])
    print("--- Official Audit (Node) ---")
    run(["node", AUDIT_JS, DIST])
    run(["node", AUDIT_JS, OUT_ZIP])


if __name__ == "__main__":
    main()
