import {
  DIMENSION_RULES,
  buildBlockDataset,
  formatEntityDisplay
} from "./aggregator.js";
import { assignEntityColors, shuffleEntityColors } from "./palette.js";
import {
  downloadPngFile,
  downloadSvgFile,
  renderModularWorkbenchSvg
} from "./renderers.js";

const FONT_PAIRINGS = {
  swiss_editorial: {
    header: "Space Grotesk",
    subheader: "JetBrains Mono",
    body: "Inter"
  },
  academic_essay: {
    header: "Playfair Display",
    subheader: "Inter",
    body: "Lora"
  },
  telemetry_mono: {
    header: "JetBrains Mono",
    subheader: "JetBrains Mono",
    body: "Space Grotesk"
  },
  neo_grotesque: {
    header: "Inter",
    subheader: "Inter",
    body: "Inter"
  },
  poster_condensed: {
    header: "Oswald",
    subheader: "Space Grotesk",
    body: "Plus Jakarta Sans"
  }
};

function getDefaultDateRange() {
  const now = new Date();
  const witaMs = now.getTime() + 8 * 3600 * 1000;
  const endObj = new Date(witaMs);
  const startObj = new Date(witaMs - 29 * 86400000);
  return {
    startDate: startObj.toISOString().slice(0, 10),
    endDate: endObj.toISOString().slice(0, 10)
  };
}

const defaultDates = getDefaultDateRange();

const state = {
  startDate: defaultDates.startDate,
  endDate: defaultDates.endDate,
  metricUnit: "plays",
  title: "Behavioral & Cultural Listening Patterns",
  subtitle: "",
  fontPairing: "swiss_editorial",
  fontHeader: "Space Grotesk",
  fontSubheader: "JetBrains Mono",
  fontBody: "Inter",
  titleSize: 24,
  subtitleSize: 13,
  nodeSize: 10,
  bgColor: "#0B0F19",
  cardColor: "#121826",
  borderColor: "#1E293B",
  singleColor: "#475569",
  textPrimary: "#F8FAFC",
  textSecondary: "#94A3B8",
  textCount: "#CBD5E1",
  suffix: "x",
  abbreviate: true,
  abbrThreshold: 19,
  soloEntity: null,
  entityColors: {},
  blocks: [
    {
      id: "blk-1",
      dimension: "kpi",
      model: "kpi_cards",
      span: "full",
      topN: 8,
      windowDays: 3,
      sizeMode: "proportional_period",
      customTitle: ""
    },
    {
      id: "blk-2",
      dimension: "artist",
      model: "inverted_sankey",
      span: "full",
      topN: 5,
      windowDays: 3,
      sizeMode: "proportional_period",
      customTitle: ""
    },
    {
      id: "blk-3",
      dimension: "genre",
      model: "streamgraph",
      span: "half",
      topN: 6,
      windowDays: 3,
      sizeMode: "proportional_period",
      customTitle: ""
    },
    {
      id: "blk-4",
      dimension: "circadian",
      model: "radial_clock",
      span: "half",
      topN: 6,
      windowDays: 3,
      sizeMode: "proportional_period",
      customTitle: ""
    }
  ]
};

let cachedScrobbles = [];
let cachedBundles = [];
let mergedEntityDetails = new Map();

const statusEl = document.getElementById("connection-status");
const svgEl = document.getElementById("workbench-svg");
const tooltipEl = document.getElementById("chart-tooltip");
const blockListEl = document.getElementById("block-list");
const entityListEl = document.getElementById("entity-color-list");

