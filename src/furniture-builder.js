import * as THREE from "three";
import { DOCK_POSE } from "./roborock-tracker.js";

function getBounds(poly) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly || []) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    w: maxX - minX,
    d: maxZ - minZ,
    cx: (minX + maxX) / 2,
    cz: (minZ + maxZ) / 2,
  };
}

function mkMat(color, roughness = 0.72, metalness = 0.04, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    ...extra,
  });
}

function addBox(parent, w, h, d, x, y, z, mat, rotY = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (rotY) m.rotation.y = rotY;
  m.castShadow = false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addCyl(parent, rTop, rBot, h, x, y, z, mat, segs = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  m.position.set(x, y, z);
  m.castShadow = false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/**
 * Lightweight rounded-corner beveled box centered on (x, y, z).
 * Built via ExtrudeGeometry of a rounded rectangle with modest bevel segments.
 */
function addRoundedBox(parent, w, h, d, x, y, z, mat, r = 0.08, rotY = 0, bevelSegs = 2) {
  const rad = Math.max(0.01, Math.min(r, w * 0.24, d * 0.24, h * 0.24));
  const bev = Math.min(rad * 0.65, h * 0.22);
  const hw = Math.max(0.02, w / 2 - bev);
  const hd = Math.max(0.02, d / 2 - bev);
  const cr = Math.max(0.01, Math.min(rad - bev * 0.5, hw * 0.45, hd * 0.45));
  const depth = Math.max(0.01, h - bev * 2);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + cr, -hd);
  shape.lineTo(hw - cr, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + cr);
  shape.lineTo(hw, hd - cr);
  shape.quadraticCurveTo(hw, hd, hw - cr, hd);
  shape.lineTo(-hw + cr, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - cr);
  shape.lineTo(-hw, -hd + cr);
  shape.quadraticCurveTo(-hw, -hd, -hw + cr, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bev,
    bevelSize: bev,
    bevelSegments: bevelSegs,
    curveSegments: 3,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -depth / 2, 0);

  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (rotY) m.rotation.y = rotY;
  m.castShadow = false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/**
 * Plump rounded pillow using a scaled SphereGeometry.
 */
function addPillow(parent, w, h, d, x, y, z, mat, rotY = 0, rotX = 0) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  if (rotY) m.rotation.y = rotY;
  if (rotX) m.rotation.x = rotX;
  m.castShadow = false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addRug(parent, w, d, x, z, color = 0xcfc9bf) {
  return addRoundedBox(parent, w, 0.04, d, x, 0.04, z, mkMat(color, 0.96, 0.0), 0.25, 0, 1);
}

/**
 * 4-legged table with rounded top, tapered legs, and optional lower shelf.
 */
function addLeggedTable(parent, w, d, h, topThick, x, z, topMat, legMat, rotY = 0, legInset = 0.22, hasShelf = false) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  if (rotY) g.rotation.y = rotY;

  addRoundedBox(g, w, topThick, d, 0, h - topThick / 2, 0, topMat, 0.07);
  const legH = Math.max(0.1, h - topThick);
  const lx = w / 2 - legInset;
  const lz = d / 2 - legInset;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addCyl(g, 0.08, 0.055, legH, sx * lx, legH / 2, sz * lz, legMat, 8);
    }
  }
  if (hasShelf) {
    addRoundedBox(g, w - legInset * 2 + 0.14, 0.08, d - legInset * 2 + 0.14, 0, legH * 0.28, 0, legMat, 0.04, 0, 1);
  }

  parent.add(g);
  return g;
}

/**
 * Cabinet / dresser / credenza / nightstand with rounded body, overhanging top,
 * inset drawer fronts, hardware pulls, and short feet.
 */
function addDrawerUnit(parent, w, h, d, x, y, z, bodyMat, topMat, handleMat, drawers = 4, rotY = 0, legs = true) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (rotY) g.rotation.y = rotY;

  const legH = legs ? Math.min(0.26, h * 0.1) : 0;
  const topThick = Math.min(0.14, h * 0.07);
  const bodyH = Math.max(0.2, h - legH - topThick);
  const bodyY = -h / 2 + legH + bodyH / 2;

  // Rounded body
  addRoundedBox(g, w, bodyH, d, 0, bodyY, 0, bodyMat, 0.05, 0, 1);
  // Overhanging beveled top
  addRoundedBox(g, w + 0.14, topThick, d + 0.12, 0, h / 2 - topThick / 2, 0.02, topMat, 0.05, 0, 2);

  // Short feet
  if (legs) {
    const fx = w / 2 - 0.18;
    const fz = d / 2 - 0.18;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addCyl(g, 0.08, 0.055, legH, sx * fx, -h / 2 + legH / 2, sz * fz, bodyMat, 6);
      }
    }
  }

  // Drawer fronts & pulls along local +Z face
  const n = Math.max(1, drawers);
  const slotH = (bodyH - 0.16) / n;
  const dw = w - 0.24;
  for (let i = 0; i < n; i++) {
    const dy = bodyY - (bodyH - 0.16) / 2 + slotH * (i + 0.5);
    addBox(g, dw, Math.max(0.08, slotH - 0.08), 0.04, 0, dy, d / 2 + 0.015, bodyMat);
    if (w >= 2.2) {
      addCyl(g, 0.032, 0.032, 0.06, -dw * 0.26, dy, d / 2 + 0.05, handleMat, 6).rotation.x = Math.PI / 2;
      addCyl(g, 0.032, 0.032, 0.06, dw * 0.26, dy, d / 2 + 0.05, handleMat, 6).rotation.x = Math.PI / 2;
    } else {
      addCyl(g, 0.035, 0.035, 0.06, 0, dy, d / 2 + 0.05, handleMat, 6).rotation.x = Math.PI / 2;
    }
  }

  parent.add(g);
  return g;
}

/**
 * Detailed table lamp with turned/gourd base, stem, and glowing shade registered to HA light entity.
 */
function addTableLamp(parent, x, yBase, z, baseMat, neckMat, shadeRTop, shadeRBot, shadeH, entityId, registerLamp, palette) {
  const baseH = Math.max(0.32, shadeH * 0.78);
  const gourd = new THREE.Mesh(new THREE.SphereGeometry(baseH * 0.44, 12, 10), baseMat);
  gourd.scale.set(1.0, 1.15, 1.0);
  gourd.position.set(x, yBase + baseH * 0.48, z);
  gourd.receiveShadow = true;
  parent.add(gourd);

  addCyl(parent, shadeRBot * 0.28, shadeRBot * 0.34, 0.07, x, yBase + 0.035, z, neckMat, 10);
  addCyl(parent, 0.045, 0.055, baseH * 0.55, x, yBase + baseH * 0.92, z, neckMat, 8);

  const shadeMat = palette.lampShade.clone();
  shadeMat.emissiveIntensity = 0;
  const shadeY = yBase + baseH * 1.15 + shadeH * 0.32;
  const shade = addCyl(parent, shadeRTop, shadeRBot, shadeH, x, shadeY, z, shadeMat, 14);
  if (registerLamp && entityId) {
    registerLamp(entityId, shadeMat, [x, shadeY, z]);
  }
  return shade;
}

/**
 * Upholstered dining/Parson chair with 4 tapered legs, beveled cushion, and slightly reclined back.
 */
function addUpholsteredChair(parent, x, z, seatMat, legMat, rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;

  // 4 tapered legs
  const lx = 0.5, lz = 0.48;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addCyl(g, 0.055, 0.038, 1.38, sx * lx, 0.69, sz * lz, legMat, 6);
    }
  }
  // Rounded seat cushion
  addRoundedBox(g, 1.24, 0.24, 1.22, 0, 1.46, 0, seatMat, 0.07, 0, 1);
  // Reclined padded backrest on local +Z
  const back = addRoundedBox(g, 1.18, 1.58, 0.2, 0, 2.32, 0.52, seatMat, 0.07, 0, 1);
  back.rotation.x = 0.08;

  parent.add(g);
  return g;
}

/**
 * Multi-part bed supporting tufted / slatted headboard, footboard, duvet with cuff, and pillows.
 */
