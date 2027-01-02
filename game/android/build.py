"""Build and verify a sideloadable Android test APK on Windows using JDK 17+.

Third party build inputs are pinned and cached outside the repository.
No Gradle installation, Android device or external game service is needed.
"""
from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import shutil
import struct
import subprocess
import tempfile
from urllib.request import urlopen
import xml.etree.ElementTree as ET
import zipfile

HERE = Path(__file__).resolve().parent
GAME = HERE.parent
CACHE = Path(tempfile.gettempdir()) / "ak-android-build-8a27" / "tools"
KEYS = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "FrontierLocal" / "Android"
TOOLS = {
    "aosp35.jar": (
        "https://android.googlesource.com/platform/prebuilts/sdk/+/refs/heads/main/35/public/android.jar?format=TEXT",
        "ee568219aa3754977207a8fd849fdbf3a299658dd26dd0907d39ca830587f8aa"),
    "aapt2.jar": (
        "https://dl.google.com/dl/android/maven2/com/android/tools/build/aapt2/8.8.2-12006047/aapt2-8.8.2-12006047-windows.jar",
        "8894041225d8701b60d7785e1353b6b5b94c8a1bed22616b96e0f636a9983bb3"),
    "r8.jar": (
        "https://dl.google.com/dl/android/maven2/com/android/tools/r8/8.8.34/r8-8.8.34.jar",
        "84f28f3934f983af27939460e6b7b5e617530bcf8d61d9f72bb035b6819ec900"),
    "apksig.jar": (
        "https://dl.google.com/dl/android/maven2/com/android/tools/build/apksig/8.8.2/apksig-8.8.2.jar",
        "c070ed1394629d74641aa0906f60b2ffa1ee77e6366a1f93437f59717b1aeb89"),
    "json.jar": (
        "https://repo.maven.apache.org/maven2/org/json/json/20240303/json-20240303.jar",
        "3cf6cd6892e32e2b4c1c39e0f52f5248a2f5b37646fdfbb79a66b46b618414ed"),
}


def require(condition, message):
    if not condition:
        raise RuntimeError(str(message))


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def run(*args, env=None, capture=False):
    command = [str(s) for s in args]
    result = subprocess.run(command, check=True, env=env, stdout=subprocess.PIPE if capture else None,
                            stderr=subprocess.STDOUT if capture else None)
    return result.stdout.decode("utf-8", errors="replace") if capture else None


def find_jdk(override):
    possible = []
    if override:
        possible.append(Path(override))
    else:
        for key in ("ANDROID_JAVA_HOME", "JAVA_HOME", "JDK_HOME"):
            if os.getenv(key):
                possible.append(Path(os.environ[key]))
        if shutil.which("javac.exe"):
            possible.append(Path(shutil.which("javac.exe")).resolve().parents[1])
        for prefix in {Path(os.environ.get("ProgramFiles", "C:/Program Files")),
                       Path(GAME.anchor) / "Program Files"}:
            for pattern in ("Android/Android Studio/jbr", "Java/jdk*", "JetBrains/*/jbr", "PyCharm*/jbr"):
                possible.extend(prefix.glob(pattern))
    for p in possible:
        folder = p / "bin"
        if not all((folder / f"{name}.exe").is_file() for name in ["javac", "java", "keytool"]):
            continue
        version = run(folder / "javac.exe", "-version", capture=True)
        match = re.search(r"javac (\d+)", version)
        if match and int(match.group(1)) >= 17:
            print(f"Using {version.strip()} in {folder}", flush=True)
            return folder
    raise RuntimeError("JDK 17+ not found. Use --jdk PATH to specify its installation folder.")


def fetch_tools(test, offline):
    CACHE.mkdir(parents=True, exist_ok=True)
    for name, (url, expect) in TOOLS.items():
        if name == "json.jar" and not test:
            continue
        path = CACHE / name
        if path.is_file() and sha256(path.read_bytes()) == expect:
            continue
        require(not offline, "Missing or changed offline tool: " + str(path))
        print(f"Reading {name} from {url.split('/')[2]}", flush=True)
        with urlopen(url, timeout=180) as response:
            data = response.read()
            if response.headers.get("Content-Encoding") == "gzip":
                data = gzip.decompress(data)
        if name == "aosp35.jar":
            data = base64.b64decode(data)
        require(sha256(data) == expect, f"Unexpected contents for {name}. Verify the source before changing its pin.")
        path.write_bytes(data)


