"""Offline consistency check for the platform packages and the unzipped game.

Use --windows-only for PC-only builds. Only standard-library ZIP and file access is
needed. Android signature checks live in android/build.py and Windows runtime
checks live in windows/Smoke.cs.
"""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

GAME = Path(__file__).resolve().parents[1]
DIST = GAME.parent / "release"
WIN = "Frontier-Windows-x64-v0.1.2"
APK = "Frontier-Android-v0.1.1.apk"
PUBLIC = json.loads((GAME / "web-files.json").read_text(encoding="utf-8-sig"))


def require(value, message):
    if not value:
        raise ValueError(message)


def check_names(archive, wanted):
    actual = [item.filename for item in archive.infolist() if not item.is_dir()]
    require(len(actual) == len(set(actual)), "Duplicate archive entries")
    require(set(actual) == set(wanted), f"Unexpected or missing files: {set(actual) ^ set(wanted)}")
    for name in actual:
        require("\\" not in name and ".." not in name.split("/") and not name.startswith("/"), name)


def same(archive, entry, source):
    require(archive.read(entry) == source.read_bytes(), f"Content mismatch: {entry}")


def windows():
    base = WIN + "/"
    aliases = {
        "开始游戏.txt": GAME / "开始游戏.txt",
        "runtime/desktop.cjs": GAME / "windows/desktop.cjs",
        "runtime/LICENSE-qrcode.txt": GAME / "vendor/qrcode-LICENSE.txt",
        "runtime/game/web-files.json": GAME / "web-files.json",
    }
    for module in ["session.js", "server.cjs", "storage.cjs", "discovery.cjs"]:
        aliases["runtime/host/" + module] = GAME / "host" / module
    files = list(aliases) + [
        "游城拓荒.exe", "runtime/node.exe", "runtime/LICENSE-node.txt",
        "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll",
        "WebView2Loader.dll", "runtime/LICENSE-WebView2.txt", "runtime/NOTICE-WebView2.txt",
    ]
    with ZipFile(DIST / (WIN + ".zip")) as z:
        check_names(z, [base + name for name in files] + [base + "runtime/game/" + f for f in PUBLIC])
        for name, source in aliases.items():
            same(z, base + name, source)
        for name in PUBLIC:
            same(z, base + "runtime/game/" + name, GAME / name)
        for name in files + ["runtime/game/" + f for f in PUBLIC]:
            same(z, base + name, DIST / WIN / name)
        print(f"Windows: {len(files) + len(PUBLIC)} files. ZIP and extracted application agree.")


def android():
    aliases = {
        "assets/private/session.js": GAME / "host/session.js",
        "assets/private/engine.js": GAME / "android/engine.js",
        "assets/private/local-api.js": GAME / "android/local-api.js",
        "assets/private/LICENSE-qrcode.txt": GAME / "vendor/qrcode-LICENSE.txt",
        "res/drawable-nodpi-v4/frontier_bird.png": GAME / "assets/bird.png",
    }
    files = [
        "AndroidManifest.xml", "resources.arsc", "classes.dex", "res/drawable/frontier_mark.xml",
        "res/drawable/frontier_mono.xml", "res/mipmap/frontier.xml", "res/mipmap-v33/frontier.xml",
        "assets/private/native.json", "assets/web-files.json",
    ]
    with ZipFile(DIST / APK) as z:
        check_names(z, files + list(aliases) + ["assets/web/" + f for f in PUBLIC])
        for name, source in aliases.items():
            same(z, name, source)
        require(json.loads(z.read("assets/web-files.json")) == PUBLIC, "Android manifest differs")
        for name in PUBLIC:
            same(z, "assets/web/" + name, GAME / name)
        print(f"Android: {len(files) + len(aliases) + len(PUBLIC)} files. Assets agree with Windows.")


if __name__ == "__main__":
    require(len(PUBLIC) == len(set(PUBLIC)) and "index.html" in PUBLIC, "Invalid web manifest")
    parser = argparse.ArgumentParser()
    parser.add_argument("--windows-only", action="store_true", help="Verify just the Windows distribution")
    args = parser.parse_args()
    windows()
    artifacts = [WIN + ".zip"]
    if not args.windows_only:
        android()
        artifacts.append(APK)
    for archive in artifacts:
        digest = hashlib.sha256((DIST / archive).read_bytes()).hexdigest()
        saved = (DIST / (archive + ".sha256")).read_text(encoding="utf-8-sig").strip().split()
        require(len(saved) == 2 and saved[0].lower() == digest and saved[1].lstrip("*") == archive,
                "Bad checksum file: " + archive)
        print(f"{digest}  {archive}")
