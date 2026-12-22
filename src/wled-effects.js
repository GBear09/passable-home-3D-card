import * as THREE from "three";

/**
 * Lightweight WLED / Lumary-style effect simulator for the permanent eave "puck" strings.
 * Pure math: given the HA light state (effect, palette, speed, intensity, colors) it computes the
 * color of each individual puck at time `t` so the 3D model mimics the real animation.
 */

const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const hash2 = (a, b) => hash(a * 7.13 + b * 131.7);

const RAINBOW = [0xff1f1f, 0xff8a00, 0xffe600, 0x19e04a, 0x1aa3ff, 0x7a3cff, 0xff2db4].map(
  (c) => new THREE.Color(c)
);

export function classifyEffect(name) {
  const e = String(name || "").trim().toLowerCase();
  if (!e || e === "solid" || e === "off" || e === "none") return "solid";
  if (/twinkle|sparkle|glitter|fairy|dissolve|popcorn|spots|stars|fireworks|pixels|confetti|juggle/.test(e)) return "twinkle";
  if (/fire|candle|flicker|lightning|noisefire|firenoise/.test(e)) return "fire";
  if (/^blink|strobe|flash/.test(e)) return "blink";
  if (/breathe|^fade|pulse|heartbeat|^sine|tri fade/.test(e)) return "breathe";
  if (/chase|running|theater|scan|sweep|wipe|loading|comet|meteor|railway|ripple|rolling|two dots|lighthouse|bounc|sinelon|larson|android/.test(e)) return "chase";
  return "flow";
}

function toColor(v) {
  if (v instanceof THREE.Color) return v.clone();
  return new THREE.Color(v);
}

function normalize(c) {
  const m = Math.max(c.r, c.g, c.b);
  if (m < 0.001) return new THREE.Color(1, 0.82, 0.55);
  return new THREE.Color(c.r / m, c.g / m, c.b / m);
}

function defaultSecondary(primary) {
  // Holiday-friendly default: red <-> green, otherwise complementary hue.
  const hsl = { h: 0, s: 0, l: 0 };
  primary.getHSL(hsl);
  const h = hsl.h * 360;
  if (hsl.s < 0.25) return new THREE.Color(0x2fe05a);
  if (h < 25 || h > 335) return new THREE.Color(0x00d94a);
  if (h > 80 && h < 160) return new THREE.Color(0xff1212);
  const c = new THREE.Color();
  c.setHSL((hsl.h + 0.5) % 1, 1, 0.5);
  return c;
}

export function buildPalette(paletteName, primary, secondary, tertiary) {
  const p = String(paletteName || "").toLowerCase();
  const base = [primary, secondary];
  if (tertiary) base.push(tertiary);
  if (!p || p.includes("colors only") || p.includes("default") || p.startsWith("* color") || p === "color 1&2" || p.includes("primary")) {
    return base;
  }
  if (p.includes("rainbow") || p.includes("party") || p.includes("pride") || p.includes("cloud") || p.includes("random")) return RAINBOW;
  if (p.includes("holly") || p.includes("c9") || p.includes("christmas")) {
    return [new THREE.Color(0xff1212), new THREE.Color(0x00d94a), new THREE.Color(0xfff2d0)];
  }
  if (p.includes("fire") || p.includes("lava") || p.includes("magma") || p.includes("sunset") || p.includes("autumn") || p.includes("yellowout") || p.includes("orangery")) {
    return [new THREE.Color(0xff1a00), new THREE.Color(0xff7a00), new THREE.Color(0xffd000)];
  }
  if (p.includes("ocean") || p.includes("ice") || p.includes("water") || p.includes("lake") || p.includes("pacifica") || p.includes("breeze")) {
    return [new THREE.Color(0x0a4dff), new THREE.Color(0x00c8ff), new THREE.Color(0xa8f0ff)];
  }
  if (p.includes("forest") || p.includes("grass") || p.includes("jungle") || p.includes("beech")) {
    return [new THREE.Color(0x0b8a2b), new THREE.Color(0x56e04a), new THREE.Color(0xc8ff70)];
  }
  return base;
}

const num = (states, id, fallback) => {
  const v = Number(states?.[id]?.state);
  return Number.isFinite(v) ? v : fallback;
};

/**
 * Resolve everything needed to animate a light entity.
 * @param states       hass.states
 * @param entityId     e.g. light.light_string_left_side
 * @param primary      THREE.Color parsed from the light's current color
 * @param brightness   0..1 perceptual brightness
 * @param overrides    optional { [entity_id]: ["#ff0000", "#00ff00", "#ffffff"] }
 */
