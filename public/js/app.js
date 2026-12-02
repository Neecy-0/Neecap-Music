import {
  DIMENSION_RULES,
  formatEntityLabel,
  buildBlockDataset
} from "./aggregator.js";
import {
  THEME_PRESETS,
  assignEntityColors,
  shuffleEntityColors
} from "./palette.js";
import {
  renderModularWorkbenchSvg,
  downloadPngFile,
  downloadSvgFile
} from "./renderers.js";

const DEFAULT_BLOCKS = [
  { id: "blk-1", dimension: "kpi", model: "kpi_cards", span: "full", topN: 5, windowDays: 3, customTitle: "" },
  { id: "blk-2", dimension: "artist", model: "horizontal_lollipop", span: "half", topN: 8, windowDays: 3, customTitle: "" },
  { id: "blk-3", dimension: "clock", model: "radial_clock", span: "half", topN: 8, windowDays: 3, customTitle: "" },
  { id: "blk-4", dimension: "relations", model: "alluvial", span: "full", topN: 6, windowDays: 3, customTitle: "" },
  { id: "blk-5", dimension: "artist", model: "inverted_sankey", span: "full", topN: 5, windowDays: 3, customTitle: "" }
];

const state = {
  startDate: "",
  endDate: "",
  minDate: "",
  maxDate: "",
  metricUnit: "plays",
  windowDays: 3,
  title: "Behavioral & Cultural Listening Patterns",
  subtitle: "",
  fontFamily: "Plus Jakarta Sans",
  suffix: "x",
  titleSize: 22,
  subtitleSize: 12,
  nodeSize: 10,
  abbreviate: true,
  abbrThreshold: 19,
  bgColor: "#0F172A",
  cardColor: "#1E293B",
  singleColor: "#64748B",
  borderColor: "#334155",
  textPrimary: "#F8FAFC",
  textSecondary: "#94A3B8",
  textCount: "#CBD5E1",
  entityColors: {},
  soloEntity: null,
  blocks: structuredClone(DEFAULT_BLOCKS)
};

let cachedScrobbles = [];
let activeEntityList = [];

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
  document.getElementById("ctrl-metric-unit").value = state.metricUnit;
  document.getElementById("ctrl-window-days").value = String(state.windowDays);
  document.getElementById("ctrl-title").value = state.title;
  document.getElementById("ctrl-subtitle").value = state.subtitle;
  document.getElementById("ctrl-font-family").value = state.fontFamily;
  document.getElementById("ctrl-suffix").value = state.suffix;
  document.getElementById("ctrl-title-size").value = String(state.titleSize);
  document.getElementById("ctrl-subtitle-size").value = String(state.subtitleSize);
  document.getElementById("ctrl-node-size").value = String(state.nodeSize);
  document.getElementById("ctrl-abbreviate").checked = state.abbreviate;
  document.getElementById("ctrl-abbr-threshold").value = String(state.abbrThreshold);
  document.getElementById("ctrl-bg-color").value = state.bgColor;
  document.getElementById("ctrl-card-color").value = state.cardColor;
  document.getElementById("ctrl-single-color").value = state.singleColor;
  document.getElementById("ctrl-text-primary").value = state.textPrimary;
  document.getElementById("ctrl-text-secondary").value = state.textSecondary;
  document.getElementById("ctrl-text-count").value = state.textCount;
  loadGoogleFont(state.fontFamily);
}

