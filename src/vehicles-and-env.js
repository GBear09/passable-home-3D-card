import * as THREE from "three";

export const DRIVEWAY_STALLS = Object.freeze({
  inner_charger: { x: -19.0, y: -1.08, z: 12.8, rotY: Math.PI }, // nose-in facing mudroom steps
  outer_shed: { x: -26.8, y: -1.08, z: -1.5, rotY: 0 },        // backed-in facing street near shed
  front_street: { x: -26.8, y: -1.08, z: 16.2, rotY: 0 },     // optional tandem front spot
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

function addWheel(parent, x, y, z, r, w, tireMat, rimMat) {
  const wg = new THREE.Group();
  wg.position.set(x, y, z);
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 16), tireMat);
  tire.rotation.z = Math.PI / 2;
  wg.add(tire);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.04, 10), rimMat);
  rim.rotation.z = Math.PI / 2;
  wg.add(rim);
  parent.add(wg);
}

/**
 * Low-poly Black Kia EV9 SUV (~16.4 ft L x 6.5 ft W x 5.75 ft H). Local forward = +Z.
 */
export function buildKiaEV9(registerDevice) {
  const g = new THREE.Group();
  g.name = "vehicle_kia_ev9";

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x15181d,
    roughness: 0.24,
    metalness: 0.68,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f38,
    roughness: 0.55,
    metalness: 0.35,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x182534,
    roughness: 0.08,
    metalness: 0.65,
    transparent: true,
    opacity: 0.88,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x9aa3af, roughness: 0.3, metalness: 0.8 });
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xf0f9ff,
    emissive: new THREE.Color(0xe0f2fe),
    emissiveIntensity: 0.6,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: new THREE.Color(0xef4444),
    emissiveIntensity: 0.35,
  });
  const cabinGlowMat = new THREE.MeshStandardMaterial({
    color: 0x1a2838,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
    roughness: 0.3,
  });
  const portLedMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.15,
  });

  // Lower body shell
  const lower = new THREE.Mesh(new THREE.BoxGeometry(6.3, 2.35, 16.0), bodyMat);
  lower.position.set(0, 2.35, 0);
  lower.castShadow = true;
  lower.receiveShadow = true;
  g.add(lower);

  // Sculpted front hood nose & rear bumper cladding
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(6.42, 0.85, 0.9), trimMat);
  bumperF.position.set(0, 1.5, 7.8);
  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(6.42, 0.88, 0.8), trimMat);
  bumperR.position.set(0, 1.52, -7.8);
  g.add(bumperF, bumperR);

  // Boxy upright SUV greenhouse (EV9 silhouette!)
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(5.65, 2.05, 10.6), cabinGlowMat);
  cabin.position.set(0, 4.42, -1.2);
  cabin.castShadow = true;
  g.add(cabin);

  // Tinted window band around greenhouse
  const winBand = new THREE.Mesh(new THREE.BoxGeometry(5.76, 1.38, 10.2), glassMat);
  winBand.position.set(0, 4.35, -1.2);
  g.add(winBand);

  // Dual panoramic sunroof glass panels + roof rails
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(5.55, 0.2, 10.5), bodyMat);
  roofCap.position.set(0, 5.48, -1.2);
  const panoF = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.08, 3.0), glassMat);
  panoF.position.set(0, 5.6, 1.3);
  const panoR = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.08, 3.4), glassMat);
  panoR.position.set(0, 5.6, -2.6);
  const railL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 9.2), trimMat);
  railL.position.set(-2.38, 5.62, -1.3);
  const railR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 9.2), trimMat);
  railR.position.set(2.38, 5.62, -1.3);
  g.add(roofCap, panoF, panoR, railL, railR);

  // Vertical star-map LED DRL headlights & rear vertical tail lamps
  for (const sx of [-2.55, 2.55]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.15, 0.18), drlMat);
    hl.position.set(sx, 2.65, 8.02);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.35, 0.16), tailMat);
    tl.position.set(sx, 3.1, -8.02);
    g.add(hl, tl);
  }
  const frontBar = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.12, 0.14), drlMat);
  frontBar.position.set(0, 3.22, 8.01);
  g.add(frontBar);

  // Side charge port door & glowing LED ring (right rear quarter panel)
  const portLed = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.52), portLedMat);
  portLed.position.set(-3.16, 2.7, -5.2);
  g.add(portLed);

  // 4 aero wheels
  for (const sx of [-2.95, 2.95]) {
    for (const sz of [-5.0, 5.1]) {
      addWheel(g, sx, 1.25, sz, 1.25, 0.85, tireMat, rimMat);
    }
  }

  if (registerDevice) {
    registerDevice(lower, "sensor.ev9_ev_battery_level", "Kia EV9", "vehicle", null, "ev_charger");
    registerDevice(cabin, "sensor.ev9_ev_battery_level", "Kia EV9", "vehicle", null, "ev_charger");
    registerDevice(winBand, "sensor.ev9_ev_battery_level", "Kia EV9", "vehicle", null, "ev_charger");
  }

  return {
    group: g,
    cabinGlowMat,
    portLedMat,
    drlMat,
    chargePortLocal: new THREE.Vector3(-3.2, 2.7, -5.2),
  };
}

