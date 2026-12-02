import os
from datetime import datetime, timezone, timedelta
from urllib.parse import quote
import requests
import psycopg

WITA = timezone(timedelta(hours=8))
LISTENBRAINZ_BASE_URL = "https://api.listenbrainz.org/1"
LISTENBRAINZ_USER = os.environ.get("LISTENBRAINZ_USER", "Neecy").strip()
LISTENBRAINZ_TOKEN = os.environ.get("LISTENBRAINZ_TOKEN", "").strip()


def extract_metadata_fields(track_metadata):
    mapping = track_metadata.get("mbid_mapping") or {}
    add_info = track_metadata.get("additional_info") or {}

    artist_mbids = mapping.get("artist_mbids") or add_info.get("artist_mbids") or []
    artist_mbid = str(artist_mbids[0]).strip() if artist_mbids else None

    release_mbid = mapping.get("release_mbid") or add_info.get("release_mbid")
    release_mbid = str(release_mbid).strip() if release_mbid else None

    recording_mbid = mapping.get("recording_mbid") or add_info.get("recording_mbid")
    recording_mbid = str(recording_mbid).strip() if recording_mbid else None

    raw_dur = add_info.get("duration_ms")
    if raw_dur is None and add_info.get("duration") is not None:
        try:
            raw_dur = int(float(add_info.get("duration")) * 1000)
        except (ValueError, TypeError):
            raw_dur = None

    duration_ms = None
    if raw_dur is not None:
        try:
            val = int(raw_dur)
            if 5000 <= val <= 7200000:
                duration_ms = val
        except (ValueError, TypeError):
            duration_ms = None

    return duration_ms, artist_mbid, release_mbid, recording_mbid


def fetch_listenbrainz_since(min_ts_exclusive):
    url = f"{LISTENBRAINZ_BASE_URL}/user/{quote(LISTENBRAINZ_USER)}/listens"
    headers = {"User-Agent": "NeecapMusicSync/3.0 (https://github.com/Neecy-0/Neecap-Music)"}
    if LISTENBRAINZ_TOKEN:
        headers["Authorization"] = f"Token {LISTENBRAINZ_TOKEN}"

    collected = []
    max_ts = None

    while True:
        params = {"count": 100}
        if max_ts is not None:
            params["max_ts"] = max_ts

        resp = requests.get(url, params=params, headers=headers, timeout=30)
        resp.raise_for_status()
        payload = resp.json().get("payload", {})
        listens = payload.get("listens", [])

        if not listens:
            break

        reached_existing = False
        oldest_in_batch = None

        for item in listens:
            ts = int(item.get("listened_at", 0))
            if oldest_in_batch is None or ts < oldest_in_batch:
                oldest_in_batch = ts

            if ts <= min_ts_exclusive:
                reached_existing = True
                continue

            meta = item.get("track_metadata", {})
            artist = str(meta.get("artist_name", "")).strip()
            track = str(meta.get("track_name", "")).strip()
            album = str(meta.get("release_name", "")).strip() or None
            duration_ms, artist_mbid, release_mbid, recording_mbid = extract_metadata_fields(meta)

            if artist and track and ts > 0:
                collected.append({
                    "artist": artist,
                    "track": track,
                    "album": album,
                    "timestamp_unix": ts,
                    "duration_ms": duration_ms,
                    "artist_mbid": artist_mbid,
                    "release_mbid": release_mbid,
                    "recording_mbid": recording_mbid,
                })

        if reached_existing or len(listens) < 100 or oldest_in_batch is None:
            break

        max_ts = oldest_in_batch

    return collected


def deduplicate_incremental(rows, last_known_song):
    rows_sorted = sorted(rows, key=lambda r: r["timestamp_unix"])
    clean_rows = []
    prev_song = last_known_song
    skipped = 0

    for row in rows_sorted:
        song_key = (row["artist"].lower(), row["track"].lower())
        if prev_song is not None and song_key == prev_song:
            skipped += 1
            continue

        dt_wita = datetime.fromtimestamp(row["timestamp_unix"], tz=timezone.utc).astimezone(WITA)
        row["played_at"] = dt_wita
        row["played_date"] = dt_wita.date()
        clean_rows.append(row)
        prev_song = song_key

    return clean_rows, skipped


def main():
    db_url = os.environ["DATABASE_URL"]
    with psycopg.connect(db_url) as conn:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT artist, track, timestamp_unix
                FROM scrobbles
                ORDER BY timestamp_unix DESC
                LIMIT 1;
            """)
            last_row = cur.fetchone()

        if last_row:
            last_known_song = (last_row[0].strip().lower(), last_row[1].strip().lower())
            min_ts_exclusive = int(last_row[2])
        else:
            last_known_song = None
            min_ts_exclusive = 0

        raw_rows = fetch_listenbrainz_since(min_ts_exclusive)
        clean_rows, skipped_consecutive = deduplicate_incremental(raw_rows, last_known_song)

        inserted = 0
        with conn.cursor() as cur:
            for r in clean_rows:
                cur.execute("""
                    INSERT INTO scrobbles (
                        artist, track, album, played_at, played_date,
                        timestamp_unix, duration_ms, artist_mbid, release_mbid, recording_mbid
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (timestamp_unix) DO NOTHING;
                """, (
                    r["artist"],
                    r["track"],
                    r["album"],
                    r["played_at"],
                    r["played_date"],
                    r["timestamp_unix"],
                    r["duration_ms"],
                    r["artist_mbid"],
                    r["release_mbid"],
                    r["recording_mbid"],
                ))
                inserted += cur.rowcount

            cur.execute("""
                INSERT INTO sync_logs (source, fetched_count, inserted_count, skipped_consecutive, status)
                VALUES ('listenbrainz', %s, %s, %s, 'ok');
            """, (len(raw_rows), inserted, skipped_consecutive))
        conn.commit()

    print(
        f"Sinkronisasi ListenBrainz selesai. "
        f"Ditarik {len(raw_rows)}, disimpan {inserted}, duplikat dilewati {skipped_consecutive}."
    )


if __name__ == "__main__":
    main()
