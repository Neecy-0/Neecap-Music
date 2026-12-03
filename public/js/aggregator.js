export const DIMENSION_RULES = {
  kpi: {
    label: "Behavioral KPI Summary",
    models: [{ id: "kpi_cards", label: "8-Card Behavioral Summary" }],
    supportsPeriod: false,
    supportsTopN: false,
    supportsSizeMode: false
  },
  artist: {
    label: "Top Artist",
    models: [
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" },
      { id: "bump_chart", label: "Bump Chart (Rank Trajectory)" },
      { id: "streamgraph", label: "Stacked Volume Streamgraph" },
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "treemap", label: "Proportional Share Treemap" }
    ],
    supportsPeriod: true,
    supportsTopN: true,
    supportsSizeMode: true
  },
  track: {
    label: "Top Track",
    models: [
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "bump_chart", label: "Bump Chart (Rank Trajectory)" },
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" },
      { id: "treemap", label: "Proportional Share Treemap" }
    ],
    supportsPeriod: true,
    supportsTopN: true,
    supportsSizeMode: true
  },
  album: {
    label: "Top Album",
    models: [
      { id: "treemap", label: "Proportional Share Treemap" },
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" }
    ],
    supportsPeriod: true,
    supportsTopN: true,
    supportsSizeMode: true
  },
  genre: {
    label: "Genre Landscape",
    models: [
      { id: "streamgraph", label: "Stacked Volume Streamgraph" },
      { id: "treemap", label: "Proportional Share Treemap" },
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "inverted_sankey", label: "Inverted-S Sankey Continuity" }
    ],
    supportsPeriod: true,
    supportsTopN: true,
    supportsSizeMode: true
  },
  decade: {
    label: "Release Era (Decade)",
    models: [
      { id: "alluvial", label: "3-Stage Cultural Alluvial (Era → Origin → Genre)" },
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "treemap", label: "Proportional Share Treemap" }
    ],
    supportsPeriod: false,
    supportsTopN: true,
    supportsSizeMode: false
  },
  country: {
    label: "Cultural Origin (Country)",
    models: [
      { id: "chord", label: "Origin ↔ Genre Chord Affinity" },
      { id: "horizontal_lollipop", label: "Horizontal Lollipop Ranking" },
      { id: "treemap", label: "Proportional Share Treemap" }
    ],
    supportsPeriod: false,
    supportsTopN: true,
    supportsSizeMode: false
  },
  circadian: {
    label: "Circadian Rhythm (24H)",
    models: [
      { id: "radial_clock", label: "24-Hour Radial Polar Clock" },
      { id: "heatmap", label: "Day-of-Week × Hour Heatmap" }
    ],
    supportsPeriod: false,
    supportsTopN: false,
    supportsSizeMode: false
  }
};

const KNOWN_ABBREVIATIONS = {
  "My Chemical Romance": "MCR",
  "Cigarettes After Sex": "CAS",
  "Red Hot Chili Peppers": "RHCP",
  "System of a Down": "SOAD",
  "Queens of the Stone Age": "QOTSA",
  "Rage Against the Machine": "RATM",
  "Avenged Sevenfold": "A7X",
  "Bring Me The Horizon": "BMTH",
  "Panic! at the Disco": "PATD",
  "Twenty One Pilots": "TOP"
};

const IGNORED_INITIAL_WORDS = new Set(["and", "of", "the", "&", "a", "an", "in", "on", "to"]);

export function abbreviateName(name, enabled = true, threshold = 19) {
  if (!name) return "";
  const clean = String(name).trim();
  if (!enabled) return clean;
  if (KNOWN_ABBREVIATIONS[clean]) return KNOWN_ABBREVIATIONS[clean];
  if (clean.length <= threshold) return clean;

  const words = clean.split(/[\s-]+/).filter(Boolean);
  if (words.length <= 1) return clean;

  const initials = words
    .filter((w, idx) => idx === 0 || !IGNORED_INITIAL_WORDS.has(w.toLowerCase()))
    .map((w) => w[0].toUpperCase())
    .join("");

  return initials.length >= 2 ? initials : clean;
}

export function formatEntityDisplay(entityKey, entityDetailsMap, abbreviate = true, threshold = 19, isPrimaryTitle = false) {
  const details = entityDetailsMap?.get(entityKey);
  if (details && details.secondary) {
    return {
      primary: details.primary,
      secondary: abbreviateName(details.secondary, abbreviate, threshold),
      fullLabel: `${details.primary} — ${details.secondary}`
    };
  }
  const singleText = details?.primary || entityKey;
  return {
    primary: isPrimaryTitle ? singleText : abbreviateName(singleText, abbreviate, threshold),
    secondary: null,
    fullLabel: singleText
  };
}

