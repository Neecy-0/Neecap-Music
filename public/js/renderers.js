import {
  DIMENSION_RULES,
  formatEntityLabel,
  formatMetricValue
} from "./aggregator.js";
import { generateDistinctColor } from "./palette.js";

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getColorForEntity(entity, state, fallbackIdx = 0, localUsed = new Set()) {
  if (state.entityColors[entity]) {
    return state.entityColors[entity];
  }
  const color = generateDistinctColor(fallbackIdx, localUsed);
  state.entityColors[entity] = color;
  return color;
}

function renderKpiBlock(dataset, state, box) {
  const k = dataset.kpi;
  if (!k) return { height: 120, svg: "" };

  const cols = box.width > 650 ? 4 : 2;
  const cardW = (box.width - 24 - (cols - 1) * 12) / cols;
  const cardH = 84;
  const cards = [
    {
      label: "CALENDAR AVG / DAY",
      val: state.metricUnit === "minutes"
        ? `${k.avgMinutesPerCalendarDay.toFixed(1)} min`
        : `${k.avgPlaysPerCalendarDay.toFixed(2)} plays`,
      sub: `Across ${k.calendarDays} calendar days`
    },
    {
      label: "TOTAL LISTENING TIME",
      val: `${k.totalHours.toFixed(1)} hrs`,
      sub: `${Math.round(k.totalMinutes)} mins · ${k.totalPlays} plays`
    },
    {
      label: "FIXATION RATIO",
      val: `${k.fixationRatio.toFixed(2)}x`,
      sub: `${k.uniqueTracksCount} tracks · ${k.uniqueArtistsCount} artists`
    },
    {
      label: "CIRCADIAN NIGHT SHARE",
      val: `${k.nightSharePct}%`,
      sub: `Peak hour at ${k.peakHourLabel} WITA`
    },
    {
      label: "DOMINANT ARTIST",
      val: formatEntityLabel(k.topArtist.name, state.abbreviate, state.abbrThreshold),
      sub: `${k.topArtist.count}${state.suffix} plays`
    },
    {
      label: "DOMINANT GENRE",
      val: formatEntityLabel(k.topGenre.name, state.abbreviate, state.abbrThreshold),
      sub: `${k.topGenre.count}${state.suffix} gravitational pull`
    },
    {
      label: "DOMINANT ERA",
      val: k.topDecade.name,
      sub: `${k.topDecade.count}${state.suffix} era concentration`
    },
    {
      label: "DOMINANT ORIGIN",
      val: k.topCountry.name,
      sub: `${k.topCountry.count}${state.suffix} cultural origin`
    }
  ];

  let svg = "";
  cards.forEach((c, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = box.x + 12 + col * (cardW + 12);
    const y = box.y + row * (cardH + 12);
    svg += `
      <rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="10" fill="${state.bgColor}" stroke="${state.borderColor}" stroke-width="1" />
      <text x="${x + 14}" y="${y + 24}" font-size="9.5" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(c.label)}</text>
      <text x="${x + 14}" y="${y + 50}" font-size="18" font-weight="800" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(c.val)}</text>
      <text x="${x + 14}" y="${y + 69}" font-size="10" fill="${state.textCount}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(c.sub)}</text>
    `;
  });

  const rows = Math.ceil(cards.length / cols);
  return { height: rows * (cardH + 12) + 8, svg };
}

