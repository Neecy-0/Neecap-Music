#!/usr/bin/env python3
"""
Neecap Music - Phase 1 Ingestion, Deduplication & Metadata Enrichment Pipeline
- Pulls scrobble history from ListenBrainz (incremental or full backfill)
- Enforces event-level deterministic deduplication (preserves valid repeat plays)
- Resolves MusicBrainz artist, recording, and release metadata with confidence scoring
- Fetches and caches Cover Art Archive URLs (release MBID -> release-group MBID fallback)
"""

import argparse
import hashlib
import json
import os
import re
import sys
import time
from datetime import datetime, timezone, timedelta
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple

import psycopg2
from psycopg2.extras import Json, execute_values
import requests

LISTENBRAINZ_API = "https://api.listenbrainz.org/1"
MUSICBRAINZ_API = "https://musicbrainz.org/ws/2"
COVERART_API = "https://coverartarchive.org"

USER_AGENT = "NeecapMusic/1.0 (Personal Music Analytics Studio; contact: local-admin)"
LOCAL_TZ = timezone(timedelta(hours=8))  # Asia/Makassar (WITA, UTC+8)

UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)


def is_valid_mbid(value: Optional[str]) -> bool:
    if not value or not isinstance(value, str):
        return False
    return bool(UUID_RE.match(value.strip()))


def normalize_text(value: Optional[str]) -> str:
    if not value:
        return ""
    return re.sub(r"\s+", " ", value.strip().lower())


