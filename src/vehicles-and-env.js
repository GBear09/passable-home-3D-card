import * as THREE from "three";

export const DRIVEWAY_STALLS = Object.freeze({
  inner_charger: { x: -22.9, y: -1.08, z: 14.2, rotY: Math.PI }, // EV9 clears wrap-around mudroom step (z=4.49) & walkway (x=-18.85), ~2.0ft from sidewalk, ~3.06ft from Tacoma
  outer_shed: { x: -32.3, y: -1.08, z: -1.5, rotY: 0 },         // Tacoma ~3.1ft from EV9, ~2.1ft from fence
  front_street: { x: -32.3, y: -1.08, z: 16.2, rotY: 0 },      // optional tandem front spot
});

export const SPAN_CHARGER_PORT = new THREE.Vector3(-21.24, 2.50, 0.65);

export function resolveSeason(mode = "auto", now = new Date()) {
  if (mode && mode !== "auto") return mode;
  const m = now.getMonth(); // 0=Jan..11=Dec
  if (m === 11 || m <= 2) return "winter"; // Dec-Mar
  if (m === 3 || m === 4) return "spring"; // Apr-May
  if (m >= 5 && m <= 8) return "summer";   // Jun-Sep
  return "fall";                           // Oct-Nov
}

export function getDayOfYear(date = new Date()) {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date - start;
  return Math.max(1, Math.min(365, Math.floor(diff / 86400000)));
}

/**
 * Analytical solar position (elevation, azimuth CW from North, sunrise/sunset minutes from midnight).
 * Default latitude: Swanzey/Newburyport NH/MA region (42.8517° N).
 */
export function computeSunPosition(minutesLocal, dayOfYear = 360, latDeg = 42.8517) {
  const lat = THREE.MathUtils.degToRad(latDeg);
  const decl = THREE.MathUtils.degToRad(
    23.44 * Math.sin((2 * Math.PI * (dayOfYear - 81)) / 365)
  );
  // Hour angle: 0 at solar noon (720 min)
  const hourAngle = THREE.MathUtils.degToRad(((minutesLocal - 720) / 60) * 15);

  const sinEl =
    Math.sin(lat) * Math.sin(decl) +
    Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
  const elRad = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const elDeg = THREE.MathUtils.radToDeg(elRad);

  const cosEl = Math.max(0.0001, Math.cos(elRad));
  const cosAz = (Math.sin(decl) - Math.sin(lat) * sinEl) / (Math.cos(lat) * cosEl);
  let azDeg = THREE.MathUtils.radToDeg(Math.acos(Math.max(-1, Math.min(1, cosAz))));
  if (Math.sin(hourAngle) > 0) azDeg = 360 - azDeg;

  const cosHaSet = Math.max(-1, Math.min(1, -Math.tan(lat) * Math.tan(decl)));
  const halfDayMin = (THREE.MathUtils.radToDeg(Math.acos(cosHaSet)) / 15) * 60;
  const sunriseMin = Math.round(720 - halfDayMin);
  const sunsetMin = Math.round(720 + halfDayMin);

  return {
    elevation: elDeg,
    azimuth: azDeg,
    sunriseMin,
    sunsetMin,
  };
}

