import { buildChartDataset } from "./aggregator.js";
import {
  renderChartSvg,
  resolveArtistColor,
  formatArtistDisplay,
  downloadPngFile,
  downloadSvgFile
} from "./renderers.js";

const THEME_PRESETS = {
  obsidian: {
    bgColor: "#0B0F19",
    cardColor: "#111827",
    singleColor: "#475569",
    textPrimary: "#F8FAFC",
    textSecondary: "#94A3B8",
    textCount: "#CBD5E1"
  },
  neon: {
    bgColor: "#05070E",
    cardColor: "#0C1222",
    singleColor: "#334155",
    textPrimary: "#FFFFFF",
    textSecondary: "#7DD3FC",
    textCount: "#38BDF8"
  },
  charcoal: {
    bgColor: "#171614",
    cardColor: "#22201D",
    singleColor: "#57534E",
    textPrimary: "#FAF8F5",
    textSecondary: "#A8A29E",
    textCount: "#D6D3D1"
  },
  editorial: {
    bgColor: "#F8FAFC",
    cardColor: "#FFFFFF",
    singleColor: "#94A3B8",
    textPrimary: "#0F172A",
    textSecondary: "#475569",
    textCount: "#334155"
  }
};

const state = {
  startDate: "",
  endDate: "",
  minDate: "",
  maxDate: "",
  windowDays: 3,
  topN: 5,
  chartModel: "inverted_sankey",
  opacity: 0.38,
  proportional: true,
  title: "Top Artist Continuity Flow Across Periods",
  subtitle: "",
  fontFamily: "Plus Jakarta Sans",
  suffix: "x",
  titleSize: 22,
  subtitleSize: 12,
  nodeSize: 10,
  textPrimary: "#F8FAFC",
  textSecondary: "#94A3B8",
  textCount: "#CBD5E1",
  abbreviate: true,
  bgColor: "#0B0F19",
  cardColor: "#111827",
  singleColor: "#475569",
  artistColors: {},
  soloArtist: null
};

let cachedScrobbles = [];
let currentDataset = null;

const svgEl = document.getElementById("chart-svg");
const badgeEl = document.getElementById("db-status-badge");
const tooltipEl = document.getElementById("hover-tooltip");

function loadGoogleFont(family) {
  const linkEl = document.getElementById("dynamic-google-font");
  const encoded = encodeURIComponent(family);
  linkEl.href = `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;500;600;700;800&display=swap`;
}

function syncInputsFromState() {
  document.getElementById("ctrl-start-date").value = state.startDate;
  document.getElementById("ctrl-end-date").value = state.endDate;
  document.getElementById("ctrl-window-days").value = String(state.windowDays);
  document.getElementById("ctrl-top-n").value = String(state.topN);
  document.getElementById("ctrl-chart-model").value = state.chartModel;
  document.getElementById("ctrl-opacity").value = String(state.opacity);
  document.getElementById("ctrl-proportional").checked = state.proportional;
  document.getElementById("ctrl-title").value = state.title;
  document.getElementById("ctrl-subtitle").value = state.subtitle;
  document.getElementById("ctrl-font-family").value = state.fontFamily;
  document.getElementById("ctrl-suffix").value = state.suffix;
  document.getElementById("ctrl-title-size").value = String(state.titleSize);
  document.getElementById("ctrl-subtitle-size").value = String(state.subtitleSize);
  document.getElementById("ctrl-node-size").value = String(state.nodeSize);
  document.getElementById("ctrl-text-primary").value = state.textPrimary;
  document.getElementById("ctrl-text-secondary").value = state.textSecondary;
  document.getElementById("ctrl-text-count").value = state.textCount;
  document.getElementById("ctrl-abbreviate").checked = state.abbreviate;
  document.getElementById("ctrl-bg-color").value = state.bgColor;
  document.getElementById("ctrl-card-color").value = state.cardColor;
  document.getElementById("ctrl-single-color").value = state.singleColor;
  loadGoogleFont(state.fontFamily);
}