function renderInvertedSankeyBlock(dataset, state, box) {
  const periods = dataset.periods;
  if (!periods.length) return { height: 140, svg: "" };

  const colsPerTier = box.width > 720 ? 4 : 3;
  const layout = [];
  let idx = 0;
  let tier = 1;

  while (idx < periods.length) {
    const count = Math.min(colsPerTier, periods.length - idx);
    const dir = tier % 2 === 1 ? 1 : -1;
    const margin = 95;
    const usableW = box.width - margin * 2;
    const xs = [];
    for (let c = 0; c < count; c++) {
      xs.push(count === 1 ? box.x + box.width / 2 : box.x + margin + (c * usableW) / (count - 1));
    }
    const orderedXs = dir === 1 ? xs : [...xs].reverse();
    for (let c = 0; c < count; c++) {
      layout.push({ period: periods[idx], tier, dir, x: orderedXs[c] });
      idx++;
    }
    tier++;
  }

  const totalTiers = tier - 1;
  const topN = Math.max(3, ...periods.map((p) => p.items.length));
  const tierSpacing = Math.max(250, topN * 42 + 85);
  const NODE_W = 18;
  const NODE_GAP = 11;
  const recurringSet = new Set(dataset.recurringEntities.map((r) => r.entity));
  const localUsed = new Set(Object.values(state.entityColors));

  const nodeMap = new Map();
  let svgHeaders = "";
  let svgRibbons = "";
  let svgNodes = "";

  for (const slot of layout) {
    const yBase = box.y + 38 + (slot.tier - 1) * tierSpacing;
    const p = slot.period;
    const totStr = formatMetricValue(p.totalValue, state.metricUnit, state.suffix);

    svgHeaders += `
      <text x="${slot.x}" y="${yBase - 20}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${p.code} · ${p.shortDate}</text>
      <text x="${slot.x}" y="${yBase - 7}" text-anchor="middle" font-size="9" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${totStr}</text>
    `;

    const maxItemVal = Math.max(1, ...p.items.map((it) => it.value));
    let currY = yBase;
    for (const item of p.items) {
      const h = Math.max(20, (item.value / maxItemVal) * 38);
      nodeMap.set(`${p.code}::${item.entity}`, {
        ...item,
        tier: slot.tier,
        dir: slot.dir,
        x: slot.x,
        xLeft: slot.x - NODE_W / 2,
        xRight: slot.x + NODE_W / 2,
        yTop: currY,
        yBot: currY + h,
        yMid: currY + h / 2,
        h
      });
      currY += h + NODE_GAP;
    }
  }

  for (const tr of dataset.transitions) {
    const n0 = nodeMap.get(`${tr.from.periode}::${tr.entity}`);
    const n1 = nodeMap.get(`${tr.to.periode}::${tr.entity}`);
    if (!n0 || !n1) continue;

    const col = getColorForEntity(tr.entity, state, 0, localUsed);
    const activeOpacity = state.soloEntity
      ? state.soloEntity === tr.entity
        ? 0.82
        : 0.05
      : 0.36;

    let dPath = "";
    if (n0.tier === n1.tier) {
      const x0 = n0.dir === 1 ? n0.xRight : n0.xLeft;
      const x1 = n0.dir === 1 ? n1.xLeft : n1.xRight;
      const xm = (x0 + x1) / 2;
      dPath = `M ${x0} ${n0.yTop} C ${xm} ${n0.yTop}, ${xm} ${n1.yTop}, ${x1} ${n1.yTop} L ${x1} ${n1.yBot} C ${xm} ${n1.yBot}, ${xm} ${n0.yBot}, ${x0} ${n0.yBot} Z`;
    } else {
      const side = n0.dir === 1 ? 1 : -1;
      const xEdge = side === 1 ? n0.xRight : n0.xLeft;
      const offset = 52;
      const xo = xEdge + side * offset;
      const xi = xEdge + side * 18;
      dPath = `M ${xEdge} ${n0.yTop} C ${xo} ${n0.yTop}, ${xo} ${n1.yTop}, ${xEdge} ${n1.yTop} L ${xEdge} ${n1.yBot} C ${xi} ${n1.yBot}, ${xi} ${n0.yBot}, ${xEdge} ${n0.yBot} Z`;
    }

    const v0 = formatMetricValue(tr.from.value, state.metricUnit, state.suffix);
    const v1 = formatMetricValue(tr.to.value, state.metricUnit, state.suffix);
    svgRibbons += `<path class="interactive-el" data-entity="${escapeXml(tr.entity)}" data-info="${escapeXml(tr.entity)}: ${tr.from.periode} (#${tr.from.rank}, ${v0}) → ${tr.to.periode} (#${tr.to.rank}, ${v1})" d="${dPath}" fill="${col}" opacity="${activeOpacity}" />`;
  }

  for (const nd of nodeMap.values()) {
    const isRec = recurringSet.has(nd.entity);
    const col = isRec ? getColorForEntity(nd.entity, state, 0, localUsed) : state.singleColor;
    const opacity = state.soloEntity ? (state.soloEntity === nd.entity ? 1 : 0.15) : 0.96;
    const alignRight = nd.x > box.x + box.width * 0.72;
    const tx = alignRight ? nd.xLeft - 6 : nd.xRight + 6;
    const anchor = alignRight ? "end" : "start";
    const disp = formatEntityLabel(nd.entity, state.abbreviate, state.abbrThreshold);
    const valText = formatMetricValue(nd.value, state.metricUnit, state.suffix);

    svgNodes += `
      <g class="interactive-el" opacity="${opacity}" data-entity="${escapeXml(nd.entity)}" data-info="${escapeXml(nd.entity)} · ${nd.periode} #${nd.rank} (${valText})">
        <rect x="${nd.xLeft}" y="${nd.yTop}" width="${NODE_W}" height="${nd.h}" rx="3" fill="${col}" />
        <text x="${nd.x}" y="${nd.yMid + 3}" text-anchor="middle" font-size="8.5" font-weight="800" fill="${isRec ? "#0B0F19" : "#F8FAFC"}" font-family="'${state.fontFamily}', sans-serif">${nd.rank}</text>
        <text x="${tx}" y="${nd.yMid - 1.5}" text-anchor="${anchor}" font-size="${state.nodeSize}" font-weight="${isRec ? "700" : "500"}" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(disp)}</text>
        <text x="${tx}" y="${nd.yMid + Number(state.nodeSize) - 0.5}" text-anchor="${anchor}" font-size="${Math.max(7, Number(state.nodeSize) - 1.3)}" fill="${state.textCount}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(valText)}</text>
      </g>
    `;
  }

  return {
    height: totalTiers * tierSpacing + 30,
    svg: `${svgHeaders}${svgRibbons}${svgNodes}`
  };
}

