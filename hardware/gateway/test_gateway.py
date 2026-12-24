import contextlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest

from gateway import api_base, Outbox, Invalid, token_file, Sender, Beacon

BASE = "http://127.0.0.1:8081/api/v1"
TAG = "TOOL-01"


def point(minute, **opts):
    return dict({"tagId": TAG, "coordinateSystem": "GCJ-02", "lat": 27.03, "lng": 119.06,
                 "at": f"2026-12-24T08:{minute:02d}:00+08:00", "ml": 100}, **opts)


class GatewayTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.directory = Path(folder.name)
        self.token = self.directory / "token"
        self.token.write_text("xqt_" + "x" * 43)
        self.token.chmod(0o600)

    def box(self, name="cache.db", base=BASE):
        obj = Outbox(self.directory / name, base, "plot1/device1", TAG)
        self.addCleanup(obj.close)
        return obj

    def test_transport_and_token(self):
        self.assertEqual(api_base("https://example.invalid/"), "https://example.invalid/api/v1")
        self.assertEqual(api_base("http://[::1]:8000"), "http://[::1]:8000/api/v1")
        for url in ["http://example.invalid", "ftp://example.invalid", "http://127.0.0.1.example.invalid",
                    "https://user:password@example.invalid", "https://example.invalid/?secret=1"]:
            with self.assertRaises(Invalid):
                api_base(url)
        self.assertTrue(token_file(self.token).startswith("xqt_"))
        self.token.chmod(0o644)
        with self.assertRaises(Invalid):
            token_file(self.token)

    def test_explicit_coordinate_timezone_and_units(self):
        box = self.box()
        for raw in [point(1, coordinateSystem="WGS84"), point(1, coordinateSystem=None),
                    point(1, at="2026-12-24T08:01:00"), point(1, lat=float("nan")),
                    point(1, ml=.1), point(1, tagBatteryPct=101), point(1, ml=False)]:
            with self.assertRaises(Invalid):
                box.ingest(raw, TAG)
        self.assertEqual(box.counts(), {"unsealedPoints": 0})

    def test_tag_gate_and_ble_advertisement(self):
        tag = Beacon(TAG, "1234", 3)
        tag.detected(None, SimpleNamespace(local_name=TAG, service_uuids=["4567"]))
        self.assertFalse(tag.present())
        tag.detected(None, SimpleNamespace(local_name=TAG, service_uuids=["1234"]))
        self.assertTrue(tag.present())
        box = self.box()
        self.assertFalse(box.ingest(point(1, tagId="OTHER"), TAG, True, True))
        self.assertFalse(box.ingest(point(1), TAG, False, True))
        self.assertFalse(box.ingest(point(1, tagId=None), TAG))
        self.assertTrue(box.ingest(point(1, tagId=None), TAG, tag.present(), True))

    def test_reboot_aggregation_and_no_cross_binding(self):
        box = self.box()
        box.ingest(point(1), TAG)
        box.ingest(point(1), TAG)
        box.close()
        with self.assertRaises(Invalid):
            Outbox(self.directory / "cache.db", BASE, "other-plot", TAG)
        box = self.box()
        box.ingest(point(11), TAG)
        box.ingest(point(22), TAG)
        self.assertEqual(box.counts(), {"unsealedPoints": 1, "pending": 1})
        payload = json.loads(box.db.execute("SELECT payload FROM queue").fetchone()[0])
        self.assertEqual(len(payload["points"]), 2)
        self.assertEqual(payload["points"][0]["at"], "2026-12-24T00:01:00.000000Z")
        box.ingest({"type": "end", "tagId": TAG}, TAG)
        self.assertEqual(box.counts()["pending"], 2)

    def test_replay_and_collision(self):
        box = self.box()
        raw = {"tagId": TAG, "eventId": "event-1", "coordinateSystem": "GCJ-02", "points": [point(1), point(3)]}
        box.ingest(raw, TAG)
        box.ingest(dict(raw, points=[point(3), point(1), point(3)]), TAG)
        self.assertEqual(box.counts()["pending"], 1)
        with self.assertRaises(Invalid):
            box.ingest(dict(raw, points=[point(1), point(4)]), TAG)
        box.send_one(lambda *_: ("sent", "accepted"))
        box.ingest(raw, TAG)
        self.assertEqual(box.counts()["sent"], 1)
        self.assertIsNone(box.db.execute("SELECT payload FROM queue").fetchone()[0])

    def test_retry_reuses_exact_request_without_redirect(self):
        requests = []
        codes = [503, 302, 200, 422]
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                requests.append((self.path, body))
                code = codes.pop(0)
                self.send_response(code)
                if code == 302:
                    self.send_header("Location", "/must-not-follow")
                self.end_headers()
                if code == 200:
                    self.wfile.write(json.dumps({"code": 0, "data": {"duplicate": True,
                        "lastSeenAt": "2026-01-01T00:00:00Z", "eventId": json.loads(body)["eventId"]}}).encode())
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        base = "http://127.0.0.1:" + str(server.server_port)
        send = Sender(base, self.token)
        for attempt in range(3):
            with contextlib.closing(Outbox(self.directory / "cache.db", base, "p/d", TAG)) as box:
                if attempt == 0:
                    box.ingest({"tagId": TAG, "eventId": "hb-1", "type": "heartbeat"}, TAG)
                box.retry()
                self.assertTrue(box.send_one(send))
                self.assertEqual(box.counts().get("sent", 0), int(attempt == 2))
        self.assertEqual(len(set(requests)), 1)
        with contextlib.closing(Outbox(self.directory / "cache.db", base, "p/d", TAG)) as box:
            box.ingest({"tagId": TAG, "eventId": "hb-2", "type": "heartbeat"}, TAG)
            box.send_one(send)
            self.assertEqual(box.counts()["failed"], 1)
            self.assertFalse(box.send_one(send))

    def test_cli_from_file_and_stdin(self):
        values = "\n".join(map(json.dumps, [point(1), point(2), point(3, tagId="OTHER")]))
        filename = self.directory / "readings.jsonl"
        filename.write_text(values)
        cmd = [sys.executable, str(Path(__file__).with_name("gateway.py")), "--api", BASE, "--binding", "plot/device",
               "--db", str(self.directory / "cli.db"), "--tag-id", TAG, "--token-file", str(self.token), "--queue-only"]
        for src in [[], ["--input", str(filename)]]:
            result = subprocess.run(cmd + src, input=values, capture_output=True, text=True, check=True)
            self.assertEqual(json.loads(result.stdout), {"pending": 1, "invalid": 0, "ignored": 1, "unsealedPoints": 0})
            self.assertNotIn(self.token.read_text(), result.stdout + result.stderr)
            self.assertNotIn("119.06", result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
