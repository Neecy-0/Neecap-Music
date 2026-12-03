-- Neecap Music - Phase 1: Idempotent Migration & Data Integrity Schema
-- Target: Neon PostgreSQL (Safe upgrade over existing prototype tables)
-- Note: Executed without outer BEGIN/COMMIT so each migration step commits safely.

-- 1. Core Scrobble Events Table
CREATE TABLE IF NOT EXISTS scrobbles (
    id BIGSERIAL PRIMARY KEY,
    listened_at TIMESTAMPTZ NOT NULL,
    played_date DATE,
    track_name TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    album_name TEXT,
    duration_ms INTEGER,
    recording_mbid TEXT,
    release_mbid TEXT,
    release_group_mbid TEXT,
    artist_mbid TEXT,
    dedup_key TEXT,
    source TEXT NOT NULL DEFAULT 'listenbrainz',
    raw_payload JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS played_date DATE;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS album_name TEXT;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS duration_ms INTEGER;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS recording_mbid TEXT;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS release_mbid TEXT;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS release_group_mbid TEXT;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS artist_mbid TEXT;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS dedup_key TEXT;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'listenbrainz';
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS raw_payload JSONB;
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE scrobbles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Backfill played_date in Asia/Makassar (UTC+8) for any legacy rows
UPDATE scrobbles
SET played_date = (listened_at AT TIME ZONE 'Asia/Makassar')::DATE
WHERE played_date IS NULL AND listened_at IS NOT NULL;

-- Backfill deterministic SHA-256 dedup_key for legacy rows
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

-- Remove exact legacy duplicates before enforcing UNIQUE constraint
DELETE FROM scrobbles a
USING scrobbles b
WHERE a.id > b.id
  AND a.dedup_key IS NOT NULL
  AND a.dedup_key = b.dedup_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_scrobbles_dedup_key_unique ON scrobbles (dedup_key);
CREATE INDEX IF NOT EXISTS idx_scrobbles_played_date ON scrobbles (played_date DESC);
CREATE INDEX IF NOT EXISTS idx_scrobbles_listened_at ON scrobbles (listened_at DESC);
CREATE INDEX IF NOT EXISTS idx_scrobbles_artist_name ON scrobbles (LOWER(artist_name));
CREATE INDEX IF NOT EXISTS idx_scrobbles_recording_mbid ON scrobbles (recording_mbid) WHERE recording_mbid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scrobbles_release_mbid ON scrobbles (release_mbid) WHERE release_mbid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scrobbles_artist_mbid ON scrobbles (artist_mbid) WHERE artist_mbid IS NOT NULL;

-- 2. Cached MusicBrainz Artist Profiles
CREATE TABLE IF NOT EXISTS artist_profiles (
    artist_key TEXT PRIMARY KEY,
    artist_mbid TEXT,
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

ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS artist_key TEXT;
ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS artist_mbid TEXT;
ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS country_code TEXT;
ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS area_name TEXT;
ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS artist_type TEXT;
ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS genres JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS primary_genre TEXT;
ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS resolution_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS confidence_score NUMERIC(4, 3) NOT NULL DEFAULT 0.000;
ALTER TABLE artist_profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE artist_profiles
SET artist_key = COALESCE(
    NULLIF('mbid:' || TRIM(artist_mbid), 'mbid:'),
    'name:' || LOWER(TRIM(artist_name))
)
WHERE artist_key IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_artist_profiles_key_unique ON artist_profiles (artist_key);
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

ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS release_key TEXT;
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS release_mbid TEXT;
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS release_group_mbid TEXT;
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS release_year INTEGER;
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS first_release_date TEXT;
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS cover_art_url TEXT;
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS cover_art_thumb_250 TEXT;
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS cover_art_thumb_500 TEXT;
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS cover_art_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS resolution_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS confidence_score NUMERIC(4, 3) NOT NULL DEFAULT 0.000;
ALTER TABLE release_metadata ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE release_metadata
SET release_key = COALESCE(
    NULLIF('mbid:' || TRIM(release_mbid), 'mbid:'),
    'album:' || LOWER(TRIM(artist_name)) || '::' || LOWER(TRIM(album_title))
)
WHERE release_key IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_release_metadata_key_unique ON release_metadata (release_key);
CREATE INDEX IF NOT EXISTS idx_release_metadata_mbid ON release_metadata (release_mbid) WHERE release_mbid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_release_metadata_rg_mbid ON release_metadata (release_group_mbid) WHERE release_group_mbid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_release_metadata_album_artist ON release_metadata (LOWER(artist_name), LOWER(album_title));
CREATE INDEX IF NOT EXISTS idx_release_metadata_caa_status ON release_metadata (cover_art_status);

-- 4. Cached MusicBrainz Recording / Track Metadata
CREATE TABLE IF NOT EXISTS track_metadata (
    track_key TEXT PRIMARY KEY,
    recording_mbid TEXT,
    track_name TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    duration_ms INTEGER,
    genres JSONB NOT NULL DEFAULT '[]'::jsonb,
    resolution_status TEXT NOT NULL DEFAULT 'pending',
    confidence_score NUMERIC(4, 3) NOT NULL DEFAULT 0.000,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE track_metadata ADD COLUMN IF NOT EXISTS track_key TEXT;
ALTER TABLE track_metadata ADD COLUMN IF NOT EXISTS recording_mbid TEXT;
ALTER TABLE track_metadata ADD COLUMN IF NOT EXISTS duration_ms INTEGER;
ALTER TABLE track_metadata ADD COLUMN IF NOT EXISTS genres JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE track_metadata ADD COLUMN IF NOT EXISTS resolution_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE track_metadata ADD COLUMN IF NOT EXISTS confidence_score NUMERIC(4, 3) NOT NULL DEFAULT 0.000;
ALTER TABLE track_metadata ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS idx_track_metadata_key_unique ON track_metadata (track_key);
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

ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS schema_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS chart_presets (
    preset_name TEXT PRIMARY KEY,
    schema_version INTEGER NOT NULL DEFAULT 1,
    config JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE chart_presets ADD COLUMN IF NOT EXISTS schema_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE chart_presets ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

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

ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'listenbrainz';
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS fetched_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS inserted_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS updated_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS enriched_artists INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS enriched_releases INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'running';
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS notes TEXT;