function renderBumpBlock(dataset, state, box) {
  const periods = dataset.periods;
  if (!periods.length) return { height: 140, svg: "" };

  const topN = Math.max(3, ...periods.map((p) => p.items.length));
  const left = box.x + 54;
  const right = box.x + box.width - 42;
  const top = box.y + 34;
  const plotH = Math.max(220, topN * 48);
  const stepX = periods.length > 1 ? (right - left) / (periods.length - 1) : 0;
  const stepY = topN > 1 ? plotH / (topN - 1) : 0;
  const localUsed = new Set(Object.values(state.entityColors));

  let grid = "";
  for (let r = 1; r <= topN; r++) {
    const y = top + (r - 1) * stepY;
    grid += `
      <line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="${state.borderColor}" stroke-dasharray="3 3" />
      <text x="${left - 12}" y="${y + 4}" text-anchor="end" font-size="10" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">#${r}</text>
    `;
  }

  const series = new Map();
  periods.forEach((p, idx) => {
    const x = periods.length === 1 ? (left + right) / 2 : left + idx * stepX;
    grid += `<text x="${x}" y="${top - 14}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${p.code}</text>`;
    for (const item of p.items) {
      if (!series.has(item.entity)) series.set(item.entity, []);
      series.get(item.entity).push({ x, y: top + (item.rank - 1) * stepY, ...item });
    }
  });

  let lines = "";
  let ptsSvg = "";
  for (const [entity, pts] of series.entries()) {
    const isRec = pts.length >= 2;
    const col = isRec ? getColorForEntity(entity, state, 0, localUsed) : state.singleColor;
    const op = state.soloEntity ? (state.soloEntity === entity ? 1 : 0.1) : isRec ? 0.92 : 0.45;

    if (pts.length > 1) {
      let d = `M ${pts[0].x} ${pts[0].y}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const xm = (pts[i].x + pts[i + 1].x) / 2;
        d += ` C ${xm} ${pts[i].y}, ${xm} ${pts[i + 1].y}, ${pts[i + 1].x} ${pts[i + 1].y}`;
      }
      lines += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${isRec ? 3.5 : 1.8}" opacity="${op}" />`;
    }

    for (const pt of pts) {
      const disp = formatEntityLabel(entity, state.abbreviate, state.abbrThreshold);
      const valStr = formatMetricValue(pt.value, state.metricUnit, state.suffix);
      ptsSvg += `
        <g class="interactive-el" opacity="${op}" data-entity="${escapeXml(entity)}" data-info="${escapeXml(entity)} · ${pt.periode} #${pt.rank} (${valStr})">
          <circle cx="${pt.x}" cy="${pt.y}" r="9" fill="${col}" stroke="${state.cardColor}" stroke-width="1.5" />
          <text x="${pt.x}" y="${pt.y + 3}" text-anchor="middle" font-size="8" font-weight="800" fill="#0B0F19" font-family="'${state.fontFamily}', sans-serif">${pt.rank}</text>
          <text x="${pt.x}" y="${pt.y - 13}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(disp)}</text>
        </g>
      `;
    }
  }

  return { height: plotH + 62, svg: `${grid}${lines}${ptsSvg}` };
}

