const ALIASES = {
  "My Chemical Romance": "MCR"
};

export function shortArtist(name) {
  if (!name) return "Unknown";
  return ALIASES[name.trim()] || name.trim();
}

export function toWitaParts(timestampSec) {
  const ms = (Number(timestampSec) + 8 * 3600) * 1000;
  const d = new Date(ms);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    dow: (d.getUTCDay() + 6) % 7,
    dateKey: d.toISOString().slice(0, 10)
  };
}

export function aggregateScrobbles(scrobbles) {
  const artistCounts = new Map();
  const trackCounts = new Map();
  const albumCounts = new Map();
  const hourly = new Array(24).fill(0);
  const dailyMap = new Map();
  const pairCounts = new Map();

  const sorted = [...scrobbles].sort((a, b) => Number(a.listened_at) - Number(b.listened_at));

  let prevArtist = null;
  let prevTime = 0;

  for (const s of sorted) {
    const artist = shortArtist(s.artist_name || s.artist);
    const track = (s.track_name || s.track || "Unknown Track").trim();
    const album = (s.release_name || s.album || "Single / Unknown").trim();
    const ts = Number(s.listened_at || 0);
    const wita = toWitaParts(ts);

    artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
    const tKey = `${artist} — ${track}`;
    trackCounts.set(tKey, (trackCounts.get(tKey) || 0) + 1);
    albumCounts.set(album, (albumCounts.get(album) || 0) + 1);

    hourly[wita.hour] += 1;
    dailyMap.set(wita.dateKey, (dailyMap.get(wita.dateKey) || 0) + 1);

    if (prevArtist && prevArtist !== artist && ts - prevTime <= 3600) {
      const pair = [prevArtist, artist].sort().join("|||");
      pairCounts.set(pair, (pairCounts.get(pair) || 0) + 1);
    }
    prevArtist = artist;
    prevTime = ts;
  }

  const topArtists = [...artistCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const topTracks = [...trackCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const topAlbums = [...albumCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  // 10 periods of 3 days starting from Day 1 of the month
  const periods = [];
  for (let p = 0; p < 10; p++) {
    const startDay = p * 3 + 1;
    const endDay = p * 3 + 3;
    const label = `D${String(startDay).padStart(2, "0")}-D${String(endDay).padStart(2, "0")}`;
    const pMap = new Map();

    for (const s of sorted) {
      const wita = toWitaParts(s.listened_at);
      if (wita.day >= startDay && wita.day <= endDay) {
        const artist = shortArtist(s.artist_name || s.artist);
        pMap.set(artist, (pMap.get(artist) || 0) + 1);
      }
    }

    const ranked = [...pMap.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    periods.push({ index: p, label, startDay, endDay, artists: ranked });
  }

  return {
    total: sorted.length,
    topArtists,
    topTracks,
    topAlbums,
    hourly,
    dailyMap,
    pairCounts,
    periods,
    sorted
  };
}
