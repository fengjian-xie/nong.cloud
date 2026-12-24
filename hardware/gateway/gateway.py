#!/usr/bin/env python3
"""农具标签网关。每份服务配置限定一个标签、一块地和一份设备凭证。"""
from __future__ import annotations

import argparse
import http.client
import fcntl
import asyncio
import contextlib
import datetime as dt
import hashlib
import ipaddress
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import signal
import ssl
import stat
import sys
import threading
import time
from urllib import request, error, parse

MAX_LINE = 2_000_000
MAX_POINTS = 10_000
TIME = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)")


class Invalid(ValueError):
    """不含原始输入或凭证的错误。"""


def check(value, message):
    if not value:
        raise Invalid(message)


def api_base(value: str) -> str:
    try:
        url = parse.urlsplit(value)
        host = url.hostname or ""
        port = url.port
        check(host and port != 0 and not url.username and not url.password and "@" not in url.netloc
              and not url.query and not url.fragment and url.path.rstrip("/") in ("", "/api/v1")
              and not any(c in value for c in "\r\n\t \\"), "API 地址格式错误")
        if url.scheme == "http":
            check(ipaddress.ip_address(host).is_loopback, "仅回环测试可使用 HTTP")
        else:
            check(url.scheme == "https", "需要 HTTPS")
    except ValueError as exc:
        raise Invalid("API 须使用 HTTPS，HTTP 仅允许回环 IP") from exc
    return f"{url.scheme}://{url.netloc}/api/v1"


def utc(value):
    check(isinstance(value, str) and TIME.fullmatch(value), "采样时间须为含时区的 ISO 时间，精度最多微秒")
    try:
        stamp = dt.datetime.fromisoformat(value).astimezone(dt.UTC)
    except (ValueError, OverflowError) as exc:
        raise Invalid("采样时间无效") from exc
    return stamp.isoformat(timespec="microseconds").replace("+00:00", "Z")


def bounded(value, maximum, label):
    if value is None:
        return None
    check(type(value) is int and 0 <= value <= maximum, label + "必须是范围内的整数")
    return value


def point(raw):
    check(isinstance(raw, dict) and raw.get("coordinateSystem", "GCJ-02") == "GCJ-02", "采样坐标系不一致")
    for k, limit in (("lat", 90), ("lng", 180)):
        x = raw.get(k)
        check(type(x) in (float, int) and -limit <= x <= limit and math.isfinite(x), "无效经纬度")
    return {"lat": float(raw["lat"]), "lng": float(raw["lng"]), "at": utc(raw.get("at")),
            "ml": bounded(raw.get("ml"), 999999999999999, "毫升增量")}


def samples(raw):
    check(isinstance(raw, list) and 1 <= len(raw) <= MAX_POINTS, "每批须有 1–10000 个点")
    by_time = {}
    for item in raw:
        p = point(item)
        check(by_time.setdefault(p["at"], p) == p, "同一时刻存在冲突采样")
    return [by_time[t] for t in sorted(by_time)]


def encoded(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def token_file(path):
    # 打开后对同一个文件描述符检查，允许管理员通过原子替换文件轮换令牌。
    with os.fdopen(os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)), "rb") as source:
        info = os.fstat(source.fileno())
        check(stat.S_ISREG(info.st_mode) and info.st_mode & 0o077 == 0, "凭证文件必须是 0600 或 0400 的普通文件")
        raw = source.read(256)
    check(len(raw) < 256 and re.fullmatch(rb"xqt_[A-Za-z0-9_-]{43}\r?\n?", raw), "设备凭证文件格式无效")
    return raw.strip().decode("ascii")


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Sender:
    def __init__(self, base, token_path, timeout=12):
        self.base = api_base(base)
        self.path = token_path
        self.timeout = timeout
        self.opener = request.build_opener(request.ProxyHandler({}), NoRedirect(),
                                           request.HTTPSHandler(context=ssl.create_default_context()))

    def __call__(self, kind, payload, event_id):
        try:
            headers = {"Content-Type": "application/json", "Authorization": "Bearer " + token_file(self.path)}
            req = request.Request(self.base + "/device/trackers/" + kind, data=payload.encode(), headers=headers)
            with self.opener.open(req, timeout=self.timeout) as response:
                result = json.loads(response.read(65536))
                data = result["data"]
                check(result["code"] == 0 and data["eventId"] == event_id
                      and type(data["duplicate"]) is bool, "回执不匹配")
                if kind == "report":
                    check(type(data["reported"]) is bool, "缺少判定结果")
                else:
                    check(data["lastSeenAt"], "缺少心跳时间")
                return "sent", "duplicate" if data["duplicate"] else "accepted"
        except error.HTTPError as exc:
            exc.close()
            # 令牌轮换、围栏配置和服务故障可能恢复，冲突与格式错误需要人工检查。
            state = "failed" if exc.code in (400, 409, 413, 415, 422) else "pending"
            return state, "http-" + str(exc.code)
        except (OSError, ValueError, KeyError, TypeError, error.URLError, http.client.HTTPException):
            return "pending", "network-credential-or-receipt"


