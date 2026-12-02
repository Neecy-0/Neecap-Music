const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseUtcDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatUtcDate(dateObj) {
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatShortLabel(startStr, endStr) {
  const d0 = parseUtcDate(startStr);
  const d1 = parseUtcDate(endStr);
  const day0 = String(d0.getUTCDate()).padStart(2, "0");
  const day1 = String(d1.getUTCDate()).padStart(2, "0");
  const mon0 = MONTHS_SHORT[d0.getUTCMonth()];
  const mon1 = MONTHS_SHORT[d1.getUTCMonth()];
  if (startStr === endStr) return `${day0} ${mon0}`;
  if (mon0 === mon1) return `${day0}-${day1} ${mon0}`;
  return `${day0} ${mon0}-${day1} ${mon1}`;
}

export function buildChartDataset(scrobbles, options) {
  const { startDate, endDate, windowDays, topN } = options;
  if (!scrobbles.length || !startDate || !endDate) {
    return { periods: [], transitions: [], recurringArtists: [], singleArtists: [], totalArtists: [] };
  }

  const dStart = parseUtcDate(startDate);
  const dEnd = parseUtcDate(endDate);
  const msPerDay = 86400000;
  const totalDays = Math.max(1, Math.floor((dEnd - dStart) / msPerDay) + 1);
  const periodCount = Math.ceil(totalDays / windowDays);

  const buckets = [];
  for (let i = 0; i < periodCount; i++) {
    const pStartObj = new Date(dStart.getTime() + i * windowDays * msPerDay);
    const pEndCandidate = new Date(pStartObj.getTime() + (windowDays - 1) * msPerDay);
    const pEndObj = pEndCandidate > dEnd ? dEnd : pEndCandidate;
    const pStartStr = formatUtcDate(pStartObj);
    const pEndStr = formatUtcDate(pEndObj);
    buckets.push({
      code: `P${String(i + 1).padStart(2, "0")}`,
      index: i,
      startDate: pStartStr,
      endDate: pEndStr,
      shortDate: formatShortLabel(pStartStr, pEndStr),
      counts: new Map(),
      totalPlays: 0,
      items: []
    });
  }

  const globalArtistTotals = new Map();

  for (const row of scrobbles) {
    const dRow = parseUtcDate(row.played_date);
    const diffDays = Math.floor((dRow - dStart) / msPerDay);
    if (diffDays < 0 || diffDays >= totalDays) continue;

    const bucketIdx = Math.floor(diffDays / windowDays);
    const bucket = buckets[bucketIdx];
    if (!bucket) continue;

    bucket.counts.set(row.artist, (bucket.counts.get(row.artist) || 0) + 1);
    bucket.totalPlays += 1;
    globalArtistTotals.set(row.artist, (globalArtistTotals.get(row.artist) || 0) + 1);
  }

  const appearanceCount = new Map();
  const topPlaysSum = new Map();

  for (const b of buckets) {
    const sorted = Array.from(b.counts.entries())
      .sort((a, c) => c[1] - a[1] || a[0].localeCompare(c[0]))
      .slice(0, topN);

    b.items = sorted.map(([artist, plays], idx) => {
      appearanceCount.set(artist, (appearanceCount.get(artist) || 0) + 1);
      topPlaysSum.set(artist, (topPlaysSum.get(artist) || 0) + plays);
      return {
        periode: b.code,
        artist,
        plays,
        rank: idx + 1
      };
    });
  }

  const transitions = [];
  for (let i = 0; i < buckets.length - 1; i++) {
    const curr = buckets[i];
    const next = buckets[i + 1];
    const nextMap = new Map(next.items.map((it) => [it.artist, it]));

    for (const item of curr.items) {
      if (nextMap.has(item.artist)) {
        transitions.push({
          artist: item.artist,
          from: item,
          to: nextMap.get(item.artist)
        });
      }
    }
  }

  const recurringArtists = Array.from(appearanceCount.entries())
    .filter(([, count]) => count >= 2)
    .map(([artist, periods]) => ({
      artist,
      periods,
      plays: topPlaysSum.get(artist) || 0
    }))
    .sort((a, b) => b.periods - a.periods || b.plays - a.plays);

  const singleArtists = Array.from(appearanceCount.entries())
    .filter(([, count]) => count === 1)
    .map(([artist]) => artist);

  const totalArtists = Array.from(globalArtistTotals.entries())
    .map(([artist, plays]) => ({
      artist,
      plays,
      periods: appearanceCount.get(artist) || 0
    }))
    .sort((a, b) => b.plays - a.plays);

  return {
    periods: buckets,
    transitions,
    recurringArtists,
    singleArtists,
    totalArtists
  };
}
