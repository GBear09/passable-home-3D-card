import * as THREE from "three";

export const DRIVEWAY_STALLS = Object.freeze({
  inner_charger: { x: -20.0, y: -1.08, z: 12.6, rotY: Math.PI }, // EV9 nose-in near mudroom/SPAN Drive
  outer_shed: { x: -29.4, y: -1.08, z: -1.5, rotY: 0 },         // Tacoma backed-in near shed (~3.1ft from EV9, ~2.1ft from fence)
  front_street: { x: -29.4, y: -1.08, z: 16.2, rotY: 0 },      // optional tandem front spot
});

export const SPAN_CHARGER_PORT = new THREE.Vector3(-20.96, 2.85, 0.65);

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
 * Helper to create an extruded side-profile hull (shape in (Z, Y) -> world (X, Y, Z)).
 * Note: rotateY(-PI/2) maps local +X -> world +Z, local +Y -> world +Y, local +Z (extrude depth) -> world -X.
 */
function buildProfileHull(pts, width, mat, bevel = { thickness: 0.22, size: 0.16, segments: 2 }) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  const depth = Math.max(0.2, width - bevel.thickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel.thickness,
    bevelSize: bevel.size,
    bevelSegments: bevel.segments,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Detailed wheel with rounded tire shoulder, recessed drum, metallic barrel, hubcap,
 * and model-accurate spoke style ("trd" 6-spoke vs "ev9_gt" 4-spoke geometric aero).
 */
function addDetailedWheel(parent, x, y, z, r, w, tireMat, rimMat, accentMat, style = "trd") {
  const wg = new THREE.Group();
  wg.position.set(x, y, z);
  const outSign = x >= 0 ? 1 : -1;

  // Tire tread cylinder + slightly rounded outer shoulder ring
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 20), tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  wg.add(tire);

  const shoulderGeo = new THREE.TorusGeometry(r * 0.84, w * 0.18, 6, 20);
  shoulderGeo.rotateY(Math.PI / 2);
  const shoulder = new THREE.Mesh(shoulderGeo, tireMat);
  shoulder.position.x = outSign * (w * 0.34);
  shoulder.scale.set(0.55, 1, 1);
  wg.add(shoulder);

  // Recessed dark wheel drum
  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.66, r * 0.66, w + 0.03, 18),
    accentMat
  );
  drum.rotation.z = Math.PI / 2;
  wg.add(drum);

  // Rim outer barrel lip
  const lipGeo = new THREE.TorusGeometry(r * 0.64, r * 0.055, 6, 20);
  lipGeo.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeo, rimMat);
  lip.position.x = outSign * (w * 0.49);
  wg.add(lip);

  // Spoke face
  const faceX = outSign * (w * 0.51);
  if (style === "ev9_gt") {
    // 2026 EV9 GT-Line 21" geometric cross/square aero spokes
    const barGeo = new THREE.BoxGeometry(0.06, r * 1.18, r * 0.22);
    for (let i = 0; i < 4; i++) {
      const sp = new THREE.Mesh(barGeo, rimMat);
      sp.position.x = faceX;
      sp.rotation.x = (i / 4) * Math.PI + Math.PI / 4;
      wg.add(sp);
    }
    const ringSq = new THREE.TorusGeometry(r * 0.34, r * 0.045, 4, 4);
    ringSq.rotateY(Math.PI / 2);
    const sq = new THREE.Mesh(ringSq, rimMat);
    sq.position.x = faceX + outSign * 0.02;
    wg.add(sq);
  } else {
    // 2017 Tacoma TRD Off-Road 6-spoke machined face
    const spGeo = new THREE.BoxGeometry(0.07, r * 0.56, r * 0.14);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const sp = new THREE.Mesh(spGeo, rimMat);
      sp.position.set(faceX, Math.sin(a) * r * 0.34, Math.cos(a) * r * 0.34);
      sp.rotation.x = -a + Math.PI / 2;
      wg.add(sp);
    }
  }

  // Center hubcap
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.16, r * 0.16, 0.09, 12),
    rimMat
  );
  hub.rotation.z = Math.PI / 2;
  hub.position.x = faceX + outSign * 0.015;
  wg.add(hub);

  parent.add(wg);
}

/**
 * Curved wheel-arch fender flare mounted over each wheel well.
 */
