CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS scrobbles (
    id BIGSERIAL PRIMARY KEY,
    artist TEXT NOT NULL,
    track TEXT NOT NULL,
    album TEXT,
    played_at TIMESTAMPTZ NOT NULL,
    played_date DATE NOT NULL,
    timestamp_unix BIGINT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scrobbles_timestamp_unix ON scrobbles (timestamp_unix DESC);
CREATE INDEX IF NOT EXISTS idx_scrobbles_played_date ON scrobbles (played_date);
CREATE INDEX IF NOT EXISTS idx_scrobbles_artist ON scrobbles (artist);

CREATE TABLE IF NOT EXISTS chart_presets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    config JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_logs (
    id BIGSERIAL PRIMARY KEY,
    run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    fetched_count INTEGER NOT NULL DEFAULT 0,
    inserted_count INTEGER NOT NULL DEFAULT 0,
    deduped_count INTEGER NOT NULL DEFAULT 0,
    last_timestamp_unix BIGINT,
    status TEXT NOT NULL,
    message TEXT
);

