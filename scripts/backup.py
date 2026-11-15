#!/usr/bin/env python3
"""Make a consistent SQLite backup while the Sidequest app is running."""
from pathlib import Path
from datetime import datetime, timezone
import os
import sqlite3
import sys

root=Path(__file__).resolve().parents[1]
source=Path(os.environ.get('SIDEQUEST_DB',root/'data'/'sidequest.sqlite3'))
target=Path(sys.argv[1]) if len(sys.argv)>1 else root/'backups'/f"sidequest-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}.sqlite3"
if not source.is_file():raise SystemExit(f'Database file not found: {source}')
target.parent.mkdir(parents=True,exist_ok=True)
with sqlite3.connect(source) as db, sqlite3.connect(target) as backup:db.backup(backup)
print(f'Backup saved to {target}')
