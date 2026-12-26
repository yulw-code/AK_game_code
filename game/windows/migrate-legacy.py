r"""One-time, offline export of the game's seven legacy localStorage entries.

Requires Python 3.10+ and plyvel (Windows wheel: plyvel-ci 1.5.1).
From the project root, with the isolated local interpreter:
  tmp\frontier-legacy-env\Scripts\python.exe -I -B -X utf8 game/windows/migrate-legacy.py --browser Chrome --dry-run
  tmp\frontier-legacy-env\Scripts\python.exe -I -B -X utf8 game/windows/migrate-legacy.py --browser Chrome --output tmp/legacy-chrome.json

Stop the old game first. The only writable database is a short-lived copy.
No browser discovery, storage iteration, network access or automatic merging.
"""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import tempfile

PROJECT = Path(__file__).resolve().parents[2]
LEGACY = ("release", "Frontier-Windows-x64-v0.1.0")
BROWSERS = ("Chrome", "Edge")
KEYS = tuple("nomad.v1." + name for name in (
    "profile", "prefs", "size", "levels", "solo.0", "solo.1", "solo.2"
))
# Chromium localStorage data key: '_' + exact origin + NUL + Latin-1 marker + key.
KEY_PREFIX = b"_http://127.0.0.1:37682\x00\x01"
DB_FILE = re.compile(r"CURRENT|MANIFEST-[0-9]+|[0-9]+\.(?:ldb|sst|log)")


class MigrationError(Exception):
    """A safe, non-sensitive diagnostic which can be shown on the console."""


def is_link(info):
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


def project_directory(*parts):
    directory = PROJECT
    for part in parts:
        if part in ("", ".", "..") or Path(part).name != part:
            raise MigrationError("目录不在项目内。")
        directory /= part
        info = directory.lstat()
        if is_link(info) or not stat.S_ISDIR(info.st_mode):
            raise MigrationError("拒绝链接、目录联接或非目录路径。")
    return directory


def source_directory(browser):
    if browser not in BROWSERS:
        raise MigrationError("仅支持旧版游戏专用的 Chrome 或 Edge 资料。")
    return project_directory(*LEGACY, "userdata", "window-" + browser,
                             "Default", "Local Storage", "leveldb")


def fingerprint(info):
    if is_link(info) or not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise MigrationError("拒绝链接或非普通数据库文件。")
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns


def inventory(directory):
    files = {p.name: fingerprint(p.lstat()) for p in directory.iterdir()
             if DB_FILE.fullmatch(p.name)}
    if "CURRENT" not in files or not any(f.startswith("MANIFEST-") for f in files):
        raise MigrationError("旧版专属资料不完整。")
    return files


def copy_database(source, destination):
    # Do not open the source with LevelDB. Even a reader can create a lock,
    # recover logs or compact tables when opening a database.
    before = inventory(source)
    unstable = "专属资料正在变化，请退出旧版游戏再试。"
    for name, expected in before.items():
        with (source / name).open("rb") as original:
            if fingerprint(os.fstat(original.fileno())) != expected:
                raise MigrationError(unstable)
            with (destination / name).open("xb") as copied:
                shutil.copyfileobj(original, copied)
                if copied.tell() != expected[2]:
                    raise MigrationError(unstable)
    if inventory(source) != before:
        raise MigrationError(unstable)


def read_entries(db):
    entries = {}
    for name in KEYS:
        raw = db.get(KEY_PREFIX + name.encode("ascii"), verify_checksums=True, fill_cache=False)
        if raw is None:
            continue
        encoding = {b"\x00": "utf-16-le", b"\x01": "latin-1"}.get(raw[:1])
        if not encoding:
            raise MigrationError("存档包含无法识别的字符串编码。")
        try:
            entries[name] = raw[1:].decode(encoding)
        except UnicodeError:
            raise MigrationError("存档中的字符串不完整。") from None
    if not entries:
        raise MigrationError("未找到指定游戏的旧版资料，未导出。")
    return entries


def load(browser):
    try:
        import plyvel
    except ImportError:
        raise MigrationError("需要已安装 plyvel 的离线解释器。") from None
    source = source_directory(browser)
    (PROJECT / "tmp").mkdir(exist_ok=True)
    scratch = project_directory("tmp")
    with tempfile.TemporaryDirectory(prefix="frontier-legacy-", dir=scratch) as temporary:
        copy_database(source, Path(temporary))
        try:
            with plyvel.DB(temporary, create_if_missing=False, paranoid_checks=True) as db:
                return read_entries(db)
        except (plyvel.Error, UnicodeError):
            raise MigrationError("无法校验旧版游戏资料，请退出旧版游戏后重试。") from None


def summary(entries):
    lines = [f"找到 {len(entries)} 项游戏资料。"]
    for slot in range(3):
        key = "nomad.v1.solo." + str(slot)
        if key not in entries:
            continue
        try:
            state = json.loads(entries[key])["state"]
            players, turn = state["players"], state["round"]
            if (not isinstance(players, list) or not 2 <= len(players) <= 4
                    or type(turn) is not int or not 1 <= turn <= 8):
                raise ValueError
        except (KeyError, TypeError, ValueError, RecursionError):
            lines.append(f"存档 {slot + 1} 无法识别人数和回合。")
        else:
            lines.append(f"存档 {slot + 1} · {len(players)} 人 · 第 {turn} 回合")
    return lines


def output_file(path):
    # An export belongs in the project, outside the entire old installation.
    path = Path(os.path.abspath(path))
    if (path.suffix.lower() != ".json" or not path.is_relative_to(PROJECT)
            or path.is_relative_to(PROJECT.joinpath(*LEGACY)) or ":" in path.name):
        raise MigrationError("请为导出选择项目内旧版目录之外的新 JSON 文件。")
    project_directory(*path.parent.relative_to(PROJECT).parts)
    if os.path.lexists(path):
        raise MigrationError("已有同名文件，未覆盖。")
    return path


def main(argv=None):
    parser = argparse.ArgumentParser(description="离线读取 v0.1.0 游戏专属存档。")
    parser.add_argument("--browser", choices=BROWSERS, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="仅显示人数和回合，不写导出文件")
    mode.add_argument("--output", type=Path, help="项目内新的 UTF-8 JSON 文件")
    args = parser.parse_args(argv)
    try:
        destination = output_file(args.output) if args.output else None
        entries = load(args.browser)
        lines = summary(entries)
        if destination:
            # Serialize the outer envelope only. The inner localStorage strings
            # retain their original whitespace, escapes, key order and numbers.
            data = json.dumps(entries, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            with destination.open("xb") as out:
                out.write(data)
            lines.append("已导出 UTF-8 JSON。")
        else:
            lines.append("仅检查，未导出。")
        print("\n".join(lines))
        return 0
    except MigrationError as exc:
        print(str(exc), file=sys.stderr)
    except FileExistsError:
        print("已有同名文件，未覆盖。", file=sys.stderr)
    except OSError:
        print("无法读写所需的游戏文件，请检查路径、权限及旧版游戏是否已关闭。", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
