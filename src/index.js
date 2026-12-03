import { neon } from "@neondatabase/serverless";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Admin-Pin"
};

const ALLOWED_ARTWORK_HOSTS = new Set([
  "coverartarchive.org",
  "archive.org"
]);

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

function safeError(publicMessage, status = 500, internalErr = null) {
  if (internalErr) {
    console.error("[NeecapEdgeError]", internalErr);
  }
  return jsonResponse({ error: publicMessage }, status);
}

function isAuthorizedAdmin(request, env) {
  const configuredPin = (env.ADMIN_PIN || "").trim();
  if (!configuredPin) return false;
  const providedPin = (request.headers.get("X-Admin-Pin") || "").trim();
  return providedPin.length > 0 && providedPin === configuredPin;
}

function isAllowedArtworkUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    for (const allowed of ALLOWED_ARTWORK_HOSTS) {
      if (host === allowed || host.endsWith(`.${allowed}`)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

async function handleHealthAndOverview(sql) {
  const [overview] = await sql`
    SELECT
      COUNT(*)::INT AS total_scrobbles,
      COUNT(DISTINCT LOWER(artist_name))::INT AS total_artists,
      COUNT(DISTINCT LOWER(NULLIF(TRIM(album_name), '')))::INT AS total_albums,
      COUNT(DISTINCT LOWER(track_name))::INT AS total_tracks,
      MIN(played_date)::TEXT AS earliest_scrobble,
      MAX(played_date)::TEXT AS latest_scrobble,
      COUNT(DISTINCT played_date)::INT AS active_days,
      COUNT(*) FILTER (WHERE recording_mbid IS NOT NULL)::INT AS with_recording_mbid,
      COUNT(*) FILTER (WHERE artist_mbid IS NOT NULL)::INT AS with_artist_mbid,
      COUNT(*) FILTER (WHERE release_mbid IS NOT NULL)::INT AS with_release_mbid
    FROM scrobbles;
  `;

  const [artStats] = await sql`
    SELECT
      COUNT(*)::INT AS total_releases,
      COUNT(*) FILTER (WHERE cover_art_url IS NOT NULL)::INT AS releases_with_artwork
    FROM release_metadata;
  `;

  const [lastSync] = await sql`
    SELECT id, source, started_at, finished_at, fetched_count, inserted_count, status
    FROM sync_logs
    ORDER BY id DESC
    LIMIT 1;
  `;

  return jsonResponse({
    status: "ok",
    overview,
    artwork: artStats || { total_releases: 0, releases_with_artwork: 0 },
    last_sync: lastSync || null
  });
}

async function handleDashboardSummary(sql, url) {
  // Default: Last 7 calendar days in Asia/Makassar (WITA, UTC+8) including today
  const endParam = url.searchParams.get("end");
  const nowWita = new Date(Date.now() + 8 * 3600 * 1000);
  const endDate = endParam || nowWita.toISOString().slice(0, 10);
  const endObj = new Date(`${endDate}T00:00:00Z`);
  const startObj = new Date(endObj.getTime() - 6 * 86400000);
  const startDate = startObj.toISOString().slice(0, 10);

  const [summary] = await sql`
    SELECT
      COUNT(*)::INT AS total_plays,
      COUNT(DISTINCT LOWER(artist_name))::INT AS unique_artists,
      COUNT(DISTINCT LOWER(track_name))::INT AS unique_tracks,
      COUNT(DISTINCT LOWER(NULLIF(TRIM(album_name), '')))::INT AS unique_albums,
      COUNT(DISTINCT played_date)::INT AS listening_days,
      COALESCE(SUM(duration_ms), 0)::BIGINT AS total_duration_ms,
      COUNT(*) FILTER (WHERE duration_ms IS NOT NULL)::INT AS tracks_with_duration
    FROM scrobbles
    WHERE played_date BETWEEN ${startDate}::DATE AND ${endDate}::DATE;
  `;

  const dailyActivity = await sql`
    SELECT
      d.day::DATE::TEXT AS date,
      COALESCE(COUNT(s.id), 0)::INT AS plays,
      COALESCE(SUM(s.duration_ms), 0)::BIGINT AS duration_ms
    FROM generate_series(${startDate}::DATE, ${endDate}::DATE, '1 day'::INTERVAL) AS d(day)
    LEFT JOIN scrobbles s ON s.played_date = d.day::DATE
    GROUP BY d.day
    ORDER BY d.day ASC;
  `;

  const topArtists = await sql`
    SELECT
      MIN(s.artist_name) AS artist_name,
      COUNT(*)::INT AS plays,
      COALESCE(SUM(s.duration_ms), 0)::BIGINT AS duration_ms,
      MAX(ap.primary_genre) AS primary_genre,
      MAX(ap.country_code) AS country_code
    FROM scrobbles s
    LEFT JOIN artist_profiles ap
      ON (s.artist_mbid IS NOT NULL AND ap.artist_mbid = s.artist_mbid)
      OR LOWER(ap.artist_name) = LOWER(s.artist_name)
    WHERE s.played_date BETWEEN ${startDate}::DATE AND ${endDate}::DATE
    GROUP BY LOWER(s.artist_name)
    ORDER BY plays DESC, artist_name ASC
    LIMIT 10;
  `;

  const topAlbums = await sql`
    SELECT
      MIN(s.album_name) AS album_name,
      MIN(s.artist_name) AS artist_name,
      COUNT(*)::INT AS plays,
      MAX(rm.cover_art_thumb_500) AS cover_art_url,
      MAX(rm.release_year) AS release_year
    FROM scrobbles s
    LEFT JOIN release_metadata rm
      ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
      OR (LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
    WHERE s.played_date BETWEEN ${startDate}::DATE AND ${endDate}::DATE
      AND s.album_name IS NOT NULL
      AND TRIM(s.album_name) <> ''
    GROUP BY LOWER(s.artist_name), LOWER(s.album_name)
    ORDER BY plays DESC
    LIMIT 10;
  `;

  const topTracks = await sql`
    SELECT
      MIN(s.track_name) AS track_name,
      MIN(s.artist_name) AS artist_name,
      MIN(s.album_name) AS album_name,
      COUNT(*)::INT AS plays,
      MAX(rm.cover_art_thumb_250) AS cover_art_url
    FROM scrobbles s
    LEFT JOIN release_metadata rm
      ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
      OR (LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
    WHERE s.played_date BETWEEN ${startDate}::DATE AND ${endDate}::DATE
    GROUP BY LOWER(s.artist_name), LOWER(s.track_name)
    ORDER BY plays DESC
    LIMIT 10;
  `;

  const hourlyPattern = await sql`
    SELECT
      EXTRACT(HOUR FROM (listened_at AT TIME ZONE 'Asia/Makassar'))::INT AS hour,
      COUNT(*)::INT AS plays
    FROM scrobbles
    WHERE played_date BETWEEN ${startDate}::DATE AND ${endDate}::DATE
    GROUP BY hour
    ORDER BY hour ASC;
  `;

  const recentListening = await sql`
    SELECT
      s.id,
      s.listened_at,
      s.played_date::TEXT AS played_date,
      s.track_name,
      s.artist_name,
      s.album_name,
      rm.cover_art_thumb_250 AS cover_art_url
    FROM scrobbles s
    LEFT JOIN release_metadata rm
      ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
      OR (LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
    ORDER BY s.listened_at DESC
    LIMIT 20;
  `;

  return jsonResponse({
    period: {
      start_date: startDate,
      end_date: endDate,
      timezone: "Asia/Makassar (UTC+8)"
    },
    summary,
    daily_activity: dailyActivity,
    top_artists: topArtists,
    top_albums: topAlbums,
    top_tracks: topTracks,
    hourly_pattern: hourlyPattern,
    recent_listening: recentListening
  });
}

async function handleScrobblesQuery(sql, url) {
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  const search = (url.searchParams.get("search") || "").trim();
  const limitParam = url.searchParams.get("limit");
  const offsetParam = url.searchParams.get("offset");

  const usePagination = limitParam !== null;
  const limit = usePagination ? Math.min(Math.max(parseInt(limitParam, 10) || 100, 1), 5000) : 15000;
  const offset = usePagination ? Math.max(parseInt(offsetParam, 10) || 0, 0) : 0;
  const searchPattern = search ? `%${search}%` : null;

  const rows = await sql`
    SELECT
      s.id,
      s.listened_at,
      s.played_date::TEXT AS played_date,
      s.track_name,
      s.artist_name,
      s.album_name,
      s.duration_ms,
      s.artist_mbid,
      s.recording_mbid,
      s.release_mbid,
      ap.country_code,
      ap.primary_genre,
      ap.genres AS artist_genres,
      rm.release_year,
      rm.cover_art_thumb_250 AS cover_art_thumb,
      rm.cover_art_thumb_500 AS cover_art_url
    FROM scrobbles s
    LEFT JOIN artist_profiles ap
      ON (s.artist_mbid IS NOT NULL AND ap.artist_mbid = s.artist_mbid)
      OR LOWER(ap.artist_name) = LOWER(s.artist_name)
    LEFT JOIN release_metadata rm
      ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
      OR (LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
    WHERE (${start}::DATE IS NULL OR s.played_date >= ${start}::DATE)
      AND (${end}::DATE IS NULL OR s.played_date <= ${end}::DATE)
      AND (
        ${searchPattern}::TEXT IS NULL
        OR s.artist_name ILIKE ${searchPattern}
        OR s.track_name ILIKE ${searchPattern}
        OR COALESCE(s.album_name, '') ILIKE ${searchPattern}
      )
    ORDER BY s.listened_at DESC
    LIMIT ${limit}
    OFFSET ${offset};
  `;

  return jsonResponse({
    count: rows.length,
    scrobbles: rows
  });
}

async function handleArtworkProxy(request, url) {
  const targetUrl = url.searchParams.get("url");
  const encodeBase64 = url.searchParams.get("format") === "base64";

  if (!targetUrl || !isAllowedArtworkUrl(targetUrl)) {
    return safeError("Invalid or disallowed artwork URL.", 400);
  }

  const cache = caches.default;
  const cacheKey = new Request(url.toString(), { method: "GET" });
  const cachedResp = await cache.match(cacheKey);
  if (cachedResp) {
    return cachedResp;
  }

  const upstream = await fetch(targetUrl, {
    headers: {
      "User-Agent": "NeecapMusic/1.0 (Personal Music Analytics Studio)"
    },
    redirect: "follow"
  });

  if (!upstream.ok) {
    return safeError("Upstream artwork unavailable.", upstream.status === 404 ? 404 : 502);
  }

  const contentType = upstream.headers.get("Content-Type") || "image/jpeg";
  const buffer = await upstream.arrayBuffer();

  let response;
  if (encodeBase64) {
    const b64 = arrayBufferToBase64(buffer);
    response = jsonResponse(
      { dataUrl: `data:${contentType};base64,${b64}` },
      200,
      { "Cache-Control": "public, max-age=2592000" }
    );
  } else {
    response = new Response(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=2592000",
        ...CORS_HEADERS
      }
    });
  }

  await cache.put(cacheKey, response.clone());
  return response;
}