function addBed(parent, opts) {
  const {
    x, z, w, l, bedH = 1.6,
    frameMat, headboardMat, beddingMat, sheetMat,
    headboardH = 3.5, footboardH = 0, rotY = 0,
    slatted = false, tufted = false, trundleMat = null,
    loftCubbies = false, loftCubbiesSide = 1,
  } = opts;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  if (rotY) g.rotation.y = rotY;

  // Corner legs / posts
  const railH = Math.max(0.45, bedH * 0.42);
  const px = w / 2 - 0.14;
  const pz = l / 2 - 0.14;

  // Headboard at local -Z
  addRoundedBox(g, w + 0.12, headboardH, 0.28, 0, headboardH / 2, -l / 2 + 0.12, headboardMat, 0.09, 0, 2);
  if (tufted) {
    // Subtle vertical/grid button-tuft pillows along headboard front
    const cols = Math.max(3, Math.round(w / 1.4));
    for (let c = 0; c < cols; c++) {
      const tx = -w / 2 + 0.5 + (c / (cols - 1 || 1)) * (w - 1.0);
      addPillow(g, 0.95, 0.95, 0.18, tx, headboardH * 0.68, -l / 2 + 0.28, headboardMat);
    }
  }
  if (slatted) {
    const slats = Math.max(4, Math.floor(w / 0.72));
    for (let i = 0; i < slats; i++) {
      const sx = -w / 2 + 0.45 + (i / (slats - 1 || 1)) * (w - 0.9);
      addBox(g, 0.12, headboardH * 0.55, 0.14, sx, headboardH * 0.6, -l / 2 + 0.22, headboardMat);
    }
  }

  // Optional footboard at local +Z
  if (footboardH > 0) {
    addRoundedBox(g, w + 0.1, footboardH, 0.22, 0, footboardH / 2, l / 2 - 0.11, headboardMat, 0.06, 0, 1);
    if (slatted) {
      const slats = Math.max(4, Math.floor(w / 0.72));
      for (let i = 0; i < slats; i++) {
        const sx = -w / 2 + 0.45 + (i / (slats - 1 || 1)) * (w - 0.9);
        addBox(g, 0.11, footboardH * 0.68, 0.08, sx, footboardH * 0.55, l / 2 - 0.08, headboardMat);
      }
    }
  }

  // Bed frame base
  if (loftCubbies) {
    const cs = loftCubbiesSide >= 0 ? 1 : -1;
    addRoundedBox(g, w, bedH * 0.72, l, 0, bedH * 0.36, 0, frameMat, 0.05, 0, 1);
    // Open lower cubby divider bars on cs * X face
    addBox(g, 0.16, bedH * 0.68, l - 0.3, cs * (w / 2 - 0.05), bedH * 0.36, 0, headboardMat);
    for (const sz of [-l * 0.22, l * 0.15]) {
      addBox(g, 0.22, bedH * 0.68, 0.12, cs * (w / 2 - 0.06), bedH * 0.36, sz, headboardMat);
    }
    // Upper loft safety guardrails (partial on cubby side, full on wall side)
    addRoundedBox(g, 0.16, 0.9, l * 0.72, cs * (w / 2 - 0.08), bedH + 0.55, -l * 0.12, headboardMat, 0.05, 0, 1);
    addRoundedBox(g, 0.16, 0.9, l, -cs * (w / 2 - 0.08), bedH + 0.55, 0, headboardMat, 0.05, 0, 1);
  } else {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addCyl(g, 0.1, 0.08, railH * 0.6, sx * px, railH * 0.3, sz * pz, frameMat, 6);
      }
    }
    addRoundedBox(g, w, railH, l, 0, railH * 0.85, 0, frameMat, 0.06, 0, 1);
  }

  // Rounded mattress
  const matH = 0.55;
  const matY = loftCubbies ? bedH * 0.82 : bedH - matH * 0.45;
  addRoundedBox(g, w - 0.14, matH, l - 0.22, 0, matY, 0.06, sheetMat, 0.14, 0, 2);

  // Plush rounded duvet covering lower ~72% + folded cuff
  const duvetL = l * 0.72;
  addRoundedBox(
    g,
    w + 0.06,
    matH * 0.76,
    duvetL,
    0,
    matY + matH * 0.32,
    l / 2 - duvetL / 2 + 0.04,
    beddingMat,
    0.16,
    0,
    2
  );
  addRoundedBox(
    g,
    w + 0.08,
    0.2,
    0.65,
    0,
    matY + matH * 0.58,
    l / 2 - duvetL + 0.25,
    sheetMat,
    0.09,
    0,
    1
  );

  // 2 plump pillows near headboard
  const pillowW = Math.min(2.1, (w - 0.5) / 2);
  if (w >= 3.8) {
    addPillow(g, pillowW, 0.48, 1.15, -pillowW * 0.55, matY + matH * 0.55, -l / 2 + 0.92, sheetMat, 0, 0.18);
    addPillow(g, pillowW, 0.48, 1.15, pillowW * 0.55, matY + matH * 0.55, -l / 2 + 0.92, sheetMat, 0, 0.18);
  } else {
    addPillow(g, w * 0.72, 0.44, 1.1, 0, matY + matH * 0.54, -l / 2 + 0.88, sheetMat, 0, 0.18);
  }

  // Optional pull-out trundle drawer
  if (trundleMat) {
    addRoundedBox(g, w - 0.3, 0.8, l - 0.45, 0, 0.42, 0, trundleMat, 0.07, 0, 1);
  }

  parent.add(g);
  return g;
}

/**
 * Single source of truth for all TV and speaker anchors in the 3D home model.
 * Used by both 3D audio-ring indicators and 2D projected floating media cards.
 */
export const HOUSE_MEDIA_ANCHORS = [
  // Floor 0 — Basement
  {
    entity_id: "media_player.workshop_speaker",
    ma_entity_id: "media_player.workshop_speaker_ma",
    label: "Workshop",
    area_id: "workshop",
    floorIndex: 0,
    localPos: [-13.45, 3.25, -0.32],
    isTv: false,
    canBeGrouped: false,
  },
  {
    entity_id: "media_player.living_room_bravia_xr_55x90j",
    label: "Basement TV",
    area_id: "basement_exercise_area",
    floorIndex: 0,
    localPos: [13.2, 6.2, -2.05],
    isTv: true,
    canBeGrouped: false,
    popupKey: "tv_basement",
  },
  // Floor 1 — 1st Floor
  {
    entity_id: "media_player.kitchen",
    ma_entity_id: "media_player.kitchen_ma",
    label: "Kitchen",
    area_id: "kitchen",
    floorIndex: 1,
    localPos: [-13.65, 3.9, -11.15],
    isTv: false,
    canBeGrouped: true,
  },
  {
    entity_id: "media_player.dining_room",
    ma_entity_id: "media_player.dining_room_ma",
    label: "Dining Room",
    area_id: "dining_room",
    floorIndex: 1,
    localPos: [12.75, 3.85, -3.65],
    isTv: false,
    canBeGrouped: true,
  },
  {
    entity_id: "media_player.living_room",
    ma_entity_id: "media_player.living_room_ma",
    label: "Living Room",
    area_id: "living_room",
    floorIndex: 1,
    localPos: [11.55, 3.35, 11.15],
    isTv: false,
    canBeGrouped: true,
  },
  {
    entity_id: "media_player.living_room_tv_2",
    label: "Living Room TV",
    area_id: "living_room",
    floorIndex: 1,
    localPos: [11.8, 6.5, 1.95],
    isTv: true,
    canBeGrouped: false,
    popupKey: "tv_living_room",
  },
  {
    entity_id: "media_player.playroom",
    ma_entity_id: "media_player.playroom_ma",
    label: "Playroom",
    area_id: "playroom",
    floorIndex: 1,
    localPos: [14.98, 3.85, -0.85],
    isTv: false,
    canBeGrouped: true,
  },
  // Floor 2 — 2nd Floor
  {
    entity_id: "media_player.max_s_speaker",
    ma_entity_id: "media_player.max_s_speaker_ma",
    label: "Max's Room",
    area_id: "max_s_room",
    floorIndex: 2,
    localPos: [-13.35, 3.55, -10.85],
    isTv: false,
    canBeGrouped: false,
  },
  {
    entity_id: "media_player.maggie_s_speaker",
    ma_entity_id: "media_player.maggie_s_speaker_ma",
    label: "Maggie's Room",
    area_id: "maggie_s_room",
    floorIndex: 2,
    localPos: [13.06, 3.05, -1.65],
    isTv: false,
    canBeGrouped: false,
  },
  {
    entity_id: "media_player.office",
    ma_entity_id: "media_player.office_ma",
    label: "Office",
    area_id: "office",
    floorIndex: 2,
    localPos: [-10.2, 2.85, 6.85],
    isTv: false,
    canBeGrouped: true,
  },
  {
    entity_id: "media_player.office_tv_2",
    label: "Office TV",
    area_id: "office",
    floorIndex: 2,
    localPos: [-3.65, 5.1, 7.4],
    isTv: true,
    canBeGrouped: false,
    popupKey: "tv_office",
  },
  {
    entity_id: "media_player.master_bedroom_speaker",
    ma_entity_id: "media_player.master_bedroom_speaker_ma",
    label: "Master Bed",
    area_id: "master_bedroom",
    floorIndex: 2,
    localPos: [0.22, 2.35, 11.05],
    isTv: false,
    canBeGrouped: false,
  },
  {
    entity_id: "media_player.master_bedroom_tv",
    fallback_entity_ids: ["media_player.lg_webos_tv_oled48b4pua_3"],
    label: "Master TV",
    area_id: "master_bedroom",
    floorIndex: 2,
    localPos: [12.1, 6.3, 10.4],
    isTv: true,
    canBeGrouped: false,
    popupKey: "tv_master",
  },
  // Floor 3 — Attic
  {
    entity_id: "media_player.portable",
    ma_entity_id: "media_player.portable_ma",
    label: "Madeleine's Room",
    area_id: "madeleine_s_room",
    floorIndex: 3,
    localPos: [11.24, 3.25, 3.92],
    isTv: false,
    canBeGrouped: true,
  },
  // Exterior / Site
  {
    entity_id: "media_player.backyard",
    ma_entity_id: "media_player.backyard_ma",
    label: "Backyard",
    area_id: "backyard",
    floorIndex: -1,
    localPos: [14.0, 0.35, -17.3],
    isTv: false,
    canBeGrouped: true,
  },
];

/**
 * Physical 3D smart speaker (Nest Mini, Sonos One/Era/Move/Roam, Beam soundbar, or floor-stand surround).
 * Registered as an interactive media_player device so tapping opens the compact media card popup.
 */