function renderStreamgraphBlock(dataset, state, box) {
  const periods = dataset.periods;
  const entities = dataset.rankedTotals.slice(0, 8).map((r) => r.entity);
  if (!periods.length || !entities.length) return { height: 140, svg: "" };

  const left = box.x + 36;
  const right = box.x + box.width - 36;
  const plotH = 240;
  const centerY = box.y + 34 + plotH / 2;
  const localUsed = new Set(Object.values(state.entityColors));

  const totals = periods.map((p) => {
    const map = new Map(p.items.map((it) => [it.entity, it.value]));
    return entities.reduce((acc, e) => acc + (map.get(e) || 0), 0);
  });
  const peak = Math.max(1, ...totals);
  const scale = plotH / peak;
  const stepX = periods.length > 1 ? (right - left) / (periods.length - 1) : 0;

  const layers = entities.map((entity) => ({ entity, upper: [], lower: [] }));
  periods.forEach((p, pIdx) => {
    const x = periods.length === 1 ? (left + right) / 2 : left + pIdx * stepX;
    const map = new Map(p.items.map((it) => [it.entity, it.value]));
    const stackH = totals[pIdx] * scale;
    let cursorY = centerY - stackH / 2;

    entities.forEach((entity, eIdx) => {
      const h = (map.get(entity) || 0) * scale;
      layers[eIdx].upper.push({ x, y: cursorY });
      layers[eIdx].lower.push({ x, y: cursorY + h });
      cursorY += h;
    });
  });

  let streams = "";
  layers.forEach((layer, idx) => {
    const col = getColorForEntity(layer.entity, state, idx, localUsed);
    const op = state.soloEntity ? (state.soloEntity === layer.entity ? 0.92 : 0.12) : 0.72;
    const u = layer.upper;
    const l = [...layer.lower].reverse();

    let d = `M ${u[0].x} ${u[0].y}`;
    for (let i = 0; i < u.length - 1; i++) {
      const xm = (u[i].x + u[i + 1].x) / 2;
      d += ` C ${xm} ${u[i].y}, ${xm} ${u[i + 1].y}, ${u[i + 1].x} ${u[i + 1].y}`;
    }
    d += ` L ${l[0].x} ${l[0].y}`;
    for (let i = 0; i < l.length - 1; i++) {
      const xm = (l[i].x + l[i + 1].x) / 2;
      d += ` C ${xm} ${l[i].y}, ${xm} ${l[i + 1].y}, ${l[i + 1].x} ${l[i + 1].y}`;
    }
    d += " Z";
    streams += `<path class="interactive-el" data-entity="${escapeXml(layer.entity)}" data-info="${escapeXml(layer.entity)} Volume Stream" d="${d}" fill="${col}" opacity="${op}" />`;
  });

  let axes = "";
  periods.forEach((p, idx) => {
    const x = periods.length === 1 ? (left + right) / 2 : left + idx * stepX;
    axes += `
      <line x1="${x}" y1="${box.y + 24}" x2="${x}" y2="${box.y + 38 + plotH}" stroke="${state.borderColor}" stroke-width="1" />
      <text x="${x}" y="${box.y + 16}" text-anchor="middle" font-size="9" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${p.code}</text>
    `;
  });

  return { height: plotH + 56, svg: `${axes}${streams}` };
}

function renderHorizontalLollipopBlock(dataset, state, box, topN = 10) {
  const list = dataset.rankedTotals.slice(0, topN);
  if (!list.length) return { height: 120, svg: "" };

  const maxVal = Math.max(1, ...list.map((x) => x.value));
  const labelW = Math.min(230, box.width * 0.42);
  const trackStart = box.x + labelW + 24;
  const trackMaxW = box.width - labelW - 102;
  const rowH = 32;
  const localUsed = new Set(Object.values(state.entityColors));

  let svg = "";
  list.forEach((item, idx) => {
    const y = box.y + 12 + idx * rowH;
    const w = Math.max(6, (item.value / maxVal) * trackMaxW);
    const col = getColorForEntity(item.entity, state, idx, localUsed);
    const disp = formatEntityLabel(item.entity, state.abbreviate, state.abbrThreshold);
    const valStr = formatMetricValue(item.value, state.metricUnit, state.suffix);
    const op = state.soloEntity ? (state.soloEntity === item.entity ? 1 : 0.18) : 0.96;

    svg += `
      <g class="interactive-el" opacity="${op}" data-entity="${escapeXml(item.entity)}" data-info="${escapeXml(item.entity)} · ${valStr} (${item.sharePct.toFixed(1)}%)">
        <text x="${box.x + 14}" y="${y + 14}" font-size="10" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">#${idx + 1}</text>
        <text x="${box.x + 42}" y="${y + 14}" font-size="${state.nodeSize}" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(disp)}</text>
        <line x1="${trackStart}" y1="${y + 10}" x2="${trackStart + trackMaxW}" y2="${y + 10}" stroke="${state.borderColor}" stroke-width="2" />
        <line x1="${trackStart}" y1="${y + 10}" x2="${trackStart + w}" y2="${y + 10}" stroke="${col}" stroke-width="5" stroke-linecap="round" />
        <circle cx="${trackStart + w}" cy="${y + 10}" r="6" fill="${col}" />
        <text x="${trackStart + w + 12}" y="${y + 14}" font-size="10" font-weight="700" fill="${state.textCount}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(valStr)} · ${item.sharePct.toFixed(0)}%</text>
      </g>
    `;
  });

  return { height: list.length * rowH + 22, svg };
}

function layoutSquarifiedTreemap(items, x, y, w, h) {
  if (!items.length) return [];
  const total = items.reduce((s, it) => s + it.value, 0);
  if (total <= 0) return [];

  const rects = [];
  let cx = x;
  let cy = y;
  let cw = w;
  let ch = h;
  let remainingTotal = total;

  items.forEach((item, idx) => {
    const ratio = item.value / remainingTotal;
    if (idx === items.length - 1) {
      rects.push({ ...item, rx: cx, ry: cy, rw: cw, rh: ch });
      return;
    }
    if (cw >= ch) {
      const sliceW = cw * ratio;
      rects.push({ ...item, rx: cx, ry: cy, rw: sliceW, rh: ch });
      cx += sliceW;
      cw -= sliceW;
    } else {
      const sliceH = ch * ratio;
      rects.push({ ...item, rx: cx, ry: cy, rw: cw, rh: sliceH });
      cy += sliceH;
      ch -= sliceH;
    }
    remainingTotal -= item.value;
  });

  return rects;
}