function addFenderFlare(parent, x, y, z, r, tubeR, mat, flattenTop = false) {
  const arcGeo = new THREE.TorusGeometry(r, tubeR, 6, 14, Math.PI);
  arcGeo.rotateY(Math.PI / 2);
  const flare = new THREE.Mesh(arcGeo, mat);
  flare.position.set(x, y, z);
  flare.scale.set(0.65, flattenTop ? 0.88 : 1.0, 1.04);
  parent.add(flare);
}

/**
 * Sculpted 2026 Kia EV9 GT-Line SUV — Aurora Black Pearl (#111419). Local forward = +Z.
 * (~16.4 ft L x 6.5 ft W x 5.75 ft H)
 */
export function buildKiaEV9(registerDevice) {
  const g = new THREE.Group();
  g.name = "vehicle_kia_ev9";

  // Aurora Black Pearl metallic + gloss-black GT-Line cladding + dark satin silver skid trim
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x111419,
    roughness: 0.18,
    metalness: 0.74,
  });
  const glossBlackMat = new THREE.MeshStandardMaterial({
    color: 0x0b0d11,
    roughness: 0.14,
    metalness: 0.55,
  });
  const silverAccentMat = new THREE.MeshStandardMaterial({
    color: 0x6b7280,
    roughness: 0.32,
    metalness: 0.72,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f1a28,
    roughness: 0.06,
    metalness: 0.72,
    transparent: true,
    opacity: 0.9,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xadb5c0, roughness: 0.24, metalness: 0.86 });
  const rimDarkMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.38, metalness: 0.65 });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: new THREE.Color(0xe0f2fe),
    emissiveIntensity: 0.75,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: new THREE.Color(0xef4444),
    emissiveIntensity: 0.5,
  });
  const cabinGlowMat = new THREE.MeshStandardMaterial({
    color: 0x141f2d,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    roughness: 0.25,
  });
  const portLedMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.2,
  });

  // 1. Sculpted beveled SUV lower body hull (clamshell hood + clean side beltline + sculpted rear)
  const lowerHull = buildProfileHull(
    [
      [-7.9, 1.38],
      [7.95, 1.38],
      [8.22, 1.95],
      [8.12, 3.05],
      [7.6, 3.38],
      [4.05, 3.74],
      [-7.65, 3.82],
      [-8.16, 3.15],
      [-8.12, 1.92],
    ],
    6.45,
    bodyMat,
    { thickness: 0.24, size: 0.16, segments: 2 }
  );
  g.add(lowerHull);

  // Subtle sculpted hood crown crease
  const hoodCrown = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.16, 3.75), bodyMat);
  hoodCrown.position.set(0, 3.56, 5.75);
  hoodCrown.rotation.x = 0.085;
  g.add(hoodCrown);

  // 2. Gloss-black GT-Line lower side rocker cladding & front/rear skid splitters
  const rockerL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.58, 9.1), glossBlackMat);
  rockerL.position.set(-3.26, 1.56, 0.0);
  const rockerR = rockerL.clone();
  rockerR.position.x = 3.26;
  const frontFascia = new THREE.Mesh(new THREE.BoxGeometry(6.18, 0.85, 0.45), glossBlackMat);
  frontFascia.position.set(0, 1.72, 8.15);
  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.22, 0.24), silverAccentMat);
  frontSplitter.position.set(0, 1.38, 8.32);
  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(6.18, 0.78, 0.42), glossBlackMat);
  rearDiffuser.position.set(0, 1.7, -8.12);
  const rearSkid = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.22, 0.22), silverAccentMat);
  rearSkid.position.set(0, 1.4, -8.28);
  g.add(rockerL, rockerR, frontFascia, frontSplitter, rearDiffuser, rearSkid);

  // 3. Sculpted floating-roof greenhouse (raked windshield + sleek roofline + angled rear hatch)
  const greenhouse = buildProfileHull(
    [
      [-7.85, 3.72],
      [4.0, 3.7],
      [1.82, 5.56],
      [-7.25, 5.52],
      [-7.92, 4.95],
    ],
    5.66,
    cabinGlowMat,
    { thickness: 0.2, size: 0.14, segments: 2 }
  );
  g.add(greenhouse);

  // Wrap-around dark tinted side windows + chrome/dark-satin lower window beltline molding
  for (const sx of [-1, 1]) {
    const winSide = buildProfileHull(
      [
        [-7.25, 3.88],
        [3.52, 3.86],
        [1.75, 5.26],
        [-6.85, 5.22],
      ],
      0.1,
      glassMat,
      { thickness: 0.02, size: 0.02, segments: 1 }
    );
    winSide.position.x = sx * 2.84;
    const beltTrim = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 10.6), silverAccentMat);
    beltTrim.position.set(sx * 2.9, 3.84, -1.85);
    // Gloss-black B & C pillars
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.38, 0.34), glossBlackMat);
    bPillar.position.set(sx * 2.87, 4.56, 0.15);
    const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.36, 0.42), glossBlackMat);
    cPillar.position.set(sx * 2.87, 4.56, -3.55);
    // Flush door handles & sleek low-profile side mirror
    const hF = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.62), silverAccentMat);
    hF.position.set(sx * 3.24, 3.22, 0.85);
    const hR = hF.clone();
    hR.position.z = -2.25;
    const mirStalk = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.22), glossBlackMat);
    mirStalk.position.set(sx * 3.22, 3.65, 2.55);
    const mirCap = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.34, 0.46), glossBlackMat);
    mirCap.position.set(sx * 3.55, 3.74, 2.48);
    g.add(winSide, beltTrim, bPillar, cPillar, hF, hR, mirStalk, mirCap);
  }

  // Raked front windshield & rear hatch glass
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(5.1, 2.5, 0.08), glassMat);
  windshield.position.set(0, 4.63, 2.92);
  windshield.rotation.x = -0.84;
  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(4.95, 1.55, 0.08), glassMat);
  rearGlass.position.set(0, 4.6, -7.66);
  rearGlass.rotation.x = 0.56;
  g.add(windshield, rearGlass);

  // Gloss-black roof cap, integrated GT-Line rear spoiler, dual panoramic sunroof & raised roof rails
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(5.32, 0.18, 9.25), bodyMat);
  roofCap.position.set(0, 5.62, -2.72);
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(5.38, 0.22, 1.05), glossBlackMat);
  spoiler.position.set(0, 5.64, -7.52);
  const panoF = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.06, 2.7), glassMat);
  panoF.position.set(0, 5.72, -0.35);
  const panoR = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.06, 3.1), glassMat);
  panoR.position.set(0, 5.72, -4.05);
  for (const sx of [-2.22, 2.22]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 8.15), glossBlackMat);
    rail.position.set(sx, 5.78, -2.85);
    g.add(rail);
  }
  g.add(roofCap, spoiler, panoF, panoR);

  // 4. Signature 2026 GT-Line Digital Tiger Face + Small Cube LEDs + Star Map DRLs
  const badgeF = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.08), silverAccentMat);
  badgeF.position.set(0, 3.24, 8.18);
  g.add(badgeF);

  for (const sx of [-1, 1]) {
    // Vertical stacked Small Cube LED headlights
    const cubePod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.92, 0.18), glossBlackMat);
    cubePod.position.set(sx * 2.55, 2.64, 8.18);
    const cubeTop = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.1), drlMat);
    cubeTop.position.set(sx * 2.55, 2.86, 8.27);
    const cubeBot = cubeTop.clone();
    cubeBot.position.y = 2.46;
    // Star Map angular L/Z-shaped DRL wrapping inward
    const drlVert = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.08, 0.12), drlMat);
    drlVert.position.set(sx * 2.88, 2.75, 8.16);
    const drlHoriz = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.1, 0.12), drlMat);
    drlHoriz.position.set(sx * 2.38, 3.22, 8.18);
    const drlDiag = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.09, 0.12), drlMat);
    drlDiag.position.set(sx * 1.72, 3.06, 8.2);
    drlDiag.rotation.z = sx * 0.42;
    // Subtle Digital Pattern Lighting dots on nose panel
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 3; c++) {
        const dot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), drlMat);
        dot.position.set(sx * (0.95 + c * 0.22), 2.55 + r * 0.22, 8.21);
        g.add(dot);
      }
    }
    // Rear vertical jagged Star Map Y-shaped LED taillights
    const tlMain = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.85, 0.14), tailMat);
    tlMain.position.set(sx * 2.72, 3.72, -8.14);
    const tlArm = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.13, 0.14), tailMat);
    tlArm.position.set(sx * 2.28, 3.38, -8.18);
    const tlUpper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.14), tailMat);
    tlUpper.position.set(sx * 2.56, 4.6, -8.06);
    g.add(cubePod, cubeTop, cubeBot, drlVert, drlHoriz, drlDiag, tlMain, tlArm, tlUpper);
  }

  // Passenger-rear illuminated NACS charge port door
  const portLed = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.44, 0.56), portLedMat);
  portLed.position.set(-3.24, 2.75, -5.05);
  g.add(portLed);

  // 5. Four 21" EV9 GT-Line geometric aero wheels + angular gloss-black wheel arches
  for (const sx of [-2.96, 2.96]) {
    for (const sz of [-5.1, 5.1]) {
      addDetailedWheel(g, sx, 1.28, sz, 1.28, 0.88, tireMat, rimMat, rimDarkMat, "ev9_gt");
      addFenderFlare(g, sx + (sx > 0 ? 0.26 : -0.26), 1.4, sz, 1.56, 0.18, glossBlackMat, true);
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
    chargePortLocal: new THREE.Vector3(-3.26, 2.75, -5.05),
  };
}

