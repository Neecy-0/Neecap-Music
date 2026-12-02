const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const CUSTOM_INITIALS = {
  "my chemical romance": "MCR",
  "cigarettes after sex": "CAS",
  "cigarette after sex": "CAS",
  "red hot chili peppers": "RHCP"
};

export const DIMENSION_RULES = {
  kpi: {
    label: "Behavioral & Influence KPI",
    models: [
      { id: "kpi_cards", label: "Behavioral State & Influence Cards" }
    ]
  },
  artist: {
    label: "Top Artist",
    models: [
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" },
      { id: "bump_chart", label: "Bump Chart (Rank Trajectory)" },
      { id: "streamgraph", label: "Streamgraph (Volume Flow)" },
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "treemap", label: "Squarified Share Treemap" }
    ]
  },
  track: {
    label: "Top Track",
    models: [
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" },
      { id: "bump_chart", label: "Bump Chart (Rank Trajectory)" }
    ]
  },
  album: {
    label: "Top Album",
    models: [
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "treemap", label: "Squarified Share Treemap" },
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" },
      { id: "bump_chart", label: "Bump Chart (Rank Trajectory)" }
    ]
  },
  genre: {
    label: "Top Genre",
    models: [
      { id: "treemap", label: "Squarified Share Treemap" },
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" },
      { id: "streamgraph", label: "Streamgraph (Volume Flow)" },
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" }
    ]
  },
  country: {
    label: "Origin Country",
    models: [
      { id: "treemap", label: "Squarified Share Treemap" },
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" }
    ]
  },
  decade: {
    label: "Listening Decade",
    models: [
      { id: "treemap", label: "Squarified Share Treemap" },
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "streamgraph", label: "Streamgraph (Era Shift Flow)" },
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" }
    ]
  },
  relations: {
    label: "Cross-Attribute Influence",
    models: [
      { id: "alluvial", label: "Alluvial Flow (Decade → Country → Genre)" },
      { id: "chord", label: "Chord Diagram (Country ↔ Genre)" }
    ]
  },
  clock: {
    label: "Listening Clock & Circadian",
    models: [
      { id: "radial_clock", label: "24-Hour Radial Histogram Clock" },
      { id: "heatmap", label: "7-Day × 24-Hour Circadian Heatmap" }
    ]
  }
};

export function formatEntityLabel(rawName, enabled = true, threshold = 19) {
  const clean = String(rawName || "").trim();
  if (!enabled || !clean) return clean;

  const lower = clean.toLowerCase();
  if (CUSTOM_INITIALS[lower]) {
    return CUSTOM_INITIALS[lower];
  }

  if (clean.length < threshold) {
    return clean;
  }

  const words = clean.split(/[\s&+/!-]+/).filter(Boolean);
  if (words.length >= 2) {
    return words.map((w) => w[0].toUpperCase()).join("");
  }

  return `${clean.slice(0, Math.max(6, threshold - 3))}...`;
}

export function formatMetricValue(val, unit, playSuffix = "x") {
  if (unit === "minutes") {
    const rounded = Math.round(val);
    if (rounded >= 60) {
      const hrs = (rounded / 60).toFixed(1);
      return `${hrs}h`;
    }
    return `${rounded}m`;
  }
  return `${Math.round(val)}${playSuffix}`;
}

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

function getDecadeLabel(year) {
  if (!year || Number.isNaN(Number(year))) return "Unknown Era";
  const dec = Math.floor(Number(year) / 10) * 10;
  return `${dec}s`;
}

function extractDimensionKey(row, dimension) {
  if (dimension === "artist") return row.artist;
  if (dimension === "track") return `${row.track} — ${row.artist}`;
  if (dimension === "album") return `${row.album} (${row.artist})`;
  if (dimension === "genre") return row.genre || "Unclassified";
  if (dimension === "country") return row.country_code || "Unknown";
  if (dimension === "decade") return getDecadeLabel(row.release_year);
  return row.artist;
}

function getRowWeight(row, unit) {
  if (unit === "minutes") {
    return (Number(row.duration_ms) || 0) / 60000;
  }
  return 1;
}

