const DEFAULT_PALETTE = [
  "#FF7A2F",
  "#10D9A0",
  "#FF3B9A",
  "#8B7EFF",
  "#FBBF24",
  "#38BDF8",
  "#F43F5E",
  "#A3E635",
  "#C084FC",
  "#2DD4BF"
];

const KNOWN_COLORS = {
  "AC/DC": "#FF7A2F",
  "Pearl Jam": "#10D9A0",
  "Red Hot Chili Peppers": "#FF3B9A",
  "The Marías": "#8B7EFF",
  "Tame Impala": "#FBBF24",
  "Green Day": "#38BDF8"
};

export function formatArtistDisplay(name, abbreviate) {
  if (!abbreviate) return name;
  if (name === "My Chemical Romance") return "MCR";
  if (name === "Red Hot Chili Peppers") return "RHCP";
  return name;
}

export function resolveArtistColor(artist, customColors, fallbackIdx = 0) {
  if (customColors[artist]) return customColors[artist];
  if (KNOWN_COLORS[artist]) return KNOWN_COLORS[artist];
  return DEFAULT_PALETTE[fallbackIdx % DEFAULT_PALETTE.length];
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHeaderSvg(W, state, autoSubtitle) {
  const subtitle = state.subtitle.trim() || autoSubtitle;
  return `
    <text x="${W / 2}" y="54" text-anchor="middle" font-size="${state.titleSize}" font-weight="800" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(state.title)}</text>
    <text x="${W / 2}" y="82" text-anchor="middle" font-size="${state.subtitleSize}" font-weight="400" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(subtitle)}</text>
    <line x1="48" y1="104" x2="${W - 48}" y2="104" stroke="#1F2937" stroke-width="1" />
  `;
}

function buildFooterLegendSvg(W, yStart, dataset, state) {
  const recurring = dataset.recurringArtists;
  const rows = Math.max(1, Math.ceil(recurring.length / 2));
  const cardHeight = 118 + rows * 28;
  let itemsSvg = "";

  recurring.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const lx = 66 + col * 405;
    const ly = yStart + 64 + row * 28;
    const colHex = resolveArtistColor(item.artist, state.artistColors, idx);
    const label = formatArtistDisplay(item.artist, state.abbreviate);
    const dimmed = state.soloArtist && state.soloArtist !== item.artist ? 0.25 : 1;

    itemsSvg += `
      <g opacity="${dimmed}">
        <rect x="${lx}" y="${ly - 8}" width="16" height="14" rx="3" fill="${colHex}" />
        <text x="${lx + 24}" y="${ly + 3}" font-size="11" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(label)}</text>
        <text x="${lx + 375}" y="${ly + 3}" text-anchor="end" font-size="10.5" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${item.periods} periods · ${item.plays}${escapeXml(state.suffix)}</text>
      </g>
    `;
  });

  const singleY = yStart + 68 + rows * 28;
  const singleNames = dataset.singleArtists
    .map((n) => formatArtistDisplay(n, state.abbreviate))
    .join(", ");

  itemsSvg += `
    <rect x="66" y="${singleY - 8}" width="16" height="14" rx="3" fill="${state.singleColor}" opacity="0.85" />
    <text x="90" y="${singleY + 3}" font-size="11" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${dataset.singleArtists.length} Single-Period Artists (No Continuation Ribbon)</text>
    <text x="90" y="${singleY + 20}" font-size="9.5" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(singleNames || "None in selected window")}</text>
  `;

  return {
    totalFooterHeight: cardHeight + 36,
    svg: `
      <rect x="42" y="${yStart}" width="${W - 84}" height="${cardHeight}" rx="12" fill="${state.cardColor}" stroke="#1E293B" stroke-width="1" />
      <text x="64" y="${yStart + 26}" font-size="13" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">Recurring Artists Legend &amp; Flow Metrics</text>
      <text x="${W - 64}" y="${yStart + 26}" text-anchor="end" font-size="11" font-weight="600" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${dataset.transitions.length} Transitions · ${dataset.periods.length} Periods</text>
      <line x1="64" y1="${yStart + 40}" x2="${W - 64}" y2="${yStart + 40}" stroke="#1F2937" stroke-width="1" />
      ${itemsSvg}
    `
  };
}