export function formatMinutes12h(totalMin) {
  const m = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const min = m % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(min).padStart(2, "0")} ${ampm}`;
}

/**
 * Automotive clearcoat material helper: glossy MeshPhysicalMaterial on desktop/phone,
 * lightweight MeshStandardMaterial on RPi4 low quality.
 */
function makeCarPaintMat(hex, roughness, metalness, isLow) {
  if (isLow) {
    return new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
  }
  return new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness,
    metalness,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
}

/**
 * Generates one closed 20-point CCW cross-section loop in (X, Y) viewed from +Z.
 * Smooth rounded shoulders, rocker tuck, tumblehome, and crowned hood/roof!
 */
function makeAutoSection(z, halfW, yBot, yMid, yTop, topHalfW, crown = 0.14, rockerInset = 0.16) {
  const rW = Math.max(0.1, halfW - rockerInset);
  const loY = yBot + (yMid - yBot) * 0.28;
  const upY = yMid + (yTop - yMid) * 0.52;
  const hiW = halfW * 0.94 + topHalfW * 0.06;
  const midUpW = halfW * 0.56 + topHalfW * 0.44;
  const tInnerW = topHalfW * 0.55;
  const right = [
    [0, yBot],
    [rW * 0.58, yBot],
    [rW, yBot + 0.08],
    [halfW * 0.96, loY],
    [halfW, yMid],
    [hiW, yMid + (yTop - yMid) * 0.2],
    [midUpW, upY],
    [topHalfW, yTop],
    [tInnerW, yTop + crown * 0.78],
    [0, yTop + crown],
  ];
  const pts = [];
  for (const p of right) pts.push([p[0], p[1], z]);
  for (let i = right.length - 2; i >= 1; i--) pts.push([-right[i][0], right[i][1], z]);
  return pts;
}

/**
 * Builds an outward-wound smooth lofted BufferGeometry from longitudinal cross-section stations
 * ordered from rear (z_min) to front (z_max). Each station must share the same point count N.
 */
function buildLoftedSurface(stations, mat, { capFront = true, capRear = true, castShadow = true } = {}) {
  const M = stations.length;
  const N = stations[0].length;
  const pos = [];
  const idx = [];

  for (let i = 0; i < M; i++) {
    for (let j = 0; j < N; j++) {
      const p = stations[i][j];
      pos.push(p[0], p[1], p[2]);
    }
  }

  for (let i = 0; i < M - 1; i++) {
    for (let j = 0; j < N; j++) {
      const jn = (j + 1) % N;
      const a = i * N + j;
      const b = (i + 1) * N + j;
      const c = (i + 1) * N + jn;
      const d = i * N + jn;
      // Verified outward-facing CCW winding
      idx.push(a, d, c, a, c, b);
    }
  }

  if (capRear) {
    let cx = 0, cy = 0, cz = 0;
    for (const p of stations[0]) { cx += p[0]; cy += p[1]; cz += p[2]; }
    cx /= N; cy /= N; cz /= N;
    const ci = pos.length / 3;
    pos.push(cx, cy, cz);
    for (let j = 0; j < N; j++) {
      const jn = (j + 1) % N;
      idx.push(ci, jn, j);
    }
  }

  if (capFront) {
    let cx = 0, cy = 0, cz = 0;
    const base = (M - 1) * N;
    for (const p of stations[M - 1]) { cx += p[0]; cy += p[1]; cz += p[2]; }
    cx /= N; cy /= N; cz /= N;
    const ci = pos.length / 3;
    pos.push(cx, cy, cz);
    for (let j = 0; j < N; j++) {
      const jn = (j + 1) % N;
      idx.push(ci, base + j, base + jn);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Helper to offset a greenhouse station loop slightly outward for flush curved wraparound glass.
 */
function offsetGlassStations(stations, offset = 0.035, yInsetTop = 0.2, yInsetBot = 0.16) {
  return stations.map((st) => {
    let minY = Infinity, maxY = -Infinity;
    for (const p of st) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
    const midY = (minY + maxY) * 0.5;
    return st.map((p) => {
      const sx = p[0] === 0 ? 0 : Math.sign(p[0]);
      const t = (p[1] - minY) / Math.max(0.01, maxY - minY);
      const ny = t > 0.7 ? Math.min(p[1], maxY - yInsetTop) : t < 0.25 ? Math.max(p[1], minY + yInsetBot) : p[1];
      const nx = p[0] + sx * offset;
      void midY;
      return [nx, ny, p[2]];
    });
  });
}

/**
 * Detailed wheel with rounded tire shoulder, recessed drum, metallic barrel, hubcap,
 * and model-accurate spoke style ("trd" 6-twin-spoke vs "ev9_gt" 4-spoke geometric aero).
 */
function addDetailedWheel(parent, x, y, z, r, w, tireMat, rimMat, accentMat, style = "trd") {
  const wg = new THREE.Group();
  wg.position.set(x, y, z);
  const outSign = x >= 0 ? 1 : -1;

  // Rounded tire carcass
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w * 0.94, 24), tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  wg.add(tire);

  const shoulderGeo = new THREE.TorusGeometry(r * 0.85, w * 0.18, 8, 24);
  shoulderGeo.rotateY(Math.PI / 2);
  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(shoulderGeo, tireMat);
    sh.position.x = s * (w * 0.36);
    sh.scale.set(0.55, 1, 1);
    wg.add(sh);
  }

  // Recessed dark wheel drum
  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.68, r * 0.68, w + 0.02, 20),
    accentMat
  );
  drum.rotation.z = Math.PI / 2;
  wg.add(drum);

  const faceX = outSign * (w * 0.5);
  if (style === "ev9_gt") {
    // 2026 Kia EV9 GT-Line 21" broad matte-black 4-spoke geometric aero blades + rounded-square cap
    const outerRingGeo = new THREE.TorusGeometry(r * 0.65, r * 0.052, 8, 24);
    outerRingGeo.rotateY(Math.PI / 2);
    const outerRing = new THREE.Mesh(outerRingGeo, rimMat);
    outerRing.position.x = faceX;
    wg.add(outerRing);

    const bladeGeo = new THREE.BoxGeometry(0.08, r * 0.58, r * 0.34);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const blade = new THREE.Mesh(bladeGeo, accentMat);
      blade.position.set(faceX + outSign * 0.015, Math.sin(a) * r * 0.44, Math.cos(a) * r * 0.44);
      blade.rotation.x = -a + Math.PI / 2;
      wg.add(blade);

      // Machined thin accent border per spoke
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.09, r * 0.42, r * 0.07), rimMat);
      trim.position.set(faceX + outSign * 0.02, Math.sin(a) * r * 0.42, Math.cos(a) * r * 0.42);
      trim.rotation.x = -a + Math.PI / 2;
      wg.add(trim);
    }

    const sqRingGeo = new THREE.TorusGeometry(r * 0.25, r * 0.045, 4, 4);
    sqRingGeo.rotateY(Math.PI / 2);
    const sqRing = new THREE.Mesh(sqRingGeo, rimMat);
    sqRing.position.x = faceX + outSign * 0.025;
    wg.add(sqRing);
  } else {
    // 2017 Toyota Tacoma TRD Off-Road 16" machined 6-twin-spoke alloy over black pockets
    const lipGeo = new THREE.TorusGeometry(r * 0.63, r * 0.048, 8, 22);
    lipGeo.rotateY(Math.PI / 2);
    const lip = new THREE.Mesh(lipGeo, rimMat);
    lip.position.x = faceX;
    wg.add(lip);

    const spGeo = new THREE.BoxGeometry(0.075, r * 0.54, r * 0.11);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      for (const d of [-0.07, 0.07]) {
        const aa = a + d;
        const sp = new THREE.Mesh(spGeo, rimMat);
        sp.position.set(faceX + outSign * 0.01, Math.sin(aa) * r * 0.35, Math.cos(aa) * r * 0.35);
        sp.rotation.x = -aa + Math.PI / 2;
        wg.add(sp);
      }
    }
  }

  // Center hubcap
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.14, r * 0.14, 0.1, 12),
    rimMat
  );
  hub.rotation.z = Math.PI / 2;
  hub.position.x = faceX + outSign * 0.025;
  wg.add(hub);

  parent.add(wg);
}

/**
 * Rounded wheel-arch fender flare + dark recessed wheel-well liner.
 */
function addFenderFlare(parent, x, y, z, r, tubeR, flareMat, linerMat, flattenTop = false) {
  const outSign = x >= 0 ? 1 : -1;
  // Dark recessed inner wheel well cylinder
  const liner = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.96, r * 0.96, 0.65, 16), linerMat);
  liner.rotation.z = Math.PI / 2;
  liner.position.set(x - outSign * 0.34, y, z);
  parent.add(liner);

  // Smooth rounded arch flare
  const arcGeo = new THREE.TorusGeometry(r, tubeR, 8, 18, Math.PI);
  arcGeo.rotateY(Math.PI / 2);
  const flare = new THREE.Mesh(arcGeo, flareMat);
  flare.position.set(x + outSign * 0.04, y, z);
  flare.scale.set(0.68, flattenTop ? 0.9 : 1.0, 1.04);
  parent.add(flare);
}

/**
 * Smooth lofted 2026 Kia EV9 GT-Line SUV — Aurora Black Pearl (#0d1015).
 * Photo-matched with satin-silver lower rocker & front bumper skid wings, silver-topped
 * raised roof rails, Star Map L-DRLs, chevron Digital Pattern dots, amber corner markers,
 * 21" geometric black/charcoal wheels, and vertical Y-shaped Star Map taillights.
 * Local forward = +Z (~16.4 ft L x 6.5 ft W x 5.75 ft H).
 */
export function buildKiaEV9(registerDevice, quality = "auto") {
  const isLow = quality === "low";
  const g = new THREE.Group();
  g.name = "vehicle_kia_ev9";

  const bodyMat = makeCarPaintMat(0x0d1015, 0.16, 0.68, isLow);
  const glossBlackMat = makeCarPaintMat(0x080a0d, 0.12, 0.55, isLow);
  const silverTrimMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.28,
    metalness: 0.78,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0e1824,
    roughness: 0.05,
    metalness: 0.76,
    transparent: true,
    opacity: 0.92,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.92 });
  const rimCharcoalMat = new THREE.MeshStandardMaterial({ color: 0x22262d, roughness: 0.36, metalness: 0.65 });
  const rimSilverMat = new THREE.MeshStandardMaterial({ color: 0x9ba5b3, roughness: 0.26, metalness: 0.84 });
  const linerMat = new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.96 });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ee,
    roughness: 0.18,
    metalness: 0.25,
    emissive: new THREE.Color(0xe0f2fe),
    emissiveIntensity: 0,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.18,
    metalness: 0.25,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 0,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    roughness: 0.18,
    metalness: 0.25,
    emissive: new THREE.Color(0xef4444),
    emissiveIntensity: 0,
  });
  const cabinGlowMat = new THREE.MeshStandardMaterial({
    color: 0x111a26,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    roughness: 0.25,
  });
  const portLedMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.22,
  });

  // 1. Smooth 12-station lofted lower SUV body hull (rounded corners, clamshell hood, sculpted shoulders)
  const lowerStations = [
    makeAutoSection(-8.15, 2.55, 1.52, 2.45, 3.22, 2.25, 0.08, 0.22),
    makeAutoSection(-7.55, 3.08, 1.44, 2.52, 3.68, 2.75, 0.10, 0.18),
    makeAutoSection(-6.10, 3.22, 1.40, 2.58, 3.84, 2.94, 0.10, 0.16),
    makeAutoSection(-4.80, 3.24, 1.42, 2.60, 3.86, 2.96, 0.10, 0.16),
    makeAutoSection(-2.50, 3.18, 1.38, 2.55, 3.84, 2.94, 0.10, 0.16),
    makeAutoSection(0.50,  3.18, 1.38, 2.54, 3.82, 2.92, 0.10, 0.16),
    makeAutoSection(3.60,  3.22, 1.40, 2.54, 3.78, 2.90, 0.11, 0.16),
    makeAutoSection(5.20,  3.24, 1.42, 2.52, 3.68, 2.86, 0.14, 0.18),
    makeAutoSection(6.85,  3.12, 1.44, 2.46, 3.46, 2.66, 0.15, 0.20),
    makeAutoSection(7.85,  2.88, 1.48, 2.38, 3.26, 2.44, 0.12, 0.22),
    makeAutoSection(8.22,  2.42, 1.56, 2.28, 3.06, 2.08, 0.08, 0.24),
  ];
  const lowerHull = buildLoftedSurface(lowerStations, bodyMat, { castShadow: !isLow });
  g.add(lowerHull);

  // 2. Smooth 7-station lofted floating-roof greenhouse with strong tumblehome
  const ghStations = [
    makeAutoSection(-7.75, 2.68, 3.66, 4.32, 4.92, 2.12, 0.08, 0.06),
    makeAutoSection(-7.10, 2.90, 3.74, 4.65, 5.44, 2.28, 0.12, 0.05),
    makeAutoSection(-4.50, 2.98, 3.76, 4.72, 5.56, 2.36, 0.14, 0.05),
    makeAutoSection(-1.20, 3.00, 3.76, 4.74, 5.58, 2.38, 0.14, 0.05),
    makeAutoSection(1.55,  2.98, 3.74, 4.72, 5.54, 2.34, 0.12, 0.05),
    makeAutoSection(2.85,  2.94, 3.72, 4.35, 4.76, 2.52, 0.09, 0.05),
    makeAutoSection(3.98,  2.88, 3.70, 3.86, 3.92, 2.64, 0.06, 0.05),
  ];
  const greenhouse = buildLoftedSurface(ghStations, cabinGlowMat, { castShadow: !isLow });
  g.add(greenhouse);

  // Flush curved wraparound glass lofted tightly over greenhouse window belt
  const glassBelt = buildLoftedSurface(
    offsetGlassStations(ghStations.slice(0, 7), 0.032, 0.24, 0.12),
    glassMat,
    { capFront: false, capRear: false, castShadow: false }
  );
  g.add(glassBelt);

  // Gloss-black curved rear roof spoiler + dual panoramic sunroof glass + silver-topped GT-Line bridge roof rails
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(4.58, 0.18, 0.95), glossBlackMat);
  spoiler.position.set(0, 5.56, -7.25);
  spoiler.rotation.x = -0.14;
  const panoF = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.06, 2.55), glassMat);
  panoF.position.set(0, 5.69, -0.3);
  const panoR = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.06, 2.95), glassMat);
  panoR.position.set(0, 5.69, -3.9);
  g.add(spoiler, panoF, panoR);

  for (const sx of [-2.12, 2.12]) {
    // Gloss-black bridge pedestals + bright satin-silver top rail bar (matches uploaded photo!)
    const pedF = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.65), glossBlackMat);
    pedF.position.set(sx, 5.65, 0.85);
    const pedR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.85), glossBlackMat);
    pedR.position.set(sx, 5.65, -6.3);
    const pedM = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.45), glossBlackMat);
    pedM.position.set(sx, 5.64, -2.8);
    const railBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 7.6), silverTrimMat);
    railBar.position.set(sx, 5.79, -2.75);
    // Satin-silver lower door rocker garnish & flush handles
    const rockerSilver = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 7.25), silverTrimMat);
    rockerSilver.position.set(sx > 0 ? 3.08 : -3.08, 1.62, 0.05);
    const hF = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.58), silverTrimMat);
    hF.position.set(sx > 0 ? 3.19 : -3.19, 3.24, 0.85);
    const hR = hF.clone();
    hR.position.z = -2.25;
    // Gloss-black B/C pillars & low-profile side mirror
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.25, 0.28), glossBlackMat);
    bPillar.position.set(sx > 0 ? 2.74 : -2.74, 4.58, 0.2);
    bPillar.rotation.z = sx > 0 ? 0.28 : -0.28;
    const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.22, 0.34), glossBlackMat);
    cPillar.position.set(sx > 0 ? 2.72 : -2.72, 4.58, -3.55);
    cPillar.rotation.z = sx > 0 ? 0.28 : -0.28;
    const mirCap = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), glossBlackMat);
    mirCap.scale.set(1.25, 0.58, 0.82);
    mirCap.position.set(sx > 0 ? 3.45 : -3.45, 3.82, 2.38);
    g.add(pedF, pedR, pedM, railBar, rockerSilver, hF, hR, bPillar, cPillar, mirCap);
  }

  // 3. Signature 2026 GT-Line Digital Tiger Face, Star Map L-DRLs & Chevron Dots
  const browSilver = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.12, 0.12), silverTrimMat);
  browSilver.position.set(0, 3.2, 8.06);
  const kiaBadge = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.06), silverTrimMat);
  kiaBadge.position.set(0, 3.42, 7.62);
  kiaBadge.rotation.x = 0.25;
  const frontIntake = new THREE.Mesh(new THREE.BoxGeometry(4.65, 0.78, 0.24), glossBlackMat);
  frontIntake.position.set(0, 1.84, 8.16);
  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.56, 0.24), glossBlackMat);
  rearDiffuser.position.set(0, 1.72, -8.12);
  const rearSilver = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 0.18), silverTrimMat);
  rearSilver.position.set(0, 1.5, -8.2);
  g.add(browSilver, kiaBadge, frontIntake, rearDiffuser, rearSilver);

  for (const sx of [-1, 1]) {
    // Satin-silver lower front corner skid wings (photo-matched!)
    const skidWing = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.2, 0.26), silverTrimMat);
    skidWing.position.set(sx * 2.02, 1.54, 8.16);
    // Vertical stacked Small Cube LED headlights
    const cubePod = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.88, 0.18), glossBlackMat);
    cubePod.position.set(sx * 2.38, 2.74, 8.14);
    for (const cy of [2.98, 2.74, 2.5]) {
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.09), drlMat);
      cube.position.set(sx * 2.38, cy, 8.23);
      g.add(cube);
    }
    // Star Map L-shaped white LED DRL + amber upper-outer corner marker
    const drlV = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.04, 0.1), drlMat);
    drlV.position.set(sx * 2.66, 2.8, 8.06);
    const drlH = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 0.1), drlMat);
    drlH.position.set(sx * 2.22, 2.28, 8.16);
    const drlTop = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 0.12), drlMat);
    drlTop.position.set(sx * 2.66, 3.16, 7.66);
    drlTop.rotation.y = sx * -0.58;
    const amber = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.38, 0.16), amberMat);
    amber.position.set(sx * 2.74, 2.86, 7.68);
    // Chevron Digital Pattern Lighting dots on closed nose panel
    for (const [dx, dy] of [
      [1.72, 2.98], [1.72, 2.76], [1.72, 2.54],
      [1.48, 2.87], [1.48, 2.65],
      [1.24, 2.76],
    ]) {
      const dot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), drlMat);
      dot.position.set(sx * dx, dy, 8.22);
      g.add(dot);
    }
    // Rear vertical jagged Y-shaped Star Map red LED taillights
    const tlMain = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.88, 0.14), tailMat);
    tlMain.position.set(sx * 2.58, 3.68, -8.02);
    const tlArm = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.14), tailMat);
    tlArm.position.set(sx * 2.15, 3.36, -8.08);
    const tlTop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.14), tailMat);
    tlTop.position.set(sx * 2.42, 4.56, -7.86);
    g.add(skidWing, cubePod, drlV, drlH, drlTop, amber, tlMain, tlArm, tlTop);
  }

  // Passenger-rear illuminated NACS charge port door
  const portLed = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.56), portLedMat);
  portLed.position.set(-3.2, 2.75, -5.05);
  g.add(portLed);

  // 4. Four 21" EV9 GT-Line geometric aero wheels + wheel-well liners + gloss-black arches
  for (const sx of [-2.96, 2.96]) {
    for (const sz of [-5.1, 5.1]) {
      addDetailedWheel(g, sx, 1.28, sz, 1.28, 0.88, tireMat, rimSilverMat, rimCharcoalMat, "ev9_gt");
      addFenderFlare(g, sx + (sx > 0 ? 0.24 : -0.24), 1.38, sz, 1.56, 0.18, glossBlackMat, linerMat, true);
    }
  }

  if (registerDevice) {
    registerDevice(lowerHull, "sensor.ev9_ev_battery_level", "Kia EV9 GT-Line", "vehicle", null, "ev_charger");
    registerDevice(greenhouse, "sensor.ev9_ev_battery_level", "Kia EV9 GT-Line", "vehicle", null, "ev_charger");
  }

  return {
    group: g,
    cabinGlowMat,
    portLedMat,
    drlMat,
    amberMat,
    tailMat,
    chargePortLocal: new THREE.Vector3(-3.24, 2.75, -5.05),
  };
}

/**
 * Smooth lofted 2017 Toyota Tacoma TRD Off-Road Double Cab Short Bed — Magnetic Gray Metallic (#484e57).
 * Photo-matched to uploaded reference & exterior house photos: sculpted curved hood & fenders,
 * tumblehome Double Cab, Predator tubular side steps with 2 drop-down hoops, bright chrome
 * hexagonal grille surround with horizontal mesh & Toyota oval, amber headlight corners,
 * black tri-fold tonneau cover, shark-fin antenna, curved TRD fender flares, and 6-twin-spoke wheels.
 * Local forward = +Z (~17.6 ft L x 6.3 ft W x 5.85 ft H).
 */
export function buildToyotaTacoma(registerDevice, quality = "auto") {
  const isLow = quality === "low";
  const g = new THREE.Group();
  g.name = "vehicle_toyota_tacoma";

  const bodyMat = makeCarPaintMat(0x484e57, 0.24, 0.68, isLow);
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.78, metalness: 0.16 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8dee6, roughness: 0.16, metalness: 0.94 });
  const tonneauMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.84, metalness: 0.1 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x121d2b,
    roughness: 0.06,
    metalness: 0.72,
    transparent: true,
    opacity: 0.9,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.95 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xb2bac5, roughness: 0.26, metalness: 0.84 });
  const rimDarkMat = new THREE.MeshStandardMaterial({ color: 0x22262d, roughness: 0.44, metalness: 0.56 });
  const linerMat = new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.96 });
  const hlMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ee,
    roughness: 0.18,
    metalness: 0.25,
    emissive: new THREE.Color(0xfffbeb),
    emissiveIntensity: 0,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.18,
    metalness: 0.25,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 0,
  });
  const tlMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    roughness: 0.18,
    metalness: 0.25,
    emissive: new THREE.Color(0xef4444),
    emissiveIntensity: 0,
  });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xe8e5dd, roughness: 0.55 });

  // 1. Smooth 12-station lofted lower truck body (curved front bumper/hood, arched fenders, clean bed)
  const lowerStations = [
    makeAutoSection(-8.62, 2.58, 1.62, 2.58, 3.55, 2.42, 0.05, 0.18),
    makeAutoSection(-8.05, 3.00, 1.54, 2.66, 3.68, 2.74, 0.05, 0.16),
    makeAutoSection(-5.25, 3.08, 1.52, 2.70, 3.70, 2.82, 0.04, 0.16),
    makeAutoSection(-2.12, 3.06, 1.52, 2.68, 3.72, 2.82, 0.04, 0.16),
    makeAutoSection(-1.95, 3.06, 1.52, 2.68, 3.78, 2.84, 0.06, 0.16),
    makeAutoSection(1.50,  3.06, 1.52, 2.66, 3.80, 2.84, 0.07, 0.16),
    makeAutoSection(4.25,  3.08, 1.54, 2.66, 3.78, 2.82, 0.12, 0.18),
    makeAutoSection(5.45,  3.10, 1.56, 2.64, 3.70, 2.78, 0.14, 0.18),
    makeAutoSection(7.20,  2.98, 1.56, 2.56, 3.52, 2.58, 0.12, 0.20),
    makeAutoSection(8.20,  2.78, 1.60, 2.46, 3.36, 2.34, 0.09, 0.22),
    makeAutoSection(8.68,  2.28, 1.68, 2.32, 3.16, 1.92, 0.06, 0.22),
  ];
  const lowerHull = buildLoftedSurface(lowerStations, bodyMat, { castShadow: !isLow });
  g.add(lowerHull);

  // Subtle vertical dark cab-to-bed gap seam
  const bedGap = new THREE.Mesh(new THREE.BoxGeometry(6.04, 1.96, 0.1), trimMat);
  bedGap.position.set(0, 2.72, -2.06);
  g.add(bedGap);

  // 2. Smooth 6-station lofted Double Cab greenhouse with realistic tumblehome & crowned roof
  const cabStations = [
    makeAutoSection(-1.95, 2.82, 3.74, 4.65, 5.56, 2.22, 0.12, 0.04),
    makeAutoSection(-1.45, 2.88, 3.76, 4.76, 5.74, 2.24, 0.14, 0.04),
    makeAutoSection(0.65,  2.90, 3.78, 4.78, 5.76, 2.26, 0.14, 0.04),
    makeAutoSection(2.35,  2.86, 3.76, 4.74, 5.70, 2.20, 0.12, 0.04),
    makeAutoSection(3.45,  2.82, 3.76, 4.30, 4.74, 2.40, 0.09, 0.04),
    makeAutoSection(4.28,  2.78, 3.74, 3.84, 3.90, 2.54, 0.05, 0.04),
  ];
  const cab = buildLoftedSurface(cabStations, bodyMat, { castShadow: !isLow });
  g.add(cab);

  // Flush curved wraparound glass over Double Cab
  const glassBelt = buildLoftedSurface(
    offsetGlassStations(cabStations, 0.032, 0.22, 0.16),
    glassMat,
    { capFront: false, capRear: false, castShadow: false }
  );
  g.add(glassBelt);

  // Shark-fin antenna + high-mount 3rd brake light
  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4), trimMat);
  sharkFin.position.set(0, 6.02, -0.95);
  sharkFin.scale.set(0.55, 1, 1.4);
  const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.15, 0.1), tlMat);
  thirdBrake.position.set(0, 5.52, -1.96);
  g.add(sharkFin, thirdBrake);

  // Side B-pillar, aerodynamic body-colored mirrors, handles, badges & Predator side steps!
  for (const sx of [-1, 1]) {
    const outX = sx > 0 ? 1 : -1;
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.42, 0.3), trimMat);
    bPillar.position.set(outX * 2.66, 4.72, 0.48);
    bPillar.rotation.z = outX * 0.26;
    const mirStalk = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.22), trimMat);
    mirStalk.position.set(outX * 2.98, 4.02, 2.42);
    const mirCap = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), bodyMat);
    mirCap.scale.set(1.22, 0.65, 0.72);
    mirCap.position.set(outX * 3.32, 4.12, 2.34);
    const hF = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.52), trimMat);
    hF.position.set(outX * 3.06, 3.32, 1.05);
    const hR = hF.clone();
    hR.position.z = -1.1;
    // Chrome TACOMA door badge strip
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.95), chromeMat);
    badge.position.set(outX * 3.08, 2.38, 1.48);
    // Predator tubular running board + 2 drop-down step hoops per side (exact match to photo!)
    const railTube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 6.2, 10), trimMat);
    railTube.rotation.x = Math.PI / 2;
    railTube.position.set(outX * 2.98, 1.38, 0.55);
    for (const sz of [1.85, -0.55]) {
      const hoop = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 1.15), trimMat);
      hoop.position.set(outX * 3.08, 1.18, sz);
      g.add(hoop);
    }
    g.add(bPillar, mirStalk, mirCap, hF, hR, badge, railTube);
  }

  // 3. Matte-black tri-fold hard tonneau cover over pickup bed
  const bedCover = new THREE.Mesh(new THREE.BoxGeometry(5.52, 0.2, 6.18), tonneauMat);
  bedCover.position.set(0, 3.74, -5.36);
  const bedSeam1 = new THREE.Mesh(new THREE.BoxGeometry(5.56, 0.08, 0.12), trimMat);
  bedSeam1.position.set(0, 3.85, -3.5);
  const bedSeam2 = bedSeam1.clone();
  bedSeam2.position.z = -5.5;
  g.add(bedCover, bedSeam1, bedSeam2);

  // 4. 2017 TRD Off-Road Front Fascia (chrome hexagonal grille, horizontal mesh, Toyota oval, fog lights)
  const grilleBezel = new THREE.Mesh(new THREE.BoxGeometry(3.72, 1.18, 0.2), chromeMat);
  grilleBezel.position.set(0, 2.76, 8.62);
  const grilleInner = new THREE.Mesh(new THREE.BoxGeometry(3.36, 0.9, 0.22), trimMat);
  grilleInner.position.set(0, 2.76, 8.65);
  for (const gy of [2.52, 2.76, 3.0]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(3.32, 0.08, 0.24), chromeMat);
    bar.position.set(0, gy, 8.66);
    g.add(bar);
  }
  const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 12), chromeMat);
  emblem.rotation.x = Math.PI / 2;
  emblem.scale.set(1.35, 1, 0.92);
  emblem.position.set(0, 2.76, 8.79);

  // Sculpted black front chin valance + front plate + matte-black rear step bumper
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(5.58, 0.46, 0.48), trimMat);
  bumperF.position.set(0, 1.62, 8.58);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.48, 0.08), plateMat);
  plate.position.set(0, 2.02, 8.78);
  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(5.78, 0.56, 0.56), trimMat);
  bumperR.position.set(0, 1.62, -8.6);
  const tailgateHandle = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.22, 0.12), trimMat);
  tailgateHandle.position.set(0, 3.08, -8.68);
  g.add(grilleBezel, grilleInner, emblem, bumperF, plate, bumperR, tailgateHandle);

  // Swept-back projector headlights + amber corner markers + fog lights + wraparound taillights
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.38, 0.2), hlMat);
    hl.position.set(sx * 2.12, 2.94, 8.42);
    hl.rotation.y = sx * -0.32;
    const amber = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.14), amberMat);
    amber.position.set(sx * 2.46, 2.94, 8.18);
    amber.rotation.y = sx * -0.62;
    const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 10), hlMat);
    fog.rotation.x = Math.PI / 2;
    fog.position.set(sx * 2.26, 1.98, 8.62);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.06, 0.18), tlMat);
    tl.position.set(sx * 2.74, 2.86, -8.56);
    g.add(hl, amber, fog, tl);
  }

  // 5. Four chunky A/T wheels with 6-twin-spoke TRD faces + wheel-well liners + curved matte-black flares
  for (const sx of [-2.9, 2.9]) {
    for (const sz of [-5.25, 5.45]) {
      addDetailedWheel(g, sx, 1.34, sz, 1.34, 0.94, tireMat, rimMat, rimDarkMat, "trd");
      addFenderFlare(g, sx + (sx > 0 ? 0.2 : -0.2), 1.48, sz, 1.62, 0.22, trimMat, linerMat, false);
    }
  }

  if (registerDevice) {
    registerDevice(lowerHull, "camera.driveway", "Toyota Tacoma TRD (Driveway)", "camera", null, "camera.driveway");
    registerDevice(cab, "camera.driveway", "Toyota Tacoma TRD (Driveway)", "camera", null, "camera.driveway");
  }

  return { group: g };
}

/**
 * 3D SPAN Drive J1772 connector plug & curved pistol-grip handle matching reference photo.
 * Origin (0,0,0) is the charge-port / holster mouth, extending outward along -X.
 */
export function buildSpanDrivePlugMesh({ includeOpenFlap = false } = {}) {
  const g = new THREE.Group();
  g.name = "span_drive_plug_handle";

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d22,
    roughness: 0.44,
    metalness: 0.18,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f37,
    roughness: 0.56,
    metalness: 0.12,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    roughness: 0.78,
    metalness: 0.05,
  });

  // J1772 nose / insertion collar (recessed 0.04 ft into port face for zero gap)
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.115, 0.125, 0.24, 14),
    bodyMat
  );
  collar.rotation.z = Math.PI / 2;
  collar.position.set(-0.08, 0, 0);
  collar.castShadow = true;
  g.add(collar);

  // Curved pistol-grip handle protruding ~1.05 ft from vehicle / holster
  const handleCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.12, 0.00, 0),
      new THREE.Vector3(-0.42, -0.02, 0),
      new THREE.Vector3(-0.72, -0.14, 0),
      new THREE.Vector3(-0.92, -0.44, 0),
      new THREE.Vector3(-1.02, -0.74, 0),
    ],
    false,
    "centripetal",
    0.5
  );
  const handleGeo = new THREE.TubeGeometry(handleCurve, 18, 0.115, 10, false);
  const handle = new THREE.Mesh(handleGeo, bodyMat);
  handle.scale.set(1, 1, 0.80);
  handle.castShadow = true;
  handle.receiveShadow = true;
  g.add(handle);

  // Inner ergonomic grip accent / palm swell along underside
  const gripCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.18, -0.03, 0),
      new THREE.Vector3(-0.44, -0.05, 0),
      new THREE.Vector3(-0.71, -0.17, 0),
      new THREE.Vector3(-0.90, -0.47, 0),
      new THREE.Vector3(-0.99, -0.75, 0),
    ],
    false,
    "centripetal",
    0.5
  );
  const gripMesh = new THREE.Mesh(
    new THREE.TubeGeometry(gripCurve, 16, 0.095, 8, false),
    gripMat
  );
  gripMesh.scale.set(1, 1, 0.72);
  g.add(gripMesh);

  // Upper thumb-latch lever / release button
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.075, 0.10), gripMat);
  latch.position.set(-0.44, 0.125, 0);
  latch.rotation.z = -0.12;
  g.add(latch);

  const latchTab = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.05, 0.08), gripMat);
  latchTab.position.set(-0.28, 0.115, 0);
  latchTab.rotation.z = -0.08;
  g.add(latchTab);

  // Ribbed strain-relief boot tapering downward to cable exit
  const boot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.092, 0.068, 0.26, 12),
    bootMat
  );
  boot.position.set(-1.05, -0.85, 0);
  boot.rotation.z = -0.26;
  boot.castShadow = true;
  g.add(boot);

  const ribRadii = [0.088, 0.081, 0.074];
  const ribOffsets = [0.065, 0.0, -0.065];
  for (let i = 0; i < ribRadii.length; i++) {
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(ribRadii[i], 0.014, 6, 12),
      bootMat
    );
    rib.position.set(
      -1.05 + Math.sin(0.26) * ribOffsets[i],
      -0.85 + Math.cos(0.26) * ribOffsets[i],
      0
    );
    rib.rotation.x = Math.PI / 2;
    rib.rotation.y = 0.26;
    g.add(rib);
  }

  // Optional open EV9 charge port door flap hinged above the port
  if (includeOpenFlap) {
    const flapMat = new THREE.MeshStandardMaterial({
      color: 0x0d1015,
      roughness: 0.2,
      metalness: 0.55,
    });
    const flap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.56), flapMat);
    flap.position.set(-0.22, 0.25, 0);
    flap.rotation.z = -0.18;
    flap.castShadow = true;
    g.add(flap);
  }

  return {
    group: g,
    cableExitLocal: new THREE.Vector3(-1.08, -0.96, 0),
  };
}

/**
 * 3D live charging cable connecting SPAN Drive EV Charger to EV9 charge port
 * via a wide driveway route around the rear-passenger corner (zero car/stair clipping),
 * with a protruding SPAN Drive J1772 plug handle and traveling cyan energy pulses.
 */
export function buildEVChargingCable(parent) {
  const cableGroup = new THREE.Group();
  cableGroup.visible = false;
  // Dedicated material ONLY for the lazily created tubeMesh (never shared with build-time meshes)
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x16191e,
    roughness: 0.68,
    metalness: 0.12,
  });
  const pulseMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.95,
  });

  const plug = buildSpanDrivePlugMesh({ includeOpenFlap: true });
  cableGroup.add(plug.group);

  const pulseNodes = [];
  const pulseGeo = new THREE.SphereGeometry(0.15, 8, 8);
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(pulseGeo, pulseMat);
    m.visible = false;
    cableGroup.add(m);
    pulseNodes.push(m);
  }

  const rotMat = new THREE.Matrix4();
  let tubeMesh = null;
  let curve = null;
  let lastTargetKey = "";

  const rebuild = (endWorldPos, ev9MatrixWorld) => {
    plug.group.position.copy(endWorldPos);
    if (ev9MatrixWorld) {
      rotMat.extractRotation(ev9MatrixWorld);
      plug.group.quaternion.setFromRotationMatrix(rotMat);
    } else {
      plug.group.quaternion.identity();
    }
    plug.group.updateMatrixWorld(true);

    const toWorld = (lx, ly, lz) => {
      if (ev9MatrixWorld) {
        return new THREE.Vector3(lx, ly, lz).applyMatrix4(ev9MatrixWorld);
      }
      return new THREE.Vector3(
        endWorldPos.x + (lx + 3.24),
        endWorldPos.y + (ly - 2.75),
        endWorldPos.z + (lz + 5.05)
      );
    };

    const p3 = toWorld(-4.25, 0.16, -9.20);
    const key = `${endWorldPos.x.toFixed(2)},${endWorldPos.y.toFixed(2)},${endWorldPos.z.toFixed(2)}|${p3.x.toFixed(2)},${p3.z.toFixed(2)}`;
    if (key === lastTargetKey && tubeMesh) return;
    lastTargetKey = key;

    if (tubeMesh) {
      cableGroup.remove(tubeMesh);
      tubeMesh.geometry.dispose();
    }

    const bootWorld = plug.cableExitLocal.clone().applyMatrix4(plug.group.matrixWorld);

    const p0 = SPAN_CHARGER_PORT.clone();
    const p1 = new THREE.Vector3(-21.55, 0.75, 1.05);
    const p1b = p3.z < 1.5
      ? new THREE.Vector3(-22.35, -0.70, -0.10)
      : new THREE.Vector3(-22.25, -0.70, 1.75);
    const p2 = p3.z < 1.5
      ? new THREE.Vector3(-24.5, -0.92, -1.5)
      : new THREE.Vector3(-23.45, -0.92, 2.75);
    const p4 = toWorld(-4.70, 0.16, -6.90);
    const p5 = toWorld(-4.72, 0.16, -4.30);
    const p6 = toWorld(-4.48, 0.85, -4.62);
    const p7 = bootWorld;

    curve = new THREE.CatmullRomCurve3(
      [p0, p1, p1b, p2, p3, p4, p5, p6, p7],
      false,
      "centripetal",
      0.5
    );
    tubeMesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 56, 0.082, 8, false),
      cableMat
    );
    tubeMesh.castShadow = true;
    tubeMesh.receiveShadow = true;
    cableGroup.add(tubeMesh);
  };

  parent.add(cableGroup);

  return {
    group: cableGroup,
    update(visible, charging, endWorldPos, timeSec, ev9MatrixWorld = null) {
      cableGroup.visible = Boolean(visible);
      if (!visible) return;
      rebuild(endWorldPos, ev9MatrixWorld);
      if (!curve) return;
      for (let i = 0; i < pulseNodes.length; i++) {
        const node = pulseNodes[i];
        if (!charging) {
          node.visible = false;
          continue;
        }
        node.visible = true;
        const u = ((timeSec * 0.45) + i / pulseNodes.length) % 1;
        curve.getPointAt(u, node.position);
      }
    },
  };
}

function makeCardinalSprite(text, colorHex = "#334155", bgHex = "rgba(255,255,255,0.92)") {
  const cv = document.createElement("canvas");
  cv.width = 64;
  cv.height = 64;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = colorHex;
  ctx.font = "bold 30px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 32, 33);
  const tex = new THREE.CanvasTexture(cv);
  if ("SRGBColorSpace" in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(6.4, 6.4, 1);
  return sp;
}

function makeTimePillSprite(text) {
  const cv = document.createElement("canvas");
  cv.width = 160;
  cv.height = 48;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
  ctx.beginPath();
  ctx.roundRect(4, 4, 152, 40, 20);
  ctx.fill();
  ctx.fillStyle = "#fde68a";
  ctx.font = "600 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 80, 25);
  const tex = new THREE.CanvasTexture(cv);
  if ("SRGBColorSpace" in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(11.5, 3.4, 1);
  return sp;
}

/**
 * Ground compass ring + Cardinal N/E/S/W badges + daytime sun-path sky arc with live sun orb.
 */
export function buildCompassAndSunArc(parent, compassHeading = 230, latDeg = 42.8517) {
  const center = new THREE.Vector3(2, -1.06, -6);
  const R = 58;
  const group = new THREE.Group();
  group.name = "compass_and_sun_arc";

  const bearingToXZ = (bearingDeg, radius = R) => {
    const delta = THREE.MathUtils.degToRad(bearingDeg - compassHeading);
    return [
      center.x - radius * Math.sin(delta),
      center.z + radius * Math.cos(delta),
    ];
  };

  // Thin architectural ground compass ring
  const ringGeo = new THREE.RingGeometry(R - 0.38, R + 0.38, 72);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.position.set(center.x, center.y, center.z);
  group.add(ringMesh);

  // 16 subtle compass tick marks
  const tickPts = [];
  for (let i = 0; i < 16; i++) {
    const b = i * 22.5;
    const isCard = i % 4 === 0;
    const [x0, z0] = bearingToXZ(b, isCard ? R - 3.6 : R - 1.8);
    const [x1, z1] = bearingToXZ(b, R + 0.6);
    tickPts.push(new THREE.Vector3(x0, center.y + 0.05, z0));
    tickPts.push(new THREE.Vector3(x1, center.y + 0.05, z1));
  }
  const tickGeo = new THREE.BufferGeometry().setFromPoints(tickPts);
  group.add(
    new THREE.LineSegments(
      tickGeo,
      new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.55 })
    )
  );

  // North arrow triangle indicator inside ring
  const [nx, nz] = bearingToXZ(0, R - 5.2);
  const nSp = makeCardinalSprite("N", "#ef4444", "rgba(255,255,255,0.96)");
  const [nxL, nzL] = bearingToXZ(0, R + 4.4);
  nSp.position.set(nxL, center.y + 1.8, nzL);
  const eSp = makeCardinalSprite("E", "#334155");
  const [exL, ezL] = bearingToXZ(90, R + 4.4);
  eSp.position.set(exL, center.y + 1.8, ezL);
  const sSp = makeCardinalSprite("S", "#334155");
  const [sxL, szL] = bearingToXZ(180, R + 4.4);
  sSp.position.set(sxL, center.y + 1.8, szL);
  const wSp = makeCardinalSprite("W", "#334155");
  const [wxL, wzL] = bearingToXZ(270, R + 4.4);
  wSp.position.set(wxL, center.y + 1.8, wzL);
  group.add(nSp, eSp, sSp, wSp);

  // Small red North pointer dot on ring
  const nDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  nDot.position.set(nx, center.y + 0.35, nz);
  group.add(nDot);

  // Dynamic sun arc sub-group
  const arcGroup = new THREE.Group();
  group.add(arcGroup);

  const sunOrb = new THREE.Mesh(
    new THREE.SphereGeometry(2.3, 14, 14),
    new THREE.MeshBasicMaterial({ color: 0xfde047 })
  );
  const sunGlowCv = document.createElement("canvas");
  sunGlowCv.width = 64;
  sunGlowCv.height = 64;
  const gctx = sunGlowCv.getContext("2d");
  const grad = gctx.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, "rgba(253,224,71,0.95)");
  grad.addColorStop(0.5, "rgba(251,191,36,0.35)");
  grad.addColorStop(1, "rgba(251,191,36,0)");
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, 64, 64);
  const sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(sunGlowCv),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  sunGlow.scale.set(11, 11, 1);
  sunOrb.add(sunGlow);
  sunOrb.visible = false;
  group.add(sunOrb);

  let builtDay = -1;
  let arcVisible = true;

  const toArcPoint = (azDeg, elDeg) => {
    const elRad = THREE.MathUtils.degToRad(Math.max(0, elDeg));
    const horiz = R * Math.cos(elRad);
    const [ax, az] = bearingToXZ(azDeg, horiz);
    const ay = center.y + 0.6 + R * Math.sin(elRad);
    return new THREE.Vector3(ax, ay, az);
  };

  const rebuildArc = (dayOfYear) => {
    builtDay = dayOfYear;
    while (arcGroup.children.length) {
      const ch = arcGroup.children.pop();
      ch.geometry?.dispose?.();
      if (ch.material?.map) ch.material.map.dispose();
      ch.material?.dispose?.();
    }
    const sampleInfo = computeSunPosition(720, dayOfYear, latDeg);
    const pts = [];
    for (let m = sampleInfo.sunriseMin; m <= sampleInfo.sunsetMin; m += 15) {
      const sp = computeSunPosition(m, dayOfYear, latDeg);
      if (sp.elevation >= 0) pts.push(toArcPoint(sp.azimuth, sp.elevation));
    }
    if (pts.length > 2) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      arcGroup.add(
        new THREE.Line(
          lineGeo,
          new THREE.LineBasicMaterial({
            color: 0xf59e0b,
            transparent: true,
            opacity: 0.72,
          })
        )
      );
      // Hourly dots
      const beadGeo = new THREE.SphereGeometry(0.58, 8, 8);
      const beadMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      for (let h = Math.ceil(sampleInfo.sunriseMin / 60); h <= Math.floor(sampleInfo.sunsetMin / 60); h++) {
        const sp = computeSunPosition(h * 60, dayOfYear, latDeg);
        if (sp.elevation > 1) {
          const bead = new THREE.Mesh(beadGeo, beadMat);
          bead.position.copy(toArcPoint(sp.azimuth, sp.elevation));
          arcGroup.add(bead);
        }
      }
      // Sunrise / Sunset pill labels
      const riseSp = computeSunPosition(sampleInfo.sunriseMin, dayOfYear, latDeg);
      const riseLbl = makeTimePillSprite(`↑ ${formatMinutes12h(sampleInfo.sunriseMin)}`);
      const rp = toArcPoint(riseSp.azimuth, 0);
      riseLbl.position.set(rp.x, rp.y + 4.2, rp.z);
      const setSp = computeSunPosition(sampleInfo.sunsetMin, dayOfYear, latDeg);
      const setLbl = makeTimePillSprite(`↓ ${formatMinutes12h(sampleInfo.sunsetMin)}`);
      const sp2 = toArcPoint(setSp.azimuth, 0);
      setLbl.position.set(sp2.x, sp2.y + 4.2, sp2.z);
      arcGroup.add(riseLbl, setLbl);
    }
  };

  parent.add(group);

  return {
    group,
    arcGroup,
    sunOrb,
    update(azDeg, elDeg, dayOfYear, showArc = true, showRing = true) {
      arcVisible = showArc;
      group.visible = Boolean(showRing);
      arcGroup.visible = Boolean(showRing && arcVisible);
      if (dayOfYear !== builtDay) rebuildArc(dayOfYear);
      if (showRing && showArc && elDeg > -1) {
        sunOrb.visible = true;
        sunOrb.position.copy(toArcPoint(azDeg, Math.max(0, elDeg)));
      } else {
        sunOrb.visible = false;
      }
    },
  };
}

/**
 * Translucent 3D camera Field-of-View cones that pulse red/amber on Frigate motion/occupancy.
 */
/**
 * Ground-projected 3D camera Field-of-View prisms calibrated from live camera feeds & photos.
 * Highlights & pulses red on Frigate motion/occupancy detection.
 */
export function buildCameraFovCones(parent, quality = "auto") {
  const defs = [
    {
      entity_id: "camera.front_porch",
      origin: [-6.2, 4.6, 16.45],
      groundQuad: [
        [-12.2, -1.05, 19.0],
        [-3.4, -1.05, 19.0],
        [6.2, -1.05, 30.8],
        [-20.2, -1.05, 30.8],
      ],
      motionEntities: [],
    },
    {
      entity_id: "camera.driveway",
      origin: [-15.0, 8.3, 12.1],
      groundQuad: [
        [-17.2, -1.0, 18.2],
        [-17.2, -1.0, 1.8],
        [-37.2, -1.0, -11.5],
        [-37.3, -1.0, 22.8],
      ],
      motionEntities: [
        "binary_sensor.driveway_person_occupancy",
        "binary_sensor.driveway_car_occupancy",
        "binary_sensor.driveway_dog_occupancy",
        "binary_sensor.driveway_motion",
        "binary_sensor.driveway_camera_floodlight_person",
        "binary_sensor.driveway_camera_floodlight_vehicle",
      ],
    },
    {
      entity_id: "camera.backyard",
      origin: [22.7, 8.2, -3.5],
      groundQuad: [
        [22.8, -7.8, -17.5],
        [24.5, -3.4, 3.2],
        [46.0, -5.2, 4.5],
        [44.8, -10.2, -34.0],
      ],
      motionEntities: [
        "binary_sensor.backyard_person_occupancy",
        "binary_sensor.backyard_dog_occupancy",
        "binary_sensor.backyard_motion",
        "binary_sensor.backyard_camera_floodlight_person",
      ],
    },
  ];

  const cones = [];
  for (const def of defs) {
    const o = new THREE.Vector3(...def.origin);
    const [c1, c2, c3, c4] = def.groundQuad.map((p) => new THREE.Vector3(...p));

    // Ground footprint polygon (hugged slightly above terrain with polygonOffset)
    const groundVerts = new Float32Array([
      c1.x, c1.y + 0.14, c1.z, c2.x, c2.y + 0.14, c2.z, c3.x, c3.y + 0.14, c3.z,
      c1.x, c1.y + 0.14, c1.z, c3.x, c3.y + 0.14, c3.z, c4.x, c4.y + 0.14, c4.z,
    ]);
    const groundGeo = new THREE.BufferGeometry();
    groundGeo.setAttribute("position", new THREE.BufferAttribute(groundVerts, 3));
    groundGeo.computeVertexNormals();
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const groundMesh = new THREE.Mesh(groundGeo, fillMat);

    // Faint prism side faces connecting camera lens to ground perimeter
    const sideVerts = new Float32Array([
      o.x, o.y, o.z, c1.x, c1.y + 0.14, c1.z, c2.x, c2.y + 0.14, c2.z,
      o.x, o.y, o.z, c2.x, c2.y + 0.14, c2.z, c3.x, c3.y + 0.14, c3.z,
      o.x, o.y, o.z, c3.x, c3.y + 0.14, c3.z, c4.x, c4.y + 0.14, c4.z,
      o.x, o.y, o.z, c4.x, c4.y + 0.14, c4.z, c1.x, c1.y + 0.14, c1.z,
    ]);
    const sideGeo = new THREE.BufferGeometry();
    sideGeo.setAttribute("position", new THREE.BufferAttribute(sideVerts, 3));
    sideGeo.computeVertexNormals();
    const sideMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.035,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sideMesh = new THREE.Mesh(sideGeo, sideMat);

    // Crisp sight-line rays + ground perimeter wireframe
    const g1 = c1.clone().add(new THREE.Vector3(0, 0.14, 0));
    const g2 = c2.clone().add(new THREE.Vector3(0, 0.14, 0));
    const g3 = c3.clone().add(new THREE.Vector3(0, 0.14, 0));
    const g4 = c4.clone().add(new THREE.Vector3(0, 0.14, 0));
    const edgeGeo = new THREE.BufferGeometry().setFromPoints([
      o, g1, o, g2, o, g3, o, g4,
      g1, g2, g2, g3, g3, g4, g4, g1,
    ]);
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
    });
    const edgeMesh = new THREE.LineSegments(edgeGeo, edgeMat);

    const fg = new THREE.Group();
    fg.add(groundMesh, sideMesh, edgeMesh);
    fg.visible = quality !== "low";
    parent.add(fg);
    cones.push({ def, group: fg, fillMat, sideMat, edgeMat, alert: false });
  }

  return {
    cones,
    getTrackedEntities() {
      const ids = [];
      for (const c of cones) ids.push(...c.def.motionEntities);
      return ids;
    },
    update(states, showFov = true, isLow = false, nowSec = 0) {
      let anyAlert = false;
      for (const c of cones) {
        const alert = c.def.motionEntities.some((eid) => states?.[eid]?.state === "on");
        c.alert = alert;
        if (alert) anyAlert = true;
        c.group.visible = Boolean(showFov && (!isLow || alert));
        if (!c.group.visible) continue;
        if (alert) {
          const pulse = 0.5 + 0.5 * Math.sin(nowSec * 5.2);
          c.fillMat.color.setHex(0xef4444);
          c.fillMat.opacity = 0.24 + pulse * 0.14;
          c.sideMat.color.setHex(0xef4444);
          c.sideMat.opacity = 0.10 + pulse * 0.08;
          c.edgeMat.color.setHex(0xf87171);
          c.edgeMat.opacity = 0.68 + pulse * 0.27;
        } else {
          c.fillMat.color.setHex(0x0ea5e9);
          c.fillMat.opacity = 0.11;
          c.sideMat.color.setHex(0x0ea5e9);
          c.sideMat.opacity = 0.035;
          c.edgeMat.color.setHex(0x38bdf8);
          c.edgeMat.opacity = 0.34;
        }
      }
      return anyAlert;
    },
  };
}

function makePolylineSampler(points) {
  const vecs = points.map((p) => (p.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2])));
  const segLens = [];
  let totalLen = 0;
  for (let i = 0; i < vecs.length - 1; i++) {
    const l = vecs[i].distanceTo(vecs[i + 1]);
    segLens.push(l);
    totalLen += l;
  }
  return {
    totalLen,
    sample(u, out) {
      if (vecs.length === 0) return out;
      if (vecs.length === 1 || totalLen <= 1e-5) return out.copy(vecs[0]);
      let d = Math.max(0, Math.min(1, u)) * totalLen;
      for (let i = 0; i < segLens.length; i++) {
        const sl = segLens[i];
        if (d <= sl || i === segLens.length - 1) {
          const t = sl > 1e-5 ? d / sl : 0;
          return out.lerpVectors(vecs[i], vecs[i + 1], t);
        }
        d -= sl;
      }
      return out.copy(vecs[vecs.length - 1]);
    },
  };
}

function buildConduitPipe(points, radius, mat, parent) {
  const UP = new THREE.Vector3(0, 1, 0);
  const vecs = points.map((p) => (p.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2])));
  const elbowGeo = new THREE.SphereGeometry(radius * 1.15, 8, 8);
  const dir = new THREE.Vector3();
  for (let i = 0; i < vecs.length - 1; i++) {
    const a = vecs[i];
    const b = vecs[i + 1];
    dir.subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) continue;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 8), mat);
    seg.position.copy(a).addScaledVector(dir, 0.5);
    seg.quaternion.setFromUnitVectors(UP, dir.normalize());
    parent.add(seg);
    if (i > 0) {
      const elbow = new THREE.Mesh(elbowGeo, mat);
      elbow.position.copy(a);
      parent.add(elbow);
    }
  }
}

function buildFlowPulses(count, coreRadius, colorHex, glowTex, haloScale, parent) {
  const coreGeo = new THREE.SphereGeometry(coreRadius, 8, 8);
  const coreMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloMat = glowTex
    ? new THREE.SpriteMaterial({
        map: glowTex,
        color: colorHex,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    : null;
  const cores = [];
  const halos = [];
  for (let i = 0; i < count; i++) {
    const c = new THREE.Mesh(coreGeo, coreMat);
    c.visible = false;
    parent.add(c);
    cores.push(c);
    if (haloMat) {
      const h = new THREE.Sprite(haloMat);
      h.scale.set(haloScale, haloScale, 1);
      h.visible = false;
      h.renderOrder = 6;
      parent.add(h);
      halos.push(h);
    }
  }
  return {
    setVisible(v) {
      for (let i = 0; i < cores.length; i++) {
        cores[i].visible = v;
        if (halos[i]) halos[i].visible = v;
      }
    },
    setColor(hex) {
      coreMat.color.setHex(hex);
      if (haloMat) haloMat.color.setHex(hex);
    },
    setOpacity(coreOp, haloOp) {
      coreMat.opacity = coreOp;
      if (haloMat) haloMat.opacity = haloOp;
    },
    setPos(i, vec, visible = true) {
      cores[i].position.copy(vec);
      cores[i].visible = visible;
      if (halos[i]) {
        halos[i].position.copy(vec);
        halos[i].visible = visible;
      }
    },
  };
}

/**
 * Photo-accurate exterior energy hardware & animated conduit flows:
 *  - Repositioned Powerwall 3 (z = -3.30) live SoC-height LED bar + Storm Watch aura/badge (no faceplate sweep)
 *  - Eaton disconnect switch box + Battery <-> House conduit flow (orange line in photo)
 *  - Solar DC conduit run from roof panels under soffits/rakes to Powerwall 3 (green line in photo)
 *  - Tesla Backup Gateway + Utility Electric Meter + Grid service mast flow (blue box & yellow line in photo)
 */
export function buildPowerwallAndEnergyFlow(
  parent,
  {
    glowTex = null,
    quality = "auto",
    conduitMat = null,
    darkMetalMat = null,
    powerwallMat = null,
    glassMat = null,
  } = {}
) {
  const isLow = quality === "low";
  const group = new THREE.Group();
  parent.add(group);

  const cMat =
    conduitMat ||
    new THREE.MeshStandardMaterial({ color: 0x8c959f, roughness: 0.42, metalness: 0.65 });
  const dMat =
    darkMetalMat ||
    new THREE.MeshStandardMaterial({ color: 0x1f242c, roughness: 0.45, metalness: 0.55 });
  const gwMat =
    powerwallMat ||
    new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.34, metalness: 0.12 });
  const gMat =
    glassMat ||
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.45,
      roughness: 0.15,
      metalness: 0.25,
    });

  // ── A. Powerwall 3 (z = -3.30) SoC-Height Side LED Bar & Storm Watch ──
  const PW_Z = -3.30;
  const LED_Z = PW_Z + 1.06; // -2.24 (front-right edge of Powerwall facing -X)
  const LED_BOTTOM_Y = 0.85;
  const LED_MAX_H = 2.8;

  const ledTrack = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 2.84, 0.06),
    new THREE.MeshBasicMaterial({ color: 0x1e293b })
  );
  ledTrack.position.set(-21.465, 2.25, LED_Z);

  const ledBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.068, 1.0, 0.068),
    new THREE.MeshBasicMaterial({ color: 0x22c55e })
  );
  ledBar.position.set(-21.472, 2.25, LED_Z);

  const ledShimmer = new THREE.Mesh(
    new THREE.BoxGeometry(0.095, 0.34, 0.095),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  ledShimmer.position.set(-21.482, 2.25, LED_Z);
  ledShimmer.visible = false;

  let ledGlow = null;
  if (glowTex) {
    ledGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0x22c55e,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ledGlow.position.set(-21.56, 2.25, LED_Z);
    ledGlow.scale.set(1.5, 2.8, 1);
    group.add(ledGlow);
  }
  group.add(ledTrack, ledBar, ledShimmer);

  // Storm Watch electric-blue/indigo backlight aura on mudroom siding behind repositioned Powerwall
  const auraCv = document.createElement("canvas");
  auraCv.width = 128;
  auraCv.height = 192;
  const aCtx = auraCv.getContext("2d");
  aCtx.save();
  aCtx.translate(64, 96);
  aCtx.scale(1.0, 1.45);
  const aGrad = aCtx.createRadialGradient(0, 0, 12, 0, 0, 62);
  aGrad.addColorStop(0.0, "rgba(56, 189, 248, 0.95)");
  aGrad.addColorStop(0.45, "rgba(56, 189, 248, 0.65)");
  aGrad.addColorStop(0.72, "rgba(99, 102, 241, 0.36)");
  aGrad.addColorStop(1.0, "rgba(99, 102, 241, 0.0)");
  aCtx.fillStyle = aGrad;
  aCtx.beginPath();
  aCtx.arc(0, 0, 62, 0, Math.PI * 2);
  aCtx.fill();
  aCtx.restore();

  const auraTex = new THREE.CanvasTexture(auraCv);
  const outageAuraCv = document.createElement("canvas");
  outageAuraCv.width = 128;
  outageAuraCv.height = 192;
  const oaCtx = outageAuraCv.getContext("2d");
  oaCtx.save();
  oaCtx.translate(64, 96);
  oaCtx.scale(1.0, 1.45);
  const oaGrad = oaCtx.createRadialGradient(0, 0, 12, 0, 0, 62);
  oaGrad.addColorStop(0.0, "rgba(239, 68, 68, 0.95)");
  oaGrad.addColorStop(0.45, "rgba(239, 68, 68, 0.65)");
  oaGrad.addColorStop(0.72, "rgba(249, 115, 22, 0.36)");
  oaGrad.addColorStop(1.0, "rgba(249, 115, 22, 0.0)");
  oaCtx.fillStyle = oaGrad;
  oaCtx.beginPath();
  oaCtx.arc(0, 0, 62, 0, Math.PI * 2);
  oaCtx.fill();
  oaCtx.restore();
  const outageAuraTex = new THREE.CanvasTexture(outageAuraCv);

  const stormAura = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 6.2),
    new THREE.MeshBasicMaterial({
      map: auraTex,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  stormAura.rotation.y = -Math.PI / 2;
  stormAura.position.set(-21.03, 2.25, PW_Z);
  stormAura.visible = false;
  group.add(stormAura);

  // Floating 3D "STORM WATCH" pill badge above repositioned Powerwall
  const badgeCv = document.createElement("canvas");
  badgeCv.width = 320;
  badgeCv.height = 104;
  const bCtx = badgeCv.getContext("2d");
  bCtx.fillStyle = "rgba(15, 23, 42, 0.90)";
  bCtx.beginPath();
  if (typeof bCtx.roundRect === "function") {
    bCtx.roundRect(8, 12, 304, 80, 40);
  } else {
    bCtx.rect(8, 12, 304, 80);
  }
  bCtx.fill();
  bCtx.strokeStyle = "#38bdf8";
  bCtx.lineWidth = 4;
  bCtx.stroke();

  bCtx.save();
  bCtx.translate(54, 52);
  const boltGrad = bCtx.createLinearGradient(0, -24, 0, 24);
  boltGrad.addColorStop(0.0, "#fde047");
  boltGrad.addColorStop(1.0, "#38bdf8");
  bCtx.fillStyle = boltGrad;
  bCtx.beginPath();
  bCtx.moveTo(4, -24);
  bCtx.lineTo(-14, 3);
  bCtx.lineTo(-1, 3);
  bCtx.lineTo(-6, 24);
  bCtx.lineTo(14, -4);
  bCtx.lineTo(1, -4);
  bCtx.closePath();
  bCtx.fill();
  bCtx.restore();

  bCtx.fillStyle = "#e0f2fe";
  bCtx.font = "700 28px system-ui, -apple-system, sans-serif";
  bCtx.textAlign = "left";
  bCtx.textBaseline = "middle";
  bCtx.fillText("STORM WATCH", 86, 53);

  const badgeTex = new THREE.CanvasTexture(badgeCv);
  if ("SRGBColorSpace" in THREE) badgeTex.colorSpace = THREE.SRGBColorSpace;
  badgeTex.needsUpdate = true;

  // Floating 3D "GRID OUTAGE" pill badge texture (shares sprite with Storm Watch)
  const outageBadgeCv = document.createElement("canvas");
  outageBadgeCv.width = 320;
  outageBadgeCv.height = 104;
  const obCtx = outageBadgeCv.getContext("2d");
  obCtx.fillStyle = "rgba(15, 23, 42, 0.92)";
  obCtx.beginPath();
  if (typeof obCtx.roundRect === "function") {
    obCtx.roundRect(8, 12, 304, 80, 40);
  } else {
    obCtx.rect(8, 12, 304, 80);
  }
  obCtx.fill();
  obCtx.strokeStyle = "#ef4444";
  obCtx.lineWidth = 4;
  obCtx.stroke();

  // Red/amber warning triangle icon
  obCtx.save();
  obCtx.translate(54, 52);
  obCtx.beginPath();
  obCtx.moveTo(0, -21);
  obCtx.lineTo(22, 18);
  obCtx.lineTo(-22, 18);
  obCtx.closePath();
  obCtx.fillStyle = "#ef4444";
  obCtx.fill();
  obCtx.strokeStyle = "#fca5a5";
  obCtx.lineWidth = 2;
  obCtx.stroke();
  obCtx.fillStyle = "#ffffff";
  obCtx.fillRect(-2.5, -9, 5, 14);
  obCtx.beginPath();
  obCtx.arc(0, 11, 2.8, 0, Math.PI * 2);
  obCtx.fill();
  obCtx.restore();

  obCtx.fillStyle = "#fee2e2";
  obCtx.font = "700 28px system-ui, -apple-system, sans-serif";
  obCtx.textAlign = "left";
  obCtx.textBaseline = "middle";
  obCtx.fillText("GRID OUTAGE", 86, 53);

  const outageBadgeTex = new THREE.CanvasTexture(outageBadgeCv);
  if ("SRGBColorSpace" in THREE) outageBadgeTex.colorSpace = THREE.SRGBColorSpace;
  outageBadgeTex.needsUpdate = true;

  const stormBadge = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: badgeTex,
      transparent: true,
      depthWrite: false,
    })
  );
  const BADGE_BASE_Y = 5.75;
  stormBadge.position.set(-22.25, BADGE_BASE_Y, PW_Z);
  stormBadge.scale.set(5.8, 1.88, 1);
  stormBadge.renderOrder = 10;
  stormBadge.visible = false;
  group.add(stormBadge);

  // ── B. Eaton Disconnect Switch Box & Battery <-> House Conduit (Orange line) ──
  const eatonBox = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.35, 0.88), cMat);
  eatonBox.position.set(-21.18, 1.85, -5.58);
  const eatonHandle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.08), dMat);
  eatonHandle.position.set(-21.18, 1.92, -6.05);
  const eatonSticker = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.22, 0.20),
    new THREE.MeshBasicMaterial({ color: 0xdc2626 })
  );
  eatonSticker.position.set(-21.36, 1.98, -5.42);
  group.add(eatonBox, eatonHandle, eatonSticker);

  buildConduitPipe(
    [
      [-21.02, 0.55, -6.12],
      [-21.14, 0.55, -6.12],
      [-21.14, 1.05, -6.12],
      [-21.14, 1.05, -5.58],
      [-21.14, 1.18, -5.58],
    ],
    0.048,
    cMat,
    group
  );
  buildConduitPipe(
    [
      [-21.14, 2.35, -5.14],
      [-21.14, 2.35, -4.38],
    ],
    0.048,
    cMat,
    group
  );

  const PW_DISCONNECT_PTS = [
    [-21.02, 0.55, -6.12],
    [-21.15, 0.55, -6.12],
    [-21.15, 1.05, -6.12],
    [-21.15, 1.05, -5.58],
    [-21.15, 2.35, -5.58],
    [-21.15, 2.35, -4.38],
  ];
  const battSampler = makePolylineSampler(PW_DISCONNECT_PTS);
  const battPulses = buildFlowPulses(4, 0.10, 0x10b981, glowTex, 0.52, group);

  // ── C. Solar DC Conduit Run (Green line tucked under overhangs & rakes) ──
  const SOLAR_CONDUIT_PTS = [
    [-12.88, 23.35, 2.96],  // exits left edge of top-left landscape solar panel
    [-16.20, 23.36, 2.96],  // across upper roof slate to left gable overhang edge
    [-16.52, 23.36, 2.96],  // clears top outer edge of front-upper white bargeboard
    [-16.56, 22.95, 2.86],  // wraps down & around outer face of upper rake trim (upper green line)
    [-16.54, 22.58, 2.75],  // clears underside of front-upper bargeboard
    [-14.86, 22.58, 2.75],  // tucks under left soffit flush against brick gable wall
    [-14.86, 24.15, 0.05],  // up under front-left upper gambrel rake to peak (above half-moon window)
    [-14.86, 20.15, -6.85], // down under back-left upper gambrel rake to back knuckle
    [-14.86, 11.20, -12.28],// down under steep back-left gambrel rake toward rear corner
    [-14.86, 9.55, -12.42], // vertical drop along brick gable behind bathroom roof
    [-16.52, 9.45, -12.42], // exits out through open cavity above main cornice / below steep rake
    [-16.56, 8.85, -12.34], // wraps out & around white roof trim near mudroom/bath roofline (lower green line)
    [-16.52, 8.40, -12.26], // clears underside of rear fascia / main cornice
    [-16.52, 8.40, -11.08], // tucks forward under bathroom rear soffit to back brick wall
    [-21.08, 8.40, -11.08], // along bathroom back brick wall to back-left corner
    [-21.08, 8.40, -4.86],  // forward along bathroom left brick wall to brick/siding divider
    [-21.08, 3.65, -4.86],  // vertical drop along brick/siding transition
    [-21.22, 3.65, -4.38],  // enters upper-left side of Tesla Powerwall 3
  ];
  buildConduitPipe(SOLAR_CONDUIT_PTS, 0.052, cMat, group);
  const solarLbBox = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.32, 0.18), gwMat);
  solarLbBox.position.set(-21.10, 3.65, -4.84);
  group.add(solarLbBox);

  const solarSampler = makePolylineSampler(SOLAR_CONDUIT_PTS);
  const solarPulses = buildFlowPulses(12, 0.14, 0xfbbf24, glowTex, 0.85, group);

  // ── D. Tesla Backup Gateway, Utility Electric Meter & Grid Service Mast (Blue box & Yellow line) ──
  const gwBacking = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.33, 1.53), dMat);
  gwBacking.position.set(-14.81, 2.35, 9.75);
  const gatewayBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.25, 1.45), gwMat);
  gatewayBox.position.set(-14.94, 2.35, 9.75);
  const gwLed = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.42, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x22c55e })
  );
  gwLed.position.set(-15.105, 2.35, 9.08);
  group.add(gwBacking, gatewayBox, gwLed);

  const meterBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.85, 1.08), cMat);
  meterBox.position.set(-14.94, 2.35, 11.35);
  const meterDial = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 14), dMat);
  meterDial.rotation.z = Math.PI / 2;
  meterDial.position.set(-15.10, 2.48, 11.35);
  const meterDome = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.32, 0.24, 14), gMat);
  meterDome.rotation.z = Math.PI / 2;
  meterDome.position.set(-15.18, 2.48, 11.35);
  group.add(meterBox, meterDial, meterDome);

  // Short horizontal conduit nipple joining Gateway and Utility Meter
  buildConduitPipe(
    [
      [-14.90, 2.15, 10.48],
      [-14.90, 2.15, 10.82],
    ],
    0.05,
    cMat,
    group
  );

  // Yellow-path rigid grid service mast from front gambrel weatherhead down to Utility Meter
  const GRID_MAST_PTS = [
    [-14.86, 20.12, 7.05],  // weatherhead under front gambrel knuckle
    [-14.86, 12.60, 11.50], // diagonal under steep front-left gambrel rake flush on brick
    [-14.86, 3.25, 11.50],  // vertical drop into top of Utility Meter (clears window z 8.11..11.38)
  ];
  buildConduitPipe(GRID_MAST_PTS, 0.062, cMat, group);
  const weatherhead = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.24, 8), dMat);
  weatherhead.position.set(-14.86, 20.20, 7.05);
  group.add(weatherhead);

  const gridSampler = makePolylineSampler(GRID_MAST_PTS);
  const gridPulses = buildFlowPulses(6, 0.14, 0x38bdf8, glowTex, 0.80, group);

  const tmpPos = new THREE.Vector3();

  let state = {
    battMode: "idle",
    battRatio: 0,
    solarActive: false,
    solarRatio: 0,
    gridMode: "idle",
    gridRatio: 0,
    fillH: LED_MAX_H,
    stormWatch: false,
    gridOutage: false,
    isNight: false,
  };

  function tick(nowSec) {
    if (isLow) {
      ledShimmer.visible = false;
      battPulses.setVisible(false);
      solarPulses.setVisible(false);
      gridPulses.setVisible(false);
      if (stormAura.visible) stormAura.material.opacity = state.gridOutage ? 0.58 : 0.55;
      if (stormBadge.visible) stormBadge.position.y = BADGE_BASE_Y;
      return false;
    }

    let animating = false;

    // 1. Powerwall LED shimmer & Eaton disconnect conduit flow
    if (state.battMode !== "idle") {
      animating = true;
      const shSpeed = 0.32 + state.battRatio * 0.78;
      const shPhase = (nowSec * shSpeed) % 1;
      const shimmerLo = LED_BOTTOM_Y + 0.17;
      const shimmerHi = LED_BOTTOM_Y + state.fillH - 0.17;
      if (shimmerHi > shimmerLo) {
        const shU = state.battMode === "charging" ? shPhase : 1 - shPhase;
        ledShimmer.position.y = shimmerLo + shU * (shimmerHi - shimmerLo);
      } else {
        ledShimmer.position.y = LED_BOTTOM_Y + state.fillH / 2;
      }
      ledShimmer.visible = true;

      const battSpeed = 0.28 + state.battRatio * 0.65;
      for (let i = 0; i < 4; i++) {
        const rawU = (nowSec * battSpeed + i / 4) % 1;
        const u = state.battMode === "charging" ? rawU : 1 - rawU;
        battSampler.sample(u, tmpPos);
        // Hide pulse while passing inside the Eaton disconnect enclosure
        const insideEaton =
          tmpPos.z > -6.0 && tmpPos.z < -5.16 && tmpPos.y > 1.2 && tmpPos.y < 2.5;
        battPulses.setPos(i, tmpPos, !insideEaton);
      }
    } else {
      ledShimmer.visible = false;
      battPulses.setVisible(false);
    }

    // 2. Solar DC conduit golden pulses (panels -> Powerwall 3)
    if (state.solarActive) {
      animating = true;
      const solarSpeed = 0.10 + state.solarRatio * 0.24;
      for (let i = 0; i < 12; i++) {
        const u = (nowSec * solarSpeed + i / 12) % 1;
        solarSampler.sample(u, tmpPos);
        solarPulses.setPos(i, tmpPos, true);
      }
    } else {
      solarPulses.setVisible(false);
    }

    // 3. Grid service mast pulses (import: down 0->1 sky-blue; export: up 1->0 emerald)
    if (state.gridMode !== "idle") {
      animating = true;
      const gridSpeed = 0.20 + state.gridRatio * 0.45;
      for (let i = 0; i < 6; i++) {
        const rawU = (nowSec * gridSpeed + i / 6) % 1;
        const u = state.gridMode === "import" ? rawU : 1 - rawU;
        gridSampler.sample(u, tmpPos);
        gridPulses.setPos(i, tmpPos, true);
      }
    } else {
      gridPulses.setVisible(false);
    }

    // 4. Grid Outage (takes priority) or Storm Watch wall aura breath + badge bob
    if (state.gridOutage) {
      animating = true;
      stormAura.material.opacity = Math.min(
        0.95,
        (0.42 + 0.24 * (0.5 + 0.5 * Math.sin(nowSec * 3.0))) * (state.isNight ? 1.15 : 1.0)
      );
      stormBadge.position.y = BADGE_BASE_Y + Math.sin(nowSec * 2.4) * 0.14;
    } else if (state.stormWatch) {
      animating = true;
      const breath = 0.44 + 0.16 * (0.5 + 0.5 * Math.sin(nowSec * 2.2));
      const cyc = nowSec % 4.5;
      const flash =
        cyc < 0.14
          ? Math.sin((cyc / 0.14) * Math.PI) * 0.32
          : cyc > 0.22 && cyc < 0.34
          ? Math.sin(((cyc - 0.22) / 0.12) * Math.PI) * 0.22
          : 0;
      stormAura.material.opacity = Math.min(
        0.95,
        (breath + flash) * (state.isNight ? 1.15 : 1.0)
      );
      stormBadge.position.y = BADGE_BASE_Y + Math.sin(nowSec * 2.4) * 0.14;
    }

    return animating;
  }

  function update(
    {
      soc = 100,
      battKw = 0,
      solarRatio = 0,
      gridKw = 0,
      stormWatch = false,
      gridOutage = false,
      isNight = false,
    } = {},
    nowSec = 0
  ) {
    const safeSoc = Number.isFinite(Number(soc)) ? Math.max(0, Math.min(100, Number(soc))) : 100;
    const safeBatt = Number.isFinite(Number(battKw)) ? Number(battKw) : 0;
    const safeSolar = Number.isFinite(Number(solarRatio))
      ? Math.max(0, Math.min(1, Number(solarRatio)))
      : 0;
    const safeGrid = Number.isFinite(Number(gridKw)) ? Number(gridKw) : 0;

    const outage = Boolean(gridOutage);
    const sw = Boolean(stormWatch);
    const battMode = safeBatt <= -0.05 ? "charging" : safeBatt >= 0.05 ? "discharging" : "idle";
    const battRatio = Math.min(1, Math.abs(safeBatt) / 5.0);
    const solarActive = Boolean(!isNight && safeSolar > 0.02);
    const gridMode = outage
      ? "idle"
      : safeGrid >= 0.05
      ? "import"
      : safeGrid <= -0.05
      ? "export"
      : "idle";
    const gridRatio = Math.min(1, Math.abs(safeGrid) / 6.0);
    const fillH = Math.max(0.14, LED_MAX_H * (safeSoc / 100));

    const baseSocColor = safeSoc >= 50 ? 0x22c55e : safeSoc >= 20 ? 0xf59e0b : 0xef4444;
    const ledColorHex = sw && battMode === "charging" ? 0x38bdf8 : baseSocColor;
    const battColorHex = battMode === "charging" ? (sw ? 0x38bdf8 : 0x10b981) : 0xf59e0b;
    const gridColorHex = gridMode === "import" ? 0x38bdf8 : 0x22c55e;

    state = {
      battMode,
      battRatio,
      solarActive,
      solarRatio: safeSolar,
      gridMode,
      gridRatio,
      fillH,
      stormWatch: sw,
      gridOutage: outage,
      isNight: Boolean(isNight),
    };

    // Always read .material dynamically in case _bindGroupFadeMaterials cloned non-additive materials
    ledBar.scale.y = fillH;
    ledBar.position.y = LED_BOTTOM_Y + fillH / 2;
    ledBar.material.color.setHex(ledColorHex);
    gwLed.material.color.setHex(outage ? 0xef4444 : 0x22c55e);

    if (ledGlow) {
      ledGlow.position.y = LED_BOTTOM_Y + fillH / 2;
      ledGlow.scale.set(1.5, Math.max(1.2, fillH * 1.15), 1);
      ledGlow.material.color.setHex(ledColorHex);
      ledGlow.material.opacity = outage || sw ? (isNight ? 0.72 : 0.56) : isNight ? 0.52 : 0.36;
    }

    battPulses.setColor(battColorHex);
    battPulses.setOpacity(
      Math.min(1, 0.75 + battRatio * 0.25),
      Math.min(0.85, (0.38 + battRatio * 0.36) * (isNight ? 1.15 : 1.0))
    );

    solarPulses.setColor(0xfbbf24);
    solarPulses.setOpacity(
      Math.min(1, 0.70 + safeSolar * 0.30),
      Math.min(0.88, 0.32 + safeSolar * 0.48)
    );

    gridPulses.setColor(gridColorHex);
    gridPulses.setOpacity(
      Math.min(1, 0.72 + gridRatio * 0.28),
      Math.min(0.88, (0.34 + gridRatio * 0.42) * (isNight ? 1.18 : 1.0))
    );

    const targetAuraTex = outage ? outageAuraTex : auraTex;
    if (stormAura.material.map !== targetAuraTex) {
      stormAura.material.map = targetAuraTex;
      stormAura.material.needsUpdate = true;
    }
    stormAura.visible = outage || sw;

    const targetBadgeTex = outage ? outageBadgeTex : badgeTex;
    if (stormBadge.material.map !== targetBadgeTex) {
      stormBadge.material.map = targetBadgeTex;
      stormBadge.material.needsUpdate = true;
    }
    stormBadge.visible = outage || sw;

    tick(nowSec);
  }

  function dispose() {
    auraTex.dispose();
    outageAuraTex.dispose();
    badgeTex.dispose();
    outageBadgeTex.dispose();
  }

  return { group, stormBadge, gatewayBox, meterBox, update, tick, dispose };
}

/**
 * Weather effect system: single Points buffer for rain/snow on desktop/phone,
 * plus zero-cost ground/sunlight tint helpers for RPi4 low quality.
 */
export function buildWeatherSystem(parent, quality = "auto") {
  const count = quality === "low" ? 0 : 320;
  let points = null;
  let positions = null;
  let speeds = null;
  let mat = null;

  if (count > 0) {
    positions = new Float32Array(count * 3);
    speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = -55 + Math.random() * 120;
      positions[i * 3 + 1] = -10 + Math.random() * 48;
      positions[i * 3 + 2] = -60 + Math.random() * 105;
      speeds[i] = 0.8 + Math.random() * 0.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    mat = new THREE.PointsMaterial({
      color: 0xbae6fd,
      size: 0.75,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    });
    points = new THREE.Points(geo, mat);
    points.visible = false;
    points.frustumCulled = false;
    parent.add(points);
  }

  let currentKind = "clear";

  return {
    classify(stateStr) {
      const s = String(stateStr || "").toLowerCase();
      if (s.includes("snow")) return "snow";
      if (s.includes("rain") || s.includes("pour") || s.includes("hail")) return "rain";
      if (s.includes("cloud") || s.includes("fog") || s.includes("overcast")) return "cloudy";
      return "clear";
    },
    setWeather(kind, showParticles = true) {
      currentKind = kind;
      if (!points || !mat) return;
      const active = showParticles && (kind === "rain" || kind === "snow");
      points.visible = active;
      if (kind === "rain") {
        mat.color.setHex(0x93c5fd);
        mat.size = 0.72;
        mat.opacity = 0.65;
      } else if (kind === "snow") {
        mat.color.setHex(0xf8fafc);
        mat.size = 1.15;
        mat.opacity = 0.88;
      }
    },
    isAnimating() {
      return Boolean(points && points.visible);
    },
    tick(dtSec, nowSec) {
      if (!points || !points.visible || !positions) return false;
      const fall = currentKind === "rain" ? 42 : 7.5;
      for (let i = 0; i < count; i++) {
        let x = positions[i * 3];
        let y = positions[i * 3 + 1] - fall * speeds[i] * dtSec;
        if (currentKind === "snow") {
          x += Math.sin(nowSec * 1.4 + i) * 1.6 * dtSec;
        }
        if (y < -12) {
          y = 38;
          x = -55 + Math.random() * 120;
        }
        positions[i * 3] = x;
        positions[i * 3 + 1] = y;
      }
      points.geometry.attributes.position.needsUpdate = true;
      return true;
    },
  };
}