async function handleDataExport(sql, url) {
  const format = (url.searchParams.get("format") || "json").toLowerCase();
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");

  const rows = await sql`
    SELECT
      s.listened_at,
      s.played_date::TEXT AS played_date,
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
    WHERE (${start}::DATE IS NULL OR s.played_date >= ${start}::DATE)
      AND (${end}::DATE IS NULL OR s.played_date <= ${end}::DATE)
    ORDER BY s.listened_at DESC;
  `;

  if (format === "csv") {
    const headers = [
      "listened_at",
      "played_date",
      "artist_name",
      "track_name",
      "album_name",
      "duration_ms",
      "artist_mbid",
      "recording_mbid",
      "release_mbid",
      "country_code",
      "primary_genre",
      "release_year",
      "cover_art_url"
    ];
    const escapeCsv = (val) => {
      if (val === null || val === undefined) return "";
      const str = String(val);
      if (str.includes('"') || str.includes(",") || str.includes("
")) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };
    const csvLines = [headers.join(",")];
    for (const row of rows) {
      csvLines.push(headers.map((h) => escapeCsv(row[h])).join(","));
    }
    return new Response(csvLines.join("
"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="neecap-scrobbles-export.csv"',
        ...CORS_HEADERS
      }
    });
  }

  return new Response(
    JSON.stringify({ schema_version: 1, exported_at: new Date().toISOString(), count: rows.length, scrobbles: rows }, null, 2),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="neecap-scrobbles-export.json"',
        ...CORS_HEADERS
      }
    }
  );
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (!path.startsWith("/api/")) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return new Response("Not Found", { status: 404 });
    }

    if (!env.DATABASE_URL) {
      return safeError("Server database configuration is missing.", 500);
    }

    const sql = neon(env.DATABASE_URL);

    try {
      if (path === "/api/health" && request.method === "GET") {
        return await handleHealthAndOverview(sql);
      }

      if (path === "/api/dashboard" && request.method === "GET") {
        return await handleDashboardSummary(sql, url);
      }

      if (path === "/api/scrobbles" && request.method === "GET") {
        return await handleScrobblesQuery(sql, url);
      }

      if (path === "/api/artwork" && request.method === "GET") {
        return await handleArtworkProxy(request, url);
      }

      if (path === "/api/export" && request.method === "GET") {
        return await handleDataExport(sql, url);
      }

      if (path === "/api/presets") {
        if (request.method === "GET") {
          const presets = await sql`
            SELECT preset_name, schema_version, config, updated_at
            FROM chart_presets
            ORDER BY updated_at DESC;
          `;
          return jsonResponse({ presets });
        }

        if (request.method === "POST") {
          if (!isAuthorizedAdmin(request, env)) {
            return safeError("Unauthorized admin credentials.", 401);
          }
          const body = await request.json();
          const presetName = (body.preset_name || "").trim();
          const config = body.config;
          const schemaVersion = Number(body.schema_version) || 1;
          if (!presetName || !config) {
            return safeError("Preset name and config payload are required.", 400);
          }

          await sql`
            INSERT INTO chart_presets (preset_name, schema_version, config, updated_at)
            VALUES (${presetName}, ${schemaVersion}, ${JSON.stringify(config)}::jsonb, NOW())
            ON CONFLICT (preset_name) DO UPDATE SET
              schema_version = EXCLUDED.schema_version,
              config = EXCLUDED.config,
              updated_at = NOW();
          `;
          return jsonResponse({ status: "saved", preset_name: presetName });
        }
      }

      if (path === "/api/workspaces") {
        if (request.method === "GET") {
          const workspaces = await sql`
            SELECT id, name, schema_version, config, created_at, updated_at
            FROM workspaces
            ORDER BY updated_at DESC;
          `;
          return jsonResponse({ workspaces });
        }

        if (request.method === "POST") {
          if (!isAuthorizedAdmin(request, env)) {
            return safeError("Unauthorized admin credentials.", 401);
          }
          const body = await request.json();
          const id = (body.id || `ws-${Date.now()}`).trim();
          const name = (body.name || "Untitled Workspace").trim();
          const schemaVersion = Number(body.schema_version) || 1;
          const config = body.config;
          if (!config) {
            return safeError("Workspace config payload is required.", 400);
          }

          await sql`
            INSERT INTO workspaces (id, name, schema_version, config, updated_at)
            VALUES (${id}, ${name}, ${schemaVersion}, ${JSON.stringify(config)}::jsonb, NOW())
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name,
              schema_version = EXCLUDED.schema_version,
              config = EXCLUDED.config,
              updated_at = NOW();
          `;
          return jsonResponse({ status: "saved", id, name });
        }

        if (request.method === "DELETE") {
          if (!isAuthorizedAdmin(request, env)) {
            return safeError("Unauthorized admin credentials.", 401);
          }
          const id = (url.searchParams.get("id") || "").trim();
          if (!id) {
            return safeError("Workspace id is required.", 400);
          }
          await sql`DELETE FROM workspaces WHERE id = ${id};`;
          return jsonResponse({ status: "deleted", id });
        }
      }

      return safeError("API endpoint not found.", 404);
    } catch (err) {
      return safeError("Internal processing failure.", 500, err);
    }
  }
};