/**
 * Sculpted 2017 Toyota Tacoma TRD Off-Road Double Cab Short Bed — Magnetic Gray Metallic (#454a50).
 * Matched to front2.jpg, front_left2.jpg, left_side1.jpg, left_side2.jpg, & live Driveway-1.
 * (~17.6 ft L x 6.3 ft W x 5.85 ft H, local forward = +Z)
 */
export function buildToyotaTacoma(registerDevice) {
  const g = new THREE.Group();
  g.name = "vehicle_toyota_tacoma";

  // Magnetic Gray Metallic (Toyota 1G3) + matte-black TRD trim + chrome grille surround
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x454a50,
    roughness: 0.28,
    metalness: 0.66,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1e2126,
    roughness: 0.78,
    metalness: 0.16,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd4dae2,
    roughness: 0.18,
    metalness: 0.92,
  });
  const tonneauMat = new THREE.MeshStandardMaterial({
    color: 0x24282e,
    roughness: 0.84,
    metalness: 0.1,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x121d2b,
    roughness: 0.07,
    metalness: 0.68,
    transparent: true,
    opacity: 0.89,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141619, roughness: 0.95 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xaab2bd, roughness: 0.28, metalness: 0.82 });
  const rimDarkMat = new THREE.MeshStandardMaterial({ color: 0x272b33, roughness: 0.45, metalness: 0.55 });
  const hlMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: new THREE.Color(0xfffbeb),
    emissiveIntensity: 0.4,
  });
  const tlMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: new THREE.Color(0xef4444),
    emissiveIntensity: 0.35,
  });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xe8e5dd, roughness: 0.55 });

  // 1. Sculpted beveled lower body hull (sloped hood + distinct rear bed)
  const lowerHull = buildProfileHull(
    [
      [-8.55, 1.56],
      [8.45, 1.5],
      [8.68, 2.25],
      [8.5, 3.32],
      [7.85, 3.55],
      [4.25, 3.82],
      [-2.05, 3.82],
      [-2.15, 3.68],
      [-8.58, 3.68],
      [-8.72, 2.35],
    ],
    6.15,
    bodyMat,
    { thickness: 0.2, size: 0.14, segments: 2 }
  );
  g.add(lowerHull);

  // Raised hood center contour (subtle TRD power bulge)
  const hoodBulge = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 3.6), bodyMat);
  hoodBulge.position.set(0, 3.74, 6.08);
  hoodBulge.rotation.x = 0.068;
  g.add(hoodBulge);

  // Vertical dark cab-to-bed gap seam (x-wrap at z = -2.08)
  const bedSeamGap = new THREE.Mesh(new THREE.BoxGeometry(6.22, 2.02, 0.1), trimMat);
  bedSeamGap.position.set(0, 2.68, -2.08);
  g.add(bedSeamGap);

  // 2. Sculpted Double Cab greenhouse (raked windshield + arched roof + upright rear wall)
  const cab = buildProfileHull(
    [
      [-1.98, 3.72],
      [4.22, 3.7],
      [2.32, 5.72],
      [-1.62, 5.72],
      [-1.98, 4.95],
    ],
    5.48,
    bodyMat,
    { thickness: 0.2, size: 0.14, segments: 2 }
  );
  g.add(cab);

  // Shark-fin antenna on rear cab roof (visible in left_side2.jpg)
  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.44, 4), trimMat);
  sharkFin.position.set(0, 6.04, -0.95);
  sharkFin.scale.set(0.55, 1, 1.4);
  g.add(sharkFin);

  // High-mount 3rd brake light on rear cab top
  const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.16, 0.1), tlMat);
  thirdBrake.position.set(0, 5.45, -1.96);
  g.add(thirdBrake);

  // Slanted front windshield & upright rear cab window
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(4.95, 2.38, 0.08), glassMat);
  windshield.position.set(0, 4.74, 3.3);
  windshield.rotation.x = -0.76;
  const rearCabWin = new THREE.Mesh(new THREE.BoxGeometry(4.7, 1.25, 0.08), glassMat);
  rearCabWin.position.set(0, 4.66, -1.98);
  g.add(windshield, rearCabWin);

  // Double Cab side windows, matte-black B-pillar, mirrors & door handles
  for (const sx of [-1, 1]) {
    const winSide = buildProfileHull(
      [
        [-1.62, 3.92],
        [3.65, 3.9],
        [2.16, 5.38],
        [-1.55, 5.38],
      ],
      0.1,
      glassMat,
      { thickness: 0.02, size: 0.02, segments: 1 }
    );
    winSide.position.x = sx * 2.75;
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.48, 0.34), trimMat);
    bPillar.position.set(sx * 2.78, 4.64, 0.45);
    const mirStalk = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.16, 0.22), trimMat);
    mirStalk.position.set(sx * 3.02, 3.95, 2.42);
    const mirHead = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.48, 0.42), trimMat);
    mirHead.position.set(sx * 3.38, 4.06, 2.32);
    const handleF = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.56), bodyMat);
    handleF.position.set(sx * 3.1, 3.34, 1.05);
    const handleR = handleF.clone();
    handleR.position.z = -1.15;
    g.add(winSide, bPillar, mirStalk, mirHead, handleF, handleR);
  }

  // 3. Matte-black tri-fold hard tonneau cover over pickup bed (matching left_side2.jpg)
  const bedCover = new THREE.Mesh(new THREE.BoxGeometry(5.68, 0.22, 6.22), tonneauMat);
  bedCover.position.set(0, 3.74, -5.36);
  const bedSeam1 = new THREE.Mesh(new THREE.BoxGeometry(5.72, 0.09, 0.12), trimMat);
  bedSeam1.position.set(0, 3.86, -3.5);
  const bedSeam2 = bedSeam1.clone();
  bedSeam2.position.z = -5.5;
  g.add(bedCover, bedSeam1, bedSeam2);

  // 4. 2017 TRD Off-Road Front Fascia (chrome-surround hexagonal grille + Toyota emblem + fog lights)
  const grilleOuter = new THREE.Mesh(new THREE.BoxGeometry(3.88, 1.24, 0.2), chromeMat);
  grilleOuter.position.set(0, 2.86, 8.64);
  const grilleInner = new THREE.Mesh(new THREE.BoxGeometry(3.52, 0.96, 0.22), trimMat);
  grilleInner.position.set(0, 2.86, 8.67);
  for (const gy of [2.62, 2.86, 3.1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.09, 0.24), rimDarkMat);
    bar.position.set(0, gy, 8.68);
    g.add(bar);
  }
  const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 12), chromeMat);
  emblem.rotation.x = Math.PI / 2;
  emblem.scale.set(1.35, 1, 0.92);
  emblem.position.set(0, 2.88, 8.79);

  // Lower black chin valance + front license plate + matte-black rear step bumper
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(6.18, 0.56, 0.55), trimMat);
  bumperF.position.set(0, 1.54, 8.58);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.52, 0.08), plateMat);
  plate.position.set(0, 1.98, 8.8);
  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(6.24, 0.64, 0.62), trimMat);
  bumperR.position.set(0, 1.58, -8.62);
  const tailgateHandle = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.24, 0.12), trimMat);
  tailgateHandle.position.set(0, 3.12, -8.72);
  g.add(grilleOuter, grilleInner, emblem, bumperF, plate, bumperR, tailgateHandle);

  // Swept-back projector headlights, fog lights & vertical C-shaped taillights
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.44, 0.22), hlMat);
    hl.position.set(sx * 2.42, 3.05, 8.62);
    hl.rotation.y = sx * -0.14;
    const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 10), hlMat);
    fog.rotation.x = Math.PI / 2;
    fog.position.set(sx * 2.38, 1.9, 8.72);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.12, 0.16), tlMat);
    tl.position.set(sx * 2.86, 2.86, -8.66);
    g.add(hl, fog, tl);
  }

  // 5. Four chunky A/T wheels with 6-spoke TRD faces + curved matte-black TRD Off-Road fender flares
  for (const sx of [-2.92, 2.92]) {
    for (const sz of [-5.25, 5.45]) {
      addDetailedWheel(g, sx, 1.34, sz, 1.34, 0.94, tireMat, rimMat, rimDarkMat, "trd");
      addFenderFlare(g, sx + (sx > 0 ? 0.24 : -0.24), 1.46, sz, 1.62, 0.22, trimMat, false);
    }
  }

  if (registerDevice) {
    registerDevice(lowerHull, "camera.driveway", "Toyota Tacoma TRD (Driveway)", "camera", null, "camera.driveway");
    registerDevice(cab, "camera.driveway", "Toyota Tacoma TRD (Driveway)", "camera", null, "camera.driveway");
  }

  return { group: g };
}

