"""Materialize a separate Maven project for the V29 production migration lineage."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parents[1] / "backend"
SQL = Path("src/main/resources/db/migration")
JAVA = Path("src/main/java/cn/fuan/platform")


def prepare(out):
    migrations = json.loads((HERE / "migrations.sha256.json").read_text(encoding="utf-8"))
    if len(migrations) != 29:
        raise SystemExit("Expected the complete V1 through V29 manifest")
    sources = {}
    for version, item in enumerate(migrations, start=1):
        name = item["file"]
        if Path(name).name != name or not name.startswith(f"V{version}__"):
            raise SystemExit(f"Unexpected migration name for V{version}")
        # The historical deployment added a permissions migration before field visits.
        if version == 10:
            source = HERE / name
        elif 11 <= version <= 21:
            source = BACKEND / SQL / name.replace(f"V{version}__", f"V{version - 1}__", 1)
        else:
            source = BACKEND / SQL / name
        if hashlib.sha256(source.read_bytes()).hexdigest() != item["sha256"]:
            raise SystemExit(f"Unexpected SQL contents for {name}")
        sources[SQL / name] = source

    for name in ("pom.xml", "src/main/resources/application.properties"):
        sources[Path(name)] = BACKEND / name
    for source in (BACKEND / JAVA).glob("*.java"):
        sources[JAVA / source.name] = source
    for name in ("buyer-intake", "cost-assist", "county-services", "input-sales", "ledger-readonly"):
        path = Path("test") / (name + ".test.mjs")
        sources[path] = BACKEND / path
    for source in (HERE / "test").glob("*.test.mjs"):
        sources[Path("test") / source.name] = source

    out.mkdir(mode=0o700, exist_ok=False)
    for name, source in sources.items():
        dest = out / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, dest)
    with (HERE / "compat.patch").open("rb") as patch:
        subprocess.run(["patch", "-f", "-F", "0", "-p1"], stdin=patch, cwd=out, check=True)
    print("Verified V1–V29 SQL and prepared", out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New directory under an existing parent")
    prepare(parser.parse_args().output)