function renderInvertedSankey(dataset, state) {
  const W = 900;
  const periods = dataset.periods;
  if (!periods.length) {
    return { width: W, height: 600, body: `<text x="450" y="300" text-anchor="middle" fill="${state.textSecondary}">No scrobble records in selected range.</text>` };
  }

  // Assign serpentine tiers: Tier 1 gets up to 4 periods L->R, subsequent tiers get 3 periods alternating R->L and L->R
  const layout = [];
  let idx = 0;
  let tier = 1;
  while (idx < periods.length) {
    const count = tier === 1 ? Math.min(4, periods.length - idx) : Math.min(3, periods.length - idx);
    const dir = tier % 2 === 1 ? 1 : -1;
    const xs = count === 1
      ? [450]
      : count === 2
      ? [260, 640]
      : count === 3
      ? [165, 450, 735]
      : [155, 350, 545, 740];

    const orderedXs = dir === 1 ? xs : [...xs].reverse();
    for (let c = 0; c < count; c++) {
      layout.push({
        period: periods[idx],
        tier,
        dir,
        colIdx: c,
        colCount: count,
        x: orderedXs[c]
      });
      idx++;
    }
    tier++;
  }

  const totalTiers = tier - 1;
  const tierSpacing = Math.max(350, state.topN * 48 + 130);
  const startY = 185;
  const NODE_W = 22;
  const NODE_GAP = 14;
  const MIN_H = 22;

  const recurringSet = new Set(dataset.recurringArtists.map((r) => r.artist));
  const colorRankMap = new Map(dataset.recurringArtists.map((r, i) => [r.artist, i]));

  const nodeMap = new Map();
  let svgTierHeaders = "";
  let svgRibbons = "";
  let svgNodes = "";

  for (let t = 1; t <= totalTiers; t++) {
    const tierItems = layout.filter((l) => l.tier === t);
    const yArrow = startY + (t - 1) * tierSpacing - 48;
    const dir = tierItems[0].dir;
    const firstCode = tierItems[0].period.code;
    const lastCode = tierItems[tierItems.length - 1].period.code;
    const arrowLine = dir === 1
      ? `<line x1="130" y1="${yArrow}" x2="770" y2="${yArrow}" stroke="#475569" stroke-width="1.3" />`
      : `<line x1="770" y1="${yArrow}" x2="130" y2="${yArrow}" stroke="#475569" stroke-width="1.3" />`;
    svgTierHeaders += `
      ${arrowLine}
      <text x="450" y="${yArrow - 9}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">TIER ${t} FLOW (${firstCode} → ${lastCode})</text>
    `;
  }

  for (const slot of layout) {
    const yTopBase = startY + (slot.tier - 1) * tierSpacing;
    const p = slot.period;
    svgTierHeaders += `
      <text x="${slot.x}" y="${yTopBase - 24}" text-anchor="middle" font-size="11" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${p.code} · ${p.shortDate}</text>
      <text x="${slot.x}" y="${yTopBase - 10}" text-anchor="middle" font-size="9.5" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">Total ${p.totalPlays}${escapeXml(state.suffix)}</text>
    `;

    let currY = yTopBase;
    for (const item of p.items) {
      const h = state.proportional ? Math.max(MIN_H, item.plays * 0.92) : 28;
      const y0 = currY;
      const y1 = currY + h;
      nodeMap.set(`${p.code}::${item.artist}`, {
        ...item,
        tier: slot.tier,
        dir: slot.dir,
        colIdx: slot.colIdx,
        colCount: slot.colCount,
        x: slot.x,
        xLeft: slot.x - NODE_W / 2,
        xRight: slot.x + NODE_W / 2,
        yTop: y0,
        yBot: y1,
        yMid: (y0 + y1) / 2,
        h
      });
      currY = y1 + NODE_GAP;
    }
  }

  // Draw ribbons
  for (const tr of dataset.transitions) {
    const n0 = nodeMap.get(`${tr.from.periode}::${tr.artist}`);
    const n1 = nodeMap.get(`${tr.to.periode}::${tr.artist}`);
    if (!n0 || !n1) continue;

    const col = resolveArtistColor(tr.artist, state.artistColors, colorRankMap.get(tr.artist) || 0);
    const activeOpacity = state.soloArtist
      ? state.soloArtist === tr.artist
        ? Math.min(0.85, state.opacity + 0.25)
        : 0.05
      : state.opacity;

    let dPath = "";
    if (n0.tier === n1.tier) {
      const x0 = n0.dir === 1 ? n0.xRight : n0.xLeft;
      const x1 = n0.dir === 1 ? n1.xLeft : n1.xRight;
      const xm = (x0 + x1) / 2;
      dPath = `M ${x0} ${n0.yTop} C ${xm} ${n0.yTop}, ${xm} ${n1.yTop}, ${x1} ${n1.yTop} L ${x1} ${n1.yBot} C ${xm} ${n1.yBot}, ${xm} ${n0.yBot}, ${x0} ${n0.yBot} Z`;
    } else {
      const side = n0.dir === 1 ? 1 : -1;
      const xEdge = side === 1 ? n0.xRight : n0.xLeft;
      const baseOffset = 64 + Math.max(0, 3 - n0.rank) * 4;
      const hAvg = 0.5 * (n0.h + n1.h);
      const delta = (4 / 3) * hAvg;
      const xo = xEdge + side * (baseOffset + 0.5 * delta);
      const xi = xEdge + side * Math.max(16, baseOffset - 0.5 * delta);
      dPath = `M ${xEdge} ${n0.yTop} C ${xo} ${n0.yTop}, ${xo} ${n1.yTop}, ${xEdge} ${n1.yTop} L ${xEdge} ${n1.yBot} C ${xi} ${n1.yBot}, ${xi} ${n0.yBot}, ${xEdge} ${n0.yBot} Z`;
    }

    svgRibbons += `<path class="interactive-el" data-artist="${escapeXml(tr.artist)}" data-info="${escapeXml(tr.artist)}: ${tr.from.periode} (#${tr.from.rank}, ${tr.from.plays}${state.suffix}) → ${tr.to.periode} (#${tr.to.rank}, ${tr.to.plays}${state.suffix})" d="${dPath}" fill="${col}" opacity="${activeOpacity}" />`;
  }

  // Draw nodes & clean two-line stacked labels (no border/outline, count suffix directly below artist name)
  for (const nd of nodeMap.values()) {
    const isRec = recurringSet.has(nd.artist);
    const col = isRec
      ? resolveArtistColor(nd.artist, state.artistColors, colorRankMap.get(nd.artist) || 0)
      : state.singleColor;
    const nodeOpacity = state.soloArtist ? (state.soloArtist === nd.artist ? 1 : 0.16) : isRec ? 0.96 : 0.78;
    const alignRight = nd.x > 650;
    const tx = alignRight ? nd.xLeft - 7 : nd.xRight + 7;
    const anchor = alignRight ? "end" : "start";
    const dispName = formatArtistDisplay(nd.artist, state.abbreviate);
    const countLabel = `${nd.plays}${state.suffix}`;

    svgNodes += `
      <g class="interactive-el" opacity="${nodeOpacity}" data-artist="${escapeXml(nd.artist)}" data-info="${escapeXml(nd.artist)} · ${nd.periode} Rank #${nd.rank} (${countLabel})">
        <rect x="${nd.xLeft}" y="${nd.yTop}" width="${NODE_W}" height="${nd.h}" rx="3" fill="${col}" />
        <text x="${nd.x}" y="${nd.yMid + 3}" text-anchor="middle" font-size="9" font-weight="800" fill="${isRec ? "#0B0F19" : "#F8FAFC"}" font-family="'${state.fontFamily}', sans-serif">${nd.rank}</text>
        <text x="${tx}" y="${nd.yMid - 2}" text-anchor="${anchor}" font-size="${state.nodeSize}" font-weight="${isRec ? "700" : "500"}" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(dispName)}</text>
        <text x="${tx}" y="${nd.yMid + Number(state.nodeSize)}" text-anchor="${anchor}" font-size="${Math.max(7, Number(state.nodeSize) - 1.2)}" font-weight="400" fill="${state.textCount}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(countLabel)}</text>
      </g>
    `;
  }

  const footerY = startY + totalTiers * tierSpacing - 10;
  const footer = buildFooterLegendSvg(W, footerY, dataset, state);
  const totalH = footerY + footer.totalFooterHeight;

  return {
    width: W,
    height: totalH,
    body: `${svgTierHeaders}${svgRibbons}${svgNodes}${footer.svg}`
  };
}

