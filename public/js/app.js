/* ==========================================================================
   NEECAP // MUSIC — Centralized Vanilla JS State & Telemetry Controller
   ========================================================================== */

(function () {
  "use strict";

  const AppState = {
    view: "dashboard",
    range: {
      days: "all",
      from: "",
      to: "",
    },
    dashboard: {
      data: null,
      hideUnspecifiedAlbums: true,
    },
    explorer: {
      page: 1,
      pageSize: 50,
      sortBy: "listened_at",
      sortDir: "desc",
      q: "",
      artist: "",
      total: 0,
      totalPages: 1,
      rows: [],
    },
  };

  const WEEKDAY_NAMES = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

  /* ------------------------------------------------------------------------
     Formatting Helpers
     ------------------------------------------------------------------------ */
  function formatInt(val) {
    const num = Number(val) || 0;
    return num.toLocaleString("en-US");
  }

  function formatHours(ms) {
    const totalMinutes = Math.round((Number(ms) || 0) / 60000);
    const hours = (totalMinutes / 60).toFixed(1);
    return `${hours} HRS`;
  }

  function formatDurationShort(ms) {
    const num = Number(ms);
    if (!num || num <= 0) return "—";
    const totalSec = Math.round(num / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${String(secs).padStart(2, "0")}`;
  }

  function formatTimestampWita(isoString) {
    if (!isoString) return "—";
    try {
      const dt = new Date(isoString);
      const formatter = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Makassar",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      return formatter.format(dt).replace(",", "");
    } catch (_err) {
      return String(isoString).slice(0, 16).replace("T", " ");
    }
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function buildRangeQueryParams() {
    const params = new URLSearchParams();
    if (AppState.range.from || AppState.range.to) {
      if (AppState.range.from) params.set("from", AppState.range.from);
      if (AppState.range.to) params.set("to", AppState.range.to);
    } else if (AppState.range.days && AppState.range.days !== "all") {
      params.set("days", AppState.range.days);
    }
    return params;
  }

  function resolveArtworkUrl(item) {
    if (item.release_mbid) {
      return `/api/artwork?release_mbid=${encodeURIComponent(item.release_mbid)}&size=250`;
    }
    if (item.cover_art_thumb_250) {
      return `/api/artwork?url=${encodeURIComponent(item.cover_art_thumb_250)}`;
    }
    return "";
  }

  function buildMonogram(text) {
    const clean = String(text || "NM").trim();
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }

  /* ------------------------------------------------------------------------
     API Client
     ------------------------------------------------------------------------ */
  async function apiGet(path) {
    const res = await fetch(path, {
      headers: { Accept: "application/json" },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function showGlobalError(message) {
    const banner = document.getElementById("globalErrorBanner");
    const msgEl = document.getElementById("globalErrorMessage");
    msgEl.textContent = message;
    banner.classList.remove("is-hidden");
  }

  function hideGlobalError() {
    document.getElementById("globalErrorBanner").classList.add("is-hidden");
  }

  /* ------------------------------------------------------------------------
     Health Check
     ------------------------------------------------------------------------ */
  async function loadHealth() {
    const dot = document.getElementById("healthDot");
    const text = document.getElementById("healthText");
    try {
      const data = await apiGet("/api/health");
      dot.classList.remove("is-err");
      dot.classList.add("is-ok");
      text.textContent = `ONLINE · ${formatInt(data.total_scrobbles)} SCROBBLES · WITA`;
    } catch (err) {
      dot.classList.remove("is-ok");
      dot.classList.add("is-err");
      text.textContent = `OFFLINE · ${err.message}`;
    }
  }

  /* ------------------------------------------------------------------------
     Dashboard View Rendering
     ------------------------------------------------------------------------ */
  async function loadDashboard() {
    hideGlobalError();
    const params = buildRangeQueryParams();
    const qs = params.toString();
    const url = qs ? `/api/dashboard?${qs}` : "/api/dashboard";

    try {
      const data = await apiGet(url);
      AppState.dashboard.data = data;
      renderDashboard(data);
    } catch (err) {
      showGlobalError(`Failed to load dashboard telemetry: ${err.message}`);
    }
  }

  function renderDashboard(data) {
    const summary = data.summary || {};
    const totalScrobbles = Number(summary.total_scrobbles) || 0;
    const totalMs = Number(summary.total_duration_ms) || 0;
    const uniqueArtists = Number(summary.unique_artists) || 0;
    const uniqueTracks = Number(summary.unique_tracks) || 0;
    const uniqueAlbums = Number(summary.unique_albums) || 0;
    const activeDays = Number(summary.active_days) || 0;

    document.getElementById("kpiTotalScrobbles").textContent = formatInt(totalScrobbles);
    document.getElementById("kpiDateSpan").textContent =
      summary.earliest_date && summary.latest_date
        ? `${summary.earliest_date} → ${summary.latest_date}`
        : "NO RECORDED DATES";

    document.getElementById("kpiTotalHours").textContent = formatHours(totalMs);
    const avgMinsPerDay = activeDays > 0 ? Math.round(totalMs / 60000 / activeDays) : 0;
    document.getElementById("kpiAvgDailyMins").textContent = `AVG ${formatInt(avgMinsPerDay)} MINS / ACTIVE DAY`;

    document.getElementById("kpiUniqueArtists").textContent = formatInt(uniqueArtists);
    const topArtist = (data.top_artists || [])[0];
    if (topArtist && totalScrobbles > 0) {
      const share = ((topArtist.play_count / totalScrobbles) * 100).toFixed(1);
      document.getElementById("kpiArtistConcentration").textContent =
        `#1 ${topArtist.artist_name.toUpperCase()} (${share}%)`;
    } else {
      document.getElementById("kpiArtistConcentration").textContent = "—";
    }

    document.getElementById("kpiUniqueTracks").textContent = formatInt(uniqueTracks);
    const replayRatio = uniqueTracks > 0 ? (totalScrobbles / uniqueTracks).toFixed(2) : "0.00";
    document.getElementById("kpiReplayRatio").textContent = `${replayRatio}X AVG PLAYS / TRACK`;

    document.getElementById("kpiUniqueAlbums").textContent = formatInt(uniqueAlbums);

    document.getElementById("kpiActiveDays").textContent = `${formatInt(activeDays)} DAYS`;
    const avgPlaysDay = activeDays > 0 ? (totalScrobbles / activeDays).toFixed(1) : "0.0";
    document.getElementById("kpiPlaysPerDay").textContent = `${avgPlaysDay} SCROBBLES / ACTIVE DAY`;

    renderDailyChart(data.daily_series || []);
    renderHourlyChart(data.hourly_distribution || []);
    renderWeekdayBars(data.weekday_distribution || []);
    renderGenreBars(data.genre_distribution || []);
    renderTopArtists(data.top_artists || []);
    renderTopTracks(data.top_tracks || []);
    renderTopAlbums(data.top_albums || []);
  }

  function renderDailyChart(series) {
    const container = document.getElementById("dailyChartContainer");
    const readout = document.getElementById("dailyChartReadout");

    if (!series.length) {
      container.innerHTML = `<div class="table-empty mono">NO DAILY SERIES DATA IN SELECTED WINDOW</div>`;
      readout.textContent = "NO DATA";
      return;
    }

    const width = 760;
    const height = 220;
    const padLeft = 38;
    const padRight = 14;
    const padTop = 18;
    const padBottom = 28;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxCount = Math.max(...series.map((d) => Number(d.play_count) || 0), 1);
    const avgCount =
      series.reduce((acc, d) => acc + (Number(d.play_count) || 0), 0) / series.length;
    const avgY = padTop + plotH - (avgCount / maxCount) * plotH;

    const stepX = series.length > 1 ? plotW / (series.length - 1) : plotW / 2;

    const points = series.map((d, idx) => {
      const val = Number(d.play_count) || 0;
      const x = series.length > 1 ? padLeft + idx * stepX : padLeft + plotW / 2;
      const y = padTop + plotH - (val / maxCount) * plotH;
      return { x, y, item: d };
    });

    const linePath = points
      .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(" ");

    const areaPath =
      `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
      `L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

    const gridTicks = [0, 0.5, 1].map((ratio) => {
      const y = padTop + plotH - ratio * plotH;
      const label = Math.round(ratio * maxCount);
      return `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="#1d2330" stroke-width="1" />
        <text x="${padLeft - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#626b7f" font-family="JetBrains Mono, monospace" font-size="9">${label}</text>
      `;
    }).join("");

    const hitWidth = Math.max(plotW / series.length, 6);
    const barsAndHits = points
      .map((p, idx) => {
        const barH = padTop + plotH - p.y;
        return `
          <rect x="${(p.x - 1.5).toFixed(1)}" y="${p.y.toFixed(1)}" width="3" height="${Math.max(barH, 1).toFixed(1)}" fill="rgba(0, 229, 255, 0.25)" />
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.6" fill="#00e5ff" />
          <rect
            class="daily-hit-zone"
            data-idx="${idx}"
            x="${(p.x - hitWidth / 2).toFixed(1)}"
            y="${padTop}"
            width="${hitWidth.toFixed(1)}"
            height="${plotH}"
            fill="transparent"
            style="cursor:crosshair"
          />
        `;
      })
      .join("");

    const firstDate = series[0].played_date;
    const midDate = series[Math.floor(series.length / 2)].played_date;
    const lastDate = series[series.length - 1].played_date;

    container.innerHTML = `
      <svg class="svg-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
        ${gridTicks}
        <line x1="${padLeft}" y1="${avgY.toFixed(1)}" x2="${width - padRight}" y2="${avgY.toFixed(1)}" stroke="#00e5ff" stroke-opacity="0.35" stroke-dasharray="4 4" stroke-width="1" />
        <path d="${areaPath}" fill="rgba(0, 229, 255, 0.08)" />
        <path d="${linePath}" fill="none" stroke="#00e5ff" stroke-width="1.75" />
        ${barsAndHits}
        <text x="${padLeft}" y="${height - 8}" fill="#626b7f" font-family="JetBrains Mono, monospace" font-size="9">${escapeHtml(firstDate)}</text>
        <text x="${(padLeft + plotW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="#626b7f" font-family="JetBrains Mono, monospace" font-size="9">${escapeHtml(midDate)}</text>
        <text x="${width - padRight}" y="${height - 8}" text-anchor="end" fill="#626b7f" font-family="JetBrains Mono, monospace" font-size="9">${escapeHtml(lastDate)}</text>
      </svg>
    `;

    readout.textContent = `AVG: ${avgCount.toFixed(1)} PLAYS/DAY · PEAK: ${maxCount}`;

    container.querySelectorAll(".daily-hit-zone").forEach((el) => {
      el.addEventListener("mouseenter", () => {
        const idx = Number(el.getAttribute("data-idx"));
        const d = series[idx];
        if (d) {
          const hrs = ((Number(d.total_duration_ms) || 0) / 3600000).toFixed(1);
          readout.textContent = `${d.played_date} · ${d.play_count} PLAYS · ${d.unique_artists} ARTISTS · ${hrs}H`;
        }
      });
    });
  }

  function renderHourlyChart(hourlyRows) {
    const container = document.getElementById("hourlyChartContainer");
    const peakEl = document.getElementById("hourlyPeakReadout");

    const map = new Map();
    hourlyRows.forEach((r) => map.set(Number(r.hour_of_day), Number(r.play_count) || 0));

    const hours = Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      count: map.get(h) || 0,
    }));

    const maxCount = Math.max(...hours.map((h) => h.count), 1);
    const peakHour = hours.reduce((best, cur) => (cur.count > best.count ? cur : best), hours[0]);
    peakEl.textContent = `PEAK: ${String(peakHour.hour).padStart(2, "0")}:00 (${peakHour.count})`;

    const width = 440;
    const height = 220;
    const padLeft = 10;
    const padRight = 10;
    const padTop = 18;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const slotW = plotW / 24;
    const barW = Math.max(slotW - 4, 4);

    const barsSvg = hours
      .map((h) => {
        const barH = (h.count / maxCount) * plotH;
        const x = padLeft + h.hour * slotW + (slotW - barW) / 2;
        const y = padTop + plotH - barH;
        const isPeak = h.count === peakHour.count && h.count > 0;
        const fill = isPeak ? "#00e5ff" : "rgba(0, 229, 255, 0.35)";
        const label = h.hour % 3 === 0 ? String(h.hour).padStart(2, "0") : "";
        return `
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(barH, 2).toFixed(1)}" fill="${fill}">
            <title>${String(h.hour).padStart(2, "0")}:00 WITA — ${h.count} plays</title>
          </rect>
          ${label ? `<text x="${(x + barW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="#626b7f" font-family="JetBrains Mono, monospace" font-size="9">${label}</text>` : ""}
        `;
      })
      .join("");

    container.innerHTML = `
      <svg class="svg-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
        <line x1="${padLeft}" y1="${padTop + plotH}" x2="${width - padRight}" y2="${padTop + plotH}" stroke="#1d2330" stroke-width="1" />
        ${barsSvg}
      </svg>
    `;
  }

  function renderWeekdayBars(rows) {
    const container = document.getElementById("weekdayListContainer");
    const map = new Map();
    rows.forEach((r) => map.set(Number(r.day_of_week), Number(r.play_count) || 0));

    const ordered = WEEKDAY_NAMES.map((name, idx) => ({
      name,
      count: map.get(idx) || 0,
    }));
    const maxVal = Math.max(...ordered.map((d) => d.count), 1);

    container.innerHTML = ordered
      .map((d) => {
        const pct = ((d.count / maxVal) * 100).toFixed(1);
        return `
          <div class="bar-row">
            <span class="bar-row-label mono">${d.name}</span>
            <div class="bar-track">
              <div class="bar-fill" style="width:${pct}%"></div>
            </div>
            <span class="bar-row-val mono">${formatInt(d.count)}</span>
          </div>
        `;
      })
      .join("");
  }

  function renderGenreBars(rows) {
    const container = document.getElementById("genreListContainer");
    const top12 = rows.slice(0, 12);
    if (!top12.length) {
      container.innerHTML = `<div class="table-empty mono">NO GENRE DATA AVAILABLE</div>`;
      return;
    }
    const maxVal = Math.max(...top12.map((g) => Number(g.play_count) || 0), 1);

    container.innerHTML = top12
      .map((g) => {
        const count = Number(g.play_count) || 0;
        const pct = ((count / maxVal) * 100).toFixed(1);
        const isUnclassified = String(g.genre).toLowerCase() === "unclassified";
        return `
          <div class="bar-row">
            <span class="bar-row-label">${escapeHtml(String(g.genre).toUpperCase())}</span>
            <div class="bar-track">
              <div class="bar-fill ${isUnclassified ? "is-muted" : ""}" style="width:${pct}%"></div>
            </div>
            <span class="bar-row-val mono">${formatInt(count)}</span>
          </div>
        `;
      })
      .join("");
  }

  function renderTopArtists(artists) {
    const container = document.getElementById("topArtistsList");
    if (!artists.length) {
      container.innerHTML = `<div class="table-empty mono">NO ARTIST DATA</div>`;
      return;
    }

    container.innerHTML = artists
      .map((item, idx) => {
        const rank = String(idx + 1).padStart(2, "0");
        const metaParts = [];
        if (item.primary_genre) metaParts.push(String(item.primary_genre).toUpperCase());
        if (item.country_code) metaParts.push(String(item.country_code).toUpperCase());
        const metaText = metaParts.length ? metaParts.join(" · ") : "ARTIST PROFILE";
        const hrs = ((Number(item.total_duration_ms) || 0) / 3600000).toFixed(1);

        return `
          <div class="entity-row" data-filter-artist="${escapeHtml(item.artist_name)}">
            <span class="entity-rank mono">${rank}</span>
            <div class="entity-main">
              <div class="entity-title">${escapeHtml(item.artist_name)}</div>
              <div class="entity-meta mono">${escapeHtml(metaText)}</div>
            </div>
            <div class="entity-metric">
              <div class="entity-plays mono">${formatInt(item.play_count)}&times;</div>
              <div class="entity-submetric mono">${hrs}H</div>
            </div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll("[data-filter-artist]").forEach((row) => {
      row.addEventListener("click", () => {
        const artist = row.getAttribute("data-filter-artist");
        drillDownToExplorer({ artist, q: "" });
      });
    });
  }

  function renderTopTracks(tracks) {
    const container = document.getElementById("topTracksList");
    if (!tracks.length) {
      container.innerHTML = `<div class="table-empty mono">NO TRACK DATA</div>`;
      return;
    }

    container.innerHTML = tracks
      .map((item, idx) => {
        const rank = String(idx + 1).padStart(2, "0");
        const artUrl = resolveArtworkUrl(item);
        const monogram = escapeHtml(buildMonogram(item.artist_name));
        const sub = item.album_name
          ? `${item.artist_name} — ${item.album_name}`
          : item.artist_name;

        return `
          <div class="entity-row has-art" data-filter-track="${escapeHtml(item.track_name)}">
            <span class="entity-rank mono">${rank}</span>
            <div class="art-thumb">
              ${
                artUrl
                  ? `<img src="${artUrl}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" /><span class="art-fallback" style="display:none">${monogram}</span>`
                  : `<span class="art-fallback">${monogram}</span>`
              }
            </div>
            <div class="entity-main">
              <div class="entity-title">${escapeHtml(item.track_name)}</div>
              <div class="entity-meta">${escapeHtml(sub)}</div>
            </div>
            <div class="entity-metric">
              <div class="entity-plays mono">${formatInt(item.play_count)}&times;</div>
            </div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll("[data-filter-track]").forEach((row) => {
      row.addEventListener("click", () => {
        const track = row.getAttribute("data-filter-track");
        drillDownToExplorer({ artist: "", q: track });
      });
    });
  }

  function renderTopAlbums(albums) {
    const container = document.getElementById("topAlbumsList");
    const filtered = AppState.dashboard.hideUnspecifiedAlbums
      ? albums.filter((a) => !String(a.album_name).toLowerCase().includes("single / unspecified"))
      : albums;

    if (!filtered.length) {
      container.innerHTML = `<div class="table-empty mono">NO ALBUM DATA IN FILTER</div>`;
      return;
    }

    container.innerHTML = filtered
      .map((item, idx) => {
        const rank = String(idx + 1).padStart(2, "0");
        const artUrl = resolveArtworkUrl(item);
        const monogram = escapeHtml(buildMonogram(item.album_name));
        const yearSuffix = item.release_year ? ` · ${item.release_year}` : "";

        return `
          <div class="entity-row has-art" data-filter-artist="${escapeHtml(item.artist_name)}">
            <span class="entity-rank mono">${rank}</span>
            <div class="art-thumb">
              ${
                artUrl
                  ? `<img src="${artUrl}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" /><span class="art-fallback" style="display:none">${monogram}</span>`
                  : `<span class="art-fallback">${monogram}</span>`
              }
            </div>
            <div class="entity-main">
              <div class="entity-title">${escapeHtml(item.album_name)}</div>
              <div class="entity-meta">${escapeHtml(item.artist_name)}${escapeHtml(yearSuffix)}</div>
            </div>
            <div class="entity-metric">
              <div class="entity-plays mono">${formatInt(item.play_count)}&times;</div>
            </div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll("[data-filter-artist]").forEach((row) => {
      row.addEventListener("click", () => {
        const artist = row.getAttribute("data-filter-artist");
        drillDownToExplorer({ artist, q: "" });
      });
    });
  }

  /* ------------------------------------------------------------------------
     Data Explorer View Rendering
     ------------------------------------------------------------------------ */
  function drillDownToExplorer({ artist = "", q = "" }) {
    AppState.explorer.artist = artist;
    AppState.explorer.q = q;
    AppState.explorer.page = 1;

    document.getElementById("explorerSearchInput").value = q;
    updateArtistChip();
    switchView("explorer");
  }

  function updateArtistChip() {
    const chip = document.getElementById("explorerArtistChip");
    const valEl = document.getElementById("explorerArtistChipValue");
    if (AppState.explorer.artist) {
      valEl.textContent = AppState.explorer.artist;
      chip.classList.remove("is-hidden");
    } else {
      chip.classList.add("is-hidden");
    }
  }

  async function loadExplorer() {
    hideGlobalError();
    const params = buildRangeQueryParams();
    params.set("page", String(AppState.explorer.page));
    params.set("pageSize", String(AppState.explorer.pageSize));
    params.set("sortBy", AppState.explorer.sortBy);
    params.set("sortDir", AppState.explorer.sortDir);

    if (AppState.explorer.q.trim()) {
      params.set("q", AppState.explorer.q.trim());
    }
    if (AppState.explorer.artist.trim()) {
      params.set("artist", AppState.explorer.artist.trim());
    }

    try {
      const data = await apiGet(`/api/explorer?${params.toString()}`);
      AppState.explorer.total = Number(data.total) || 0;
      AppState.explorer.totalPages = Number(data.totalPages) || 1;
      AppState.explorer.rows = data.rows || [];
      renderExplorerTable();
    } catch (err) {
      showGlobalError(`Failed to load explorer rows: ${err.message}`);
    }
  }

  function renderExplorerTable() {
    const tbody = document.getElementById("explorerTableBody");
    const infoEl = document.getElementById("explorerPaginationInfo");
    const { rows, page, pageSize, total, totalPages } = AppState.explorer;

    infoEl.textContent = `PAGE ${String(page).padStart(2, "0")} OF ${String(totalPages).padStart(2, "0")} · ${formatInt(total)} RECORDS`;

    document.getElementById("explorerFirstBtn").disabled = page <= 1;
    document.getElementById("explorerPrevBtn").disabled = page <= 1;
    document.getElementById("explorerNextBtn").disabled = page >= totalPages;
    document.getElementById("explorerLastBtn").disabled = page >= totalPages;

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="table-empty mono">NO MATCHING SCROBBLE RECORDS FOUND</td></tr>`;
      return;
    }

    const startIdx = (page - 1) * pageSize;

    tbody.innerHTML = rows
      .map((row, idx) => {
        const rowNum = formatInt(startIdx + idx + 1);
        const genreBadge = row.primary_genre
          ? `<span class="genre-pill">${escapeHtml(row.primary_genre)}</span>`
          : `<span class="mono" style="color:var(--text-muted)">—</span>`;
        const yearText = row.release_year ? escapeHtml(row.release_year) : "—";

        return `
          <tr>
            <td class="mono col-num" style="color:var(--text-muted)">${rowNum}</td>
            <td class="mono" style="white-space:nowrap;font-size:12px;color:var(--text-secondary)">${escapeHtml(formatTimestampWita(row.listened_at))}</td>
            <td><span class="artist-link" data-pick-artist="${escapeHtml(row.artist_name)}">${escapeHtml(row.artist_name)}</span></td>
            <td>${escapeHtml(row.track_name)}</td>
            <td style="color:var(--text-secondary)">${escapeHtml(row.album_name || "—")}</td>
            <td>${genreBadge}</td>
            <td class="mono col-num" style="color:var(--text-secondary)">${yearText}</td>
            <td class="mono col-num" style="color:var(--text-secondary)">${formatDurationShort(row.duration_ms)}</td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-pick-artist]").forEach((el) => {
      el.addEventListener("click", () => {
        AppState.explorer.artist = el.getAttribute("data-pick-artist");
        AppState.explorer.page = 1;
        updateArtistChip();
        loadExplorer();
      });
    });
  }

  function triggerExport(format) {
    const params = buildRangeQueryParams();
    params.set("format", format);
    if (AppState.explorer.q.trim()) {
      params.set("q", AppState.explorer.q.trim());
    }
    if (AppState.explorer.artist.trim()) {
      params.set("artist", AppState.explorer.artist.trim());
    }
    window.location.href = `/api/export?${params.toString()}`;
  }

  /* ------------------------------------------------------------------------
     Navigation & Global Filter Wiring
     ------------------------------------------------------------------------ */
  function switchView(viewName) {
    AppState.view = viewName;
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-view") === viewName);
    });
    document.getElementById("view-dashboard").classList.toggle("is-hidden", viewName !== "dashboard");
    document.getElementById("view-explorer").classList.toggle("is-hidden", viewName !== "explorer");
    document.getElementById("view-studio").classList.toggle("is-hidden", viewName !== "studio");

    if (viewName === "dashboard") {
      loadDashboard();
    } else if (viewName === "explorer") {
      loadExplorer();
    }
  }

  function updateRangeLabel() {
    const labelEl = document.getElementById("activeRangeLabel");
    if (AppState.range.from || AppState.range.to) {
      const f = AppState.range.from || "START";
      const t = AppState.range.to || "TODAY";
      labelEl.textContent = `RANGE: ${f} TO ${t} (WITA)`;
    } else if (AppState.range.days === "all") {
      labelEl.textContent = "RANGE: ALL RECORDED HISTORY (ASIA/MAKASSAR)";
    } else {
      labelEl.textContent = `RANGE: LAST ${AppState.range.days} DAYS (ASIA/MAKASSAR)`;
    }
  }

  function refreshActiveView() {
    updateRangeLabel();
    if (AppState.view === "dashboard") {
      loadDashboard();
    } else if (AppState.view === "explorer") {
      AppState.explorer.page = 1;
      loadExplorer();
    }
  }

  function initEventListeners() {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchView(btn.getAttribute("data-view"));
      });
    });

    document.querySelectorAll("#presetDaysGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#presetDaysGroup .seg-btn").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        AppState.range.days = btn.getAttribute("data-days");
        AppState.range.from = "";
        AppState.range.to = "";
        document.getElementById("dateFrom").value = "";
        document.getElementById("dateTo").value = "";
        refreshActiveView();
      });
    });

    document.getElementById("applyDateBtn").addEventListener("click", () => {
      const fromVal = document.getElementById("dateFrom").value;
      const toVal = document.getElementById("dateTo").value;
      if (!fromVal && !toVal) return;
      document.querySelectorAll("#presetDaysGroup .seg-btn").forEach((b) => b.classList.remove("is-active"));
      AppState.range.days = "";
      AppState.range.from = fromVal;
      AppState.range.to = toVal;
      refreshActiveView();
    });

    document.getElementById("resetDateBtn").addEventListener("click", () => {
      document.getElementById("dateFrom").value = "";
      document.getElementById("dateTo").value = "";
      document.querySelectorAll("#presetDaysGroup .seg-btn").forEach((b) => {
        b.classList.toggle("is-active", b.getAttribute("data-days") === "all");
      });
      AppState.range.days = "all";
      AppState.range.from = "";
      AppState.range.to = "";
      refreshActiveView();
    });

    document.getElementById("retryLoadBtn").addEventListener("click", () => {
      loadHealth();
      refreshActiveView();
    });

    document.getElementById("toggleUnspecifiedAlbums").addEventListener("click", (e) => {
      AppState.dashboard.hideUnspecifiedAlbums = !AppState.dashboard.hideUnspecifiedAlbums;
      e.currentTarget.classList.toggle("is-active", AppState.dashboard.hideUnspecifiedAlbums);
      e.currentTarget.textContent = AppState.dashboard.hideUnspecifiedAlbums ? "HIDE SINGLES" : "SHOW ALL";
      if (AppState.dashboard.data) {
        renderTopAlbums(AppState.dashboard.data.top_albums || []);
      }
    });

    let searchTimer = null;
    document.getElementById("explorerSearchInput").addEventListener("input", (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        AppState.explorer.q = e.target.value;
        AppState.explorer.page = 1;
        loadExplorer();
      }, 280);
    });

    document.getElementById("clearArtistChipBtn").addEventListener("click", () => {
      AppState.explorer.artist = "";
      AppState.explorer.page = 1;
      updateArtistChip();
      loadExplorer();
    });

    document.getElementById("explorerSortBy").addEventListener("change", (e) => {
      AppState.explorer.sortBy = e.target.value;
      AppState.explorer.page = 1;
      loadExplorer();
    });

    document.getElementById("explorerSortDirBtn").addEventListener("click", (e) => {
      const nextDir = AppState.explorer.sortDir === "desc" ? "asc" : "desc";
      AppState.explorer.sortDir = nextDir;
      e.currentTarget.setAttribute("data-dir", nextDir);
      e.currentTarget.innerHTML = nextDir === "desc" ? "DESC &darr;" : "ASC &uarr;";
      AppState.explorer.page = 1;
      loadExplorer();
    });

    document.querySelectorAll(".data-table th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const col = th.getAttribute("data-sort");
        if (AppState.explorer.sortBy === col) {
          AppState.explorer.sortDir = AppState.explorer.sortDir === "desc" ? "asc" : "desc";
        } else {
          AppState.explorer.sortBy = col;
          AppState.explorer.sortDir = col === "listened_at" || col === "duration_ms" ? "desc" : "asc";
        }
        document.getElementById("explorerSortBy").value = AppState.explorer.sortBy;
        const dirBtn = document.getElementById("explorerSortDirBtn");
        dirBtn.setAttribute("data-dir", AppState.explorer.sortDir);
        dirBtn.innerHTML = AppState.explorer.sortDir === "desc" ? "DESC &darr;" : "ASC &uarr;";
        AppState.explorer.page = 1;
        loadExplorer();
      });
    });

    document.getElementById("explorerPageSize").addEventListener("change", (e) => {
      AppState.explorer.pageSize = Number(e.target.value) || 50;
      AppState.explorer.page = 1;
      loadExplorer();
    });

    document.getElementById("explorerFirstBtn").addEventListener("click", () => {
      AppState.explorer.page = 1;
      loadExplorer();
    });

    document.getElementById("explorerPrevBtn").addEventListener("click", () => {
      if (AppState.explorer.page > 1) {
        AppState.explorer.page -= 1;
        loadExplorer();
      }
    });

    document.getElementById("explorerNextBtn").addEventListener("click", () => {
      if (AppState.explorer.page < AppState.explorer.totalPages) {
        AppState.explorer.page += 1;
        loadExplorer();
      }
    });

    document.getElementById("explorerLastBtn").addEventListener("click", () => {
      AppState.explorer.page = AppState.explorer.totalPages;
      loadExplorer();
    });

    document.getElementById("exportCsvBtn").addEventListener("click", () => triggerExport("csv"));
    document.getElementById("exportJsonBtn").addEventListener("click", () => triggerExport("json"));
  }

  document.addEventListener("DOMContentLoaded", () => {
    initEventListeners();
    loadHealth();
    loadDashboard();
  });
})();
