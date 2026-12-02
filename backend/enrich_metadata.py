import json
import os
import re
import time
from urllib.parse import quote
import requests
import psycopg

MB_BASE_URL = "https://musicbrainz.org/ws/2"
MB_HEADERS = {
    "User-Agent": "NeecapMusicEnricher/2.0 (https://github.com/Neecy-0/Neecap-Music)",
    "Accept": "application/json",
}
BATCH_LIMIT = int(os.environ.get("ENRICH_BATCH_LIMIT", "100"))


def mb_get(path, params=None):
    time.sleep(1.15)
    query = dict(params or {})
    query["fmt"] = "json"
    resp = requests.get(f"{MB_BASE_URL}{path}", params=query, headers=MB_HEADERS, timeout=30)
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    return resp.json()


def extract_year(date_str):
    if not date_str:
        return None
    match = re.match(r"^(\d{4})", str(date_str).strip())
    if not match:
        return None
    year_val = int(match.group(1))
    return year_val if 1900 <= year_val <= 2100 else None


def extract_top_genres(entity_json, limit=5):
    if not entity_json:
        return []
    raw_genres = entity_json.get("genres") or []
    if not raw_genres:
        raw_genres = entity_json.get("tags") or []

    sorted_items = sorted(
        raw_genres,
        key=lambda g: int(g.get("count", 0)),
        reverse=True,
    )
    cleaned = []
    for item in sorted_items:
        name = str(item.get("name", "")).strip().lower()
        if name and name not in cleaned:
            cleaned.append(name)
        if len(cleaned) >= limit:
            break
    return cleaned


def resolve_artist_metadata(artist_name, existing_mbid=None):
    mbid = existing_mbid
    if not mbid:
        search_data = mb_get("/artist/", {"query": f'artist:"{artist_name}"', "limit": 1})
        artists = (search_data or {}).get("artists") or []
        if not artists:
            return None, None, None, []
        mbid = artists[0].get("id")

    detail = mb_get(f"/artist/{quote(mbid)}", {"inc": "genres+tags"})
    if not detail:
        return mbid, None, None, []

    country_code = detail.get("country")
    area_obj = detail.get("begin-area") or detail.get("area") or {}
    area_name = area_obj.get("name")

    if not country_code and isinstance(detail.get("area"), dict):
        iso_list = detail["area"].get("iso-3166-1-codes") or []
        if iso_list:
            country_code = iso_list[0]

    genres = extract_top_genres(detail, limit=5)
    return mbid, country_code, area_name, genres


def resolve_release_metadata(artist_name, release_name, existing_release_mbid=None):
    rg_id = None
    rel_mbid = existing_release_mbid
    release_year = None
    genres = []

    if rel_mbid:
        rel_detail = mb_get(f"/release/{quote(rel_mbid)}", {"inc": "release-groups+genres+tags"})
        if rel_detail:
            rg = rel_detail.get("release-group") or {}
            rg_id = rg.get("id")
            release_year = extract_year(rg.get("first-release-date") or rel_detail.get("date"))
            genres = extract_top_genres(rel_detail, limit=5)

    if not rg_id:
        query_str = f'artist:"{artist_name}" AND releasegroup:"{release_name}"'
        search_rg = mb_get("/release-group/", {"query": query_str, "limit": 1})
        groups = (search_rg or {}).get("release-groups") or []
        if groups:
            top_rg = groups[0]
            rg_id = top_rg.get("id")
            if not release_year:
                release_year = extract_year(top_rg.get("first-release-date"))

    if rg_id and not genres:
        rg_detail = mb_get(f"/release-group/{quote(rg_id)}", {"inc": "genres+tags"})
        if rg_detail:
            if not release_year:
                release_year = extract_year(rg_detail.get("first-release-date"))
            genres = extract_top_genres(rg_detail, limit=5)

    return rel_mbid, rg_id, release_year, genres