class Outbox:
    """SQLite 事务覆盖采样入队、批次封存和发送确认。网络请求期间不持有数据库锁。"""
    def __init__(self, path, base, binding, tag):
        folder = Path(path).parent
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        check(folder.stat().st_mode & 0o077 == 0, "队列目录需要 0700 权限")
        check(not Path(path).is_symlink(), "队列不能使用符号链接")
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, timeout=10, check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("PRAGMA secure_delete=ON")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS routing(id INTEGER PRIMARY KEY CHECK(id=1), route TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS queue(
              kind TEXT NOT NULL, event TEXT NOT NULL, hash TEXT NOT NULL, payload TEXT,
              state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, retry REAL NOT NULL DEFAULT 0,
              result TEXT, PRIMARY KEY(kind,event));
            CREATE INDEX IF NOT EXISTS queue_ready ON queue(state,retry);
            CREATE TABLE IF NOT EXISTS points(at TEXT PRIMARY KEY, sample TEXT, battery INTEGER, received REAL);
        """)
        self.route = digest(encoded([api_base(base), binding, tag]))
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO routing VALUES(1,?)", (self.route,))
        if self.db.execute("SELECT route FROM routing").fetchone()[0] != self.route:
            self.db.close()
            raise Invalid("其他设备、地块、标签或服务地址不能复用同一队列")

    def close(self):
        self.db.close()

    def enqueue(self, kind, body, event_id=None):
        fingerprint = digest(encoded(body))
        if event_id is None:
            event_id = "gw-" + digest(self.route + kind + fingerprint)
        check(isinstance(event_id, str) and 1 <= len(event_id) <= 128
              and event_id == event_id.strip() and event_id.isprintable(), "事件编号无效")
        payload = encoded(dict(body, eventId=event_id))
        self.db.execute("""INSERT OR IGNORE INTO queue(kind,event,hash,payload,state)
                           VALUES(?,?,?,?,'pending')""", (kind, event_id, fingerprint, payload))
        row = self.db.execute("SELECT hash FROM queue WHERE kind=? AND event=?", (kind, event_id)).fetchone()
        check(row and row[0] == fingerprint, "同一事件已存在不同内容，未覆盖原记录")

    def seal(self, idle=0):
        with self.lock, self.db:
            self._seal(idle)

    def _seal(self, idle=0):
        latest = self.db.execute("SELECT max(received) FROM points").fetchone()[0]
        if latest is None or time.time() - latest < idle:
            return
        rows = self.db.execute("SELECT sample,battery FROM points ORDER BY at").fetchall()
        self.enqueue("report", {"coordinateSystem": "GCJ-02", "points": [json.loads(x[0]) for x in rows],
                                "tagBatteryPct": rows[-1][1]})
        self.db.execute("DELETE FROM points")

    def ingest(self, raw, tag_id, observed=False, require_scan=False):
        check(isinstance(raw, dict), "每行须为 JSON 对象")
        supplied = raw.get("tagId")
        if supplied != tag_id and not (supplied is None and observed and require_scan):
            return False
        if require_scan and not observed:
            return False
        kind = raw.get("type", "report" if "points" in raw else "point")
        battery = bounded(raw.get("tagBatteryPct"), 100, "标签电量")
        with self.lock, self.db:
            if kind == "heartbeat":
                check(raw.get("eventId"), "心跳需要独立事件编号")
                self.enqueue("heartbeat", {"tagBatteryPct": battery}, raw["eventId"])
            elif kind == "end":
                self._seal()
            else:
                check(raw.get("coordinateSystem") == "GCJ-02", "必须明确输入 GCJ-02，不能直接使用 WGS84")
                if kind == "report":
                    self.enqueue("report", {"coordinateSystem": "GCJ-02", "points": samples(raw.get("points")),
                                            "tagBatteryPct": battery}, raw.get("eventId"))
                elif kind == "point":
                    p = point(raw)
                    previous, count = self.db.execute("SELECT max(at),count(*) FROM points").fetchone()
                    if previous:
                        delta = dt.datetime.fromisoformat(p["at"]) - dt.datetime.fromisoformat(previous)
                        if delta.total_seconds() > 600 or count >= MAX_POINTS:
                            self._seal()
                    value = encoded(p)
                    self.db.execute("INSERT OR IGNORE INTO points VALUES(?,?,?,?)",
                                    (p["at"], value, battery, time.time()))
                    saved = self.db.execute("SELECT sample,battery FROM points WHERE at=?", (p["at"],)).fetchone()
                    check(saved == (value, battery), "单点时间重复但内容冲突")
                else:
                    raise Invalid("不支持该类型")
        return True

    def counts(self):
        with self.lock:
            result = dict(self.db.execute("SELECT state,count(*) FROM queue GROUP BY state"))
            result["unsealedPoints"] = self.db.execute("SELECT count(*) FROM points").fetchone()[0]
            return result

    def retry(self, include_failed=False):
        with self.lock, self.db:
            self.db.execute("UPDATE queue SET retry=0,state='pending' WHERE state='pending' OR (state='failed' AND ?)",
                            (include_failed,))

    def send_one(self, send):
        with self.lock:
            row = self.db.execute("""SELECT kind,event,payload,attempts FROM queue
              WHERE state='pending' AND retry<=? ORDER BY retry,rowid LIMIT 1""", (time.time(),)).fetchone()
        if not row:
            return False
        kind, event, payload, attempts = row
        state, result = send(kind, payload, event)
        retry = time.time() + min(900, 2 ** min(attempts + 1, 10))
        with self.lock, self.db:
            self.db.execute("""UPDATE queue SET state=?,result=?,attempts=attempts+1,retry=?,
                  payload=CASE WHEN ?='sent' THEN NULL ELSE payload END
                  WHERE kind=? AND event=? AND state='pending'""", (state, result, retry, state, kind, event))
        print(f"{kind} {state} {result}", file=sys.stderr, flush=True)
        return True


class Beacon:
    """只识别 BLE 标准本地名称和可选的服务 UUID。不会从广播臆造经纬度。"""
    def __init__(self, name, service, window):
        self.name, self.service, self.window = name, service.lower(), window
        self.last = -math.inf

    def detected(self, _device, adv):
        if adv.local_name == self.name and (not self.service or self.service in {s.lower() for s in adv.service_uuids or []}):
            self.last = time.monotonic()

    def present(self):
        return time.monotonic() - self.last <= self.window

    async def scan(self, stop):
        try:
            from bleak import BleakScanner
        except ImportError as exc:
            raise Invalid("BLE 扫描需要安装 bleak") from exc
        async with BleakScanner(detection_callback=self.detected):
            while not stop.is_set():
                await asyncio.sleep(.25)


def lines(args):
    if args.serial:
        try:
            import serial
        except ImportError as exc:
            raise Invalid("串口输入需要安装 pyserial") from exc
        source = serial.Serial(args.serial, baudrate=args.baud, timeout=None)
    elif args.input == "-":
        source = contextlib.nullcontext(sys.stdin.buffer)
    else:
        source = open(args.input, "rb")
    with source as stream:
        while True:
            line = stream.readline(MAX_LINE + 1)
            if not line:
                return
            if len(line) > MAX_LINE:
                while line and not line.endswith(b"\n"):
                    line = stream.readline(MAX_LINE + 1)
                yield b""
            elif line.strip():
                yield line


def operate(args, outbox):
    if args.status:
        print(encoded(outbox.counts()))
        return 0
    if args.retry_now or args.retry_failed:
        outbox.retry(args.retry_failed)
    sender = Sender(args.api, args.token_file)
    stop = threading.Event()
    failed = threading.Event()
    beacon = Beacon(args.tag_id, args.ble_service, args.ble_window)
    def flush():
        while not stop.is_set() and outbox.send_one(sender):
            pass

    def worker():
        try:
            while not stop.is_set():
                outbox.seal(args.idle)
                if not args.queue_only:
                    flush()
                stop.wait(1)
        except Exception:
            print("发送线程异常，队列保留待恢复", file=sys.stderr)
            failed.set()
            stop.set()
            os.kill(os.getpid(), signal.SIGINT)

    def scanner():
        try:
            asyncio.run(beacon.scan(stop))
        except Exception:
            print("BLE 扫描失败，请检查依赖、适配器与权限", file=sys.stderr)
            failed.set()
            stop.set()
            os.kill(os.getpid(), signal.SIGINT)

    threads = [threading.Thread(target=worker, daemon=True)]
    if args.ble and not args.drain:
        threads.append(threading.Thread(target=scanner, daemon=True))
    for thread in threads:
        thread.start()
    bad = ignored = 0
    try:
        if not args.drain:
            for line_no, line in enumerate(lines(args), 1):
                if stop.is_set():
                    break
                try:
                    accepted = outbox.ingest(json.loads(line), args.tag_id, beacon.present(), args.ble)
                    ignored += int(not accepted)
                    if not accepted:
                        print(f"第 {line_no} 行标签未匹配，已跳过", file=sys.stderr)
                except (ValueError, OverflowError, RecursionError):
                    bad += 1
                    print(f"第 {line_no} 行格式、坐标系、时间、读数或编号有误，未入队", file=sys.stderr)
            if not failed.is_set():
                outbox.seal()
        elif args.seal:
            outbox.seal()
    finally:
        stop.set()
        for thread in threads:
            thread.join(18)
    check(not any(t.is_alive() for t in threads), "发送超时，队列保留待恢复")
    if not args.queue_only and not failed.is_set():
        while outbox.send_one(sender):
            pass
    counts = outbox.counts()
    print(encoded(dict(counts, invalid=bad, ignored=ignored)))
    return 2 if bad or failed.is_set() or counts.get("failed") else 1 if counts.get("pending") and not args.queue_only else 0


def main():
    parser = argparse.ArgumentParser(description="乡桥农具标签网关")
    parser.add_argument("--api", required=True, type=api_base)
    parser.add_argument("--tag-id", required=True)
    parser.add_argument("--binding", required=True, help="本地唯一的地块和定位器组合标识")
    parser.add_argument("--token-file", required=True, type=Path)
    parser.add_argument("--db", required=True, type=Path)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--input", default="-", help="JSONL 文件，默认标准输入")
    source.add_argument("--serial", help="串口路径")
    source.add_argument("--drain", action="store_true", help="只发送队列")
    source.add_argument("--status", action="store_true", help="只查看数量")
    parser.add_argument("--baud", type=int, default=115200)
    parser.add_argument("--ble", action="store_true", help="同时校验附近广播的 BLE 标签名称")
    parser.add_argument("--ble-service", default="", help="可选的广播服务 UUID")
    parser.add_argument("--ble-window", type=int, default=15)
    parser.add_argument("--idle", type=int, default=600, help="单点静默封批秒数")
    parser.add_argument("--queue-only", action="store_true")
    parser.add_argument("--seal", action="store_true", help="--drain 时主动封存未结束的单点批次")
    parser.add_argument("--retry-now", action="store_true")
    parser.add_argument("--retry-failed", action="store_true")
    args = parser.parse_args()
    check(1 <= args.idle <= 600 and 1 <= args.ble_window <= 600, "超时选项范围为 1–600 秒")
    check(args.tag_id.strip() and args.binding.strip(), "标签和关联标识不能为空")
    check(not args.ble or args.serial or args.input == "-", "历史文件请核实每行标签，不能根据当前 BLE 在场情况回填")
    os.umask(0o077)
    with contextlib.closing(Outbox(args.db, args.api, args.binding, args.tag_id)) as db:
        # 避免两个进程同时将一台设备的采样封装成不同批次。只读状态允许并行。
        if args.status:
            return operate(args, db)
        lockpath = str(args.db) + ".lock"
        with open(lockpath, "a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as exc:
                raise Invalid("此网关队列已有进程在运行") from exc
            return operate(args, db)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
    except Invalid as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(2)
    except Exception:
        print("网关停止，请检查输入、存储权限、网络与运行环境", file=sys.stderr)
        sys.exit(2)