function rebuildArtistColorControls(dataset) {
  const listEl = document.getElementById("artist-color-list");
  listEl.innerHTML = "";

  dataset.recurringArtists.forEach((item, idx) => {
    const col = resolveArtistColor(item.artist, state.artistColors, idx);
    state.artistColors[item.artist] = col;

    const row = document.createElement("div");
    row.className = "artist-color-row";

    const colorInput = document.createElement("input");
    colorInput.type = "color";
    colorInput.value = col;
    colorInput.addEventListener("input", (e) => {
      state.artistColors[item.artist] = e.target.value;
      renderChartSvg(svgEl, currentDataset, state);
    });

    const labelSpan = document.createElement("span");
    labelSpan.textContent = `${formatArtistDisplay(item.artist, state.abbreviate)} (${item.plays}${state.suffix})`;

    const soloBtn = document.createElement("button");
    soloBtn.type = "button";
    soloBtn.className = `solo-btn ${state.soloArtist === item.artist ? "active" : ""}`;
    soloBtn.textContent = state.soloArtist === item.artist ? "All" : "Solo";
    soloBtn.addEventListener("click", () => {
      state.soloArtist = state.soloArtist === item.artist ? null : item.artist;
      rebuildArtistColorControls(currentDataset);
      renderChartSvg(svgEl, currentDataset, state);
    });

    row.append(colorInput, labelSpan, soloBtn);
    listEl.appendChild(row);
  });
}

function recomputeAndRender() {
  currentDataset = buildChartDataset(cachedScrobbles, {
    startDate: state.startDate,
    endDate: state.endDate,
    windowDays: Number(state.windowDays),
    topN: Number(state.topN)
  });
  rebuildArtistColorControls(currentDataset);
  renderChartSvg(svgEl, currentDataset, state);
}