function syncInputsFromState() {
  document.getElementById("ctrl-start-date").value = state.startDate;
  document.getElementById("ctrl-end-date").value = state.endDate;
  document.getElementById("ctrl-metric-unit").value = state.metricUnit;
  document.getElementById("ctrl-title").value = state.title;
  document.getElementById("ctrl-subtitle").value = state.subtitle;
  document.getElementById("ctrl-font-pairing").value = state.fontPairing || "custom";
  document.getElementById("ctrl-font-header").value = state.fontHeader;
  document.getElementById("ctrl-font-subheader").value = state.fontSubheader;
  document.getElementById("ctrl-font-body").value = state.fontBody;
  document.getElementById("ctrl-title-size").value = state.titleSize;
  document.getElementById("ctrl-subtitle-size").value = state.subtitleSize;
  document.getElementById("ctrl-node-size").value = state.nodeSize;
  document.getElementById("ctrl-bg-color").value = state.bgColor;
  document.getElementById("ctrl-card-color").value = state.cardColor;
  document.getElementById("ctrl-border-color").value = state.borderColor;
  document.getElementById("ctrl-single-color").value = state.singleColor;
  document.getElementById("ctrl-text-primary").value = state.textPrimary;
  document.getElementById("ctrl-text-secondary").value = state.textSecondary;
  document.getElementById("ctrl-text-count").value = state.textCount;
  document.getElementById("ctrl-suffix").value = state.suffix;
  document.getElementById("ctrl-abbreviate").checked = state.abbreviate;
  document.getElementById("ctrl-abbr-threshold").value = state.abbrThreshold;
}

function collectActiveEntities(bundles) {
  const set = new Set();
  mergedEntityDetails = new Map();

  for (const b of bundles) {
    const ds = b.dataset;
    if (ds.entityDetails) {
      for (const [k, v] of ds.entityDetails.entries()) {
        mergedEntityDetails.set(k, v);
      }
    }
    if (ds.type === "series") {
      ds.recurringEntities.forEach((r) => set.add(r.entity));
      ds.rankedTotals.slice(0, 12).forEach((r) => set.add(r.entity));
    } else if (ds.type === "alluvial") {
      ds.stages.forEach((stage) => stage.forEach((n) => set.add(n.name)));
    } else if (ds.type === "chord") {
      ds.chordCountries.forEach((c) => set.add(c.name));
      ds.chordGenres.forEach((g) => set.add(g.name));
    }
  }
  return Array.from(set);
}

function renderEntityColorControls(entities) {
  entityListEl.innerHTML = "";
  entities.forEach((entity) => {
    const row = document.createElement("div");
    row.className = "entity-item";

    const left = document.createElement("div");
    left.className = "entity-left";

    const picker = document.createElement("input");
    picker.type = "color";
    picker.value = state.entityColors[entity] || "#38BDF8";
    picker.addEventListener("input", (e) => {
      state.entityColors[entity] = e.target.value;
      redrawCanvasOnly();
    });

    const disp = formatEntityDisplay(entity, mergedEntityDetails, state.abbreviate, state.abbrThreshold, false);
    const label = document.createElement("span");
    label.textContent = disp.fullLabel;
    label.title = disp.fullLabel;

    left.appendChild(picker);
    left.appendChild(label);

    const soloBtn = document.createElement("button");
    soloBtn.className = `solo-btn ${state.soloEntity === entity ? "active" : ""}`;
    soloBtn.textContent = "Solo";
    soloBtn.addEventListener("click", () => {
      state.soloEntity = state.soloEntity === entity ? null : entity;
      renderEntityColorControls(entities);
      redrawCanvasOnly();
    });

    row.appendChild(left);
    row.appendChild(soloBtn);
    entityListEl.appendChild(row);
  });
}