/**
 * 3D live charging cable connecting SPAN Drive EV Charger to EV9 charge port
 * with traveling cyan energy pulses while actively charging.
 */
export function buildEVChargingCable(parent) {
  const cableGroup = new THREE.Group();
  cableGroup.visible = false;
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
    metalness: 0.12,
  });
  const pulseMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.95,
  });

  const pulseNodes = [];
  const pulseGeo = new THREE.SphereGeometry(0.24, 8, 8);
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(pulseGeo, pulseMat);
    m.visible = false;
    cableGroup.add(m);
    pulseNodes.push(m);
  }

  let tubeMesh = null;
  let curve = null;
  let lastTargetKey = "";

  const rebuild = (endWorldPos) => {
    const key = `${endWorldPos.x.toFixed(2)},${endWorldPos.y.toFixed(2)},${endWorldPos.z.toFixed(2)}`;
    if (key === lastTargetKey && tubeMesh) return;
    lastTargetKey = key;
    if (tubeMesh) {
      cableGroup.remove(tubeMesh);
      tubeMesh.geometry.dispose();
    }
    const p0 = SPAN_CHARGER_PORT.clone();
    const p1 = p0.clone().lerp(endWorldPos, 0.28);
    p1.y = -0.82;
    const p2 = p0.clone().lerp(endWorldPos, 0.72);
    p2.y = -0.86;
    const p3 = endWorldPos.clone();
    curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3]);
    tubeMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.11, 6, false), cableMat);
    cableGroup.add(tubeMesh);
  };

  parent.add(cableGroup);

  return {
    group: cableGroup,
    update(visible, charging, endWorldPos, timeSec) {
      cableGroup.visible = Boolean(visible);
      if (!visible) return;
      rebuild(endWorldPos);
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
        [-17.6, -1.0, 18.2],
        [-17.6, -1.0, 1.8],
        [-34.3, -1.0, -11.5],
        [-34.4, -1.0, 22.8],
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

/**
 * Diagonal solar production light-streak floating over the 19-panel roof solar array.
 */
export function buildSolarStreak(solarGroup, width = 23.0, depth = 13.5) {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 64;
  const ctx = cv.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0.0, "rgba(254, 240, 138, 0.0)");
  grad.addColorStop(0.35, "rgba(56, 189, 248, 0.0)");
  grad.addColorStop(0.5, "rgba(254, 249, 195, 0.92)");
  grad.addColorStop(0.65, "rgba(56, 189, 248, 0.0)");
  grad.addColorStop(1.0, "rgba(254, 240, 138, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 64);

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(0, 0.2, 0.2);
  plane.visible = false;
  solarGroup.add(plane);

  return {
    mesh: plane,
    tex,
    mat,
    update(ratio, isDay, nowSec) {
      const active = Boolean(isDay && ratio > 0.02);
      plane.visible = active;
      if (!active) return false;
      const r = Math.max(0, Math.min(1, ratio));
      mat.opacity = 0.14 + r * 0.42;
      tex.offset.x = (nowSec * (0.28 + r * 0.85)) % 1;
      return true;
    },
  };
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