function renderBumpChart(dataset, state) {
  const W = 900;
  const periods = dataset.periods;
  const plotLeft = 110;
  const plotRight = 790;
  const plotTop = 165;
  const plotHeight = Math.max(360, state.topN * 72);
  const stepX = periods.length > 1 ? (plotRight - plotLeft) / (periods.length - 1) : 0;
  const stepY = state.topN > 1 ? plotHeight / (state.topN - 1) : 0;

  let gridSvg = "";
  for (let r = 1; r <= state.topN; r++) {
    const y = plotTop + (r - 1) * stepY;
    gridSvg += `
      <line x1="${plotLeft}" y1="${y}" x2="${plotRight}" y2="${y}" stroke="#1E293B" stroke-dasharray="4 4" />
      <text x="${plotLeft - 18}" y="${y + 4}" text-anchor="end" font-size="11" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">#${r}</text>
    `;
  }

  const artistSeries = new Map();
  periods.forEach((p, pIdx) => {
    const x = periods.length === 1 ? 450 : plotLeft + pIdx * stepX;
    gridSvg += `
      <text x="${x}" y="${plotTop - 26}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${p.code}</text>
      <text x="${x}" y="${plotTop - 12}" text-anchor="middle" font-size="8.5" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${p.shortDate}</text>
    `;
    for (const item of p.items) {
      if (!artistSeries.has(item.artist)) artistSeries.set(item.artist, []);
      artistSeries.get(item.artist).push({
        x,
        y: plotTop + (item.rank - 1) * stepY,
        ...item
      });
    }
  });

  const colorRankMap = new Map(dataset.recurringArtists.map((r, i) => [r.artist, i]));
  let linesSvg = "";
  let pointsSvg = "";

  for (const [artist, pts] of artistSeries.entries()) {
    const isRec = pts.length >= 2;
    const col = isRec
      ? resolveArtistColor(artist, state.artistColors, colorRankMap.get(artist) || 0)
      : state.singleColor;
    const opacity = state.soloArtist ? (state.soloArtist === artist ? 1 : 0.1) : isRec ? 0.9 : 0.45;

    if (pts.length > 1) {
      let pathD = `M ${pts[0].x} ${pts[0].y}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const xm = (pts[i].x + pts[i + 1].x) / 2;
        pathD += ` C ${xm} ${pts[i].y}, ${xm} ${pts[i + 1].y}, ${pts[i + 1].x} ${pts[i + 1].y}`;
      }
      linesSvg += `<path d="${pathD}" fill="none" stroke="${col}" stroke-width="${isRec ? 4 : 2}" opacity="${opacity}" />`;
    }

    for (const pt of pts) {
      const disp = formatArtistDisplay(artist, state.abbreviate);
      pointsSvg += `
        <g class="interactive-el" opacity="${opacity}" data-artist="${escapeXml(artist)}" data-info="${escapeXml(artist)} · ${pt.periode} Rank #${pt.rank} (${pt.plays}${state.suffix})">
          <circle cx="${pt.x}" cy="${pt.y}" r="11" fill="${col}" stroke="${state.bgColor}" stroke-width="2" />
          <text x="${pt.x}" y="${pt.y + 3.5}" text-anchor="middle" font-size="9" font-weight="800" fill="#0B0F19" font-family="'${state.fontFamily}', sans-serif">${pt.rank}</text>
          <text x="${pt.x}" y="${pt.y - 16}" text-anchor="middle" font-size="${Math.max(8, Number(state.nodeSize) - 1)}" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(disp)}</text>
          <text x="${pt.x}" y="${pt.y + 22}" text-anchor="middle" font-size="${Math.max(7.5, Number(state.nodeSize) - 2)}" fill="${state.textCount}" font-family="'${state.fontFamily}', sans-serif">${pt.plays}${escapeXml(state.suffix)}</text>
        </g>
      `;
    }
  }

  const footerY = plotTop + plotHeight + 65;
  const footer = buildFooterLegendSvg(W, footerY, dataset, state);
  return {
    width: W,
    height: footerY + footer.totalFooterHeight,
    body: `${gridSvg}${linesSvg}${pointsSvg}${footer.svg}`
  };
}

function renderStreamgraph(dataset, state) {
  const W = 900;
  const periods = dataset.periods;
  const artists = dataset.recurringArtists.slice(0, 8).map((r) => r.artist);
  const plotLeft = 80;
  const plotRight = 820;
  const centerY = 380;
  const maxStackHeight = 360;

  const periodTotals = periods.map((p) => {
    const map = new Map(p.items.map((it) => [it.artist, it.plays]));
    let sum = 0;
    for (const a of artists) sum += map.get(a) || 0;
    return sum;
  });
  const peakSum = Math.max(1, ...periodTotals);
  const scale = maxStackHeight / peakSum;
  const stepX = periods.length > 1 ? (plotRight - plotLeft) / (periods.length - 1) : 0;

  const layers = artists.map((artist) => ({ artist, upper: [], lower: [] }));
  periods.forEach((p, pIdx) => {
    const x = periods.length === 1 ? 450 : plotLeft + pIdx * stepX;
    const map = new Map(p.items.map((it) => [it.artist, it.plays]));
    const totalH = periodTotals[pIdx] * scale;
    let cursorY = centerY - totalH / 2;

    artists.forEach((artist, aIdx) => {
      const h = (map.get(artist) || 0) * scale;
      layers[aIdx].upper.push({ x, y: cursorY });
      layers[aIdx].lower.push({ x, y: cursorY + h });
      cursorY += h;
    });
  });

  let streamsSvg = "";
  layers.forEach((layer, idx) => {
    const col = resolveArtistColor(layer.artist, state.artistColors, idx);
    const opacity = state.soloArtist ? (state.soloArtist === layer.artist ? 0.92 : 0.12) : Math.max(0.45, state.opacity + 0.25);
    const u = layer.upper;
    const l = [...layer.lower].reverse();
    if (!u.length) return;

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

    streamsSvg += `<path class="interactive-el" data-artist="${escapeXml(layer.artist)}" data-info="${escapeXml(layer.artist)} Volume Stream" d="${d}" fill="${col}" opacity="${opacity}" />`;
  });

  let axisSvg = "";
  periods.forEach((p, pIdx) => {
    const x = periods.length === 1 ? 450 : plotLeft + pIdx * stepX;
    axisSvg += `
      <line x1="${x}" y1="165" x2="${x}" y2="590" stroke="#1E293B" stroke-width="1" />
      <text x="${x}" y="150" text-anchor="middle" font-size="10" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${p.code}</text>
      <text x="${x}" y="608" text-anchor="middle" font-size="8.5" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">${p.shortDate}</text>
    `;
  });

  const footerY = 640;
  const footer = buildFooterLegendSvg(W, footerY, dataset, state);
  return {
    width: W,
    height: footerY + footer.totalFooterHeight,
    body: `${axisSvg}${streamsSvg}${footer.svg}`
  };
}

function renderHorizontalBars(dataset, state) {
  const W = 900;
  const list = dataset.totalArtists.slice(0, 15);
  const maxPlays = Math.max(1, ...list.map((x) => x.plays));
  const startY = 150;
  const rowH = 44;
  const barMaxW = 470;
  const colorRankMap = new Map(dataset.recurringArtists.map((r, i) => [r.artist, i]));

  let barsSvg = "";
  list.forEach((item, idx) => {
    const y = startY + idx * rowH;
    const w = Math.max(8, (item.plays / maxPlays) * barMaxW);
    const col = item.periods >= 2
      ? resolveArtistColor(item.artist, state.artistColors, colorRankMap.get(item.artist) || idx)
      : state.singleColor;
    const disp = formatArtistDisplay(item.artist, state.abbreviate);
    const opacity = state.soloArtist ? (state.soloArtist === item.artist ? 1 : 0.2) : 0.95;

    barsSvg += `
      <g class="interactive-el" opacity="${opacity}" data-artist="${escapeXml(item.artist)}" data-info="${escapeXml(item.artist)} · ${item.plays}${state.suffix} across ${item.periods} Top-${state.topN} windows">
        <text x="64" y="${y + 18}" font-size="11" font-weight="700" fill="${state.textSecondary}" font-family="'${state.fontFamily}', sans-serif">#${idx + 1}</text>
        <text x="102" y="${y + 18}" font-size="12" font-weight="700" fill="${state.textPrimary}" font-family="'${state.fontFamily}', sans-serif">${escapeXml(disp)}</text>
        <rect x="285" y="${y + 4}" width="${w}" height="20" rx="5" fill="${col}" />
        <text x="${285 + w + 10}" y="${y + 18}" font-size="11" font-weight="700" fill="${state.textCount}" font-family="'${state.fontFamily}', sans-serif">${item.plays}${escapeXml(state.suffix)}</text>
      </g>
    `;
  });

  const footerY = startY + list.length * rowH + 30;
  const footer = buildFooterLegendSvg(W, footerY, dataset, state);
  return {
    width: W,
    height: footerY + footer.totalFooterHeight,
    body: `${barsSvg}${footer.svg}`
  };
}

export function renderChartSvg(svgEl, dataset, state) {
  const autoSub = `Top ${state.topN} Artists per ${state.windowDays}-Day Window (${state.startDate} to ${state.endDate})`;
  let scene;

  if (state.chartModel === "bump_chart") {
    scene = renderBumpChart(dataset, state);
  } else if (state.chartModel === "streamgraph") {
    scene = renderStreamgraph(dataset, state);
  } else if (state.chartModel === "horizontal_bars") {
    scene = renderHorizontalBars(dataset, state);
  } else {
    scene = renderInvertedSankey(dataset, state);
  }

  svgEl.setAttribute("viewBox", `0 0 ${scene.width} ${scene.height}`);
  svgEl.innerHTML = `
    <rect x="0" y="0" width="${scene.width}" height="${scene.height}" fill="${state.bgColor}" />
    <rect x="18" y="18" width="${scene.width - 36}" height="${scene.height - 36}" rx="18" fill="${state.bgColor}" stroke="#1E293B" stroke-width="1.2" />
    ${buildHeaderSvg(scene.width, state, autoSub)}
    ${scene.body}
  `;
}

export function downloadSvgFile(svgEl, filename = "neecap-music-chart.svg") {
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

export function downloadPngFile(svgEl, filename = "neecap-music-chart.png") {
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