export function formatMetricValue(val, metricUnit, suffix = "x") {
  if (metricUnit === "minutes") {
    return val >= 60 ? `${(val / 60).toFixed(1)}h` : `${Math.round(val)}m`;
  }
  return `${Math.round(val)}${suffix}`;
}

export function parseCalendarDateUTC(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatDateISO(dateObj) {
  return dateObj.toISOString().slice(0, 10);
}

export function formatShortLabel(dateObj) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const d = String(dateObj.getUTCDate()).padStart(2, "0");
  return `${d} ${months[dateObj.getUTCMonth()]}`;
}

export function countInclusiveCalendarDays(startDateStr, endDateStr) {
  const start = parseCalendarDateUTC(startDateStr);
  const end = parseCalendarDateUTC(endDateStr);
  if (end < start) return 1;
  return Math.floor((end - start) / 86400000) + 1;
}

function getRowValue(row, metricUnit) {
  if (metricUnit === "minutes") {
    const ms = Number(row.duration_ms);
    return ms > 0 ? ms / 60000 : 3.5;
  }
  return 1;
}

function getDimensionEntityInfo(row, dimension) {
  if (dimension === "artist") {
    const artist = row.artist || "Unknown Artist";
    return { key: artist, primary: artist, secondary: null };
  }
  if (dimension === "track") {
    const track = row.track || "Unknown Track";
    const artist = row.artist || "Unknown Artist";
    return { key: `${track}|||${artist}`, primary: track, secondary: artist };
  }
  if (dimension === "album") {
    const album = row.album && row.album.trim() ? row.album.trim() : "Single / Unspecified";
    const artist = row.artist || "Unknown Artist";
    return { key: `${album}|||${artist}`, primary: album, secondary: artist };
  }
  if (dimension === "genre") {
    const genre = row.genre && row.genre.trim() ? row.genre.trim() : "Unclassified";
    return { key: genre, primary: genre, secondary: null };
  }
  if (dimension === "decade") {
    const yr = Number(row.release_year);
    const decade = yr >= 1950 ? `${Math.floor(yr / 10) * 10}s` : "Unknown Era";
    return { key: decade, primary: decade, secondary: null };
  }
  if (dimension === "country") {
    const country = row.country_code && row.country_code.trim() ? row.country_code.trim() : "Unknown";
    return { key: country, primary: country, secondary: null };
  }
  const artist = row.artist || "Unknown Artist";
  return { key: artist, primary: artist, secondary: null };
}

function buildCalendarBuckets(startDateStr, endDateStr, windowDays) {
  const start = parseCalendarDateUTC(startDateStr);
  const end = parseCalendarDateUTC(endDateStr);
  const buckets = [];
  if (end < start) return buckets;

  let cursor = new Date(start);
  let idx = 1;
  while (cursor <= end) {
    const bEnd = new Date(cursor);
    bEnd.setUTCDate(bEnd.getUTCDate() + windowDays - 1);
    const clampedEnd = bEnd > end ? new Date(end) : bEnd;
    const sISO = formatDateISO(cursor);
    const eISO = formatDateISO(clampedEnd);
    buckets.push({
      index: idx,
      code: `P${String(idx).padStart(2, "0")}`,
      startISO: sISO,
      endISO: eISO,
      shortDate: sISO === eISO ? formatShortLabel(cursor) : `${formatShortLabel(cursor)}–${formatShortLabel(clampedEnd)}`,
      counts: new Map(),
      totalValue: 0,
      items: []
    });
    cursor.setUTCDate(cursor.getUTCDate() + windowDays);
    idx++;
  }
  return buckets;
}

