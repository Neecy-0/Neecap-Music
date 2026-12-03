import { aggregateScrobbles, shortArtist, toWitaParts } from "./aggregator.js";
import { renderVisualization, DEFAULT_PALETTE } from "./renderers.js";

const state = {
  rawScrobbles: [],
  filteredScrobbles: [],
  aggregated: null,
  model: "01",
  ratio: "9:16",
  colorMap: {}
};

const SAMPLE_FALLBACK = [
  { artist_name: "My Chemical Romance", track_name: "Welcome to the Black Parade", release_name: "The Black Parade", listened_at: 1796112000 },
  { artist_name: "My Chemical Romance", track_name: "Helena", release_name: "Three Cheers for Sweet Revenge", listened_at: 1796112300 },
  { artist_name: "The Marías", track_name: "Cariño", release_name: "Superclean Vol. II", listened_at: 1796198400 },
  { artist_name: "Green Day", track_name: "Wake Me Up When September Ends", release_name: "American Idiot", listened_at: 1796284800 },
  { artist_name: "Cigarettes After Sex", track_name: "Apocalypse", release_name: "Cigarettes After Sex", listened_at: 1796371200 }
];

async function fetchScrobbles() {
  const statusEl = document.getElementById("stage-status");
  statusEl.textContent = "Fetching backend records...";
  try {
    const res = await fetch("/api/explorer?limit=2000");
    if (!res.ok) throw new Error("API unavailable");
    const json = await res.json();
    const rows = Array.isArray(json) ? json : json.scrobbles || json.data || [];
    state.rawScrobbles = rows.length ? rows : SAMPLE_FALLBACK;
    statusEl.textContent = `${state.rawScrobbles.length} records loaded`;
  } catch (err) {
    state.rawScrobbles = SAMPLE_FALLBACK;
    statusEl.textContent = "Offline preview mode";
  }
  applyFilters();
}

function applyFilters() {
  const startVal = document.getElementById("filter-start").value;
  const endVal = document.getElementById("filter-end").value;

  state.filteredScrobbles = state.rawScrobbles.filter((item) => {
    const wita = toWitaParts(item.listened_at);
    if (startVal && wita.dateKey < startVal) return false;
    if (endVal && wita.dateKey > endVal) return false;
    return true;
  });

  state.aggregated = aggregateScrobbles(state.filteredScrobbles);
  renderOverview();
  renderExplorer();
  syncColorControls();
  updateCanvas();
}

function syncColorControls() {
  const container = document.getElementById("color-controls");
  const topArtists = state.aggregated.topArtists.slice(0, 10);
  container.innerHTML = "";

  topArtists.forEach((art, idx) => {
    if (!state.colorMap[art.name]) {
      state.colorMap[art.name] = DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
    }
    const row = document.createElement("div");
    row.className = "color-item";
    row.innerHTML = `
      <span>${art.name} (${art.count}x)</span>
      <input type="color" value="${state.colorMap[art.name]}" data-artist="${art.name}" />
    `;
    row.querySelector("input").addEventListener("input", (e) => {
      state.colorMap[art.name] = e.target.value;
      updateCanvas();
    });
    container.appendChild(row);
  });
}

function updateCanvas() {
  const svgEl = document.getElementById("studio-svg");
  const selectEl = document.getElementById("model-select");
  document.getElementById("stage-title").textContent = selectEl.options[selectEl.selectedIndex].text;
  renderVisualization(svgEl, state.model, state.ratio, state.aggregated, state.colorMap);
}

function renderOverview() {
  const kpiEl = document.getElementById("overview-kpis");
  const listEl = document.getElementById("overview-top-artists");
  const agg = state.aggregated;
  kpiEl.innerHTML = `
    <div class="kpi-card"><div class="label">Total Scrobbles</div><div class="val">${agg.total}</div></div>
    <div class="kpi-card"><div class="label">Unique Artists</div><div class="val">${agg.topArtists.length}</div></div>
    <div class="kpi-card"><div class="label">Top Artist</div><div class="val">${agg.topArtists[0]?.name || "-"}</div></div>
  `;
  listEl.innerHTML = agg.topArtists
    .slice(0, 10)
    .map((a, i) => `<div style="padding:6px 0;border-bottom:1px solid #262a33;">#${i + 1} ${a.name} — <strong>${a.count}x</strong></div>`)
    .join("");
}

function renderExplorer() {
  const q = document.getElementById("explorer-search").value.toLowerCase();
  const tbody = document.getElementById("explorer-tbody");
  const rows = state.aggregated.sorted.filter((s) => {
    const a = shortArtist(s.artist_name || s.artist).toLowerCase();
    const t = (s.track_name || s.track || "").toLowerCase();
    return a.includes(q) || t.includes(q);
  });
  document.getElementById("explorer-count").textContent = `${rows.length} scrobbles`;
  tbody.innerHTML = rows
    .slice(0, 150)
    .map((s) => {
      const wita = toWitaParts(s.listened_at);
      return `<tr>
        <td>${wita.dateKey} ${String(wita.hour).padStart(2, "0")}:00</td>
        <td>${shortArtist(s.artist_name || s.artist)}</td>
        <td>${s.track_name || s.track || "-"}</td>
        <td>${s.release_name || s.album || "-"}</td>
      </tr>`;
    })
    .join("");
}

function exportSVG() {
  const svgEl = document.getElementById("studio-svg");
  const serializer = new XMLSerializer();
  const source = serializer.serializeToString(svgEl);
  const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
  triggerDownload(blob, `neecap-studio-${state.model}.svg`);
}

function exportPNG(scale = 2) {
  const svgEl = document.getElementById("studio-svg");
  const vb = svgEl.viewBox.baseVal;
  const canvas = document.createElement("canvas");
  canvas.width = vb.width * scale;
  canvas.height = vb.height * scale;
  const ctx = canvas.getContext("2d");

  const serializer = new XMLSerializer();
  const source = serializer.serializeToString(svgEl);
  const img = new Image();
  const svgBlob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  img.onload = () => {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    canvas.toBlob((blob) => {
      triggerDownload(blob, `neecap-studio-${state.model}-${scale}x.png`);
    }, "image/png");
  };
  img.src = url;
}

function triggerDownload(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.remove("hidden");
  });
});

document.getElementById("model-select").addEventListener("change", (e) => {
  state.model = e.target.value;
  updateCanvas();
});

document.getElementById("ratio-select").addEventListener("change", (e) => {
  state.ratio = e.target.value;
  updateCanvas();
});

document.getElementById("btn-reset-colors").addEventListener("click", () => {
  state.colorMap = {};
  syncColorControls();
  updateCanvas();
});

document.getElementById("filter-start").addEventListener("change", applyFilters);
document.getElementById("filter-end").addEventListener("change", applyFilters);
document.getElementById("btn-sync").addEventListener("click", fetchScrobbles);
document.getElementById("explorer-search").addEventListener("input", renderExplorer);
document.getElementById("btn-export-png2").addEventListener("click", () => exportPNG(2));
document.getElementById("btn-export-png3").addEventListener("click", () => exportPNG(3));
document.getElementById("btn-export-svg").addEventListener("click", exportSVG);

fetchScrobbles();