function renderModuleBuilder() {
  const container = document.getElementById("module-builder-list");
  container.innerHTML = "";

  state.blocks.forEach((blk, idx) => {
    const dimMeta = DIMENSION_RULES[blk.dimension] || DIMENSION_RULES.artist;
    if (!dimMeta.models.some((m) => m.id === blk.model)) {
      blk.model = dimMeta.models[0].id;
    }

    const card = document.createElement("div");
    card.className = "module-card";

    const dimOptions = Object.entries(DIMENSION_RULES)
      .map(([k, v]) => `<option value="${k}" ${blk.dimension === k ? "selected" : ""}>${v.label}</option>`)
      .join("");

    const modelOptions = dimMeta.models
      .map((m) => `<option value="${m.id}" ${blk.model === m.id ? "selected" : ""}>${m.label}</option>`)
      .join("");

    card.innerHTML = `
      <div class="module-card-top">
        <span class="module-badge">Block #${idx + 1}</span>
        <div class="module-actions">
          <button type="button" class="icon-btn" data-act="up">Up</button>
          <button type="button" class="icon-btn" data-act="down">Down</button>
          <button type="button" class="icon-btn danger" data-act="del">Remove</button>
        </div>
      </div>
      <div class="grid-2">
        <label class="field">
          <span>Data Dimension</span>
          <select class="blk-dim">${dimOptions}</select>
        </label>
        <label class="field">
          <span>Valid Chart Model</span>
          <select class="blk-model">${modelOptions}</select>
        </label>
      </div>
      <div class="grid-3">
        <label class="field">
          <span>Grid Width</span>
          <select class="blk-span">
            <option value="half" ${blk.span === "half" ? "selected" : ""}>1 Column</option>
            <option value="full" ${blk.span === "full" ? "selected" : ""}>Full Width</option>
          </select>
        </label>
        <label class="field">
          <span>Top Items</span>
          <input type="number" class="blk-topn" min="3" max="20" value="${blk.topN || 6}" />
        </label>
        <label class="field">
          <span>Window (Days)</span>
          <input type="number" class="blk-win" min="1" max="30" value="${blk.windowDays || state.windowDays}" />
        </label>
      </div>
    `;

    card.querySelector(".blk-dim").addEventListener("change", (e) => {
      blk.dimension = e.target.value;
      blk.model = DIMENSION_RULES[blk.dimension].models[0].id;
      renderModuleBuilder();
      recomputeAndRender();
    });

    card.querySelector(".blk-model").addEventListener("change", (e) => {
      blk.model = e.target.value;
      recomputeAndRender();
    });

    card.querySelector(".blk-span").addEventListener("change", (e) => {
      blk.span = e.target.value;
      recomputeAndRender();
    });

    card.querySelector(".blk-topn").addEventListener("change", (e) => {
      blk.topN = Math.max(3, Math.min(20, Number(e.target.value) || 6));
      recomputeAndRender();
    });

    card.querySelector(".blk-win").addEventListener("change", (e) => {
      blk.windowDays = Math.max(1, Math.min(30, Number(e.target.value) || state.windowDays));
      recomputeAndRender();
    });

    card.querySelector('[data-act="up"]').addEventListener("click", () => {
      if (idx === 0) return;
      [state.blocks[idx - 1], state.blocks[idx]] = [state.blocks[idx], state.blocks[idx - 1]];
      renderModuleBuilder();
      recomputeAndRender();
    });

    card.querySelector('[data-act="down"]').addEventListener("click", () => {
      if (idx === state.blocks.length - 1) return;
      [state.blocks[idx + 1], state.blocks[idx]] = [state.blocks[idx], state.blocks[idx + 1]];
      renderModuleBuilder();
      recomputeAndRender();
    });

    card.querySelector('[data-act="del"]').addEventListener("click", () => {
      if (state.blocks.length <= 1) return;
      state.blocks.splice(idx, 1);
      renderModuleBuilder();
      recomputeAndRender();
    });

    container.appendChild(card);
  });
}

function rebuildEntityColorControls(bundles) {
  const entitySet = new Set();
  for (const b of bundles) {
    if (b.dataset.type === "series") {
      b.dataset.rankedTotals.slice(0, 12).forEach((item) => entitySet.add(item.entity));
    } else if (b.dataset.type === "relations") {
      b.dataset.stages.forEach((st) => st.forEach((it) => entitySet.add(it.name)));
    }
  }

  activeEntityList = Array.from(entitySet);
  state.entityColors = assignEntityColors(activeEntityList, state.entityColors);

  const listEl = document.getElementById("artist-color-list");
  listEl.innerHTML = "";

  activeEntityList.slice(0, 24).forEach((entity) => {
    const row = document.createElement("div");
    row.className = "artist-color-row";

    const colorInput = document.createElement("input");
    colorInput.type = "color";
    colorInput.value = state.entityColors[entity];
    colorInput.addEventListener("input", (e) => {
      state.entityColors[entity] = e.target.value.toUpperCase();
      renderModularWorkbenchSvg(svgEl, bundles, state);
    });

    const labelSpan = document.createElement("span");
    labelSpan.textContent = formatEntityLabel(entity, state.abbreviate, state.abbrThreshold);
    labelSpan.title = entity;

    const soloBtn = document.createElement("button");
    soloBtn.type = "button";
    soloBtn.className = `solo-btn ${state.soloEntity === entity ? "active" : ""}`;
    soloBtn.textContent = state.soloEntity === entity ? "All" : "Solo";
    soloBtn.addEventListener("click", () => {
      state.soloEntity = state.soloEntity === entity ? null : entity;
      rebuildEntityColorControls(bundles);
      renderModularWorkbenchSvg(svgEl, bundles, state);
    });

    row.append(colorInput, labelSpan, soloBtn);
    listEl.appendChild(row);
  });
}