export function computeCalendarKpis(scrobbles, startDate, endDate) {
  if (!startDate || !endDate) {
    return null;
  }

  const dStart = parseUtcDate(startDate);
  const dEnd = parseUtcDate(endDate);
  const msPerDay = 86400000;
  const calendarDays = Math.max(1, Math.floor((dEnd - dStart) / msPerDay) + 1);

  const activeDaySet = new Set();
  const uniqueTracks = new Set();
  const uniqueArtists = new Set();
  const artistCounts = new Map();
  const genreCounts = new Map();
  const decadeCounts = new Map();
  const countryCounts = new Map();
  const hourBuckets = new Array(24).fill(0);

  let totalPlays = 0;
  let totalMinutes = 0;
  let nightPlays = 0;

  for (const row of scrobbles) {
    if (row.played_date < startDate || row.played_date > endDate) continue;

    totalPlays += 1;
    totalMinutes += (Number(row.duration_ms) || 0) / 60000;
    activeDaySet.add(row.played_date);
    uniqueTracks.add(`${row.artist.toLowerCase()}::${row.track.toLowerCase()}`);
    uniqueArtists.add(row.artist);

    artistCounts.set(row.artist, (artistCounts.get(row.artist) || 0) + 1);
    const g = row.genre || "Unclassified";
    genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
    const dec = getDecadeLabel(row.release_year);
    decadeCounts.set(dec, (decadeCounts.get(dec) || 0) + 1);
    const ctry = row.country_code || "Unknown";
    countryCounts.set(ctry, (countryCounts.get(ctry) || 0) + 1);

    const hourMatch = String(row.played_at || "").match(/\s(\d{2}):/);
    const hr = hourMatch ? Number(hourMatch[1]) : 12;
    hourBuckets[hr] += 1;
    if (hr >= 22 || hr <= 4) nightPlays += 1;
  }

  const topFromMap = (m) => {
    const sorted = Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
    return sorted[0] ? { name: sorted[0][0], count: sorted[0][1] } : { name: "None", count: 0 };
  };

  let peakHour = 0;
  for (let h = 1; h < 24; h++) {
    if (hourBuckets[h] > hourBuckets[peakHour]) peakHour = h;
  }

  return {
    calendarDays,
    activeDays: activeDaySet.size,
    activeDensityPct: Math.round((activeDaySet.size / calendarDays) * 100),
    totalPlays,
    totalMinutes,
    totalHours: totalMinutes / 60,
    avgPlaysPerCalendarDay: totalPlays / calendarDays,
    avgMinutesPerCalendarDay: totalMinutes / calendarDays,
    uniqueTracksCount: uniqueTracks.size,
    uniqueArtistsCount: uniqueArtists.size,
    fixationRatio: uniqueTracks.size > 0 ? totalPlays / uniqueTracks.size : 0,
    nightSharePct: totalPlays > 0 ? Math.round((nightPlays / totalPlays) * 100) : 0,
    peakHourLabel: `${String(peakHour).padStart(2, "0")}:00`,
    topArtist: topFromMap(artistCounts),
    topGenre: topFromMap(genreCounts),
    topDecade: topFromMap(decadeCounts),
    topCountry: topFromMap(countryCounts)
  };
}