function renderBlockBuilder() {
  blockListEl.innerHTML = "";
  state.blocks.forEach((blk, idx) => {
    const dimRule = DIMENSION_RULES[blk.dimension] || DIMENSION_RULES.artist;
    const card = document.createElement("div");
    card.className = "block-card";

    const dimOptions = Object.entries(DIMENSION_RULES)
      .map(([k, v]) => `<option value="${k}" ${blk.dimension === k ? "selected" : ""}>${v.label}</option>`)
      .join("");

    const modelOptions = dimRule.models
      .map((m) => `<option value="${m.id}" ${blk.model === m.id ? "selected" : ""}>${m.label}</option>`)
      .join("");

    const showPeriod = dimRule.supportsPeriod && (blk.model === "inverted_sankey" || blk.model === "bump_chart" || blk.model === "streamgraph");
    const showSizeMode = blk.model === "inverted_sankey";

    card.innerHTML = `
      <div class="block-card-top">
        <span class="block-badge">BLOCK #${idx + 1}</span>
        <div class="block-actions">
          <button class="btn-icon" data-act="up" title="Move Up">↑</button>
          <button class="btn-icon" data-act="down" title="Move Down">↓</button>
          <button class="btn-icon" data-act="remove" title="Remove Block">✕</button>
        </div>
      </div>
      <div class="grid-2">
        <label>
          <span>Dimension</span>
          <select data-field="dimension">${dimOptions}</select>
        </label>
        <label>
          <span>Visual Model</span>
          <select data-field="model">${modelOptions}</select>
        </label>
      </div>
      <div class="grid-3">
        <label>
          <span>Layout Width</span>
          <select data-field="span">
            <option value="full" ${blk.span === "full" ? "selected" : ""}>Full Width</option>
            <option value="half" ${blk.span === "half" ? "selected" : ""}>Half (1/2)</option>
          </select>
        </label>
        <label>
          <span>Top N Limit</span>
          <input type="number" data-field="topN" min="2" max="20" value="${blk.topN}" ${dimRule.supportsTopN ? "" : "disabled"} />
        </label>
        <label>
          <span>Window (Days)</span>
          <input type="number" data-field="windowDays" min="1" max="30" value="${blk.windowDays}" ${showPeriod ? "" : "disabled"} />
        </label>
      </div>
      ${
        showSizeMode
          ? `<label>
               <span>Node Volume Scale Mode</span>
               <select data-field="sizeMode">
                 <option value="proportional_period" ${(blk.sizeMode || "proportional_period") === "proportional_period" ? "selected" : ""}>Proportional Within Each Period</option>
                 <option value="global_volume" ${blk.sizeMode === "global_volume" ? "selected" : ""}>Global Volume Intensity (Across All Periods)</option>
                 <option value="uniform" ${blk.sizeMode === "uniform" ? "selected" : ""}>Uniform Height (Pure Rank Flow)</option>
               </select>
             </label>`
          : ""
      }
      <input type="text" data-field="customTitle" placeholder="Custom card title (optional)" value="${blk.customTitle || ""}" />
    `;

    card.querySelector('[data-act="up"]').addEventListener("click", () => {
      if (idx === 0) return;
      const tmp = state.blocks[idx - 1];
      state.blocks[idx - 1] = state.blocks[idx];
      state.blocks[idx] = tmp;
      renderBlockBuilder();
      recomputeAndRender();
    });

    card.querySelector('[data-act="down"]').addEventListener("click", () => {
      if (idx === state.blocks.length - 1) return;
      const tmp = state.blocks[idx + 1];
      state.blocks[idx + 1] = state.blocks[idx];
      state.blocks[idx] = tmp;
      renderBlockBuilder();
      recomputeAndRender();
    });

    card.querySelector('[data-act="remove"]').addEventListener("click", () => {
      if (state.blocks.length <= 1) return;
      state.blocks.splice(idx, 1);
      renderBlockBuilder();
      recomputeAndRender();
    });

    card.querySelector('[data-field="dimension"]').addEventListener("change", (e) => {
      const nextDim = e.target.value;
      blk.dimension = nextDim;
      blk.model = DIMENSION_RULES[nextDim].models[0].id;
      if (nextDim === "kpi" || blk.model === "inverted_sankey") blk.span = "full";
      renderBlockBuilder();
      recomputeAndRender();
    });

    card.querySelector('[data-field="model"]').addEventListener("change", (e) => {
      blk.model = e.target.value;
      if (blk.model === "inverted_sankey") blk.span = "full";
      renderBlockBuilder();
      recomputeAndRender();
    });

    card.querySelector('[data-field="span"]').addEventListener("change", (e) => {
      blk.span = e.target.value;
      redrawCanvasOnly();
    });

    card.querySelector('[data-field="topN"]').addEventListener("input", (e) => {
      blk.topN = Math.max(2, Math.min(20, Number(e.target.value) || 5));
      recomputeAndRender();
    });

    card.querySelector('[data-field="windowDays"]').addEventListener("input", (e) => {
      blk.windowDays = Math.max(1, Math.min(30, Number(e.target.value) || 3));
      recomputeAndRender();
    });

    const sizeSel = card.querySelector('[data-field="sizeMode"]');
    if (sizeSel) {
      sizeSel.addEventListener("change", (e) => {
        blk.sizeMode = e.target.value;
        redrawCanvasOnly();
      });
    }

    card.querySelector('[data-field="customTitle"]').addEventListener("input", (e) => {
      blk.customTitle = e.target.value;
      redrawCanvasOnly();
    });

    blockListEl.appendChild(card);
  });
}