export function addSmartSpeaker(
  parent,
  kind,
  x,
  yBase,
  z,
  rotY,
  palette,
  registerDevice,
  entityId,
  label,
  popupKey = null
) {
  const sg = new THREE.Group();
  sg.position.set(x, yBase, z);
  if (rotY) sg.rotation.y = rotY;

  const ledMat = palette.speakerLed.clone();
  let hitMesh = null;

  if (kind === "nest_mini") {
    hitMesh = addCyl(sg, 0.2, 0.22, 0.14, 0, 0.07, 0, palette.speakerChalk, 14);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), ledMat);
    led.position.set(0, 0.145, 0);
    sg.add(led);
  } else if (kind === "sonos_beam") {
    hitMesh = addRoundedBox(sg, 2.15, 0.22, 0.32, 0, 0.11, 0, palette.speakerDark, 0.08, 0, 1);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.03), ledMat);
    led.position.set(0, 0.225, 0.04);
    sg.add(led);
  } else if (kind === "sonos_stand") {
    addCyl(sg, 0.42, 0.45, 0.07, 0, 0.035, 0, palette.darkSteel, 14);
    addCyl(sg, 0.048, 0.058, 2.55, 0, 1.32, 0, palette.darkSteel, 8);
    hitMesh = addCyl(sg, 0.23, 0.23, 0.56, 0, 2.86, 0, palette.speakerDark, 14);
    const cap = addCyl(sg, 0.225, 0.225, 0.04, 0, 3.15, 0, palette.speakerChalk, 14);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), ledMat);
    led.position.set(0, 3.18, 0.1);
    sg.add(cap, led);
  } else if (kind === "sonos_outdoor") {
    hitMesh = addRoundedBox(sg, 0.58, 0.38, 0.38, 0, 0, 0, palette.whiteWood, 0.06, 0, 1);
    addBox(sg, 0.5, 0.3, 0.04, 0, 0, 0.19, palette.speakerDark);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), ledMat);
    led.position.set(0, 0.19, 0.14);
    sg.add(led);
  } else {
    // sonos_one / sonos_era / sonos_move / sonos_roam
    const h = kind === "sonos_move" ? 0.66 : kind === "sonos_roam" ? 0.46 : 0.54;
    const r = kind === "sonos_move" ? 0.25 : kind === "sonos_roam" ? 0.16 : 0.21;
    const bodyMat = kind === "sonos_one" || kind === "sonos_roam" ? palette.speakerDark : palette.speakerChalk;
    hitMesh = addCyl(sg, r, r * 1.04, h, 0, h / 2, 0, bodyMat, 14);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.032, 6, 6), ledMat);
    led.position.set(0, h + 0.02, r * 0.45);
    sg.add(led);
  }

  // Subtle ambient halo ring on the surface below that glows when playing
  const ringR = kind === "sonos_beam" ? 0.42 : 0.3;
  const ringGeo = new THREE.RingGeometry(ringR * 0.72, ringR, 18);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ringY = kind === "sonos_stand" ? 0.06 : kind === "sonos_outdoor" ? -0.22 : 0.02;
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(0, ringY, 0);
  sg.add(ring);

  parent.add(sg);
  if (registerDevice && entityId && hitMesh) {
    registerDevice(hitMesh, entityId, label, "speaker", ledMat, popupKey || entityId);
  }
  return { group: sg, ledMat, ringMat };
}

/**
 * Wall-mounted TV oriented so local +Z (screen front) points in world
 * direction (sin(rotY), 0, cos(rotY)).
 */
function addTV(parent, w, h, x, y, z, rotY, palette, registerDevice, entityId, label, popupKey = null, shelfMat = null) {
  const tg = new THREE.Group();
  tg.position.set(x, y, z);
  tg.rotation.y = rotY;

  const bezel = addRoundedBox(tg, w + 0.16, h + 0.16, 0.12, 0, 0, -0.05, palette.darkSteel, 0.04, 0, 1);
  const screenMat = palette.tvScreen.clone();
  const screen = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), screenMat);
  screen.position.set(0, 0, 0.045);
  tg.add(screen);

  if (shelfMat) {
    addRoundedBox(tg, w * 0.58, 0.1, 0.55, 0, -h / 2 - 0.25, 0.22, shelfMat, 0.03, 0, 1);
  }

  parent.add(tg);
  if (registerDevice && entityId) {
    registerDevice(screen, entityId, label, "media_player", screenMat, popupKey);
    registerDevice(bezel, entityId, label, "media_player", null, popupKey);
  }
  return tg;
}

/**
 * Stationary Roborock Q Revo wash/empty dock placed flush against the green-line
 * partition wall in the living room (`x = -4.55, z = 2.65`, facing `+X`).
 */
export function buildRoborockDock(palette, registerDevice = null) {
  const g = new THREE.Group();
  g.name = "roborock_dock";
  g.position.set(DOCK_POSE.x, 0, DOCK_POSE.z);
  g.rotation.y = DOCK_POSE.rotY;

  // Rounded main empty/wash tower
  const tower = addRoundedBox(g, 1.12, 1.78, 1.02, 0, 0.89, -0.04, palette.roborockWhite, 0.14, 0, 2);
  // Subtle top lid seam trim
  addRoundedBox(g, 1.14, 0.05, 1.04, 0, 1.56, -0.04, palette.chrome, 0.02, 0, 1);
  // Tiny status LED slit on tower front
  addBox(g, 0.22, 0.035, 0.04, 0, 1.24, 0.47, palette.panelGlow);

  // Dark recessed bay arch where robot noses in
  addRoundedBox(g, 0.92, 0.52, 0.34, 0, 0.27, 0.38, palette.darkSteel, 0.08, 0, 1);

  // Sloped white docking ramp extending forward toward +Z (world +X)
  const ramp = addRoundedBox(g, 1.1, 0.09, 0.72, 0, 0.05, 0.72, palette.roborockWhite, 0.04, 0, 1);
  ramp.rotation.x = 0.09;
  // Ramp grip ribs
  for (let i = -1; i <= 1; i++) {
    addBox(g, 0.04, 0.02, 0.56, i * 0.28, 0.095, 0.72, palette.chrome).rotation.x = 0.09;
  }

  if (registerDevice) {
    registerDevice(tower, "vacuum.roborock_q_revo", "Roborock Q Revo", "vacuum", null, "roborock");
    registerDevice(ramp, "vacuum.roborock_q_revo", "Roborock Q Revo", "vacuum", null, "roborock");
  }
  return g;
}

/**
 * Detachable mobile Roborock Q Revo robot rig (local forward = +Z).
 * Returns { group, ringMat, haloMesh, haloMat } so SceneBuilder can move/reparent it live.
 */
