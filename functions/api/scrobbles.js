import { neon } from "@neondatabase/serverless";

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!env.DATABASE_URL) {
    return Response.json(
      { error: "Variabel DATABASE_URL belum diatur pada Cloudflare Pages." },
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
      return Response.json({
        meta,
        sync: null,
        scrobbles: []
      });
    }

    const startParam = url.searchParams.get("start") || meta.min_date;
    const endParam = url.searchParams.get("end") || meta.max_date;

    const rows = await sql`
      SELECT
        artist,
        track,
        album,
        played_date::text AS played_date,
        timestamp_unix
      FROM scrobbles
      WHERE played_date >= ${startParam}::date
        AND played_date <= ${endParam}::date
      ORDER BY timestamp_unix ASC;
    `;

    const lastSync = await sql`
      SELECT
        run_at,
        inserted_count,
        status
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
      { error: err.message || "Gagal membaca data dari Neon Postgres." },
      { status: 500 }
    );
  }
}
