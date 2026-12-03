/* ==========================================================================
   NEECAP // MUSIC — Analytical Aggregation Engine (Phase 3)
   ========================================================================== */

(function (global) {
  "use strict";

  const DEFAULT_ALIASES = {
    "my chemical romance": "MCR",
    "red hot chili peppers": "RHCP",
    "cigarettes after sex": "CAS",
    "queens of the stone age": "QOTSA",
    "system of a down": "SOAD",
    "rage against the machine": "RATM",
    "the smashing pumpkins": "TSP",
    "foo fighters": "FOO",
    "tame impala": "TAME IMPALA",
    "the marias": "THE MARÍAS",
    "the marías": "THE MARÍAS",
  };

  function formatArtistLabel(name, useAliases) {
    const clean = String(name || "UNKNOWN").trim();
    if (!useAliases) return clean;
    const key = clean.toLowerCase();
    return DEFAULT_ALIASES[key] || clean;
  }

  function parseDateKey(dateStr) {
    const parts = String(dateStr || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return Date.UTC(parts[0], parts[1] - 1, parts[2]);
  }

  function formatUtcDate(ms) {
    const d = new Date(ms);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function toWitaDateKey(isoStr) {
    if (!isoStr) return "";
    try {
      const dt = new Date(isoStr);
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Makassar",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(dt);
      const y = parts.find((p) => p.type === "year")?.value || "";
      const m = parts.find((p) => p.type === "month")?.value || "";
      const d = parts.find((p) => p.type === "day")?.value || "";
      return y && m && d ? `${y}-${m}-${d}` : String(isoStr).slice(0, 10);
    } catch (_e) {
      return String(isoStr).slice(0, 10);
    }
  }

  function toWitaHour(isoStr) {
    if (!isoStr) return 0;
    try {
      const dt = new Date(isoStr);
      const hr = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Makassar",
        hour: "2-digit",
        hour12: false,
      }).format(dt);
      const num = Number(hr);
      return Number.isFinite(num) ? num % 24 : 0;
    } catch (_e) {
      return 0;
    }
  }

  /* ------------------------------------------------------------------------
     Fetch Full Filtered Scrobble Stream via Paginated /api/explorer
     ------------------------------------------------------------------------ */
  async function fetchScrobbleStream(rangeParams) {
    const base = new URLSearchParams(rangeParams ? rangeParams.toString() : "");
    base.set("page", "1");
    base.set("pageSize", "250");
    base.set("sortBy", "listened_at");
    base.set("sortDir", "asc");

    const firstRes = await fetch(`/api/explorer?${base.toString()}`, {
      headers: { Accept: "application/json" },
    });
    const firstJson = await firstRes.json();
    if (!firstRes.ok) {
      throw new Error(firstJson.error || `HTTP ${firstRes.status}`);
    }

    const allRows = Array.isArray(firstJson.rows) ? [...firstJson.rows] : [];
    const totalPages = Math.min(Number(firstJson.totalPages) || 1, 40);

    if (totalPages > 1) {
      const batchSize = 4;
      for (let start = 2; start <= totalPages; start += batchSize) {
        const promises = [];
        for (let p = start; p < start + batchSize && p <= totalPages; p += 1) {
          const pParams = new URLSearchParams(base.toString());
          pParams.set("page", String(p));
          promises.push(
            fetch(`/api/explorer?${pParams.toString()}`, {
              headers: { Accept: "application/json" },
            }).then((r) => r.json())
          );
        }
        const results = await Promise.all(promises);
        results.forEach((chunk) => {
          if (chunk && Array.isArray(chunk.rows)) {
            allRows.push(...chunk.rows);
          }
        });
      }
    }

    return allRows;
  }

  /* ------------------------------------------------------------------------
     Build Period Buckets (For S-Sankey, Inverted-S Sankey, Streamgraph, Bump)
     ------------------------------------------------------------------------ */
  function buildPeriodBuckets(scrobbles, options) {
    const bucketDays = Math.max(1, Number(options.bucketDays) || 3);
    const topN = Math.max(3, Number(options.topN) || 5);
    const useAliases = options.useAliases !== false;

    const dated = scrobbles
      .map((row) => {
        const dKey = row.played_date ? String(row.played_date).slice(0, 10) : toWitaDateKey(row.listened_at);
        return {
          ...row,
          _dateKey: dKey,
          _utcMs: parseDateKey(dKey),
        };
      })
      .filter((r) => r._utcMs !== null)
      .sort((a, b) => a._utcMs - b._utcMs);

    if (!dated.length) {
      return { periods: [], links: [], variables: [], dateSpan: "NO DATA" };
    }

    const minMs = dated[0]._utcMs;
    const maxMs = dated[dated.length - 1]._utcMs;
    const minDateObj = new Date(minMs);
    // Align Day 1 of month if span is within a single month window (e.g., Nov 2..30 -> Day 1..30)
    const alignedStartMs =
      minDateObj.getUTCDate() <= 3 && (maxMs - minMs) / 86400000 <= 32
        ? Date.UTC(minDateObj.getUTCFullYear(), minDateObj.getUTCMonth(), 1)
        : minMs;

    const dayMs = 86400000;
    const totalSpanDays = Math.max(1, Math.floor((maxMs - alignedStartMs) / dayMs) + 1);
    const periodCount = Math.min(Math.ceil(totalSpanDays / bucketDays), 16);

    const periods = [];
    const globalArtistCounts = new Map();

    for (let idx = 0; idx < periodCount; idx += 1) {
      const pStart = alignedStartMs + idx * bucketDays * dayMs;
      const pEnd = pStart + (bucketDays - 1) * dayMs;
      const startDayNum = idx * bucketDays + 1;
      const endDayNum = (idx + 1) * bucketDays;

      const slice = dated.filter((r) => r._utcMs >= pStart && r._utcMs <= pEnd);
      const counts = new Map();
      slice.forEach((r) => {
        const raw = String(r.artist_name || "Unknown").trim();
        counts.set(raw, (counts.get(raw) || 0) + 1);
        globalArtistCounts.set(raw, (globalArtistCounts.get(raw) || 0) + 1);
      });

      const ranked = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, topN)
        .map(([rawName, count], rankIdx) => ({
          rawName,
          label: formatArtistLabel(rawName, useAliases),
          count,
          rank: rankIdx + 1,
        }));

      periods.push({
        index: idx,
        code: `P${String(idx + 1).padStart(2, "0")}`,
        dayRangeLabel: bucketDays === 1 ? `DAY ${startDayNum}` : `D${startDayNum}–D${endDayNum}`,
        dateLabel: `${formatUtcDate(pStart).slice(5)} → ${formatUtcDate(pEnd).slice(5)}`,
        totalPlays: slice.length,
        items: ranked,
      });
    }

    // Build inter-period continuity links for identical artists in adjacent periods
    const links = [];
    for (let i = 0; i < periods.length - 1; i += 1) {
      const cur = periods[i];
      const nxt = periods[i + 1];
      cur.items.forEach((srcItem, srcIdx) => {
        const tgtIdx = nxt.items.findIndex((t) => t.rawName.toLowerCase() === srcItem.rawName.toLowerCase());
        if (tgtIdx !== -1) {
          links.push({
            fromPeriod: i,
            toPeriod: i + 1,
            fromSlot: srcIdx,
            toSlot: tgtIdx,
            rawName: srcItem.rawName,
            label: srcItem.label,
            weight: Math.min(srcItem.count, nxt.items[tgtIdx].count),
          });
        }
      });
    }

    const variables = Array.from(globalArtistCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([rawName]) => formatArtistLabel(rawName, useAliases));

    return {
      periods,
      links,
      variables,
      dateSpan: `${formatUtcDate(alignedStartMs)} → ${formatUtcDate(maxMs)}`,
    };
  }

  /* ------------------------------------------------------------------------
     Model 03: Alluvial Genre -> Artist -> Album
     ------------------------------------------------------------------------ */
  function buildAlluvialData(scrobbles, options) {
    const topN = Math.max(5, Number(options.topN) || 8);
    const useAliases = options.useAliases !== false;

    const genreCounts = new Map();
    const artistCounts = new Map();
    const albumCounts = new Map();
    const gaLinks = new Map();
    const aaLinks = new Map();

    scrobbles.forEach((r) => {
      const genre = String(r.primary_genre || "UNCLASSIFIED").toUpperCase();
      const artist = formatArtistLabel(r.artist_name || "Unknown", useAliases);
      const rawAlbum = String(r.album_name || "Single / Unspecified").trim();
      const album = rawAlbum.toLowerCase().includes("single / unspecified") ? "SINGLES / EP" : rawAlbum;

      genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
      artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
      albumCounts.set(album, (albumCounts.get(album) || 0) + 1);

      const gaKey = `${genre}|||${artist}`;
      gaLinks.set(gaKey, (gaLinks.get(gaKey) || 0) + 1);

      const aaKey = `${artist}|||${album}`;
      aaLinks.set(aaKey, (aaLinks.get(aaKey) || 0) + 1);
    });

    const topGenres = Array.from(genreCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, Math.min(topN, 8))
      .map(([name, count]) => ({ name, count }));

    const topArtists = Array.from(artistCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([name, count]) => ({ name, count }));

    const topAlbums = Array.from(albumCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([name, count]) => ({ name, count }));

    const gSet = new Set(topGenres.map((g) => g.name));
    const aSet = new Set(topArtists.map((a) => a.name));
    const alSet = new Set(topAlbums.map((al) => al.name));

    const leftFlows = [];
    gaLinks.forEach((weight, key) => {
      const [source, target] = key.split("|||");
      if (gSet.has(source) && aSet.has(target)) {
        leftFlows.push({ source, target, weight });
      }
    });

    const rightFlows = [];
    aaLinks.forEach((weight, key) => {
      const [source, target] = key.split("|||");
      if (aSet.has(source) && alSet.has(target)) {
        rightFlows.push({ source, target, weight });
      }
    });

    return {
      genres: topGenres,
      artists: topArtists,
      albums: topAlbums,
      leftFlows,
      rightFlows,
      variables: topArtists.map((a) => a.name),
    };
  }

  /* ------------------------------------------------------------------------
     Model 04: Streamgraph Across Time Buckets
     ------------------------------------------------------------------------ */
  function buildStreamgraphData(scrobbles, options) {
    const topN = Math.min(Math.max(4, Number(options.topN) || 6), 10);
    const bucketDays = Math.max(1, Number(options.bucketDays) || 3);
    const useAliases = options.useAliases !== false;

    const totalCounts = new Map();
    const dated = scrobbles
      .map((r) => {
        const dKey = r.played_date ? String(r.played_date).slice(0, 10) : toWitaDateKey(r.listened_at);
        const label = formatArtistLabel(r.artist_name || "Unknown", useAliases);
        totalCounts.set(label, (totalCounts.get(label) || 0) + 1);
        return { _utcMs: parseDateKey(dKey), label };
      })
      .filter((r) => r._utcMs !== null)
      .sort((a, b) => a._utcMs - b._utcMs);

    const seriesNames = Array.from(totalCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([name]) => name);

    if (!dated.length || !seriesNames.length) {
      return { buckets: [], seriesNames: [], variables: [] };
    }

    const minMs = dated[0]._utcMs;
    const maxMs = dated[dated.length - 1]._utcMs;
    const dayMs = 86400000;
    const spanDays = Math.max(1, Math.floor((maxMs - minMs) / dayMs) + 1);
    const bucketCount = Math.min(Math.max(2, Math.ceil(spanDays / bucketDays)), 24);

    const buckets = [];
    for (let i = 0; i < bucketCount; i += 1) {
      const bStart = minMs + i * bucketDays * dayMs;
      const bEnd = bStart + (bucketDays - 1) * dayMs;
      const values = {};
      seriesNames.forEach((s) => {
        values[s] = 0;
      });
      dated.forEach((r) => {
        if (r._utcMs >= bStart && r._utcMs <= bEnd && Object.prototype.hasOwnProperty.call(values, r.label)) {
          values[r.label] += 1;
        }
      });
      buckets.push({
        label: formatUtcDate(bStart).slice(5),
        values,
      });
    }

    return {
      buckets,
      seriesNames,
      variables: seriesNames,
    };
  }

  /* ------------------------------------------------------------------------
     Model 05: Radial 24-Hour Clock Histogram
     ------------------------------------------------------------------------ */
  function buildRadialClockData(scrobbles, options) {
    const useAliases = options.useAliases !== false;
    const hours = Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      count: 0,
      artistMap: new Map(),
    }));

    scrobbles.forEach((r) => {
      const h = toWitaHour(r.listened_at);
      const label = formatArtistLabel(r.artist_name || "Unknown", useAliases);
      hours[h].count += 1;
      hours[h].artistMap.set(label, (hours[h].artistMap.get(label) || 0) + 1);
    });

    const formatted = hours.map((h) => {
      let topArtist = "—";
      let topArtistCount = 0;
      h.artistMap.forEach((cnt, name) => {
        if (cnt > topArtistCount) {
          topArtistCount = cnt;
          topArtist = name;
        }
      });
      return {
        hour: h.hour,
        count: h.count,
        topArtist,
      };
    });

    const maxCount = Math.max(...formatted.map((h) => h.count), 1);
    const peak = formatted.reduce((best, cur) => (cur.count > best.count ? cur : best), formatted[0]);

    return {
      hours: formatted,
      maxCount,
      peak,
      variables: ["MORNING (06–11)", "AFTERNOON (12–17)", "EVENING (18–23)", "LATE NIGHT (00–05)"],
    };
  }

  /* ------------------------------------------------------------------------
     Model 06: Calendar Activity Heatmap
     ------------------------------------------------------------------------ */
  function buildCalendarHeatmapData(scrobbles) {
    const dayCounts = new Map();
    scrobbles.forEach((r) => {
      const dKey = r.played_date ? String(r.played_date).slice(0, 10) : toWitaDateKey(r.listened_at);
      if (dKey) {
        dayCounts.set(dKey, (dayCounts.get(dKey) || 0) + 1);
      }
    });

    const keys = Array.from(dayCounts.keys()).sort();
    if (!keys.length) {
      return { cells: [], maxCount: 1, totalPlays: 0, activeDays: 0, variables: ["LOW INTENSITY", "HIGH INTENSITY"] };
    }

    const startMs = parseDateKey(keys[0]);
    const endMs = parseDateKey(keys[keys.length - 1]);
    const dayMs = 86400000;
    const totalDays = Math.min(Math.floor((endMs - startMs) / dayMs) + 1, 180);

    const cells = [];
    for (let i = 0; i < totalDays; i += 1) {
      const curMs = startMs + i * dayMs;
      const dateStr = formatUtcDate(curMs);
      const dt = new Date(curMs);
      cells.push({
        date: dateStr,
        dow: dt.getUTCDay(),
        count: dayCounts.get(dateStr) || 0,
      });
    }

    const maxCount = Math.max(...cells.map((c) => c.count), 1);
    return {
      cells,
      maxCount,
      totalPlays: scrobbles.length,
      activeDays: keys.length,
      variables: ["LOW INTENSITY", "HIGH INTENSITY"],
    };
  }

  /* ------------------------------------------------------------------------
     Model 07: Squarified Artist-Album Treemap
     ------------------------------------------------------------------------ */
  function buildTreemapData(scrobbles, options) {
    const topN = Math.min(Math.max(5, Number(options.topN) || 8), 14);
    const useAliases = options.useAliases !== false;

    const artistMap = new Map();
    scrobbles.forEach((r) => {
      const artist = formatArtistLabel(r.artist_name || "Unknown", useAliases);
      const album = String(r.album_name || "Single / Unspecified").trim();
      if (!artistMap.has(artist)) {
        artistMap.set(artist, { name: artist, count: 0, albums: new Map() });
      }
      const entry = artistMap.get(artist);
      entry.count += 1;
      entry.albums.set(album, (entry.albums.get(album) || 0) + 1);
    });

    const nodes = Array.from(artistMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, topN)
      .map((entry) => {
        const topAlbum = Array.from(entry.albums.entries()).sort((a, b) => b[1] - a[1])[0];
        return {
          name: entry.name,
          count: entry.count,
          topAlbum: topAlbum ? topAlbum[0] : "",
        };
      });

    return {
      nodes,
      total: nodes.reduce((s, n) => s + n.count, 0),
      variables: nodes.map((n) => n.name),
    };
  }

  /* ------------------------------------------------------------------------
     Model 08: Chord Transition Matrix (Sequential Artist Co-Occurrence)
     ------------------------------------------------------------------------ */
  function buildChordData(scrobbles, options) {
    const topN = Math.min(Math.max(5, Number(options.topN) || 8), 10);
    const useAliases = options.useAliases !== false;

    const sorted = [...scrobbles].sort((a, b) =>
      String(a.listened_at || "").localeCompare(String(b.listened_at || ""))
    );

    const artistCounts = new Map();
    sorted.forEach((r) => {
      const label = formatArtistLabel(r.artist_name || "Unknown", useAliases);
      artistCounts.set(label, (artistCounts.get(label) || 0) + 1);
    });

    const nodes = Array.from(artistCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([name, count]) => ({ name, count }));

    const indexMap = new Map(nodes.map((n, idx) => [n.name, idx]));
    const matrix = Array.from({ length: nodes.length }, () => Array(nodes.length).fill(0));

    for (let i = 0; i < sorted.length - 1; i += 1) {
      const a1 = formatArtistLabel(sorted[i].artist_name || "Unknown", useAliases);
      const a2 = formatArtistLabel(sorted[i + 1].artist_name || "Unknown", useAliases);
      if (a1 === a2) continue;
      const idx1 = indexMap.get(a1);
      const idx2 = indexMap.get(a2);
      if (idx1 !== undefined && idx2 !== undefined) {
        matrix[idx1][idx2] += 1;
        matrix[idx2][idx1] += 1;
      }
    }

    return {
      nodes,
      matrix,
      variables: nodes.map((n) => n.name),
    };
  }

  /* ------------------------------------------------------------------------
     Model 09: Bump Rank Trajectory Chart
     ------------------------------------------------------------------------ */
  function buildBumpData(scrobbles, options) {
    const topN = Math.min(Math.max(5, Number(options.topN) || 6), 8);
    const bucketDays = Math.max(1, Number(options.bucketDays) || 3);
    const useAliases = options.useAliases !== false;

    const rawBuckets = buildPeriodBuckets(scrobbles, {
      bucketDays,
      topN: 25,
      useAliases,
    });

    const overallCounts = new Map();
    scrobbles.forEach((r) => {
      const label = formatArtistLabel(r.artist_name || "Unknown", useAliases);
      overallCounts.set(label, (overallCounts.get(label) || 0) + 1);
    });

    const trackedArtists = Array.from(overallCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([name]) => name);

    const activePeriods = rawBuckets.periods.filter((p) => p.totalPlays > 0);
    const series = trackedArtists.map((artistName) => {
      const points = activePeriods.map((p, pIdx) => {
        const found = p.items.find((it) => it.label === artistName);
        return {
          periodIndex: pIdx,
          periodLabel: p.dayRangeLabel,
          rank: found && found.rank <= topN ? found.rank : null,
          count: found ? found.count : 0,
        };
      });
      return { name: artistName, points };
    });

    return {
      periods: activePeriods,
      series,
      maxRank: topN,
      variables: trackedArtists,
    };
  }

  /* ------------------------------------------------------------------------
     Model 10: 9:16 Editorial Summary Poster Data
     ------------------------------------------------------------------------ */
  function buildPosterData(scrobbles, dashboard, options) {
    const useAliases = options.useAliases !== false;
    const summary = (dashboard && dashboard.summary) || {};
    const topArtists = ((dashboard && dashboard.top_artists) || []).slice(0, 5).map((a, idx) => ({
      rank: idx + 1,
      name: formatArtistLabel(a.artist_name, useAliases),
      count: Number(a.play_count) || 0,
      genre: a.primary_genre || "",
    }));

    const topTracks = ((dashboard && dashboard.top_tracks) || []).slice(0, 5).map((t, idx) => ({
      rank: idx + 1,
      name: t.track_name,
      artist: formatArtistLabel(t.artist_name, useAliases),
      count: Number(t.play_count) || 0,
      release_mbid: t.release_mbid || "",
      cover_art_thumb_250: t.cover_art_thumb_250 || "",
    }));

    const clock = buildRadialClockData(scrobbles, options);

    return {
      totalScrobbles: Number(summary.total_scrobbles) || scrobbles.length,
      totalHours: ((Number(summary.total_duration_ms) || 0) / 3600000).toFixed(1),
      uniqueArtists: Number(summary.unique_artists) || 0,
      uniqueTracks: Number(summary.unique_tracks) || 0,
      activeDays: Number(summary.active_days) || 0,
      dateSpan:
        summary.earliest_date && summary.latest_date
          ? `${summary.earliest_date} — ${summary.latest_date}`
          : "WITA TELEMETRY",
      peakHour: `${String(clock.peak.hour).padStart(2, "0")}:00 WITA`,
      topArtists,
      topTracks,
      variables: topArtists.map((a) => a.name),
    };
  }

  global.NeecapAggregator = {
    fetchScrobbleStream,
    buildPeriodBuckets,
    buildAlluvialData,
    buildStreamgraphData,
    buildRadialClockData,
    buildCalendarHeatmapData,
    buildTreemapData,
    buildChordData,
    buildBumpData,
    buildPosterData,
  };
})(window);