/**
 * Low-poly Gray Toyota Tacoma TRD Double Cab (~17.6 ft L x 6.3 ft W x 5.85 ft H). Local forward = +Z.
 */
export function buildToyotaTacoma(registerDevice) {
  const g = new THREE.Group();
  g.name = "vehicle_toyota_tacoma";

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x595e65,
    roughness: 0.34,
    metalness: 0.56,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x26292e,
    roughness: 0.72,
    metalness: 0.18,
  });
  const tonneauMat = new THREE.MeshStandardMaterial({
    color: 0x2b2f35,
    roughness: 0.8,
    metalness: 0.12,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a2634,
    roughness: 0.1,
    metalness: 0.62,
    transparent: true,
    opacity: 0.88,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.94 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x8b939d, roughness: 0.38, metalness: 0.72 });
  const hlMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: new THREE.Color(0xfffbeb),
    emissiveIntensity: 0.3,
  });
  const tlMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: new THREE.Color(0xef4444),
    emissiveIntensity: 0.25,
  });

  // Lower truck chassis + bed walls
  const body = new THREE.Mesh(new THREE.BoxGeometry(6.1, 2.25, 17.2), bodyMat);
  body.position.set(0, 2.48, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Double Cab greenhouse (forward-center)
  const cab = new THREE.Mesh(new THREE.BoxGeometry(5.55, 2.05, 6.8), bodyMat);
  cab.position.set(0, 4.55, 0.9);
  cab.castShadow = true;
  g.add(cab);

  const winBand = new THREE.Mesh(new THREE.BoxGeometry(5.68, 1.38, 6.4), glassMat);
  winBand.position.set(0, 4.48, 0.9);
  g.add(winBand);

  // Matte-black tri-fold tonneau cover over pickup bed (matching left_side2.jpg)
  const bedCover = new THREE.Mesh(new THREE.BoxGeometry(5.78, 0.22, 6.1), tonneauMat);
  bedCover.position.set(0, 3.68, -5.45);
  const bedSeam1 = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.08, 0.1), trimMat);
  bedSeam1.position.set(0, 3.8, -3.5);
  const bedSeam2 = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.08, 0.1), trimMat);
  bedSeam2.position.set(0, 3.8, -5.5);
  g.add(bedCover, bedSeam1, bedSeam2);

  // Hexagonal dark front grille, bumpers, headlights & taillights
  const grille = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.05, 0.2), trimMat);
  grille.position.set(0, 2.75, 8.62);
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(6.25, 0.72, 0.75), trimMat);
  bumperF.position.set(0, 1.55, 8.55);
  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(6.25, 0.68, 0.65), trimMat);
  bumperR.position.set(0, 1.55, -8.55);
  g.add(grille, bumperF, bumperR);

  for (const sx of [-2.42, 2.42]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.16), hlMat);
    hl.position.set(sx, 2.95, 8.64);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.0, 0.16), tlMat);
    tl.position.set(sx, 2.8, -8.62);
    g.add(hl, tl);
  }

  // 4 off-road wheels + matte fender flares
  for (const sx of [-2.9, 2.9]) {
    for (const sz of [-5.2, 5.4]) {
      addWheel(g, sx, 1.32, sz, 1.32, 0.9, tireMat, rimMat);
      const flare = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 3.1), trimMat);
      flare.position.set(sx + (sx > 0 ? 0.1 : -0.1), 2.72, sz);
      g.add(flare);
    }
  }

  if (registerDevice) {
    registerDevice(body, "camera.driveway", "Toyota Tacoma (Driveway)", "camera", null, "camera.driveway");
    registerDevice(cab, "camera.driveway", "Toyota Tacoma (Driveway)", "camera", null, "camera.driveway");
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
export function buildCompassAndSunArc(parent, compassHeading = 161, latDeg = 42.8517) {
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
export function buildCameraFovCones(parent, quality = "auto") {
  const defs = [
    {
      entity_id: "camera.front_porch",
      origin: [-7.8, 7.05, 16.55],
      target: [-7.8, -1.0, 27.5],
      fovX: 11.0,
      fovY: 6.2,
      motionEntities: [],
    },
    {
      entity_id: "camera.driveway",
      origin: [-15.0, 8.3, 12.1],
      target: [-23.8, -1.0, 4.5],
      fovX: 16.5,
      fovY: 8.5,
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
      target: [24.0, -8.5, -26.5],
      fovX: 20.0,
      fovY: 11.0,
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
    const t = new THREE.Vector3(...def.target);
    const dir = t.clone().sub(o);
    const len = dir.length();
    dir.normalize();
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, dir).normalize();
    const hx = def.fovX * 0.5;
    const hy = def.fovY * 0.5;
    const c1 = t.clone().addScaledVector(right, -hx).addScaledVector(up, -hy);
    const c2 = t.clone().addScaledVector(right, hx).addScaledVector(up, -hy);
    const c3 = t.clone().addScaledVector(right, hx).addScaledVector(up, hy);
    const c4 = t.clone().addScaledVector(right, -hx).addScaledVector(up, hy);

    const verts = new Float32Array([
      o.x, o.y, o.z, c1.x, c1.y, c1.z, c2.x, c2.y, c2.z,
      o.x, o.y, o.z, c2.x, c2.y, c2.z, c3.x, c3.y, c3.z,
      o.x, o.y, o.z, c3.x, c3.y, c3.z, c4.x, c4.y, c4.z,
      o.x, o.y, o.z, c4.x, c4.y, c4.z, c1.x, c1.y, c1.z,
    ]);
    const coneGeo = new THREE.BufferGeometry();
    coneGeo.setAttribute("position", new THREE.BufferAttribute(verts, 3));
    coneGeo.computeVertexNormals();
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.06,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const coneMesh = new THREE.Mesh(coneGeo, fillMat);

    const edgeGeo = new THREE.BufferGeometry().setFromPoints([
      o, c1, o, c2, o, c3, o, c4,
      c1, c2, c2, c3, c3, c4, c4, c1,
    ]);
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
    });
    const edgeMesh = new THREE.LineSegments(edgeGeo, edgeMat);

    const fg = new THREE.Group();
    fg.add(coneMesh, edgeMesh);
    fg.visible = quality !== "low";
    parent.add(fg);
    void len;
    cones.push({ def, group: fg, fillMat, edgeMat, alert: false });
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
          c.fillMat.opacity = 0.16 + pulse * 0.14;
          c.edgeMat.color.setHex(0xf87171);
          c.edgeMat.opacity = 0.65 + pulse * 0.3;
        } else {
          c.fillMat.color.setHex(0x0ea5e9);
          c.fillMat.opacity = 0.055;
          c.edgeMat.color.setHex(0x38bdf8);
          c.edgeMat.opacity = 0.3;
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