def test_jvm(jdk, work):
    out = work / "test-classes"
    out.mkdir()
    src = HERE / "src/cn/frontier/localtable"
    run(jdk / "javac.exe", "-J-Duser.language=en", "-encoding", "UTF-8", "--release", "8",
        "-cp", CACHE / "json.jar", "-d", out, src / "Lan.java", src / "TableServer.java",
        src / "ClientRequests.java",
        src / "Room.java", src / "LocalApi.java", src / "WebOrigin.java", src / "BackNavigation.java",
        HERE / "tests/TransportTest.java", HERE / "tests/RuntimeTest.java")
    cp = os.pathsep.join([str(out), str(CACHE / "json.jar")])
    run(jdk / "java.exe", "-cp", cp, "cn.frontier.localtable.TransportTest")
    node = shutil.which("node")
    require(node, "--test requires Node.js to execute the bundled JS engine.")
    run(node, "--test", HERE / "tests/bridge.test.cjs", HERE / "tests/local-api.test.cjs")
    run(jdk / "java.exe", "-cp", cp, "cn.frontier.localtable.RuntimeTest", node, GAME, work / "desktop-peer")


def debug_identity(jdk, folder):
    folder = folder.resolve()
    require(not folder.is_relative_to(GAME.parent), "Keep Android signing keys outside this repository")
    folder.mkdir(parents=True, exist_ok=True)
    key = folder / "test.p12"
    secret = folder / "test.pass"
    require(key.is_file() == secret.is_file(), "Signing credentials incomplete. Restore the original pair.")
    password = secret.read_text(encoding="ascii").strip() if key.exists() else secrets.token_hex(24)
    env = dict(os.environ, FRONTIER_BUILD_PASS=password)
    if not key.exists():
        run(jdk / "keytool.exe", "-J-Duser.language=en", "-genkeypair", "-keystore", key, "-storetype", "PKCS12",
            "-alias", "frontier", "-keyalg", "RSA", "-keysize", "2048",
            "-validity", "10950", "-dname", "CN=Frontier Local Test",
            "-storepass:env", "FRONTIER_BUILD_PASS", "-keypass:env", "FRONTIER_BUILD_PASS", env=env)
        secret.write_text(password, encoding="ascii")
    return key, env


def asset_files():
    index = GAME / "web-files.json"
    require(index.is_file(), "Missing game/web-files.json")
    files = json.loads(index.read_text(encoding="utf-8-sig"))
    require(isinstance(files, list) and "index.html" in files, "Check game/web-files.json")
    require(len(files) == len(set(files)), "Remove duplicate assets")
    require("__frontier-local.js" not in files, "The Android owner bootstrap must remain private")
    assets = {"web-files.json": json.dumps(files, ensure_ascii=False).encode()}
    for name in sorted(set(files) | {"core/data.js", "core/engine.js"}):
        rel = PurePosixPath(name)
        path = (GAME / name).resolve()
        require(rel.as_posix() == name and path.is_relative_to(GAME) and path.is_file() and
                all(not p.startswith(".") for p in rel.parts) and ":" not in name and "\\" not in name and
                rel.parts[0] not in {"host", "android", "tests", "build", "private"},
                "Unexpected asset " + repr(name))
        assets["web/" + name] = path.read_bytes()
    assets["private/session.js"] = (GAME / "host/session.js").read_bytes()
    # Installed guests and hosts must agree even when the web UI was
    # updated separately from the Android package.
    version, _ = app_version()
    for source, pattern in (("web/kit.js", r"""\bversion\s*:\s*["']([^"']+)["']"""),
                            ("private/session.js", r"""\bconst\s+RELEASE\s*=\s*["']([^"']+)["']""")):
        match = re.search(pattern, assets[source].decode("utf-8-sig"))
        require(match and match.group(1) == version,
                f"Android {version} does not match the game release in {source}")
    assets["private/engine.js"] = (HERE / "engine.js").read_bytes()
    assets["private/local-api.js"] = (HERE / "local-api.js").read_bytes()
    license_text = (GAME / "vendor/qrcode-LICENSE.txt").read_bytes()
    require(b"MIT License" in license_text and b"Kazuhiko Arase" in license_text and
            b"THE SOFTWARE IS PROVIDED" in license_text, "Incomplete QR library license")
    assets["private/LICENSE-qrcode.txt"] = license_text
    html = assets["web/index.html"].decode("utf-8-sig")
    for link in re.findall(r"""(?:src|href)\s*=\s*["']([^"']+)["']""", html, flags=re.I):
        require(link.split("?", 1)[0].removeprefix("./") in files,
                f"Referenced by index.html but missing from web-files.json: {link}")
    # A release can outlive several edits to Java code or resources. Allow
    # --check to catch that as well as stale desktop scripts and artwork.
    inputs = [HERE / "AndroidManifest.xml", *sorted((HERE / "src").rglob("*.java")),
              *(f for f in sorted((HERE / "res").rglob("*")) if f.is_file())]
    assets["private/native.json"] = json.dumps({
        f.relative_to(HERE).as_posix(): sha256(f.read_bytes()) for f in inputs
    }, sort_keys=True).encode()
    return assets