def string_similarity(a: str, b: str) -> float:
    na, nb = normalize_text(a), normalize_text(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    return round(SequenceMatcher(None, na, nb).ratio(), 3)


def compute_dedup_key(
    unix_ts: int,
    artist_name: str,
    track_name: str,
    recording_mbid: Optional[str] = None,
) -> str:
    """
    Deterministic event-level identifier:
    - Same track played twice at different seconds produces two distinct keys (both kept).
    - Re-fetching the exact same event produces the identical key (idempotent upsert).
    """
    entity_token = (
        recording_mbid.strip().lower()
        if is_valid_mbid(recording_mbid)
        else normalize_text(track_name)
    )
    raw = f"{int(unix_ts)}|{normalize_text(artist_name)}|{entity_token}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class RateLimitedClient:
    def __init__(self, min_interval: float = 1.15):
        self.min_interval = min_interval
        self.last_call = 0.0
        self.session = requests.Session()
        self.session.headers.update(
            {
                "User-Agent": USER_AGENT,
                "Accept": "application/json",
            }
        )

    def get(
        self,
        url: str,
        params: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
        allow_404: bool = False,
        max_retries: int = 4,
    ) -> Optional[requests.Response]:
        for attempt in range(max_retries):
            elapsed = time.monotonic() - self.last_call
            if elapsed < self.min_interval:
                time.sleep(self.min_interval - elapsed)

            self.last_call = time.monotonic()
            try:
                resp = self.session.get(url, params=params, headers=headers, timeout=20)
            except requests.RequestException as exc:
                wait = 2 ** attempt
                print(f"[WARN] Network error on {url}: {exc}. Retrying in {wait}s...")
                time.sleep(wait)
                continue

            if resp.status_code == 200:
                return resp

            if allow_404 and resp.status_code == 404:
                return None

            if resp.status_code in (429, 502, 503, 504):
                reset_in = resp.headers.get("X-RateLimit-Reset-In")
                wait = float(reset_in) + 0.5 if reset_in else float(2 ** (attempt + 1))
                print(f"[RATE-LIMIT] HTTP {resp.status_code} on {url}. Sleeping {wait:.1f}s...")
                time.sleep(min(wait, 30.0))
                continue

            print(f"[WARN] Unexpected HTTP {resp.status_code} for {url}: {resp.text[:160]}")
            return None

        return None


def parse_listen_item(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    listened_at_ts = item.get("listened_at")
    if listened_at_ts is None:
        return None

    try:
        unix_ts = int(listened_at_ts)
    except (TypeError, ValueError):
        return None

    if unix_ts <= 0:
        return None

    track_meta = item.get("track_metadata") or {}
    additional = track_meta.get("additional_info") or {}
    mbid_mapping = track_meta.get("mbid_mapping") or {}

    track_name = (track_meta.get("track_name") or "").strip()
    artist_name = (track_meta.get("artist_name") or "").strip()
    album_name = (track_meta.get("release_name") or "").strip() or None

    if not track_name or not artist_name:
        return None

    raw_rec_mbid = mbid_mapping.get("recording_mbid") or additional.get("recording_mbid")
    raw_rel_mbid = mbid_mapping.get("release_mbid") or additional.get("release_mbid")
    raw_rg_mbid = mbid_mapping.get("release_group_mbid") or additional.get("release_group_mbid")

    artist_mbids = mbid_mapping.get("artist_mbids") or additional.get("artist_mbids") or []
    raw_art_mbid = artist_mbids[0] if isinstance(artist_mbids, list) and artist_mbids else additional.get("artist_mbid")

    recording_mbid = raw_rec_mbid.strip() if is_valid_mbid(raw_rec_mbid) else None
    release_mbid = raw_rel_mbid.strip() if is_valid_mbid(raw_rel_mbid) else None
    release_group_mbid = raw_rg_mbid.strip() if is_valid_mbid(raw_rg_mbid) else None
    artist_mbid = raw_art_mbid.strip() if is_valid_mbid(raw_art_mbid) else None

    duration_ms = additional.get("duration_ms")
    if duration_ms is None and additional.get("duration") is not None:
        try:
            duration_ms = int(float(additional["duration"]) * 1000)
        except (TypeError, ValueError):
            duration_ms = None
    elif duration_ms is not None:
        try:
            duration_ms = int(duration_ms)
        except (TypeError, ValueError):
            duration_ms = None

    if duration_ms is not None and (duration_ms <= 0 or duration_ms > 36000000):
        duration_ms = None

    dt_utc = datetime.fromtimestamp(unix_ts, tz=timezone.utc)
    played_date = dt_utc.astimezone(LOCAL_TZ).date()

    dedup_key = compute_dedup_key(unix_ts, artist_name, track_name, recording_mbid)

    return {
        "listened_at": dt_utc,
        "played_date": played_date,
        "track_name": track_name,
        "artist_name": artist_name,
        "album_name": album_name,
        "duration_ms": duration_ms,
        "recording_mbid": recording_mbid,
        "release_mbid": release_mbid,
        "release_group_mbid": release_group_mbid,
        "artist_mbid": artist_mbid,
        "dedup_key": dedup_key,
        "raw_payload": item,
    }


def fetch_listenbrainz_scrobbles(
    client: RateLimitedClient,
    username: str,
    token: Optional[str] = None,
    min_ts: Optional[int] = None,
    max_pages: int = 50,
) -> List[Dict[str, Any]]:
    headers = {"Authorization": f"Token {token}"} if token else None
    url = f"{LISTENBRAINZ_API}/user/{username}/listens"

    collected: List[Dict[str, Any]] = []
    cursor_max_ts: Optional[int] = None

    for page in range(1, max_pages + 1):
        params: Dict[str, Any] = {"count": 100}
        if cursor_max_ts is not None:
            params["max_ts"] = cursor_max_ts

        resp = client.get(url, params=params, headers=headers)
        if not resp:
            break

        payload = resp.json().get("payload") or {}
        listens = payload.get("listens") or []
        if not listens:
            break

        oldest_in_batch = None
        reached_min_ts = False

        for item in listens:
            ts = item.get("listened_at")
            if isinstance(ts, int):
                if oldest_in_batch is None or ts < oldest_in_batch:
                    oldest_in_batch = ts
                if min_ts is not None and ts <= min_ts:
                    reached_min_ts = True
                    continue

            parsed = parse_listen_item(item)
            if parsed:
                collected.append(parsed)

        print(f"[LB] Page {page}: fetched {len(listens)} raw items, valid total={len(collected)}")

        if reached_min_ts or len(listens) < 100 or oldest_in_batch is None:
            break

        cursor_max_ts = oldest_in_batch

    return collected


def upsert_scrobbles(conn, rows: List[Dict[str, Any]]) -> Tuple[int, int]:
    if not rows:
        return 0, 0

    # Deduplicate within the fetched batch itself by dedup_key
    unique_map: Dict[str, Dict[str, Any]] = {}
    for r in rows:
        unique_map[r["dedup_key"]] = r
    deduped_rows = list(unique_map.values())

    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*) FROM scrobbles;")
        before_count = cur.fetchone()[0]

        sql = """
            INSERT INTO scrobbles (
                listened_at, played_date, track_name, artist_name, album_name,
                duration_ms, recording_mbid, release_mbid, release_group_mbid,
                artist_mbid, dedup_key, source, raw_payload, updated_at
            )
            VALUES %s
            ON CONFLICT (dedup_key) DO UPDATE SET
                album_name = COALESCE(EXCLUDED.album_name, scrobbles.album_name),
                duration_ms = COALESCE(EXCLUDED.duration_ms, scrobbles.duration_ms),
                recording_mbid = COALESCE(EXCLUDED.recording_mbid, scrobbles.recording_mbid),
                release_mbid = COALESCE(EXCLUDED.release_mbid, scrobbles.release_mbid),
                release_group_mbid = COALESCE(EXCLUDED.release_group_mbid, scrobbles.release_group_mbid),
                artist_mbid = COALESCE(EXCLUDED.artist_mbid, scrobbles.artist_mbid),
                updated_at = NOW();
        """
        values = [
            (
                r["listened_at"],
                r["played_date"],
                r["track_name"],
                r["artist_name"],
                r["album_name"],
                r["duration_ms"],
                r["recording_mbid"],
                r["release_mbid"],
                r["release_group_mbid"],
                r["artist_mbid"],
                r["dedup_key"],
                "listenbrainz",
                Json(r["raw_payload"]),
                datetime.now(timezone.utc),
            )
            for r in deduped_rows
        ]
        execute_values(cur, sql, values, page_size=250)

        cur.execute("SELECT COUNT(*) FROM scrobbles;")
        after_count = cur.fetchone()[0]

    conn.commit()
    inserted = max(0, after_count - before_count)
    updated = max(0, len(deduped_rows) - inserted)
    return inserted, updated


def extract_top_genres(tags: List[Dict[str, Any]], limit: int = 6) -> List[str]:
    if not tags:
        return []
    sorted_tags = sorted(tags, key=lambda t: int(t.get("count", 0)), reverse=True)
    cleaned: List[str] = []
    for t in sorted_tags:
        name = (t.get("name") or "").strip().lower()
        if name and name not in cleaned:
            cleaned.append(name)
        if len(cleaned) >= limit:
            break
    return cleaned


def resolve_artist_metadata(
    conn,
    mb_client: RateLimitedClient,
    batch_limit: int = 35,
) -> int:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT DISTINCT ON (LOWER(s.artist_name))
                s.artist_name,
                s.artist_mbid
            FROM scrobbles s
            LEFT JOIN artist_profiles ap
                ON (s.artist_mbid IS NOT NULL AND ap.artist_mbid = s.artist_mbid)
                OR LOWER(ap.artist_name) = LOWER(s.artist_name)
            WHERE ap.artist_key IS NULL
               OR ap.resolution_status = 'pending'
            LIMIT %s;
            """,
            (batch_limit,),
        )
        candidates = cur.fetchall()

    enriched = 0
    for artist_name, artist_mbid in candidates:
        resolved_mbid = artist_mbid if is_valid_mbid(artist_mbid) else None
        country_code = None
        area_name = None
        artist_type = None
        genres: List[str] = []
        status = "not_found"
        confidence = 0.0

        if resolved_mbid:
            resp = mb_client.get(
                f"{MUSICBRAINZ_API}/artist/{resolved_mbid}",
                params={"fmt": "json", "inc": "tags+genres"},
                allow_404=True,
            )
            if resp:
                data = resp.json()
                country_code = data.get("country")
                area = data.get("area") or {}
                area_name = area.get("name")
                artist_type = data.get("type")
                raw_tags = (data.get("genres") or []) + (data.get("tags") or [])
                genres = extract_top_genres(raw_tags)
                status = "resolved"
                confidence = 1.000
        else:
            resp = mb_client.get(
                f"{MUSICBRAINZ_API}/artist",
                params={"query": f'artist:"{artist_name}"', "fmt": "json", "limit": 3},
            )
            if resp:
                artists = resp.json().get("artists") or []
                if artists:
                    top = artists[0]
                    sim = string_similarity(artist_name, top.get("name", ""))
                    mb_score = float(top.get("score", 0)) / 100.0
                    confidence = round((sim * 0.7) + (mb_score * 0.3), 3)
                    if confidence >= 0.85 and is_valid_mbid(top.get("id")):
                        resolved_mbid = top["id"]
                        country_code = top.get("country")
                        area_name = (top.get("area") or {}).get("name")
                        artist_type = top.get("type")
                        genres = extract_top_genres(top.get("tags") or [])
                        status = "resolved"
                    elif confidence >= 0.65:
                        status = "ambiguous"

        artist_key = (
            f"mbid:{resolved_mbid}"
            if resolved_mbid
            else f"name:{normalize_text(artist_name)}"
        )
        primary_genre = genres[0] if genres else None

        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO artist_profiles (
                    artist_key, artist_mbid, artist_name, country_code, area_name,
                    artist_type, genres, primary_genre, resolution_status,
                    confidence_score, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW())
                ON CONFLICT (artist_key) DO UPDATE SET
                    artist_mbid = COALESCE(EXCLUDED.artist_mbid, artist_profiles.artist_mbid),
                    country_code = COALESCE(EXCLUDED.country_code, artist_profiles.country_code),
                    area_name = COALESCE(EXCLUDED.area_name, artist_profiles.area_name),
                    artist_type = COALESCE(EXCLUDED.artist_type, artist_profiles.artist_type),
                    genres = CASE WHEN jsonb_array_length(EXCLUDED.genres) > 0 THEN EXCLUDED.genres ELSE artist_profiles.genres END,
                    primary_genre = COALESCE(EXCLUDED.primary_genre, artist_profiles.primary_genre),
                    resolution_status = EXCLUDED.resolution_status,
                    confidence_score = GREATEST(EXCLUDED.confidence_score, artist_profiles.confidence_score),
                    updated_at = NOW();
                """,
                (
                    artist_key,
                    resolved_mbid,
                    artist_name,
                    country_code,
                    area_name,
                    artist_type,
                    Json(genres),
                    primary_genre,
                    status,
                    confidence,
                ),
            )
            if resolved_mbid and not artist_mbid:
                cur.execute(
                    """
                    UPDATE scrobbles
                    SET artist_mbid = %s, updated_at = NOW()
                    WHERE artist_mbid IS NULL AND LOWER(artist_name) = LOWER(%s);
                    """,
                    (resolved_mbid, artist_name),
                )
        conn.commit()
        enriched += 1

    return enriched