export function buildRoborockRobot(palette, registerDevice = null) {
  const group = new THREE.Group();
  group.name = "roborock_robot";

  // White cylindrical body
  const body = addCyl(group, 0.56, 0.54, 0.22, 0, 0.14, 0, palette.roborockWhite, 20);
  // Subtle chamfered top plate
  addCyl(group, 0.5, 0.55, 0.045, 0, 0.27, 0, palette.roborockWhite, 20);

  // Dark rubber front bumper arc facing local +Z
  const bumperGeo = new THREE.CylinderGeometry(0.575, 0.565, 0.11, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  const bumper = new THREE.Mesh(bumperGeo, palette.darkSteel);
  bumper.position.set(0, 0.11, 0);
  group.add(bumper);

  // Offset circular LIDAR turret toward local +Z (front)
  addCyl(group, 0.17, 0.19, 0.09, 0, 0.33, 0.14, palette.roborockWhite, 14);
  addCyl(group, 0.14, 0.14, 0.03, 0, 0.365, 0.14, palette.darkSteel, 14);

  // Glowing status LED ring on top
  const ringMat = mkMat(0x22c55e, 0.28, 0.1, {
    emissive: new THREE.Color(0x22c55e),
    emissiveIntensity: 0.45,
  });
  const ringGeo = new THREE.TorusGeometry(0.32, 0.028, 8, 20);
  ringGeo.rotateX(Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(0, 0.295, 0);
  group.add(ring);

  // Pulsing additive cyan floor halo ring (visible only when actively cleaning)
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const haloGeo = new THREE.RingGeometry(0.62, 0.92, 24);
  haloGeo.rotateX(-Math.PI / 2);
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.position.set(0, 0.045, 0);
  haloMesh.visible = false;
  group.add(haloMesh);

  if (registerDevice) {
    registerDevice(body, "vacuum.roborock_q_revo", "Roborock Q Revo", "vacuum", ringMat, "roborock");
    registerDevice(ring, "vacuum.roborock_q_revo", "Roborock Q Revo", "vacuum", null, "roborock");
  }

  return { group, ringMat, haloMesh, haloMat };
}

/**
 * Shared reusable material palette for furniture & smart devices (lightweight, zero shadow casters).
 */
export function createFurniturePalette(textures) {
  return {
    graySofa: mkMat(0x8d8983, 0.88),
    graySofaDark: mkMat(0x76726c, 0.88),
    blueSofa: mkMat(0x3a5f82, 0.86),
    pillowTeal: mkMat(0x84a7b5, 0.88),
    pillowCream: mkMat(0xe5dfd3, 0.9),
    leatherDark: mkMat(0x2c2420, 0.45),
    darkWood: mkMat(0x362820, 0.62),
    walnut: mkMat(0x5c3e26, 0.58),
    warmWood: mkMat(0x9b7248, 0.65),
    whiteWood: mkMat(0xf0eee9, 0.52),
    creamFabric: mkMat(0xddd6c9, 0.85),
    slateBlue: mkMat(0x4f5878, 0.82),
    sageBedding: mkMat(0xaebfb4, 0.88),
    navyBedding: mkMat(0x2d415a, 0.88),
    pinkTable: mkMat(0xd96ea3, 0.58),
    coralBed: mkMat(0xc94246, 0.56),
    redMetal: mkMat(0xb8282b, 0.36, 0.55),
    darkSteel: mkMat(0x22262c, 0.38, 0.65),
    glassBase: mkMat(0xdcebf4, 0.14, 0.15, { transparent: true, opacity: 0.72 }),
    mirrorGlass: mkMat(0xdce4ea, 0.08, 0.85),
    tvScreen: mkMat(0x10141a, 0.16, 0.45, {
      emissive: new THREE.Color(0x0c1a2e),
      emissiveIntensity: 0.35,
    }),
    panelGlow: mkMat(0x38bdf8, 0.25, 0.1, {
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.85,
    }),
    spanWhite: mkMat(0xedf0f2, 0.32, 0.18),
    lampShade: mkMat(0xf5e8cf, 0.72, 0.0, {
      emissive: new THREE.Color(0xffd28a),
      emissiveIntensity: 0.45,
    }),
    chrome: mkMat(0xd1d5db, 0.25, 0.8),
    brass: mkMat(0xb5955c, 0.32, 0.72),
    butcher: new THREE.MeshStandardMaterial({
      map: textures.butcherBlock,
      roughness: 0.55,
    }),
    granite: new THREE.MeshStandardMaterial({
      map: textures.darkGranite,
      roughness: 0.28,
      metalness: 0.12,
    }),
    brick: new THREE.MeshStandardMaterial({
      map: textures.brick,
      roughness: 0.88,
      metalness: 0.02,
    }),
    whitePorcelain: mkMat(0xf7f7f5, 0.2, 0.05),
    greyDresser: mkMat(0x6d6c69, 0.68),
    crateWhite: mkMat(0xe8e8e6, 0.45, 0.2),
    roborockWhite: mkMat(0xf2f2ef, 0.3, 0.15),
    speakerDark: mkMat(0x2d333b, 0.62, 0.18),
    speakerChalk: mkMat(0xe2e4e8, 0.72, 0.05),
    speakerLed: mkMat(0x38bdf8, 0.25, 0.1, {
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.25,
    }),
    chalkboard: mkMat(0x28322c, 0.92, 0.02),
    bookColors: [
      mkMat(0x3b82f6, 0.75),
      mkMat(0xef4444, 0.75),
      mkMat(0xf59e0b, 0.75),
      mkMat(0x10b981, 0.75),
      mkMat(0x8b5cf6, 0.75),
    ],
  };
}

/**
 * Build recognizable, rounded multi-part furniture & smart home devices for a room space.
 * Returns a THREE.Group positioned in floor-local coordinates (y = 0 at floor surface).
 */
export function buildRoomFurniture(space, floor, palette, registerDevice = null, registerLamp = null) {
  if (!space || space.isCloset) return null;
  const b = getBounds(space.polygon);
  const id = space.area_id;
  const g = new THREE.Group();
  g.name = `furniture_${id}`;

  // ── 1ST FLOOR ──────────────────────────────────────────────────────────────
  if (floor.index === 1 && id === "kitchen") {
    // 3 Tolix industrial stools tucked along the butcher-block kitchen island
    for (let i = -1; i <= 1; i++) {
      const sx = -8.75 + i * 1.6;
      const sz = -2.85;
      const stool = new THREE.Group();
      stool.position.set(sx, 0, sz);
      for (const lx of [-1, 1]) {
        for (const lz of [-1, 1]) {
          const leg = addCyl(stool, 0.045, 0.038, 2.02, lx * 0.34, 0.99, lz * 0.34, palette.darkSteel, 6);
          leg.rotation.z = lx * -0.07;
          leg.rotation.x = lz * 0.07;
        }
      }
      // Footrest crossbars
      addBox(stool, 0.74, 0.05, 0.05, 0, 0.65, 0.36, palette.darkSteel);
      addBox(stool, 0.74, 0.05, 0.05, 0, 0.65, -0.36, palette.darkSteel);
      addBox(stool, 0.05, 0.05, 0.74, 0.36, 0.65, 0, palette.darkSteel);
      addBox(stool, 0.05, 0.05, 0.74, -0.36, 0.65, 0, palette.darkSteel);
      addRoundedBox(stool, 0.9, 0.14, 0.9, 0, 2.06, 0, palette.warmWood, 0.08, 0, 1);
      g.add(stool);
    }
    // TouchKio Wall Panel glowing screen on front wall near foyer doorway
    addRoundedBox(g, 1.5, 1.05, 0.1, -6.2, 4.6, 0.18, palette.darkSteel, 0.05, 0, 1);
    addBox(g, 1.36, 0.9, 0.08, -6.2, 4.6, 0.21, palette.panelGlow);
    // Kitchen Sonos Move speaker on back-left granite counter corner
    addSmartSpeaker(
      g, "sonos_move", -13.65, 3.02, -11.15, 0.4,
      palette, registerDevice, "media_player.kitchen", "Kitchen Speaker"
    );
    return g;
  }

  if (floor.index === 1 && id === "dining_room") {
    // Round dark pedestal dining table with beveled rim & curved pedestal base
    addCyl(g, 0.42, 0.56, 0.32, 8.2, 0.16, -5.8, palette.darkWood, 12);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const foot = addRoundedBox(g, 0.34, 0.22, 1.35, 8.2 + Math.sin(ang) * 0.7, 0.12, -5.8 + Math.cos(ang) * 0.7, palette.darkWood, 0.05, ang, 1);
      foot.rotation.x = 0.08;
    }
    addCyl(g, 0.3, 0.42, 2.05, 8.2, 1.25, -5.8, palette.darkWood, 14);
    addCyl(g, 2.6, 2.52, 0.18, 8.2, 2.42, -5.8, palette.darkWood, 24);
    addCyl(g, 2.48, 2.48, 0.05, 8.2, 2.52, -5.8, palette.walnut, 24);

    // 5 beige Parson chairs with wood legs & curved backs
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.3;
      const cx = 8.2 + Math.cos(ang) * 3.18;
      const cz = -5.8 + Math.sin(ang) * 3.18;
      addUpholsteredChair(g, cx, cz, palette.creamFabric, palette.darkWood, Math.atan2(Math.cos(ang), Math.sin(ang)));
    }

    // Paneled dark wood buffet/credenza along right-front wall (clear of deck door!)
    addDrawerUnit(g, 4.1, 2.85, 1.65, 12.75, 1.44, -2.15, palette.darkWood, palette.darkWood, palette.brass, 3, -Math.PI / 2, true);
    addTableLamp(g, 12.75, 2.86, -0.8, palette.chrome, palette.chrome, 0.44, 0.64, 0.72, "light.buffet_lamp", registerLamp, palette);
    // Dining Room Sonos Era 100 speaker on back end of buffet
    addSmartSpeaker(
      g, "sonos_era", 12.75, 2.87, -3.65, -Math.PI / 2,
      palette, registerDevice, "media_player.dining_room", "Dining Room Speaker"
    );

    // Open wire-mesh white dog crate in back-left corner with blanket inside
    const crate = new THREE.Group();
    crate.position.set(3.9, 0, -10.55);
    const cw = 3.4, ch = 2.2, cd = 2.15;
    // Tray floor & folded blanket
    addRoundedBox(crate, cw, 0.1, cd, 0, 0.06, 0, palette.crateWhite, 0.04, 0, 1);
    addRoundedBox(crate, cw * 0.75, 0.12, cd * 0.72, -0.2, 0.16, 0, palette.creamFabric, 0.06, 0, 1);
    // Corner posts
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBox(crate, 0.08, ch, 0.08, sx * (cw / 2 - 0.04), ch / 2, sz * (cd / 2 - 0.04), palette.crateWhite);
      }
    }
    // Top perimeter rails
    addBox(crate, cw, 0.08, 0.08, 0, ch, cd / 2 - 0.04, palette.crateWhite);
    addBox(crate, cw, 0.08, 0.08, 0, ch, -cd / 2 + 0.04, palette.crateWhite);
    addBox(crate, 0.08, 0.08, cd, cw / 2 - 0.04, ch, 0, palette.crateWhite);
    addBox(crate, 0.08, 0.08, cd, -cw / 2 + 0.04, ch, 0, palette.crateWhite);
    // Wire bars (front & back)
    for (let bx = -cw / 2 + 0.42; bx < cw / 2 - 0.2; bx += 0.42) {
      addBox(crate, 0.035, ch - 0.08, 0.035, bx, ch / 2, cd / 2 - 0.04, palette.crateWhite);
      addBox(crate, 0.035, ch - 0.08, 0.035, bx, ch / 2, -cd / 2 + 0.04, palette.crateWhite);
    }
    // Wire bars (sides)
    for (let bz = -cd / 2 + 0.42; bz < cd / 2 - 0.2; bz += 0.42) {
      addBox(crate, 0.035, ch - 0.08, 0.035, cw / 2 - 0.04, ch / 2, bz, palette.crateWhite);
      addBox(crate, 0.035, ch - 0.08, 0.035, -cw / 2 + 0.04, ch / 2, bz, palette.crateWhite);
    }
    g.add(crate);

    // Ecobee Downstairs Thermostat on wall near Living Room archway
    addRoundedBox(g, 0.48, 0.48, 0.14, 2.75, 4.75, 0.08, palette.darkSteel, 0.08, 0, 1);
    const thermoMat = palette.panelGlow.clone();
    const thermoScreen = addRoundedBox(g, 0.36, 0.36, 0.08, 2.75, 4.75, 0.13, thermoMat, 0.06, 0, 1);
    if (registerDevice) {
      registerDevice(thermoScreen, "climate.downstairs", "Downstairs Thermostat", "climate", thermoMat, "thermostat_downstairs");
    }
    return g;
  }

  if (floor.index === 1 && id === "living_room") {
    addRug(g, 11.4, 8.1, 6.2, 6.2, 0xcac3b7);

    // Plush gray L-sectional sofa with legs, separate cushions, tilted backs, rolled arms & throw pillows
    const sofaBase = (w, d, cx, cz) => {
      addRoundedBox(g, w, 0.56, d, cx, 0.5, cz, palette.graySofaDark, 0.09, 0, 1);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addCyl(g, 0.09, 0.06, 0.24, cx + sx * (w / 2 - 0.25), 0.12, cz + sz * (d / 2 - 0.25), palette.darkWood, 6);
        }
      }
    };
    sofaBase(8.5, 3.0, 6.65, 9.8);
    sofaBase(3.0, 5.5, 3.8, 6.25);
    // Individual seat cushions (window run)
    for (let i = 0; i < 3; i++) {
      addRoundedBox(g, 2.66, 0.52, 2.28, 3.95 + i * 2.72, 1.04, 9.48, palette.graySofa, 0.18, 0, 2);
      const bk = addRoundedBox(g, 2.6, 1.35, 0.68, 3.95 + i * 2.72, 1.88, 10.82, palette.graySofa, 0.18, 0, 2);
      bk.rotation.x = -0.15;
    }
    // Individual seat cushions (left return)
    for (let i = 0; i < 2; i++) {
      addRoundedBox(g, 2.26, 0.52, 2.58, 4.12, 1.04, 4.95 + i * 2.64, palette.graySofa, 0.18, 0, 2);
      const bk = addRoundedBox(g, 0.68, 1.35, 2.52, 2.78, 1.88, 4.95 + i * 2.64, palette.graySofa, 0.18, 0, 2);
      bk.rotation.z = 0.15;
    }
    // Rounded armrests
    addRoundedBox(g, 0.65, 1.25, 3.0, 10.82, 1.34, 9.8, palette.graySofa, 0.18, 0, 2);
    addRoundedBox(g, 3.0, 1.25, 0.65, 3.8, 1.34, 3.55, palette.graySofa, 0.18, 0, 2);
    // Accent throw pillows
    addPillow(g, 1.05, 0.92, 0.36, 4.4, 1.62, 9.95, palette.pillowTeal, 0.45, -0.2);
    addPillow(g, 0.95, 0.85, 0.34, 4.9, 1.56, 9.65, palette.pillowCream, -0.2, -0.15);
    addPillow(g, 1.05, 0.92, 0.36, 4.2, 1.62, 5.1, palette.pillowTeal, 1.25, 0.18);

    // Dark tufted leather ottoman with wooden bun feet centered inside the L
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addCyl(g, 0.11, 0.08, 0.22, 6.8 + sx * 1.22, 0.11, 6.4 + sz * 1.08, palette.darkWood, 8);
      }
    }
    addRoundedBox(g, 3.05, 0.62, 2.75, 6.8, 0.52, 6.4, palette.leatherDark, 0.12, 0, 2);
    addRoundedBox(g, 3.12, 0.44, 2.82, 6.8, 1.02, 6.4, palette.leatherDark, 0.2, 0, 2);

    // Walnut open-frame console table behind left arm + glass gourd lamp
    addLeggedTable(g, 1.32, 4.4, 2.35, 0.16, 1.55, 6.4, palette.walnut, palette.darkWood, 0, 0.18, true);
    addTableLamp(g, 1.55, 2.36, 8.0, palette.glassBase, palette.chrome, 0.52, 0.72, 0.78, "light.table_lamp", registerLamp, palette);

    // Corner wall-mounted Living Room TV with white floating shelf below
    addTV(
      g, 3.6, 2.15, 11.8, 5.0, 1.95, -Math.PI * 0.25,
      palette, registerDevice, "media_player.living_room_tv_2", "Living Room TV", "tv_living_room",
      palette.whiteWood
    );
    // Living Room Sonos Beam soundbar on floating shelf + left/right surround speakers on floor stands
    addSmartSpeaker(
      g, "sonos_beam", 11.62, 3.74, 2.13, -Math.PI * 0.25,
      palette, registerDevice, "media_player.living_room", "Living Room Soundbar"
    );
    addSmartSpeaker(
      g, "sonos_stand", 1.95, 0, 11.15, Math.PI,
      palette, registerDevice, "media_player.living_room", "Living Room Left Surround"
    );
    addSmartSpeaker(
      g, "sonos_stand", 11.55, 0, 11.15, -Math.PI * 0.75,
      palette, registerDevice, "media_player.living_room", "Living Room Right Surround"
    );

    // Stationary Roborock Q Revo dock flush against the green-line partition wall (x = -4.55, z = 2.65)
    g.add(buildRoborockDock(palette, registerDevice));
    return g;
  }

  if (floor.index === 1 && id === "playroom") {
    addRug(g, 6.4, 8.4, 18.6, 5.6, 0x9aa4ac);
    // 4-legged wooden train table with raised lip
    addLeggedTable(g, 3.4, 2.4, 1.4, 0.16, 19.6, 0.4, palette.warmWood, palette.warmWood, 0, 0.18, false);
    addBox(g, 3.4, 0.14, 0.1, 19.6, 1.47, 1.55, palette.walnut);
    addBox(g, 3.4, 0.14, 0.1, 19.6, 1.47, -0.75, palette.walnut);
    addBox(g, 0.1, 0.14, 2.4, 17.95, 1.47, 0.4, palette.walnut);
    addBox(g, 0.1, 0.14, 2.4, 21.25, 1.47, 0.4, palette.walnut);
    // Track loop accent
    addBox(g, 2.2, 0.04, 0.18, 19.6, 1.42, 0.9, palette.graySofa);
    addBox(g, 2.2, 0.04, 0.18, 19.6, 1.42, -0.1, palette.graySofa);

    // Detailed white play kitchen
    const pk = new THREE.Group();
    pk.position.set(21.6, 0, 4.2);
    pk.rotation.y = -Math.PI / 2;
    addRoundedBox(pk, 2.6, 1.45, 1.25, 0, 0.74, 0, palette.whiteWood, 0.06, 0, 1);
    addRoundedBox(pk, 2.66, 0.12, 1.32, 0, 1.5, 0, palette.warmWood, 0.04, 0, 1);
    // Backboard & upper shelf
    addRoundedBox(pk, 2.6, 1.45, 0.22, 0, 2.24, -0.5, palette.whiteWood, 0.05, 0, 1);
    addRoundedBox(pk, 2.5, 0.14, 0.56, 0, 2.95, -0.34, palette.whiteWood, 0.04, 0, 1);
    // Oven window, sink, faucet & knobs
    addBox(pk, 0.85, 0.68, 0.04, -0.58, 0.74, 0.63, palette.darkSteel);
    addBox(pk, 0.64, 0.36, 0.04, 0.62, 1.55, 0.08, palette.chrome);
    addCyl(pk, 0.04, 0.04, 0.28, 0.62, 1.7, -0.22, palette.chrome, 6);
    for (let i = 0; i < 3; i++) {
      addCyl(pk, 0.05, 0.05, 0.06, -0.82 + i * 0.24, 1.34, 0.65, palette.coralBed, 6).rotation.x = Math.PI / 2;
    }
    g.add(pk);

    // Built-in white storage cabinet along left wall (x = 14.2833, z: -1.32..3.12, clear of French doors at z: 3.51..8.44!)
    const cab = new THREE.Group();
    cab.position.set(14.99, 0, 0.9);
    // Recessed dark toe-kick + main carcass + beveled overhanging top
    addBox(cab, 1.32, 0.2, 4.38, -0.04, 0.1, 0, palette.darkSteel);
    addRoundedBox(cab, 1.42, 2.52, 4.44, 0, 1.44, 0, palette.whiteWood, 0.04, 0, 1);
    addRoundedBox(cab, 1.54, 0.14, 4.54, 0.05, 2.77, 0, palette.whiteWood, 0.04, 0, 2);
    // Center vertical stile + 2 raised door panels & brushed pulls facing +X into playroom
    addBox(cab, 0.06, 2.38, 0.12, 0.72, 1.44, 0, palette.whiteWood);
    for (const dz of [-1.06, 1.06]) {
      addBox(cab, 0.04, 2.12, 1.92, 0.71, 1.44, dz, palette.creamFabric);
      addBox(cab, 0.05, 1.88, 1.68, 0.725, 1.44, dz, palette.whiteWood);
      const knobZ = dz < 0 ? -0.22 : 0.22;
      addCyl(cab, 0.04, 0.04, 0.08, 0.76, 1.68, knobZ, palette.chrome, 6).rotation.z = Math.PI / 2;
    }
    g.add(cab);

    // Framed dark-slate chalkboard + upper white board-game shelf above the built-in cabinet
    addRoundedBox(g, 0.08, 2.3, 3.9, 14.34, 4.2, 0.85, palette.darkWood, 0.02, 0, 1);
    addBox(g, 0.09, 2.08, 3.68, 14.35, 4.2, 0.85, palette.chalkboard);
    addRoundedBox(g, 0.78, 0.1, 3.95, 14.68, 5.5, 0.85, palette.whiteWood, 0.03, 0, 1);
    addBox(g, 0.56, 0.42, 0.82, 14.68, 5.76, 0.0, palette.bookColors[0]);
    addBox(g, 0.58, 0.28, 0.95, 14.68, 5.69, 1.05, palette.bookColors[1]);
    addBox(g, 0.54, 0.36, 0.78, 14.68, 5.73, 1.98, palette.bookColors[2]);

    // Playroom Sonos One speaker sitting on top of the built-in cabinet (back-left corner)
    addSmartSpeaker(
      g, "sonos_one", 14.98, 2.84, -0.85, Math.PI / 2,
      palette, registerDevice, "media_player.playroom", "Playroom Speaker"
    );
    return g;
  }

  if (floor.index === 1 && id === "mudroom") {
    // Slatted dark-wood shoe bench with open lower shelf
    addLeggedTable(g, 1.42, 4.2, 1.62, 0.16, -19.65, -2.5, palette.walnut, palette.darkWood, 0, 0.16, true);
    // Wall-mounted coat rail & hooks on left wall
    addRoundedBox(g, 0.18, 0.42, 4.2, -20.26, 4.55, -2.5, palette.walnut, 0.04, 0, 1);
    for (let i = -2; i <= 2; i++) {
      addCyl(g, 0.04, 0.04, 0.18, -20.12, 4.5, -2.5 + i * 0.78, palette.darkSteel, 6).rotation.z = Math.PI / 2;
    }
    return g;
  }

  // ── 2ND FLOOR ──────────────────────────────────────────────────────────────
  if (floor.index === 2 && id === "master_bedroom") {
    addRug(g, 8.8, 7.6, 7.6, 5.6, 0xbab4ab);
    // Tufted gray king bed (headboard against the real blue accent wall at Z = 1.54, facing +Z)
    addBed(g, {
      x: 7.6, z: 5.2, w: 6.1, l: 6.4, bedH: 1.65,
      frameMat: palette.graySofaDark,
      headboardMat: palette.graySofa,
      beddingMat: palette.sageBedding,
      sheetMat: palette.pillowCream,
      headboardH: 3.75,
      tufted: true,
    });
    // 2 gray wood nightstands with drawers/knobs + Master lamp
    addDrawerUnit(g, 1.5, 1.85, 1.45, 3.6, 0.94, 2.5, palette.greyDresser, palette.greyDresser, palette.chrome, 2, 0, true);
    addDrawerUnit(g, 1.5, 1.85, 1.45, 11.6, 0.94, 2.5, palette.greyDresser, palette.greyDresser, palette.chrome, 2, 0, true);
    addTableLamp(g, 11.6, 1.88, 2.5, palette.chrome, palette.chrome, 0.28, 0.4, 0.72, "light.lamp", registerLamp, palette);
    // 5-drawer dark gray dresser in front-left corner
    addDrawerUnit(g, 2.45, 3.65, 1.68, 1.45, 1.84, 10.6, palette.greyDresser, palette.greyDresser, palette.darkSteel, 5, Math.PI, true);
    // Master Bedroom Nest Mini speaker on small corner shelf near front-left partition wall
    addRoundedBox(g, 0.65, 0.08, 0.65, 0.22, 1.8, 11.05, palette.whiteWood, 0.03, 0, 1);
    addSmartSpeaker(
      g, "nest_mini", 0.22, 1.84, 11.05, Math.PI,
      palette, registerDevice, "media_player.master_bedroom_speaker", "Master Bedroom Speaker"
    );
    // Master Bedroom TV in front-right corner facing bed
    addTV(
      g, 2.8, 1.65, 12.1, 5.0, 10.4, -Math.PI * 0.75,
      palette, registerDevice, "media_player.master_bedroom_tv", "Master Bedroom TV", "tv_master"
    );
    return g;
  }

  if (floor.index === 2 && id === "upstairs_hallway") {
    addRoundedBox(g, 0.48, 0.48, 0.14, -2.5, 4.75, 0.45, palette.darkSteel, 0.08, 0, 1);
    const upThermoMat = palette.panelGlow.clone();
    const upThermoScreen = addRoundedBox(g, 0.36, 0.36, 0.08, -2.5, 4.75, 0.5, upThermoMat, 0.06, 0, 1);
    if (registerDevice) {
      registerDevice(upThermoScreen, "climate.upstairs", "Upstairs Thermostat", "climate", upThermoMat, "thermostat_upstairs");
    }
    return g;
  }

  if (floor.index === 2 && id === "maggie_s_room") {
    addRug(g, 7.2, 7.2, 8.2, -5.8, 0xc0c2c4);
    // White slatted captains/loft bed rotated CCW 90° against back window wall (Z = -11.82) & left wall (X = 2.52)
    addBed(g, {
      x: 5.8, z: -10.04, w: 3.4, l: 6.4, bedH: 2.75,
      frameMat: palette.whiteWood,
      headboardMat: palette.whiteWood,
      beddingMat: palette.pillowCream,
      sheetMat: palette.pillowTeal,
      headboardH: 3.7,
      footboardH: 3.4,
      rotY: Math.PI / 2,
      slatted: true,
      loftCubbies: true,
      loftCubbiesSide: -1,
    });
    // Pink 4-leg Lego table with raised edge lip
    addLeggedTable(g, 2.8, 2.0, 1.65, 0.14, 11.7, -10.5, palette.pinkTable, palette.pinkTable, 0, 0.16, false);
    addBox(g, 2.8, 0.16, 0.1, 11.7, 1.72, -9.55, palette.pinkTable);
    addBox(g, 2.8, 0.16, 0.1, 11.7, 1.72, -11.45, palette.pinkTable);
    addBox(g, 0.1, 0.16, 2.0, 10.35, 1.72, -10.5, palette.pinkTable);
    addBox(g, 0.1, 0.16, 2.0, 13.05, 1.72, -10.5, palette.pinkTable);

    // Low white open cube bookshelf slid against closet wall (small ~0.35 ft gap) + lamp
    const shelf = new THREE.Group();
    shelf.position.set(13.06, 0, -3.09);
    addRoundedBox(shelf, 1.32, 0.12, 4.6, 0, 2.48, 0, palette.whiteWood, 0.04, 0, 1);
    addRoundedBox(shelf, 1.32, 0.12, 4.6, 0, 1.28, 0, palette.whiteWood, 0.04, 0, 1);
    addRoundedBox(shelf, 1.32, 0.12, 4.6, 0, 0.14, 0, palette.whiteWood, 0.04, 0, 1);
    for (const sz of [-2.22, -0.74, 0.74, 2.22]) {
      addBox(shelf, 1.24, 2.38, 0.1, 0, 1.3, sz, palette.whiteWood);
    }
    for (let i = 0; i < 6; i++) {
      addBox(shelf, 0.75, 0.65, 0.28, -0.1, 1.66, -1.7 + i * 0.65, palette.bookColors[i % palette.bookColors.length]);
      addBox(shelf, 0.72, 0.58, 0.3, -0.1, 0.48, -1.6 + i * 0.62, palette.bookColors[(i + 2) % palette.bookColors.length]);
    }
    g.add(shelf);
    addTableLamp(g, 13.06, 2.54, -4.6, palette.pillowTeal, palette.chrome, 0.28, 0.38, 0.72, "light.bookshelf_lamp", registerLamp, palette);
    // Maggie's Nest Mini speaker on top of her white cube bookshelf
    addSmartSpeaker(
      g, "nest_mini", 13.06, 2.54, -1.65, -Math.PI / 2,
      palette, registerDevice, "media_player.maggie_s_speaker", "Maggie's Speaker"
    );

    // Cute white kids' armchair (clear of slid bookshelf)
    addRoundedBox(g, 1.65, 0.72, 1.55, 10.6, 0.42, -5.8, palette.whiteWood, 0.16, -0.5, 2);
    addRoundedBox(g, 1.65, 1.15, 0.42, 10.95, 1.02, -5.35, palette.whiteWood, 0.16, -0.5, 2);
    return g;
  }

  if (floor.index === 2 && id === "max_s_room") {
    // White bed with arched slatted headboard, slatted footboard & navy duvet
    addBed(g, {
      x: -6.8, z: -8.5, w: 4.6, l: 6.2, bedH: 1.72,
      frameMat: palette.whiteWood,
      headboardMat: palette.whiteWood,
      beddingMat: palette.navyBedding,
      sheetMat: palette.pillowCream,
      headboardH: 3.45,
      footboardH: 2.35,
      slatted: true,
    });
    // White 4-drawer dresser rotated CCW 90° and flush against left side exterior wall (X = -14.18)
    addDrawerUnit(g, 3.2, 3.05, 1.65, -13.31, 1.54, -9.6, palette.whiteWood, palette.whiteWood, palette.chrome, 4, Math.PI / 2, true);
    addBox(g, 0.1, 0.18, 3.26, -14.08, 3.16, -9.6, palette.whiteWood);
    // Max's Nest Mini speaker on back-left corner of dresser
    addSmartSpeaker(
      g, "nest_mini", -13.35, 3.07, -10.85, Math.PI / 2,
      palette, registerDevice, "media_player.max_s_speaker", "Max's Speaker"
    );
    // Plush gray glider armchair in front-left corner facing diagonally toward the bed at (-6.8, -8.5)
    const glider = new THREE.Group();
    glider.position.set(-12.45, 0, -1.35);
    glider.rotation.y = Math.atan2(-6.8 - (-12.45), -8.5 - (-1.35));
    addRoundedBox(glider, 2.35, 0.85, 2.3, 0, 0.55, 0, palette.graySofaDark, 0.14, 0, 1);
    addRoundedBox(glider, 1.78, 0.42, 1.85, 0, 1.08, 0.12, palette.graySofa, 0.16, 0, 2);
    addRoundedBox(glider, 2.25, 1.45, 0.55, 0, 1.68, -0.82, palette.graySofa, 0.18, 0, 2).rotation.x = -0.14;
    addRoundedBox(glider, 0.45, 1.05, 2.25, -1.02, 1.32, 0, palette.graySofa, 0.16, 0, 2);
    addRoundedBox(glider, 0.45, 1.05, 2.25, 1.02, 1.32, 0, palette.graySofa, 0.16, 0, 2);
    addPillow(glider, 0.9, 0.72, 0.3, 0, 1.52, -0.35, palette.pillowCream, 0, -0.2);
    g.add(glider);
    // White open bookshelf flush against front wall (Z = 0.36) + lamp
    const bShelf = new THREE.Group();
    bShelf.position.set(-9.1, 0, -0.18);
    addRoundedBox(bShelf, 2.8, 0.12, 1.08, 0, 2.48, 0, palette.whiteWood, 0.04, 0, 1);
    addRoundedBox(bShelf, 2.8, 0.12, 1.08, 0, 1.28, 0, palette.whiteWood, 0.04, 0, 1);
    addRoundedBox(bShelf, 2.8, 0.12, 1.08, 0, 0.14, 0, palette.whiteWood, 0.04, 0, 1);
    for (const sx of [-1.32, 0, 1.32]) addBox(bShelf, 0.1, 2.38, 1.02, sx, 1.3, 0, palette.whiteWood);
    for (let i = 0; i < 4; i++) addBox(bShelf, 0.28, 0.62, 0.7, -0.9 + i * 0.56, 1.65, 0, palette.bookColors[i]);
    g.add(bShelf);
    addTableLamp(g, -8.4, 2.54, -0.18, palette.whiteWood, palette.chrome, 0.22, 0.32, 0.65, "light.bookshelf_lamp_2", registerLamp, palette);
    return g;
  }

  if (floor.index === 2 && id === "office") {
    addRug(g, 4.8, 5.2, -6.6, 7.6, 0x9b8d82);
    // Walnut-top desk extending all the way to the door wall (Z = 4.18..10.0) with white 3-drawer pedestal
    addRoundedBox(g, 2.25, 0.16, 5.82, -4.01, 2.38, 7.09, palette.walnut, 0.06, 0, 2);
    addDrawerUnit(g, 1.62, 2.28, 1.85, -4.01, 1.15, 5.0, palette.whiteWood, palette.whiteWood, palette.chrome, 3, -Math.PI / 2, false);
    // Open steel leg frame at front end
    addBox(g, 0.12, 2.3, 0.12, -3.16, 1.15, 9.75, palette.darkSteel);
    addBox(g, 0.12, 2.3, 0.12, -4.86, 1.15, 9.75, palette.darkSteel);
    addBox(g, 1.75, 0.1, 0.1, -4.01, 0.25, 9.75, palette.darkSteel);
    // Keyboard accent
    addRoundedBox(g, 0.52, 0.05, 1.25, -4.65, 2.49, 7.4, palette.darkSteel, 0.02, 0, 1);

    addTV(
      g, 3.4, 2.0, -3.45, 3.65, 7.4, -Math.PI / 2,
      palette, registerDevice, "media_player.office_tv_2", "Office TV", "tv_office"
    );

    // Cream tufted swivel chair on 5-star caster base
    const sw = new THREE.Group();
    sw.position.set(-6.15, 0, 7.4);
    sw.rotation.y = Math.PI / 2;
    addCyl(sw, 0.08, 0.08, 1.15, 0, 0.72, 0, palette.brass, 8);
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const spoke = addBox(sw, 0.09, 0.08, 0.85, Math.sin(ang) * 0.42, 0.18, Math.cos(ang) * 0.42, palette.brass);
      spoke.rotation.y = ang;
      addCyl(sw, 0.07, 0.07, 0.1, Math.sin(ang) * 0.78, 0.08, Math.cos(ang) * 0.78, palette.darkSteel, 6).rotation.z = Math.PI / 2;
    }
    addRoundedBox(sw, 1.52, 0.34, 1.48, 0, 1.38, 0, palette.creamFabric, 0.16, 0, 2);
    const sBack = addRoundedBox(sw, 1.42, 1.18, 0.34, 0, 2.02, -0.58, palette.creamFabric, 0.16, 0, 2);
    sBack.rotation.x = -0.14;
    g.add(sw);

    // Walnut window bench under front windows
    addLeggedTable(g, 4.8, 1.8, 1.65, 0.16, -6.8, 10.9, palette.walnut, palette.darkWood, 0, 0.2, true);

    // Open industrial pipe bookshelf on left wall (4 walnut shelves + dark steel pipes)
    const pipe = new THREE.Group();
    pipe.position.set(-10.2, 0, 6.2);
    for (const sx of [-0.42, 0.42]) {
      for (const sz of [-1.18, 1.18]) {
        addCyl(pipe, 0.045, 0.045, 5.5, sx, 2.75, sz, palette.darkSteel, 6);
      }
    }
    for (const hy of [0.8, 2.0, 3.2, 4.4, 5.4]) {
      addRoundedBox(pipe, 1.1, 0.1, 2.65, 0, hy, 0, palette.walnut, 0.03, 0, 1);
    }
    for (let i = 0; i < 4; i++) {
      addBox(pipe, 0.65, 0.55, 0.28, 0, 2.34, -0.6 + i * 0.38, palette.bookColors[i]);
    }
    g.add(pipe);
    // Office Sonos One speaker on 2nd walnut shelf of pipe bookshelf
    addSmartSpeaker(
      g, "sonos_one", -10.2, 2.05, 6.85, Math.PI / 2,
      palette, registerDevice, "media_player.office", "Office Speaker"
    );
    return g;
  }

  // ── 3RD FLOOR (ATTIC) ──────────────────────────────────────────────────────
  if (floor.index === 3 && id === "madeleine_s_room") {
    // Exposed brick chimney column near center (capped cleanly for attic cutaway)
    addBox(g, 2.3, 5.1, 2.0, -1.3, 2.55, -1.0, palette.brick);

    // Full-width built-in bench along right gable wall (X = 13.78, Z = -6.67..7.14; front face at x = 12.03)
    addRoundedBox(g, 1.68, 1.5, 13.65, 12.94, 0.75, 0.22, palette.whiteWood, 0.04, 0, 1);
    addRoundedBox(g, 1.82, 0.16, 13.72, 12.86, 1.58, 0.22, palette.whiteWood, 0.04, 0, 1);

    // Coral-red slatted daybed + trundle butting flush against built-in bench (headboard at x = 12.03)
    addBed(g, {
      x: 8.93, z: 1.0, w: 3.4, l: 6.2, bedH: 1.65,
      frameMat: palette.coralBed,
      headboardMat: palette.coralBed,
      beddingMat: palette.pillowCream,
      sheetMat: palette.coralBed,
      headboardH: 2.85,
      footboardH: 2.45,
      rotY: -Math.PI / 2,
      slatted: true,
    });
    // Pull-out trundle mattress extending toward -Z, also flush against bench
    addRoundedBox(g, 5.4, 0.85, 3.0, 8.93, 0.44, -2.1, palette.coralBed, 0.12, 0, 1);
    addRoundedBox(g, 5.2, 0.3, 2.85, 8.93, 0.94, -2.1, palette.pillowCream, 0.12, 0, 1);

    // Two 3-drawer white nightstands with dark walnut tops:
    // Closest to bed: rotated 90° CCW (-PI/2, drawers facing -X) and moved next to bed flush against right-wall bench (front face x = 12.03)
    addDrawerUnit(g, 2.2, 2.45, 1.55, 11.24, 1.24, 3.92, palette.whiteWood, palette.walnut, palette.darkSteel, 3, -Math.PI / 2, true);
    addSmartSpeaker(
      g, "sonos_roam", 11.24, 2.47, 3.92, -Math.PI / 2,
      palette, registerDevice, "media_player.portable", "Madeleine's Speaker"
    );
    // Second nightstand along front wall (Z = 7.14, facing -Z)
    addDrawerUnit(g, 2.4, 2.55, 1.55, -1.5, 1.29, 6.32, palette.whiteWood, palette.walnut, palette.darkSteel, 3, Math.PI, true);

    // Angled white vanity desk aligned parallel to 45° slanted closet wall + mirror + lamp + stool
    const van = new THREE.Group();
    van.position.set(3.1, 0, -1.32);
    van.rotation.y = Math.PI * 0.25;
    addLeggedTable(van, 3.2, 1.55, 2.55, 0.14, 0, 0, palette.whiteWood, palette.whiteWood, 0, 0.18, false);
    addRoundedBox(van, 2.7, 0.38, 1.4, 0, 2.3, 0, palette.whiteWood, 0.04, 0, 1);
    // Oval vanity mirror
    const vMirror = addCyl(van, 0.65, 0.65, 0.08, 0, 3.42, -0.58, palette.whiteWood, 16);
    vMirror.rotation.x = Math.PI / 2;
    vMirror.scale.set(1.0, 1.0, 1.25);
    const vGlass = addCyl(van, 0.56, 0.56, 0.09, 0, 3.42, -0.57, palette.mirrorGlass, 16);
    vGlass.rotation.x = Math.PI / 2;
    vGlass.scale.set(1.0, 1.0, 1.25);
    g.add(van);
    // Vanity padded stool
    addCyl(g, 0.52, 0.48, 0.26, 4.12, 1.32, -0.3, palette.creamFabric, 12);
    for (const ang of [0.4, 2.0, 3.6, 5.2]) {
      addCyl(g, 0.055, 0.04, 1.22, 4.12 + Math.cos(ang) * 0.36, 0.61, -0.3 + Math.sin(ang) * 0.36, palette.whiteWood, 6);
    }
    // Accent Hue lamp on vanity desk wired to light.hue_color_lamp_2
    addTableLamp(g, 3.1, 2.56, -1.32, palette.chrome, palette.chrome, 0.28, 0.42, 0.56, "light.hue_color_lamp_2", registerLamp, palette);

    // Open closet (left alcove X: -14.18..-8.61, Z: -4.92..-2.09): 1 full-width upper shelf + 1 long chrome rod
    addRoundedBox(g, 5.3, 0.12, 1.65, -11.45, 4.15, -4.05, palette.whiteWood, 0.03, 0, 1);
    const closetRod = addCyl(g, 0.055, 0.055, 5.25, -11.45, 3.62, -3.85, palette.chrome, 8);
    closetRod.rotation.z = Math.PI / 2;

    // 4 stacked shelves in narrow alcove (X: -8.44..-6.08, Z: -4.92..-2.09)
    for (const sy of [1.05, 2.1, 3.15, 4.2]) {
      addRoundedBox(g, 2.28, 0.1, 1.85, -7.26, sy, -3.92, palette.whiteWood, 0.03, 0, 1);
    }
    return g;
  }

  // ── BASEMENT ───────────────────────────────────────────────────────────────
  if (floor.index === 0 && id === "basement_exercise_area") {
    // Plush blue 3-cushion sofa pushed flush against left dividing wall (X = 2.01), facing +X toward TV
    const bs = new THREE.Group();
    bs.position.set(3.47, 0, -3.8);
    addRoundedBox(bs, 2.8, 0.56, 6.4, 0, 0.48, 0, palette.blueSofa, 0.1, 0, 1);
    for (let i = -1; i <= 1; i++) {
      addRoundedBox(bs, 2.15, 0.46, 1.88, 0.22, 0.96, i * 1.94, palette.blueSofa, 0.16, 0, 2);
      const bk = addRoundedBox(bs, 0.64, 1.32, 1.84, -0.98, 1.72, i * 1.94, palette.blueSofa, 0.18, 0, 2);
      bk.rotation.z = 0.14;
    }
    addRoundedBox(bs, 2.7, 1.15, 0.52, 0, 1.24, -3.02, palette.blueSofa, 0.18, 0, 2);
    addRoundedBox(bs, 2.7, 1.15, 0.52, 0, 1.24, 3.02, palette.blueSofa, 0.18, 0, 2);
    addPillow(bs, 0.9, 0.8, 0.34, -0.35, 1.52, -2.0, palette.coralBed, 1.2, 0.15);
    addPillow(bs, 0.9, 0.8, 0.34, -0.35, 1.52, 2.0, palette.pillowCream, -1.2, 0.15);
    g.add(bs);

    // Dark wood credenza & Sony BRAVIA TV on right wall
    addDrawerUnit(g, 4.2, 2.4, 1.5, 12.9, 1.22, -2.05, palette.darkWood, palette.darkWood, palette.brass, 3, -Math.PI / 2, true);
    addTV(
      g, 3.8, 2.2, 13.55, 4.55, -2.05, -Math.PI / 2,
      palette, registerDevice, "media_player.living_room_bravia_xr_55x90j", "Basement Sony TV", "tv_basement"
    );

    // Realistic Peloton bike rotated CW 90° and pushed flush against left wall (X = 2.01), facing +X
    const bike = new THREE.Group();
    bike.position.set(3.46, 0, -9.4);
    bike.rotation.y = -Math.PI / 2;
    // Floor stabilizers
    addRoundedBox(bike, 1.65, 0.12, 0.24, 0, 0.06, -1.3, palette.darkSteel, 0.04, 0, 1);
    addRoundedBox(bike, 1.65, 0.12, 0.24, 0, 0.06, 1.3, palette.darkSteel, 0.04, 0, 1);
    addBox(bike, 0.18, 0.14, 2.7, 0, 0.1, 0, palette.darkSteel);
    // Flywheel disc (front) + red resistance knob
    const wheel = addCyl(bike, 0.72, 0.72, 0.14, 0, 1.05, -0.82, palette.darkSteel, 16);
    wheel.rotation.z = Math.PI / 2;
    addCyl(bike, 0.12, 0.12, 0.2, 0, 1.78, -0.78, palette.coralBed, 8);
    // Angled A-frame tubes
    const frontPost = addBox(bike, 0.14, 2.95, 0.16, 0, 1.8, -0.92, palette.darkSteel);
    frontPost.rotation.x = 0.24;
    const seatPost = addBox(bike, 0.14, 2.35, 0.16, 0, 1.5, 0.68, palette.darkSteel);
    seatPost.rotation.x = -0.24;
    // Saddle & handlebars
    addRoundedBox(bike, 0.42, 0.14, 0.68, 0, 2.68, 0.94, palette.darkSteel, 0.06, 0, 1);
    addCyl(bike, 0.055, 0.055, 1.25, 0, 3.2, -0.76, palette.darkSteel, 8).rotation.z = Math.PI / 2;
    // Tilted touchscreen
    const pScreen = addRoundedBox(bike, 1.48, 0.92, 0.08, 0, 3.92, -1.08, palette.tvScreen, 0.04, 0, 1);
    pScreen.rotation.x = -0.28;
    g.add(bike);

    // Keyboard on X-stand in alcove
    addRoundedBox(g, 3.6, 0.34, 1.08, 6.8, 2.3, 1.4, palette.darkSteel, 0.06, 0, 1);
    addBox(g, 3.2, 0.06, 0.38, 6.8, 2.49, 1.62, palette.whiteWood);
    for (const sx of [-1.2, 1.2]) {
      const l1 = addBox(g, 0.08, 2.6, 0.08, 6.8 + sx, 1.12, 1.4, palette.darkSteel);
      l1.rotation.x = 0.42;
      const l2 = addBox(g, 0.08, 2.6, 0.08, 6.8 + sx, 1.12, 1.4, palette.darkSteel);
      l2.rotation.x = -0.42;
    }

    // White SPAN Smart Panel mounted on front-left wall near basement stairs
    const spanBody = addRoundedBox(g, 1.45, 3.5, 0.3, -7.8, 4.6, 11.55, palette.spanWhite, 0.06, 0, 1);
    const spanMat = palette.panelGlow.clone();
    const spanLed = addBox(g, 0.9, 0.12, 0.06, -7.8, 5.2, 11.4, spanMat);
    if (registerDevice) {
      registerDevice(spanBody, "sensor.span_panel_current_power", "SPAN Smart Panel", "power", spanMat, "span_panel");
      registerDevice(spanLed, "sensor.span_panel_current_power", "SPAN Smart Panel", "power", null, "span_panel");
    }
    return g;
  }

  if (floor.index === 0 && id === "workshop") {
    // Red rolling mechanic tool chest (lower cabinet + upper chest + casters + pulls)
    const tc = new THREE.Group();
    tc.position.set(-2.0, 0, -5.2);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addCyl(tc, 0.12, 0.12, 0.16, sx * 1.45, 0.12, sz * 0.55, palette.darkSteel, 8).rotation.z = Math.PI / 2;
      }
    }
    addDrawerUnit(tc, 3.6, 2.45, 1.6, 0, 1.45, 0, palette.redMetal, palette.darkSteel, palette.chrome, 4, 0, false);
    addDrawerUnit(tc, 3.45, 1.4, 1.38, 0, 3.38, -0.04, palette.redMetal, palette.redMetal, palette.chrome, 3, 0, false);
    g.add(tc);

    // 4-leg open wooden workbench pushed into front-left corner against door wall (z = 0.358) & left wall (x = -14.175)
    addLeggedTable(g, 5.05, 2.35, 2.8, 0.22, -11.62, -0.84, palette.warmWood, palette.warmWood, 0, 0.2, true);
    // Subtle pegboard mounted above the workbench on the door partition wall
    addBox(g, 4.4, 2.1, 0.08, -11.62, 4.15, 0.28, palette.walnut);
    // Workshop Nest Mini speaker on top of the workbench
    addSmartSpeaker(
      g, "nest_mini", -13.45, 2.81, -0.32, Math.PI,
      palette, registerDevice, "media_player.workshop_speaker", "Workshop Speaker"
    );
    return g;
  }

  if (floor.index === 0 && id === "basement_storage") {
    // Continuous 3-shelf-high open wooden shelving wrapping all 4 walls (doorway on left wall Z: 0.35..3.05 stays clear)
    const buildRack = (rx, rz, rw, rd) => {
      const r = new THREE.Group();
      r.position.set(rx, 0, rz);
      const rh = 5.0;
      const sxOff = rw / 2 - 0.08;
      const szOff = rd / 2 - 0.08;
      const span = Math.max(rw, rd);
      const nPosts = Math.max(2, Math.round(span / 3.8) + 1);
      for (let i = 0; i < nPosts; i++) {
        const t = nPosts === 1 ? 0 : i / (nPosts - 1) - 0.5;
        if (rd >= rw) {
          addBox(r, 0.12, rh, 0.12, -sxOff, rh / 2, t * (rd - 0.16), palette.walnut);
          addBox(r, 0.12, rh, 0.12, sxOff, rh / 2, t * (rd - 0.16), palette.walnut);
        } else {
          addBox(r, 0.12, rh, 0.12, t * (rw - 0.16), rh / 2, -szOff, palette.walnut);
          addBox(r, 0.12, rh, 0.12, t * (rw - 0.16), rh / 2, szOff, palette.walnut);
        }
      }
      for (const sy of [1.2, 2.8, 4.4]) {
        addRoundedBox(r, rw, 0.1, rd, 0, sy, 0, palette.warmWood, 0.03, 0, 1);
      }
      g.add(r);
    };
    buildRack(21.86, 4.57, 1.5, 11.9);  // Right wall (X = 22.64)
    buildRack(17.7, -0.68, 6.75, 1.5);  // Back wall (Z = -1.45)
    buildRack(18.46, 9.82, 5.3, 1.5);   // Front wall (Z = 10.59)
    buildRack(15.05, 7.0, 1.5, 7.05);   // Left wall south of doorway (Z = 3.48..10.52)
    return g;
  }

  void b;
  return null;
}
