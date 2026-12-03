#!/usr/bin/env python3
"""
Neecap Music - Phase 1 Data Backup & Export Utility
Exports Neon PostgreSQL tables to timestamped JSON and CSV snapshots.
"""

import argparse
import csv
import json
import os
import sys
from datetime import datetime, timezone
import psycopg2
from psycopg2.extras import RealDictCursor


def json_serial(obj):
    if isinstance(obj, datetime):
        return obj.isoformat()
    return str(obj)


def main() -> None:
    parser = argparse.ArgumentParser(description="Backup Neecap Music Neon PostgreSQL database")
    parser.add_argument("--out-dir", default="backups", help="Output directory for backup files")
    args = parser.parse_args()

    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("[ERROR] DATABASE_URL environment variable is required.")
        sys.exit(1)

    os.makedirs(args.out_dir, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

    conn = psycopg2.connect(db_url)
    tables = [
        "scrobbles",
        "artist_profiles",
        "release_metadata",
        "track_metadata",
        "workspaces",
        "chart_presets",
    ]

    snapshot = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "schema_version": 1,
        "tables": {},
    }

    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        for table in tables:
            cur.execute(f"SELECT * FROM {table};")
            rows = [dict(r) for r in cur.fetchall()]
            snapshot["tables"][table] = rows
            print(f"[BACKUP] {table}: {len(rows)} rows")

        # Also write clean CSV of enriched scrobbles
        cur.execute(
            """
            SELECT
                s.id,
                s.listened_at,
                s.played_date,
                s.artist_name,
                s.track_name,
                s.album_name,
                s.duration_ms,
                s.artist_mbid,
                s.recording_mbid,
                s.release_mbid,
                ap.country_code,
                ap.primary_genre,
                rm.release_year,
                rm.cover_art_thumb_500 AS cover_art_url
            FROM scrobbles s
            LEFT JOIN artist_profiles ap
                ON (s.artist_mbid IS NOT NULL AND ap.artist_mbid = s.artist_mbid)
                OR LOWER(ap.artist_name) = LOWER(s.artist_name)
            LEFT JOIN release_metadata rm
                ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
                OR (LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
            ORDER BY s.listened_at DESC;
            """
        )
        enriched_rows = [dict(r) for r in cur.fetchall()]

    conn.close()

    json_path = os.path.join(args.out_dir, f"neecap_backup_{stamp}.json")
    with open(json_path, "w", encoding="utf-8") as jf:
        json.dump(snapshot, jf, default=json_serial, ensure_ascii=False, indent=2)

    csv_path = os.path.join(args.out_dir, f"neecap_scrobbles_{stamp}.csv")
    if enriched_rows:
        with open(csv_path, "w", encoding="utf-8", newline="") as cf:
            writer = csv.DictWriter(cf, fieldnames=list(enriched_rows[0].keys()))
            writer.writeheader()
            writer.writerows(enriched_rows)

    print(f"[DONE] Saved JSON backup: {json_path}")
    print(f"[DONE] Saved CSV export : {csv_path}")


if __name__ == "__main__":
    main()
