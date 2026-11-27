"""Backup e restauração do banco SQLite (cópia consistente com a API de backup online do SQLite).

Uso:
  python backup.py create  [--db vook.sqlite] [--dir backups]
  python backup.py restore ARQUIVO [--db vook.sqlite]
  python backup.py verify  ARQUIVO
"""
import argparse
import gzip
import os
import shutil
import sqlite3
import tempfile
import time
from pathlib import Path


def create(db_path, folder):
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    target = folder / f"vook-{stamp}.sqlite.gz"
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "copy.sqlite"
        source = sqlite3.connect(db_path)
        dest = sqlite3.connect(copy)
        with dest:
            source.backup(dest)
        source.close()
        dest.close()
        with open(copy, "rb") as raw, gzip.open(target, "wb", compresslevel=6) as packed:
            shutil.copyfileobj(raw, packed)
    verify(target)
    return target


def _unpack(archive, tmp):
    archive = Path(archive)
    plain = Path(tmp) / "restore.sqlite"
    if archive.suffix == ".gz":
        with gzip.open(archive, "rb") as packed, open(plain, "wb") as raw:
            shutil.copyfileobj(packed, raw)
    else:
        shutil.copyfile(archive, plain)
    return plain


def verify(archive):
    with tempfile.TemporaryDirectory() as tmp:
        plain = _unpack(archive, tmp)
        db = sqlite3.connect(plain)
        try:
            result = db.execute("PRAGMA integrity_check").fetchone()[0]
            if result != "ok":
                raise RuntimeError(f"Backup corrompido: {result}")
            tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not {"users", "jobs", "processes"} <= tables:
                raise RuntimeError("Backup não contém as tabelas da Vook.")
            return db.execute("SELECT count(*) FROM users").fetchone()[0]
        finally:
            db.close()


def restore(archive, db_path):
    """Restaura sobre o banco atual. Pare o servidor antes. O banco atual é preservado como .antes-da-restauracao."""
    verify(archive)
    db_path = Path(db_path)
    if db_path.exists():
        safety = db_path.with_suffix(db_path.suffix + f".antes-da-restauracao-{time.strftime('%Y%m%d-%H%M%S')}")
        current = sqlite3.connect(db_path)
        keep = sqlite3.connect(safety)
        with keep:
            current.backup(keep)
        current.close()
        keep.close()
    with tempfile.TemporaryDirectory() as tmp:
        plain = _unpack(archive, tmp)
        source = sqlite3.connect(plain)
        dest = sqlite3.connect(db_path)
        with dest:
            source.backup(dest)
        source.close()
        dest.close()
    for suffix in ("-wal", "-shm"):
        leftover = Path(str(db_path) + suffix)
        if leftover.exists() and leftover.stat().st_size == 0:
            leftover.unlink()
    return db_path


def rotate(db_path, folder, keep=14, min_interval=86400):
    folder = Path(folder)
    existing = sorted(folder.glob("vook-*.sqlite.gz")) if folder.exists() else []
    if existing and time.time() - existing[-1].stat().st_mtime < min_interval:
        return None
    created = create(db_path, folder)
    for old in sorted(folder.glob("vook-*.sqlite.gz"))[:-keep]:
        old.unlink()
    return created


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=("create", "restore", "verify"))
    parser.add_argument("archive", nargs="?")
    parser.add_argument("--db", default=os.environ.get("VOOK_DB", "vook.sqlite"))
    parser.add_argument("--dir", default=os.environ.get("VOOK_BACKUP_DIR", "backups"))
    args = parser.parse_args()
    if args.command == "create":
        print(create(args.db, args.dir))
    elif args.command == "verify":
        print(f"Backup íntegro · {verify(args.archive)} contas")
    else:
        print(f"Restaurado em {restore(args.archive, args.db)}")
