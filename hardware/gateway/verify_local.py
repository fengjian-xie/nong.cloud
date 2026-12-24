"""仅在专门验证库运行。会在本机 8081 创建合成地块和设备，最后吊销凭证。"""
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib import request
import uuid

from gateway import NoRedirect

BASE = "http://127.0.0.1:8081/api/v1"
OPENER = request.build_opener(request.ProxyHandler({}), NoRedirect())


def call(path, token=None, body=None, version=None, verb=None):
    headers = {"Content-Type": "application/json", "Idempotency-Key": str(uuid.uuid4())}
    if token:
        headers["Authorization"] = "Bearer " + token
    if version is not None:
        headers["If-Match"] = str(version)
    req = request.Request(BASE + path, data=None if body is None else json.dumps(body).encode(),
                          headers=headers, method=verb)
    with OPENER.open(req, timeout=12) as response:
        return json.load(response)["data"]


def login(name, identity):
    session = call("/auth/password/login", body={"username": name, "password": os.environ["XQ_TEST_PASSWORD"]})
    call("/identities/" + identity + "/switch", session["token"], {})
    return session["token"]


def main():
    if os.environ.get("XQ_VERIFY_LOCAL_GATEWAY") != "1" or not os.environ.get("XQ_TEST_PASSWORD"):
        raise SystemExit("仅限 8081 隔离测试库，需显式启用 XQ_VERIFY_LOCAL_GATEWAY 并提供本地测试口令")
    os.umask(0o077)
    owner = login("farmer.local", "identity-farmer")
    admin = login("admin.local", "identity-admin")
    device = "QA-GW-" + str(uuid.uuid4())
    tag = "BLE-QA-01"
    plot = call("/plots", owner, {"name": "网关联调测试地", "address": "合成位置", "areaMu": 1, "crop": "葡萄"})["id"]
    prefix = "/plots/" + plot
    call(prefix + "/fence", owner, {"enabled": True, "coordinateSystem": "GCJ-02", "altitudeMeters": None,
                                     "altitudeSource": "", "boundary": [
         {"lat": 27.0, "lng": 119.0}, {"lat": 27.0, "lng": 119.001},
         {"lat": 27.001, "lng": 119.001}, {"lat": 27.001, "lng": 119.0}]}, verb="PUT")
    route = prefix + "/trackers/" + device
    call(route, owner, {"toolName": "网关测试工具", "enabled": True, "flowSensor": True, "cardId": None}, verb="PUT")
    credential = route + "/credential"
    issue = {"enabled": True, "validDays": 1}
    first = call(credential, admin, issue)
    current = first
    try:
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            key = folder / "token"
            key.write_text(first["token"])
            key.chmod(0o600)
            current = call(credential, admin, issue, 1)
            event_id = str(uuid.uuid4())
            batch = {"tagId": tag, "eventId": event_id, "coordinateSystem": "GCJ-02", "tagBatteryPct": 17,
                     "points": [{"lat": 27.0003, "lng": 119.0002, "ml": 120, "at": "2026-12-24T10:03:00+08:00"},
                                {"lat": 27.0007, "lng": 119.0003, "ml": 210, "at": "2026-12-24T10:05:00+08:00"}]}

            def run(name, *flags, content=None):
                cmd = [sys.executable, str(Path(__file__).with_name("gateway.py")), "--api", BASE,
                       "--token-file", str(key), "--tag-id", tag, "--binding", plot + "/" + device,
                       "--db", str(folder / name), *flags]
                clean = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG")}
                result = subprocess.run(cmd, input=json.dumps(content) if content else "", env=clean,
                                        capture_output=True, timeout=30, text=True)
                assert all(c["token"] not in result.stdout + result.stderr for c in (first, current))
                return result.returncode, json.loads(result.stdout), result.stderr

            code, summary, log = run("queue.db", content=batch)
            assert code == 1 and summary["pending"] == 1 and "http-401" in log
            key.write_text(current["token"])
            code, summary, log = run("queue.db", "--drain", "--retry-now")
            assert code == 0 and summary["sent"] == 1 and "sent accepted" in log
            code, summary, log = run("retry.db", content=batch)
            assert code == 0 and "sent duplicate" in log
            seen = call(prefix + "/trackers", owner)[0]
            assert seen["tagBatteryPct"] == 17 and seen["lastSeenAt"]
            code, summary, _ = run("queue.db", content={"type": "heartbeat", "eventId": str(uuid.uuid4()),
                                                        "tagId": tag, "tagBatteryPct": 16})
            assert code == 0 and summary["sent"] == 2
            assert call(prefix + "/trackers", owner)[0]["tagBatteryPct"] == 16
            visits = []
            page = 1
            while True:
                rows = call("/field-visits?size=100&page=" + str(page), owner)
                visits.extend(row for row in rows["items"] if row["plotId"] == plot)
                if not rows["hasNext"]:
                    break
                page += 1
            assert len(visits) == 1 and visits[0]["flowLiters"] == .33 and visits[0]["status"] == "blocked"
            print("通过。旧凭证 401，重启和凭证轮换后补报成功，同一轨迹重复发送只生成 1 条未授权线索，汇总 0.33 L，心跳电量更新通过。")
    finally:
        call(credential, admin, {"enabled": False}, current["version"])
        for person in (owner, admin):
            call("/auth/logout", person, {})


if __name__ == "__main__":
    main()