function recomputeAndRender() {
  const bundles = state.blocks.map((block) => ({
    block,
    dataset: buildBlockDataset(cachedScrobbles, state, block)
  }));

  rebuildEntityColorControls(bundles);
  renderModularWorkbenchSvg(svgEl, bundles, state);
}

async function fetchScrobbles(start = "", end = "") {
  badgeEl.textContent = "Loading enriched Neon Postgres...";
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

    badgeEl.textContent = `Connected · ${cachedScrobbles.length} enriched scrobbles (${state.startDate} to ${state.endDate})`;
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

  document.getElementById("ctrl-metric-unit").addEventListener("change", (e) => {
    state.metricUnit = e.target.value;
    recomputeAndRender();
  });

  document.getElementById("ctrl-window-days").addEventListener("change", (e) => {
    state.windowDays = Number(e.target.value);
    state.blocks.forEach((b) => {
      b.windowDays = state.windowDays;
    });
    renderModuleBuilder();
    recomputeAndRender();
  });

  document.getElementById("btn-add-block").addEventListener("click", () => {
    state.blocks.push({
      id: `blk-${Date.now()}`,
      dimension: "genre",
      model: "treemap",
      span: "half",
      topN: 8,
      windowDays: state.windowDays,
      customTitle: ""
    });
    renderModuleBuilder();
    recomputeAndRender();
  });

  document.getElementById("ctrl-title").addEventListener("input", (e) => {
    state.title = e.target.value;
    recomputeAndRender();
  });
  document.getElementById("ctrl-subtitle").addEventListener("input", (e) => {
    state.subtitle = e.target.value;
    recomputeAndRender();
  });
  document.getElementById("ctrl-font-family").addEventListener("change", (e) => {
    state.fontFamily = e.target.value;
    loadGoogleFont(state.fontFamily);
    setTimeout(() => recomputeAndRender(), 180);
  });
  document.getElementById("ctrl-suffix").addEventListener("input", (e) => {
    state.suffix = e.target.value;
    recomputeAndRender();
  });
  document.getElementById("ctrl-title-size").addEventListener("input", (e) => {
    state.titleSize = Number(e.target.value);
    recomputeAndRender();
  });
  document.getElementById("ctrl-subtitle-size").addEventListener("input", (e) => {
    state.subtitleSize = Number(e.target.value);
    recomputeAndRender();
  });
  document.getElementById("ctrl-node-size").addEventListener("input", (e) => {
    state.nodeSize = Number(e.target.value);
    recomputeAndRender();
  });
  document.getElementById("ctrl-abbreviate").addEventListener("change", (e) => {
    state.abbreviate = e.target.checked;
    recomputeAndRender();
  });
  document.getElementById("ctrl-abbr-threshold").addEventListener("input", (e) => {
    state.abbrThreshold = Math.max(12, Math.min(40, Number(e.target.value) || 19));
    recomputeAndRender();
  });

  document.getElementById("ctrl-bg-color").addEventListener("input", (e) => {
    state.bgColor = e.target.value;
    recomputeAndRender();
  });
  document.getElementById("ctrl-card-color").addEventListener("input", (e) => {
    state.cardColor = e.target.value;
    recomputeAndRender();
  });
  document.getElementById("ctrl-single-color").addEventListener("input", (e) => {
    state.singleColor = e.target.value;
    recomputeAndRender();
  });
  document.getElementById("ctrl-text-primary").addEventListener("input", (e) => {
    state.textPrimary = e.target.value;
    recomputeAndRender();
  });
  document.getElementById("ctrl-text-secondary").addEventListener("input", (e) => {
    state.textSecondary = e.target.value;
    recomputeAndRender();
  });
  document.getElementById("ctrl-text-count").addEventListener("input", (e) => {
    state.textCount = e.target.value;
    recomputeAndRender();
  });

  document.querySelectorAll(".theme-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      Object.assign(state, THEME_PRESETS[btn.dataset.theme]);
      syncInputsFromState();
      recomputeAndRender();
    });
  });

  document.getElementById("btn-shuffle-colors").addEventListener("click", () => {
    state.entityColors = shuffleEntityColors(activeEntityList);
    recomputeAndRender();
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
    renderModuleBuilder();
    fetchScrobbles(state.startDate, state.endDate);
  });

  document.getElementById("btn-reload-db").addEventListener("click", () => {
    fetchScrobbles(state.startDate, state.endDate);
  });
  document.getElementById("btn-export-png").addEventListener("click", () => {
    downloadPngFile(svgEl, "neecap-workbench.png");
  });
  document.getElementById("btn-export-svg").addEventListener("click", () => {
    downloadSvgFile(svgEl, "neecap-workbench.svg");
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

renderModuleBuilder();
bindEvents();
loadCloudPresets();
fetchScrobbles();
