/* ==========================================================================
   NEECAP // MUSIC — Vector SVG Renderers & High-DPI PNG Exporter (Phase 3)
   ========================================================================== */

(function (global) {
  "use strict";

  const DEFAULT_SERIES_PALETTE = [
    "#00e5ff",
    "#ff4d6d",
    "#ffd166",
    "#06d6a0",
    "#a78bfa",
    "#ff9f1c",
    "#4cc9f0",
    "#f72585",
    "#80ed99",
    "#e0aaff",
    "#ff758f",
    "#90e0ef",
  ];

  function esc(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function truncate(str, maxLen) {
    const s = String(str || "");
    return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
  }

  function resolveFonts(fontMode) {
    if (fontMode === "mono") {
      return {
        sans: "'JetBrains Mono', monospace",
        mono: "'JetBrains Mono', monospace",
      };
    }
    if (fontMode === "editorial") {
      return {
        sans: "'Helvetica Neue', Helvetica, Arial, sans-serif",
        mono: "'JetBrains Mono', monospace",
      };
    }
    return {
      sans: "'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif",
      mono: "'JetBrains Mono', monospace",
    };
  }

  function getVarColor(varName, idx, customColors, accent) {
    if (customColors && customColors[varName]) {
      return customColors[varName];
    }
    if (idx === 0 && accent) return accent;
    return DEFAULT_SERIES_PALETTE[idx % DEFAULT_SERIES_PALETTE.length];
  }

  function buildSvgFrame({ width, height, title, subtitle, footerRight, cfg, bodySvg }) {
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const bg = cfg.bgColor || "#060709";
    const card = cfg.cardColor || "#0c0e13";
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";

    const titleSize = Math.round(20 * scale);
    const subSize = Math.round(11 * scale);

    return `
      <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <rect x="0" y="0" width="${width}" height="${height}" fill="${bg}" />
        <rect x="16" y="16" width="${width - 32}" height="${height - 32}" fill="${card}" stroke="#1d2330" stroke-width="1" />
        <rect x="34" y="34" width="10" height="10" fill="${accent}" />
        <text x="54" y="44" fill="${text}" font-family="${fonts.sans}" font-size="${titleSize}" font-weight="700" letter-spacing="1.6" stroke="none">${esc(title)}</text>
        <text x="34" y="66" fill="#9aa3b5" font-family="${fonts.mono}" font-size="${subSize}" letter-spacing="0.6" stroke="none">${esc(subtitle)}</text>
        <line x1="34" y1="80" x2="${width - 34}" y2="80" stroke="#1d2330" stroke-width="1" />
        ${bodySvg}
        <line x1="34" y1="${height - 46}" x2="${width - 34}" y2="${height - 46}" stroke="#1d2330" stroke-width="1" />
        <text x="34" y="${height - 28}" fill="#626b7f" font-family="${fonts.mono}" font-size="10" letter-spacing="1" stroke="none">NEECAP // MUSIC · PERSONAL LISTENING TELEMETRY</text>
        <text x="${width - 34}" y="${height - 28}" text-anchor="end" fill="${accent}" font-family="${fonts.mono}" font-size="10" letter-spacing="1" stroke="none">${esc(footerRight)}</text>
      </svg>
    `;
  }

  /* ------------------------------------------------------------------------
     01 & 02: S-Shaped Sankey & Inverted-S Sankey
     ------------------------------------------------------------------------ */
  function renderSerpentineSankey(data, cfg, inverted) {
    const width = Number(cfg.width) || 1200;
    const height = Number(cfg.height) || 760;
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";
    const countBelow = cfg.countLayout !== "inline";

    const periods = data.periods || [];
    if (!periods.length) {
      return buildSvgFrame({
        width,
        height,
        title: cfg.title || (inverted ? "INVERTED-S ARTIST CONTINUITY" : "S-SHAPED ARTIST CONTINUITY"),
        subtitle: cfg.subtitle || "NO DATA IN SELECTED WINDOW",
        footerRight: "ASIA/MAKASSAR",
        cfg,
        bodySvg: `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="#626b7f" font-family="${fonts.mono}" font-size="13" stroke="none">NO SCROBBLE DATA</text>`,
      });
    }

    const varIndexMap = new Map((data.variables || []).map((v, i) => [v, i]));
    const colsPerRow = Math.min(5, Math.max(2, Math.ceil(periods.length / 2)));
    const rowCount = Math.ceil(periods.length / colsPerRow);

    const padX = 46;
    const topY = 98;
    const bottomY = height - 62;
    const usableW = width - padX * 2;
    const usableH = bottomY - topY;
    const rowH = usableH / rowCount;
    const colW = usableW / colsPerRow;

    const nodePositions = new Map();
    let svgParts = [];

    periods.forEach((p, pIdx) => {
      const rIdx = Math.floor(pIdx / colsPerRow);
      const rawCol = pIdx % colsPerRow;
      // S-shape: even rows L->R, odd rows R->L. Inverted-S: even rows R->L, odd rows L->R
      const reverseRow = inverted ? rIdx % 2 === 0 : rIdx % 2 === 1;
      const cIdx = reverseRow ? colsPerRow - 1 - rawCol : rawCol;

      const cellX = padX + cIdx * colW + 8;
      const cellY = topY + rIdx * rowH + 6;
      const boxW = colW - 16;
      const boxH = rowH - 16;

      svgParts.push(`
        <rect x="${cellX.toFixed(1)}" y="${cellY.toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" fill="rgba(255,255,255,0.015)" stroke="#1d2330" stroke-width="1" />
        <text x="${(cellX + 10).toFixed(1)}" y="${(cellY + 18).toFixed(1)}" fill="${accent}" font-family="${fonts.mono}" font-size="${Math.round(10 * scale)}" font-weight="700" stroke="none">${esc(p.dayRangeLabel)}</text>
        <text x="${(cellX + boxW - 10).toFixed(1)}" y="${(cellY + 18).toFixed(1)}" text-anchor="end" fill="#626b7f" font-family="${fonts.mono}" font-size="${Math.round(9 * scale)}" stroke="none">${esc(p.dateLabel)}</text>
      `);

      if (!p.items.length) {
        svgParts.push(`
          <text x="${(cellX + boxW / 2).toFixed(1)}" y="${(cellY + boxH / 2 + 4).toFixed(1)}" text-anchor="middle" fill="#4e596e" font-family="${fonts.mono}" font-size="${Math.round(10 * scale)}" stroke="none">NO PLAYS</text>
        `);
        return;
      }

      const maxSlotCount = Math.max(...p.items.map((it) => it.count), 1);
      const listTop = cellY + 28;
      const slotH = (boxH - 34) / Math.max(p.items.length, 5);

      p.items.forEach((item, slotIdx) => {
        const vIdx = varIndexMap.has(item.label) ? varIndexMap.get(item.label) : slotIdx;
        const color = getVarColor(item.label, vIdx, cfg.variableColors, accent);
        const yCenter = listTop + slotIdx * slotH + slotH * 0.45;
        const barMaxW = boxW - 24;
        const barW = Math.max(10, (item.count / maxSlotCount) * barMaxW);

        nodePositions.set(`${pIdx}:${slotIdx}`, {
          xLeft: cellX + 10,
          xRight: cellX + boxW - 10,
          xCenter: cellX + boxW / 2,
          y: yCenter,
          color,
        });

        svgParts.push(`
          <rect x="${(cellX + 10).toFixed(1)}" y="${(yCenter - 8).toFixed(1)}" width="3" height="16" fill="${color}" />
          <rect x="${(cellX + 16).toFixed(1)}" y="${(yCenter + 8).toFixed(1)}" width="${barW.toFixed(1)}" height="2.5" fill="${color}" fill-opacity="0.45" />
        `);

        if (countBelow) {
          svgParts.push(`
            <text x="${(cellX + 18).toFixed(1)}" y="${(yCenter - 1).toFixed(1)}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(11 * scale)}" font-weight="600" stroke="none">${esc(truncate(item.label, 18))}</text>
            <text x="${(cellX + 18).toFixed(1)}" y="${(yCenter + 9).toFixed(1)}" fill="${color}" font-family="${fonts.mono}" font-size="${Math.round(9 * scale)}" font-weight="700" stroke="none">${item.count}x</text>
          `);
        } else {
          svgParts.push(`
            <text x="${(cellX + 18).toFixed(1)}" y="${(yCenter + 3).toFixed(1)}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(11 * scale)}" font-weight="600" stroke="none">${esc(truncate(item.label, 15))}</text>
            <text x="${(cellX + boxW - 12).toFixed(1)}" y="${(yCenter + 3).toFixed(1)}" text-anchor="end" fill="${color}" font-family="${fonts.mono}" font-size="${Math.round(10 * scale)}" font-weight="700" stroke="none">${item.count}x</text>
          `);
        }
      });
    });

    // Draw smooth continuity ribbons between adjacent periods
    const linkSvgs = (data.links || []).map((lk) => {
      const src = nodePositions.get(`${lk.fromPeriod}:${lk.fromSlot}`);
      const dst = nodePositions.get(`${lk.toPeriod}:${lk.toSlot}`);
      if (!src || !dst) return "";

      const sameRow = Math.floor(lk.fromPeriod / colsPerRow) === Math.floor(lk.toPeriod / colsPerRow);
      const sw = Math.min(Math.max(1.5, lk.weight * 0.35), 7);

      if (sameRow) {
        const goingRight = dst.xCenter > src.xCenter;
        const x1 = goingRight ? src.xRight : src.xLeft;
        const x2 = goingRight ? dst.xLeft : dst.xRight;
        const cx = (x1 + x2) / 2;
        return `<path d="M ${x1.toFixed(1)} ${src.y.toFixed(1)} C ${cx.toFixed(1)} ${src.y.toFixed(1)}, ${cx.toFixed(1)} ${dst.y.toFixed(1)}, ${x2.toFixed(1)} ${dst.y.toFixed(1)}" fill="none" stroke="${src.color}" stroke-opacity="0.34" stroke-width="${sw.toFixed(1)}" />`;
      }

      const x1 = src.xCenter;
      const y1 = src.y + 10;
      const x2 = dst.xCenter;
      const y2 = dst.y - 10;
      const cy = (y1 + y2) / 2;
      return `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${cy.toFixed(1)}, ${x2.toFixed(1)} ${cy.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${src.color}" stroke-opacity="0.34" stroke-width="${sw.toFixed(1)}" />`;
    });

    const title = cfg.title || (inverted ? "INVERTED-S ARTIST CONTINUITY FLOW" : "S-SHAPED ARTIST CONTINUITY FLOW");
    const subtitle = cfg.subtitle || `TOP ${cfg.topN || 5} ARTISTS PER ${cfg.bucketDays || 3}-DAY WINDOW · ${data.dateSpan}`;

    return buildSvgFrame({
      width,
      height,
      title,
      subtitle,
      footerRight: `${periods.length} PERIODS · ${(data.links || []).length} CONTINUITY LINKS`,
      cfg,
      bodySvg: `${linkSvgs.join("")}${svgParts.join("")}`,
    });
  }

  /* ------------------------------------------------------------------------
     03: Alluvial Stream (Genre -> Artist -> Album)
     ------------------------------------------------------------------------ */
  function renderAlluvial(data, cfg) {
    const width = Number(cfg.width) || 1200;
    const height = Number(cfg.height) || 760;
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";

    const cols = [
      { title: "01 / GENRE", items: data.genres || [], x: 46 },
      { title: "02 / ARTIST", items: data.artists || [], x: width / 2 - 110 },
      { title: "03 / ALBUM", items: data.albums || [], x: width - 266 },
    ];
    const colW = 220;
    const topY = 122;
    const usableH = height - 190;

    const varIndexMap = new Map((data.variables || []).map((v, i) => [v, i]));
    const anchors = [new Map(), new Map(), new Map()];
    const nodeSvgs = [];

    cols.forEach((col, cIdx) => {
      nodeSvgs.push(`
        <text x="${col.x}" y="${topY - 12}" fill="${accent}" font-family="${fonts.mono}" font-size="${Math.round(10 * scale)}" font-weight="700" stroke="none">${col.title}</text>
      `);
      const total = Math.max(col.items.reduce((s, it) => s + it.count, 0), 1);
      const gap = 8;
      const availH = Math.max(usableH - gap * Math.max(col.items.length - 1, 0), 60);
      let curY = topY;

      col.items.forEach((item, idx) => {
        const h = Math.max(18, (item.count / total) * availH);
        const color =
          cIdx === 1
            ? getVarColor(item.name, varIndexMap.get(item.name) ?? idx, cfg.variableColors, accent)
            : cIdx === 0
              ? "#4e596e"
              : "#2c3548";

        anchors[cIdx].set(item.name, {
          xLeft: col.x,
          xRight: col.x + colW,
          yMid: curY + h / 2,
          color,
        });

        nodeSvgs.push(`
          <rect x="${col.x}" y="${curY.toFixed(1)}" width="${colW}" height="${h.toFixed(1)}" fill="#12161f" stroke="#2c3548" stroke-width="1" />
          <rect x="${col.x}" y="${curY.toFixed(1)}" width="4" height="${h.toFixed(1)}" fill="${color}" />
          <text x="${col.x + 12}" y="${(curY + h / 2 + 4).toFixed(1)}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(11 * scale)}" font-weight="600" stroke="none">${esc(truncate(item.name, 20))}</text>
          <text x="${col.x + colW - 10}" y="${(curY + h / 2 + 4).toFixed(1)}" text-anchor="end" fill="${accent}" font-family="${fonts.mono}" font-size="${Math.round(10 * scale)}" stroke="none">${item.count}x</text>
        `);
        curY += h + gap;
      });
    });

    const ribbons = [];
    (data.leftFlows || []).forEach((f) => {
      const s = anchors[0].get(f.source);
      const t = anchors[1].get(f.target);
      if (!s || !t) return;
      const cx = (s.xRight + t.xLeft) / 2;
      const sw = Math.min(Math.max(1.5, f.weight * 0.25), 14);
      ribbons.push(`<path d="M ${s.xRight} ${s.yMid.toFixed(1)} C ${cx} ${s.yMid.toFixed(1)}, ${cx} ${t.yMid.toFixed(1)}, ${t.xLeft} ${t.yMid.toFixed(1)}" fill="none" stroke="${t.color}" stroke-opacity="0.32" stroke-width="${sw.toFixed(1)}" />`);
    });

    (data.rightFlows || []).forEach((f) => {
      const s = anchors[1].get(f.source);
      const t = anchors[2].get(f.target);
      if (!s || !t) return;
      const cx = (s.xRight + t.xLeft) / 2;
      const sw = Math.min(Math.max(1.5, f.weight * 0.25), 14);
      ribbons.push(`<path d="M ${s.xRight} ${s.yMid.toFixed(1)} C ${cx} ${s.yMid.toFixed(1)}, ${cx} ${t.yMid.toFixed(1)}, ${t.xLeft} ${t.yMid.toFixed(1)}" fill="none" stroke="${s.color}" stroke-opacity="0.32" stroke-width="${sw.toFixed(1)}" />`);
    });

    return buildSvgFrame({
      width,
      height,
      title: cfg.title || "ALLUVIAL TAXONOMY STREAM",
      subtitle: cfg.subtitle || "PROPORTIONAL FLOW FROM GENRE TO ARTIST TO RELEASE",
      footerRight: "3-STAGE TAXONOMY",
      cfg,
      bodySvg: `${ribbons.join("")}${nodeSvgs.join("")}`,
    });
  }

  /* ------------------------------------------------------------------------
     04: Streamgraph
     ------------------------------------------------------------------------ */
  function renderStreamgraph(data, cfg) {
    const width = Number(cfg.width) || 1200;
    const height = Number(cfg.height) || 760;
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";

    const buckets = data.buckets || [];
    const seriesNames = data.seriesNames || [];
    if (!buckets.length || !seriesNames.length) {
      return buildSvgFrame({
        width,
        height,
        title: cfg.title || "TEMPORAL ARTIST STREAMGRAPH",
        subtitle: cfg.subtitle || "NO DATA IN SELECTED WINDOW",
        footerRight: "WITA",
        cfg,
        bodySvg: `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="#626b7f" font-family="${fonts.mono}" font-size="13" stroke="none">NO STREAM DATA</text>`,
      });
    }

    const padLeft = 56;
    const padRight = 230;
    const topY = 110;
    const bottomY = height - 84;
    const plotW = width - padLeft - padRight;
    const plotH = bottomY - topY;
    const centerY = topY + plotH / 2;

    const bucketTotals = buckets.map((b) =>
      seriesNames.reduce((acc, s) => acc + (Number(b.values[s]) || 0), 0)
    );
    const maxStack = Math.max(...bucketTotals, 1);
    const stepX = buckets.length > 1 ? plotW / (buckets.length - 1) : plotW;

    const layers = seriesNames.map((name, sIdx) => {
      const color = getVarColor(name, sIdx, cfg.variableColors, accent);
      const topPts = [];
      const botPts = [];

      buckets.forEach((b, bIdx) => {
        const total = bucketTotals[bIdx];
        let cumBefore = 0;
        for (let k = 0; k < sIdx; k += 1) {
          cumBefore += Number(b.values[seriesNames[k]]) || 0;
        }
        const val = Number(b.values[name]) || 0;
        const y0 = centerY - (total / 2 / maxStack) * plotH + (cumBefore / maxStack) * plotH;
        const y1 = y0 + (val / maxStack) * plotH;
        const x = padLeft + bIdx * stepX;
        topPts.push({ x, y: y0 });
        botPts.push({ x, y: y1 });
      });

      let d = `M ${topPts[0].x.toFixed(1)} ${topPts[0].y.toFixed(1)}`;
      for (let i = 1; i < topPts.length; i += 1) {
        const cx = (topPts[i - 1].x + topPts[i].x) / 2;
        d += ` C ${cx.toFixed(1)} ${topPts[i - 1].y.toFixed(1)}, ${cx.toFixed(1)} ${topPts[i].y.toFixed(1)}, ${topPts[i].x.toFixed(1)} ${topPts[i].y.toFixed(1)}`;
      }
      for (let i = botPts.length - 1; i >= 0; i -= 1) {
        if (i === botPts.length - 1) {
          d += ` L ${botPts[i].x.toFixed(1)} ${botPts[i].y.toFixed(1)}`;
        } else {
          const cx = (botPts[i + 1].x + botPts[i].x) / 2;
          d += ` C ${cx.toFixed(1)} ${botPts[i + 1].y.toFixed(1)}, ${cx.toFixed(1)} ${botPts[i].y.toFixed(1)}, ${botPts[i].x.toFixed(1)} ${botPts[i].y.toFixed(1)}`;
        }
      }
      d += " Z";

      return `<path d="${d}" fill="${color}" fill-opacity="0.78" stroke="#060709" stroke-width="0.7" />`;
    });

    const axisLabels = buckets
      .map((b, idx) => {
        if (buckets.length > 12 && idx % 2 !== 0) return "";
        const x = padLeft + idx * stepX;
        return `
          <line x1="${x.toFixed(1)}" y1="${topY}" x2="${x.toFixed(1)}" y2="${bottomY}" stroke="#1d2330" stroke-width="1" />
          <text x="${x.toFixed(1)}" y="${bottomY + 18}" text-anchor="middle" fill="#626b7f" font-family="${fonts.mono}" font-size="${Math.round(9 * scale)}" stroke="none">${esc(b.label)}</text>
        `;
      })
      .join("");

    const legendX = width - padRight + 24;
    const legend = seriesNames
      .map((name, idx) => {
        const color = getVarColor(name, idx, cfg.variableColors, accent);
        const y = topY + idx * 28;
        const sumPlays = buckets.reduce((s, b) => s + (Number(b.values[name]) || 0), 0);
        return `
          <rect x="${legendX}" y="${y}" width="10" height="10" fill="${color}" />
          <text x="${legendX + 18}" y="${y + 9}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(11 * scale)}" font-weight="600" stroke="none">${esc(truncate(name, 16))}</text>
          <text x="${width - 36}" y="${y + 9}" text-anchor="end" fill="${color}" font-family="${fonts.mono}" font-size="${Math.round(10 * scale)}" stroke="none">${sumPlays}x</text>
        `;
      })
      .join("");

    return buildSvgFrame({
      width,
      height,
      title: cfg.title || "TEMPORAL ARTIST STREAMGRAPH",
      subtitle: cfg.subtitle || `SYMMETRIC VOLUME STREAM ACROSS ${buckets.length} CHRONOLOGICAL WINDOWS`,
      footerRight: `TOP ${seriesNames.length} ARTISTS`,
      cfg,
      bodySvg: `${axisLabels}${layers.join("")}${legend}`,
    });
  }

  /* ------------------------------------------------------------------------
     05: Radial 24-Hour Clock Histogram
     ------------------------------------------------------------------------ */
  function renderRadialClock(data, cfg) {
    const width = Number(cfg.width) || 1200;
    const height = Number(cfg.height) || 760;
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";

    const cx = width * 0.42;
    const cy = (height + 34) / 2;
    const maxR = Math.min(width * 0.34, height * 0.36);
    const innerR = maxR * 0.28;

    const rings = [0.25, 0.5, 0.75, 1]
      .map((ratio) => {
        const r = innerR + ratio * (maxR - innerR);
        return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="#1d2330" stroke-width="1" />`;
      })
      .join("");

    const hours = data.hours || [];
    const maxCount = Math.max(data.maxCount || 1, 1);

    const sectors = hours
      .map((h) => {
        const a0 = ((h.hour - 0.42) / 24) * Math.PI * 2 - Math.PI / 2;
        const a1 = ((h.hour + 0.42) / 24) * Math.PI * 2 - Math.PI / 2;
        const aMid = (h.hour / 24) * Math.PI * 2 - Math.PI / 2;
        const rOuter = innerR + (h.count / maxCount) * (maxR - innerR);

        const quadIdx = h.hour >= 6 && h.hour < 12 ? 0 : h.hour >= 12 && h.hour < 18 ? 1 : h.hour >= 18 ? 2 : 3;
        const quadName = data.variables[quadIdx] || "";
        const color = getVarColor(quadName, quadIdx, cfg.variableColors, accent);

        const x0In = cx + innerR * Math.cos(a0);
        const y0In = cy + innerR * Math.sin(a0);
        const x0Out = cx + rOuter * Math.cos(a0);
        const y0Out = cy + rOuter * Math.sin(a0);
        const x1Out = cx + rOuter * Math.cos(a1);
        const y1Out = cy + rOuter * Math.sin(a1);
        const x1In = cx + innerR * Math.cos(a1);
        const y1In = cy + innerR * Math.sin(a1);

        const labelR = maxR + 18;
        const lx = cx + labelR * Math.cos(aMid);
        const ly = cy + labelR * Math.sin(aMid) + 4;

        return `
          <path d="M ${x0In.toFixed(1)} ${y0In.toFixed(1)} L ${x0Out.toFixed(1)} ${y0Out.toFixed(1)} A ${rOuter.toFixed(1)} ${rOuter.toFixed(1)} 0 0 1 ${x1Out.toFixed(1)} ${y1Out.toFixed(1)} L ${x1In.toFixed(1)} ${y1In.toFixed(1)} Z" fill="${color}" fill-opacity="0.82" />
          <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" fill="${h.count === maxCount ? accent : "#9aa3b5"}" font-family="${fonts.mono}" font-size="${Math.round(10 * scale)}" font-weight="700" stroke="none">${String(h.hour).padStart(2, "0")}</text>
        `;
      })
      .join("");

    const peak = data.peak || { hour: 0, count: 0, topArtist: "—" };
    const rightX = width * 0.74;
    const legendItems = (data.variables || [])
      .map((vName, idx) => {
        const color = getVarColor(vName, idx, cfg.variableColors, accent);
        const y = 160 + idx * 32;
        return `
          <rect x="${rightX}" y="${y}" width="12" height="12" fill="${color}" />
          <text x="${rightX + 20}" y="${y + 10}" fill="${text}" font-family="${fonts.mono}" font-size="${Math.round(11 * scale)}" stroke="none">${esc(vName)}</text>
        `;
      })
      .join("");

    const sidePanel = `
      ${legendItems}
      <line x1="${rightX}" y1="310" x2="${width - 44}" y2="310" stroke="#1d2330" stroke-width="1" />
      <text x="${rightX}" y="340" fill="#626b7f" font-family="${fonts.mono}" font-size="10" stroke="none">CIRCADIAN PEAK HOUR</text>
      <text x="${rightX}" y="370" fill="${accent}" font-family="${fonts.mono}" font-size="${Math.round(24 * scale)}" font-weight="700" stroke="none">${String(peak.hour).padStart(2, "0")}:00 WITA</text>
      <text x="${rightX}" y="394" fill="${text}" font-family="${fonts.mono}" font-size="${Math.round(12 * scale)}" stroke="none">${peak.count} SCROBBLES · TOP: ${esc(peak.topArtist)}</text>
    `;

    return buildSvgFrame({
      width,
      height,
      title: cfg.title || "RADIAL 24-HOUR CIRCADIAN CLOCK",
      subtitle: cfg.subtitle || "POLAR LISTENING DENSITY ACROSS 24 HOURS (ASIA/MAKASSAR)",
      footerRight: `PEAK ${String(peak.hour).padStart(2, "0")}:00 (${peak.count}x)`,
      cfg,
      bodySvg: `${rings}${sectors}<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${innerR.toFixed(1)}" fill="${cfg.cardColor || "#0c0e13"}" stroke="#2c3548" stroke-width="1" /><text x="${cx.toFixed(1)}" y="${(cy + 4).toFixed(1)}" text-anchor="middle" fill="${text}" font-family="${fonts.mono}" font-size="11" font-weight="700" stroke="none">24H WITA</text>${sidePanel}`,
    });
  }

  /* ------------------------------------------------------------------------
     06: Calendar Activity Heatmap
     ------------------------------------------------------------------------ */
  function renderCalendarHeatmap(data, cfg) {
    const width = Number(cfg.width) || 1200;
    const height = Number(cfg.height) || 760;
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";

    const cells = data.cells || [];
    const maxCount = Math.max(data.maxCount || 1, 1);
    const highColor = getVarColor("HIGH INTENSITY", 1, cfg.variableColors, accent);

    const weekCount = Math.max(1, Math.ceil((cells.length + (cells[0]?.dow || 0)) / 7));
    const padX = 76;
    const topY = 145;
    const availW = width - padX - 48;
    const availH = height - 240;
    const cellSize = Math.min(Math.floor(availW / Math.max(weekCount, 8)) - 4, Math.floor(availH / 7) - 4, 48);
    const gap = 4;

    const dows = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const dowLabels = dows
      .map(
        (d, idx) =>
          `<text x="${padX - 12}" y="${topY + idx * (cellSize + gap) + cellSize / 2 + 4}" text-anchor="end" fill="#626b7f" font-family="${fonts.mono}" font-size="${Math.round(10 * scale)}" stroke="none">${d}</text>`
      )
      .join("");

    const offset = cells[0]?.dow || 0;
    const rects = cells
      .map((c, idx) => {
        const pos = idx + offset;
        const weekIdx = Math.floor(pos / 7);
        const dowIdx = pos % 7;
        const x = padX + weekIdx * (cellSize + gap);
        const y = topY + dowIdx * (cellSize + gap);
        const ratio = c.count / maxCount;
        const opacity = c.count === 0 ? 0.08 : 0.2 + ratio * 0.8;
        const fill = c.count === 0 ? "#2c3548" : highColor;

        return `
          <rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" fill="${fill}" fill-opacity="${opacity.toFixed(2)}" stroke="#1d2330" stroke-width="1" />
          ${cellSize >= 26 && c.count > 0 ? `<text x="${x + cellSize / 2}" y="${y + cellSize / 2 + 4}" text-anchor="middle" fill="${ratio > 0.55 ? "#040608" : text}" font-family="${fonts.mono}" font-size="9" font-weight="700" stroke="none">${c.count}</text>` : ""}
        `;
      })
      .join("");

    return buildSvgFrame({
      width,
      height,
      title: cfg.title || "DAILY SCROBBLE ACTIVITY MATRIX",
      subtitle: cfg.subtitle || `${data.totalPlays} TOTAL PLAYS ACROSS ${data.activeDays} ACTIVE DAYS`,
      footerRight: `PEAK DAY ${maxCount}x`,
      cfg,
      bodySvg: `${dowLabels}${rects}`,
    });
  }

  /* ------------------------------------------------------------------------
     07: Artist-Album Proportional Treemap
     ------------------------------------------------------------------------ */
  function renderTreemap(data, cfg) {
    const width = Number(cfg.width) || 1200;
    const height = Number(cfg.height) || 760;
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";

    const nodes = data.nodes || [];
    const total = Math.max(data.total || 1, 1);

    let x = 36;
    let y = 98;
    let w = width - 72;
    let h = height - 160;
    let remaining = total;
    const tiles = [];

    nodes.forEach((node, idx) => {
      const share = node.count / remaining;
      const color = getVarColor(node.name, idx, cfg.variableColors, accent);
      let rx = x;
      let ry = y;
      let rw = w;
      let rh = h;

      if (w >= h) {
        rw = Math.max(24, w * share);
        x += rw;
        w -= rw;
      } else {
        rh = Math.max(24, h * share);
        y += rh;
        h -= rh;
      }
      remaining = Math.max(remaining - node.count, 1);

      const pct = ((node.count / total) * 100).toFixed(1);
      tiles.push(`
        <rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="1.2" />
        ${rw > 70 && rh > 42 ? `<text x="${(rx + 10).toFixed(1)}" y="${(ry + 22).toFixed(1)}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(13 * scale)}" font-weight="700" stroke="none">${esc(truncate(node.name, Math.floor(rw / 8)))}</text>` : ""}
        ${rw > 70 && rh > 62 ? `<text x="${(rx + 10).toFixed(1)}" y="${(ry + 40).toFixed(1)}" fill="${color}" font-family="${fonts.mono}" font-size="${Math.round(11 * scale)}" font-weight="700" stroke="none">${node.count}x (${pct}%)</text>` : ""}
        ${rw > 110 && rh > 82 && node.topAlbum ? `<text x="${(rx + 10).toFixed(1)}" y="${(ry + 58).toFixed(1)}" fill="#9aa3b5" font-family="${fonts.sans}" font-size="${Math.round(10 * scale)}" stroke="none">${esc(truncate(node.topAlbum, Math.floor(rw / 7)))}</text>` : ""}
      `);
    });

    return buildSvgFrame({
      width,
      height,
      title: cfg.title || "PROPORTIONAL ARTIST SHARE TREEMAP",
      subtitle: cfg.subtitle || `AREA WEIGHTED BY TOTAL SCROBBLE VOLUME (TOP ${nodes.length} ARTISTS)`,
      footerRight: `${total} SCROBBLES`,
      cfg,
      bodySvg: tiles.join(""),
    });
  }

  /* ------------------------------------------------------------------------
     08: Chord Transition Matrix
     ------------------------------------------------------------------------ */
  function renderChord(data, cfg) {
    const width = Number(cfg.width) || 1200;
    const height = Number(cfg.height) || 760;
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";

    const nodes = data.nodes || [];
    const matrix = data.matrix || [];
    const cx = width * 0.43;
    const cy = (height + 34) / 2;
    const radius = Math.min(width * 0.31, height * 0.34);

    if (nodes.length < 2) {
      return buildSvgFrame({
        width,
        height,
        title: cfg.title || "SEQUENTIAL ARTIST CHORD MATRIX",
        subtitle: cfg.subtitle || "INSUFFICIENT TRANSITIONS",
        footerRight: "WITA",
        cfg,
        bodySvg: "",
      });
    }

    const totalPlays = Math.max(nodes.reduce((s, n) => s + n.count, 0), 1);
    const gapAngle = 0.04;
    const availAngle = Math.PI * 2 - gapAngle * nodes.length;
    let curAngle = -Math.PI / 2;

    const arcs = nodes.map((n, idx) => {
      const span = Math.max(0.08, (n.count / totalPlays) * availAngle);
      const start = curAngle;
      const end = curAngle + span;
      const mid = (start + end) / 2;
      curAngle = end + gapAngle;
      return {
        ...n,
        idx,
        start,
        end,
        mid,
        color: getVarColor(n.name, idx, cfg.variableColors, accent),
      };
    });

    const chords = [];
    for (let i = 0; i < arcs.length; i += 1) {
      for (let j = i + 1; j < arcs.length; j += 1) {
        const weight = (matrix[i] && matrix[i][j]) || 0;
        if (weight <= 0) continue;
        const a = arcs[i];
        const b = arcs[j];
        const x1 = cx + (radius - 8) * Math.cos(a.mid);
        const y1 = cy + (radius - 8) * Math.sin(a.mid);
        const x2 = cx + (radius - 8) * Math.cos(b.mid);
        const y2 = cy + (radius - 8) * Math.sin(b.mid);
        const sw = Math.min(Math.max(1.2, weight * 0.45), 9);

        chords.push(`<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${a.color}" stroke-opacity="0.38" stroke-width="${sw.toFixed(1)}" />`);
      }
    }

    const arcSvgs = arcs.map((a) => {
      const x1 = cx + radius * Math.cos(a.start);
      const y1 = cy + radius * Math.sin(a.start);
      const x2 = cx + radius * Math.cos(a.end);
      const y2 = cy + radius * Math.sin(a.end);
      const largeArc = a.end - a.start > Math.PI ? 1 : 0;

      const lx = cx + (radius + 20) * Math.cos(a.mid);
      const ly = cy + (radius + 20) * Math.sin(a.mid) + 4;
      const anchor = Math.cos(a.mid) >= 0 ? "start" : "end";

      return `
        <path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius} ${radius} 0 ${largeArc} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${a.color}" stroke-width="10" />
        <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(11 * scale)}" font-weight="600" stroke="none">${esc(truncate(a.name, 16))}</text>
      `;
    });

    const legendX = width * 0.77;
    const legend = arcs
      .map((a, idx) => {
        const y = 130 + idx * 28;
        return `
          <rect x="${legendX}" y="${y}" width="10" height="10" fill="${a.color}" />
          <text x="${legendX + 18}" y="${y + 9}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(11 * scale)}" stroke="none">${esc(truncate(a.name, 15))}</text>
          <text x="${width - 36}" y="${y + 9}" text-anchor="end" fill="${a.color}" font-family="${fonts.mono}" font-size="10" stroke="none">${a.count}x</text>
        `;
      })
      .join("");

    return buildSvgFrame({
      width,
      height,
      title: cfg.title || "SEQUENTIAL ARTIST CO-OCCURRENCE CHORD",
      subtitle: cfg.subtitle || "DIRECT PLAY-TO-PLAY TRANSITIONS BETWEEN TOP ARTISTS",
      footerRight: `${arcs.length} NODES`,
      cfg,
      bodySvg: `${chords.join("")}${arcSvgs.join("")}${legend}`,
    });
  }

  /* ------------------------------------------------------------------------
     09: Bump Rank Trajectory Chart
     ------------------------------------------------------------------------ */
  function renderBumpChart(data, cfg) {
    const width = Number(cfg.width) || 1200;
    const height = Number(cfg.height) || 760;
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";

    const periods = data.periods || [];
    const series = data.series || [];
    const maxRank = Math.max(data.maxRank || 6, 3);

    const padLeft = 72;
    const padRight = 210;
    const topY = 124;
    const bottomY = height - 86;
    const plotW = width - padLeft - padRight;
    const plotH = bottomY - topY;

    const rankGrid = Array.from({ length: maxRank }, (_, r) => {
      const y = topY + (r / Math.max(maxRank - 1, 1)) * plotH;
      return `
        <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${padLeft + plotW}" y2="${y.toFixed(1)}" stroke="#1d2330" stroke-width="1" />
        <text x="${padLeft - 14}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${r === 0 ? accent : "#626b7f"}" font-family="${fonts.mono}" font-size="${Math.round(11 * scale)}" font-weight="700" stroke="none">#${r + 1}</text>
      `;
    }).join("");

    const stepX = periods.length > 1 ? plotW / (periods.length - 1) : plotW / 2;
    const colHeaders = periods
      .map((p, idx) => {
        const x = periods.length > 1 ? padLeft + idx * stepX : padLeft + plotW / 2;
        return `<text x="${x.toFixed(1)}" y="${topY - 16}" text-anchor="middle" fill="#9aa3b5" font-family="${fonts.mono}" font-size="${Math.round(10 * scale)}" stroke="none">${esc(p.dayRangeLabel)}</text>`;
      })
      .join("");

    const lines = series.map((s, sIdx) => {
      const color = getVarColor(s.name, sIdx, cfg.variableColors, accent);
      let pathD = "";
      const dots = [];
      let prevPt = null;

      s.points.forEach((pt, idx) => {
        if (pt.rank === null) {
          prevPt = null;
          return;
        }
        const x = periods.length > 1 ? padLeft + idx * stepX : padLeft + plotW / 2;
        const y = topY + ((pt.rank - 1) / Math.max(maxRank - 1, 1)) * plotH;

        if (!prevPt) {
          pathD += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
        } else {
          const cx = (prevPt.x + x) / 2;
          pathD += ` C ${cx.toFixed(1)} ${prevPt.y.toFixed(1)}, ${cx.toFixed(1)} ${y.toFixed(1)}, ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        prevPt = { x, y };
        dots.push(`
          <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" fill="${cfg.cardColor || "#0c0e13"}" stroke="${color}" stroke-width="2" />
          <text x="${x.toFixed(1)}" y="${(y + 3.5).toFixed(1)}" text-anchor="middle" fill="${text}" font-family="${fonts.mono}" font-size="9" font-weight="700" stroke="none">${pt.count}</text>
        `);
      });

      const legendY = topY + sIdx * 34;
      const legendX = width - padRight + 24;
      const legendItem = `
        <line x1="${legendX}" y1="${legendY}" x2="${legendX + 18}" y2="${legendY}" stroke="${color}" stroke-width="3" />
        <text x="${legendX + 26}" y="${legendY + 4}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(12 * scale)}" font-weight="600" stroke="none">${esc(truncate(s.name, 16))}</text>
      `;

      return `${pathD ? `<path d="${pathD}" fill="none" stroke="${color}" stroke-width="2.5" />` : ""}${dots.join("")}${legendItem}`;
    });

    return buildSvgFrame({
      width,
      height,
      title: cfg.title || "ARTIST RANK TRAJECTORY (BUMP CHART)",
      subtitle: cfg.subtitle || `POSITION SHIFTS ACROSS ${periods.length} ACTIVE LISTENING PERIODS`,
      footerRight: `TOP ${maxRank} RANKS`,
      cfg,
      bodySvg: `${rankGrid}${colHeaders}${lines.join("")}`,
    });
  }

  /* ------------------------------------------------------------------------
     10: 9:16 Editorial Summary Poster
     ------------------------------------------------------------------------ */
  function renderEditorialPoster(data, cfg) {
    const width = Number(cfg.width) || 900;
    const height = Number(cfg.height) || 1600;
    const fonts = resolveFonts(cfg.fontMode);
    const scale = Number(cfg.fontScale) || 1;
    const text = cfg.textColor || "#f4f6fa";
    const accent = cfg.accentColor || "#00e5ff";

    const kpis = [
      { label: "TOTAL SCROBBLES", value: Number(data.totalScrobbles || 0).toLocaleString("en-US") },
      { label: "VOLUME", value: `${data.totalHours} HRS` },
      { label: "UNIQUE ARTISTS", value: String(data.uniqueArtists) },
      { label: "CIRCADIAN PEAK", value: data.peakHour },
    ];

    const kpiW = (width - 68) / 2;
    const kpiSvg = kpis
      .map((k, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const x = 34 + col * kpiW;
        const y = 104 + row * 116;
        return `
          <rect x="${x}" y="${y}" width="${kpiW}" height="116" fill="rgba(255,255,255,0.015)" stroke="#1d2330" stroke-width="1" />
          <text x="${x + 18}" y="${y + 30}" fill="#626b7f" font-family="${fonts.mono}" font-size="${Math.round(11 * scale)}" stroke="none">${k.label}</text>
          <text x="${x + 18}" y="${y + 78}" fill="${idx === 0 ? accent : text}" font-family="${fonts.mono}" font-size="${Math.round(32 * scale)}" font-weight="700" stroke="none">${esc(k.value)}</text>
        `;
      })
      .join("");

    const artistsY = 376;
    const maxArtistPlays = Math.max(...(data.topArtists || []).map((a) => a.count), 1);
    const artistsSvg = (data.topArtists || [])
      .map((a, idx) => {
        const y = artistsY + 34 + idx * 82;
        const color = getVarColor(a.name, idx, cfg.variableColors, accent);
        const barW = Math.max(16, (a.count / maxArtistPlays) * (width - 140));
        return `
          <text x="34" y="${y}" fill="${color}" font-family="${fonts.mono}" font-size="${Math.round(14 * scale)}" font-weight="700" stroke="none">0${a.rank}</text>
          <text x="74" y="${y}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(20 * scale)}" font-weight="700" stroke="none">${esc(truncate(a.name, 26))}</text>
          <text x="${width - 34}" y="${y}" text-anchor="end" fill="${color}" font-family="${fonts.mono}" font-size="${Math.round(16 * scale)}" font-weight="700" stroke="none">${a.count}x</text>
          <rect x="74" y="${y + 14}" width="${width - 108}" height="6" fill="#12161f" />
          <rect x="74" y="${y + 14}" width="${barW.toFixed(1)}" height="6" fill="${color}" />
        `;
      })
      .join("");

    const tracksY = 840;
    const tracksSvg = (data.topTracks || [])
      .map((t, idx) => {
        const y = tracksY + 38 + idx * 116;
        return `
          <rect x="34" y="${y - 24}" width="${width - 68}" height="96" fill="rgba(255,255,255,0.015)" stroke="#1d2330" stroke-width="1" />
          <text x="54" y="${y + 14}" fill="${accent}" font-family="${fonts.mono}" font-size="${Math.round(15 * scale)}" font-weight="700" stroke="none">0${t.rank}</text>
          <text x="98" y="${y + 12}" fill="${text}" font-family="${fonts.sans}" font-size="${Math.round(18 * scale)}" font-weight="700" stroke="none">${esc(truncate(t.name, 30))}</text>
          <text x="98" y="${y + 38}" fill="#9aa3b5" font-family="${fonts.mono}" font-size="${Math.round(12 * scale)}" stroke="none">${esc(truncate(t.artist, 32))}</text>
          <text x="${width - 54}" y="${y + 24}" text-anchor="end" fill="${accent}" font-family="${fonts.mono}" font-size="${Math.round(18 * scale)}" font-weight="700" stroke="none">${t.count}x</text>
        `;
      })
      .join("");

    const bodySvg = `
      ${kpiSvg}
      <text x="34" y="${artistsY}" fill="${accent}" font-family="${fonts.mono}" font-size="${Math.round(12 * scale)}" font-weight="700" letter-spacing="1.4" stroke="none">01 // TOP ARTISTS LEDGER</text>
      ${artistsSvg}
      <text x="34" y="${tracksY}" fill="${accent}" font-family="${fonts.mono}" font-size="${Math.round(12 * scale)}" font-weight="700" letter-spacing="1.4" stroke="none">02 // MOST REPLAYED TRACKS</text>
      ${tracksSvg}
    `;

    return buildSvgFrame({
      width,
      height,
      title: cfg.title || "NEECAP // LISTENING REPORT",
      subtitle: cfg.subtitle || data.dateSpan,
      footerRight: "SWISS TELEMETRY EDITION",
      cfg,
      bodySvg,
    });
  }

  /* ------------------------------------------------------------------------
     High-DPI PNG & SVG Export Pipeline
     ------------------------------------------------------------------------ */
  async function exportSvgElementToPng(svgEl, filename, scaleFactor) {
    if (!svgEl) throw new Error("No active SVG canvas to export");

    const cloned = svgEl.cloneNode(true);
    const width = Number(cloned.getAttribute("width")) || 1200;
    const height = Number(cloned.getAttribute("height")) || 760;
    cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");

    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(cloned);
    const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("SVG rasterization failed"));
        image.src = url;
      });

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(width * scaleFactor);
      canvas.height = Math.round(height * scaleFactor);
      const ctx = canvas.getContext("2d");
      ctx.scale(scaleFactor, scaleFactor);
      ctx.drawImage(img, 0, 0, width, height);

      const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      const dlUrl = URL.createObjectURL(pngBlob);
      const link = document.createElement("a");
      link.href = dlUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function exportSvgElementToFile(svgEl, filename) {
    if (!svgEl) throw new Error("No active SVG canvas to export");
    const cloned = svgEl.cloneNode(true);
    cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const svgString = new XMLSerializer().serializeToString(cloned);
    const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  global.NeecapRenderers = {
    DEFAULT_SERIES_PALETTE,
    renderSerpentineSankey,
    renderAlluvial,
    renderStreamgraph,
    renderRadialClock,
    renderCalendarHeatmap,
    renderTreemap,
    renderChord,
    renderBumpChart,
    renderEditorialPoster,
    exportSvgElementToPng,
    exportSvgElementToFile,
  };
})(window);