function renderTreemapBlock(dataset, state, box, topN = 12) {
  const items = dataset.rankedTotals.slice(0, topN);
  if (!items.length) return { height: 140, svg: "" };

  const padX = box.x + 14;
  const padY = box.y + 8;
  const mapW = box.width - 28;
  const mapH = 270;
  const rects = layoutSquarifiedTreemap(items, padX, padY, mapW, mapH);
  const localUsed = new Set(Object.values(state.entityColors));

  let svg = "";
  rects.forEach((r, idx) => {
    const col = getColorForEntity(r.entity, state, idx, localUsed);
    const op = state.soloEntity ? (state.soloEntity === r.entity ? 1 : 0.18) : 0.92;
    const disp = formatEntityLabel(r.entity, state.abbreviate, state.abbrThreshold);
    const valStr = formatMetricValue(r.value, state.metricUnit, state.suffix);
    const showText = r.rw > 46 && r.rh > 32;

    svg += `
      <g class="interactive-el" opacity="${op}" data-entity="${escapeXml(r.entity)}" data-info="${escapeXml(r.entity)} · ${valStr} (${r.sharePct.toFixed(1)}%)">
        <rect x="${r.rx + 1.5}" y="${r.ry + 1.5}" width="${Math.max(2, r.rw - 3)}" height="${Math.max(2, r.rh - 3)}" rx="6" fill="${col}" />
        ${
          showText
            ? `<text x="${r.rx + 10}" y="${r.ry + 20}" font-size="10.5" font-weight="800" fill="#090D16" font-family="'${state.fontFamily}', sans-serif">${escapeXml(disp)}</text>
               <text x="${r.rx + 10}" y="${r.ry + 34}" font-size="9" font-weight="700" fill="#0F172A" font-family="'${state.fontFamily}', sans-serif">${escapeXml(valStr)} (${r.sharePct.toFixed(0)}%)</text>`
            : ""
        }
      </g>
    `;
  });

  return { height: mapH + 22, svg };
}

function renderAlluvialBlock(dataset, state, box) {
  const [s1, s2, s3] = dataset.stages;
  if (!s1.length || !s2.length || !s3.length) return { height: 140, svg: "" };

  const stageNames = ["ERA DECADE", "ORIGIN COUNTRY", "PRIMARY GENRE"];
  const stageXs = [box.x + 32, box.x + box.width / 2 - 10, box.x + box.width - 52];
  const topY = box.y + 34;
  const colH = 260;
  const nodeW = 20;
  const gap = 8;
  const localUsed = new Set(Object.values(state.entityColors));

  const placeStage = (items, x) => {
    const total = Math.max(1, items.reduce((a, b) => a + b.value, 0));
    const usableH = colH - gap * Math.max(0, items.length - 1);
    let cy = topY;
    const map = new Map();
    items.forEach((it, idx) => {
      const h = Math.max(14, (it.value / total) * usableH);
      map.set(it.name, {
        ...it,
        x,
        y0: cy,
        y1: cy + h,
        h,
        outCursor: cy,
        inCursor: cy,
        color: getColorForEntity(it.name, state, idx, localUsed)
      });
      cy += h + gap;
    });
    return map;
  };

  const m1 = placeStage(s1, stageXs[0]);
  const m2 = placeStage(s2, stageXs[1]);
  const m3 = placeStage(s3, stageXs[2]);

  let svg = "";
  stageXs.forEach((x, idx) => {
    svg += `<text x="${x + nodeW / 2}" y="${topY - 12}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${stageNames[idx]}</text>`;
  });

  const drawFlows = (flows, srcMap, dstMap) => {
    for (const fl of flows) {
      const a = srcMap.get(fl.from);
      const b = dstMap.get(fl.to);
      if (!a || !b) continue;
      const hA = Math.max(2, (fl.value / Math.max(1, a.value)) * a.h);
      const hB = Math.max(2, (fl.value / Math.max(1, b.value)) * b.h);
      const yA0 = a.outCursor;
      const yA1 = Math.min(a.y1, yA0 + hA);
      const yB0 = b.inCursor;
      const yB1 = Math.min(b.y1, yB0 + hB);
      a.outCursor = yA1;
      b.inCursor = yB1;

      const x0 = a.x + nodeW;
      const x1 = b.x;
      const xm = (x0 + x1) / 2;
      const d = `M ${x0} ${yA0} C ${xm} ${yA0}, ${xm} ${yB0}, ${x1} ${yB0} L ${x1} ${yB1} C ${xm} ${yB1}, ${xm} ${yA1}, ${x0} ${yA1} Z`;
      const valStr = formatMetricValue(fl.value, state.metricUnit, state.suffix);
      svg += `<path class="interactive-el" data-entity="${escapeXml(fl.from)}" data-info="${escapeXml(fl.from)} → ${escapeXml(fl.to)} (${valStr})" d="${d}" fill="${a.color}" opacity="0.34" />`;
    }
  };

  drawFlows(dataset.flows12, m1, m2);
  drawFlows(dataset.flows23, m2, m3);

  const drawNodes = (map, align) => {
    for (const nd of map.values()) {
      const disp = formatEntityLabel(nd.name, state.abbreviate, state.abbrThreshold);
      const valStr = formatMetricValue(nd.value, state.metricUnit, state.suffix);
      const tx = align === "right" ? nd.x - 6 : nd.x + nodeW + 6;
      const anchor = align === "right" ? "end" : "start";
      svg += `
        <g class="interactive-el" data-entity="${escapeXml(nd.name)}" data-info="${escapeXml(nd.name)} · ${valStr}">
          <rect x="${nd.x}" y="${nd.y0}" width="${nodeW}" height="${nd.h}" rx="3" fill="${nd.color}" />
          <text x="${tx}" y="${nd.y0 + nd.h / 2 + 3}" text-anchor="${anchor}" font-size="9.5" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(disp)} (${valStr})</text>
        </g>
      `;
    }
  };

  drawNodes(m1, "left");
  drawNodes(m2, "left");
  drawNodes(m3, "right");

  return { height: colH + 54, svg };
}