export function buildKpiSummary(scrobbles, startDateStr, endDateStr) {
  const calendarDays = countInclusiveCalendarDays(startDateStr, endDateStr);
  const totalPlays = scrobbles.length;
  let totalMinutes = 0;

  const artistCounts = new Map();
  const trackCounts = new Map();
  const genreCounts = new Map();
  const decadeCounts = new Map();
  const countryCounts = new Map();
  const hourCounts = new Array(24).fill(0);
  let nightPlays = 0;

  for (const row of scrobbles) {
    totalMinutes += getRowValue(row, "minutes");
    const artist = row.artist || "Unknown";
    const track = `${row.track || "Unknown"} — ${artist}`;
    const genre = row.genre && row.genre.trim() ? row.genre.trim() : null;
    const yr = Number(row.release_year);
    const decade = yr >= 1950 ? `${Math.floor(yr / 10) * 10}s` : null;
    const country = row.country_code && row.country_code.trim() ? row.country_code.trim() : null;

    artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
    trackCounts.set(track, (trackCounts.get(track) || 0) + 1);
    if (genre) genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
    if (decade) decadeCounts.set(decade, (decadeCounts.get(decade) || 0) + 1);
    if (country) countryCounts.set(country, (countryCounts.get(country) || 0) + 1);

    if (row.played_at) {
      const m = String(row.played_at).match(/T(\d{2}):| (\d{2}):/);
      if (m) {
        const hr = Number(m[1] ?? m[2]);
        if (hr >= 0 && hr < 24) {
          hourCounts[hr]++;
          if (hr >= 22 || hr <= 4) nightPlays++;
        }
      }
    }
  }

  const pickTop = (map, fallback = "N/A") => {
    const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    return sorted.length ? { name: sorted[0][0], count: sorted[0][1] } : { name: fallback, count: 0 };
  };

  let peakHour = 0;
  hourCounts.forEach((c, h) => {
    if (c > hourCounts[peakHour]) peakHour = h;
  });

  return {
    calendarDays,
    totalPlays,
    totalMinutes,
    totalHours: totalMinutes / 60,
    avgPlaysPerCalendarDay: totalPlays / calendarDays,
    avgMinutesPerCalendarDay: totalMinutes / calendarDays,
    uniqueArtistsCount: artistCounts.size,
    uniqueTracksCount: trackCounts.size,
    fixationRatio: trackCounts.size > 0 ? totalPlays / trackCounts.size : 0,
    nightSharePct: totalPlays > 0 ? Math.round((nightPlays / totalPlays) * 100) : 0,
    peakHourLabel: `${String(peakHour).padStart(2, "0")}:00`,
    topArtist: pickTop(artistCounts),
    topGenre: pickTop(genreCounts, "Unenriched"),
    topDecade: pickTop(decadeCounts, "Unenriched"),
    topCountry: pickTop(countryCounts, "Unenriched")
  };
}

export function buildAlluvialDataset(scrobbles, metricUnit) {
  const decadeMap = new Map();
  const countryMap = new Map();
  const genreMap = new Map();
  const flow12 = new Map();
  const flow23 = new Map();

  for (const row of scrobbles) {
    const val = getRowValue(row, metricUnit);
    const yr = Number(row.release_year);
    const decade = yr >= 1950 ? `${Math.floor(yr / 10) * 10}s` : "Unknown Era";
    const country = row.country_code && row.country_code.trim() ? row.country_code.trim() : "Unknown";
    const genre = row.genre && row.genre.trim() ? row.genre.trim() : "Unclassified";

    decadeMap.set(decade, (decadeMap.get(decade) || 0) + val);
    countryMap.set(country, (countryMap.get(country) || 0) + val);
    genreMap.set(genre, (genreMap.get(genre) || 0) + val);

    const k12 = `${decade}||${country}`;
    const k23 = `${country}||${genre}`;
    flow12.set(k12, (flow12.get(k12) || 0) + val);
    flow23.set(k23, (flow23.get(k23) || 0) + val);
  }

  const topNodes = (map, limit = 6) =>
    Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([name, value]) => ({ name, value }));

  const s1 = topNodes(decadeMap, 6);
  const s2 = topNodes(countryMap, 6);
  const s3 = topNodes(genreMap, 7);

  const s1Set = new Set(s1.map((x) => x.name));
  const s2Set = new Set(s2.map((x) => x.name));
  const s3Set = new Set(s3.map((x) => x.name));

  const links12 = [];
  for (const [k, value] of flow12.entries()) {
    const [from, to] = k.split("||");
    if (s1Set.has(from) && s2Set.has(to)) links12.push({ from, to, value });
  }

  const links23 = [];
  for (const [k, value] of flow23.entries()) {
    const [from, to] = k.split("||");
    if (s2Set.has(from) && s3Set.has(to)) links23.push({ from, to, value });
  }

  return {
    type: "alluvial",
    stages: [s1, s2, s3],
    flows12: links12,
    flows23: links23
  };
}

