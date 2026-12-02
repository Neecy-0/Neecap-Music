import { neon } from "@neondatabase/serverless";

export async function onRequestGet(context) {
  const { env } = context;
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

export async function onRequestPost(context) {
  const { request, env } = context;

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