export function buildBlockDataset(scrobbles, globalState, block) {
  const { startDate, endDate, metricUnit } = globalState;
  const windowDays = Number(block.windowDays || globalState.windowDays || 3);
  const topN = Number(block.topN || 5);
  const dimension = block.dimension || "artist";

  if (dimension === "kpi") {
    return {
      type: "kpi",
      kpi: computeCalendarKpis(scrobbles, startDate, endDate)
    };
  }

  if (dimension === "clock") {
    const hourly = Array.from({ length: 24 }, (_, h) => ({ hour: h, value: 0, plays: 0 }));
    const matrix = Array.from({ length: 7 }, (_, d) => ({
      dayIdx: d,
      dayName: DAY_NAMES[d],
      hours: new Array(24).fill(0)
    }));

    for (const row of scrobbles) {
      if (row.played_date < startDate || row.played_date > endDate) continue;
      const w = getRowWeight(row, metricUnit);
      const hourMatch = String(row.played_at || "").match(/\s(\d{2}):/);
      const hr = hourMatch ? Number(hourMatch[1]) : 12;
      const dObj = parseUtcDate(row.played_date);
      const dayIdx = dObj.getUTCDay();

      hourly[hr].value += w;
      hourly[hr].plays += 1;
      matrix[dayIdx].hours[hr] += w;
    }

    return {
      type: "clock",
      hourly,
      matrix
    };
  }

  if (dimension === "relations") {
    // Stage 1: Decade -> Stage 2: Country -> Stage 3: Genre
    const s1Totals = new Map();
    const s2Totals = new Map();
    const s3Totals = new Map();
    const link12 = new Map();
    const link23 = new Map();
    const chordPairs = new Map();

    for (const row of scrobbles) {
      if (row.played_date < startDate || row.played_date > endDate) continue;
      const w = getRowWeight(row, metricUnit);
      const dec = getDecadeLabel(row.release_year);
      const ctry = row.country_code || "Unknown";
      const gen = row.genre || "Unclassified";

      s1Totals.set(dec, (s1Totals.get(dec) || 0) + w);
      s2Totals.set(ctry, (s2Totals.get(ctry) || 0) + w);
      s3Totals.set(gen, (s3Totals.get(gen) || 0) + w);

      const k12 = `${dec}||${ctry}`;
      link12.set(k12, (link12.get(k12) || 0) + w);

      const k23 = `${ctry}||${gen}`;
      link23.set(k23, (link23.get(k23) || 0) + w);
      chordPairs.set(k23, (chordPairs.get(k23) || 0) + w);
    }

    const topMap = (m, limit) =>
      Array.from(m.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([name, value]) => ({ name, value }));

    const topDecades = topMap(s1Totals, 6);
    const topCountries = topMap(s2Totals, 6);
    const topGenres = topMap(s3Totals, 7);

    const decSet = new Set(topDecades.map((x) => x.name));
    const ctrySet = new Set(topCountries.map((x) => x.name));
    const genSet = new Set(topGenres.map((x) => x.name));

    const flows12 = [];
    for (const [key, val] of link12.entries()) {
      const [from, to] = key.split("||");
      if (decSet.has(from) && ctrySet.has(to)) flows12.push({ from, to, value: val });
    }

    const flows23 = [];
    for (const [key, val] of link23.entries()) {
      const [from, to] = key.split("||");
      if (ctrySet.has(from) && genSet.has(to)) flows23.push({ from, to, value: val });
    }

    return {
      type: "relations",
      stages: [topDecades, topCountries, topGenres],
      flows12,
      flows23,
      chordCountries: topCountries.slice(0, 5),
      chordGenres: topGenres.slice(0, 6),
      chordPairs
    };
  }

  // Standard Period & Cumulative Entity Aggregation (artist, track, album, genre, country, decade)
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
      totalValue: 0,
      items: []
    });
  }

  const globalTotals = new Map();
  let grandTotalValue = 0;

  for (const row of scrobbles) {
    const dRow = parseUtcDate(row.played_date);
    const diffDays = Math.floor((dRow - dStart) / msPerDay);
    if (diffDays < 0 || diffDays >= totalDays) continue;

    const entityKey = extractDimensionKey(row, dimension);
    const w = getRowWeight(row, metricUnit);

    const bucketIdx = Math.floor(diffDays / windowDays);
    const bucket = buckets[bucketIdx];
    if (bucket) {
      bucket.counts.set(entityKey, (bucket.counts.get(entityKey) || 0) + w);
      bucket.totalValue += w;
    }

    globalTotals.set(entityKey, (globalTotals.get(entityKey) || 0) + w);
    grandTotalValue += w;
  }

  const appearanceCount = new Map();
  for (const b of buckets) {
    const sorted = Array.from(b.counts.entries())
      .sort((a, c) => c[1] - a[1] || a[0].localeCompare(c[0]))
      .slice(0, topN);

    b.items = sorted.map(([entity, value], idx) => {
      appearanceCount.set(entity, (appearanceCount.get(entity) || 0) + 1);
      return {
        periode: b.code,
        entity,
        value,
        rank: idx + 1
      };
    });
  }

  const transitions = [];
  for (let i = 0; i < buckets.length - 1; i++) {
    const curr = buckets[i];
    const next = buckets[i + 1];
    const nextMap = new Map(next.items.map((it) => [it.entity, it]));
    for (const item of curr.items) {
      if (nextMap.has(item.entity)) {
        transitions.push({
          entity: item.entity,
          from: item,
          to: nextMap.get(item.entity)
        });
      }
    }
  }

  const recurringEntities = Array.from(appearanceCount.entries())
    .filter(([, cnt]) => cnt >= 2)
    .map(([entity, periods]) => ({
      entity,
      periods,
      totalValue: globalTotals.get(entity) || 0
    }))
    .sort((a, b) => b.periods - a.periods || b.totalValue - a.totalValue);

  const rankedTotals = Array.from(globalTotals.entries())
    .map(([entity, value]) => ({
      entity,
      value,
      sharePct: grandTotalValue > 0 ? (value / grandTotalValue) * 100 : 0,
      periods: appearanceCount.get(entity) || 0
    }))
    .sort((a, b) => b.value - a.value);

  return {
    type: "series",
    dimension,
    periods: buckets,
    transitions,
    recurringEntities,
    rankedTotals,
    grandTotalValue
  };
}
