export const THEME_PRESETS = {
  prototype: {
    bgColor: "#0F172A",
    cardColor: "#1E293B",
    singleColor: "#64748B",
    textPrimary: "#F8FAFC",
    textSecondary: "#94A3B8",
    textCount: "#CBD5E1",
    borderColor: "#334155"
  },
  obsidian: {
    bgColor: "#090D16",
    cardColor: "#111827",
    singleColor: "#475569",
    textPrimary: "#F8FAFC",
    textSecondary: "#94A3B8",
    textCount: "#CBD5E1",
    borderColor: "#1E293B"
  },
  neon: {
    bgColor: "#05070E",
    cardColor: "#0C1324",
    singleColor: "#334155",
    textPrimary: "#FFFFFF",
    textSecondary: "#7DD3FC",
    textCount: "#38BDF8",
    borderColor: "#1E293B"
  },
  charcoal: {
    bgColor: "#171614",
    cardColor: "#24211E",
    singleColor: "#57534E",
    textPrimary: "#FAF8F5",
    textSecondary: "#A8A29E",
    textCount: "#D6D3D1",
    borderColor: "#36322E"
  },
  editorial: {
    bgColor: "#F8FAFC",
    cardColor: "#FFFFFF",
    singleColor: "#94A3B8",
    textPrimary: "#0F172A",
    textSecondary: "#475569",
    textCount: "#334155",
    borderColor: "#CBD5E1"
  }
};

// Bank 28 warna kontras tinggi gaya prototipe tanpa satu pun duplikat kode warna
export const PROTOTYPE_COLOR_BANK = [
  "#FF7A2F",
  "#10D9A0",
  "#FF3B9A",
  "#8B7EFF",
  "#FBBF24",
  "#38BDF8",
  "#F43F5E",
  "#A3E635",
  "#C084FC",
  "#2DD4BF",
  "#FB923C",
  "#60A5FA",
  "#E879F9",
  "#34D399",
  "#FACC15",
  "#F87171",
  "#818CF8",
  "#4ADE80",
  "#FB7185",
  "#22D3EE",
  "#FDBA74",
  "#A78BFA",
  "#6EE7B7",
  "#FDE047",
  "#93C5FD",
  "#F0ABFC",
  "#86EFAC",
  "#FCA5A5"
];

function hslToHex(h, s, l) {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lNorm - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  const toHex = (v) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function generateDistinctColor(index, usedSet) {
  for (let i = index; i < index + PROTOTYPE_COLOR_BANK.length; i++) {
    const candidate = PROTOTYPE_COLOR_BANK[i % PROTOTYPE_COLOR_BANK.length];
    if (!usedSet.has(candidate)) {
      usedSet.add(candidate);
      return candidate;
    }
  }

  let step = index;
  while (true) {
    const hue = (step * 137.508) % 360;
    const sat = step % 2 === 0 ? 74 : 64;
    const light = step % 3 === 0 ? 62 : 54;
    const hex = hslToHex(hue, sat, light);
    if (!usedSet.has(hex)) {
      usedSet.add(hex);
      return hex;
    }
    step += 1;
  }
}

export function assignEntityColors(entityNames, existingMap) {
  const used = new Set(Object.values(existingMap).map((c) => c.toUpperCase()));
  const resolved = { ...existingMap };

  entityNames.forEach((name, idx) => {
    if (!resolved[name]) {
      resolved[name] = generateDistinctColor(idx, used);
    }
  });

  return resolved;
}

export function shuffleEntityColors(entityNames) {
  const shuffledBank = [...PROTOTYPE_COLOR_BANK];
  for (let i = shuffledBank.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffledBank[i], shuffledBank[j]] = [shuffledBank[j], shuffledBank[i]];
  }
  const used = new Set();
  const nextMap = {};
  entityNames.forEach((name, idx) => {
    if (idx < shuffledBank.length) {
      nextMap[name] = shuffledBank[idx];
      used.add(shuffledBank[idx]);
    } else {
      nextMap[name] = generateDistinctColor(idx, used);
    }
  });
  return nextMap;
}
