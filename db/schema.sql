-- Neecap Music - Phase 1: Foundation & Data Integrity Schema
-- Target: Neon PostgreSQL (Single-User Personal Analytics Studio)
-- Schema Version: 1.0.0

BEGIN;

-- 1. Core Scrobble Events Table
-- Every scrobble is an individual event. Repeated plays at distinct timestamps are preserved.
CREATE TABLE IF NOT EXISTS scrobbles (
    id BIGSERIAL PRIMARY KEY,
    listened_at TIMESTAMPTZ NOT NULL,
    played_date DATE NOT NULL,
    track_name TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    album_name TEXT,
    duration_ms INTEGER,
    recording_mbid TEXT,
    release_mbid TEXT,
    release_group_mbid TEXT,
    artist_mbid TEXT,
    dedup_key TEXT NOT NULL UNIQUE,
    source TEXT NOT NULL DEFAULT 'listenbrainz',
    raw_payload JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade existing scrobbles table safely if migrating from prototype
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS duration_ms INTEGER;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS release_group_mbid TEXT;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS dedup_key TEXT;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'listenbrainz';
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS raw_payload JSONB;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Backfill dedup_key for any legacy rows that do not have one yet
UPDATE scrobbles
SET dedup_key = encode(
    sha256(
        convert_to(
            EXTRACT(EPOCH FROM listened_at)::BIGINT::TEXT || '|' ||
            LOWER(TRIM(artist_name)) || '|' ||
            COALESCE(NULLIF(TRIM(recording_mbid), ''), LOWER(TRIM(track_name))),
            'UTF8'
        )
    ),
    'hex'
)
WHERE dedup_key IS NULL;

ALTER TABLE scrobbles ALTER COLUMN dedup_key SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'scrobbles_dedup_key_unique'
    ) THEN
        ALTER TABLE scrobbles ADD CONSTRAINT scrobbles_dedup_key_unique UNIQUE (dedup_key);
    END IF;
END $$;

-- Performance indexes for SQL-level aggregations (keeps Cloudflare Workers CPU < 10ms)
CREATE INDEX IF NOT EXISTS idx_scrobbles_played_date ON scrobbles (played_date DESC);
CREATE INDEX IF NOT EXISTS idx_scrobbles_listened_at ON scrobbles (listened_at DESC);
CREATE INDEX IF NOT EXISTS idx_scrobbles_artist_name ON scrobbles (LOWER(artist_name));
CREATE INDEX IF NOT EXISTS idx_scrobbles_recording_mbid ON scrobbles (recording_mbid) WHERE recording_mbid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scrobbles_release_mbid ON scrobbles (release_mbid) WHERE release_mbid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scrobbles_artist_mbid ON scrobbles (artist_mbid) WHERE artist_mbid IS NOT NULL;

-- 2. Cached MusicBrainz Artist Profiles
CREATE TABLE IF NOT EXISTS artist_profiles (
    artist_key TEXT PRIMARY KEY,
    artist_mbid TEXT UNIQUE,
    artist_name TEXT NOT NULL,
    country_code TEXT,
    area_name TEXT,
    artist_type TEXT,
    genres JSONB NOT NULL DEFAULT '[]'::jsonb,
    primary_genre TEXT,
    resolution_status TEXT NOT NULL DEFAULT 'pending',
    confidence_score NUMERIC(4, 3) NOT NULL DEFAULT 0.000,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_artist_profiles_name ON artist_profiles (LOWER(artist_name));
CREATE INDEX IF NOT EXISTS idx_artist_profiles_status ON artist_profiles (resolution_status);

-- 3. Cached MusicBrainz Release & Cover Art Archive Metadata
CREATE TABLE IF NOT EXISTS release_metadata (
    release_key TEXT PRIMARY KEY,
    release_mbid TEXT,
    release_group_mbid TEXT,
    album_title TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    release_year INTEGER,
    first_release_date TEXT,
    cover_art_url TEXT,
    cover_art_thumb_250 TEXT,
    cover_art_thumb_500 TEXT,
    cover_art_status TEXT NOT NULL DEFAULT 'pending',
    resolution_status TEXT NOT NULL DEFAULT 'pending',
    confidence_score NUMERIC(4, 3) NOT NULL DEFAULT 0.000,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_release_metadata_mbid ON release_metadata (release_mbid) WHERE release_mbid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_release_metadata_rg_mbid ON release_metadata (release_group_mbid) WHERE release_group_mbid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_release_metadata_album_artist ON release_metadata (LOWER(artist_name), LOWER(album_title));
CREATE INDEX IF NOT EXISTS idx_release_metadata_caa_status ON release_metadata (cover_art_status);

-- 4. Cached MusicBrainz Recording / Track Metadata
CREATE TABLE IF NOT EXISTS track_metadata (
    track_key TEXT PRIMARY KEY,
    recording_mbid TEXT UNIQUE,
    track_name TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    duration_ms INTEGER,
    genres JSONB NOT NULL DEFAULT '[]'::jsonb,
    resolution_status TEXT NOT NULL DEFAULT 'pending',
    confidence_score NUMERIC(4, 3) NOT NULL DEFAULT 0.000,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_track_metadata_name_artist ON track_metadata (LOWER(artist_name), LOWER(track_name));

-- 5. Versioned Workspaces & Visualization Presets
CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    schema_version INTEGER NOT NULL DEFAULT 1,
    config JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chart_presets (
    preset_name TEXT PRIMARY KEY,
    schema_version INTEGER NOT NULL DEFAULT 1,
    config JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE chart_presets ADD COLUMN IF NOT EXISTS schema_version INTEGER NOT NULL DEFAULT 1;

-- 6. Ingestion & Data Integrity Audit Logs
CREATE TABLE IF NOT EXISTS sync_logs (
    id BIGSERIAL PRIMARY KEY,
    source TEXT NOT NULL DEFAULT 'listenbrainz',
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    fetched_count INTEGER NOT NULL DEFAULT 0,
    inserted_count INTEGER NOT NULL DEFAULT 0,
    updated_count INTEGER NOT NULL DEFAULT 0,
    enriched_artists INTEGER NOT NULL DEFAULT 0,
    enriched_releases INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'running',
    notes TEXT
);

COMMIT;