def app_version():
    manifest = ET.parse(HERE / "AndroidManifest.xml").getroot()
    namespace = "{http://schemas.android.com/apk/res/android}"
    name = manifest.attrib[namespace + "versionName"]
    code = int(manifest.attrib[namespace + "versionCode"])
    require(code > 0 and re.fullmatch(r"[0-9]+(?:\.[0-9]+){2}", name), "Invalid Android version")
    return name, code


def verify(apk, aapt, files, previous=None):
    summary = run(aapt, "dump", "badging", apk, capture=True)
    version, code = app_version()
    for marker in ("name='cn.frontier.localtable'", "minSdkVersion:'26'", "targetSdkVersion:'35'",
                   f"versionName='{version}'", f"versionCode='{code}'",
                   "name='cn.frontier.localtable.FrontierActivity'"):
        require(marker in summary, "Missing manifest value " + marker)
    if previous:
        old = run(aapt, "dump", "badging", previous, capture=True)
        prior = re.search(r"package: name='cn\.frontier\.localtable' versionCode='(\d+)'", old)
        require(prior and int(prior.group(1)) < code, "Expected the same package and a lower previous versionCode")
        print(f"Upgrade verified for cn.frontier.localtable: versionCode {prior.group(1)} -> {code}")
    permissions = set(re.findall(r"uses-permission: name='([^']+)'", summary))
    require(permissions == {"android.permission.INTERNET", "android.permission.CHANGE_WIFI_MULTICAST_STATE"},
            "Unexpected manifest permissions")
    data = apk.read_bytes()
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        require(len(z.namelist()) == len(set(z.namelist())), "Duplicate APK entries")
        dex = z.read("classes.dex")
        require(z.testzip() is None and dex.startswith(b"dex\n"), "Invalid APK archive")
        for name in ("FrontierActivity", "BackNavigation", "GameHost", "Room", "LocalApi", "WebOrigin",
                     "TableServer", "Lan", "ClientRequests"):
            require(f"Lcn/frontier/localtable/{name};".encode() in dex, f"Missing DEX class {name}")
        require(b"addJavascriptInterface" not in dex, "Unexpected JavaScript interface in player runtime")
        birds = [n for n in z.namelist() if n.startswith("res/") and n.endswith("/frontier_bird.png")]
        require(len(birds) == 1 and z.read(birds[0]) == files["web/assets/bird.png"],
                "Launcher PNG differs from the original starting-player token")
        require({n[7:] for n in z.namelist() if n.startswith("assets/")} == set(files), "Asset inventory differs")
        for name, content in files.items():
            require(z.read("assets/" + name) == content, "Changed bundled asset " + name)
        r = z.getinfo("resources.arsc")
        name_len, extra_len = struct.unpack_from("<HH", data, r.header_offset + 26)
        start = r.header_offset + 30 + name_len + extra_len
        require(r.compress_type == zipfile.ZIP_STORED and start % 4 == 0, "Unaligned resources.arsc")
        require(not any(n.endswith((".p12", ".jks", ".pass", ".keystore")) for n in z.namelist()),
                "Unexpected signing material")
    print("Checked manifest, classes.dex, alignment, QR license and", len(files), "embedded files")
    return sha256(data)


def verifier_tools(jdk, work):
    aapt = work / "aapt2.exe"
    with zipfile.ZipFile(CACHE / "aapt2.jar") as z:
        aapt.write_bytes(z.read("aapt2.exe"))
    sign_classes = work / "sign"
    sign_classes.mkdir()
    sig = CACHE / "apksig.jar"
    run(jdk / "javac.exe", "-J-Duser.language=en", "-encoding", "UTF-8", "-cp", sig,
        "-d", sign_classes, HERE / "tools/Sign.java")
    return aapt, [jdk / "java.exe", "-cp", os.pathsep.join([str(sign_classes), str(sig)]), "Sign"]