def fetch_caa_images(
    caa_client: RateLimitedClient,
    release_mbid: Optional[str],
    release_group_mbid: Optional[str],
) -> Tuple[Optional[str], Optional[str], Optional[str], str]:
    """
    Cover Art Archive resolution order (Section 6.4):
    1. Try release MBID endpoint
    2. Fallback to release-group MBID endpoint
    """
    if is_valid_mbid(release_mbid):
        resp = caa_client.get(
            f"{COVERART_API}/release/{release_mbid}",
            allow_404=True,
        )
        if resp:
            images = resp.json().get("images") or []
            front = next((img for img in images if img.get("front")), images[0] if images else None)
            if front:
                thumbs = front.get("thumbnails") or {}
                url_orig = front.get("image")
                t250 = thumbs.get("250") or thumbs.get("small") or url_orig
                t500 = thumbs.get("500") or thumbs.get("large") or url_orig
                return url_orig, t250, t500, "found_release"

    if is_valid_mbid(release_group_mbid):
        resp = caa_client.get(
            f"{COVERART_API}/release-group/{release_group_mbid}",
            allow_404=True,
        )
        if resp:
            images = resp.json().get("images") or []
            front = next((img for img in images if img.get("front")), images[0] if images else None)
            if front:
                thumbs = front.get("thumbnails") or {}
                url_orig = front.get("image")
                t250 = thumbs.get("250") or thumbs.get("small") or url_orig
                t500 = thumbs.get("500") or thumbs.get("large") or url_orig
                return url_orig, t250, t500, "found_release_group"

    return None, None, None, "not_found"


