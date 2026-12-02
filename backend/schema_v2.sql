ALTER TABLE scrobbles
  ADD COLUMN IF NOT EXISTS duration_ms INTEGER,
  ADD COLUMN IF NOT EXISTS artist_mbid TEXT,
  ADD COLUMN IF NOT EXISTS release_mbid TEXT,
  ADD COLUMN IF NOT EXISTS recording_mbid TEXT;

CREATE INDEX IF NOT EXISTS idx_scrobbles_artist_mbid
  ON scrobbles (artist_mbid);

CREATE INDEX IF NOT EXISTS idx_scrobbles_release_mbid
  ON scrobbles (release_mbid);

CREATE INDEX IF NOT EXISTS idx_scrobbles_recording_mbid
  ON scrobbles (recording_mbid);

CREATE TABLE IF NOT EXISTS artist_profiles (
  artist_name TEXT PRIMARY KEY,
  artist_mbid TEXT,
  country_code TEXT,
  area_name TEXT,
  primary_genre TEXT,
  genres JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS release_metadata (
  release_key TEXT PRIMARY KEY,
  artist_name TEXT NOT NULL,
  release_name TEXT NOT NULL,
  release_mbid TEXT,
  release_group_mbid TEXT,
  release_year INTEGER,
  primary_genre TEXT,
  genres JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS track_metadata (
  track_key TEXT PRIMARY KEY,
  artist_name TEXT NOT NULL,
  track_name TEXT NOT NULL,
  recording_mbid TEXT,
  duration_ms INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_artist_profiles_country
  ON artist_profiles (country_code);

CREATE INDEX IF NOT EXISTS idx_artist_profiles_genre
  ON artist_profiles (primary_genre);

CREATE INDEX IF NOT EXISTS idx_release_metadata_year
  ON release_metadata (release_year);