function renderChordBlock(dataset, state, box) {
  const countries = dataset.chordCountries;
  const genres = dataset.chordGenres;
  const allNodes = [
    ...countries.map((c) => ({ name: c.name, group: "country", value: c.value })),
    ...genres.map((g) => ({ name: g.name, group: "genre", value: g.value }))
  ];
  if (allNodes.length < 2) return { height: 140, svg: "" };

  const cx = box.x + box.width / 2;
  const cy = box.y + 165;
  const radius = 112;
  const totalVal = Math.max(1, allNodes.reduce((s, n) => s + n.value, 0));
  const padAngle = 0.05;
  const availAngle = Math.PI * 2 - padAngle * allNodes.length;
  const localUsed = new Set(Object.values(state.entityColors));

  let angleCursor = -Math.PI / 2;
  const nodeArcs = new Map();
  let arcsSvg = "";

  allNodes.forEach((nd, idx) => {
    const span = Math.max(0.08, (nd.value / totalVal) * availAngle);
    const a0 = angleCursor;
    const a1 = a0 + span;
    const mid = (a0 + a1) / 2;
    const col = getColorForEntity(nd.name, state, idx, localUsed);

    nodeArcs.set(nd.name, { ...nd, a0, a1, mid, col });

    const x0 = cx + radius * Math.cos(a0);
    const y0 = cy + radius * Math.sin(a0);
    const x1 = cx + radius * Math.cos(a1);
    const y1 = cy + radius * Math.sin(a1);
    const lx = cx + (radius + 16) * Math.cos(mid);
    const ly = cy + (radius + 16) * Math.sin(mid);
    const anchor = Math.cos(mid) >= 0 ? "start" : "end";
    const disp = formatEntityLabel(nd.name, state.abbreviate, state.abbrThreshold);

    arcsSvg += `
      <path d="M ${x0} ${y0} A ${radius} ${radius} 0 0 1 ${x1} ${y1}" fill="none" stroke="${col}" stroke-width="12" stroke-linecap="round" />
      <text x="${lx}" y="${ly + 3}" text-anchor="${anchor}" font-size="9.5" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(disp)}</text>
    `;
    angleCursor = a1 + padAngle;
  });

  let chordsSvg = "";
  for (const [key, val] of dataset.chordPairs.entries()) {
    const [ctry, gen] = key.split("||");
    const nA = nodeArcs.get(ctry);
    const nB = nodeArcs.get(gen);
    if (!nA || !nB) continue;

    const xA = cx + (radius - 6) * Math.cos(nA.mid);
    const yA = cy + (radius - 6) * Math.sin(nA.mid);
    const xB = cx + (radius - 6) * Math.cos(nB.mid);
    const yB = cy + (radius - 6) * Math.sin(nB.mid);
    const strokeW = Math.max(1.5, Math.min(14, (val / totalVal) * 42));
    const valStr = formatMetricValue(val, state.metricUnit, state.suffix);

    chordsSvg += `<path class="interactive-el" data-entity="${escapeXml(gen)}" data-info="${escapeXml(ctry)} ↔ ${escapeXml(gen)} (${valStr})" d="M ${xA} ${yA} Q ${cx} ${cy} ${xB} ${yB}" fill="none" stroke="${nB.col}" stroke-width="${strokeW}" opacity="0.42" />`;
  }

  return { height: 335, svg: `${chordsSvg}${arcsSvg}` };
}

