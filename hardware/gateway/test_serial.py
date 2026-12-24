"""可选的 POSIX 伪串口验证，需要 pyserial。不会调用网络或改动系统配置。"""
import importlib.util
import json
import os
from pathlib import Path
import pty
import sqlite3
import subprocess
import sys
import tempfile
import termios
import time
import unittest

from test_gateway import BASE, TAG, point


@unittest.skipUnless(importlib.util.find_spec("serial"), "可选 pyserial 未安装")
class TestSerial(unittest.TestCase):
    def test_partial_line_survives_restart_between_samples(self):
        master, slave = pty.openpty()
        self.addCleanup(os.close, slave)
        self.addCleanup(os.close, master)
        with tempfile.TemporaryDirectory() as directory:
            db = Path(directory) / "queue.sqlite"
            args = [sys.executable, "-B", str(Path(__file__).with_name("gateway.py")), "--api", BASE,
                    "--tag-id", TAG, "--token-file", str(Path(directory) / "unused"), "--binding", "plot/dev",
                    "--queue-only", "--db", str(db)]
            proc = subprocess.Popen(args + ["--serial", os.ttyname(slave)])
            try:
                until = time.monotonic() + 5
                while time.monotonic() < until and termios.tcgetattr(slave)[3] & termios.ICANON:
                    time.sleep(.02)
                data = json.dumps(point(1)).encode()
                os.write(master, data[:20])
                os.write(master, data[20:] + b"\n")
                stored = False
                while time.monotonic() < until:
                    if db.exists():
                        conn = sqlite3.connect(db)
                        stored = conn.execute("SELECT count(*) FROM points").fetchone()[0] == 1
                        conn.close()
                        if stored:
                            break
                    time.sleep(.02)
                self.assertTrue(stored)
            finally:
                proc.terminate()
                proc.wait(timeout=5)
            result = subprocess.run(args, input=json.dumps(point(2)), text=True, capture_output=True,
                                    timeout=5, check=True)
            self.assertEqual(json.loads(result.stdout)["pending"], 1)
            conn = sqlite3.connect(db)
            try:
                batch = json.loads(conn.execute("SELECT payload FROM queue").fetchone()[0])
                self.assertEqual(len(batch["points"]), 2)
            finally:
                conn.close()


if __name__ == "__main__":
    unittest.main()
