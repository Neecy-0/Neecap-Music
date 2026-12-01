import os
import time
from datetime import datetime, timezone, timedelta
import requests
import psycopg

WITA = timezone(timedelta(hours=8))
LASTFM_API_URL = "https://ws.audioscrobbler.com/2.0/"

DATABASE_URL = os.environ["DATABASE_URL"]
LASTFM_API_KEY = os.environ["LASTFM_API_KEY"]
LASTFM_USER = os.environ["LASTFM_USER"]


def fetch_recent_tracks(from_unix: int) -> list[dict]:
    """Menarik seluruh track yang diputar setelah from_unix secara berhalaman."""
    collected = []
    page = 1
    total_pages = 1

    while page <= total_pages:
        params = {
            "method": "user.getrecenttracks",
            "user": LASTFM_USER,
            "api_key": LASTFM_API_KEY,
            "format": "json",
            "limit": 200,
            "page": page,
            "from": from_unix,
        }
        response = requests.get(LASTFM_API_URL, params=params, timeout=30)
        response.raise_for_status()
        payload = response.json()

        if "error" in payload:
            raise RuntimeError(f"Last.fm API error {payload.get('error')}: {payload.get('message')}")

        recent_block = payload.get("recenttracks", {})
        attr = recent_block.get("@attr", {})
        total_pages = int(attr.get("totalPages", 1))
        tracks = recent_block.get("track", [])

        if isinstance(tracks, dict):
            tracks = [tracks]

        for item in tracks:
            # Lewati lagu yang sedang diputar saat ini karena belum memiliki timestamp permanen
            if item.get("@attr", {}).get("nowplaying") == "true":
                continue

            date_info = item.get("date", {})
            uts = date_info.get("uts")
            if not uts:
                continue

            ts = int(uts)
            if ts < from_unix:
                continue

            artist_name = item.get("artist", {}).get("#text", "").strip()
            track_name = item.get("name", "").strip()
            album_name = item.get("album", {}).get("#text", "").strip()

            if not artist_name or not track_name:
                continue

            collected.append(
                {
                    "artist": artist_name,
                    "track": track_name,
                    "album": album_name if album_name else None,
                    "timestamp_unix": ts,
                }
            )

        page += 1
        if page <= total_pages:
            time.sleep(0.25)

    return collected


def deduplicate_incremental(raw_tracks: list[dict], last_db_row: dict | None):
    """Menghapus duplikat berurutan sambil memprioritaskan metadata album."""
    if not raw_tracks:
        return [], None, 0

    tracks = sorted(raw_tracks, key=lambda x: x["timestamp_unix"])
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
            raw_tracks = fetch_recent_tracks(from_unix)
            to_insert, album_patch, deduped_count = deduplicate_incremental(raw_tracks, last_db_row)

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
                        len(raw_tracks),
                        len(to_insert),
                        deduped_count,
                        latest_ts,
                        "SUCCESS",
                        "Sinkronisasi inkremental selesai.",
                    ),
                )
            conn.commit()
            print(
                f"Sinkronisasi berhasil. Ditarik {len(raw_tracks)}, disimpan {len(to_insert)}, duplikat dihapus {deduped_count}."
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