function renderRadialClockBlock(dataset, state, box) {
  const hourly = dataset.hourly;
  const cx = box.x + box.width / 2;
  const cy = box.y + 165;
  const innerR = 38;
  const maxOuterR = 122;
  const maxVal = Math.max(0.01, ...hourly.map((h) => h.value));

  let svg = `
    <circle cx="${cx}" cy="${cy}" r="${innerR}" fill="none" stroke="${state.borderColor}" stroke-width="1" />
    <circle cx="${cx}" cy="${cy}" r="${(innerR + maxOuterR) / 2}" fill="none" stroke="${state.borderColor}" stroke-dasharray="3 3" />
    <circle cx="${cx}" cy="${cy}" r="${maxOuterR}" fill="none" stroke="${state.borderColor}" stroke-width="1" />
  `;

  const sectorAngle = (Math.PI * 2) / 24;
  hourly.forEach((slot) => {
    const a0 = slot.hour * sectorAngle - Math.PI / 2 + 0.02;
    const a1 = (slot.hour + 1) * sectorAngle - Math.PI / 2 - 0.02;
    const mid = (a0 + a1) / 2;
    const rOut = innerR + (slot.value / maxVal) * (maxOuterR - innerR);
    const isNight = slot.hour >= 22 || slot.hour <= 4;
    const fillCol = isNight ? "#8B7EFF" : "#10D9A0";

    const x0In = cx + innerR * Math.cos(a0);
    const y0In = cy + innerR * Math.sin(a0);
    const x0Out = cx + rOut * Math.cos(a0);
    const y0Out = cy + rOut * Math.sin(a0);
    const x1Out = cx + rOut * Math.cos(a1);
    const y1Out = cy + rOut * Math.sin(a1);
    const x1In = cx + innerR * Math.cos(a1);
    const y1In = cy + innerR * Math.sin(a1);

    const d = `M ${x0In} ${y0In} L ${x0Out} ${y0Out} A ${rOut} ${rOut} 0 0 1 ${x1Out} ${y1Out} L ${x1In} ${y1In} Z`;
    const valStr = formatMetricValue(slot.value, state.metricUnit, state.suffix);

    svg += `<path class="interactive-el" data-info="${String(slot.hour).padStart(2, "0")}:00 - ${String(slot.hour).padStart(2, "0")}:59 · ${valStr}" d="${d}" fill="${fillCol}" opacity="0.88" />`;

    if (slot.hour % 3 === 0) {
      const lx = cx + (maxOuterR + 16) * Math.cos(mid);
      const ly = cy + (maxOuterR + 16) * Math.sin(mid);
      svg += `<text x="${lx}" y="${ly + 3}" text-anchor="middle" font-size="9" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${String(slot.hour).padStart(2, "0")}h</text>`;
    }
  });

  svg += `
    <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="9" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">24H</text>
    <text x="${cx}" y="${cy + 10}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">CLOCK</text>
  `;

  return { height: 335, svg };
}

function renderHeatmapBlock(dataset, state, box) {
  const matrix = dataset.matrix;
  const left = box.x + 48;
  const top = box.y + 24;
  const cellW = (box.width - left - 18) / 24;
  const cellH = 26;

  let maxCell = 0.01;
  matrix.forEach((row) => {
    row.hours.forEach((v) => {
      if (v > maxCell) maxCell = v;
    });
  });

  let svg = "";
  for (let h = 0; h < 24; h += 2) {
    const x = left + h * cellW + cellW / 2;
    svg += `<text x="${x}" y="${top - 8}" text-anchor="middle" font-size="8.5" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${String(h).padStart(2, "0")}</text>`;
  }

  matrix.forEach((row, dIdx) => {
    const y = top + dIdx * (cellH + 4);
    svg += `<text x="${left - 8}" y="${y + 16}" text-anchor="end" font-size="9.5" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${row.dayName}</text>`;

    row.hours.forEach((val, hIdx) => {
      const x = left + hIdx * cellW;
      const intensity = val / maxCell;
      const fill = val <= 0 ? state.bgColor : "#38BDF8";
      const op = val <= 0 ? 0.5 : Math.max(0.18, intensity);
      const valStr = formatMetricValue(val, state.metricUnit, state.suffix);

      svg += `<rect class="interactive-el" data-info="${row.dayName} ${String(hIdx).padStart(2, "0")}:00 · ${valStr}" x="${x + 1}" y="${y}" width="${Math.max(4, cellW - 2)}" height="${cellH}" rx="4" fill="${fill}" opacity="${op}" />`;
    });
  });

  return { height: 7 * (cellH + 4) + 38, svg };
}