def resolve_release_and_artwork(
    conn,
    mb_client: RateLimitedClient,
    caa_client: RateLimitedClient,
    batch_limit: int = 35,
) -> int:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT DISTINCT ON (COALESCE(NULLIF(s.release_mbid, ''), LOWER(s.artist_name) || '::' || LOWER(s.album_name)))
                s.artist_name,
                s.album_name,
                s.release_mbid,
                s.release_group_mbid
            FROM scrobbles s
            LEFT JOIN release_metadata rm
                ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
                OR (LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
            WHERE s.album_name IS NOT NULL
              AND TRIM(s.album_name) <> ''
              AND (rm.release_key IS NULL OR rm.cover_art_status = 'pending')
            LIMIT %s;
            """,
            (batch_limit,),
        )
        candidates = cur.fetchall()

    enriched = 0
    for artist_name, album_name, release_mbid, release_group_mbid in candidates:
        rel_mbid = release_mbid if is_valid_mbid(release_mbid) else None
        rg_mbid = release_group_mbid if is_valid_mbid(release_group_mbid) else None
        first_release_date = None
        release_year = None
        status = "not_found"
        confidence = 0.0

        if rel_mbid:
            resp = mb_client.get(
                f"{MUSICBRAINZ_API}/release/{rel_mbid}",
                params={"fmt": "json", "inc": "release-groups"},
                allow_404=True,
            )
            if resp:
                data = resp.json()
                rg = data.get("release-group") or {}
                if not rg_mbid and is_valid_mbid(rg.get("id")):
                    rg_mbid = rg["id"]
                first_release_date = rg.get("first-release-date") or data.get("date")
                status = "resolved"
                confidence = 1.000
        else:
            query = f'release:"{album_name}" AND artist:"{artist_name}"'
            resp = mb_client.get(
                f"{MUSICBRAINZ_API}/release",
                params={"query": query, "fmt": "json", "limit": 3},
            )
            if resp:
                releases = resp.json().get("releases") or []
                if releases:
                    top = releases[0]
                    sim = string_similarity(album_name, top.get("title", ""))
                    mb_score = float(top.get("score", 0)) / 100.0
                    confidence = round((sim * 0.7) + (mb_score * 0.3), 3)
                    if confidence >= 0.82 and is_valid_mbid(top.get("id")):
                        rel_mbid = top["id"]
                        rg = top.get("release-group") or {}
                        if not rg_mbid and is_valid_mbid(rg.get("id")):
                            rg_mbid = rg["id"]
                        first_release_date = rg.get("first-release-date") or top.get("date")
                        status = "resolved"
                    elif confidence >= 0.65:
                        status = "ambiguous"

        if first_release_date and len(first_release_date) >= 4 and first_release_date[:4].isdigit():
            release_year = int(first_release_date[:4])

        cover_orig, cover_250, cover_500, caa_status = fetch_caa_images(
            caa_client, rel_mbid, rg_mbid
        )

        release_key = (
            f"mbid:{rel_mbid}"
            if rel_mbid
            else f"album:{normalize_text(artist_name)}::{normalize_text(album_name)}"
        )

        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO release_metadata (
                    release_key, release_mbid, release_group_mbid, album_title,
                    artist_name, release_year, first_release_date,
                    cover_art_url, cover_art_thumb_250, cover_art_thumb_500,
                    cover_art_status, resolution_status, confidence_score, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW())
                ON CONFLICT (release_key) DO UPDATE SET
                    release_mbid = COALESCE(EXCLUDED.release_mbid, release_metadata.release_mbid),
                    release_group_mbid = COALESCE(EXCLUDED.release_group_mbid, release_metadata.release_group_mbid),
                    release_year = COALESCE(EXCLUDED.release_year, release_metadata.release_year),
                    first_release_date = COALESCE(EXCLUDED.first_release_date, release_metadata.first_release_date),
                    cover_art_url = COALESCE(EXCLUDED.cover_art_url, release_metadata.cover_art_url),
                    cover_art_thumb_250 = COALESCE(EXCLUDED.cover_art_thumb_250, release_metadata.cover_art_thumb_250),
                    cover_art_thumb_500 = COALESCE(EXCLUDED.cover_art_thumb_500, release_metadata.cover_art_thumb_500),
                    cover_art_status = EXCLUDED.cover_art_status,
                    resolution_status = EXCLUDED.resolution_status,
                    confidence_score = GREATEST(EXCLUDED.confidence_score, release_metadata.confidence_score),
                    updated_at = NOW();
                """,
                (
                    release_key,
                    rel_mbid,
                    rg_mbid,
                    album_name,
                    artist_name,
                    release_year,
                    first_release_date,
                    cover_orig,
                    cover_250,
                    cover_500,
                    caa_status,
                    status,
                    confidence,
                ),
            )
            if rel_mbid and not release_mbid:
                cur.execute(
                    """
                    UPDATE scrobbles
                    SET release_mbid = %s,
                        release_group_mbid = COALESCE(%s, release_group_mbid),
                        updated_at = NOW()
                    WHERE release_mbid IS NULL
                      AND LOWER(artist_name) = LOWER(%s)
                      AND LOWER(album_name) = LOWER(%s);
                    """,
                    (rel_mbid, rg_mbid, artist_name, album_name),
                )
        conn.commit()
        enriched += 1

    return enriched


