import os
from datetime import datetime, timezone, timedelta
import pandas as pd
import psycopg

WITA = timezone(timedelta(hours=8))
EXCEL_PATH = os.getenv("EXCEL_PATH", "data/lastfm_scrobbles_bersih.xlsx")
DATABASE_URL = os.environ["DATABASE_URL"]


def main() -> None:
    df = pd.read_excel(EXCEL_PATH, sheet_name="Data Bersih")
    df = df.sort_values("timestamp_unix", ascending=True).reset_index(drop=True)

    rows = []
    for row in df.itertuples(index=False):
        ts = int(row.timestamp_unix)
        dt_wita = datetime.fromtimestamp(ts, tz=WITA)
        album_val = None if pd.isna(row.album) or not str(row.album).strip() else str(row.album).strip()
        rows.append(
            (
                str(row.artist).strip(),
                str(row.track).strip(),
                album_val,
                dt_wita,
                dt_wita.date(),
                ts,
            )
        )

    insert_sql = """
        INSERT INTO scrobbles (artist, track, album, played_at, played_date, timestamp_unix)
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (timestamp_unix) DO NOTHING;
    """

    with psycopg.connect(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.executemany(insert_sql, rows)
        conn.commit()

    print(f"Migrasi selesai dengan total kandidat {len(rows)} baris.")


if __name__ == "__main__":
    main()