export function renderModularWorkbenchSvg(svgEl, blockBundles, state) {
  const W = 1080;
  const padOuter = 36;
  const gridGap = 20;
  const innerW = W - padOuter * 2;
  const halfW = (innerW - gridGap) / 2;

  const subtitle =
    state.subtitle.trim() ||
    `${state.startDate} to ${state.endDate} · Metric: ${state.metricUnit === "minutes" ? "Listening Time" : "Play Count"}`;

  let bodySvg = `
    <text x="${W / 2}" y="58" text-anchor="middle" font-size="${state.titleSize}" font-weight="800" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(state.title)}</text>
    <text x="${W / 2}" y="86" text-anchor="middle" font-size="${state.subtitleSize}" font-weight="500" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(subtitle)}</text>
    <line x1="${padOuter}" y1="108" x2="${W - padOuter}" y2="108" stroke="${state.borderColor}" stroke-width="1.2" />
  `;

  let cursorY = 128;
  let colCursor = 0;
  let rowMaxH = 0;

  for (const bundle of blockBundles) {
    const { block, dataset } = bundle;
    const isFull = block.span === "full";

    if (isFull && colCursor === 1) {
      cursorY += rowMaxH + gridGap;
      colCursor = 0;
      rowMaxH = 0;
    }

    const boxX = isFull ? padOuter : padOuter + colCursor * (halfW + gridGap);
    const boxW = isFull ? innerW : halfW;
    const contentBox = { x: boxX + 8, y: cursorY + 46, width: boxW - 16 };

    const dimMeta = DIMENSION_RULES[block.dimension];
    const modelMeta = dimMeta?.models.find((m) => m.id === block.model);
    const cardTitle = block.customTitle?.trim() || `${dimMeta?.label || block.dimension} · ${modelMeta?.label || block.model}`;

    let rendered = { height: 120, svg: "" };
    if (block.model === "kpi_cards") {
      rendered = renderKpiBlock(dataset, state, contentBox);
    } else if (block.model === "inverted_sankey") {
      rendered = renderInvertedSankeyBlock(dataset, state, contentBox);
    } else if (block.model === "bump_chart") {
      rendered = renderBumpBlock(dataset, state, contentBox);
    } else if (block.model === "streamgraph") {
      rendered = renderStreamgraphBlock(dataset, state, contentBox);
    } else if (block.model === "horizontal_lollipop") {
      rendered = renderHorizontalLollipopBlock(dataset, state, contentBox, block.topN || 10);
    } else if (block.model === "treemap") {
      rendered = renderTreemapBlock(dataset, state, contentBox, block.topN || 12);
    } else if (block.model === "alluvial") {
      rendered = renderAlluvialBlock(dataset, state, contentBox);
    } else if (block.model === "chord") {
      rendered = renderChordBlock(dataset, state, contentBox);
    } else if (block.model === "radial_clock") {
      rendered = renderRadialClockBlock(dataset, state, contentBox);
    } else if (block.model === "heatmap") {
      rendered = renderHeatmapBlock(dataset, state, contentBox);
    }

    const cardH = rendered.height + 54;
    bodySvg += `
      <rect x="${boxX}" y="${cursorY}" width="${boxW}" height="${cardH}" rx="14" fill="${state.cardColor}" stroke="${state.borderColor}" stroke-width="1.2" />
      <text x="${boxX + 20}" y="${cursorY + 28}" font-size="13" font-weight="800" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(cardTitle)}</text>
      <line x1="${boxX + 20}" y1="${cursorY + 38}" x2="${boxX + boxW - 20}" y2="${cursorY + 38}" stroke="${state.borderColor}" stroke-width="1" />
      ${rendered.svg}
    `;

    if (isFull) {
      cursorY += cardH + gridGap;
      colCursor = 0;
      rowMaxH = 0;
    } else {
      rowMaxH = Math.max(rowMaxH, cardH);
      if (colCursor === 1) {
        cursorY += rowMaxH + gridGap;
        colCursor = 0;
        rowMaxH = 0;
      } else {
        colCursor = 1;
      }
    }
  }

  if (colCursor === 1) {
    cursorY += rowMaxH + gridGap;
  }

  const totalH = Math.max(640, cursorY + 24);
  svgEl.setAttribute("viewBox", `0 0 ${W} ${totalH}`);
  svgEl.innerHTML = `
    <rect x="0" y="0" width="${W}" height="${totalH}" fill="${state.bgColor}" />
    ${bodySvg}
  `;
}

export function downloadSvgFile(svgEl, filename = "neecap-workbench.svg") {
  const serializer = new XMLSerializer();
  const source = serializer.serializeToString(svgEl);
  const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadPngFile(svgEl, filename = "neecap-workbench.png") {
  const viewBox = svgEl.viewBox.baseVal;
  const scale = 2;
  const width = viewBox.width * scale;
  const height = viewBox.height * scale;

  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(svgEl);
  const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, width, height);
    URL.revokeObjectURL(url);

    canvas.toBlob((pngBlob) => {
      const pngUrl = URL.createObjectURL(pngBlob);
      const link = document.createElement("a");
      link.href = pngUrl;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(pngUrl);
    }, "image/png");
  };
  img.src = url;
}