function redrawCanvasOnly() {
  renderModularWorkbenchSvg(svgEl, cachedBundles, state);
}

function recomputeAndRender() {
  cachedBundles = state.blocks.map((block) => ({
    block,
    dataset: buildBlockDataset(cachedScrobbles, state, block)
  }));

  const entities = collectActiveEntities(cachedBundles);
  state.entityColors = assignEntityColors(entities, state.entityColors);
  renderEntityColorControls(entities);
  redrawCanvasOnly();
}

async function fetchScrobbles(customStart = null, customEnd = null) {
  statusEl.textContent = "Loading enriched Neon Postgres...";
  try {
    const params = new URLSearchParams();
    if (customStart) params.set("start", customStart);
    if (customEnd) params.set("end", customEnd);

    const qs = params.toString();
    const res = await fetch(`/api/scrobbles${qs ? `?${qs}` : ""}`);
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || "API failure");

    cachedScrobbles = payload.scrobbles || [];
    if (!customStart && !customEnd && cachedScrobbles.length > 0) {
      const dates = cachedScrobbles
        .map((r) => String(r.played_date || "").slice(0, 10))
        .filter(Boolean)
        .sort();
      if (dates.length > 0) {
        state.endDate = dates[dates.length - 1];
        const endObj = new Date(`${state.endDate}T00:00:00Z`);
        const startObj = new Date(endObj.getTime() - 29 * 86400000);
        const min30 = startObj.toISOString().slice(0, 10);
        state.startDate = dates[0] > min30 ? dates[0] : min30;
        syncInputsFromState();
      }
    }

    statusEl.textContent = `Connected · ${cachedScrobbles.length} enriched scrobbles`;
    recomputeAndRender();
  } catch (err) {
    statusEl.textContent = `Connection Error: ${err.message}`;
  }
}

async function loadCloudPresets() {
  try {
    const res = await fetch("/api/presets");
    const data = await res.json();
    const select = document.getElementById("ctrl-saved-presets");
    select.innerHTML = `<option value="">Load saved preset...</option>`;
    (data.presets || []).forEach((p) => {
      const opt = document.createElement("option");
      opt.value = JSON.stringify(p.config);
      opt.textContent = `${p.preset_name} (${new Date(p.updated_at).toLocaleDateString()})`;
      select.appendChild(opt);
    });
  } catch {
    // Ignore preset fetch issues when table is empty
  }
}