def resolve_track_duration(artist_name, track_name, existing_rec_mbid=None):
    rec_mbid = existing_rec_mbid
    duration_ms = None

    if rec_mbid:
        rec_detail = mb_get(f"/recording/{quote(rec_mbid)}")
        if rec_detail and rec_detail.get("length"):
            duration_ms = int(rec_detail["length"])

    if not duration_ms:
        query_str = f'artist:"{artist_name}" AND recording:"{track_name}"'
        search_rec = mb_get("/recording/", {"query": query_str, "limit": 3})
        recordings = (search_rec or {}).get("recordings") or []
        for rec in recordings:
            if rec.get("length"):
                rec_mbid = rec_mbid or rec.get("id")
                duration_ms = int(rec["length"])
                break

    if duration_ms and not (5000 <= duration_ms <= 7200000):
        duration_ms = None

    return rec_mbid, duration_ms


def enrich_pending_artists(conn):
    with conn.cursor() as cur:
        cur.execute("""
            SELECT DISTINCT s.artist, MAX(s.artist_mbid) AS mbid
            FROM scrobbles s
            LEFT JOIN artist_profiles ap ON ap.artist_name = s.artist
            WHERE ap.artist_name IS NULL OR ap.status = 'pending'
            GROUP BY s.artist
            LIMIT %s;
        """, (BATCH_LIMIT,))
        pending = cur.fetchall()

    processed = 0
    for artist_name, mbid in pending:
        try:
            resolved_mbid, country_code, area_name, genres = resolve_artist_metadata(artist_name, mbid)
            primary_genre = genres[0] if genres else None
            status = "enriched" if (resolved_mbid or country_code or genres) else "not_found"

            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO artist_profiles (
                        artist_name, artist_mbid, country_code, area_name,
                        primary_genre, genres, status, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s, NOW())
                    ON CONFLICT (artist_name) DO UPDATE SET
                        artist_mbid = COALESCE(EXCLUDED.artist_mbid, artist_profiles.artist_mbid),
                        country_code = COALESCE(EXCLUDED.country_code, artist_profiles.country_code),
                        area_name = COALESCE(EXCLUDED.area_name, artist_profiles.area_name),
                        primary_genre = COALESCE(EXCLUDED.primary_genre, artist_profiles.primary_genre),
                        genres = CASE WHEN jsonb_array_length(EXCLUDED.genres) > 0 THEN EXCLUDED.genres ELSE artist_profiles.genres END,
                        status = EXCLUDED.status,
                        updated_at = NOW();
                """, (
                    artist_name,
                    resolved_mbid,
                    country_code,
                    area_name,
                    primary_genre,
                    json.dumps(genres),
                    status,
                ))
            conn.commit()
            processed += 1
        except Exception as exc:
            conn.rollback()
            print(f"Gagal memperkaya artis {artist_name}: {exc}")

    return processed


def enrich_pending_releases(conn):
    with conn.cursor() as cur:
        cur.execute("""
            SELECT DISTINCT
                LOWER(TRIM(s.artist)) || '::' || LOWER(TRIM(COALESCE(NULLIF(TRIM(s.album), ''), TRIM(s.track)))) AS rel_key,
                s.artist,
                COALESCE(NULLIF(TRIM(s.album), ''), TRIM(s.track)) AS rel_name,
                MAX(s.release_mbid) AS rel_mbid
            FROM scrobbles s
            LEFT JOIN release_metadata rm
                ON rm.release_key = LOWER(TRIM(s.artist)) || '::' || LOWER(TRIM(COALESCE(NULLIF(TRIM(s.album), ''), TRIM(s.track))))
            WHERE rm.release_key IS NULL OR rm.status = 'pending'
            GROUP BY 1, 2, 3
            LIMIT %s;
        """, (BATCH_LIMIT,))
        pending = cur.fetchall()

    processed = 0
    for rel_key, artist_name, rel_name, rel_mbid in pending:
        try:
            resolved_rel_mbid, rg_id, release_year, genres = resolve_release_metadata(
                artist_name, rel_name, rel_mbid
            )
            primary_genre = genres[0] if genres else None
            status = "enriched" if (release_year or genres or rg_id) else "not_found"

            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO release_metadata (
                        release_key, artist_name, release_name, release_mbid,
                        release_group_mbid, release_year, primary_genre, genres, status, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, NOW())
                    ON CONFLICT (release_key) DO UPDATE SET
                        release_mbid = COALESCE(EXCLUDED.release_mbid, release_metadata.release_mbid),
                        release_group_mbid = COALESCE(EXCLUDED.release_group_mbid, release_metadata.release_group_mbid),
                        release_year = COALESCE(EXCLUDED.release_year, release_metadata.release_year),
                        primary_genre = COALESCE(EXCLUDED.primary_genre, release_metadata.primary_genre),
                        genres = CASE WHEN jsonb_array_length(EXCLUDED.genres) > 0 THEN EXCLUDED.genres ELSE release_metadata.genres END,
                        status = EXCLUDED.status,
                        updated_at = NOW();
                """, (
                    rel_key,
                    artist_name,
                    rel_name,
                    resolved_rel_mbid,
                    rg_id,
                    release_year,
                    primary_genre,
                    json.dumps(genres),
                    status,
                ))
            conn.commit()
            processed += 1
        except Exception as exc:
            conn.rollback()
            print(f"Gagal memperkaya rilis {artist_name} - {rel_name}: {exc}")

    return processed