export function resolveWledConfig(states, entityId, primary, brightness, overrides) {
  const s = states?.[entityId];
  const attrs = s?.attributes || {};
  const base = entityId.replace(/^light\./, "");
  const kind = classifyEffect(attrs.effect);
  const paletteName = states?.[`select.${base}_color_palette`]?.state;
  const speedRaw = num(states, `number.${base}_speed`, 128);
  const intensityRaw = num(states, `number.${base}_intensity`, 128);

  const p1 = normalize(toColor(primary));
  let p2;
  let p3 = null;
  const ov = overrides && overrides[entityId];
  if (Array.isArray(ov) && ov.length) {
    const cols = ov.map((c) => normalize(toColor(c)));
    return finish(cols[0], cols[1] || defaultSecondary(cols[0]), cols[2] || null);
  }
  p2 = defaultSecondary(p1);
  return finish(p1, p2, p3);

  function finish(a, b, c) {
    const palette = buildPalette(paletteName, a, b, c);
    return {
      kind,
      effect: attrs.effect || "Solid",
      paletteName: paletteName || "",
      palette,
      speed: 0.4 + 2.2 * Math.min(1, Math.max(0, speedRaw / 255)),
      intensity: Math.min(1, Math.max(0, intensityRaw / 255)),
      brightness,
      animated: kind !== "solid",
    };
  }
}

function palAt(pal, f) {
  const n = pal.length;
  if (n === 1) return pal[0];
  const x = (((f % 1) + 1) % 1) * n;
  const i0 = Math.floor(x) % n;
  const i1 = (i0 + 1) % n;
  const k = x - Math.floor(x);
  const s = k * k * (3 - 2 * k);
  return { r: pal[i0].r + (pal[i1].r - pal[i0].r) * s, g: pal[i0].g + (pal[i1].g - pal[i0].g) * s, b: pal[i0].b + (pal[i1].b - pal[i0].b) * s };
}

/** Writes puck color (channels 0..1, brightness NOT applied) for pixel i of n at time t seconds. */
export function wledBulbColor(cfg, i, n, t, out) {
  const pal = cfg.palette;
  const sp = cfg.speed;
  switch (cfg.kind) {
    case "twinkle": {
      const period = (1.4 + hash(i * 3.1) * 2.6) / sp;
      const off = hash(i * 9.7) * period * 3;
      const x = (t + off) / period;
      const cyc = Math.floor(x);
      const f = x - cyc;
      const lit = hash2(i, cyc) < 0.4 + 0.58 * cfg.intensity;
      const env = lit ? Math.pow(Math.sin(Math.PI * Math.min(1, f)), 1.5) : 0;
      const ci = Math.floor(hash2(i + 17, cyc) * pal.length) % pal.length;
      out.copy(pal[ci]).multiplyScalar(0.05 + 0.95 * env);
      return out;
    }
    case "breathe": {
      const env = 0.12 + 0.88 * (0.5 + 0.5 * Math.sin(t * sp * 1.6));
      const c = palAt(pal, Math.floor(t * sp * 1.6 / (Math.PI * 2)) / pal.length);
      out.setRGB(c.r * env, c.g * env, c.b * env);
      return out;
    }
    case "blink": {
      const phase = Math.floor(t * sp * 1.4);
      const on = phase % 2 === 0;
      const c = pal[Math.floor(phase / 2) % pal.length];
      out.copy(c).multiplyScalar(on ? 1 : 0.04);
      return out;
    }
    case "chase": {
      const head = (t * sp * 7) % n;
      let d = head - i;
      if (d < 0) d += n;
      const tail = 6 + 6 * cfg.intensity;
      const env = d < tail ? 1 - d / tail : 0;
      const c = palAt(pal, (i / n) * 0.75);
      const k = 0.1 + 0.9 * env;
      out.setRGB(c.r * k, c.g * k, c.b * k);
      return out;
    }
    case "fire": {
      const v = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * sp * 9 + i * 12.9898) * Math.sin(t * sp * 5.3 + i * 4.1));
      const c = palAt(pal, v * 0.5);
      out.setRGB(c.r * v, c.g * v, c.b * v);
      return out;
    }
    case "flow":
    default: {
      const c = palAt(pal, (i / n) * 1.4 + t * 0.09 * sp);
      out.setRGB(c.r, c.g, c.b);
      return out;
    }
  }
}
