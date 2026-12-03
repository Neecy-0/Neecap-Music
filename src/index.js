import { neon } from "@neondatabase/serverless";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function getSql(env) {
  if (!env || !env.DATABASE_URL) {
    throw new Error("DATABASE_URL secret is not configured in Cloudflare Workers.");
  }
  return neon(env.DATABASE_URL);
}

async function runQuery(sql, text, params = []) {
  if (typeof sql.query === "function") {
    return await sql.query(text, params);
  }
  return await sql(text, params);
}

function parseDateParam(val) {
  if (!val) return null;
  const trimmed = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function resolveDateRange(url) {
  const fromParam = parseDateParam(url.searchParams.get("from") || url.searchParams.get("start"));
  const toParam = parseDateParam(url.searchParams.get("to") || url.searchParams.get("end"));
  const daysParam = url.searchParams.get("days");

  if (fromParam || toParam) {
    return { from: fromParam, to: toParam };
  }

  if (daysParam && daysParam !== "all") {
    const days = parseInt(daysParam, 10);
    if (!Number.isNaN(days) && days > 0 && days <= 3650) {
      const now = new Date();
      const makassarNow = new Date(now.getTime() + 8 * 60 * 60 * 1000);
      const toStr = makassarNow.toISOString().slice(0, 10);
      const fromDate = new Date(makassarNow.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
      const fromStr = fromDate.toISOString().slice(0, 10);
      return { from: fromStr, to: toStr };
    }
  }

  return { from: null, to: null };
}

function buildWhereClause(filters, startIndex = 1) {
  const conditions = [];
  const params = [];
  let idx = startIndex;

  if (filters.from) {
    conditions.push(`s.played_date >= $${idx}::date`);
    params.push(filters.from);
    idx += 1;
  }
  if (filters.to) {
    conditions.push(`s.played_date <= $${idx}::date`);
    params.push(filters.to);
    idx += 1;
  }
  if (filters.artist) {
    conditions.push(`LOWER(s.artist_name) = LOWER($${idx})`);
    params.push(filters.artist.trim());
    idx += 1;
  }
  if (filters.track) {
    conditions.push(`LOWER(s.track_name) = LOWER($${idx})`);
    params.push(filters.track.trim());
    idx += 1;
  }
  if (filters.album) {
    conditions.push(`LOWER(COALESCE(s.album_name, '')) = LOWER($${idx})`);
    params.push(filters.album.trim());
    idx += 1;
  }
  if (filters.q) {
    conditions.push(
      `(s.artist_name ILIKE $${idx} OR s.track_name ILIKE $${idx} OR COALESCE(s.album_name, '') ILIKE $${idx})`
    );
    params.push(`%${filters.q.trim()}%`);
    idx += 1;
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  return { whereSql, params, nextIndex: idx };
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  if (str.includes('"') || str.includes(",") || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function rowsToCsv(rows) {
  const headers = [
    "id",
    "listened_at",
    "played_date",
    "artist_name",
    "track_name",
    "album_name",
    "duration_ms",
    "primary_genre",
    "country_code",
    "release_year",
    "recording_mbid",
    "release_mbid",
    "artist_mbid",
    "source",
  ];
  const lines = [headers.join(",")];
  for (const row of rows) {
    const line = headers.map((key) => escapeCsvCell(row[key])).join(",");
    lines.push(line);
  }
  return lines.join("\n");
}

async function handleHealth(env) {
  const sql = getSql(env);
  const countRows = await runQuery(
    sql,
    `SELECT
       COUNT(*)::int AS total_scrobbles,
       COUNT(DISTINCT LOWER(artist_name))::int AS unique_artists,
       MIN(played_date)::text AS earliest_date,
       MAX(played_date)::text AS latest_date
     FROM scrobbles`
  );

  let lastSync = null;
  try {
    const syncRows = await runQuery(
      sql,
      `SELECT id, source, started_at, finished_at, fetched_count, inserted_count, status
       FROM sync_logs
       ORDER BY id DESC
       LIMIT 1`
    );
    lastSync = syncRows[0] || null;
  } catch (_err) {
    lastSync = null;
  }

  const stats = countRows[0] || {
    total_scrobbles: 0,
    unique_artists: 0,
    earliest_date: null,
    latest_date: null,
  };

  return jsonResponse({
    status: "ok",
    service: "neecap-music-worker",
    database: "connected",
    timezone: "Asia/Makassar",
    ...stats,
    last_sync: lastSync,
    timestamp: new Date().toISOString(),
  });
}

async function handleScrobbles(url, env) {
  const sql = getSql(env);
  const range = resolveDateRange(url);
  const limitRaw = parseInt(url.searchParams.get("limit") || "2500", 10);
  const offsetRaw = parseInt(url.searchParams.get("offset") || "0", 10);
  const limit = Number.isNaN(limitRaw) ? 2500 : Math.min(Math.max(limitRaw, 1), 10000);
  const offset = Number.isNaN(offsetRaw) ? 0 : Math.max(offsetRaw, 0);

  const filters = {
    from: range.from,
    to: range.to,
    artist: url.searchParams.get("artist"),
    track: url.searchParams.get("track"),
    album: url.searchParams.get("album"),
    q: url.searchParams.get("q"),
  };

  const { whereSql, params, nextIndex } = buildWhereClause(filters, 1);

  const countQuery = `SELECT COUNT(*)::int AS total FROM scrobbles s ${whereSql}`;
  const countRes = await runQuery(sql, countQuery, params);
  const total = countRes[0]?.total || 0;

  const dataQuery = `
    SELECT
      s.id,
      s.listened_at,
      s.played_date::text AS played_date,
      s.track_name,
      s.artist_name,
      s.album_name,
      COALESCE(s.duration_ms, tm.duration_ms) AS duration_ms,
      s.recording_mbid,
      s.release_mbid,
      s.release_group_mbid,
      s.artist_mbid,
      s.source,
      ap.primary_genre,
      ap.genres AS artist_genres,
      ap.country_code,
      ap.area_name,
      ap.artist_type,
      rm.release_year,
      rm.cover_art_thumb_250,
      rm.cover_art_thumb_500,
      rm.cover_art_url
    FROM scrobbles s
    LEFT JOIN LATERAL (
      SELECT primary_genre, genres, country_code, area_name, artist_type
      FROM artist_profiles ap
      WHERE (s.artist_mbid IS NOT NULL AND ap.artist_mbid = s.artist_mbid)
         OR LOWER(ap.artist_name) = LOWER(s.artist_name)
      ORDER BY CASE WHEN s.artist_mbid IS NOT NULL AND ap.artist_mbid = s.artist_mbid THEN 0 ELSE 1 END
      LIMIT 1
    ) ap ON TRUE
    LEFT JOIN LATERAL (
      SELECT release_year, cover_art_thumb_250, cover_art_thumb_500, cover_art_url
      FROM release_metadata rm
      WHERE (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
         OR (s.album_name IS NOT NULL AND LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
      ORDER BY CASE WHEN s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid THEN 0 ELSE 1 END
      LIMIT 1
    ) rm ON TRUE
    LEFT JOIN LATERAL (
      SELECT duration_ms
      FROM track_metadata tm
      WHERE (s.recording_mbid IS NOT NULL AND tm.recording_mbid = s.recording_mbid)
         OR (LOWER(tm.artist_name) = LOWER(s.artist_name) AND LOWER(tm.track_name) = LOWER(s.track_name))
      LIMIT 1
    ) tm ON TRUE
    ${whereSql}
    ORDER BY s.listened_at DESC
    LIMIT $${nextIndex} OFFSET $${nextIndex + 1}
  `;

  const rows = await runQuery(sql, dataQuery, [...params, limit, offset]);

  return jsonResponse({
    scrobbles: rows,
    total,
    limit,
    offset,
  });
}

async function handleDashboard(url, env) {
  const sql = getSql(env);
  const range = resolveDateRange(url);
  const { whereSql, params } = buildWhereClause(range, 1);

  const summarySql = `
    SELECT
      COUNT(*)::int AS total_scrobbles,
      COUNT(DISTINCT LOWER(s.artist_name))::int AS unique_artists,
      COUNT(DISTINCT LOWER(s.artist_name) || '::' || LOWER(s.track_name))::int AS unique_tracks,
      COUNT(DISTINCT LOWER(s.artist_name) || '::' || LOWER(COALESCE(NULLIF(TRIM(s.album_name), ''), 'Single')))::int AS unique_albums,
      COALESCE(SUM(COALESCE(s.duration_ms, 210000)), 0)::bigint AS total_duration_ms,
      COUNT(DISTINCT s.played_date)::int AS active_days,
      MIN(s.played_date)::text AS earliest_date,
      MAX(s.played_date)::text AS latest_date
    FROM scrobbles s
    ${whereSql}
  `;

  const topArtistsSql = `
    SELECT
      MAX(s.artist_name) AS artist_name,
      COUNT(*)::int AS play_count,
      COALESCE(SUM(COALESCE(s.duration_ms, 210000)), 0)::bigint AS total_duration_ms,
      MAX(ap.primary_genre) AS primary_genre,
      MAX(ap.country_code) AS country_code
    FROM scrobbles s
    LEFT JOIN artist_profiles ap
      ON LOWER(ap.artist_name) = LOWER(s.artist_name)
    ${whereSql}
    GROUP BY LOWER(s.artist_name)
    ORDER BY play_count DESC, artist_name ASC
    LIMIT 25
  `;

  const topTracksSql = `
    SELECT
      MAX(s.track_name) AS track_name,
      MAX(s.artist_name) AS artist_name,
      MAX(s.album_name) AS album_name,
      COUNT(*)::int AS play_count,
      COALESCE(SUM(COALESCE(s.duration_ms, 210000)), 0)::bigint AS total_duration_ms,
      MAX(rm.cover_art_thumb_250) AS cover_art_thumb_250,
      MAX(s.release_mbid) AS release_mbid
    FROM scrobbles s
    LEFT JOIN release_metadata rm
      ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
      OR (s.album_name IS NOT NULL AND LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
    ${whereSql}
    GROUP BY LOWER(s.artist_name), LOWER(s.track_name)
    ORDER BY play_count DESC, track_name ASC
    LIMIT 25
  `;

  const topAlbumsSql = `
    SELECT
      COALESCE(NULLIF(TRIM(MAX(s.album_name)), ''), 'Single / Unspecified') AS album_name,
      MAX(s.artist_name) AS artist_name,
      COUNT(*)::int AS play_count,
      MAX(rm.cover_art_thumb_250) AS cover_art_thumb_250,
      MAX(rm.release_year) AS release_year,
      MAX(s.release_mbid) AS release_mbid
    FROM scrobbles s
    LEFT JOIN release_metadata rm
      ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
      OR (s.album_name IS NOT NULL AND LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
    ${whereSql}
    GROUP BY LOWER(s.artist_name), LOWER(COALESCE(NULLIF(TRIM(s.album_name), ''), 'Single / Unspecified'))
    ORDER BY play_count DESC, album_name ASC
    LIMIT 25
  `;

  const dailySeriesSql = `
    SELECT
      s.played_date::text AS played_date,
      COUNT(*)::int AS play_count,
      COUNT(DISTINCT LOWER(s.artist_name))::int AS unique_artists,
      COALESCE(SUM(COALESCE(s.duration_ms, 210000)), 0)::bigint AS total_duration_ms
    FROM scrobbles s
    ${whereSql}
    GROUP BY s.played_date
    ORDER BY s.played_date ASC
  `;

  const hourlySql = `
    SELECT
      EXTRACT(HOUR FROM (s.listened_at AT TIME ZONE 'Asia/Makassar'))::int AS hour_of_day,
      COUNT(*)::int AS play_count
    FROM scrobbles s
    ${whereSql}
    GROUP BY hour_of_day
    ORDER BY hour_of_day ASC
  `;

  const weekdaySql = `
    SELECT
      EXTRACT(DOW FROM (s.listened_at AT TIME ZONE 'Asia/Makassar'))::int AS day_of_week,
      COUNT(*)::int AS play_count
    FROM scrobbles s
    ${whereSql}
    GROUP BY day_of_week
    ORDER BY day_of_week ASC
  `;

  const genresSql = `
    SELECT
      COALESCE(NULLIF(TRIM(ap.primary_genre), ''), 'Unclassified') AS genre,
      COUNT(*)::int AS play_count
    FROM scrobbles s
    LEFT JOIN artist_profiles ap
      ON LOWER(ap.artist_name) = LOWER(s.artist_name)
    ${whereSql}
    GROUP BY genre
    ORDER BY play_count DESC
    LIMIT 15
  `;

  const [
    summaryRows,
    topArtists,
    topTracks,
    topAlbums,
    dailySeries,
    hourlyDistribution,
    weekdayDistribution,
    genreDistribution,
  ] = await Promise.all([
    runQuery(sql, summarySql, params),
    runQuery(sql, topArtistsSql, params),
    runQuery(sql, topTracksSql, params),
    runQuery(sql, topAlbumsSql, params),
    runQuery(sql, dailySeriesSql, params),
    runQuery(sql, hourlySql, params),
    runQuery(sql, weekdaySql, params),
    runQuery(sql, genresSql, params),
  ]);

  return jsonResponse({
    range,
    summary: summaryRows[0] || {},
    top_artists: topArtists,
    top_tracks: topTracks,
    top_albums: topAlbums,
    daily_series: dailySeries,
    hourly_distribution: hourlyDistribution,
    weekday_distribution: weekdayDistribution,
    genre_distribution: genreDistribution,
  });
}

async function handleExplorer(url, env) {
  const sql = getSql(env);
  const range = resolveDateRange(url);
  const page = Math.max(parseInt(url.searchParams.get("page") || "1", 10) || 1, 1);
  const pageSize = Math.min(Math.max(parseInt(url.searchParams.get("pageSize") || "50", 10) || 50, 10), 250);
  const offset = (page - 1) * pageSize;

  const sortMap = {
    listened_at: "s.listened_at",
    artist_name: "LOWER(s.artist_name)",
    track_name: "LOWER(s.track_name)",
    album_name: "LOWER(COALESCE(s.album_name, ''))",
    duration_ms: "COALESCE(s.duration_ms, 0)",
  };
  const sortByParam = url.searchParams.get("sortBy") || "listened_at";
  const sortColumn = sortMap[sortByParam] || "s.listened_at";
  const sortDir = (url.searchParams.get("sortDir") || "desc").toLowerCase() === "asc" ? "ASC" : "DESC";

  const filters = {
    from: range.from,
    to: range.to,
    q: url.searchParams.get("q"),
    artist: url.searchParams.get("artist"),
  };
  const { whereSql, params, nextIndex } = buildWhereClause(filters, 1);

  const countRows = await runQuery(sql, `SELECT COUNT(*)::int AS total FROM scrobbles s ${whereSql}`, params);
  const total = countRows[0]?.total || 0;

  const rows = await runQuery(
    sql,
    `SELECT
       s.id,
       s.listened_at,
       s.played_date::text AS played_date,
       s.artist_name,
       s.track_name,
       s.album_name,
       s.duration_ms,
       s.recording_mbid,
       s.release_mbid,
       s.artist_mbid,
       s.source,
       ap.primary_genre,
       ap.country_code,
       rm.release_year,
       rm.cover_art_thumb_250
     FROM scrobbles s
     LEFT JOIN artist_profiles ap ON LOWER(ap.artist_name) = LOWER(s.artist_name)
     LEFT JOIN release_metadata rm
       ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
       OR (s.album_name IS NOT NULL AND LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
     ${whereSql}
     ORDER BY ${sortColumn} ${sortDir}, s.id DESC
     LIMIT $${nextIndex} OFFSET $${nextIndex + 1}`,
    [...params, pageSize, offset]
  );

  return jsonResponse({
    rows,
    total,
    page,
    pageSize,
    totalPages: Math.max(Math.ceil(total / pageSize), 1),
  });
}

async function handleExport(url, env) {
  const sql = getSql(env);
  const format = (url.searchParams.get("format") || "csv").toLowerCase();
  const range = resolveDateRange(url);
  const filters = {
    from: range.from,
    to: range.to,
    q: url.searchParams.get("q"),
    artist: url.searchParams.get("artist"),
  };
  const { whereSql, params } = buildWhereClause(filters, 1);

  const rows = await runQuery(
    sql,
    `SELECT
       s.id,
       s.listened_at,
       s.played_date::text AS played_date,
       s.artist_name,
       s.track_name,
       s.album_name,
       s.duration_ms,
       ap.primary_genre,
       ap.country_code,
       rm.release_year,
       s.recording_mbid,
       s.release_mbid,
       s.artist_mbid,
       s.source
     FROM scrobbles s
     LEFT JOIN artist_profiles ap ON LOWER(ap.artist_name) = LOWER(s.artist_name)
     LEFT JOIN release_metadata rm
       ON (s.release_mbid IS NOT NULL AND rm.release_mbid = s.release_mbid)
       OR (s.album_name IS NOT NULL AND LOWER(rm.artist_name) = LOWER(s.artist_name) AND LOWER(rm.album_title) = LOWER(s.album_name))
     ${whereSql}
     ORDER BY s.listened_at DESC
     LIMIT 25000`,
    params
  );

  const dateTag = new Date().toISOString().slice(0, 10);

  if (format === "json") {
    return new Response(JSON.stringify(rows, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="neecap-scrobbles-${dateTag}.json"`,
        ...CORS_HEADERS,
      },
    });
  }

  const csvBody = rowsToCsv(rows);
  return new Response(csvBody, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="neecap-scrobbles-${dateTag}.csv"`,
      ...CORS_HEADERS,
    },
  });
}

async function handleArtworkProxy(url) {
  const releaseMbid = (url.searchParams.get("release_mbid") || "").trim();
  const rawUrl = (url.searchParams.get("url") || "").trim();
  const size = (url.searchParams.get("size") || "250").trim();

  let targetUrl = "";

  if (releaseMbid && /^[0-9a-f-]{36}$/i.test(releaseMbid)) {
    const suffix = size === "500" ? "-500" : size === "front" ? "" : "-250";
    targetUrl = `https://coverartarchive.org/release/${releaseMbid}/front${suffix}`;
  } else if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      const allowedHosts = ["coverartarchive.org", "archive.org"];
      const isAllowed =
        parsed.protocol === "https:" &&
        allowedHosts.some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`));
      if (!isAllowed) {
        return jsonResponse({ error: "Artwork host is not allowed." }, 400);
      }
      targetUrl = parsed.toString();
    } catch (_err) {
      return jsonResponse({ error: "Invalid artwork URL." }, 400);
    }
  } else {
    return jsonResponse({ error: "Provide release_mbid or url parameter." }, 400);
  }

  const upstream = await fetch(targetUrl, {
    redirect: "follow",
    headers: {
      "User-Agent": "NeecapMusic/1.0 (https://neecap-music.neecy.workers.dev)",
    },
  });

  if (!upstream.ok) {
    return jsonResponse({ error: "Artwork not found upstream.", status: upstream.status }, 404);
  }

  const contentType = upstream.headers.get("Content-Type") || "image/jpeg";
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=86400",
      ...CORS_HEADERS,
    },
  });
}

async function handlePresets(request, url, env) {
  const sql = getSql(env);

  if (request.method === "GET") {
    const rows = await runQuery(
      sql,
      `SELECT preset_name, schema_version, config, updated_at
       FROM chart_presets
       ORDER BY updated_at DESC`
    );
    return jsonResponse({ presets: rows });
  }

  if (request.method === "POST") {
    const body = await request.json();
    const presetName = String(body.preset_name || body.name || "").trim();
    if (!presetName) {
      return jsonResponse({ error: "preset_name is required" }, 400);
    }
    const config = body.config ?? body;
    await runQuery(
      sql,
      `INSERT INTO chart_presets (preset_name, schema_version, config, updated_at)
       VALUES ($1, 1, $2::jsonb, NOW())
       ON CONFLICT (preset_name)
       DO UPDATE SET config = EXCLUDED.config, updated_at = NOW()`,
      [presetName, JSON.stringify(config)]
    );
    return jsonResponse({ status: "saved", preset_name: presetName });
  }

  if (request.method === "DELETE") {
    const presetName = decodeURIComponent(url.pathname.replace("/api/presets/", "")).trim();
    if (!presetName) {
      return jsonResponse({ error: "preset_name is required" }, 400);
    }
    await runQuery(sql, `DELETE FROM chart_presets WHERE preset_name = $1`, [presetName]);
    return jsonResponse({ status: "deleted", preset_name: presetName });
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
}

async function handleWorkspaces(request, url, env) {
  const sql = getSql(env);
  const subPath = url.pathname.replace(/^\/api\/workspaces\/?/, "").trim();

  if (request.method === "GET") {
    if (subPath) {
      const id = decodeURIComponent(subPath);
      const rows = await runQuery(
        sql,
        `SELECT id, name, schema_version, config, created_at, updated_at
         FROM workspaces
         WHERE id = $1`,
        [id]
      );
      if (!rows[0]) {
        return jsonResponse({ error: "Workspace not found" }, 404);
      }
      return jsonResponse({ workspace: rows[0] });
    }

    const rows = await runQuery(
      sql,
      `SELECT id, name, schema_version, config, created_at, updated_at
       FROM workspaces
       ORDER BY updated_at DESC`
    );
    return jsonResponse({ workspaces: rows });
  }

  if (request.method === "POST") {
    const body = await request.json();
    const id = String(body.id || "default").trim();
    const name = String(body.name || "Default Studio").trim();
    const schemaVersion = Number(body.schema_version) || 1;
    const config = body.config ?? {};

    await runQuery(
      sql,
      `INSERT INTO workspaces (id, name, schema_version, config, created_at, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW(), NOW())
       ON CONFLICT (id)
       DO UPDATE SET
         name = EXCLUDED.name,
         schema_version = EXCLUDED.schema_version,
         config = EXCLUDED.config,
         updated_at = NOW()`,
      [id, name, schemaVersion, JSON.stringify(config)]
    );

    return jsonResponse({ status: "saved", id, name });
  }

  if (request.method === "DELETE") {
    if (!subPath) {
      return jsonResponse({ error: "Workspace id is required" }, 400);
    }
    const id = decodeURIComponent(subPath);
    await runQuery(sql, `DELETE FROM workspaces WHERE id = $1`, [id]);
    return jsonResponse({ status: "deleted", id });
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
}

async function handleSyncLogs(env) {
  const sql = getSql(env);
  const rows = await runQuery(
    sql,
    `SELECT id, source, started_at, finished_at, fetched_count, inserted_count, updated_count, enriched_artists, enriched_releases, status, notes
     FROM sync_logs
     ORDER BY id DESC
     LIMIT 30`
  );
  return jsonResponse({ logs: rows });
}

export default {
  async fetch(request, env, _ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    try {
      if (pathname === "/api/health") {
        return await handleHealth(env);
      }
      if (pathname === "/api/scrobbles") {
        return await handleScrobbles(url, env);
      }
      if (pathname === "/api/dashboard") {
        return await handleDashboard(url, env);
      }
      if (pathname === "/api/explorer") {
        return await handleExplorer(url, env);
      }
      if (pathname === "/api/export") {
        return await handleExport(url, env);
      }
      if (pathname === "/api/artwork") {
        return await handleArtworkProxy(url);
      }
      if (pathname === "/api/presets" || pathname.startsWith("/api/presets/")) {
        return await handlePresets(request, url, env);
      }
      if (pathname === "/api/workspaces" || pathname.startsWith("/api/workspaces/")) {
        return await handleWorkspaces(request, url, env);
      }
      if (pathname === "/api/sync-logs") {
        return await handleSyncLogs(env);
      }

      if (pathname.startsWith("/api/")) {
        return jsonResponse({ error: "Not found", path: pathname }, 404);
      }

      if (env && env.ASSETS) {
        return await env.ASSETS.fetch(request);
      }

      return new Response("Neecap Music Worker is active, but ASSETS binding is not configured.", {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    } catch (err) {
      return jsonResponse(
        {
          error: err instanceof Error ? err.message : "Internal server error",
          path: pathname,
        },
        500
      );
    }
  },
};
