"""Isolated tests for migrate-legacy.py. No installed browser profiles are used."""

import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

import plyvel

spec = importlib.util.spec_from_file_location("legacy", Path(__file__).with_name("migrate-legacy.py"))
legacy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(legacy)
ORIGIN = b"_http://127.0.0.1:37682\x00\x01"
KEYS = ("nomad.v1.profile", "nomad.v1.prefs", "nomad.v1.size", "nomad.v1.levels",
        "nomad.v1.solo.0", "nomad.v1.solo.1", "nomad.v1.solo.2")


def synthetic(slot, count, turn):
    return json.dumps({"slot": slot, "state": {"version": 1, "round": turn,
                       "players": [{"name": "演练玩家🌍"}] * count}}, ensure_ascii=False)


def encoded(text):
    try:
        return b"\x01" + text.encode("latin-1")
    except UnicodeEncodeError:
        return b"\x00" + text.encode("utf-16-le")


class MigrationTests(unittest.TestCase):
    def setUp(self):
        # A fresh checkout has no ignored scratch directory yet.
        (legacy.PROJECT / "tmp").mkdir(exist_ok=True)
        scratch = legacy.project_directory("tmp")
        tmp = tempfile.TemporaryDirectory(prefix="frontier-synthetic-", dir=scratch)
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        patch = mock.patch.object(legacy, "PROJECT", self.root)
        patch.start()
        self.addCleanup(patch.stop)
        self.entries = dict(zip(KEYS, [
            '{"name":"演练玩家🌍", "color":1}', '{  "sound": true, "field": "café" }\n', "3",
            r'["easy", "normal", "\u0068ard"]', synthetic(0, 3, 4),
            synthetic(1, 2, 7), synthetic(2, 4, 8)
        ]))

    def make_db(self, browser, entries, deleted=False):
        source = (self.root / "release" / "Frontier-Windows-x64-v0.1.0" / "userdata" /
                  ("window-" + browser) / "Default" / "Local Storage" / "leveldb")
        source.mkdir(parents=True)
        with plyvel.DB(str(source), create_if_missing=True) as db:
            for name, value in entries.items():
                db.put(ORIGIN + name.encode("ascii"), encoded(value))
            # Synthetic lookalikes use impossible value encodings so accidental
            # decoding of an entry outside the allowlist will fail the test.
            db.put(ORIGIN + b"nomad.v1.profile.other", b"\xff")
            db.put(ORIGIN + b"nomad.v1.solo.3", b"\xff")
            db.put(ORIGIN + b"nomad.v1.unrelated", b"\xff")
            db.put(b"_http://localhost:37682\x00\x01nomad.v1.size", b"\xff")
            db.put(b"_http://127.0.0.1:37681\x00\x01nomad.v1.size", b"\xff")
            if deleted:
                db.delete(ORIGIN + b"nomad.v1.solo.1")
        return source

    @staticmethod
    def run_tool(*args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            status = legacy.main(args)
        return status, out.getvalue(), err.getvalue()

    def test_only_seven_exact_get_requests(self):
        db = mock.Mock(spec_set=["get"])
        db.get.side_effect = [encoded(v) for v in self.entries.values()]
        self.assertEqual(legacy.read_entries(db), self.entries)
        self.assertEqual(db.mock_calls, [
            mock.call.get(ORIGIN + key.encode("ascii"), verify_checksums=True, fill_cache=False)
            for key in KEYS
        ])

    def test_dry_run_does_not_write_or_print_personal_values(self):
        source = self.make_db("Chrome", self.entries)

        def snapshot():
            # This source is entirely synthetic and local to this test.
            return {f.name: (f.stat().st_mtime_ns, f.read_bytes()) for f in source.iterdir()}

        before = snapshot()
        code, out, err = self.run_tool("--browser", "Chrome", "--dry-run")
        self.assertEqual(code, 0, err)
        self.assertEqual(before, snapshot())
        self.assertEqual(list((self.root / "tmp").iterdir()), [])
        self.assertEqual(list(self.root.rglob("*.json")), [])
        for expected in ("3 人 · 第 4 回合", "2 人 · 第 7 回合", "4 人 · 第 8 回合"):
            self.assertIn(expected, out)
        for private in ("演练玩家", "café", "nomad.v1.", "easy"):
            self.assertNotIn(private, out + err)

    def test_raw_utf8_export_never_overwrites(self):
        self.make_db("Chrome", self.entries)
        target = self.root / "snapshot.json"
        args = ("--browser", "Chrome", "--output", str(target))
        code, out, err = self.run_tool(*args)
        self.assertEqual(code, 0, err)
        self.assertNotIn("演练玩家", out + err)
        raw = target.read_bytes()
        self.assertEqual(json.loads(raw.decode("utf-8")), self.entries)
        self.assertIn("演练玩家🌍".encode("utf-8"), raw)
        target.write_bytes(b"already here")
        with mock.patch.object(legacy, "load", side_effect=AssertionError("existing output")):
            self.assertEqual(self.run_tool(*args)[0], 1)
        self.assertEqual(target.read_bytes(), b"already here")

    def test_edge_is_distinct_and_deleted_slot_stays_deleted(self):
        self.make_db("Chrome", self.entries)
        edge = {"nomad.v1.size": "4", "nomad.v1.solo.1": synthetic(1, 4, 3)}
        self.make_db("Edge", edge, deleted=True)
        self.assertEqual(legacy.load("Edge"), {"nomad.v1.size": "4"})
        self.assertEqual(legacy.load("Chrome"), self.entries)

    def test_no_matching_entries_and_bad_encoding_do_not_export(self):
        source = self.make_db("Chrome", {})
        output = self.root / "out.json"
        args = ("--browser", "Chrome", "--output", str(output))
        self.assertEqual(self.run_tool(*args)[0], 1)
        self.assertFalse(output.exists())
        with plyvel.DB(str(source)) as db:
            db.put(ORIGIN + b"nomad.v1.size", b"\x00\xaa")
        self.assertEqual(self.run_tool(*args)[0], 1)
        self.assertFalse(output.exists())
        self.assertEqual(list((self.root / "tmp").iterdir()), [])

    def test_outside_root_legacy_destination_and_links_are_rejected(self):
        source = self.make_db("Chrome", self.entries)
        for name in ("Default", "../Chrome", "Chrome/Default", "chrome"):
            with self.assertRaises(legacy.MigrationError):
                legacy.source_directory(name)
        for target in (self.root.parent / "not-allowed.json", source / "not-allowed.json"):
            with self.assertRaises(legacy.MigrationError):
                legacy.output_file(target)
        os.link(source / "CURRENT", self.root / "alias")
        with self.assertRaises(legacy.MigrationError):
            legacy.load("Chrome")
        self.assertEqual(list((self.root / "tmp").iterdir()), [])

    def test_changed_source_fails_before_the_reader_opens(self):
        source = self.make_db("Chrome", self.entries)
        files = legacy.inventory(source)
        changed = {**files, "123456.log": (1, 1, 1, 1)}
        with mock.patch.object(legacy, "inventory", side_effect=[files, changed]), \
                mock.patch.object(plyvel, "DB", side_effect=AssertionError("unstable copy")):
            with self.assertRaises(legacy.MigrationError):
                legacy.load("Chrome")
        self.assertEqual(list((self.root / "tmp").iterdir()), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
