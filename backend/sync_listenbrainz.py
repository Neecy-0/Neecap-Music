import os
import time
from datetime import datetime, timezone, timedelta
from urllib.parse import quote
import requests
import psycopg

WITA = timezone(timedelta(hours=8))
LISTENBRAINZ_BASE_URL = "https://api.listenbrainz.org/1"

DATABASE_URL = os.environ["DATABASE_URL"]
LISTENBRAINZ_USER = os.environ["LISTENBRAINZ_USER"].strip()
LISTENBRAINZ_TOKEN = os.getenv("LISTENBRAINZ_TOKEN", "").strip()


def fetch_recent_listens(from_unix: int) -> list[dict]:
    """Menarik seluruh riwayat putar ListenBrainz setelah from_unix."""
    collected = []
    encoded_user = quote(LISTENBRAINZ_USER)
    endpoint = f"{LISTENBRAINZ_BASE_URL}/user/{encoded_user}/listens"

    headers = {
        "User-Agent": "NeecapMusicSync/1.0 (https://github.com/Neecy-0/Neecap-Music)"
    }
    if LISTENBRAINZ_TOKEN:
        headers["Authorization"] = f"Token {LISTENBRAINZ_TOKEN}"

    max_ts = None
    min_ts = max(0, from_unix - 1)

    while True:
        params = {
            "count": 100,
            "min_ts": min_ts,
        }
        if max_ts is not None:
            params["max_ts"] = max_ts

        response = requests.get(endpoint, params=params, headers=headers, timeout=30)
        if not response.ok:
            raise RuntimeError(f"ListenBrainz HTTP {response.status_code} {response.text}")

        payload = response.json().get("payload", {})
        listens = payload.get("listens", [])
        if not listens:
            break

        oldest_ts_in_page = None
        for item in listens:
            raw_ts = item.get("listened_at")
            if raw_ts is None:
                continue

            ts = int(raw_ts)
            if oldest_ts_in_page is None or ts < oldest_ts_in_page:
                oldest_ts_in_page = ts

            if ts < from_unix:
                continue

            meta = item.get("track_metadata", {})
            artist_name = str(meta.get("artist_name", "")).strip()
            track_name = str(meta.get("track_name", "")).strip()
            release_name = str(meta.get("release_name", "")).strip()

            if not artist_name or not track_name:
                continue

            collected.append(
                {
                    "artist": artist_name,
                    "track": track_name,
                    "album": release_name if release_name else None,
                    "timestamp_unix": ts,
                }
            )

        if len(listens) < 100 or oldest_ts_in_page is None or oldest_ts_in_page <= min_ts:
            break

        max_ts = oldest_ts_in_page
        time.sleep(0.3)

    return collected


def deduplicate_incremental(raw_listens: list[dict], last_db_row: dict | None):
    """Menghapus duplikat berurutan sambil memprioritaskan metadata album."""
    if not raw_listens:
        return [], None, 0

    tracks = sorted(raw_listens, key=lambda x: x["timestamp_unix"])
    to_insert = []
    album_patch = None
    deduped_count = 0

    if last_db_row is not None:
        curr_artist = last_db_row["artist"]
        curr_track = last_db_row["track"]
        curr_has_album = bool(last_db_row["album"])
        is_db_boundary_run = True
    else:
        curr_artist = None
        curr_track = None
        curr_has_album = False
        is_db_boundary_run = False

    for item in tracks:
        art = item["artist"]
        trk = item["track"]
        alb = item["album"]
        ts = item["timestamp_unix"]

        if art == curr_artist and trk == curr_track:
            deduped_count += 1
            if not curr_has_album and alb is not None:
                if is_db_boundary_run and last_db_row is not None:
                    album_patch = (alb, last_db_row["id"])
                elif to_insert:
                    to_insert[-1]["album"] = alb
                curr_has_album = True
        else:
            dt_wita = datetime.fromtimestamp(ts, tz=WITA)
            to_insert.append(
                {
                    "artist": art,
                    "track": trk,
                    "album": alb,
                    "played_at": dt_wita,
                    "played_date": dt_wita.date(),
                    "timestamp_unix": ts,
                }
            )
            curr_artist = art
            curr_track = trk
            curr_has_album = alb is not None
            is_db_boundary_run = False

    return to_insert, album_patch, deduped_count


def main() -> None:
    with psycopg.connect(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, artist, track, album, timestamp_unix
                FROM scrobbles
                ORDER BY timestamp_unix DESC
                LIMIT 1;
                """
            )
            row = cur.fetchone()

        last_db_row = None
        from_unix = 0
        if row is not None:
            last_db_row = {
                "id": row[0],
                "artist": row[1],
                "track": row[2],
                "album": row[3],
                "timestamp_unix": int(row[4]),
            }
            from_unix = last_db_row["timestamp_unix"] + 1

        try:
            raw_listens = fetch_recent_listens(from_unix)
            to_insert, album_patch, deduped_count = deduplicate_incremental(raw_listens, last_db_row)

            with conn.cursor() as cur:
                if album_patch is not None:
                    cur.execute(
                        "UPDATE scrobbles SET album = %s WHERE id = %s;",
                        album_patch,
                    )

                if to_insert:
                    cur.executemany(
                        """
                        INSERT INTO scrobbles (artist, track, album, played_at, played_date, timestamp_unix)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        ON CONFLICT (timestamp_unix) DO NOTHING;
                        """,
                        [
                            (
                                r["artist"],
                                r["track"],
                                r["album"],
                                r["played_at"],
                                r["played_date"],
                                r["timestamp_unix"],
                            )
                            for r in to_insert
                        ],
                    )

                latest_ts = (
                    to_insert[-1]["timestamp_unix"]
                    if to_insert
                    else (last_db_row["timestamp_unix"] if last_db_row else None)
                )

                cur.execute(
                    """
                    INSERT INTO sync_logs (
                        fetched_count, inserted_count, deduped_count, last_timestamp_unix, status, message
                    )
                    VALUES (%s, %s, %s, %s, %s, %s);
                    """,
                    (
                        len(raw_listens),
                        len(to_insert),
                        deduped_count,
                        latest_ts,
                        "SUCCESS",
                        "Sinkronisasi ListenBrainz selesai.",
                    ),
                )
            conn.commit()
            print(
                f"Sinkronisasi berhasil. Ditarik {len(raw_listens)}, disimpan {len(to_insert)}, duplikat dihapus {deduped_count}."
            )

        except Exception as exc:
            conn.rollback()
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO sync_logs (status, message)
                    VALUES (%s, %s);
                    """,
                    ("ERROR", str(exc)[:500]),
                )
            conn.commit()
            raise


if __name__ == "__main__":
    main()