function bindEvents() {
  document.getElementById("btn-add-block").addEventListener("click", () => {
    state.blocks.push({
      id: `blk-${Date.now()}`,
      dimension: "track",
      model: "horizontal_lollipop",
      span: "half",
      topN: 8,
      windowDays: 3,
      sizeMode: "proportional_period",
      customTitle: ""
    });
    renderBlockBuilder();
    recomputeAndRender();
  });

  document.getElementById("ctrl-start-date").addEventListener("change", (e) => {
    state.startDate = e.target.value;
    fetchScrobbles(state.startDate, state.endDate);
  });

  document.getElementById("ctrl-end-date").addEventListener("change", (e) => {
    state.endDate = e.target.value;
    fetchScrobbles(state.startDate, state.endDate);
  });

  document.getElementById("ctrl-metric-unit").addEventListener("change", (e) => {
    state.metricUnit = e.target.value;
    recomputeAndRender();
  });

  document.getElementById("ctrl-font-pairing").addEventListener("change", (e) => {
    const key = e.target.value;
    state.fontPairing = key;
    if (FONT_PAIRINGS[key]) {
      state.fontHeader = FONT_PAIRINGS[key].header;
      state.fontSubheader = FONT_PAIRINGS[key].subheader;
      state.fontBody = FONT_PAIRINGS[key].body;
      syncInputsFromState();
      redrawCanvasOnly();
    }
  });

  document.getElementById("ctrl-font-header").addEventListener("change", (e) => {
    state.fontHeader = e.target.value;
    state.fontPairing = "custom";
    document.getElementById("ctrl-font-pairing").value = "custom";
    redrawCanvasOnly();
  });

  document.getElementById("ctrl-font-subheader").addEventListener("change", (e) => {
    state.fontSubheader = e.target.value;
    state.fontPairing = "custom";
    document.getElementById("ctrl-font-pairing").value = "custom";
    redrawCanvasOnly();
  });

  document.getElementById("ctrl-font-body").addEventListener("change", (e) => {
    state.fontBody = e.target.value;
    state.fontPairing = "custom";
    document.getElementById("ctrl-font-pairing").value = "custom";
    redrawCanvasOnly();
  });

  const liveFields = [
    ["ctrl-title", "title", "value"],
    ["ctrl-subtitle", "subtitle", "value"],
    ["ctrl-title-size", "titleSize", "number"],
    ["ctrl-subtitle-size", "subtitleSize", "number"],
    ["ctrl-node-size", "nodeSize", "number"],
    ["ctrl-bg-color", "bgColor", "value"],
    ["ctrl-card-color", "cardColor", "value"],
    ["ctrl-border-color", "borderColor", "value"],
    ["ctrl-single-color", "singleColor", "value"],
    ["ctrl-text-primary", "textPrimary", "value"],
    ["ctrl-text-secondary", "textSecondary", "value"],
    ["ctrl-text-count", "textCount", "value"],
    ["ctrl-suffix", "suffix", "value"],
    ["ctrl-abbreviate", "abbreviate", "checked"],
    ["ctrl-abbr-threshold", "abbrThreshold", "number"]
  ];

  liveFields.forEach(([id, key, mode]) => {
    const el = document.getElementById(id);
    const evName = mode === "checked" || el.tagName === "SELECT" ? "change" : "input";
    el.addEventListener(evName, (e) => {
      state[key] =
        mode === "checked"
          ? e.target.checked
          : mode === "number"
          ? Number(e.target.value)
          : e.target.value;
      if (key === "abbreviate" || key === "abbrThreshold") {
        renderEntityColorControls(collectActiveEntities(cachedBundles));
      }
      redrawCanvasOnly();
    });
  });

  document.getElementById("btn-shuffle-colors").addEventListener("click", () => {
    const entities = collectActiveEntities(cachedBundles);
    state.entityColors = shuffleEntityColors(entities);
    renderEntityColorControls(entities);
    redrawCanvasOnly();
  });

  document.getElementById("btn-reset-solo").addEventListener("click", () => {
    state.soloEntity = null;
    renderEntityColorControls(collectActiveEntities(cachedBundles));
    redrawCanvasOnly();
  });

  document.getElementById("btn-save-preset").addEventListener("click", async () => {
    const name = document.getElementById("ctrl-preset-name").value.trim();
    const pin = document.getElementById("ctrl-admin-pin").value.trim();
    if (!name || !pin) {
      alert("Please fill in both Preset Name and Admin PIN.");
      return;
    }

    const res = await fetch("/api/presets", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Pin": pin
      },
      body: JSON.stringify({ preset_name: name, config: state })
    });

    const out = await res.json();
    if (!res.ok) {
      alert(out.error || "Failed to save preset.");
      return;
    }
    await loadCloudPresets();
    alert(`Preset "${name}" saved to Neon Postgres.`);
  });

  document.getElementById("ctrl-saved-presets").addEventListener("change", (e) => {
    if (!e.target.value) return;
    const loaded = JSON.parse(e.target.value);
    if (loaded.fontFamily && !loaded.fontHeader) {
      loaded.fontHeader = loaded.fontFamily;
      loaded.fontSubheader = loaded.fontFamily;
      loaded.fontBody = loaded.fontFamily;
    }
    Object.assign(state, loaded);
    syncInputsFromState();
    renderBlockBuilder();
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

syncInputsFromState();
renderBlockBuilder();
bindEvents();
loadCloudPresets();
fetchScrobbles();
