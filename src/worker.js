import { neon } from "@neondatabase/serverless";

async function handleGetScrobbles(request, env) {
  if (!env.DATABASE_URL) {
    return Response.json(
      { error: "Variabel DATABASE_URL belum diatur pada Cloudflare Workers." },
      { status: 500 }
    );
  }

  try {
    const sql = neon(env.DATABASE_URL);
    const url = new URL(request.url);

    const bounds = await sql`
      SELECT
        MIN(played_date)::text AS min_date,
        MAX(played_date)::text AS max_date,
        COUNT(*)::int AS total_rows
      FROM scrobbles;
    `;

    const meta = bounds[0] || { min_date: null, max_date: null, total_rows: 0 };
    if (!meta.min_date || !meta.max_date) {
      return Response.json({ meta, sync: null, scrobbles: [] });
    }

    const startParam = url.searchParams.get("start") || meta.min_date;
    const endParam = url.searchParams.get("end") || meta.max_date;

    const rows = await sql`
      SELECT
        s.artist,
        s.track,
        COALESCE(NULLIF(TRIM(s.album), ''), 'Single / Unknown Album') AS album,
        s.played_at::text AS played_at,
        s.played_date::text AS played_date,
        s.timestamp_unix,
        COALESCE(s.duration_ms, tm.duration_ms, 0)::int AS duration_ms,
        COALESCE(NULLIF(TRIM(ap.country_code), ''), 'Unknown') AS country_code,
        COALESCE(NULLIF(TRIM(ap.area_name), ''), 'Unknown') AS area_name,
        COALESCE(
          NULLIF(TRIM(rm.primary_genre), ''),
          NULLIF(TRIM(ap.primary_genre), ''),
          'Unclassified'
        ) AS genre,
        rm.release_year
      FROM scrobbles s
      LEFT JOIN artist_profiles ap
        ON ap.artist_name = s.artist
      LEFT JOIN release_metadata rm
        ON rm.release_key = LOWER(TRIM(s.artist)) || '::' || LOWER(TRIM(COALESCE(NULLIF(TRIM(s.album), ''), TRIM(s.track))))
      LEFT JOIN track_metadata tm
        ON tm.track_key = LOWER(TRIM(s.artist)) || '::' || LOWER(TRIM(s.track))
      WHERE s.played_date >= ${startParam}::date
        AND s.played_date <= ${endParam}::date
      ORDER BY s.timestamp_unix ASC;
    `;

    const lastSync = await sql`
      SELECT run_at, inserted_count, status
      FROM sync_logs
      ORDER BY id DESC
      LIMIT 1;
    `;

    return Response.json(
      {
        meta: {
          ...meta,
          active_start: startParam,
          active_end: endParam
        },
        sync: lastSync[0] || null,
        scrobbles: rows
      },
      {
        headers: {
          "Cache-Control": "public, max-age=60"
        }
      }
    );
  } catch (err) {
    return Response.json(
      { error: err.message || "Gagal membaca data gabungan dari Neon Postgres." },
      { status: 500 }
    );
  }
}

async function handleGetPresets(env) {
  if (!env.DATABASE_URL) {
    return Response.json({ presets: [] });
  }

  try {
    const sql = neon(env.DATABASE_URL);
    const presets = await sql`
      SELECT id, name, config, updated_at
      FROM chart_presets
      ORDER BY updated_at DESC;
    `;
    return Response.json({ presets });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}

async function handlePostPreset(request, env) {
  if (!env.DATABASE_URL) {
    return Response.json({ error: "DATABASE_URL belum tersedia." }, { status: 500 });
  }

  const providedPin = request.headers.get("x-admin-pin") || "";
  if (env.ADMIN_PIN && providedPin !== env.ADMIN_PIN) {
    return Response.json(
      { error: "PIN admin tidak cocok sehingga penyimpanan ke Neon ditolak." },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const name = String(body.name || "").trim();
    const config = body.config;

    if (!name || !config || typeof config !== "object") {
      return Response.json(
        { error: "Nama preset dan objek konfigurasi wajib diisi." },
        { status: 400 }
      );
    }

    const sql = neon(env.DATABASE_URL);
    const saved = await sql`
      INSERT INTO chart_presets (name, config, updated_at)
      VALUES (${name}, ${JSON.stringify(config)}::jsonb, NOW())
      ON CONFLICT (name)
      DO UPDATE SET
        config = EXCLUDED.config,
        updated_at = NOW()
      RETURNING id, name, config, updated_at;
    `;

    return Response.json({ preset: saved[0] });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/scrobbles" && request.method === "GET") {
      return handleGetScrobbles(request, env);
    }

    if (url.pathname === "/api/presets") {
      if (request.method === "GET") return handleGetPresets(env);
      if (request.method === "POST") return handlePostPreset(request, env);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  }
};