export function buildChordDataset(scrobbles, metricUnit) {
  const pairMap = new Map();
  const countryTotals = new Map();
  const genreTotals = new Map();

  for (const row of scrobbles) {
    const val = getRowValue(row, metricUnit);
    const country = row.country_code && row.country_code.trim() ? row.country_code.trim() : "Unknown";
    const genre = row.genre && row.genre.trim() ? row.genre.trim() : "Unclassified";

    countryTotals.set(country, (countryTotals.get(country) || 0) + val);
    genreTotals.set(genre, (genreTotals.get(genre) || 0) + val);
    const key = `${country}||${genre}`;
    pairMap.set(key, (pairMap.get(key) || 0) + val);
  }

  const countries = Array.from(countryTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, value]) => ({ name, value }));

  const genres = Array.from(genreTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7)
    .map(([name, value]) => ({ name, value }));

  return {
    type: "chord",
    chordCountries: countries,
    chordGenres: genres,
    chordPairs: pairMap
  };
}

export function buildCircadianDataset(scrobbles, metricUnit) {
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, value: 0 }));
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const matrix = Array.from({ length: 7 }, (_, d) => ({
    dayIndex: d,
    dayName: dayNames[d],
    hours: new Array(24).fill(0)
  }));

  for (const row of scrobbles) {
    const val = getRowValue(row, metricUnit);
    if (!row.played_at) continue;
    const m = String(row.played_at).match(/(\d{4}-\d{2}-\d{2})[T ](\d{2}):/);
    if (!m) continue;
    const dateObj = parseCalendarDateUTC(m[1]);
    const dow = dateObj.getUTCDay();
    const hr = Number(m[2]);
    if (hr >= 0 && hr < 24) {
      hourly[hr].value += val;
      matrix[dow].hours[hr] += val;
    }
  }

  return {
    type: "circadian",
    hourly,
    matrix
  };
}

export function buildBlockDataset(scrobbles, globalState, block) {
  const { startDate, endDate, metricUnit } = globalState;
  const dimension = block.dimension || "artist";
  const topN = Math.max(1, Number(block.topN) || 5);
  const windowDays = Math.max(1, Number(block.windowDays) || 3);

  if (dimension === "kpi") {
    return { type: "kpi", kpi: buildKpiSummary(scrobbles, startDate, endDate) };
  }
  if (dimension === "decade" && block.model === "alluvial") {
    return buildAlluvialDataset(scrobbles, metricUnit);
  }
  if (dimension === "country" && block.model === "chord") {
    return buildChordDataset(scrobbles, metricUnit);
  }
  if (dimension === "circadian") {
    return buildCircadianDataset(scrobbles, metricUnit);
  }

  const buckets = buildCalendarBuckets(startDate, endDate, windowDays);
  const globalTotals = new Map();
  const entityDetails = new Map();
  let grandTotalValue = 0;

  for (const row of scrobbles) {
    const d = String(row.played_date || "").slice(0, 10);
    if (!d) continue;
    const info = getDimensionEntityInfo(row, dimension);
    if (!entityDetails.has(info.key)) {
      entityDetails.set(info.key, { primary: info.primary, secondary: info.secondary });
    }

    const val = getRowValue(row, metricUnit);
    globalTotals.set(info.key, (globalTotals.get(info.key) || 0) + val);
    grandTotalValue += val;

    for (const b of buckets) {
      if (d >= b.startISO && d <= b.endISO) {
        b.counts.set(info.key, (b.counts.get(info.key) || 0) + val);
        b.totalValue += val;
        break;
      }
    }
  }

  const appearanceCount = new Map();
  let globalMaxItemValue = 1;
  let maxPeriodTotal = 1;

  for (const b of buckets) {
    if (b.totalValue > maxPeriodTotal) maxPeriodTotal = b.totalValue;
    const sorted = Array.from(b.counts.entries())
      .sort((a, b2) => b2[1] - a[1] || a[0].localeCompare(b2[0]))
      .slice(0, topN);

    b.items = sorted.map(([entity, value], idx) => {
      if (value > globalMaxItemValue) globalMaxItemValue = value;
      appearanceCount.set(entity, (appearanceCount.get(entity) || 0) + 1);
      return {
        rank: idx + 1,
        entity,
        value,
        periode: b.code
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
    entityDetails,
    periods: buckets,
    transitions,
    recurringEntities,
    rankedTotals,
    grandTotalValue,
    globalMaxItemValue,
    maxPeriodTotal
  };
}