async function fetchScrobbles(start = "", end = "") {
  badgeEl.textContent = "Loading Neon Postgres...";
  try {
    const query = new URLSearchParams();
    if (start) query.set("start", start);
    if (end) query.set("end", end);

    const res = await fetch(`/api/scrobbles?${query.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "API error");

    cachedScrobbles = data.scrobbles || [];
    state.minDate = data.meta.min_date || "";
    state.maxDate = data.meta.max_date || "";
    state.startDate = data.meta.active_start || state.minDate;
    state.endDate = data.meta.active_end || state.maxDate;

    badgeEl.textContent = `Connected · ${cachedScrobbles.length} scrobbles (${state.startDate} to ${state.endDate})`;
    syncInputsFromState();
    recomputeAndRender();
  } catch (err) {
    badgeEl.textContent = `Offline / API Error: ${err.message}`;
  }
}

async function loadCloudPresets() {
  try {
    const res = await fetch("/api/presets");
    const data = await res.json();
    const selectEl = document.getElementById("ctrl-saved-presets");
    selectEl.innerHTML = `<option value="">Load saved preset...</option>`;
    (data.presets || []).forEach((p) => {
      const opt = document.createElement("option");
      opt.value = JSON.stringify(p.config);
      opt.textContent = p.name;
      selectEl.appendChild(opt);
    });
  } catch {
    // Abaikan jika preset belum tersedia
  }
}

function bindEvents() {
  document.getElementById("ctrl-start-date").addEventListener("change", (e) => {
    fetchScrobbles(e.target.value, state.endDate);
  });
  document.getElementById("ctrl-end-date").addEventListener("change", (e) => {
    fetchScrobbles(state.startDate, e.target.value);
  });

  document.querySelectorAll("[data-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!state.maxDate) return;
      const mode = btn.dataset.range;
      if (mode === "all") {
        fetchScrobbles(state.minDate, state.maxDate);
        return;
      }
      const days = mode === "30d" ? 29 : mode === "14d" ? 13 : 6;
      const endObj = new Date(`${state.maxDate}T00:00:00Z`);
      const startObj = new Date(endObj.getTime() - days * 86400000);
      const startStr = startObj.toISOString().slice(0, 10);
      fetchScrobbles(startStr < state.minDate ? state.minDate : startStr, state.maxDate);
    });
  });

  document.getElementById("ctrl-window-days").addEventListener("change", (e) => {
    state.windowDays = Number(e.target.value);
    recomputeAndRender();
  });
  document.getElementById("ctrl-top-n").addEventListener("change", (e) => {
    state.topN = Number(e.target.value);
    recomputeAndRender();
  });
  document.getElementById("ctrl-chart-model").addEventListener("change", (e) => {
    state.chartModel = e.target.value;
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-opacity").addEventListener("input", (e) => {
    state.opacity = Number(e.target.value);
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-proportional").addEventListener("change", (e) => {
    state.proportional = e.target.checked;
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-title").addEventListener("input", (e) => {
    state.title = e.target.value;
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-subtitle").addEventListener("input", (e) => {
    state.subtitle = e.target.value;
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-font-family").addEventListener("change", (e) => {
    state.fontFamily = e.target.value;
    loadGoogleFont(state.fontFamily);
    setTimeout(() => renderChartSvg(svgEl, currentDataset, state), 180);
  });
  document.getElementById("ctrl-suffix").addEventListener("input", (e) => {
    state.suffix = e.target.value;
    rebuildArtistColorControls(currentDataset);
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-title-size").addEventListener("input", (e) => {
    state.titleSize = Number(e.target.value);
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-subtitle-size").addEventListener("input", (e) => {
    state.subtitleSize = Number(e.target.value);
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-node-size").addEventListener("input", (e) => {
    state.nodeSize = Number(e.target.value);
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-text-primary").addEventListener("input", (e) => {
    state.textPrimary = e.target.value;
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-text-secondary").addEventListener("input", (e) => {
    state.textSecondary = e.target.value;
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-text-count").addEventListener("input", (e) => {
    state.textCount = e.target.value;
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-abbreviate").addEventListener("change", (e) => {
    state.abbreviate = e.target.checked;
    rebuildArtistColorControls(currentDataset);
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-bg-color").addEventListener("input", (e) => {
    state.bgColor = e.target.value;
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-card-color").addEventListener("input", (e) => {
    state.cardColor = e.target.value;
    renderChartSvg(svgEl, currentDataset, state);
  });
  document.getElementById("ctrl-single-color").addEventListener("input", (e) => {
    state.singleColor = e.target.value;
    renderChartSvg(svgEl, currentDataset, state);
  });

  document.querySelectorAll(".theme-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      Object.assign(state, THEME_PRESETS[btn.dataset.theme]);
      syncInputsFromState();
      renderChartSvg(svgEl, currentDataset, state);
    });
  });

  document.getElementById("btn-save-preset").addEventListener("click", async () => {
    const name = document.getElementById("ctrl-preset-name").value.trim();
    const pin = document.getElementById("ctrl-admin-pin").value;
    if (!name) {
      alert("Isi nama preset terlebih dahulu.");
      return;
    }
    const res = await fetch("/api/presets", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-admin-pin": pin
      },
      body: JSON.stringify({ name, config: state })
    });
    const out = await res.json();
    if (!res.ok) {
      alert(out.error || "Gagal menyimpan preset.");
      return;
    }
    await loadCloudPresets();
    alert(`Preset "${name}" tersimpan di Neon Postgres.`);
  });

  document.getElementById("ctrl-saved-presets").addEventListener("change", (e) => {
    if (!e.target.value) return;
    const loaded = JSON.parse(e.target.value);
    Object.assign(state, loaded);
    syncInputsFromState();
    fetchScrobbles(state.startDate, state.endDate);
  });

  document.getElementById("btn-reload-db").addEventListener("click", () => {
    fetchScrobbles(state.startDate, state.endDate);
  });
  document.getElementById("btn-export-png").addEventListener("click", () => {
    downloadPngFile(svgEl, `neecap-${state.chartModel}.png`);
  });
  document.getElementById("btn-export-svg").addEventListener("click", () => {
    downloadSvgFile(svgEl, `neecap-${state.chartModel}.svg`);
  });

  svgEl.addEventListener("mousemove", (e) => {
    const target = e.target.closest(".interactive-el");
    if (!target) {
      tooltipEl.classList.add("hidden");
      return;
    }
    tooltipEl.textContent = target.dataset.info;
    tooltipEl.style.left = `${e.clientX + 14}px`;
    tooltipEl.style.top = `${e.clientY + 14}px`;
    tooltipEl.classList.remove("hidden");
  });

  svgEl.addEventListener("mouseleave", () => {
    tooltipEl.classList.add("hidden");
  });
}

bindEvents();
loadCloudPresets();
fetchScrobbles();