def check(jdk, work, apk, files, previous=None):
    require(apk.is_file(), f"Missing APK {apk}")
    aapt, sign = verifier_tools(jdk, work)
    if previous:
        run(*sign, previous, apk)
    else:
        run(*sign, apk)
    digest = verify(apk, aapt, files, previous)
    checksum = apk.with_suffix(".apk.sha256")
    if checksum.is_file():
        require(checksum.read_text(encoding="ascii").strip() == digest + "  " + apk.name,
                "Checksum or filename differs")
    print("Checked", apk, "SHA-256", digest)


def stage_apk(signed, name, digest):
    output = HERE / "build" / name
    output.parent.mkdir(exist_ok=True)
    staged = output.with_suffix(".tmp")
    shutil.copyfile(signed, staged)
    require(sha256(staged.read_bytes()) == digest, "Staged APK differs")
    staged.replace(output)
    output.with_suffix(".apk.sha256").write_text(digest + "  " + output.name + "\n", encoding="ascii")
    print("Built", output, "SHA-256", digest)


def package(jdk, work, keys, files, candidate=False, previous=None):
    android = CACHE / "aosp35.jar"
    aapt, sign = verifier_tools(jdk, work)
    classes = work / "classes"
    classes.mkdir()
    dex = work / "dex"
    dex.mkdir()
    src = sorted((HERE / "src").rglob("*.java"))
    run(jdk / "javac.exe", "-J-Duser.language=en", "-encoding", "UTF-8", "--release", "8",
        "-cp", android, "-d", classes, *src)
    with zipfile.ZipFile(work / "classes.jar", "w") as z:
        for file in sorted(classes.rglob("*.class")):
            z.write(file, file.relative_to(classes).as_posix())
    run(jdk / "java.exe", "-cp", CACHE / "r8.jar", "com.android.tools.r8.D8", "--release",
        "--lib", android, "--min-api", "26", "--output", dex, work / "classes.jar")
    unsigned = work / "unsigned.apk"
    signed = work / "signed.apk"
    # The launcher uses the exact same PNG as the game. Keep a single source
    # file in the repo and prevent AAPT2 from re-encoding it.
    res = work / "res"
    shutil.copytree(HERE / "res", res)
    image_dir = res / "drawable-nodpi"
    image_dir.mkdir(exist_ok=True)
    (image_dir / "frontier_bird.png").write_bytes(files["web/assets/bird.png"])
    run(aapt, "compile", "--no-crunch", "--dir", res, "-o", work / "res.zip")
    run(aapt, "link", "-I", android, "--manifest", HERE / "AndroidManifest.xml",
        "-o", unsigned, work / "res.zip")
    with zipfile.ZipFile(unsigned, "a", zipfile.ZIP_DEFLATED) as z:
        # Avoid AAPT2's Windows path separator mismatch in nested -A assets.
        for name, content in files.items():
            z.writestr("assets/" + name, content)
        z.write(dex / "classes.dex", "classes.dex")
    key, env = debug_identity(jdk, keys)
    run(*sign, key, unsigned, signed, env=env)
    if previous:
        run(*sign, previous, signed)
    digest = verify(signed, aapt, files, previous)
    stage_apk(signed, "Frontier-debug.apk", digest)
    if candidate:
        version, _ = app_version()
        stage_apk(signed, f"Frontier-Android-v{version}.apk", digest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jdk", type=Path)
    parser.add_argument("--keys", type=Path, default=KEYS)
    parser.add_argument("--offline", action="store_true", help="Use only SHA-256-verified cached tools.")
    parser.add_argument("--test", action="store_true", help="Also run transport and JS bridge checks.")
    parser.add_argument("--upgrade-from", type=Path, metavar="OLD_APK",
                        help="Verify the previous APK's signer, package name and lower versionCode.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", nargs="?", const=HERE / "build/Frontier-debug.apk", type=Path,
                      metavar="APK", help="Verify a built APK against current sources without signing.")
    mode.add_argument("--candidate", action="store_true",
                      help="Stage a versioned APK and matching checksum inside android/build.")
    args = parser.parse_args()
    if args.upgrade_from:
        require(args.upgrade_from.is_file(), f"Missing previous APK {args.upgrade_from}")
    files = asset_files()
    jdk = find_jdk(args.jdk)
    fetch_tools(args.test, args.offline)
    with tempfile.TemporaryDirectory(prefix="frontier-build-") as directory:
        work = Path(directory)
        if args.test:
            test_jvm(jdk, work)
        if args.check:
            check(jdk, work, args.check, files, args.upgrade_from)
        else:
            package(jdk, work, args.keys, files, args.candidate, args.upgrade_from)


if __name__ == "__main__":
    main()