def enrich_pending_tracks(conn):
    with conn.cursor() as cur:
        cur.execute("""
            SELECT DISTINCT
                LOWER(TRIM(s.artist)) || '::' || LOWER(TRIM(s.track)) AS trk_key,
                s.artist,
                s.track,
                MAX(s.recording_mbid) AS rec_mbid,
                MAX(s.duration_ms) AS existing_dur
            FROM scrobbles s
            LEFT JOIN track_metadata tm
                ON tm.track_key = LOWER(TRIM(s.artist)) || '::' || LOWER(TRIM(s.track))
            WHERE tm.track_key IS NULL OR tm.status = 'pending'
            GROUP BY 1, 2, 3
            LIMIT %s;
        """, (BATCH_LIMIT,))
        pending = cur.fetchall()

    processed = 0
    for trk_key, artist_name, track_name, rec_mbid, existing_dur in pending:
        try:
            if existing_dur:
                resolved_rec_mbid, duration_ms = rec_mbid, int(existing_dur)
            else:
                resolved_rec_mbid, duration_ms = resolve_track_duration(artist_name, track_name, rec_mbid)

            status = "enriched" if duration_ms else "not_found"

            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO track_metadata (
                        track_key, artist_name, track_name, recording_mbid, duration_ms, status, updated_at
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, NOW())
                    ON CONFLICT (track_key) DO UPDATE SET
                        recording_mbid = COALESCE(EXCLUDED.recording_mbid, track_metadata.recording_mbid),
                        duration_ms = COALESCE(EXCLUDED.duration_ms, track_metadata.duration_ms),
                        status = EXCLUDED.status,
                        updated_at = NOW();
                """, (trk_key, artist_name, track_name, resolved_rec_mbid, duration_ms, status))

                if duration_ms:
                    cur.execute("""
                        UPDATE scrobbles
                        SET duration_ms = %s
                        WHERE duration_ms IS NULL
                          AND LOWER(TRIM(artist)) || '::' || LOWER(TRIM(track)) = %s;
                    """, (duration_ms, trk_key))
            conn.commit()
            processed += 1
        except Exception as exc:
            conn.rollback()
            print(f"Gagal memperkaya durasi lagu {artist_name} - {track_name}: {exc}")

    return processed


def main():
    db_url = os.environ["DATABASE_URL"]
    with psycopg.connect(db_url) as conn:
        artists_done = enrich_pending_artists(conn)
        releases_done = enrich_pending_releases(conn)
        tracks_done = enrich_pending_tracks(conn)

    print(
        f"Pengayaan metadata selesai. "
        f"Artis diproses {artists_done}, rilis diproses {releases_done}, durasi lagu diproses {tracks_done}."
    )


if __name__ == "__main__":
    main()
