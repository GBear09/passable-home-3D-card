import * as THREE from "three";

const _canvasCache = new Map();

function getCachedCanvas(key, builderFn) {
  let canvas = _canvasCache.get(key);
  if (!canvas) {
    canvas = builderFn();
    _canvasCache.set(key, canvas);
  }
  return canvas;
}

function makeCanvas(w, h, scale = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(16, Math.round(w * scale));
  canvas.height = Math.max(16, Math.round(h * scale));
  const ctx = canvas.getContext("2d");
  if (scale !== 1 && ctx?.scale) ctx.scale(scale, scale);
  return { canvas, ctx };
}

function finalizeTexture(canvas, repeatX = 1, repeatY = 1, srgb = true, isLow = false) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb && "SRGBColorSpace" in THREE) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = isLow ? 1 : 4;
  if (isLow) tex.minFilter = THREE.LinearMipmapNearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function hash2D(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function createBrickTexture(repeatX = 1, repeatY = 1, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:brick" : "brick", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = "#b9b0a6";
    ctx.fillRect(0, 0, 256, 256);

    const rows = 12;
    const cols = 4;
    const brickH = 256 / rows;
    const brickW = 256 / cols;
    const mortar = 2.6;

    for (let r = 0; r < rows; r++) {
      const offset = r % 2 === 1 ? brickW / 2 : 0;
      for (let c = -1; c <= cols; c++) {
        const h = hash2D(c + r * 17, r * 31);
        const red = Math.round(118 + h * 46 - (h > 0.82 ? 28 : 0));
        const grn = Math.round(58 + h * 26 - (h > 0.82 ? 12 : 0));
        const blu = Math.round(48 + h * 20);
        ctx.fillStyle = `rgb(${red},${grn},${blu})`;
        ctx.fillRect(
          c * brickW + offset + mortar / 2,
          r * brickH + mortar / 2,
          brickW - mortar,
          brickH - mortar
        );
        ctx.fillStyle = `rgba(255,245,235,${(h * 0.08).toFixed(3)})`;
        ctx.fillRect(
          c * brickW + offset + mortar / 2,
          r * brickH + mortar / 2,
          brickW - mortar,
          2
        );
      }
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createSlateRoofTexture(repeatX = 3, repeatY = 2, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:slate" : "slate", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = "#2b323b";
    ctx.fillRect(0, 0, 256, 256);

    const rows = 10;
    const cols = 8;
    const rowH = 256 / rows;
    const colW = 256 / cols;

    for (let r = 0; r < rows; r++) {
      const offset = r % 2 === 1 ? colW / 2 : 0;
      for (let c = -1; c <= cols; c++) {
        const h = hash2D(c * 13 + r, r * 29);
        const base = Math.round(58 + h * 24);
        const blue = Math.round(base + 11 + h * 6);
        ctx.fillStyle = `rgb(${base},${base + 5},${blue})`;
        ctx.fillRect(c * colW + offset + 1, r * rowH + 1, colW - 2, rowH - 2);
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fillRect(c * colW + offset, (r + 1) * rowH - 2, colW, 2);
      }
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createClapboardTexture(repeatX = 1, repeatY = 1, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:clapboard" : "clapboard", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    const planks = 14;
    const plankH = 256 / planks;

    for (let i = 0; i < planks; i++) {
      const grad = ctx.createLinearGradient(0, i * plankH, 0, (i + 1) * plankH);
      grad.addColorStop(0, "#b8b0a4");
      grad.addColorStop(0.75, "#a9a093");
      grad.addColorStop(1, "#857d72");
      ctx.fillStyle = grad;
      ctx.fillRect(0, i * plankH, 256, plankH);
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(0, (i + 1) * plankH - 1.5, 256, 1.5);
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createConcreteTexture(repeatX = 2, repeatY = 2, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:concrete" : "concrete", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = "#8a8a84";
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 900; i++) {
      const x = hash2D(i, 1) * 256;
      const y = hash2D(i, 2) * 256;
      const r = 1 + hash2D(i, 3) * 4;
      const shade = 115 + Math.round(hash2D(i, 4) * 35);
      ctx.fillStyle = `rgba(${shade},${shade},${shade - 4},0.18)`;
      ctx.fillRect(x, y, r, r);
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createHardwoodTexture(repeatX = 2, repeatY = 2, mode = "oak", isLow = false) {
  const canvas = getCachedCanvas(isLow ? `low:hardwood:${mode}` : `hardwood:${mode}`, () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    const planks = 10;
    const plankH = 256 / planks;

    for (let i = 0; i < planks; i++) {
      const h = hash2D(i * 7, mode === "walnut" ? 37 : 19);
      let r, g, b;
      if (mode === "walnut") {
        r = Math.round(112 + h * 30);
        g = Math.round(92 + h * 24);
        b = Math.round(74 + h * 18);
      } else if (mode === "butcher") {
        r = Math.round(168 + h * 34);
        g = Math.round(122 + h * 26);
        b = Math.round(76 + h * 20);
      } else {
        r = Math.round(182 + h * 26);
        g = Math.round(142 + h * 22);
        b = Math.round(92 + h * 18);
      }
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, i * plankH, 256, plankH);

      ctx.fillStyle = mode === "walnut" ? "rgba(48,36,26,0.14)" : "rgba(95,62,32,0.08)";
      for (let s = 0; s < 3; s++) {
        const sy = i * plankH + 4 + hash2D(i, s + 5) * (plankH - 8);
        ctx.fillRect(0, sy, 256, 1.5);
      }
      ctx.fillStyle = "rgba(45,30,18,0.28)";
      ctx.fillRect(0, (i + 1) * plankH - 1, 256, 1);
      const jointX = Math.round(hash2D(i, 11) * 220 + 18);
      ctx.fillRect(jointX, i * plankH, 1.2, plankH);
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createTileTexture(repeatX = 3, repeatY = 3, tone = "light", isLow = false) {
  const canvas = getCachedCanvas(isLow ? `low:tile:${tone}` : `tile:${tone}`, () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    let bg = "#d8d4cc";
    let grout = "#b8b2a8";
    let n = 4;

    if (tone === "bath") {
      bg = "#cfd7dc";
      grout = "#a5b0b8";
    } else if (tone === "darkSquare") {
      bg = "#323538";
      grout = "#787c80";
      n = 4;
    } else if (tone === "whiteMosaic") {
      bg = "#ecebe6";
      grout = "#bdbcb6";
      n = 8;
    } else if (tone === "slateDark") {
      bg = "#202326";
      grout = "#45423d";
      n = 4;
    }

    ctx.fillStyle = grout;
    ctx.fillRect(0, 0, 256, 256);

    const sz = 256 / n;
    const gap = tone === "whiteMosaic" ? 1.5 : 2.2;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const h = hash2D(c + r * 5, r * 11);
        ctx.fillStyle = bg;
        ctx.fillRect(c * sz + gap, r * sz + gap, sz - gap * 2, sz - gap * 2);
        if (tone === "slateDark") {
          // Subtle weathered patina flecks matching foyer_entryway.jpg
          ctx.fillStyle = h > 0.65 ? "rgba(130,96,72,0.18)" : "rgba(110,122,126,0.14)";
          ctx.fillRect(c * sz + gap + 4, r * sz + gap + 4, (sz - gap * 2) * (0.4 + h * 0.4), (sz - gap * 2) * 0.5);
        } else {
          ctx.fillStyle = `rgba(255,255,255,${(h * 0.08).toFixed(3)})`;
          ctx.fillRect(c * sz + gap, r * sz + gap, sz - gap * 2, sz - gap * 2);
        }
      }
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createCarpetTexture(repeatX = 3, repeatY = 3, tone = "cream", isLow = false) {
  const canvas = getCachedCanvas(isLow ? `low:carpet:${tone}` : `carpet:${tone}`, () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = tone === "charcoal" ? "#4e5053" : "#d8d1c4";
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 2400; i++) {
      const x = hash2D(i, 31) * 256;
      const y = hash2D(i, 47) * 256;
      const h = hash2D(i, 61);
      if (tone === "charcoal") {
        const v = Math.round(62 + h * 40);
        ctx.fillStyle = `rgba(${v},${v},${v + 2},0.35)`;
      } else {
        const v = Math.round(198 + h * 34);
        ctx.fillStyle = `rgba(${v},${v - 5},${v - 14},0.38)`;
      }
      ctx.fillRect(x, y, 2, 2);
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createGraniteTexture(repeatX = 2, repeatY = 2, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:granite" : "granite", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = "#222427";
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 1600; i++) {
      const x = hash2D(i, 12) * 256;
      const y = hash2D(i, 28) * 256;
      const h = hash2D(i, 43);
      const v = h > 0.85 ? 110 : Math.round(22 + h * 42);
      ctx.fillStyle = `rgba(${v},${v},${v + 3},0.35)`;
      ctx.fillRect(x, y, 2 + h * 2, 2 + h * 2);
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createGrassTexture(repeatX = 6, repeatY = 6, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:grass" : "grass", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = "#5b8045";
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 1400; i++) {
      const x = hash2D(i, 7) * 256;
      const y = hash2D(i, 13) * 256;
      const h = hash2D(i, 23);
      ctx.fillStyle = h > 0.5 ? "rgba(116,154,78,0.28)" : "rgba(62,92,42,0.24)";
      ctx.fillRect(x, y, 2 + h * 3, 2 + h * 3);
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createGravelTexture(repeatX = 3, repeatY = 5, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:gravel" : "gravel", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = "#9d9e9b";
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 1800; i++) {
      const x = hash2D(i, 3) * 256;
      const y = hash2D(i, 9) * 256;
      const h = hash2D(i, 17);
      const v = Math.round(125 + h * 65);
      ctx.fillStyle = `rgb(${v},${v},${v - 2})`;
      ctx.fillRect(x, y, 2 + h * 2.5, 2 + h * 2.5);
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createWoodTexture(repeatX = 1, repeatY = 1, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:wood" : "wood", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    const planks = 8;
    const w = 256 / planks;
    for (let i = 0; i < planks; i++) {
      const h = hash2D(i, 41);
      const r = Math.round(166 + h * 28);
      const g = Math.round(122 + h * 22);
      const b = Math.round(80 + h * 16);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(i * w + 1, 0, w - 2, 256);
      ctx.fillStyle = "rgba(80,48,20,0.3)";
      ctx.fillRect((i + 1) * w - 1, 0, 1, 256);
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

function createLightGlowTexture(isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:lightGlow" : "lightGlow", () => {
    const size = 128;
    const { canvas, ctx } = makeCanvas(size, size, isLow ? 0.5 : 1);
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
    grad.addColorStop(0.22, "rgba(255, 255, 255, 0.72)");
    grad.addColorStop(0.55, "rgba(255, 255, 255, 0.22)");
    grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return canvas;
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createFloodStarburstTexture(isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:floodStarburst" : "floodStarburst", () => {
    const size = 256;
    const half = size / 2;
    const { canvas, ctx } = makeCanvas(size, size, isLow ? 0.5 : 1);

    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
    grad.addColorStop(0.12, "rgba(245, 250, 255, 0.65)");
    grad.addColorStop(0.38, "rgba(225, 240, 255, 0.18)");
    grad.addColorStop(1.0, "rgba(225, 240, 255, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 14; i++) {
      const isLong = i % 2 === 0;
      const len = isLong ? 118 : 82;
      const alpha = isLong ? 0.34 : 0.18;
      ctx.save();
      ctx.translate(half, half);
      ctx.rotate((i * Math.PI) / 7);
      const rg = ctx.createLinearGradient(0, 0, len, 0);
      rg.addColorStop(0.0, `rgba(255, 255, 255, ${alpha})`);
      rg.addColorStop(0.45, `rgba(235, 246, 255, ${(alpha * 0.45).toFixed(3)})`);
      rg.addColorStop(1.0, "rgba(225, 240, 255, 0.0)");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(0, -1.1);
      ctx.lineTo(len, -0.2);
      ctx.lineTo(len, 0.2);
      ctx.lineTo(0, 1.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    return canvas;
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createPowerwallFaceTexture(isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:powerwallFace" : "powerwallFace", () => {
    const { canvas, ctx } = makeCanvas(256, 512, isLow ? 0.5 : 1);
    // Glossy white faceplate with subtle vertical edge shading
    const grad = ctx.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0.0, "#eef1f4");
    grad.addColorStop(0.06, "#f8f9fb");
    grad.addColorStop(0.94, "#f7f8fa");
    grad.addColorStop(1.0, "#e2e6eb");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 512);
    ctx.strokeStyle = "#d5dae0";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 508);

    // Subtle metallic grey Tesla "T" emblem in upper third
    ctx.fillStyle = "#8a9199";
    ctx.save();
    ctx.translate(128, 138);
    // Top curved crossbar
    ctx.beginPath();
    ctx.moveTo(-36, -18);
    ctx.quadraticCurveTo(0, -28, 36, -18);
    ctx.lineTo(31, -11);
    ctx.quadraticCurveTo(0, -20, -31, -11);
    ctx.closePath();
    ctx.fill();
    // Lower main T body
    ctx.beginPath();
    ctx.moveTo(-30, -8);
    ctx.quadraticCurveTo(0, -16, 30, -8);
    ctx.lineTo(24, -1);
    ctx.lineTo(8, -4);
    ctx.lineTo(0, 40);
    ctx.lineTo(-8, -4);
    ctx.lineTo(-24, -1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return canvas;
  });

  const tex = new THREE.CanvasTexture(canvas);
  if ("SRGBColorSpace" in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSpanFaceTexture(isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:spanFace" : "spanFace", () => {
    const { canvas, ctx } = makeCanvas(192, 384, isLow ? 0.5 : 1);
    // Matte off-white faceplate with rounded-look dark border frame
    ctx.fillStyle = "#f2f4f7";
    ctx.fillRect(0, 0, 192, 384);
    ctx.strokeStyle = "#d0d5dd";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 186, 378);

    // "SPAN" spaced uppercase wordmark
    ctx.fillStyle = "#4b5563";
    ctx.font = "600 28px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("S P A N", 96, 118);

    // Lower subtle shadow band
    ctx.fillStyle = "#e4e7ec";
    ctx.fillRect(14, 344, 164, 18);
    return canvas;
  });

  const tex = new THREE.CanvasTexture(canvas);
  if ("SRGBColorSpace" in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHouseNumberTexture(text = "20", isLow = false) {
  const canvas = getCachedCanvas(isLow ? `low:houseNumber:${text}` : `houseNumber:${text}`, () => {
    const { canvas, ctx } = makeCanvas(128, 64, isLow ? 0.5 : 1);

    ctx.fillStyle = "#f2ece1";
    ctx.fillRect(0, 0, 128, 64);

    // Subtle horizontal moulding edge lines
    ctx.fillStyle = "#d8d0c3";
    ctx.fillRect(0, 0, 128, 4);
    ctx.fillRect(0, 60, 128, 4);

    // Centered dark charcoal house numerals
    ctx.fillStyle = "#22252a";
    ctx.font = "bold 38px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 64, 34);
    return canvas;
  });

  const tex = new THREE.CanvasTexture(canvas);
  if ("SRGBColorSpace" in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createPeaGravelTexture(repeatX = 4, repeatY = 4, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:peaGravel" : "peaGravel", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = "#b5afa4";
    ctx.fillRect(0, 0, 256, 256);

    const colors = ["#c8bc9e", "#d3c8b4", "#a8a7a3", "#7d776e", "#bfb5a0", "#9c968b"];
    for (let i = 0; i < 2300; i++) {
      const x = hash2D(i, 5) * 256;
      const y = hash2D(i, 19) * 256;
      const h = hash2D(i, 29);
      const r = 1.5 + h * 2.1;
      const col = colors[Math.floor(hash2D(i, 41) * colors.length)];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.72 + hash2D(i, 53) * 0.45), hash2D(i, 67) * Math.PI, 0, Math.PI * 2);
      ctx.fill();
      if (h > 0.55) {
        ctx.fillStyle = "rgba(255,252,245,0.22)";
        ctx.fillRect(x - r * 0.35, y - r * 0.35, Math.max(1, r * 0.5), Math.max(1, r * 0.4));
      } else if (h < 0.25) {
        ctx.fillStyle = "rgba(40,36,30,0.18)";
        ctx.fillRect(x, y + r * 0.2, Math.max(1, r * 0.5), Math.max(1, r * 0.35));
      }
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createMulchTexture(repeatX = 4, repeatY = 4, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:mulch" : "mulch", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = "#6e5338";
    ctx.fillRect(0, 0, 256, 256);

    const chipColors = ["#b99364", "#caa676", "#9a734a", "#d7ba8c", "#805c3b", "#c19b6c"];
    for (let i = 0; i < 1650; i++) {
      const x = hash2D(i, 3) * 256;
      const y = hash2D(i, 11) * 256;
      const w = 4 + hash2D(i, 17) * 7.5;
      const h = 1.8 + hash2D(i, 23) * 1.6;
      const ang = hash2D(i, 37) * Math.PI;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.fillStyle = chipColors[Math.floor(hash2D(i, 47) * chipColors.length)];
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = "rgba(50,32,16,0.2)";
      ctx.fillRect(-w / 2, h / 2 - 0.6, w, 0.6);
      ctx.restore();
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createHemlockTimberTexture(repeatX = 2, repeatY = 1, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:hemlockTimber" : "hemlockTimber", () => {
    const { canvas, ctx } = makeCanvas(256, 128, isLow ? 0.5 : 1);
    ctx.fillStyle = "#bfa57e";
    ctx.fillRect(0, 0, 256, 128);

    // Subtle horizontal wood grain streaks & growth lines
    for (let i = 0; i < 70; i++) {
      const y = hash2D(i, 13) * 128;
      const h = 1 + hash2D(i, 29) * 2.5;
      const dark = hash2D(i, 43) > 0.45;
      ctx.fillStyle = dark ? "rgba(146,119,82,0.24)" : "rgba(218,196,158,0.22)";
      ctx.fillRect(0, y, 256, h);
    }
    for (let i = 0; i < 16; i++) {
      const y = (i / 16) * 128 + (hash2D(i, 7) - 0.5) * 4;
      ctx.strokeStyle = "rgba(130,102,68,0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(85, y + (hash2D(i, 19) - 0.5) * 8, 170, y + (hash2D(i, 23) - 0.5) * 8, 256, y);
      ctx.stroke();
    }
    // 3 small organic knots
    const knots = [[54, 42, 7, 4], [148, 86, 6, 3.5], [212, 30, 5, 3]];
    for (const [kx, ky, rx, ry] of knots) {
      ctx.fillStyle = "rgba(108,82,52,0.52)";
      ctx.beginPath();
      ctx.ellipse(kx, ky, rx, ry, 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(72,52,32,0.45)";
      ctx.beginPath();
      ctx.ellipse(kx, ky, rx * 0.48, ry * 0.48, 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createRetainingWallBlockTexture(repeatX = 3, repeatY = 1, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:retainingBlock" : "retainingBlock", () => {
    const { canvas, ctx } = makeCanvas(256, 128, isLow ? 0.5 : 1);
    ctx.fillStyle = "#b2a796";
    ctx.fillRect(0, 0, 256, 128);

    // Split-face tumbled rock facets with buff/tan to weathered grey variegation
    for (let i = 0; i < 420; i++) {
      const x = hash2D(i, 7) * 256;
      const y = hash2D(i, 17) * 128;
      const w = 10 + hash2D(i, 23) * 28;
      const h = 8 + hash2D(i, 31) * 22;
      const hVal = hash2D(i, 43);
      if (hVal > 0.62) {
        ctx.fillStyle = `rgba(195,178,150,${(0.12 + hash2D(i, 51) * 0.14).toFixed(3)})`;
      } else if (hVal < 0.34) {
        ctx.fillStyle = `rgba(105,102,96,${(0.14 + hash2D(i, 59) * 0.16).toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(167,166,161,${(0.12 + hash2D(i, 61) * 0.14).toFixed(3)})`;
      }
      ctx.fillRect(x - w / 2, y - h / 2, w, h);
    }
    // Chiseled specular/shadow speckles
    for (let i = 0; i < 650; i++) {
      const x = hash2D(i, 71) * 256;
      const y = hash2D(i, 79) * 128;
      const r = 1 + hash2D(i, 83) * 2.6;
      ctx.fillStyle = hash2D(i, 89) > 0.5 ? "rgba(240,234,222,0.16)" : "rgba(58,54,48,0.18)";
      ctx.fillRect(x, y, r, r);
    }
    // Subtle tumbled edge bevel shadow top & bottom
    ctx.fillStyle = "rgba(55,50,44,0.34)";
    ctx.fillRect(0, 0, 256, 5);
    ctx.fillRect(0, 123, 256, 5);
    ctx.fillStyle = "rgba(245,238,225,0.22)";
    ctx.fillRect(0, 5, 256, 4);
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createPaverWalkwayTexture(repeatX = 2, repeatY = 8, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:paverWalkway" : "paverWalkway", () => {
    const { canvas, ctx } = makeCanvas(256, 256, isLow ? 0.5 : 1);
    ctx.fillStyle = "#5b5954";
    ctx.fillRect(0, 0, 256, 256);

    const tones = ["#9c9992", "#a8a49c", "#8e8b85", "#a19d96", "#95928c"];
    const drawPaver = (x, y, w, h, seed) => {
      const col = tones[Math.floor(hash2D(seed, 19) * tones.length)];
      const r = 5;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();
      ctx.fillStyle = "rgba(255,252,245,0.12)";
      ctx.fillRect(x + 3, y + 2, w - 6, 3);
      ctx.fillStyle = "rgba(40,38,34,0.15)";
      ctx.fillRect(x + 3, y + h - 4, w - 6, 3);
    };

    // Soldier-course border blocks along left & right edges
    const rows = 8;
    const rowH = 256 / rows;
    const borderW = 36;
    const gap = 3;
    for (let r = 0; r < rows; r++) {
      drawPaver(gap, r * rowH + gap / 2, borderW - gap * 1.5, rowH - gap, r * 11 + 1);
      drawPaver(256 - borderW + gap / 2, r * rowH + gap / 2, borderW - gap * 1.5, rowH - gap, r * 11 + 2);
    }
    // Running-bond interior pavers
    const innerX = borderW + gap / 2;
    const innerW = 256 - borderW * 2 - gap;
    const cols = 4;
    const colW = innerW / cols;
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 === 1 ? colW / 2 : 0;
      for (let c = -1; c <= cols; c++) {
        const px = Math.max(innerX, innerX + c * colW + offset);
        const pxEnd = Math.min(innerX + innerW, innerX + (c + 1) * colW + offset);
        if (pxEnd - px > 6) {
          drawPaver(px + gap / 2, r * rowH + gap / 2, pxEnd - px - gap, rowH - gap, r * 31 + c * 7 + 100);
        }
      }
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createTrampolineMatTexture(isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:trampolineMat" : "trampolineMat", () => {
    const { canvas, ctx } = makeCanvas(512, 512, isLow ? 0.5 : 1);
    ctx.fillStyle = "#15171a";
    ctx.fillRect(0, 0, 512, 512);

    // Subtle woven polypropylene cross-hatch
    ctx.fillStyle = "rgba(255,255,255,0.035)";
    for (let i = 0; i < 512; i += 4) {
      ctx.fillRect(i, 0, 1, 512);
      ctx.fillRect(0, i, 512, 1);
    }
    // Faint radial stitch ring
    ctx.strokeStyle = "rgba(255,255,255,0.09)";
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(256, 256, 232, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Faint center cross target
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(256, 256, 26, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp white centered "JumpFlex" wordmark
    ctx.save();
    ctx.translate(256, 256);
    ctx.fillStyle = "rgba(242,246,248,0.92)";
    ctx.font = "italic bold 54px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("JumpFlex", 0, 2);
    ctx.restore();
    return canvas;
  });

  const tex = finalizeTexture(canvas, 1, 1, true, isLow);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createTrampolineNetTexture(repeatX = 18, repeatY = 4, isLow = false) {
  const canvas = getCachedCanvas(isLow ? "low:trampolineNet" : "trampolineNet", () => {
    const { canvas, ctx } = makeCanvas(128, 128, isLow ? 0.5 : 1);
    ctx.clearRect(0, 0, 128, 128);
    ctx.strokeStyle = "rgba(16, 18, 22, 0.85)";
    ctx.lineWidth = 2.2;

    const step = 8;
    for (let i = -128; i < 256; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i, 128);
      ctx.lineTo(i + 128, 0);
      ctx.stroke();
    }
    return canvas;
  });
  return finalizeTexture(canvas, repeatX, repeatY, true, isLow);
}

export function createTextureLibrary({ isLow = false } = {}) {
  return {
    brick: createBrickTexture(1, 1, isLow),
    slate: createSlateRoofTexture(3, 2, isLow),
    clapboard: createClapboardTexture(1, 1, isLow),
    concrete: createConcreteTexture(2, 2, isLow),
    hardwood: createHardwoodTexture(2, 2, "oak", isLow),
    walnutWood: createHardwoodTexture(2, 2, "walnut", isLow),
    butcherBlock: createHardwoodTexture(1, 1, "butcher", isLow),
    darkGranite: createGraniteTexture(2, 2, isLow),
    tileLight: createTileTexture(2, 2, "light", isLow),
    tileBath: createTileTexture(2, 2, "bath", isLow),
    slateDarkTile: createTileTexture(2, 2, "slateDark", isLow),
    darkSquareTile: createTileTexture(2, 2, "darkSquare", isLow),
    whiteMosaicTile: createTileTexture(2, 2, "whiteMosaic", isLow),
    carpetCream: createCarpetTexture(3, 3, "cream", isLow),
    carpetCharcoal: createCarpetTexture(3, 3, "charcoal", isLow),
    grass: createGrassTexture(6, 6, isLow),
    gravel: createGravelTexture(3, 5, isLow),
    peaGravel: createPeaGravelTexture(4, 4, isLow),
    mulch: createMulchTexture(4, 4, isLow),
    hemlockTimber: createHemlockTimberTexture(2, 1, isLow),
    retainingBlock: createRetainingWallBlockTexture(3, 1, isLow),
    paverWalkway: createPaverWalkwayTexture(1, 6, isLow),
    trampolineMat: createTrampolineMatTexture(isLow),
    trampolineNet: createTrampolineNetTexture(18, 4, isLow),
    wood: createWoodTexture(1, 1, isLow),
    lightGlow: createLightGlowTexture(isLow),
    floodStarburst: createFloodStarburstTexture(isLow),
    powerwallFace: createPowerwallFaceTexture(isLow),
    spanFace: createSpanFaceTexture(isLow),
    houseNumber20: createHouseNumberTexture("20", isLow),
  };
}