def main() -> None:
    parser = argparse.ArgumentParser(description="Neecap Music ListenBrainz & Cover Art Sync")
    parser.add_argument("--full-backfill", action="store_true", help="Fetch entire history ignoring min_ts")
    parser.add_argument("--max-pages", type=int, default=50, help="Max ListenBrainz pages (100 items/page)")
    parser.add_argument("--enrich-batch", type=int, default=40, help="Max uncached artists/releases per run")
    args = parser.parse_args()

    db_url = os.environ.get("DATABASE_URL")
    lb_user = os.environ.get("LISTENBRAINZ_USERNAME")
    lb_token = os.environ.get("LISTENBRAINZ_TOKEN")

    if not db_url or not lb_user:
        print("[ERROR] DATABASE_URL and LISTENBRAINZ_USERNAME environment variables are required.")
        sys.exit(1)

    conn = psycopg2.connect(db_url)

    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO sync_logs (source, status) VALUES ('listenbrainz', 'running') RETURNING id;"
        )
        log_id = cur.fetchone()[0]
    conn.commit()

    lb_client = RateLimitedClient(min_interval=0.6)
    mb_client = RateLimitedClient(min_interval=1.15)
    caa_client = RateLimitedClient(min_interval=0.5)

    try:
        min_ts: Optional[int] = None
        if not args.full_backfill:
            with conn.cursor() as cur:
                cur.execute("SELECT EXTRACT(EPOCH FROM MAX(listened_at))::BIGINT FROM scrobbles;")
                latest = cur.fetchone()[0]
                if latest:
                    # 10-minute safety overlap; dedup_key prevents duplicate insertion
                    min_ts = int(latest) - 600

        print(f"[START] Syncing ListenBrainz user='{lb_user}' (min_ts={min_ts}, full={args.full_backfill})")
        scrobbles = fetch_listenbrainz_scrobbles(
            lb_client,
            username=lb_user,
            token=lb_token,
            min_ts=min_ts,
            max_pages=args.max_pages,
        )

        inserted, updated = upsert_scrobbles(conn, scrobbles)
        print(f"[DB] Upserted {len(scrobbles)} events -> inserted={inserted}, updated={updated}")

        enriched_artists = resolve_artist_metadata(conn, mb_client, batch_limit=args.enrich_batch)
        enriched_releases = resolve_release_and_artwork(
            conn, mb_client, caa_client, batch_limit=args.enrich_batch
        )
        print(f"[ENRICH] Artists processed={enriched_artists}, Releases/CAA processed={enriched_releases}")

        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE sync_logs
                SET finished_at = NOW(),
                    fetched_count = %s,
                    inserted_count = %s,
                    updated_count = %s,
                    enriched_artists = %s,
                    enriched_releases = %s,
                    status = 'success',
                    notes = %s
                WHERE id = %s;
                """,
                (
                    len(scrobbles),
                    inserted,
                    updated,
                    enriched_artists,
                    enriched_releases,
                    f"full_backfill={args.full_backfill}",
                    log_id,
                ),
            )
        conn.commit()
    except Exception as exc:
        conn.rollback()
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE sync_logs
                SET finished_at = NOW(), status = 'failed', notes = %s
                WHERE id = %s;
                """,
                (str(exc)[:500], log_id),
            )
        conn.commit()
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    main()
