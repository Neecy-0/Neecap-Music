const DIMENSIONS = {
  "9:16": { w: 1080, h: 1920 },
  "4:5": { w: 1080, h: 1350 },
  "1:1": { w: 1080, h: 1080 },
  "16:9": { w: 1920, h: 1080 }
};

export const DEFAULT_PALETTE = [
  "#00E5FF",
  "#FF2E63",
  "#FFB800",
  "#7B61FF",
  "#00F59B",
  "#FF6B35",
  "#38BDF8",
  "#E879F9",
  "#A3E635",
  "#F43F5E"
];

function esc(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getColor(name, colorMap, idx = 0) {
  return colorMap[name] || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
}

function renderHeader(w, title, subtitle) {
  return `
    <rect x="0" y="0" width="${w}" height="100%" fill="#0B0C10" />
    <text x="64" y="88" fill="#F2F4F8" font-family="Inter, sans-serif" font-size="34" font-weight="700" letter-spacing="2">${esc(title)}</text>
    <text x="64" y="124" fill="#8B93A5" font-family="Inter, sans-serif" font-size="18" letter-spacing="1">${esc(subtitle)}</text>
    <line x1="64" y1="146" x2="${w - 64}" y2="146" stroke="#1E222B" stroke-width="2" />
  `;
}

function renderSankey(data, w, h, colorMap, inverted = false) {
  const periods = data.periods;
  const topY = 190;
  const usableH = h - 260;
  const rowH = usableH / 10;
  const leftX = 64;
  const rightX = w - 64;
  const usableW = rightX - leftX;

  let linksSvg = "";
  let nodesSvg = "";
  const nodeCoords = [];

  for (let r = 0; r < 10; r++) {
    const p = periods[r];
    const y = topY + r * rowH;
    const isEven = r % 2 === 0;
    const leftToRight = inverted ? !isEven : isEven;
    const cols = 5;
    const stepX = (usableW - 180) / (cols - 1);

    nodesSvg += `<text x="${leftX}" y="${y + 24}" fill="#00E5FF" font-family="Inter, sans-serif" font-size="16" font-weight="700">${esc(p.label)}</text>`;

    const rowMap = new Map();
    if (p.artists.length === 0) {
      nodesSvg += `<text x="${leftX + 110}" y="${y + 24}" fill="#4A5162" font-family="Inter, sans-serif" font-size="15">No scrobbles recorded</text>`;
    } else {
      p.artists.forEach((art, i) => {
        const colIdx = leftToRight ? i : cols - 1 - i;
        const cx = leftX + 120 + colIdx * stepX;
        const cy = y + 36;
        const color = getColor(art.name, colorMap, i);
        rowMap.set(art.name, { cx, cy, color, count: art.count });

        nodesSvg += `
          <circle cx="${cx}" cy="${cy - 22}" r="7" fill="${color}" />
          <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#F2F4F8" font-family="Inter, sans-serif" font-size="16" font-weight="600">${esc(art.name)}</text>
          <text x="${cx}" y="${cy + 24}" text-anchor="middle" fill="${color}" font-family="Inter, sans-serif" font-size="14" font-weight="700">${art.count}x</text>
        `;
      });
    }
    nodeCoords.push(rowMap);
  }

  for (let r = 0; r < 9; r++) {
    const curr = nodeCoords[r];
    const next = nodeCoords[r + 1];
    for (const [artist, cPos] of curr.entries()) {
      if (next.has(artist)) {
        const nPos = next.get(artist);
        const midY = (cPos.cy + nPos.cy) / 2;
        linksSvg += `<path d="M ${cPos.cx} ${cPos.cy + 30} C ${cPos.cx} ${midY}, ${nPos.cx} ${midY}, ${nPos.cx} ${nPos.cy - 30}" fill="none" stroke="${cPos.color}" stroke-opacity="0.32" stroke-width="5" />`;
      }
    }
  }

  const label = inverted ? "02 INVERTED-S SANKEY FLOW" : "01 S-SHAPED SANKEY FLOW";
  return renderHeader(w, label, `TOP 5 ARTISTS PER 3-DAY WINDOW • ${data.total} SCROBBLES`) + linksSvg + nodesSvg;
}

function renderAlluvial(data, w, h, colorMap) {
  const artists = data.topArtists.slice(0, 6);
  const albums = data.topAlbums.slice(0, 6);
  const tracks = data.topTracks.slice(0, 6);
  const cols = [artists, albums, tracks];
  const colTitles = ["TOP ARTISTS", "TOP ALBUMS", "TOP TRACKS"];
  const colX = [110, w / 2 - 90, w - 290];
  const startY = 230;
  const boxH = (h - 320) / 6;

  let svg = renderHeader(w, "03 ALLUVIAL STREAM", "PROPORTIONAL DISTRIBUTION ACROSS ARTISTS, ALBUMS & TRACKS");

  cols.forEach((items, cIdx) => {
    const x = colX[cIdx];
    svg += `<text x="${x}" y="195" fill="#8B93A5" font-family="Inter, sans-serif" font-size="15" font-weight="700">${colTitles[cIdx]}</text>`;
    items.forEach((item, i) => {
      const y = startY + i * boxH;
      const color = getColor(item.name, colorMap, i + cIdx);
      svg += `
        <rect x="${x}" y="${y}" width="180" height="${boxH - 18}" rx="6" fill="#14171F" stroke="${color}" stroke-width="2" />
        <text x="${x + 12}" y="${y + 28}" fill="#F2F4F8" font-family="Inter, sans-serif" font-size="14" font-weight="600">${esc(item.name.slice(0, 20))}</text>
        <text x="${x + 12}" y="${y + 50}" fill="${color}" font-family="Inter, sans-serif" font-size="13" font-weight="700">${item.count}x</text>
      `;
      if (cIdx < 2 && cols[cIdx + 1][i]) {
        const nx = colX[cIdx + 1];
        const ny = startY + i * boxH + (boxH - 18) / 2;
        const cy = y + (boxH - 18) / 2;
        svg += `<path d="M ${x + 180} ${cy} C ${(x + 180 + nx) / 2} ${cy}, ${(x + 180 + nx) / 2} ${ny}, ${nx} ${ny}" fill="none" stroke="${color}" stroke-opacity="0.3" stroke-width="8" />`;
      }
    });
  });
  return svg;
}

function renderStreamgraph(data, w, h, colorMap) {
  const top5 = data.topArtists.slice(0, 5);
  const periods = data.periods;
  const baseY = h * 0.56;
  const leftX = 90;
  const stepX = (w - 180) / 9;
  let svg = renderHeader(w, "04 STREAMGRAPH", "SYMMETRIC VOLUME WAVES ACROSS 10 THREE-DAY PERIODS");

  top5.forEach((art, idx) => {
    const color = getColor(art.name, colorMap, idx);
    let topPts = [];
    let botPts = [];
    for (let p = 0; p < 10; p++) {
      const found = periods[p].artists.find((a) => a.name === art.name);
      const val = found ? found.count : 0.4;
      const amp = val * 18 + (5 - idx) * 14;
      const x = leftX + p * stepX;
      topPts.push(`${x},${baseY - amp}`);
      botPts.unshift(`${x},${baseY + amp}`);
    }
    svg += `<polygon points="${topPts.concat(botPts).join(" ")}" fill="${color}" fill-opacity="0.42" />`;
    svg += `<text x="${leftX}" y="${h - 190 + idx * 30}" fill="${color}" font-family="Inter, sans-serif" font-size="16" font-weight="700">● ${esc(art.name)} (${art.count}x)</text>`;
  });
  return svg;
}

function renderRadialClock(data, w, h, colorMap) {
  const cx = w / 2;
  const cy = h / 2 + 40;
  const maxR = Math.min(w, h) * 0.34;
  const minR = maxR * 0.32;
  const maxVal = Math.max(...data.hourly, 1);
  const accent = getColor(data.topArtists[0]?.name || "Clock", colorMap, 0);

  let svg = renderHeader(w, "05 RADIAL 24-H CLOCK", "LISTENING DENSITY BY HOUR (WITA / UTC+8)");
  svg += `<circle cx="${cx}" cy="${cy}" r="${minR}" fill="none" stroke="#262A33" stroke-width="2" />`;

  for (let hr = 0; hr < 24; hr++) {
    const angle = (hr / 24) * Math.PI * 2 - Math.PI / 2;
    const val = data.hourly[hr];
    const r = minR + (val / maxVal) * (maxR - minR);
    const x1 = cx + Math.cos(angle) * minR;
    const y1 = cy + Math.sin(angle) * minR;
    const x2 = cx + Math.cos(angle) * r;
    const y2 = cy + Math.sin(angle) * r;
    const lx = cx + Math.cos(angle) * (maxR + 30);
    const ly = cy + Math.sin(angle) * (maxR + 30);

    svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${accent}" stroke-width="14" stroke-linecap="round" />`;
    svg += `<text x="${lx}" y="${ly + 5}" text-anchor="middle" fill="#8B93A5" font-family="Inter, sans-serif" font-size="14">${String(hr).padStart(2, "0")}</text>`;
  }
  return svg;
}

function renderCalendarHeatmap(data, w, h, colorMap) {
  const entries = [...data.dailyMap.entries()].slice(-35);
  const maxVal = Math.max(...entries.map((e) => e[1]), 1);
  const accent = getColor(data.topArtists[0]?.name || "Heatmap", colorMap, 0);
  const cols = 7;
  const cell = Math.min((w - 160) / cols, 110);
  const startX = (w - cols * cell) / 2;
  const startY = 240;

  let svg = renderHeader(w, "06 CALENDAR HEATMAP", "DAILY SCROBBLE INTENSITY MATRIX (WITA)");
  entries.forEach(([dateKey, count], idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    const x = startX + c * cell;
    const y = startY + r * cell;
    const alpha = 0.15 + (count / maxVal) * 0.85;
    svg += `
      <rect x="${x + 4}" y="${y + 4}" width="${cell - 8}" height="${cell - 8}" rx="8" fill="${accent}" fill-opacity="${alpha.toFixed(2)}" />
      <text x="${x + cell / 2}" y="${y + cell / 2 - 4}" text-anchor="middle" fill="#F2F4F8" font-family="Inter, sans-serif" font-size="14" font-weight="700">${dateKey.slice(5)}</text>
      <text x="${x + cell / 2}" y="${y + cell / 2 + 16}" text-anchor="middle" fill="#F2F4F8" font-family="Inter, sans-serif" font-size="13">${count}x</text>
    `;
  });
  return svg;
}

function renderTreemap(data, w, h, colorMap) {
  const top = data.topArtists.slice(0, 8);
  const total = top.reduce((acc, a) => acc + a.count, 0) || 1;
  let curY = 190;
  const boxW = w - 128;
  const availH = h - 250;

  let svg = renderHeader(w, "07 ARTIST TREEMAP", "PROPORTIONAL SHARE OF TOP ARTISTS");
  top.forEach((art, idx) => {
    const bh = Math.max((art.count / total) * availH, 48);
    const color = getColor(art.name, colorMap, idx);
    svg += `
      <rect x="64" y="${curY}" width="${boxW}" height="${bh - 8}" rx="8" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="2" />
      <text x="86" y="${curY + 32}" fill="#F2F4F8" font-family="Inter, sans-serif" font-size="20" font-weight="700">${esc(art.name)}</text>
      <text x="${w - 86}" y="${curY + 32}" text-anchor="end" fill="${color}" font-family="Inter, sans-serif" font-size="18" font-weight="700">${art.count}x</text>
    `;
    curY += bh;
  });
  return svg;
}

function renderChordMatrix(data, w, h, colorMap) {
  const top = data.topArtists.slice(0, 8);
  const cx = w / 2;
  const cy = h / 2 + 40;
  const r = Math.min(w, h) * 0.34;
  const pos = new Map();

  let svg = renderHeader(w, "08 CHORD MATRIX", "CONSECUTIVE SESSION ARTIST TRANSITIONS");
  top.forEach((art, i) => {
    const ang = (i / top.length) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(ang) * r;
    const y = cy + Math.sin(ang) * r;
    const color = getColor(art.name, colorMap, i);
    pos.set(art.name, { x, y, color });
    svg += `
      <circle cx="${x}" cy="${y}" r="12" fill="${color}" />
      <text x="${cx + Math.cos(ang) * (r + 36)}" y="${cy + Math.sin(ang) * (r + 36)}" text-anchor="middle" fill="#F2F4F8" font-family="Inter, sans-serif" font-size="15" font-weight="700">${esc(art.name)}</text>
    `;
  });

  for (const [pair, count] of data.pairCounts.entries()) {
    const [a, b] = pair.split("|||");
    if (pos.has(a) && pos.has(b)) {
      const pa = pos.get(a);
      const pb = pos.get(b);
      svg += `<path d="M ${pa.x} ${pa.y} Q ${cx} ${cy} ${pb.x} ${pb.y}" fill="none" stroke="${pa.color}" stroke-opacity="0.45" stroke-width="${Math.min(count * 2 + 2, 14)}" />`;
    }
  }
  return svg;
}

function renderBumpChart(data, w, h, colorMap) {
  const top5 = data.topArtists.slice(0, 5);
  const leftX = 110;
  const stepX = (w - 220) / 9;
  const topY = 240;
  const stepY = (h - 360) / 5;

  let svg = renderHeader(w, "09 BUMP TRAJECTORY", "RANK SHIFT ACROSS 10 THREE-DAY WINDOWS");
  top5.forEach((art, idx) => {
    const color = getColor(art.name, colorMap, idx);
    const pts = [];
    for (let p = 0; p < 10; p++) {
      const rankIdx = data.periods[p].artists.findIndex((a) => a.name === art.name);
      const rank = rankIdx === -1 ? 5 : rankIdx;
      const x = leftX + p * stepX;
      const y = topY + rank * stepY;
      pts.push(`${x},${y}`);
      svg += `<circle cx="${x}" cy="${y}" r="7" fill="${color}" />`;
    }
    svg += `<polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="4" />`;
    svg += `<text x="${leftX}" y="${h - 140 + idx * 24}" fill="${color}" font-family="Inter, sans-serif" font-size="15" font-weight="700">${esc(art.name)}</text>`;
  });
  return svg;
}

function renderPoster(data, w, h, colorMap) {
  const top5 = data.topArtists.slice(0, 5);
  const topTrack = data.topTracks[0] || { name: "N/A", count: 0 };
  const accent = getColor(top5[0]?.name || "Poster", colorMap, 0);

  let svg = renderHeader(w, "10 NEECAP RECEIPT POSTER", "PERSONAL LISTENING ARCHIVE • WITA");
  svg += `
    <rect x="64" y="180" width="${w - 128}" height="170" rx="12" fill="#14171F" stroke="${accent}" stroke-width="2" />
    <text x="96" y="232" fill="#8B93A5" font-family="Inter, sans-serif" font-size="16" font-weight="700">TOTAL SCROBBLES</text>
    <text x="96" y="305" fill="${accent}" font-family="Inter, sans-serif" font-size="68" font-weight="800">${data.total}x</text>
    <text x="64" y="410" fill="#8B93A5" font-family="Inter, sans-serif" font-size="18" font-weight="700">TOP 5 ARTISTS</text>
  `;

  top5.forEach((art, idx) => {
    const y = 465 + idx * 96;
    const color = getColor(art.name, colorMap, idx);
    svg += `
      <text x="64" y="${y}" fill="${color}" font-family="Inter, sans-serif" font-size="28" font-weight="800">0${idx + 1}</text>
      <text x="126" y="${y}" fill="#F2F4F8" font-family="Inter, sans-serif" font-size="28" font-weight="700">${esc(art.name)}</text>
      <text x="126" y="${y + 30}" fill="${color}" font-family="Inter, sans-serif" font-size="18" font-weight="700">${art.count}x</text>
    `;
  });

  const footerY = Math.min(h - 140, 1000);
  svg += `
    <line x1="64" y1="${footerY - 30}" x2="${w - 64}" y2="${footerY - 30}" stroke="#262A33" stroke-width="2" />
    <text x="64" y="${footerY + 10}" fill="#8B93A5" font-family="Inter, sans-serif" font-size="16" font-weight="700">MOST PLAYED TRACK</text>
    <text x="64" y="${footerY + 46}" fill="#F2F4F8" font-family="Inter, sans-serif" font-size="22" font-weight="700">${esc(topTrack.name)} (${topTrack.count}x)</text>
  `;
  return svg;
}

export function renderVisualization(svgEl, modelId, ratioKey, aggregatedData, colorMap) {
  const dim = DIMENSIONS[ratioKey] || DIMENSIONS["9:16"];
  svgEl.setAttribute("viewBox", `0 0 ${dim.w} ${dim.h}`);

  const map = {
    "01": () => renderSankey(aggregatedData, dim.w, dim.h, colorMap, false),
    "02": () => renderSankey(aggregatedData, dim.w, dim.h, colorMap, true),
    "03": () => renderAlluvial(aggregatedData, dim.w, dim.h, colorMap),
    "04": () => renderStreamgraph(aggregatedData, dim.w, dim.h, colorMap),
    "05": () => renderRadialClock(aggregatedData, dim.w, dim.h, colorMap),
    "06": () => renderCalendarHeatmap(aggregatedData, dim.w, dim.h, colorMap),
    "07": () => renderTreemap(aggregatedData, dim.w, dim.h, colorMap),
    "08": () => renderChordMatrix(aggregatedData, dim.w, dim.h, colorMap),
    "09": () => renderBumpChart(aggregatedData, dim.w, dim.h, colorMap),
    "10": () => renderPoster(aggregatedData, dim.w, dim.h, colorMap)
  };

  svgEl.innerHTML = (map[modelId] || map["01"])();
}
