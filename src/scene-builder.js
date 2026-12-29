import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createTextureLibrary } from "./textures.js";
import {
  createFurniturePalette,
  buildRoomFurniture,
  buildRoborockRobot,
  addSmartSpeaker,
  HOUSE_MEDIA_ANCHORS,
} from "./furniture-builder.js";
import {
  RoborockTracker,
  ROBOROCK_TRACKED_ENTITIES,
  DOCK_BOT_POSE,
} from "./roborock-tracker.js";
import { resolveWledConfig, wledBulbColor } from "./wled-effects.js";
import {
  DEFAULT_TEMP_SENSORS,
  MAX_HEATMAP_SENSORS,
  createHeatmapUniforms,
  patchMaterialWithHeatmap,
  patchMaterialWithFloorFade,
  evalThermalColor,
  computeAdaptiveRange,
} from "./heatmap.js";
import {
  DRIVEWAY_STALLS,
  resolveSeason,
  getDayOfYear,
  computeSunPosition,
  buildKiaEV9,
  buildToyotaTacoma,
  buildSpanDrivePlugMesh,
  buildEVChargingCable,
  buildCompassAndSunArc,
  buildCameraFovCones,
  buildPowerwallAndEnergyFlow,
  buildWeatherSystem,
} from "./vehicles-and-env.js";

export { HOUSE_MEDIA_ANCHORS };

const COLOR_CREAM_TRIM = 0xf2ece1;
const COLOR_DRYWALL = 0xf0ebe3;
const COLOR_DRYWALL_ALT = 0xe7e1d8;

function polyToShape(poly) {
  const shape = new THREE.Shape();
  if (!poly || poly.length < 3) return shape;
  shape.moveTo(poly[0][0], -poly[0][1]);
  for (let i = 1; i < poly.length; i++) {
    shape.lineTo(poly[i][0], -poly[i][1]);
  }
  shape.closePath();
  return shape;
}

function pointInPolygon2D(px, pz, poly) {
  if (!poly || poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToPolygonEdges2D(px, pz, poly) {
  if (!poly || poly.length < 2) return Infinity;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0], az = poly[j][1];
    const bx = poly[i][0], bz = poly[i][1];
    const abx = bx - ax, abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq)) : 0;
    const d = Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
    if (d < best) best = d;
  }
  return best;
}

const FLOOR_TAU = 140; // matches NeonPlan 3D FLOOR_TAU = 140ms smooth easing

function getBounds(poly) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) {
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

function kelvinToRGB(kelvin) {
  const k = Math.max(1500, Math.min(9000, Number(kelvin)));
  const temp = k / 100;
  let r, g, b;
  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }
  const clamp = (v) => Math.max(0, Math.min(255, v)) / 255;
  const col = new THREE.Color();
  if ("SRGBColorSpace" in THREE) {
    col.setRGB(clamp(r), clamp(g), clamp(b), THREE.SRGBColorSpace);
  } else {
    col.setRGB(clamp(r), clamp(g), clamp(b));
  }
  return col;
}

function hsToRGB(h, s) {
  const col = new THREE.Color();
  col.setHSL(((h % 360) + 360) % 360 / 360, Math.max(0, Math.min(1, s / 100)), 0.55);
  return col;
}

function xyToRGB(x, y) {
  const safeY = Math.max(0.001, y);
  const Y = 1.0;
  const X = (Y / safeY) * x;
  const Z = (Y / safeY) * (1 - x - y);
  let r = X * 1.656492 - Y * 0.354851 - Z * 0.255038;
  let g = -X * 0.707196 + Y * 1.655397 + Z * 0.036152;
  let b = X * 0.051713 - Y * 0.121364 + Z * 1.01153;
  const maxC = Math.max(r, g, b, 1);
  r = Math.max(0, r / maxC);
  g = Math.max(0, g / maxC);
  b = Math.max(0, b / maxC);
  return new THREE.Color(r, g, b);
}

function parseLightColor(stateObj) {
  if (!stateObj || stateObj.state !== "on") return new THREE.Color(0x000000);
  const attrs = stateObj.attributes || {};
  const setSrgb = (r, g, b) => {
    const c = new THREE.Color();
    if ("SRGBColorSpace" in THREE) c.setRGB(r, g, b, THREE.SRGBColorSpace);
    else c.setRGB(r, g, b);
    return c;
  };
  // Prefer Kelvin curve when color_mode is color_temp (HA's synthetic rgb_color can be overly orange)
  if (attrs.color_mode === "color_temp" && Number.isFinite(attrs.color_temp_kelvin)) {
    return kelvinToRGB(attrs.color_temp_kelvin);
  }
  if (
    attrs.color_mode === "rgbww" &&
    Array.isArray(attrs.rgbww_color) &&
    attrs.rgbww_color.length === 5
  ) {
    const [rr, gg, bb, cw, ww] = attrs.rgbww_color;
    const r = Math.min(1, (rr + cw * 0.98 + ww * 1.0) / 255);
    const g = Math.min(1, (gg + cw * 0.99 + ww * 0.83) / 255);
    const b = Math.min(1, (bb + cw * 1.0 + ww * 0.62) / 255);
    return setSrgb(r, g, b);
  }
  if (Array.isArray(attrs.rgb_color) && attrs.rgb_color.length === 3) {
    return setSrgb(attrs.rgb_color[0] / 255, attrs.rgb_color[1] / 255, attrs.rgb_color[2] / 255);
  }
  if (Array.isArray(attrs.hs_color) && attrs.hs_color.length === 2) {
    return hsToRGB(attrs.hs_color[0], attrs.hs_color[1]);
  }
  if (Array.isArray(attrs.xy_color) && attrs.xy_color.length === 2) {
    return xyToRGB(attrs.xy_color[0], attrs.xy_color[1]);
  }
  if (Number.isFinite(attrs.color_temp_kelvin)) {
    return kelvinToRGB(attrs.color_temp_kelvin);
  }
  if (Number.isFinite(attrs.color_temp) && attrs.color_temp > 0) {
    return kelvinToRGB(1000000 / attrs.color_temp);
  }
  return kelvinToRGB(2850);
}

// Gently lift saturation only for vivid RGB/HS/XY colors; never crush color_temp or near-white lights to yellow
function vividColor(col, stateObj = null) {
  if (stateObj?.attributes?.color_mode === "color_temp") {
    return col.clone();
  }
  const hsl = { h: 0, s: 0, l: 0 };
  col.getHSL(hsl);
  if (hsl.s < 0.25) return col.clone();
  return new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.18), hsl.l);
}

function getLightBrightness(stateObj) {
  if (!stateObj || stateObj.state !== "on") return 0;
  const b = stateObj.attributes?.brightness;
  if (Number.isFinite(b)) return Math.pow(Math.max(0.02, Math.min(1, b / 255)), 0.85);
  return 1.0;
}

// Stevens' power law curve so PWM WLED pucks at 25% (brightness: 64) still read richly like real photos
function getWledBrightness(stateObj) {
  if (!stateObj || stateObj.state !== "on") return 0;
  const b = stateObj.attributes?.brightness;
  if (Number.isFinite(b)) return Math.pow(Math.max(0.02, Math.min(1, b / 255)), 0.48);
  return 1.0;
}

function resolveEntityState(states, primaryId, fallbackIds = null) {
  const list = [primaryId, ...(Array.isArray(fallbackIds) ? fallbackIds : [])].filter(Boolean);
  let onWithBright = null;
  let firstOn = null;
  for (const id of list) {
    const s = states?.[id];
    if (!s || s.state !== "on") continue;
    if (!firstOn) firstOn = s;
    if (Number.isFinite(s.attributes?.brightness) && !onWithBright) {
      onWithBright = s;
    }
  }
  return onWithBright || firstOn || states?.[primaryId] || null;
}

function tileBoxUVs(geo, w, h, d, tileSize = 3.6) {
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    if (nx > 0.5) {
      uv.setXY(i, (pos.getZ(i) + d / 2) / tileSize, (pos.getY(i) + h / 2) / tileSize);
    } else if (ny > 0.5) {
      uv.setXY(i, (pos.getX(i) + w / 2) / tileSize, (pos.getZ(i) + d / 2) / tileSize);
    } else {
      uv.setXY(i, (pos.getX(i) + w / 2) / tileSize, (pos.getY(i) + h / 2) / tileSize);
    }
  }
  uv.needsUpdate = true;
}

function buildWallBox(length, height, thickness, material, isExternal = false, castShadow = false) {
  const geo = new THREE.BoxGeometry(length, height, thickness);
  if (isExternal) {
    tileBoxUVs(geo, length, height, thickness, 3.6);
  }
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

function makeTiledBox(w, h, d, mat, tileSize = 3.6, castShadow = true) {
  const geo = new THREE.BoxGeometry(w, h, d);
  tileBoxUVs(geo, w, h, d, tileSize);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

function scaleShapeUVs(geo, tileSize = 3.6) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) / tileSize, uv.getY(i) / tileSize);
  }
  uv.needsUpdate = true;
}

function makeSolidWallMaterials(baseMat, extMat, isExternal, extOnPosZ = true) {
  if (!isExternal) return baseMat;
  return extOnPosZ
    ? [extMat, extMat, baseMat, baseMat, extMat, baseMat]
    : [extMat, extMat, baseMat, baseMat, baseMat, extMat];
}

function buildRoofSlope(xMin, xMax, z1, y1, z2, y2, thickness, mat, tileSize = 4.2) {
  const lenZ = Math.hypot(z2 - z1, y2 - y1);
  const w = xMax - xMin;
  const angle = Math.atan2(y2 - y1, z2 - z1);
  const geo = new THREE.BoxGeometry(w, thickness, lenZ);
  tileBoxUVs(geo, w, thickness, lenZ, tileSize);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((xMin + xMax) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
  mesh.rotation.x = -angle;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildRakeTrim(xCenter, z1, y1, z2, y2, thicknessX, heightY, mat) {
  const len = Math.hypot(z2 - z1, y2 - y1);
  const angle = Math.atan2(y2 - y1, z2 - z1);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(thicknessX, heightY, len), mat);
  mesh.position.set(xCenter, (y1 + y2) / 2, (z1 + z2) / 2);
  mesh.rotation.x = -angle;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Extrude a 2D [z, y] polygon along the X axis centered at xCenter.
 * With rotation.y = -Math.PI/2, shape (x, y) maps to world (z, y) and local z maps to world -x.
 */
function buildExtrudedZYPolygon(xCenter, pts, thicknessX, mat) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thicknessX, bevelEnabled: false });
  geo.translate(0, 0, -thicknessX / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.y = -Math.PI / 2;
  mesh.position.set(xCenter, 0, 0);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Continuous mitered gambrel bargeboard / rake trim extruded across X.
 * outerPts: 5 [z, y] points ordered from back eave (-Z) to front eave (+Z).
 */
function buildMiteredGambrelRakeTrim(xCenter, outerPts, boardH, thicknessX, eaveBottomY, mat) {
  const intersectLines = (p1, d1, p2, d2) => {
    const det = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(det) < 1e-6) return [p2[0], p2[1]];
    const dz = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const t = (dz * d2[1] - dy * d2[0]) / det;
    return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
  };

  const segDirs = [];
  const innerOrigin = [];
  for (let i = 0; i < outerPts.length - 1; i++) {
    const a = outerPts[i];
    const b = outerPts[i + 1];
    const dz = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dz, dy) || 1;
    const tz = dz / len;
    const ty = dy / len;
    // Inward/downward unit normal (since dz > 0, -tz < 0 so normal points downward)
    const nz = ty;
    const ny = -tz;
    segDirs.push([tz, ty]);
    innerOrigin.push([a[0] + nz * boardH, a[1] + ny * boardH]);
  }

  const I1 = intersectLines(innerOrigin[0], segDirs[0], innerOrigin[1], segDirs[1]);
  const I2 = intersectLines(innerOrigin[1], segDirs[1], innerOrigin[2], segDirs[2]);
  const I3 = intersectLines(innerOrigin[2], segDirs[2], innerOrigin[3], segDirs[3]);

  const iStart = innerOrigin[0];
  const dStart = segDirs[0];
  const tStart = Math.abs(dStart[1]) > 1e-6 ? (eaveBottomY - iStart[1]) / dStart[1] : 0;
  const I0 = [iStart[0] + tStart * dStart[0], eaveBottomY];

  const iEnd = innerOrigin[3];
  const dEnd = segDirs[3];
  const tEnd = Math.abs(dEnd[1]) > 1e-6 ? (eaveBottomY - iEnd[1]) / dEnd[1] : 0;
  const I4 = [iEnd[0] + tEnd * dEnd[0], eaveBottomY];

  const E0 = [outerPts[0][0], eaveBottomY];
  const E4 = [outerPts[4][0], eaveBottomY];

  const poly = [
    E0,
    outerPts[0],
    outerPts[1],
    outerPts[2],
    outerPts[3],
    outerPts[4],
    E4,
    I4,
    I3,
    I2,
    I1,
    I0,
  ];
  return buildExtrudedZYPolygon(xCenter, poly, thicknessX, mat);
}

/**
 * 3-sided pitched hip roof attached to a main house wall (supports +X and -X bump-outs),
 * complete with boxed white cornice/soffit, crown moulding lip, planar slate UVs,
 * and crisp dark-metal hip/ridge flashing caps.
 */
function buildAttachedHipRoof({
  xWall,
  xOut,
  zMin,
  zMax,
  yEave,
  yPeak,
  hipInset,
  fasciaH = 0.45,
  trimMat,
  slateMat,
  darkMetalMat,
  tileSize = 4.0,
}) {
  const group = new THREE.Group();
  const isPosX = xOut > xWall;
  const xWallIn = isPosX ? xWall - 0.25 : xWall + 0.25;
  const roofW = Math.abs(xOut - xWallIn);
  const roofD = zMax - zMin;
  const midX = (xOut + xWallIn) / 2;
  const midZ = (zMin + zMax) / 2;

  // Boxed white soffit / fascia cornice
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(roofW, fasciaH, roofD), trimMat);
  fascia.position.set(midX, yEave - fasciaH / 2, midZ);
  fascia.castShadow = true;
  fascia.receiveShadow = true;
  group.add(fascia);

  // Upper stepped crown moulding lip projecting +0.10 ft on the 3 exposed sides
  const lipH = 0.13;
  const lipY = yEave - lipH / 2;
  const lipOut = 0.10;
  const lipFront = new THREE.Mesh(new THREE.BoxGeometry(roofW + lipOut, lipH, lipOut + 0.14), trimMat);
  lipFront.position.set(midX + (isPosX ? lipOut / 2 : -lipOut / 2), lipY, zMax + lipOut / 2 - 0.04);
  const lipBack = new THREE.Mesh(new THREE.BoxGeometry(roofW + lipOut, lipH, lipOut + 0.14), trimMat);
  lipBack.position.set(midX + (isPosX ? lipOut / 2 : -lipOut / 2), lipY, zMin - lipOut / 2 + 0.04);
  const lipSide = new THREE.Mesh(new THREE.BoxGeometry(lipOut + 0.14, lipH, roofD + lipOut * 2), trimMat);
  lipSide.position.set(xOut + (isPosX ? lipOut / 2 - 0.04 : -lipOut / 2 + 0.04), lipY, midZ);
  group.add(lipFront, lipBack, lipSide);

  // 3-sided pitched hip roof vertices
  const A = [xWallIn, yEave, zMax];
  const B = [xOut, yEave, zMax];
  const C = [xOut, yEave, zMin];
  const D = [xWallIn, yEave, zMin];
  const E = [xWallIn, yPeak, zMax - hipInset];
  const F = [xWallIn, yPeak, zMin + hipInset];

  const positions = [];
  const uvs = [];

  const pushTri = (p1, p2, p3, uvFn) => {
    for (const p of [p1, p2, p3]) {
      positions.push(p[0], p[1], p[2]);
      const [u, v] = uvFn(p);
      uvs.push(u, v);
    }
  };

  const uvFront = (p) => [p[0] / tileSize, Math.hypot(p[1] - yEave, p[2] - zMax) / tileSize];
  const uvBack = (p) => [p[0] / tileSize, Math.hypot(p[1] - yEave, p[2] - zMin) / tileSize];
  const uvOuter = (p) => [p[2] / tileSize, Math.hypot(p[1] - yEave, p[0] - xOut) / tileSize];

  if (isPosX) {
    pushTri(A, B, E, uvFront);
    pushTri(C, D, F, uvBack);
    pushTri(B, C, F, uvOuter);
    pushTri(B, F, E, uvOuter);
  } else {
    pushTri(B, A, E, uvFront);
    pushTri(D, C, F, uvBack);
    pushTri(C, B, E, uvOuter);
    pushTri(C, E, F, uvOuter);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  const roofMesh = new THREE.Mesh(geo, slateMat);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  group.add(roofMesh);

  // Crisp hip-ridge & flashing cap beams
  const addCapBeam = (pStart, pEnd) => {
    const a = new THREE.Vector3(pStart[0], pStart[1] + 0.04, pStart[2]);
    const b = new THREE.Vector3(pEnd[0], pEnd[1] + 0.04, pEnd[2]);
    const len = a.distanceTo(b);
    if (len < 0.05) return;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.16), darkMetalMat);
    beam.position.copy(a).add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a).normalize();
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    group.add(beam);
  };
  addCapBeam(B, E);
  addCapBeam(C, F);
  addCapBeam(E, F);

  return group;
}

/**
 * Upright half-moon arched gable window (flat horizontal sill on bottom, curved arch on TOP!)
 * with white arch frame ring, sill bar, glass pane, and 3 radial muntin spokes.
 */
function buildUprightHalfMoonWindow(xPos, ySill, zCenter, radius, facing, trimMat, glassMat, depth = 0.26) {
  const g = new THREE.Group();
  g.position.set(xPos, ySill, zCenter);
  // Orient local XY plane onto world YZ plane facing +/-X
  g.rotation.y = facing > 0 ? Math.PI / 2 : -Math.PI / 2;

  // Outer white arch casing
  const outer = new THREE.Shape();
  outer.absarc(0, 0, radius, 0, Math.PI, false);
  outer.lineTo(-radius, 0);
  outer.closePath();

  const innerHole = new THREE.Path();
  innerHole.absarc(0, 0, radius - 0.24, 0, Math.PI, false);
  innerHole.lineTo(-(radius - 0.24), 0.14);
  innerHole.closePath();
  outer.holes.push(innerHole);

  const frameMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(outer, { depth, bevelEnabled: false }),
    trimMat
  );
  frameMesh.position.z = -depth / 2;
  g.add(frameMesh);

  // Flat white horizontal sill bar along the bottom
  const sill = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 2 + 0.36, 0.24, depth + 0.1),
    trimMat
  );
  sill.position.set(0, 0.04, 0);
  g.add(sill);

  // Upright semicircular glass pane
  const paneShape = new THREE.Shape();
  paneShape.absarc(0, 0, radius - 0.22, 0, Math.PI, false);
  paneShape.closePath();
  const paneMat = glassMat.clone();
  paneMat.side = THREE.DoubleSide;
  const paneMesh = new THREE.Mesh(new THREE.ShapeGeometry(paneShape, 18), paneMat);
  paneMesh.position.z = 0;
  g.add(paneMesh);

  // Radial sunburst muntins (45°, 90°, 135°)
  for (const deg of [45, 90, 135]) {
    const rad = (deg * Math.PI) / 180;
    const spokeLen = radius - 0.24;
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, spokeLen, Math.min(depth * 0.65, 0.22)),
      trimMat
    );
    spoke.position.set(
      Math.cos(rad) * (spokeLen / 2),
      Math.sin(rad) * (spokeLen / 2),
      0
    );
    spoke.rotation.z = rad - Math.PI / 2;
    g.add(spoke);
  }

  return g;
}

function extractNormalizedSubGeometry(geo, start, count, wantUV) {
  if (!geo || !geo.attributes?.position) return null;
  const posAttr = geo.attributes.position;
  let normAttr = geo.attributes.normal;
  if (!normAttr) {
    geo.computeVertexNormals();
    normAttr = geo.attributes.normal;
  }
  const uvAttr = wantUV ? geo.attributes.uv : null;
  const idx = geo.index;

  const totalCount = idx ? idx.count : posAttr.count;
  const s = start == null ? 0 : Math.max(0, start);
  const c = count == null ? totalCount - s : Math.max(0, Math.min(count, totalCount - s));
  if (c <= 0) return null;

  const positions = new Float32Array(c * 3);
  const normals = new Float32Array(c * 3);
  const uvs = wantUV ? new Float32Array(c * 2) : null;

  for (let i = 0; i < c; i++) {
    const vi = idx ? idx.getX(s + i) : s + i;
    positions[i * 3] = posAttr.getX(vi);
    positions[i * 3 + 1] = posAttr.getY(vi);
    positions[i * 3 + 2] = posAttr.getZ(vi);
    normals[i * 3] = normAttr.getX(vi);
    normals[i * 3 + 1] = normAttr.getY(vi);
    normals[i * 3 + 2] = normAttr.getZ(vi);
    if (uvs && uvAttr) {
      uvs[i * 2] = uvAttr.getX(vi);
      uvs[i * 2 + 1] = uvAttr.getY(vi);
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  if (uvs) out.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return out;
}

export class HouseScene {
  constructor(houseData, interiorOverrides = {}, options = {}) {
    this.houseData = houseData;
    this.overrides = interiorOverrides || {};
    this.options = options;

    this.textures = createTextureLibrary({ isLow: options.quality === "low" });
    this.furnPalette = createFurniturePalette(this.textures);
    this.root = new THREE.Group();
    this.houseGroup = new THREE.Group();
    this.root.add(this.houseGroup);

    this.floorGroups = [];
    this.floorInteriorGroups = [];
    this.exteriorGroup = new THREE.Group();
    this.siteGroup = new THREE.Group();
    this.houseGroup.add(this.exteriorGroup);
    this.root.add(this.siteGroup);

    this.interactiveMeshes = [];
    this.roomEntries = new Map();
    this.sensorWindows = [];
    this.doorIndicators = [];
    this.deviceIndicators = [];
    this.exteriorLights = [];
    this.wledRuns = [];
    this.porchGlassMat = null;
    this.isAnimating = false;
    this.isRobotAnimating = false;
    this._robotRig = null;
    this._robotState = {
      active: false,
      floorIndex: DOCK_BOT_POSE.floorIndex,
      targetX: DOCK_BOT_POSE.x,
      targetZ: DOCK_BOT_POSE.z,
      targetRotY: DOCK_BOT_POSE.rotY,
      patrol: false,
      patrolCenterX: DOCK_BOT_POSE.x,
      patrolCenterZ: DOCK_BOT_POSE.z,
      patrolRadius: 1.3,
    };
    this.roborockTracker = new RoborockTracker(houseData, options.onAsyncUpdate);
    this._env = { isNight: false, isDusk: false };
    this._lastStates = null;
    this.lightFixtures = [];
    this.lightPool = [];
    this.windowGlows = [];
    this._lampRegistry = new Map();
    this._lastHass = null;
    this.cameraPins = [];
    this.acFans = [];
    this.atticExtWalls = [];
    this.floor2CornerStubs = [];
    this.floor2SideWallSolids = [];
    this._roomWallMatCache = new Map();
    this._floorDrywallMats = new Map();

    this.heatmapUniforms = createHeatmapUniforms();
    this.floorHeatmapUniforms = this.houseData.floors.map((f) => ({
      uFloorDeltaY: { value: 0.0 },
      uFloorIndex: { value: f.index },
      uFloorFade: { value: 1.0 },
    }));
    this.extFadeUniforms = { uFloorFade: { value: 1.0 } };
    this.siteFadeUniforms = { uFloorFade: { value: 1.0 } };
    this._groupTransitions = [];
    this.seasonMode = options.season || "auto";
    this.showCompass = options.showCompass !== false;
    this.showSunArc = options.showSunArc !== false;
    this.showVehicles = options.showVehicles !== false;
    this.showCameraFov = options.showCameraFov !== false;
    this.showWeather = options.showWeather !== false;
    this._previewMinutes = null;
    this._selectedAreaId = null;
    this._forest = null;
    this._vehicles = null;
    this._evCable = null;
    this._spanDockedPlug = null;
    this._compass = null;
    this._fovCones = null;
    this._energyFlow = null;
    this._solarPanelCells = [];
    this._pwActiveFlow = false;
    this._gridActiveFlow = false;
    this._pwStormWatch = false;
    this._gridOutage = false;
    this._weather = null;
    this._groundMat = null;
    this.speakerIndicators = [];
    this._solarRatio = 0;
    this._evCharging = false;
    this._evConnected = false;
    this._evTargetWorld = new THREE.Vector3(-15.8, 1.6, 18.0);
    this._evMatrixWorld = new THREE.Matrix4();
    this._cameraAlertActive = false;
    this._weatherKind = "clear";
    this._lastSunInfo = { elevation: 35, azimuth: 190, sunriseMin: 432, sunsetMin: 976, isNight: false, isDusk: false };

    this.heatmapScale = options.heatmapScale || "adaptive";
    this.showHeatmapPins = options.showHeatmapPins !== false;
    this.heatmapInfo = {
      active: false,
      min: 60,
      max: 72,
      rawMin: null,
      rawMax: null,
      sensorCount: 0,
      scale: this.heatmapScale,
    };
    this.tempSensors = this._resolveTempSensors(options.heatmapSensors, options.includeMsr2);
    this.sensorPins = [];

    this.currentView = options.defaultView || "exterior";
    this.heatmapMode = false;
    this.lightingMode = options.lightingMode || "auto";

    this._initMaterials();
    this._buildLightsAndSky();
    this._buildFloors();
    this._buildSensorPins();
    this._buildRoborockRig();
    this._buildExteriorArchitecture();
    this._buildSiteAndBackyard();
    this._buildCameraPins();
    if (this.options.quality === "low") {
      this._downgradeMaterialsForLowQuality();
      this._mergeStaticMeshes();
    }
    this._initFadeBindings();
  }

  _initMaterials() {
    this.mats = {
      brick: new THREE.MeshStandardMaterial({
        map: this.textures.brick,
        roughness: 0.88,
        metalness: 0.02,
      }),
      slate: new THREE.MeshStandardMaterial({
        map: this.textures.slate,
        roughness: 0.72,
        metalness: 0.08,
      }),
      clapboard: new THREE.MeshStandardMaterial({
        map: this.textures.clapboard,
        roughness: 0.78,
        metalness: 0.02,
      }),
      concrete: new THREE.MeshStandardMaterial({
        map: this.textures.concrete,
        roughness: 0.92,
        metalness: 0.02,
      }),
      trim: new THREE.MeshStandardMaterial({
        color: COLOR_CREAM_TRIM,
        roughness: 0.55,
        metalness: 0.02,
      }),
      drywall: new THREE.MeshStandardMaterial({
        color: COLOR_DRYWALL,
        roughness: 0.88,
        metalness: 0.0,
      }),
      drywallAlt: new THREE.MeshStandardMaterial({
        color: COLOR_DRYWALL_ALT,
        roughness: 0.9,
        metalness: 0.0,
      }),
      darkMetal: new THREE.MeshStandardMaterial({
        color: 0x26292e,
        roughness: 0.35,
        metalness: 0.7,
      }),
      stainless: new THREE.MeshStandardMaterial({
        color: 0xcbd0d6,
        roughness: 0.28,
        metalness: 0.78,
      }),
      copper: new THREE.MeshStandardMaterial({
        color: 0xb8734b,
        roughness: 0.32,
        metalness: 0.82,
      }),
      slateHearth: new THREE.MeshStandardMaterial({
        color: 0x2b2d30,
        roughness: 0.65,
        metalness: 0.12,
      }),
      fireboxDark: new THREE.MeshStandardMaterial({
        color: 0x111214,
        roughness: 0.92,
      }),
      darkWood: new THREE.MeshStandardMaterial({
        color: 0x453022,
        roughness: 0.62,
      }),
      cabinet: new THREE.MeshStandardMaterial({
        color: 0xeeebe5,
        roughness: 0.5,
        metalness: 0.04,
      }),
      countertop: new THREE.MeshStandardMaterial({
        map: this.textures.darkGranite,
        roughness: 0.28,
        metalness: 0.1,
      }),
      butcherBlock: new THREE.MeshStandardMaterial({
        map: this.textures.butcherBlock,
        roughness: 0.52,
        metalness: 0.02,
      }),
      porcelain: new THREE.MeshStandardMaterial({
        color: 0xf6f6f4,
        roughness: 0.2,
        metalness: 0.05,
      }),
      solarPanel: new THREE.MeshStandardMaterial({
        color: 0x0e1622,
        roughness: 0.18,
        metalness: 0.68,
      }),
      solarFrame: new THREE.MeshStandardMaterial({
        color: 0x4b5563,
        roughness: 0.38,
        metalness: 0.65,
      }),
      wood: new THREE.MeshStandardMaterial({
        map: this.textures.wood,
        roughness: 0.78,
        metalness: 0.02,
      }),
      mudStepTread: new THREE.MeshStandardMaterial({
        map: this.textures.wood,
        color: 0x523728,
        roughness: 0.72,
        metalness: 0.03,
      }),
      redDeckBase: new THREE.MeshStandardMaterial({
        color: 0x7c342b,
        roughness: 0.78,
      }),
      glass: new THREE.MeshStandardMaterial({
        color: 0x8fb9d6,
        transparent: true,
        opacity: 0.44,
        roughness: 0.08,
        metalness: 0.15,
      }),
      slab: new THREE.MeshStandardMaterial({
        color: 0x5c5b57,
        roughness: 0.9,
      }),
      brickStep: new THREE.MeshStandardMaterial({
        map: this.textures.brick,
        color: 0xc47560,
        roughness: 0.85,
      }),
      stoneWall: new THREE.MeshStandardMaterial({
        color: 0x9b9891,
        roughness: 0.9,
      }),
      peaGravel: new THREE.MeshStandardMaterial({
        map: this.textures.peaGravel,
        roughness: 0.95,
        metalness: 0.0,
      }),
      mulch: new THREE.MeshStandardMaterial({
        map: this.textures.mulch,
        roughness: 0.96,
        metalness: 0.0,
      }),
      hemlockTimber: new THREE.MeshStandardMaterial({
        map: this.textures.hemlockTimber,
        roughness: 0.86,
        metalness: 0.0,
      }),
      retainingBlock: new THREE.MeshStandardMaterial({
        map: this.textures.retainingBlock,
        roughness: 0.92,
        metalness: 0.0,
      }),
      paverWalkway: new THREE.MeshStandardMaterial({
        map: this.textures.paverWalkway,
        roughness: 0.88,
        metalness: 0.0,
      }),
      navyChair: new THREE.MeshStandardMaterial({
        color: 0x263547,
        roughness: 0.75,
      }),
      powerwall: new THREE.MeshStandardMaterial({
        color: 0xf1f3f5,
        roughness: 0.26,
        metalness: 0.15,
      }),
    };
  }

  _resolveTempSensors(customSensors, includeMsr2 = false) {
    const base =
      Array.isArray(customSensors) && customSensors.length
        ? customSensors
        : DEFAULT_TEMP_SENSORS;
    return base
      .filter((s) => s && s.entity_id && Array.isArray(s.pos) && s.pos.length === 3)
      .map((s) => ({
        ...s,
        enabled:
          s.type === "msr2" && includeMsr2
            ? true
            : s.enabled !== false,
      }));
  }

  _getFloorHeatmapUniforms(floorIndex) {
    if (!this.floorHeatmapUniforms[floorIndex]) {
      this.floorHeatmapUniforms[floorIndex] = {
        uFloorDeltaY: { value: 0.0 },
        uFloorIndex: { value: floorIndex },
        uFloorFade: { value: 1.0 },
      };
    }
    return this.floorHeatmapUniforms[floorIndex];
  }

  /**
   * Clone shared materials per top-level animated group so each floor/exterior/site
   * owns an independent uFloorFade uniform without compiling extra shader programs.
   */
  _bindGroupFadeMaterials(group, fadeUniforms) {
    if (!group || !fadeUniforms?.uFloorFade) return;
    const matMap = new Map();
    const wrap = (mat) => {
      if (!mat) return mat;
      // Skip additive sprites/glows/lines or already-bound materials targeting this exact uniform
      if (mat.isSpriteMaterial || mat.isLineBasicMaterial || mat.isPointsMaterial) return mat;
      if (mat.blending === THREE.AdditiveBlending) return mat;
      if (mat.userData?.fadeGroupRef === fadeUniforms.uFloorFade) return mat;
      if (mat.userData?.heatmapPatched) return mat;
      if (!matMap.has(mat)) {
        const cloned = mat.clone();
        cloned.userData = {
          ...(mat.userData || {}),
          fadeGroupRef: fadeUniforms.uFloorFade,
          floorFadePatched: false,
          heatmapPatched: false,
        };
        patchMaterialWithFloorFade(cloned, fadeUniforms);
        matMap.set(mat, cloned);
      }
      return matMap.get(mat);
    };
    group.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      if (obj.userData?.skipFloorFade) return;
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(wrap);
      } else {
        obj.material = wrap(obj.material);
      }
    });
  }

  _mergeStaticGroup(rootGroup, protectedMeshes, protectedAncestors, { ignoreRootVisibility = false } = {}) {
    if (!rootGroup) return;
    if (!ignoreRootVisibility && !rootGroup.visible) return;
    rootGroup.updateMatrixWorld(true);
    const invRoot = rootGroup.matrixWorld.clone().invert();
    const relMatrix = new THREE.Matrix4();

    const candidates = [];
    const hasProtectedOrHiddenAncestor = (obj) => {
      let cur = obj.parent;
      while (cur && cur !== rootGroup) {
        if (!cur.visible) return true;
        if (protectedAncestors.has(cur)) return true;
        cur = cur.parent;
      }
      return false;
    };

    rootGroup.traverse((obj) => {
      if (!obj.isMesh || obj.isInstancedMesh || obj.isSprite || obj.isLine || obj.isPoints) return;
      if (!obj.visible) return;
      if (!obj.geometry || !obj.material) return;
      if (protectedMeshes.has(obj)) return;
      if (hasProtectedOrHiddenAncestor(obj)) return;

      relMatrix.multiplyMatrices(invRoot, obj.matrixWorld);
      if (relMatrix.determinant() <= 1e-9) return;

      const geo = obj.geometry;
      if (Array.isArray(obj.material)) {
        const groups = geo.groups || [];
        if (!groups.length) return;
        for (const grp of groups) {
          const mat = obj.material[grp.materialIndex];
          if (!mat || mat.transparent === true) return;
        }
      } else {
        if (obj.material.transparent === true) return;
      }

      candidates.push({ mesh: obj, matrix: relMatrix.clone() });
    });

    if (!candidates.length) return;

    // Bucket by exact material object identity -> shadow/UV flags
    const bucketsByMat = new Map();
    const getBucket = (mat, castShadow, receiveShadow, hasUV) => {
      let sub = bucketsByMat.get(mat);
      if (!sub) {
        sub = new Map();
        bucketsByMat.set(mat, sub);
      }
      const key = `${castShadow ? 1 : 0}_${receiveShadow ? 1 : 0}_${hasUV ? 1 : 0}`;
      let b = sub.get(key);
      if (!b) {
        b = { mat, castShadow, receiveShadow, hasUV, items: [], fromMultiMat: false };
        sub.set(key, b);
      }
      return b;
    };

    for (const c of candidates) {
      const { mesh, matrix } = c;
      const geo = mesh.geometry;
      const hasUV = Boolean(geo.attributes?.uv);
      const castShadow = Boolean(mesh.castShadow);
      const receiveShadow = Boolean(mesh.receiveShadow);

      if (Array.isArray(mesh.material)) {
        for (const grp of geo.groups) {
          const mat = mesh.material[grp.materialIndex];
          const subGeo = extractNormalizedSubGeometry(geo, grp.start, grp.count, hasUV);
          if (!subGeo) continue;
          subGeo.applyMatrix4(matrix);
          const b = getBucket(mat, castShadow, receiveShadow, hasUV);
          b.fromMultiMat = true;
          b.items.push({ mesh, geo: subGeo });
        }
      } else {
        const subGeo = extractNormalizedSubGeometry(geo, null, null, hasUV);
        if (!subGeo) continue;
        subGeo.applyMatrix4(matrix);
        const b = getBucket(mesh.material, castShadow, receiveShadow, hasUV);
        b.items.push({ mesh, geo: subGeo });
      }
    }

    const consumedMeshes = new Set();
    const replacedGeos = new Set();

    for (const sub of bucketsByMat.values()) {
      for (const b of sub.values()) {
        if (!b.fromMultiMat && b.items.length < 2) {
          for (const it of b.items) it.geo.dispose();
          continue;
        }
        const geoms = b.items.map((it) => it.geo);
        const merged = mergeGeometries(geoms, false);
        for (const g of geoms) g.dispose();
        if (!merged) continue;

        const mergedMesh = new THREE.Mesh(merged, b.mat);
        mergedMesh.castShadow = b.castShadow;
        mergedMesh.receiveShadow = b.receiveShadow;
        mergedMesh.name = "merged_static";
        rootGroup.add(mergedMesh);

        for (const it of b.items) {
          consumedMeshes.add(it.mesh);
          if (it.mesh.geometry) replacedGeos.add(it.mesh.geometry);
        }
      }
    }

    for (const m of consumedMeshes) {
      m.parent?.remove(m);
    }

    if (replacedGeos.size > 0) {
      const stillUsedGeos = new Set();
      this.root.traverse((o) => {
        if (o.geometry) stillUsedGeos.add(o.geometry);
      });
      for (const g of replacedGeos) {
        if (!stillUsedGeos.has(g)) g.dispose();
      }
    }
  }

  _mergeStaticMeshes() {
    const protectedMeshes = new Set([
      ...this.interactiveMeshes,
      ...this.floor2CornerStubs,
      ...this.floor2SideWallSolids,
    ]);
    for (const entry of this.roomEntries.values()) {
      for (const m of entry.meshes || []) protectedMeshes.add(m);
    }
    for (const sw of this.sensorWindows) {
      if (sw.sashMesh) protectedMeshes.add(sw.sashMesh);
    }
    for (const di of this.doorIndicators) {
      if (di.panelMesh) protectedMeshes.add(di.panelMesh);
    }
    for (const fx of this.lightFixtures) {
      if (fx.splashMesh) protectedMeshes.add(fx.splashMesh);
    }

    const protectedAncestors = new Set([
      ...this.atticExtWalls,
      ...this.floorInteriorGroups,
    ]);
    if (this._robotRig?.group) protectedAncestors.add(this._robotRig.group);
    if (this._vehicles?.ev9?.group) protectedAncestors.add(this._vehicles.ev9.group);
    if (this._vehicles?.tacoma?.group) protectedAncestors.add(this._vehicles.tacoma.group);
    if (this._evCable?.group) protectedAncestors.add(this._evCable.group);
    if (this._energyFlow?.group) protectedAncestors.add(this._energyFlow.group);
    if (this._spanDockedPlug) protectedAncestors.add(this._spanDockedPlug);
    if (this._compass?.group) protectedAncestors.add(this._compass.group);
    if (this._fovCones?.cones) {
      for (const c of this._fovCones.cones) {
        if (c.group) protectedAncestors.add(c.group);
      }
    }
    for (const p of this.sensorPins) {
      if (p.group) protectedAncestors.add(p.group);
    }

    // 1. Floor exterior shells (interiorGroup excluded via protectedAncestors)
    for (const fg of this.floorGroups) {
      this._mergeStaticGroup(fg, protectedMeshes, protectedAncestors);
    }

    // 2. Floor interior groups (exclude the interiorGroup itself from protectedAncestors)
    for (const ig of this.floorInteriorGroups) {
      if (!ig) continue;
      const localProtected = new Set(protectedAncestors);
      localProtected.delete(ig);
      this._mergeStaticGroup(ig, protectedMeshes, localProtected);
    }

    // 3. Exterior architecture group
    this._mergeStaticGroup(this.exteriorGroup, protectedMeshes, protectedAncestors);

    // 4. Site group (vehicles, compass, cable, FOV cones remain protected)
    this._mergeStaticGroup(this.siteGroup, protectedMeshes, protectedAncestors);

    // 5. Static opaque parts inside Kia EV9 & Toyota Tacoma (clickable hulls stay protected)
    if (this._vehicles?.ev9?.group) {
      const localProtected = new Set(protectedAncestors);
      localProtected.delete(this._vehicles.ev9.group);
      this._mergeStaticGroup(this._vehicles.ev9.group, protectedMeshes, localProtected, {
        ignoreRootVisibility: true,
      });
    }
    if (this._vehicles?.tacoma?.group) {
      const localProtected = new Set(protectedAncestors);
      localProtected.delete(this._vehicles.tacoma.group);
      this._mergeStaticGroup(this._vehicles.tacoma.group, protectedMeshes, localProtected, {
        ignoreRootVisibility: true,
      });
    }
  }

  _downgradeMaterialsForLowQuality() {
    const converted = new Map();
    const convertMat = (m) => {
      if (!m || (!m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial)) return m;
      if (converted.has(m)) return converted.get(m);
      const lam = new THREE.MeshLambertMaterial({
        color: m.color ? m.color.clone() : 0xffffff,
        map: m.map || null,
        emissive: m.emissive ? m.emissive.clone() : 0x000000,
        emissiveIntensity: m.emissiveIntensity ?? 1,
        transparent: Boolean(m.transparent),
        opacity: m.opacity ?? 1,
        side: m.side ?? THREE.FrontSide,
        depthWrite: m.depthWrite !== false,
        polygonOffset: Boolean(m.polygonOffset),
        polygonOffsetFactor: m.polygonOffsetFactor ?? 0,
        polygonOffsetUnits: m.polygonOffsetUnits ?? 0,
        flatShading: Boolean(m.flatShading),
        vertexColors: Boolean(m.vertexColors),
        toneMapped: m.toneMapped !== false,
        alphaTest: m.alphaTest ?? 0,
      });
      const hmArgs = m.userData?._heatmapArgs;
      if (hmArgs) {
        patchMaterialWithHeatmap(lam, hmArgs.sharedUniforms, hmArgs.floorUniforms, {
          ...hmArgs.surfaceConfig,
          enableFloorFade: false,
        });
      }
      converted.set(m, lam);
      return lam;
    };

    const remap = (m) => (m && converted.get(m)) || m;

    this.root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(convertMat);
      } else {
        obj.material = convertMat(obj.material);
      }
    });

    if (this.mats) {
      for (const k of Object.keys(this.mats)) {
        this.mats[k] = remap(this.mats[k]);
      }
    }
    this._groundMat = remap(this._groundMat);
    this.porchGlassMat = remap(this.porchGlassMat);
    for (const fx of this.lightFixtures || []) {
      if (fx.bulbMat) fx.bulbMat = remap(fx.bulbMat);
    }
    for (const ext of this.exteriorLights || []) {
      if (Array.isArray(ext.mats)) ext.mats = ext.mats.map(remap);
    }
    for (const wg of this.windowGlows || []) {
      wg.glassMat = remap(wg.glassMat);
    }
    for (const sw of this.sensorWindows || []) {
      sw.glassMat = remap(sw.glassMat);
    }
    for (const di of this.doorIndicators || []) {
      di.indicatorMat = remap(di.indicatorMat);
    }
    for (const ac of this.acFans || []) {
      ac.mat = remap(ac.mat);
    }
    for (const dev of this.deviceIndicators || []) {
      dev.mat = remap(dev.mat);
    }
    for (const sp of this.speakerIndicators || []) {
      sp.mat = remap(sp.mat);
    }
    for (const pin of this.sensorPins || []) {
      pin.sphereMat = remap(pin.sphereMat);
    }
    if (this._robotRig?.ringMat) {
      this._robotRig.ringMat = remap(this._robotRig.ringMat);
    }
    const ev9 = this._vehicles?.ev9;
    if (ev9) {
      if (ev9.cabinGlowMat) ev9.cabinGlowMat = remap(ev9.cabinGlowMat);
      if (ev9.portLedMat) ev9.portLedMat = remap(ev9.portLedMat);
      if (ev9.drlMat) ev9.drlMat = remap(ev9.drlMat);
      if (ev9.amberMat) ev9.amberMat = remap(ev9.amberMat);
      if (ev9.tailMat) ev9.tailMat = remap(ev9.tailMat);
    }

    for (const oldMat of converted.keys()) {
      oldMat.dispose();
    }
  }

  _initFadeBindings() {
    const useFade = this.options.quality !== "low";
    this._groupTransitions = [];
    for (let i = 0; i < this.floorGroups.length; i++) {
      const fg = this.floorGroups[i];
      const u = this._getFloorHeatmapUniforms(i);
      if (useFade) this._bindGroupFadeMaterials(fg, u);
      this._groupTransitions.push({
        key: `floor_${i}`,
        group: fg,
        uniforms: u,
        y: fg.position.y,
        ty: fg.position.y,
        fade: 1,
        tfade: 1,
        trueFloorY: this.houseData.floors[i]?.floorY || 0,
      });
    }
    if (useFade) this._bindGroupFadeMaterials(this.exteriorGroup, this.extFadeUniforms);
    this._groupTransitions.push({
      key: "exterior",
      group: this.exteriorGroup,
      uniforms: this.extFadeUniforms,
      y: 0,
      ty: 0,
      fade: 1,
      tfade: 1,
      trueFloorY: 0,
    });
    if (useFade) this._bindGroupFadeMaterials(this.siteGroup, this.siteFadeUniforms);
    this._groupTransitions.push({
      key: "site",
      group: this.siteGroup,
      uniforms: this.siteFadeUniforms,
      y: 0,
      ty: 0,
      fade: 1,
      tfade: 1,
      trueFloorY: 0,
    });
  }

  _getFloorDrywallAltMat(floorIndex = 0) {
    if (!this._floorDrywallMats.has(floorIndex)) {
      const mat = this.mats.drywallAlt.clone();
      patchMaterialWithHeatmap(
        mat,
        this.heatmapUniforms,
        this._getFloorHeatmapUniforms(floorIndex),
        { albedoMix: 0.5, emissiveGain: 0.36, enableFloorFade: this.options.quality !== "low" }
      );
      this._floorDrywallMats.set(floorIndex, mat);
    }
    return this._floorDrywallMats.get(floorIndex);
  }

  _getWallColorMat(hex, floorIndex = 0) {
    const key = `${floorIndex}:${hex || "default"}`;
    if (!this._roomWallMatCache.has(key)) {
      const mat = new THREE.MeshStandardMaterial({
        color: hex ? new THREE.Color(hex) : COLOR_DRYWALL,
        roughness: hex ? 0.86 : 0.88,
        metalness: 0.0,
      });
      patchMaterialWithHeatmap(
        mat,
        this.heatmapUniforms,
        this._getFloorHeatmapUniforms(floorIndex),
        { albedoMix: 0.5, emissiveGain: 0.36, enableFloorFade: this.options.quality !== "low" }
      );
      this._roomWallMatCache.set(key, mat);
    }
    return this._roomWallMatCache.get(key);
  }

  _findClosestRoomColor(px, pz, floor) {
    const colors = this.overrides?.roomColors || {};
    for (const sp of floor.spaces || []) {
      if (pointInPolygon2D(px, pz, sp.polygon)) {
        return sp.isCloset ? "#e6e2da" : colors[sp.area_id] || null;
      }
    }
    let best = null;
    let bestD = Infinity;
    for (const sp of floor.spaces || []) {
      if (sp.isCloset) continue;
      const d = distToPolygonEdges2D(px, pz, sp.polygon);
      if (d < bestD) {
        bestD = d;
        best = sp.area_id;
      }
    }
    return best ? colors[best] || null : null;
  }

  _probeRoomSideColor(px, pz, nx, nz, sideSign, floor) {
    // Master Bedroom accent wall: ONLY the headboard wall at Z ≈ 1.375 facing +Z into Master Bedroom
    if (
      floor.index === 2 &&
      Math.abs(nz) > 0.7 &&
      Math.abs(pz - 1.375) < 0.55 &&
      px >= 2.15 &&
      px <= 14.0 &&
      nz * sideSign > 0.5
    ) {
      return this.overrides?.accentWalls?.master_bedroom || "#4f5878";
    }
    const colors = this.overrides?.roomColors || {};
    // Probe 0.65 ft then 1.25 ft along side normal so thick walls never misclassify
    for (const dist of [0.65, 1.25]) {
      const qx = px + nx * sideSign * dist;
      const qz = pz + nz * sideSign * dist;
      for (const sp of floor.spaces || []) {
        if (pointInPolygon2D(qx, qz, sp.polygon)) {
          return sp.isCloset ? "#e6e2da" : colors[sp.area_id] || null;
        }
      }
    }
    const qx = px + nx * sideSign * 0.9;
    const qz = pz + nz * sideSign * 0.9;
    return this._findClosestRoomColor(qx, qz, floor);
  }

  _computeWallColorSpans(startX, startZ, wallAngle, length, floor, isExternal, extOnPosZ, extMat) {
    const nx = -Math.sin(wallAngle);
    const nz = Math.cos(wallAngle);
    const ux = Math.cos(wallAngle);
    const uz = Math.sin(wallAngle);
    const step = 0.25;
    const samples = [];
    for (let d = 0; d <= length; d += step) {
      const dd = Math.min(length, d);
      const px = startX + ux * (dd + Math.min(step * 0.5, length - dd));
      const pz = startZ + uz * (dd + Math.min(step * 0.5, length - dd));
      let cPos, cNeg;
      if (isExternal) {
        const inSign = extOnPosZ ? -1 : 1;
        const inHex = this._probeRoomSideColor(px, pz, nx, nz, inSign, floor);
        cPos = extOnPosZ ? "__EXT__" : inHex || "#f0ebe3";
        cNeg = extOnPosZ ? inHex || "#f0ebe3" : "__EXT__";
      } else {
        cPos = this._probeRoomSideColor(px, pz, nx, nz, 1, floor) || "#f0ebe3";
        cNeg = this._probeRoomSideColor(px, pz, nx, nz, -1, floor) || "#f0ebe3";
      }
      samples.push({ d: dd, key: `${cPos}|${cNeg}`, cPos, cNeg });
    }
    const spans = [];
    const dwAlt = this._getFloorDrywallAltMat(floor.index);
    const makeMat = (cPos, cNeg) => {
      if (isExternal) {
        const inHex = extOnPosZ ? cNeg : cPos;
        const intMat = this._getWallColorMat(inHex, floor.index);
        return makeSolidWallMaterials(intMat, extMat, true, extOnPosZ);
      }
      const mPos = this._getWallColorMat(cPos, floor.index);
      const mNeg = this._getWallColorMat(cNeg, floor.index);
      return [dwAlt, dwAlt, dwAlt, dwAlt, mPos, mNeg];
    };
    for (const s of samples) {
      const last = spans[spans.length - 1];
      if (!last || last.key !== s.key) {
        if (last) last.d1 = s.d;
        spans.push({
          d0: s.d,
          d1: length,
          key: s.key,
          mat: makeMat(s.cPos, s.cNeg),
        });
      }
    }
    if (!spans.length) {
      return [{ d0: 0, d1: length, mat: makeMat("#f0ebe3", "#f0ebe3") }];
    }
    spans[spans.length - 1].d1 = length;
    return spans;
  }

  _buildLightsAndSky() {
    this.hemiLight = new THREE.HemisphereLight(0xdcebff, 0x586352, 0.98);
    this.root.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 1.55);
    this.sunLight.position.set(28, 42, 34);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 140;
    const d = 42;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.root.add(this.sunLight);

    if (this.options.quality === "low") {
      this.fillLight = null;
    } else {
      this.fillLight = new THREE.DirectionalLight(0xc2d4f0, 0.48);
      this.fillLight.position.set(-28, 22, -26);
      this.root.add(this.fillLight);
    }

    // Pre-allocated fixed PointLight pool (zero dynamic shader recompiles, RPi 4 friendly!)
    const poolSize = this.options.quality === "low" ? 2 : this.options.quality === "high" ? 12 : 9;
    for (let i = 0; i < poolSize; i++) {
      const pl = new THREE.PointLight(0xffe0b2, 0, 20, 1.65);
      pl.castShadow = false;
      pl.position.set(0, 10, 0);
      this.root.add(pl);
      this.lightPool.push(pl);
    }
  }

  _getRoomMaterial(space, floorIndex = 0) {
    const fm = this.overrides?.floorMaterials?.[space.area_id];
    let map = this.textures.hardwood;
    let color = 0xe8d9c5;
    let roughness = 0.62;

    if (fm && this.textures[fm]) {
      map = this.textures[fm];
      color = 0xffffff;
      roughness = fm.includes("carpet") ? 0.96 : fm.includes("Tile") ? 0.42 : fm === "concrete" ? 0.88 : 0.6;
    } else if (space.area_id === "downstairs_bath" || space.area_id === "upstairs_bath") {
      map = this.textures.whiteMosaicTile;
      color = 0xffffff;
      roughness = 0.4;
    } else if (space.area_id === "basement_exercise_area" || space.area_id === "workshop") {
      map = this.textures.concrete;
      color = 0xc5c2bc;
      roughness = 0.88;
    }

    const mat = new THREE.MeshStandardMaterial({
      color,
      map,
      roughness,
      metalness: 0.02,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
    });
    patchMaterialWithHeatmap(
      mat,
      this.heatmapUniforms,
      this._getFloorHeatmapUniforms(floorIndex),
      { albedoMix: 0.62, emissiveGain: 0.56, enableFloorFade: this.options.quality !== "low" }
    );
    return mat;
  }

  _registerDevice(mesh, entityId, label, kind = "device", statusMat = null, popupKey = null) {
    if (!mesh || !entityId) return;
    mesh.userData = {
      type: "device",
      entity_id: entityId,
      label: label || entityId,
      popupKey: popupKey || kind,
    };
    this.interactiveMeshes.push(mesh);
    if (statusMat) {
      if (kind === "speaker") {
        this.speakerIndicators.push({ entity_id: entityId, mat: statusMat });
      } else {
        this.deviceIndicators.push({ entity_id: entityId, kind, mat: statusMat });
      }
    }
  }

  _registerLightTarget(mesh, entityId, label, popupKey = null, embedEntities = null) {
    if (!mesh || !entityId) return;
    mesh.userData = {
      type: "light",
      entity_id: entityId,
      label: label || entityId,
      popupKey: popupKey || entityId,
      embedEntities: Array.isArray(embedEntities) && embedEntities.length ? embedEntities : [entityId],
    };
    this.interactiveMeshes.push(mesh);
  }

  _buildFloors() {
    for (const floor of this.houseData.floors) {
      const group = new THREE.Group();
      group.name = `floor_${floor.id}`;
      group.position.y = floor.floorY;
      group.userData = { floorIndex: floor.index, floorId: floor.id };

      const interiorGroup = new THREE.Group();
      interiorGroup.name = `floor_${floor.id}_interior`;
      group.add(interiorGroup);
      this.floorInteriorGroups[floor.index] = interiorGroup;

      // 1. Per-room subfloor slab (kept on outer floor group to prevent window gaps)
      for (const space of floor.spaces) {
        const subShape = polyToShape(space.polygon);
        const subGeo = new THREE.ExtrudeGeometry(subShape, { depth: 0.14, bevelEnabled: false });
        subGeo.rotateX(-Math.PI / 2);
        const slab = new THREE.Mesh(subGeo, this.mats.slab);
        slab.position.y = -0.14;
        slab.receiveShadow = true;
        group.add(slab);
      }

      // 2. Room floor polygons (outer floor group for exterior click-to-room) + interior furniture/structures
      for (const space of floor.spaces) {
        const shape = polyToShape(space.polygon);
        const geo = new THREE.ShapeGeometry(shape);
        const mat = this._getRoomMaterial(space, floor.index);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = space.isCloset ? 0.015 : 0.022;
        mesh.receiveShadow = true;
        mesh.userData = {
          type: "room",
          area_id: space.area_id,
          roomName: space.name,
          floorIndex: floor.index,
          areaSqFt: space.areaSqFt,
        };
        group.add(mesh);
        this.interactiveMeshes.push(mesh);

        if (!space.isCloset) {
          this._registerRoomSpace(floor, space, mesh);
        }

        for (const furn of space.fixedFurniture || []) {
          const fm = this._buildFixedFurniture(furn, floor.ceilingHeight, space.area_id, floor.index);
          if (fm) interiorGroup.add(fm);
        }

        const movable = buildRoomFurniture(
          space,
          floor,
          this.furnPalette,
          (m, id, lbl, k, mat, pk) => this._registerDevice(m, id, lbl, k, mat, pk),
          (entityId, shadeMat, pos) => this._registerLampShade(entityId, shadeMat, floor.index, pos)
        );
        if (movable) interiorGroup.add(movable);

        for (const st of space.fixedStructures || []) {
          const sm = this._buildFixedStructure(st, floor.ceilingHeight, floor.index, space.area_id);
          if (sm) interiorGroup.add(sm);
        }
      }

      // 3. Attic interior brick gable + upright half-moon window (visible in Attic cutaway!)
      if (floor.index === 3) {
        const leftAtticWin = buildUprightHalfMoonWindow(
          -14.2, 2.0, 0.05, 1.45, -1, this.mats.trim, this.mats.glass, 0.62
        );
        const rightAtticWin = buildUprightHalfMoonWindow(
          13.8, 2.0, 0.05, 1.45, 1, this.mats.trim, this.mats.glass, 0.62
        );
        group.add(leftAtticWin, rightAtticWin);
      }

      // 4. Walls split cleanly around door & window openings
      for (const wall of floor.walls.external) {
        group.add(this._buildWallWithOpenings(wall, floor, true));
      }
      for (const wall of floor.walls.internal) {
        interiorGroup.add(this._buildWallWithOpenings(wall, floor, false));
      }

      this.floorGroups.push(group);
      this.houseGroup.add(group);
    }
  }

  _buildSensorPins() {
    const sphereGeo = new THREE.SphereGeometry(0.32, 14, 14);
    const ringGeo = new THREE.TorusGeometry(0.38, 0.055, 8, 22);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });

    for (const sensor of this.tempSensors) {
      if (!sensor.enabled) continue;
      const fg = this.floorInteriorGroups[sensor.floorIndex] || this.floorGroups[sensor.floorIndex];
      if (!fg) continue;

      const group = new THREE.Group();
      group.position.set(sensor.pos[0], sensor.pos[1], sensor.pos[2]);
      group.visible = false;

      const sphereMat = new THREE.MeshStandardMaterial({
        color: 0x28c76f,
        emissive: new THREE.Color(0x28c76f),
        emissiveIntensity: 0.85,
        roughness: 0.25,
        metalness: 0.1,
      });
      const sphere = new THREE.Mesh(sphereGeo, sphereMat);
      sphere.userData = {
        type: "device",
        entity_id: sensor.entity_id,
        label: `${sensor.label} (${String(sensor.type || "sensor").toUpperCase()})`,
        popupKey: sensor.entity_id,
      };
      this.interactiveMeshes.push(sphere);

      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;

      group.add(sphere, ring);
      fg.add(group);
      this.sensorPins.push({ sensor, group, sphereMat });
    }
  }

  _buildRoborockRig() {
    const rig = buildRoborockRobot(
      this.furnPalette,
      (m, id, lbl, k, mat, pk) => this._registerDevice(m, id, lbl, k, mat, pk)
    );
    rig.group.position.set(DOCK_BOT_POSE.x, 0, DOCK_BOT_POSE.z);
    rig.group.rotation.y = DOCK_BOT_POSE.rotY;
    const f1 =
      this.floorInteriorGroups[DOCK_BOT_POSE.floorIndex] ||
      this.floorGroups[DOCK_BOT_POSE.floorIndex];
    if (f1) f1.add(rig.group);
    this._robotRig = {
      ...rig,
      currentFloor: DOCK_BOT_POSE.floorIndex,
    };
  }

  _updateRoborockAnimating() {
    const rs = this._robotState;
    const isExt = this.currentView === "exterior" || this.currentView === "back";
    const fg = this.floorGroups[rs.floorIndex];
    this.isRobotAnimating = Boolean(rs.active && fg && fg.visible && !isExt);
  }

  _updateRoborock(hass) {
    if (!this._robotRig || !this.roborockTracker) return;
    const pose = this.roborockTracker.update(hass);
    const rs = this._robotState;
    const rig = this._robotRig;

    // Reparent robot to the active floor group & snap immediately on floor change
    if (rig.currentFloor !== pose.floorIndex) {
      const targetFloor =
        this.floorInteriorGroups[pose.floorIndex] || this.floorGroups[pose.floorIndex];
      if (targetFloor) {
        targetFloor.add(rig.group);
        rig.currentFloor = pose.floorIndex;
        rig.group.position.set(pose.x, 0, pose.z);
        if (pose.rotY !== null && pose.rotY !== undefined) {
          rig.group.rotation.y = pose.rotY;
        }
      }
    }

    const wasActive = rs.active;
    rs.active = pose.active;
    rs.status = pose.status;
    rs.floorIndex = pose.floorIndex;
    rs.targetX = pose.x;
    rs.targetZ = pose.z;
    rs.targetRotY = pose.rotY;
    rs.patrol = Boolean(pose.patrol);
    rs.patrolCenterX = pose.x;
    rs.patrolCenterZ = pose.z;
    rs.patrolRadius = pose.patrolRadius || 1.3;

    if (!pose.active) {
      rig.group.position.set(DOCK_BOT_POSE.x, 0, DOCK_BOT_POSE.z);
      rig.group.rotation.y = DOCK_BOT_POSE.rotY;
      rig.haloMesh.visible = false;
      rig.ringMat.color.setHex(0x22c55e);
      rig.ringMat.emissive.setHex(0x22c55e);
      rig.ringMat.emissiveIntensity = 0.45;
    } else {
      // Snap on initial transition out of dock if far from target
      if (!wasActive) {
        rig.group.position.set(pose.x, 0, pose.z);
        if (pose.rotY !== null && pose.rotY !== undefined) {
          rig.group.rotation.y = pose.rotY;
        }
      }
      rig.haloMesh.visible = true;
      const isAlert = pose.status === "paused" || pose.status === "error";
      const hex = isAlert ? 0xf59e0b : 0x38bdf8;
      rig.ringMat.color.setHex(hex);
      rig.ringMat.emissive.setHex(hex);
      rig.ringMat.emissiveIntensity = 1.25;
      rig.haloMat.color.setHex(hex);
    }

    this._updateRoborockAnimating();
  }

  /** Advance live Roborock gliding / patrol orbit / halo pulse. Returns true if updated. */
  tickRobot(nowMs) {
    if (!this._robotRig || !this.isRobotAnimating) return false;
    const rs = this._robotState;
    const rig = this._robotRig;
    const t = nowMs / 1000;

    let tx = rs.targetX;
    let tz = rs.targetZ;
    let tRot = rs.targetRotY;

    if (rs.patrol && rs.status !== "paused" && rs.status !== "error") {
      // Gentle figure-8 patrol orbit inside the current room fallback
      const r = rs.patrolRadius;
      const w = 0.42;
      const ox = Math.sin(t * w) * r;
      const oz = Math.sin(t * w * 2) * (r * 0.52);
      const vx = Math.cos(t * w) * r * w;
      const vz = Math.cos(t * w * 2) * (r * 0.52) * w * 2;
      tx = rs.patrolCenterX + ox;
      tz = rs.patrolCenterZ + oz;
      tRot = Math.atan2(vx, vz);
    }

    const alpha = 0.14;
    rig.group.position.x += (tx - rig.group.position.x) * alpha;
    rig.group.position.z += (tz - rig.group.position.z) * alpha;

    if (tRot !== null && tRot !== undefined && Number.isFinite(tRot)) {
      let diff = tRot - rig.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rig.group.rotation.y += diff * alpha;
    }

    // Pulse cyan/amber floor halo ring smoothly
    const pulse = (Math.sin(t * 3.2) + 1) * 0.5;
    const s = 0.95 + pulse * 0.3;
    rig.haloMesh.scale.set(s, s, 1);
    rig.haloMat.opacity = 0.25 + pulse * 0.4;
    return true;
  }

  _registerRoomSpace(floor, space, floorMesh) {
    const id = space.area_id;
    if (!this.roomEntries.has(id)) {
      this.roomEntries.set(id, {
        area_id: id,
        name: space.name,
        floorIndex: floor.index,
        areaSqFt: space.areaSqFt,
        center: new THREE.Vector3(space.centroid[0], floor.floorY + 3.2, space.centroid[1]),
        localCenter: new THREE.Vector3(space.centroid[0], 0, space.centroid[1]),
        meshes: [],
        fixtureMats: [],
      });
    }
    const entry = this.roomEntries.get(id);
    entry.meshes.push(floorMesh);
  }

  _registerLampShade(entityId, shadeMat, floorIndex, pos) {
    if (!entityId || !shadeMat) return;
    this._lampRegistry.set(entityId, { shadeMat, floorIndex, pos });
  }

  _buildRoomLightFixtures() {
    // Exact physical light positions per floor (local floor coordinates)
    const fixtures = [
      // Basement (Floor 0)
      { entity_id: "light.basement_exercise_area_main_lights", floorIndex: 0, pos: [7.5, 6.9, -4.5], radius: 22, scale: 1.0, kind: "ceiling", area_id: "basement_exercise_area" },
      { entity_id: "light.basement_stairs_main_lights", floorIndex: 0, pos: [-12.2, 6.6, 8.2], radius: 13, scale: 0.72, kind: "ceiling", area_id: "basement_exercise_area" },
      { entity_id: "light.workshop_main_lights", floorIndex: 0, pos: [-4.8, 6.9, -7.2], radius: 18, scale: 0.9, kind: "ceiling", area_id: "workshop" },
      { entity_id: "light.basement_storage_room_lights", floorIndex: 0, pos: [18.5, 6.9, 5.2], radius: 18, scale: 0.85, kind: "ceiling", area_id: "basement_storage" },

      // 1st Floor (Floor 1)
      { entity_id: "light.front_foyer_pendants", floorIndex: 1, pos: [-7.8, 7.0, 7.6], radius: 15, scale: 0.82, kind: "pendant", area_id: "front_foyer" },
      { entity_id: "light.main_stairs_main_lights", floorIndex: 1, pos: [-12.4, 7.2, 4.2], radius: 14, scale: 0.7, kind: "ceiling", area_id: "front_foyer" },
      { entity_id: "light.kitchen_main_lights", floorIndex: 1, pos: [-5.2, 7.7, -8.5], radius: 20, scale: 0.95, kind: "ceiling", area_id: "kitchen" },
      { entity_id: "light.kitchen_island_pendants", floorIndex: 1, pos: [-8.7, 6.0, -5.3], radius: 14, scale: 0.9, kind: "pendant", area_id: "kitchen" },
      { entity_id: "light.dining_room_chandelier", floorIndex: 1, pos: [8.2, 6.1, -5.8], radius: 18, scale: 0.95, kind: "pendant", area_id: "dining_room" },
      { entity_id: "light.buffet_lamp", floorIndex: 1, pos: [12.75, 4.05, -0.8], radius: 10, scale: 0.58, kind: "lamp", area_id: "dining_room" },
      { entity_id: "light.hue_color_lamp_1", floorIndex: 1, pos: [5.2, 7.6, 5.8], radius: 22, scale: 1.0, kind: "ceiling", area_id: "living_room" },
      { entity_id: "light.table_lamp", floorIndex: 1, pos: [1.55, 3.65, 8.0], radius: 12, scale: 0.68, kind: "lamp", area_id: "living_room" },

      // 2nd Floor (Floor 2)
      { entity_id: "light.master_bedroom_main_lights", floorIndex: 2, pos: [7.4, 7.2, 6.2], radius: 20, scale: 0.95, kind: "ceiling", area_id: "master_bedroom" },
      { entity_id: "light.lamp", floorIndex: 2, pos: [11.6, 2.35, 2.5], radius: 10, scale: 0.62, kind: "lamp", area_id: "master_bedroom" },
      { entity_id: "light.bedroom_1_main_lights", floorIndex: 2, pos: [8.4, 7.2, -6.2], radius: 17, scale: 0.9, kind: "ceiling", area_id: "maggie_s_room" },
      { entity_id: "light.bookshelf_lamp", floorIndex: 2, pos: [13.06, 3.05, -4.6], radius: 10, scale: 0.58, kind: "lamp", area_id: "maggie_s_room" },
      { entity_id: "light.maggie_s_closet_lights", floorIndex: 2, pos: [3.2, 6.8, -1.8], radius: 8, scale: 0.45, kind: "ceiling", area_id: "maggie_s_room" },
      { entity_id: "light.bedroom_2_main_lights", floorIndex: 2, pos: [-9.0, 7.2, -6.2], radius: 17, scale: 0.9, kind: "ceiling", area_id: "max_s_room" },
      { entity_id: "light.bookshelf_lamp_2", floorIndex: 2, pos: [-8.4, 2.95, -0.18], radius: 10, scale: 0.58, kind: "lamp", area_id: "max_s_room" },
      { entity_id: "light.office_main_lights", floorIndex: 2, pos: [-6.8, 7.2, 7.8], radius: 16, scale: 0.9, kind: "ceiling", area_id: "office" },
      { entity_id: "light.upstairs_hallway_main_lights", floorIndex: 2, pos: [-2.5, 7.2, 2.5], radius: 14, scale: 0.72, kind: "ceiling", area_id: "upstairs_hallway" },

      // Attic (Floor 3)
      { entity_id: "light.bedroom_3_main_lights", floorIndex: 3, pos: [4.5, 5.1, 0.5], radius: 22, scale: 0.95, kind: "ceiling", area_id: "madeleine_s_room" },
      { entity_id: "light.bedroom_3_stairs", floorIndex: 3, pos: [-9.2, 4.9, 1.5], radius: 13, scale: 0.7, kind: "ceiling", area_id: "madeleine_s_room" },
      { entity_id: "light.hue_color_lamp_2", floorIndex: 3, pos: [3.1, 3.35, -1.32], radius: 13, scale: 0.72, kind: "lamp", area_id: "madeleine_s_room" },
    ];

    for (const fx of fixtures) {
      const fg = this.floorInteriorGroups[fx.floorIndex] || this.floorGroups[fx.floorIndex];
      if (!fg) continue;

      let bulbMat = null;
      if (fx.kind === "lamp") {
        bulbMat = this._lampRegistry.get(fx.entity_id)?.shadeMat || null;
      }
      if (!bulbMat) {
        bulbMat = new THREE.MeshStandardMaterial({
          color: 0xfff8eb,
          emissive: new THREE.Color(0xffe1aa),
          emissiveIntensity: 0,
          roughness: 0.25,
        });
        const radius = fx.kind === "pendant" ? 0.34 : 0.42;
        const height = fx.kind === "pendant" ? 0.28 : 0.14;
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(radius, radius * 0.85, height, 12),
          bulbMat
        );
        disc.position.set(fx.pos[0], fx.pos[1], fx.pos[2]);
        fg.add(disc);
      }

      // Soft additive radial light-splash pool on floor below fixture
      const splashDiam = Math.max(6.5, fx.radius * 0.78);
      const splashMat = new THREE.MeshBasicMaterial({
        map: this.textures.lightGlow,
        color: 0xffe0b2,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const splashMesh = new THREE.Mesh(new THREE.PlaneGeometry(splashDiam, splashDiam), splashMat);
      splashMesh.rotation.x = -Math.PI / 2;
      splashMesh.position.set(fx.pos[0], 0.055, fx.pos[2]);
      splashMesh.visible = false;
      fg.add(splashMesh);

      this.lightFixtures.push({
        entity_id: fx.entity_id,
        floorIndex: fx.floorIndex,
        area_id: fx.area_id,
        localPos: new THREE.Vector3(fx.pos[0], fx.pos[1], fx.pos[2]),
        radius: fx.radius,
        scale: fx.scale,
        isExterior: false,
        bulbMat,
        splashMat,
        splashMesh,
      });
    }

    // Register exterior PointLight emitters + soft ground washes so outdoor lights match night photos
    const extPools = [
      {
        entity_id: "light.front_porch",
        pos: [-7.8, 5.0, 17.4],
        radius: 22,
        decay: 1.45,
        scale: 0.56,
        splash: { pos: [-7.8, -1.03, 19.6], w: 14, d: 15, rotX: -Math.PI / 2, opacityScale: 0.42 },
      },
      {
        entity_id: "light.driveway_camera_floodlight_floodlight",
        fallback_ids: ["light.driveway_floodlight"],
        pos: [-23.0, 9.5, 13.5],
        radius: 62,
        decay: 1.08,
        scale: 2.15,
        splash: { pos: [-25.5, -1.03, 6.5], w: 34, d: 40, rotX: -Math.PI / 2, opacityScale: 0.38 },
      },
      {
        entity_id: "light.backyard_camera_floodlight_floodlight",
        fallback_ids: ["light.backyard_floodlight"],
        pos: [27.5, 8.2, -10.5],
        radius: 72,
        decay: 1.05,
        scale: 2.25,
        splash: { pos: [31.5, -7.6, -16.5], w: 42, d: 46, rotX: -Math.PI / 2 - 0.14, opacityScale: 0.35 },
      },
      {
        entity_id: "light.back_deck_deck_lights",
        pos: [13.75, 3.2, -17.2],
        radius: 26,
        decay: 1.42,
        scale: 0.9,
        splash: { pos: [13.75, -0.1, -17.2], w: 19, d: 10, rotX: -Math.PI / 2, opacityScale: 0.55 },
      },
      {
        entity_id: "light.backyard_switch_string_lights",
        fixedColor: 0xffbe6b,
        pos: [28.0, 2.6, -23.5],
        radius: 30,
        decay: 1.35,
        scale: 0.92,
      },
      {
        entity_id: "light.backyard_switch_string_lights",
        fixedColor: 0xffbe6b,
        pos: [33.5, 1.5, -32.0],
        radius: 48,
        decay: 1.22,
        scale: 1.15,
        splash: { pos: [35.0, -10.12, -30.5], w: 30, d: 28, rotX: -Math.PI / 2, opacityScale: 0.42 },
      },
      {
        entity_id: "light.outdoor_shower_string_lights",
        pos: [-1.3, -1.8, -15.3],
        radius: 20,
        decay: 1.4,
        scale: 0.95,
        splash: { pos: [-1.3, -8.02, -15.3], w: 9.5, d: 9.5, rotX: -Math.PI / 2, opacityScale: 0.55 },
      },
      {
        entity_id: "light.light_string_left_side",
        isWled: true,
        pos: [-17.5, 7.8, 5.2],
        radius: 26,
        decay: 1.45,
        scale: 0.56,
      },
      {
        entity_id: "light.light_string_right_side",
        isWled: true,
        pos: [6.0, 7.2, 14.0],
        radius: 34,
        decay: 1.38,
        scale: 0.42,
      },
      {
        entity_id: "light.light_string_right_side",
        isWled: true,
        pos: [21.5, 9.0, 4.5],
        radius: 30,
        decay: 1.38,
        scale: 0.42,
      },
    ];
    for (const ep of extPools) {
      let splashMat = null;
      let splashMesh = null;
      if (ep.splash) {
        splashMat = new THREE.MeshBasicMaterial({
          map: this.textures.lightGlow,
          color: ep.fixedColor || 0xffe0b2,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        });
        splashMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(ep.splash.w, ep.splash.d),
          splashMat
        );
        splashMesh.rotation.x = ep.splash.rotX;
        splashMesh.position.set(ep.splash.pos[0], ep.splash.pos[1], ep.splash.pos[2]);
        splashMesh.visible = false;
        this.siteGroup.add(splashMesh);
      }
      this.lightFixtures.push({
        entity_id: ep.entity_id,
        fallback_ids: ep.fallback_ids || null,
        fixedColor: ep.fixedColor ? new THREE.Color(ep.fixedColor) : null,
        isWled: Boolean(ep.isWled),
        opacityScale: ep.splash?.opacityScale ?? 1.0,
        floorIndex: -1,
        area_id: null,
        localPos: new THREE.Vector3(ep.pos[0], ep.pos[1], ep.pos[2]),
        radius: ep.radius,
        decay: ep.decay || 1.45,
        scale: ep.scale,
        isExterior: true,
        bulbMat: null,
        splashMat,
        splashMesh,
      });
    }
  }

  _flushPendingFixtures() {
    this._buildRoomLightFixtures();
  }

  _isInsideAnySpace(px, pz, floor) {
    for (const sp of floor.spaces || []) {
      if (pointInPolygon2D(px, pz, sp.polygon)) return true;
    }
    return false;
  }

  _buildWallWithOpenings(wall, floor, isExternal) {
    const group = new THREE.Group();
    let startX = wall.start[0];
    let startZ = wall.start[1];
    let endX = wall.end[0];
    let endZ = wall.end[1];
    let length = wall.length;
    let dOffset = 0;

    // 3o: Clip internal partition walls inside the exterior brick envelope so ZERO white drywall pokes out!
    if (!isExternal && length > 0.2) {
      const dx = (endX - startX) / length;
      const dz = (endZ - startZ) / length;
      const minX = floor.index >= 2 ? -13.92 : -22.0;
      const maxX = floor.index >= 2 ? 13.52 : 22.3;
      const minZ = floor.index === 3 ? -6.5 : -11.55;
      const maxZ = floor.index === 3 ? 7.0 : 11.65;

      let t0 = 0;
      let t1 = length;
      const clipRange = (p0, dir, lo, hi) => {
        if (Math.abs(dir) < 1e-5) return;
        const a = (lo - p0) / dir;
        const b = (hi - p0) / dir;
        const loT = Math.min(a, b);
        const hiT = Math.max(a, b);
        if (loT > t0) t0 = loT;
        if (hiT < t1) t1 = hiT;
      };
      // Only clip ends near the main gable brick walls on Floors 0-3
      clipRange(startX, dx, minX, maxX);
      clipRange(startZ, dz, minZ, maxZ);
      if (t1 - t0 < 0.08) return group;
      startX += dx * t0;
      startZ += dz * t0;
      endX = wall.start[0] + dx * t1;
      endZ = wall.start[1] + dz * t1;
      dOffset = t0;
      length = t1 - t0;
    }

    const thickness = wall.thickness;
    const floorH = floor.ceilingHeight;

    group.position.set(startX, 0, startZ);
    group.rotation.y = -wall.angle;

    // Exterior material: brick on ALL walls above basement EXCEPT the mudroom addition!
    let extMat = this.mats.brick;
    if (floor.index === 0) {
      extMat = this.mats.concrete;
    } else if (wall.materialTag === "mudroom_siding") {
      extMat = this.mats.clapboard;
    }

    const midX = (wall.start[0] + wall.end[0]) / 2;
    const midZ = (wall.start[1] + wall.end[1]) / 2;
    const nx = -Math.sin(wall.angle);
    const nz = Math.cos(wall.angle);

    let extOnPosZ = true;
    if (isExternal) {
      const insidePos = this._isInsideAnySpace(midX + nx * 0.9, midZ + nz * 0.9, floor);
      const insideNeg = this._isInsideAnySpace(midX - nx * 0.9, midZ - nz * 0.9, floor);
      if (insidePos !== insideNeg) {
        extOnPosZ = !insidePos;
      } else if (floor.bounds) {
        const fcx = (floor.bounds.minX + floor.bounds.maxX) / 2;
        const fcz = (floor.bounds.minZ + floor.bounds.maxZ) / 2;
        extOnPosZ = nx * (midX - fcx) + nz * (midZ - fcz) >= 0;
      }
    }
    const colorSpans = this._computeWallColorSpans(
      startX,
      startZ,
      wall.angle,
      length,
      floor,
      isExternal,
      extOnPosZ,
      extMat
    );

    if (floor.index === 3 && isExternal) {
      this.atticExtWalls.push(group);
    }

    const isFloor2SideGable =
      floor.index === 2 && isExternal && Math.abs(Math.sin(wall.angle)) > 0.7;

    const addSolidSegment = (x0, x1, y0, y1) => {
      const segH = y1 - y0;
      if (x1 - x0 <= 0.06 || segH <= 0.06) return;
      for (const span of colorSpans) {
        const a = Math.max(x0, span.d0);
        const b = Math.min(x1, span.d1);
        const segLen = b - a;
        if (segLen <= 0.04) continue;
        const m = buildWallBox(segLen, segH, thickness, span.mat, isExternal, isExternal);
        m.position.set(a + segLen / 2, y0 + segH / 2, 0);
        group.add(m);
        if (isFloor2SideGable) {
          this.floor2SideWallSolids.push(m);
        }
      }
    };

    const openings = (wall.openings || []).map((op) => ({
      ...op,
      dStart: op.dStart - dOffset,
      dEnd: op.dEnd - dOffset,
    }));
    let cursor = 0;
    const isAttic = floor.index === 3;
    // 3n: Extend Basement exterior concrete walls up to meet 1st-floor brick seamlessly;
    // extend 1st & 2nd floor exterior brick walls cleanly up into the roof soffits/overhangs (zero gap all around!)
    const wallTop = isAttic
      ? 5.2
      : floor.index === 0 && isExternal
      ? 8.32
      : floor.index === 1 && isExternal
      ? 8.72
      : floor.index === 2 && isExternal
      ? 8.35
      : floorH;

    for (const op of openings) {
      const s = Math.max(cursor, op.dStart);
      const e = Math.min(length, op.dEnd);
      if (s - cursor > 0.08) addSolidSegment(cursor, s, 0, wallTop);

      if (e > s) {
        const opW = e - s;
        const opMid = s + opW / 2;

        if (op.kind === "door") {
          const doorH = Math.min(wallTop - 0.3, floor.index === 3 ? 5.0 : 6.67);
          if (wallTop - doorH > 0.1) addSolidSegment(s, e, doorH, wallTop);

          const isFrench =
            (floor.index === 1 && op.area_id === "playroom") ||
            (floor.index === 1 && op.area_id === "living_room" && opW > 3.6) ||
            (floor.index === 0 && op.entry);

          if (op.entry || isFrench) {
            const doorPanel = new THREE.Mesh(
              new THREE.BoxGeometry(opW - 0.18, doorH - 0.1, 0.16),
              this.mats.trim
            );
            doorPanel.position.set(opMid, doorH / 2, 0);
            group.add(doorPanel);

            if (isFrench) {
              // Dual full-length French glass lites
              const gL = new THREE.Mesh(
                new THREE.BoxGeometry(opW * 0.38, doorH * 0.8, 0.2),
                this.mats.glass
              );
              gL.position.set(opMid - opW * 0.23, doorH * 0.52, 0);
              const gR = new THREE.Mesh(
                new THREE.BoxGeometry(opW * 0.38, doorH * 0.8, 0.2),
                this.mats.glass
              );
              gR.position.set(opMid + opW * 0.23, doorH * 0.52, 0);
              group.add(gL, gR);
            } else if (floor.index === 1 && op.area_id === "mudroom" && op.entry) {
              // Photo-matched 9-lite (3x3) mudroom door with crisp white muntin grid & dual lower raised panels
              const liteW = opW * 0.56;
              const liteH = doorH * 0.36;
              const liteCY = doorH * 0.67;
              const lite = new THREE.Mesh(
                new THREE.BoxGeometry(liteW, liteH, 0.2),
                this.mats.glass
              );
              lite.position.set(opMid, liteCY, 0);
              group.add(lite);

              const barThick = 0.045;
              const barDepth = 0.22;
              for (const f of [-1 / 6, 1 / 6]) {
                const vBar = new THREE.Mesh(
                  new THREE.BoxGeometry(barThick, liteH, barDepth),
                  this.mats.trim
                );
                vBar.position.set(opMid + f * liteW, liteCY, 0);
                const hBar = new THREE.Mesh(
                  new THREE.BoxGeometry(liteW, barThick, barDepth),
                  this.mats.trim
                );
                hBar.position.set(opMid, liteCY + f * liteH, 0);
                group.add(vBar, hBar);
              }
              // Two subtle lower panel trim frames matching exterior photo
              const pnlZ = isExternal ? (extOnPosZ ? 0.085 : -0.085) : 0.085;
              const pnlW = opW * 0.24;
              const pnlH = doorH * 0.30;
              const pnlCY = doorH * 0.26;
              for (const sgn of [-1, 1]) {
                const px = opMid + sgn * (opW * 0.17);
                const frameT = 0.05;
                const fTop = new THREE.Mesh(new THREE.BoxGeometry(pnlW, frameT, 0.03), this.mats.trim);
                fTop.position.set(px, pnlCY + pnlH / 2, pnlZ);
                const fBot = fTop.clone();
                fBot.position.y = pnlCY - pnlH / 2;
                const fL = new THREE.Mesh(new THREE.BoxGeometry(frameT, pnlH, 0.03), this.mats.trim);
                fL.position.set(px - pnlW / 2, pnlCY, pnlZ);
                const fR = fL.clone();
                fR.position.x = px + pnlW / 2;
                group.add(fTop, fBot, fL, fR);
              }
            } else {
              const lite = new THREE.Mesh(
                new THREE.BoxGeometry(opW * 0.55, doorH * 0.34, 0.2),
                this.mats.glass
              );
              lite.position.set(opMid, doorH * 0.68, 0);
              group.add(lite);
            }

            if (op.lock) {
              const indMat = new THREE.MeshStandardMaterial({
                color: 0x38bdf8,
                emissive: new THREE.Color(0x38bdf8),
                emissiveIntensity: 0.9,
              });
              const pin = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), indMat);
              pin.position.set(opMid + opW * 0.32, 3.6, isExternal ? (extOnPosZ ? 0.42 : -0.42) : 0.25);
              pin.userData = { type: "lock", lock: op.lock, label: op.label || "Entry Door", popupKey: "locks" };
              group.add(pin);
              this.interactiveMeshes.push(pin);
              this.doorIndicators.push({
                lock: op.lock,
                contact: op.contact,
                indicatorMat: indMat,
                panelMesh: doorPanel,
              });
            }
          } else if (op.operationType === "Swing" || op.operationType === "Fold") {
            const jambGeo = new THREE.BoxGeometry(0.12, doorH, thickness + 0.08);
            const jL = new THREE.Mesh(jambGeo, this.mats.trim);
            jL.position.set(s + 0.06, doorH / 2, 0);
            const jR = new THREE.Mesh(jambGeo, this.mats.trim);
            jR.position.set(e - 0.06, doorH / 2, 0);
            group.add(jL, jR);
          }
        } else if (op.kind === "window") {
          // 3j: Skip rectangular windows on Floor 3 (Attic) — ONLY upright half-moon gable windows belong here!
          if (floor.index === 3) {
            addSolidSegment(s, e, 0, wallTop);
            cursor = Math.max(cursor, e);
            continue;
          }

          let sillY = 2.6;
          let headY = 6.7;
          let isDiamond = false;
          let skipCenterMullion = false;

          const isLivingFrontWin = floor.index === 1 && op.area_id === "living_room";
          if (floor.index === 0) {
            sillY = 4.4;
            headY = 6.6;
          } else if (floor.index === 3) {
            sillY = 2.1;
            headY = Math.min(wallTop - 0.25, 4.7);
          } else if (floor.index === 2 && op.area_id === "upstairs_bath") {
            // Higher sill matching back.jpg
            sillY = 3.55;
            headY = 6.65;
          } else if (
            floor.index === 2 &&
            isExternal &&
            Math.abs(Math.sin(wall.angle)) <= 0.7 &&
            op.area_id !== "upstairs_bath"
          ) {
            // Raise front/back 2nd-floor windows cleanly above the steeper 1st-floor pent roof
            sillY = 3.05;
            headY = 7.05;
          } else if (floor.index === 1 && op.sensor === "binary_sensor.kitchen_window_sink_open") {
            sillY = 3.3;
            headY = 6.7;
          } else if (
            floor.index === 1 &&
            (op.area_id === "downstairs_bath" || op.area_id === "front_foyer")
          ) {
            // Compact square diamond-grid windows matching front_left2.jpg & downstairs_bath1.jpg!
            sillY = 3.6;
            headY = 6.0;
            isDiamond = true;
          } else if (isLivingFrontWin && opW > 4.0) {
            // Wide front Living Room picture window (fixed center pane, zero grids!)
            skipCenterMullion = true;
          }

          if (sillY > 0.1) addSolidSegment(s, e, 0, sillY);
          if (wallTop - headY > 0.1) addSolidSegment(s, e, headY, wallTop);

          const winH = Math.max(0.8, headY - sillY);
          const frameDepth = thickness + 0.12;
          const barThick = 0.18;
          const sideBarThick = isLivingFrontWin ? 0.22 : barThick;

          const topBar = new THREE.Mesh(
            new THREE.BoxGeometry(opW + 0.18, barThick, frameDepth),
            this.mats.trim
          );
          topBar.position.set(opMid, headY, 0);
          const botBar = new THREE.Mesh(
            new THREE.BoxGeometry(opW + 0.24, barThick + 0.04, frameDepth + 0.12),
            this.mats.trim
          );
          botBar.position.set(opMid, sillY, 0);
          const lBar = new THREE.Mesh(
            new THREE.BoxGeometry(sideBarThick, winH, frameDepth),
            this.mats.trim
          );
          lBar.position.set(s, sillY + winH / 2, 0);
          const rBar = new THREE.Mesh(
            new THREE.BoxGeometry(sideBarThick, winH, frameDepth),
            this.mats.trim
          );
          rBar.position.set(e, sillY + winH / 2, 0);
          group.add(topBar, botBar, lBar, rBar);

          if (isLivingFrontWin) {
            // Authentic 3-segment Living Room front window (NO Colonial grids/muntins!):
            // Large fixed center picture pane + narrower outward-opening casement sashes on each side.
            const clearW = Math.max(0.5, opW - sideBarThick);
            const clearH = Math.max(0.5, winH - barThick);
            if (opW > 4.0) {
              // Fixed center picture pane with slim inner glazing stop trim
              const stopT = 0.06;
              const stopD = thickness * 0.55;
              const topStop = new THREE.Mesh(new THREE.BoxGeometry(clearW, stopT, stopD), this.mats.trim);
              topStop.position.set(opMid, headY - barThick / 2 - stopT / 2, 0);
              const botStop = new THREE.Mesh(new THREE.BoxGeometry(clearW, stopT, stopD), this.mats.trim);
              botStop.position.set(opMid, sillY + barThick / 2 + stopT / 2, 0);
              const leftStop = new THREE.Mesh(new THREE.BoxGeometry(stopT, clearH, stopD), this.mats.trim);
              leftStop.position.set(opMid - clearW / 2 + stopT / 2, sillY + winH / 2, 0);
              const rightStop = new THREE.Mesh(new THREE.BoxGeometry(stopT, clearH, stopD), this.mats.trim);
              rightStop.position.set(opMid + clearW / 2 - stopT / 2, sillY + winH / 2, 0);
              group.add(topStop, botStop, leftStop, rightStop);
            } else {
              // Side operable casement window with distinct crisp white inner sash frame
              const sashT = 0.11;
              const sashD = thickness * 0.58;
              const topSash = new THREE.Mesh(new THREE.BoxGeometry(clearW, sashT, sashD), this.mats.trim);
              topSash.position.set(opMid, headY - barThick / 2 - sashT / 2, 0);
              const botSash = new THREE.Mesh(new THREE.BoxGeometry(clearW, sashT, sashD), this.mats.trim);
              botSash.position.set(opMid, sillY + barThick / 2 + sashT / 2, 0);
              const leftSash = new THREE.Mesh(new THREE.BoxGeometry(sashT, clearH, sashD), this.mats.trim);
              leftSash.position.set(opMid - clearW / 2 + sashT / 2, sillY + winH / 2, 0);
              const rightSash = new THREE.Mesh(new THREE.BoxGeometry(sashT, clearH, sashD), this.mats.trim);
              rightSash.position.set(opMid + clearW / 2 - sashT / 2, sillY + winH / 2, 0);
              // Subtle casement crank/lock hardware detail on lower inner stile
              const crankX = op.dStart < 17 ? opMid + clearW / 2 - sashT * 0.9 : opMid - clearW / 2 + sashT * 0.9;
              const crank = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, sashD + 0.12), this.mats.trim);
              crank.position.set(crankX, sillY + barThick / 2 + 0.55, 0);
              group.add(topSash, botSash, leftSash, rightSash, crank);
            }
          } else if (isDiamond) {
            // Diagonal diamond-grid 'X' muntins
            const diagLen = Math.hypot(opW - 0.16, winH - 0.16);
            const diagAng = Math.atan2(winH - 0.16, opW - 0.16);
            const d1 = new THREE.Mesh(new THREE.BoxGeometry(diagLen, 0.08, thickness * 0.45), this.mats.trim);
            d1.position.set(opMid, sillY + winH / 2, 0);
            d1.rotation.z = diagAng;
            const d2 = new THREE.Mesh(new THREE.BoxGeometry(diagLen, 0.08, thickness * 0.45), this.mats.trim);
            d2.position.set(opMid, sillY + winH / 2, 0);
            d2.rotation.z = -diagAng;
            group.add(d1, d2);
          } else if (floor.index === 1 || floor.index === 2) {
            // Colonial 6-over-1 double-hung window (grid on TOP sash ONLY, clean glass on bottom sash!)
            const muntinDepth = Math.min(thickness * 0.42, 0.14);
            const midY = sillY + winH * 0.5;
            const isPicWin = skipCenterMullion;

            const addDoubleHungGrid = (ux0, ux1) => {
              const uw = ux1 - ux0;
              const ucx = (ux0 + ux1) / 2;
              // Horizontal meeting rail separating upper & lower sash
              const meetRail = new THREE.Mesh(
                new THREE.BoxGeometry(uw, 0.12, muntinDepth + 0.04),
                this.mats.trim
              );
              meetRail.position.set(ucx, midY, 0);
              group.add(meetRail);

              // Top sash 6-lite grid (2 vertical muntins + 1 horizontal muntin)
              const topH = headY - midY;
              for (const frac of [1 / 3, 2 / 3]) {
                const vm = new THREE.Mesh(
                  new THREE.BoxGeometry(0.055, topH, muntinDepth),
                  this.mats.trim
                );
                vm.position.set(ux0 + uw * frac, midY + topH / 2, 0);
                group.add(vm);
              }
              const hm = new THREE.Mesh(
                new THREE.BoxGeometry(uw, 0.055, muntinDepth),
                this.mats.trim
              );
              hm.position.set(ucx, midY + topH * 0.5, 0);
              group.add(hm);
            };

            if (isPicWin) {
              // Wide Living Room front window: flanking 6-over-1 sashes around a clear center picture pane
              const sideW = opW * 0.25;
              for (const mX of [s + sideW, e - sideW]) {
                const post = new THREE.Mesh(
                  new THREE.BoxGeometry(0.14, winH, muntinDepth + 0.06),
                  this.mats.trim
                );
                post.position.set(mX, sillY + winH / 2, 0);
                group.add(post);
              }
              addDoubleHungGrid(s, s + sideW);
              addDoubleHungGrid(e - sideW, e);
            } else {
              const units = opW > 7.5 ? 3 : opW > 4.2 ? 2 : 1;
              const uw = opW / units;
              for (let u = 0; u < units; u++) {
                const ux0 = s + u * uw;
                const ux1 = ux0 + uw;
                addDoubleHungGrid(ux0, ux1);
                if (u > 0) {
                  const mull = new THREE.Mesh(
                    new THREE.BoxGeometry(0.14, winH, muntinDepth + 0.06),
                    this.mats.trim
                  );
                  mull.position.set(ux0, sillY + winH / 2, 0);
                  group.add(mull);
                }
              }
            }
          } else if (!skipCenterMullion) {
            const mullion = new THREE.Mesh(
              new THREE.BoxGeometry(0.1, winH, thickness * 0.45),
              this.mats.trim
            );
            mullion.position.set(opMid, sillY + winH / 2, 0);
            group.add(mullion);
          }

          const glassMat = op.sensor || (isExternal && op.area_id) ? this.mats.glass.clone() : this.mats.glass;
          const sash = new THREE.Mesh(
            new THREE.BoxGeometry(opW - 0.16, winH - 0.16, 0.08),
            glassMat
          );
          const closedY = sillY + winH / 2;
          sash.position.set(opMid, closedY, 0);
          group.add(sash);

          if (op.sensor) {
            this.sensorWindows.push({
              sensor: op.sensor,
              sashMesh: sash,
              glassMat,
              closedY,
              openOffset: winH * 0.36,
              area_id: op.area_id,
            });
          } else if (isExternal && op.area_id) {
            this.windowGlows.push({
              area_id: op.area_id,
              glassMat,
            });
          }
        }
      }

      cursor = Math.max(cursor, e);
    }

    if (length - cursor > 0.08) addSolidSegment(cursor, length, 0, wallTop);

    return group;
  }

  _buildFixedFurniture(furn, floorH, areaId, floorIndex = 0) {
    if (!furn.polygon || furn.polygon.length < 3) return null;
    const b = getBounds(furn.polygon);
    const cls = furn.class;
    const w = Math.max(0.25, b.w);
    const d = Math.max(0.25, b.d);

    let y = 0.02;
    let h = 2.8;
    let mat = this.mats.cabinet;

    if (cls.includes("BaseCabinet")) {
      // Replace bulky vanity box in Downstairs Bath with crisp white pedestal sink!
      if (areaId === "downstairs_bath") {
        const pg = new THREE.Group();
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 2.35, 10), this.mats.porcelain);
        col.position.set(b.cx, 1.18, b.cz);
        const basin = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.48, 1.45), this.mats.porcelain);
        basin.position.set(b.cx, 2.55, b.cz);
        pg.add(col, basin);
        return pg;
      }

      // 3l: Extrude BaseCabinet using its true polygon so L-shaped kitchen counters are exact 24" depth!
      h = 3.0;
      const g = new THREE.Group();
      const isIsland = areaId === "kitchen" && b.cz > -7.5 && b.cz < -3.0 && w > 3.5;
      const topMat = isIsland ? this.mats.butcherBlock : this.mats.countertop;

      if (areaId === "kitchen" && furn.polygon.length > 4) {
        // Segmented L-shaped perimeter cabinets with exact cutouts for Dishwasher (-13.62..-11.63)
        // and Café Induction Range (-6.49..-4.53) — ZERO bleed-through or Z-fighting!
        const addCabBox = (x0, x1, z0, z1, y0, y1, m) => {
          const bw = x1 - x0;
          const bd = z1 - z0;
          const bh = y1 - y0;
          const geo = new THREE.BoxGeometry(bw, bh, bd);
          if (m === topMat) tileBoxUVs(geo, bw, bh, bd, 3.0);
          const mesh = new THREE.Mesh(geo, m);
          mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
          mesh.receiveShadow = true;
          g.add(mesh);
        };
        const zBack = -11.82;
        const zCabFront = -9.84;
        const zTopFront = -9.76;
        // Cabinet base segments (skip Dishwasher & Range slots!)
        addCabBox(-14.18, -13.62, zBack, zCabFront, y, y + h - 0.16, this.mats.cabinet);
        addCabBox(-11.63, -6.49, zBack, zCabFront, y, y + h - 0.16, this.mats.cabinet);
        addCabBox(-4.53, 1.68, zBack, zCabFront, y, y + h - 0.16, this.mats.cabinet);
        addCabBox(-0.29, 1.68, zCabFront, -7.11, y, y + h - 0.16, this.mats.cabinet);

        // Granite countertop runs (continuous over Dishwasher & Sink, stopped cleanly at Range!)
        addCabBox(-14.18, -6.51, zBack, zTopFront, y + h - 0.16, y + h, topMat);
        addCabBox(-4.51, 1.68, zBack, zTopFront, y + h - 0.16, y + h, topMat);
        addCabBox(-0.34, 1.68, zTopFront, -7.08, y + h - 0.16, y + h, topMat);
      } else if (furn.polygon.length > 4) {
        const bodyShape = polyToShape(furn.polygon);
        const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, { depth: h - 0.16, bevelEnabled: false });
        bodyGeo.rotateX(-Math.PI / 2);
        const body = new THREE.Mesh(bodyGeo, this.mats.cabinet);
        body.position.y = y;
        body.receiveShadow = true;

        const topGeo = new THREE.ExtrudeGeometry(bodyShape, { depth: 0.16, bevelEnabled: false });
        topGeo.rotateX(-Math.PI / 2);
        scaleShapeUVs(topGeo, 3.0);
        const top = new THREE.Mesh(topGeo, topMat);
        top.position.y = y + h - 0.16;
        top.receiveShadow = true;
        g.add(body, top);
      } else {
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h - 0.15, d), this.mats.cabinet);
        body.position.set(b.cx, y + (h - 0.15) / 2, b.cz);
        body.receiveShadow = true;
        const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.15, d + 0.12), topMat);
        top.position.set(b.cx, y + h - 0.075, b.cz);
        g.add(body, top);
      }
      return g;
    }

    if (cls.includes("WallCabinet")) {
      h = 2.4;
      y = Math.min(floorH - h - 0.3, 4.6);
      mat = this.mats.cabinet;
      // Split upper cabinet cleanly around the over-the-range Café Microwave (-6.52..-4.48)
      if (areaId === "kitchen" && b.minX < -6.4 && b.maxX > -4.6) {
        const wg = new THREE.Group();
        const addUpper = (x0, x1, y0, y1) => {
          if (x1 - x0 <= 0.05) return;
          const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, d), mat);
          m.position.set((x0 + x1) / 2, (y0 + y1) / 2, b.cz);
          m.receiveShadow = true;
          wg.add(m);
        };
        addUpper(b.minX, -6.52, y, y + h);
        addUpper(-4.48, b.maxX, y, y + h);
        addUpper(-6.52, -4.48, 6.18, y + h); // Short cabinet above microwave
        return wg;
      }
      if (furn.polygon.length > 4) {
        const wcGeo = new THREE.ExtrudeGeometry(polyToShape(furn.polygon), { depth: h, bevelEnabled: false });
        wcGeo.rotateX(-Math.PI / 2);
        const wc = new THREE.Mesh(wcGeo, mat);
        wc.position.y = y;
        wc.receiveShadow = true;
        return wc;
      }
    } else if (cls.includes("Refrigerator")) {
      h = 5.95;
      if (areaId === "kitchen") {
        // Café French-Door Refrigerator (facing -Z into Kitchen, copper freezer collar & water dispenser!)
        const rg = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, h, d - 0.1), this.mats.stainless);
        body.position.set(b.cx, y + h / 2, b.cz + 0.05);
        body.receiveShadow = true;
        rg.add(body);

        const frontZ = b.minZ;
        // Upper French doors with vertical center seam
        const doorW = (w - 0.12) / 2;
        const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(doorW, 3.85, 0.1), this.mats.stainless);
        leftDoor.position.set(b.cx + doorW / 2 + 0.025, 3.98, frontZ);
        const rightDoor = new THREE.Mesh(new THREE.BoxGeometry(doorW, 3.85, 0.1), this.mats.stainless);
        rightDoor.position.set(b.cx - doorW / 2 - 0.025, 3.98, frontZ);
        // Bottom pull-out freezer drawer
        const freezer = new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, 1.82, 0.1), this.mats.stainless);
        freezer.position.set(b.cx, 1.05, frontZ);
        // Vertical tubular handles on upper doors
        const vhGeo = new THREE.CylinderGeometry(0.045, 0.045, 3.15, 8);
        const vhL = new THREE.Mesh(vhGeo, this.mats.stainless);
        vhL.position.set(b.cx + 0.16, 4.02, frontZ - 0.14);
        const vhR = new THREE.Mesh(vhGeo, this.mats.stainless);
        vhR.position.set(b.cx - 0.16, 4.02, frontZ - 0.14);
        // Horizontal freezer handle with signature copper collar
        const fh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, w - 0.55, 8), this.mats.stainless);
        fh.rotation.z = Math.PI / 2;
        fh.position.set(b.cx, 1.68, frontZ - 0.14);
        const fhCopper = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.18, 8), this.mats.copper);
        fhCopper.rotation.z = Math.PI / 2;
        fhCopper.position.set(b.cx - w / 2 + 0.45, 1.68, frontZ - 0.14);
        // Ice & water dispenser recess on left-side French door (+X side when facing -Z)
        const disp = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.92, 0.12), this.mats.darkMetal);
        disp.position.set(b.cx + w * 0.28, 3.15, frontZ - 0.02);
        const dispScreen = new THREE.Mesh(
          new THREE.BoxGeometry(0.36, 0.18, 0.13),
          new THREE.MeshStandardMaterial({ color: 0x1e3a5f, emissive: new THREE.Color(0x38bdf8), emissiveIntensity: 0.45 })
        );
        dispScreen.position.set(b.cx + w * 0.28, 3.45, frontZ - 0.025);
        rg.add(leftDoor, rightDoor, freezer, vhL, vhR, fh, fhCopper, disp, dispScreen);

        this._registerDevice(body, "water_heater.dt507030_fridge", "Café Fridge", "appliance", null, "fridge");
        this._registerDevice(leftDoor, "water_heater.dt507030_fridge", "Café Fridge", "appliance", null, "fridge");
        this._registerDevice(rightDoor, "water_heater.dt507030_fridge", "Café Fridge", "appliance", null, "fridge");
        return rg;
      }
      mat = this.mats.stainless;
    } else if (cls.includes("Stove")) {
      h = 3.0;
      const ovenMat = this.mats.fireboxDark.clone();
      if (areaId === "kitchen") {
        // Café Double-Oven Induction Range + Over-the-Range Café Microwave (facing +Z!)
        const rg = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, h - 0.04, d - 0.04), this.mats.stainless);
        body.position.set(b.cx, y + (h - 0.04) / 2, b.cz);
        body.receiveShadow = true;

        // Glossy black glass induction cooktop + 4 subtle burner rings
        const cooktop = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.06, d - 0.06), this.mats.fireboxDark);
        cooktop.position.set(b.cx, y + h, b.cz);
        rg.add(body, cooktop);

        const ringGeo = new THREE.RingGeometry(0.18, 0.22, 16);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0x3b4252 });
        for (const [ox, oz] of [[-0.45, -0.4], [0.45, -0.4], [-0.45, 0.35], [0.45, 0.35]]) {
          const r = new THREE.Mesh(ringGeo, ringMat);
          r.position.set(b.cx + ox, y + h + 0.036, b.cz + oz);
          rg.add(r);
        }

        // Front control panel with centered black clock & 6 metallic knobs
        const fZ = b.maxZ + 0.02;
        const clock = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.26, 0.08), this.mats.darkMetal);
        clock.position.set(b.cx, 2.8, fZ);
        rg.add(clock);
        const knobGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.1, 10);
        knobGeo.rotateX(Math.PI / 2);
        for (const ox of [-0.76, -0.58, -0.4, 0.4, 0.58, 0.76]) {
          const k = new THREE.Mesh(knobGeo, this.mats.stainless);
          k.position.set(b.cx + ox, 2.8, fZ + 0.05);
          rg.add(k);
        }

        // Upper & Lower oven glass windows (glow warm orange when oven is active!)
        const upWin = new THREE.Mesh(new THREE.BoxGeometry(w - 0.46, 0.62, 0.06), ovenMat);
        upWin.position.set(b.cx, 2.02, fZ);
        const loWin = new THREE.Mesh(new THREE.BoxGeometry(w - 0.46, 0.92, 0.06), ovenMat);
        loWin.position.set(b.cx, 0.88, fZ);
        // Horizontal stainless bar handles + brushed copper collar on right end
        const hBarGeo = new THREE.CylinderGeometry(0.04, 0.04, w - 0.28, 8);
        hBarGeo.rotateZ(Math.PI / 2);
        const upHandle = new THREE.Mesh(hBarGeo, this.mats.stainless);
        upHandle.position.set(b.cx, 2.46, fZ + 0.12);
        const loHandle = new THREE.Mesh(hBarGeo, this.mats.stainless);
        loHandle.position.set(b.cx, 1.46, fZ + 0.12);
        const copperCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.16, 8), this.mats.copper);
        copperCollar.rotation.z = Math.PI / 2;
        copperCollar.position.set(b.cx + w / 2 - 0.28, 2.46, fZ + 0.12);
        rg.add(upWin, loWin, upHandle, loHandle, copperCollar);

        // Over-the-Range Café Microwave mounted cleanly above (y: 4.62..6.12)
        const mwBody = new THREE.Mesh(new THREE.BoxGeometry(w - 0.02, 1.5, 1.32), this.mats.stainless);
        mwBody.position.set(b.cx, 5.37, b.minZ + 0.66);
        const mwFrontZ = b.minZ + 1.33;
        const mwWin = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.92, 0.06), this.mats.fireboxDark);
        mwWin.position.set(b.cx - w * 0.12, 5.34, mwFrontZ);
        const mwPad = new THREE.Mesh(new THREE.BoxGeometry(w * 0.18, 1.12, 0.06), this.mats.darkMetal);
        mwPad.position.set(b.cx + w * 0.36, 5.34, mwFrontZ);
        const mwHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.12, 8), this.mats.stainless);
        mwHandle.position.set(b.cx + w * 0.22, 5.34, mwFrontZ + 0.1);
        const mwCopper = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.14, 8), this.mats.copper);
        mwCopper.position.set(b.cx + w * 0.22, 5.78, mwFrontZ + 0.1);
        rg.add(mwBody, mwWin, mwPad, mwHandle, mwCopper);

        this._registerDevice(body, "water_heater.sqdr174020p_oven", "Café Range", "oven", ovenMat, "range");
        this._registerDevice(upWin, "water_heater.sqdr174020p_oven", "Café Range", "oven", null, "range");
        this._registerDevice(loWin, "water_heater.sqdr174020p_oven", "Café Range", "oven", null, "range");
        return rg;
      }
      mat = ovenMat;
    } else if (cls.includes("Dishwasher")) {
      h = 2.82;
      if (areaId === "kitchen") {
        // Café Stainless Dishwasher with horizontal bar handle & brushed copper collar
        const dg = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, h, d - 0.04), this.mats.stainless);
        body.position.set(b.cx, y + h / 2, b.cz);
        body.receiveShadow = true;
        const kick = new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, 0.24, d - 0.08), this.mats.darkMetal);
        kick.position.set(b.cx, 0.12, b.cz);
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, w - 0.28, 8), this.mats.stainless);
        bar.rotation.z = Math.PI / 2;
        bar.position.set(b.cx, 2.48, b.maxZ + 0.12);
        const dwCopper = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 8), this.mats.copper);
        dwCopper.rotation.z = Math.PI / 2;
        dwCopper.position.set(b.cx + w / 2 - 0.28, 2.48, b.maxZ + 0.12);
        dg.add(body, kick, bar, dwCopper);
        return dg;
      }
      mat = this.mats.stainless;
    } else if (cls.includes("Sink")) {
      if (areaId === "downstairs_bath" || areaId === "upstairs_bath") {
        const pg = new THREE.Group();
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.36, 2.35, 10), this.mats.porcelain);
        col.position.set(b.cx, 1.18, b.cz);
        const basin = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.45, 1.3), this.mats.porcelain);
        basin.position.set(b.cx, 2.55, b.cz);
        pg.add(col, basin);
        return pg;
      }
      if (areaId === "kitchen") {
        // Stainless undermount double sink + curved chrome gooseneck faucet
        const sg = new THREE.Group();
        const rim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d * 0.72), this.mats.stainless);
        rim.position.set(b.cx, 3.01, b.cz + 0.1);
        const bowlL = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, 0.12, d * 0.56), this.mats.darkMetal);
        bowlL.position.set(b.cx - w * 0.23, 3.02, b.cz + 0.1);
        const bowlR = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, 0.12, d * 0.56), this.mats.darkMetal);
        bowlR.position.set(b.cx + w * 0.23, 3.02, b.cz + 0.1);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.05, 8), this.mats.stainless);
        stem.position.set(b.cx, 3.55, b.minZ + 0.28);
        const arch = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.04, 6, 12, Math.PI), this.mats.stainless);
        arch.rotation.y = Math.PI / 2;
        arch.position.set(b.cx, 4.02, b.minZ + 0.56);
        sg.add(rim, bowlL, bowlR, stem, arch);
        return sg;
      }
      h = 3.02;
      mat = this.mats.porcelain;
    } else if (cls.includes("WashingMachine") || cls.includes("TumbleDryer")) {
      const isWasher = cls.includes("WashingMachine");
      const wg = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, 3.3, d), this.mats.porcelain);
      body.position.set(b.cx, 1.67, b.cz);
      // Dark circular front-load glass door matching laundry_room1.jpg!
      const doorMat = this.mats.darkMetal.clone();
      const door = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.68, 0.14, 14),
        doorMat
      );
      door.rotation.z = Math.PI / 2;
      door.position.set(b.cx - w / 2 - 0.04, 1.7, b.cz);
      wg.add(body, door);
      this._registerDevice(
        body,
        isWasher ? "binary_sensor.washer_active" : "binary_sensor.dryer_active",
        isWasher ? "LG Washer" : "LG Dryer",
        "binary_active",
        doorMat,
        isWasher ? "washer" : "dryer"
      );
      return wg;
    } else if (cls.includes("Bathtub")) {
      h = 1.65;
      mat = this.mats.porcelain;
    } else if (cls.includes("Toilet")) {
      h = 2.4;
      mat = this.mats.porcelain;
    } else if (cls.includes("Shower")) {
      h = 6.2;
      mat = new THREE.MeshStandardMaterial({
        color: 0xeae5da, // Linen shower curtain matching upstairs_bath1.jpg!
        roughness: 0.9,
      });
    } else if (cls.includes("Fireplace")) {
      // Authentic Living Room Colonial fireplace (brick surround, recessed firebox, white mantel & mirror!)
      const fg = new THREE.Group();
      const wallCol = this._getWallColorMat(this.overrides?.roomColors?.living_room || "#cfc9bf", floorIndex);
      const totalH = floorH - 0.05;

      // Painted rear chimney chase behind brick face (Z: -2.43 .. +0.40)
      const chaseD = Math.max(0.5, d - 0.32);
      const chase = new THREE.Mesh(new THREE.BoxGeometry(w, totalH, chaseD), wallCol);
      chase.position.set(b.cx, totalH / 2, b.minZ + chaseD / 2);
      chase.receiveShadow = true;
      fg.add(chase);

      // Upper painted drywall breast above mantel (y = 4.55 .. totalH)
      const upperH = Math.max(0.4, totalH - 4.55);
      const upperBreast = new THREE.Mesh(new THREE.BoxGeometry(w, upperH, 0.32), wallCol);
      upperBreast.position.set(b.cx, 4.55 + upperH / 2, b.maxZ - 0.16);
      upperBreast.receiveShadow = true;
      fg.add(upperBreast);

      // Horizontal dark-wood-framed mirror above mantel (matches living_room1.jpg)
      const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.85, 0.1), this.mats.darkWood);
      mirrorFrame.position.set(b.cx, 5.95, b.maxZ + 0.05);
      const mirrorGlass = new THREE.Mesh(
        new THREE.BoxGeometry(3.82, 1.48, 0.12),
        new THREE.MeshStandardMaterial({ color: 0xaabcc9, roughness: 0.08, metalness: 0.85 })
      );
      mirrorGlass.position.set(b.cx, 5.95, b.maxZ + 0.055);
      fg.add(mirrorFrame, mirrorGlass);

      // Exposed red brick fireplace surround framing real recessed firebox cavity
      const pierW = 1.32;
      const openW = w - pierW * 2;
      const brickFaceZ = b.maxZ - 0.15;
      const leftPier = makeTiledBox(pierW, 4.35, 0.32, this.mats.brick, 2.8, false);
      leftPier.position.set(b.minX + pierW / 2, 2.175, brickFaceZ);
      const rightPier = makeTiledBox(pierW, 4.35, 0.32, this.mats.brick, 2.8, false);
      rightPier.position.set(b.maxX - pierW / 2, 2.175, brickFaceZ);
      const topLintel = makeTiledBox(openW, 1.45, 0.32, this.mats.brick, 2.8, false);
      topLintel.position.set(b.cx, 3.62, brickFaceZ);
      fg.add(leftPier, rightPier, topLintel);

      // Dark recessed firebox cavity & wrought-iron screen
      const firebox = new THREE.Mesh(new THREE.BoxGeometry(openW - 0.08, 2.85, 0.24), this.mats.fireboxDark);
      firebox.position.set(b.cx, 1.425, b.maxZ - 0.28);
      const screen = new THREE.Mesh(new THREE.BoxGeometry(openW - 0.32, 2.45, 0.08), this.mats.darkMetal);
      screen.position.set(b.cx, 1.24, b.maxZ - 0.02);
      fg.add(firebox, screen);

      // White Colonial mantel pilasters, frieze trim & projecting shelf
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.42, 0.36), this.mats.trim);
      pL.position.set(b.minX + 0.14, 2.21, b.maxZ + 0.02);
      const pR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.42, 0.36), this.mats.trim);
      pR.position.set(b.maxX - 0.14, 2.21, b.maxZ + 0.02);
      const frieze = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.32, 0.36), this.mats.trim);
      frieze.position.set(b.cx, 4.28, b.maxZ + 0.05);
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(w + 0.28, 0.22, 0.72), this.mats.trim);
      shelf.position.set(b.cx, 4.52, b.maxZ + 0.22);
      fg.add(pL, pR, frieze, shelf);
      return fg;
    } else if (cls.includes("RaisedPlatform")) {
      // Flush dark slate hearth slab matching living_room1.jpg
      h = 0.08;
      const hp = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mats.slateHearth);
      hp.position.set(b.cx, 0.04, b.cz);
      hp.receiveShadow = true;
      return hp;
    } else if (cls.includes("Closet")) {
      // Cap attic closet boxes cleanly under sloped roofline!
      h = floorH <= 7.1 ? 4.4 : Math.min(floorH - 0.2, 6.8);
      mat = this._getFloorDrywallAltMat(floorIndex);
    } else {
      return null;
    }

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(b.cx, y + h / 2, b.cz);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
  }

  _buildFixedStructure(st, floorH, floorIndex, areaId) {
    if (!st.polygon || st.polygon.length < 3) return null;
    const b = getBounds(st.polygon);
    const w = Math.max(0.25, b.w);
    const d = Math.max(0.25, b.d);

    if (st.class === "Railing") {
      const rh = floorIndex === 3 ? 2.6 : 3.0;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, rh, d), this.mats.trim);
      m.position.set(b.cx, rh / 2, b.cz);
      m.castShadow = false;
      m.receiveShadow = true;
      return m;
    }

    if (st.class === "Stairs") {
      const g = new THREE.Group();
      const darkPitMat = this.mats.darkMetal;

      // Mudroom short transition steps (-X -> +X)
      if (floorIndex === 1 && areaId === "mudroom") {
        const steps = 2;
        const sw = w / steps;
        for (let i = 0; i < steps; i++) {
          const sh = ((i + 1) / steps) * 1.4;
          const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, d), this.mats.wood);
          m.position.set(b.minX + (i + 0.5) * sw, sh / 2, b.cz);
          m.receiveShadow = true;
          g.add(m);
        }
        return g;
      }

      // Basement (Floor 0): single continuous L-stair rising UP from front-left hallway toward Back (+Z -> -Z)
      if (floorIndex === 0) {
        const landW = 3.09; // -14.18..-11.09
        const entryW = b.maxX - -11.09;
        const landD = 3.07; // 8.85..11.92
        // 3 entry steps rising westward (-X)
        for (let i = 0; i < 3; i++) {
          const sh = ((i + 1) / 3) * 1.65;
          const sw = entryW / 3;
          const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, landD), this.mats.wood);
          m.position.set(b.maxX - (i + 0.5) * sw, sh / 2, b.maxZ - landD / 2);
          m.receiveShadow = true;
          g.add(m);
        }
        // Corner landing
        const land = new THREE.Mesh(new THREE.BoxGeometry(landW, 1.65, landD), this.mats.wood);
        land.position.set(b.minX + landW / 2, 0.825, b.maxZ - landD / 2);
        land.receiveShadow = true;
        g.add(land);
        // 7 steps rising Front -> Back (+Z -> -Z)
        const flightD = 8.85 - b.minZ;
        const sd = flightD / 7;
        for (let i = 0; i < 7; i++) {
          const sh = 1.65 + ((i + 1) / 7) * (6.2 - 1.65);
          const m = new THREE.Mesh(new THREE.BoxGeometry(landW, sh, sd), this.mats.wood);
          m.position.set(b.minX + landW / 2, sh / 2, 8.85 - (i + 0.5) * sd);
          m.receiveShadow = true;
          g.add(m);
        }
        return g;
      }

      // 1st Floor (Floor 1): ONE continuous Main Staircase split across the 2 CubiCasa polygons!
      if (floorIndex === 1) {
        const stairW = 3.1; // -14.18..-11.08
        if (b.maxZ > 8.5) {
          // Lower half: foyer entry step -> corner landing -> lower flight rising (+Z -> -Z) y: 0.85 -> 2.9
          const entryW = b.maxX - -11.08;
          const landD = b.maxZ - 9.2;
          const eStep = new THREE.Mesh(new THREE.BoxGeometry(entryW, 0.45, landD), this.mats.wood);
          eStep.position.set(-11.08 + entryW / 2, 0.225, 9.2 + landD / 2);
          eStep.receiveShadow = true;
          g.add(eStep);

          const land = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.85, landD), this.mats.wood);
          land.position.set(b.minX + stairW / 2, 0.425, 9.2 + landD / 2);
          land.receiveShadow = true;
          g.add(land);

          const lowFlightD = 9.2 - b.minZ;
          const sd = lowFlightD / 4;
          for (let i = 0; i < 4; i++) {
            const sh = 0.85 + ((i + 1) / 4) * (2.9 - 0.85);
            const m = new THREE.Mesh(new THREE.BoxGeometry(stairW, sh, sd), this.mats.wood);
            m.position.set(b.minX + stairW / 2, sh / 2, 9.2 - (i + 0.5) * sd);
            m.receiveShadow = true;
            g.add(m);
          }
        } else {
          // Upper half: bridges seamlessly from z = 7.15 -> 0.69 rising y: 2.9 -> 7.6 (NO reset to 0!)
          const zStart = 7.15;
          const zEnd = b.minZ;
          const steps = 9;
          const sd = (zStart - zEnd) / steps;
          for (let i = 0; i < steps; i++) {
            const topY = 2.9 + ((i + 1) / steps) * (7.6 - 2.9);
            const botY = 2.2 + (i / steps) * (6.2 - 2.2);
            const sh = Math.max(0.45, topY - botY);
            const m = new THREE.Mesh(new THREE.BoxGeometry(stairW, sh, sd + 0.04), this.mats.wood);
            m.position.set(b.minX + stairW / 2, botY + sh / 2, zStart - (i + 0.5) * sd);
            m.receiveShadow = true;
            g.add(m);
          }
        }
        return g;
      }

      // 2nd Floor (Floor 2):
      if (floorIndex === 2) {
        if (w > 5.0) {
          // Back-left L-opening = Arrival FROM 1st floor (strictly BELOW y = 0 — ZERO upward protrusion!)
          const pit = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), darkPitMat);
          pit.position.set(b.cx, -4.0, b.cz);
          g.add(pit);

          const stairW = 3.1; // -14.18..-11.08
          const topTurnW = b.maxX - -11.08;
          // 3 steps descending westward from hallway floor (y = 0 -> -1.4)
          for (let i = 0; i < 3; i++) {
            const topY = -0.35 - (i / 2) * 1.05;
            const sw = topTurnW / 3;
            const m = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.28, 2.5), this.mats.wood);
            m.position.set(b.maxX - (i + 0.5) * sw, topY - 0.14, b.minZ + 1.25);
            m.receiveShadow = true;
            g.add(m);
          }
          // Corner landing at y = -1.5
          const land = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.28, 2.5), this.mats.wood);
          land.position.set(b.minX + stairW / 2, -1.64, b.minZ + 1.25);
          land.receiveShadow = true;
          g.add(land);
          // 5 steps descending forward (+Z) into stairwell pit
          const descD = b.maxZ - (b.minZ + 2.5);
          const sd = descD / 5;
          for (let i = 0; i < 5; i++) {
            const topY = -1.8 - (i / 4) * 2.0;
            const m = new THREE.Mesh(new THREE.BoxGeometry(stairW, 0.26, sd + 0.04), this.mats.wood);
            m.position.set(b.minX + stairW / 2, topY - 0.13, b.minZ + 2.5 + (i + 0.5) * sd);
            m.receiveShadow = true;
            g.add(m);
          }
          return g;
        }

        // Front-left polygon (w <= 5.0) = Start of Attic stairs going UP (+Z -> -Z)
        const steps = 5;
        const sd = d / steps;
        for (let i = 0; i < steps; i++) {
          const sh = 0.4 + (i / (steps - 1)) * 2.8;
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, sh, sd), this.mats.wood);
          m.position.set(b.cx, sh / 2, b.maxZ - (i + 0.5) * sd);
          m.receiveShadow = true;
          g.add(m);
        }
        return g;
      }

      // Attic (Floor 3): Arrival FROM 2nd floor — strictly descending BELOW y = 0 (ZERO upward protrusion!)
      if (floorIndex === 3) {
        const pit = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), darkPitMat);
        pit.position.set(b.cx, -4.8, b.cz);
        g.add(pit);

        const steps = 9;
        const sd = d / steps;
        for (let i = 0; i < steps; i++) {
          const topY = -0.35 - (i / (steps - 1)) * 4.05;
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.26, sd + 0.04), this.mats.wood);
          m.position.set(b.cx, topY - 0.13, b.minZ + (i + 0.5) * sd);
          m.receiveShadow = true;
          g.add(m);
        }
        return g;
      }

      return g;
    }
    return null;
  }

  /**
   * True 5-sided brick gambrel gable end wall (y: 9.08 -> 25.05) with real cutouts
   * for Floor 2 side windows.
   */
  _buildBrickGableEnd(xInner, xOuter, eaveY, breakBackZ, breakFrontZ, breakY, peakZ, peakY, isRight) {
    const zBack = -12.420;
    const zFront = 12.512;
    const depth = Math.abs(xOuter - xInner);
    const xPos = Math.min(xInner, xOuter);

    const shape = new THREE.Shape();
    shape.moveTo(-zBack, eaveY);
    shape.lineTo(-zFront, eaveY);
    shape.lineTo(-zFront, 17.40);
    shape.lineTo(-breakFrontZ, breakY - 0.12);
    shape.lineTo(-peakZ, peakY - 0.15);
    shape.lineTo(-breakBackZ, breakY - 0.12);
    shape.lineTo(-zBack, 17.40);
    shape.closePath();

    const f2 = this.houseData.floors[2];
    if (f2) {
      const targetX = isRight ? 13.78 : -14.18;
      for (const wall of f2.walls.external) {
        if (Math.abs(Math.sin(wall.angle)) < 0.7) continue;
        const midX = (wall.start[0] + wall.end[0]) / 2;
        if (Math.abs(midX - targetX) > 1.2) continue;
        for (const op of wall.openings || []) {
          if (op.kind !== "window") continue;
          const zA = wall.start[1] + Math.sin(wall.angle) * op.dStart;
          const zB = wall.start[1] + Math.sin(wall.angle) * op.dEnd;
          const minZ = Math.min(zA, zB);
          const maxZ = Math.max(zA, zB);
          const y0 = f2.floorY + 2.6;
          const y1 = f2.floorY + 6.7;
          const hole = new THREE.Path();
          hole.moveTo(-maxZ, y0);
          hole.lineTo(-minZ, y0);
          hole.lineTo(-minZ, y1);
          hole.lineTo(-maxZ, y1);
          hole.closePath();
          shape.holes.push(hole);
        }
      }
    }

    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    scaleShapeUVs(geo, 3.6);
    const mesh = new THREE.Mesh(geo, this.mats.brick);
    mesh.rotation.y = Math.PI / 2;
    mesh.position.set(xPos, 0, 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  _buildExteriorArchitecture() {
    this._flushPendingFixtures();

    const g = this.exteriorGroup;
    const mainMinX = -14.425;
    const mainMaxX = 14.033;
    const mainMinZ = -12.067; // back
    const mainMaxZ = 12.158;  // front
    const mainCX = (mainMinX + mainMaxX) / 2;

    // Exact outer brick face coordinates (wall centerlines +/- half-thickness 0.3536)
    const brickMinX = -14.779;
    const brickMaxX = 14.387;
    const brickMinZ = -12.420;
    const brickMaxZ = 12.512;

    // Floor 1 outer brick corner-fill posts (sealing 0.35 ft wall-thickness notches so F1 & F2 align 100% flush)
    const cornerFL = makeTiledBox(0.38, 8.72, 0.38, this.mats.brick, 3.6, true);
    cornerFL.position.set(-14.59, 4.36, 12.32);
    const cornerBL = makeTiledBox(0.38, 8.72, 0.38, this.mats.brick, 3.6, true);
    cornerBL.position.set(-14.59, 4.36, -12.23);
    const cornerBR = makeTiledBox(0.38, 8.72, 0.38, this.mats.brick, 3.6, true);
    cornerBR.position.set(14.20, 4.36, -12.23);
    g.add(cornerFL, cornerBL, cornerBR);

    // ── EXACT 5-SIDED DUTCH COLONIAL GAMBREL ROOFLINE with continuous flush brick walls & overhanging eaves ──
    const eaveY = 9.083;
    const soffitY = 8.75;
    const soffitBackZ = brickMinZ - 1.55;   // -13.970 (18.5" 1st-floor pent-roof overhang)
    const soffitFrontZ = brickMaxZ + 1.55;  // +14.062 (18.5" 1st-floor pent-roof overhang)
    const roofMinX = brickMinX - 1.45;      // -16.229 (~17.4" gable overhang outside left brick wall)
    const roofMaxX = brickMaxX + 1.45;      // +15.837 (~17.4" gable overhang outside right brick wall)

    const dormerRoofMinX = brickMinX - 0.90; // -15.679 (~11" 2nd-floor eave overhang past left brick edge)
    const dormerRoofMaxX = brickMaxX + 0.90; // +15.287 (~11" 2nd-floor eave overhang past right brick edge)
    const dormerEaveBackZ = brickMinZ - 1.25; // -13.670 (15" 2nd-floor back eave overhang)
    const dormerEaveFrontZ = brickMaxZ + 1.25;// +13.762 (15" 2nd-floor front eave overhang)
    const peakZ = 0.05;
    const peakY = 24.65;

    const breakFrontZ = 6.95;
    const breakBackZ = -6.85;
    const breakY = 20.77;
    const dormerTopY = 16.95;

    // 1. First-Floor White Soffit / Cornice Band + Crown Fascia Strips
    const soffitBand = new THREE.Mesh(
      new THREE.BoxGeometry(roofMaxX - roofMinX, 0.36, soffitFrontZ - soffitBackZ),
      this.mats.trim
    );
    soffitBand.position.set(mainCX, soffitY, (soffitFrontZ + soffitBackZ) / 2);
    soffitBand.receiveShadow = true;
    const pentCrownFront = new THREE.Mesh(
      new THREE.BoxGeometry(roofMaxX - roofMinX + 0.14, 0.22, 0.18),
      this.mats.trim
    );
    pentCrownFront.position.set(mainCX, soffitY + 0.09, soffitFrontZ + 0.05);
    const pentCrownBack = new THREE.Mesh(
      new THREE.BoxGeometry(roofMaxX - roofMinX + 0.14, 0.22, 0.18),
      this.mats.trim
    );
    pentCrownBack.position.set(mainCX, soffitY + 0.09, soffitBackZ - 0.05);
    g.add(soffitBand, pentCrownFront, pentCrownBack);

    // 2. Lower Front & Back Slate Pent-Roof Skirt (coplanar with steep gambrel side cheeks)
    const steepFrontSlope = (breakY - 8.95) / (soffitFrontZ - breakFrontZ);
    const steepBackSlope = (breakY - 8.95) / (breakBackZ - soffitBackZ);
    const pentFrontTopZ = brickMaxZ - 0.155;
    const pentFrontTopY = 8.95 + (soffitFrontZ - pentFrontTopZ) * steepFrontSlope;
    const pentBackTopZ = brickMinZ + 0.155;
    const pentBackTopY = 8.95 + (pentBackTopZ - soffitBackZ) * steepBackSlope;
    g.add(buildRoofSlope(brickMinX, brickMaxX, pentFrontTopZ, pentFrontTopY, soffitFrontZ, 8.95, 0.32, this.mats.slate, 4.0));
    g.add(buildRoofSlope(brickMinX, brickMaxX, pentBackTopZ, pentBackTopY, soffitBackZ, 8.95, 0.32, this.mats.slate, 4.0));

    // 3. Upper Roof Plane (FULL WIDTH from peak down to the gambrel break)
    g.add(buildRoofSlope(roofMinX, roofMaxX, peakZ, peakY, breakFrontZ, breakY, 0.34, this.mats.slate, 4.2));
    g.add(buildRoofSlope(roofMinX, roofMaxX, peakZ, peakY, breakBackZ, breakY, 0.34, this.mats.slate, 4.2));

    // 4. Center 2nd-Story Roof (extends straight out over continuous 2nd-floor brick wall to 15" eaves!)
    g.add(buildRoofSlope(dormerRoofMinX, dormerRoofMaxX, breakFrontZ, breakY, dormerEaveFrontZ, dormerTopY, 0.34, this.mats.slate, 4.2));
    g.add(buildRoofSlope(dormerRoofMinX, dormerRoofMaxX, breakBackZ, breakY, dormerEaveBackZ, dormerTopY, 0.34, this.mats.slate, 4.2));

    // 5. Left & Right Steep Gambrel Side Cheeks (strictly OUTSIDE the brick walls!)
    g.add(buildRoofSlope(roofMinX, brickMinX, breakFrontZ, breakY, soffitFrontZ, 8.95, 0.32, this.mats.slate, 4.0));
    g.add(buildRoofSlope(roofMinX, brickMinX, breakBackZ, breakY, soffitBackZ, 8.95, 0.32, this.mats.slate, 4.0));
    g.add(buildRoofSlope(brickMaxX, roofMaxX, breakFrontZ, breakY, soffitFrontZ, 8.95, 0.32, this.mats.slate, 4.0));
    g.add(buildRoofSlope(brickMaxX, roofMaxX, breakBackZ, breakY, soffitBackZ, 8.95, 0.32, this.mats.slate, 4.0));

    // Boxed white soffit underside panels beneath both 15" gable overhangs (upper + lower slopes)
    g.add(buildRoofSlope(roofMinX, brickMinX, peakZ, peakY - 0.22, breakFrontZ, breakY - 0.22, 0.14, this.mats.trim, 4.0));
    g.add(buildRoofSlope(roofMinX, brickMinX, peakZ, peakY - 0.22, breakBackZ, breakY - 0.22, 0.14, this.mats.trim, 4.0));
    g.add(buildRoofSlope(roofMinX, brickMinX, breakFrontZ, breakY - 0.22, soffitFrontZ, 8.95 - 0.22, 0.14, this.mats.trim, 4.0));
    g.add(buildRoofSlope(roofMinX, brickMinX, breakBackZ, breakY - 0.22, soffitBackZ, 8.95 - 0.22, 0.14, this.mats.trim, 4.0));

    g.add(buildRoofSlope(brickMaxX, roofMaxX, peakZ, peakY - 0.22, breakFrontZ, breakY - 0.22, 0.14, this.mats.trim, 4.0));
    g.add(buildRoofSlope(brickMaxX, roofMaxX, peakZ, peakY - 0.22, breakBackZ, breakY - 0.22, 0.14, this.mats.trim, 4.0));
    g.add(buildRoofSlope(brickMaxX, roofMaxX, breakFrontZ, breakY - 0.22, soffitFrontZ, 8.95 - 0.22, 0.14, this.mats.trim, 4.0));
    g.add(buildRoofSlope(brickMaxX, roofMaxX, breakBackZ, breakY - 0.22, soffitBackZ, 8.95 - 0.22, 0.14, this.mats.trim, 4.0));

    // Continuous mitered white diagonal bargeboards on both gable ends!
    const gambrelRakePts = [
      [soffitBackZ - 0.14, 9.02],
      [breakBackZ, breakY + 0.25],
      [peakZ, peakY + 0.25],
      [breakFrontZ, breakY + 0.25],
      [soffitFrontZ + 0.14, 9.02],
    ];
    for (const xEdge of [roofMinX - 0.08, roofMaxX + 0.08]) {
      g.add(buildMiteredGambrelRakeTrim(xEdge, gambrelRakePts, 0.62, 0.28, soffitY - 0.18, this.mats.trim));
    }

    // Off-white sloping rake trim & boxed soffit underside along both sides of the 2nd-floor main/dormer roof
    const zEndF = dormerEaveFrontZ + 0.13;
    const mDormerF = (breakY - dormerTopY) / (dormerEaveFrontZ - breakFrontZ);
    const yTopBreak = breakY + 0.23;
    const yTopEndF = yTopBreak - mDormerF * (zEndF - breakFrontZ);
    const yBotEndF = dormerTopY - 0.29;
    const yBotBreakF = yTopBreak - (yTopEndF - yBotEndF);
    const dzIntF = (breakY - yBotBreakF) / (steepFrontSlope - mDormerF);
    const zIntF = breakFrontZ + dzIntF;
    const yIntF = breakY - steepFrontSlope * dzIntF;
    const dormerTrimFrontPoly = [
      [breakFrontZ, yTopBreak],
      [zEndF, yTopEndF],
      [zEndF, yBotEndF],
      [zIntF, yIntF],
    ];

    const zEndB = dormerEaveBackZ - 0.13;
    const mDormerB = (breakY - dormerTopY) / (breakBackZ - dormerEaveBackZ);
    const yTopEndB = yTopBreak - mDormerB * (breakBackZ - zEndB);
    const yBotEndB = dormerTopY - 0.29;
    const yBotBreakB = yTopBreak - (yTopEndB - yBotEndB);
    const dzIntB = (breakY - yBotBreakB) / (steepBackSlope - mDormerB);
    const zIntB = breakBackZ - dzIntB;
    const yIntB = breakY - steepBackSlope * dzIntB;
    const dormerTrimBackPoly = [
      [breakBackZ, yTopBreak],
      [zEndB, yTopEndB],
      [zEndB, yBotEndB],
      [zIntB, yIntB],
    ];

    for (const xDormerEdge of [dormerRoofMinX - 0.05, dormerRoofMaxX + 0.05]) {
      g.add(buildExtrudedZYPolygon(xDormerEdge, dormerTrimFrontPoly, 0.24, this.mats.trim));
      g.add(buildExtrudedZYPolygon(xDormerEdge, dormerTrimBackPoly, 0.24, this.mats.trim));
    }

    // White soffit underside slabs under the 11" dormer side overhangs (front & back, left & right)
    const soffitFrontStartZ = zIntF + 0.15;
    const soffitFrontStartY = breakY - mDormerF * (soffitFrontStartZ - breakFrontZ) - 0.22;
    const soffitBackStartZ = zIntB - 0.15;
    const soffitBackStartY = breakY - mDormerB * (breakBackZ - soffitBackStartZ) - 0.22;
    g.add(buildRoofSlope(dormerRoofMinX, brickMinX, soffitFrontStartZ, soffitFrontStartY, dormerEaveFrontZ, dormerTopY - 0.22, 0.14, this.mats.trim, 4.0));
    g.add(buildRoofSlope(brickMaxX, dormerRoofMaxX, soffitFrontStartZ, soffitFrontStartY, dormerEaveFrontZ, dormerTopY - 0.22, 0.14, this.mats.trim, 4.0));
    g.add(buildRoofSlope(dormerRoofMinX, brickMinX, soffitBackStartZ, soffitBackStartY, dormerEaveBackZ, dormerTopY - 0.22, 0.14, this.mats.trim, 4.0));
    g.add(buildRoofSlope(brickMaxX, dormerRoofMaxX, soffitBackStartZ, soffitBackStartY, dormerEaveBackZ, dormerTopY - 0.22, 0.14, this.mats.trim, 4.0));

    // Crisp white horizontal fascia/eave bars, 15" boxed soffit plates & side returns on 2nd-floor overhang
    const dormerFasciaW = dormerRoofMaxX - dormerRoofMinX + 0.34;
    const dormerMidX = (dormerRoofMinX + dormerRoofMaxX) / 2;
    const fasciaGeo = new THREE.BoxGeometry(dormerFasciaW, 0.42, 0.26);
    const fFront = new THREE.Mesh(fasciaGeo, this.mats.trim);
    fFront.position.set(dormerMidX, dormerTopY - 0.08, dormerEaveFrontZ);
    const fBack = new THREE.Mesh(fasciaGeo, this.mats.trim);
    fBack.position.set(dormerMidX, dormerTopY - 0.08, dormerEaveBackZ);

    const dormerSoffitGeo = new THREE.BoxGeometry(dormerFasciaW, 0.16, 1.45);
    const dsFront = new THREE.Mesh(dormerSoffitGeo, this.mats.trim);
    dsFront.position.set(dormerMidX, dormerTopY - 0.22, (brickMaxZ + dormerEaveFrontZ) / 2);
    const dsBack = new THREE.Mesh(dormerSoffitGeo, this.mats.trim);
    dsBack.position.set(dormerMidX, dormerTopY - 0.22, (brickMinZ + dormerEaveBackZ) / 2);

    const returnCapGeo = new THREE.BoxGeometry(0.24, 0.42, 1.45);
    const rcFL = new THREE.Mesh(returnCapGeo, this.mats.trim);
    rcFL.position.set(dormerRoofMinX - 0.05, dormerTopY - 0.08, (brickMaxZ + dormerEaveFrontZ) / 2);
    const rcFR = new THREE.Mesh(returnCapGeo, this.mats.trim);
    rcFR.position.set(dormerRoofMaxX + 0.05, dormerTopY - 0.08, (brickMaxZ + dormerEaveFrontZ) / 2);
    const rcBL = new THREE.Mesh(returnCapGeo, this.mats.trim);
    rcBL.position.set(dormerRoofMinX - 0.05, dormerTopY - 0.08, (brickMinZ + dormerEaveBackZ) / 2);
    const rcBR = new THREE.Mesh(returnCapGeo, this.mats.trim);
    rcBR.position.set(dormerRoofMaxX + 0.05, dormerTopY - 0.08, (brickMinZ + dormerEaveBackZ) / 2);
    g.add(fFront, fBack, dsFront, dsBack, rcFL, rcFR, rcBL, rcBR);

    // Ridge cap
    const ridgeCap = new THREE.Mesh(
      new THREE.BoxGeometry(roofMaxX - roofMinX - 0.04, 0.28, 0.52),
      this.mats.darkMetal
    );
    ridgeCap.position.set(mainCX, peakY + 0.14, peakZ);
    g.add(ridgeCap);

    // 7. True 5-sided brick gable ends flush with 1st-floor outer brick walls (full-width continuous up to y = 17.40)
    g.add(this._buildBrickGableEnd(-14.07, brickMinX, eaveY, breakBackZ, breakFrontZ, breakY, peakZ, peakY, false));
    g.add(this._buildBrickGableEnd(13.68, brickMaxX, eaveY, breakBackZ, breakFrontZ, breakY, peakZ, peakY, true));

    // 8. Upright Half-Moon Attic Windows (Madeleine's windows on BOTH left & right gables!)
    g.add(buildUprightHalfMoonWindow(brickMinX - 0.02, peakY - 3.45, peakZ, 1.45, -1, this.mats.trim, this.mats.glass));
    g.add(buildUprightHalfMoonWindow(brickMaxX + 0.02, peakY - 3.45, peakZ, 1.45, 1, this.mats.trim, this.mats.glass));

    // 9. EXACT 19-PANEL SOLAR ARRAY: 5 landscape at peak + 2 rows of 7 portrait below!
    const frontPitch = Math.atan2(peakY - dormerTopY, dormerEaveFrontZ - peakZ);
    const solarGroup = new THREE.Group();
    const gap = 0.16;

    const addPanel = (px, pz, pw, pd) => {
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(pw + 0.08, 0.11, pd + 0.08),
        this.mats.solarFrame
      );
      frame.position.set(px, 0.055, pz);
      const cell = new THREE.Mesh(
        new THREE.BoxGeometry(pw, 0.13, pd),
        this.mats.solarPanel
      );
      cell.position.set(px, 0.065, pz);
      this._registerDevice(cell, "solar_array", "Solar & Energy Flow", "solar", null, "solar");
      this._solarPanelCells.push(cell);
      solarGroup.add(frame, cell);
    };

    // Row 0 (Peak): 5 landscape panels (5.0 ft wide x 3.05 ft tall along slope)
    const landW = 4.95;
    const landD = 3.0;
    const landTotalW = 5 * landW + 4 * gap;
    const zLand = -4.65;
    for (let c = 0; c < 5; c++) {
      addPanel(-landTotalW / 2 + landW / 2 + c * (landW + gap), zLand, landW, landD);
    }

    // Rows 1 & 2 (Below peak): 2 rows of 7 portrait panels (3.0 ft wide x 4.65 ft tall along slope)
    const portW = 3.0;
    const portD = 4.65;
    const portTotalW = 7 * portW + 6 * gap;
    const zPort1 = zLand + landD / 2 + gap + portD / 2;
    const zPort2 = zPort1 + portD + gap;
    for (let r = 0; r < 2; r++) {
      const rz = r === 0 ? zPort1 : zPort2;
      for (let c = 0; c < 7; c++) {
        addPanel(-portTotalW / 2 + portW / 2 + c * (portW + gap), rz, portW, portD);
      }
    }

    const midSlopeZ = (peakZ + dormerEaveFrontZ) / 2;
    const midSlopeY = (peakY + dormerTopY) / 2;
    solarGroup.position.set(mainCX, midSlopeY + 0.22, midSlopeZ + 0.08);
    solarGroup.rotation.x = frontPitch;
    g.add(solarGroup);

    // 10. Brick Chimney rising cleanly above the fireplace
    const chimney = makeTiledBox(2.5, 7.6, 2.0, this.mats.brick, 3.2, true);
    chimney.position.set(-1.3, peakY + 0.4, -1.0);
    const chimneyCap = new THREE.Mesh(
      new THREE.BoxGeometry(2.9, 0.35, 2.4),
      this.mats.concrete
    );
    chimneyCap.position.set(-1.3, peakY + 4.35, -1.0);
    g.add(chimney, chimneyCap);

    // 11. Front Porch Vestibule (Colonial Revival columns, raised wainscot, divided-light glass, entablature & pediment)
    const porchX = -7.8;
    const porchW = 7.4;
    const porchD = 4.1;
    const porchBackZ = 12.31; // tucked into brickMaxZ (12.512)
    const porchFrontZ = 16.41;
    const porchZ = (porchBackZ + porchFrontZ) / 2; // 14.36

    const trimInsetMat = new THREE.MeshStandardMaterial({
      color: 0xe4ddd0,
      roughness: 0.6,
      metalness: 0.02,
    });
    const friezeMat = new THREE.MeshStandardMaterial({
      color: 0xe8e1d5,
      roughness: 0.58,
      metalness: 0.02,
    });
    const recessShadowMat = new THREE.MeshStandardMaterial({
      color: 0xcbc3b4,
      roughness: 0.82,
      metalness: 0.0,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb99652,
      roughness: 0.32,
      metalness: 0.78,
    });
    // Dedicated enclosed vestibule glass material glowing warm amber from light.front_porch at night
    this.porchGlassMat = new THREE.MeshStandardMaterial({
      color: 0x8fb9d6,
      roughness: 0.14,
      metalness: 0.1,
      transparent: true,
      opacity: 0.52,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
    });
    this.porchGlassMat.userData = {
      fadeGroupRef: this.extFadeUniforms.uFloorFade,
      floorFadePatched: false,
      heatmapPatched: false,
    };
    patchMaterialWithFloorFade(this.porchGlassMat, this.extFadeUniforms);

    // 11a. Brick stoop base, flanking brick cheek walls & 3 brick steps
    const porchFloor = makeTiledBox(porchW + 0.35, 1.45, porchD + 0.15, this.mats.brickStep, 3.0, true);
    porchFloor.position.set(porchX, 0.20 - 1.45 / 2, porchZ + 0.05);
    g.add(porchFloor);

    for (const sSign of [-1, 1]) {
      const cwX = porchX + sSign * (porchW / 2 - 0.55);
      const cheekWall = makeTiledBox(1.45, 1.55, 2.55, this.mats.brickStep, 3.0, true);
      cheekWall.position.set(cwX, 0.20 - 1.55 / 2 + 0.12, porchFrontZ + 1.25);
      const cheekCap = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.12, 2.65), this.mats.concrete);
      cheekCap.position.set(cwX, 0.38, porchFrontZ + 1.25);
      cheekCap.receiveShadow = true;
      g.add(cheekWall, cheekCap);
    }

    for (let s = 0; s < 3; s++) {
      const step = makeTiledBox(4.4, 0.45, 0.95, this.mats.brickStep, 3.0, false);
      step.position.set(porchX, -0.18 - s * 0.38, porchFrontZ + 0.45 + s * 0.85);
      g.add(step);
    }

    // 11b. Classical round tapered front columns & engaged rear pilasters
    for (const sSign of [-1, 1]) {
      const colX = porchX + sSign * (porchW / 2 - 0.32);
      const colZ = porchFrontZ - 0.25;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.35, 0.68), this.mats.trim);
      plinth.position.set(colX, 0.375, colZ);
      plinth.castShadow = true;
      const lowerTorus = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.14, 14), this.mats.trim);
      lowerTorus.position.set(colX, 0.62, colZ);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 6.20, 14), this.mats.trim);
      shaft.position.set(colX, 3.79, colZ);
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      const neckRing = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.23, 0.12, 14), this.mats.trim);
      neckRing.position.set(colX, 6.95, colZ);
      const abacus = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.24, 0.66), this.mats.trim);
      abacus.position.set(colX, 7.13, colZ);
      abacus.castShadow = true;
      g.add(plinth, lowerTorus, shaft, neckRing, abacus);

      const rearPil = new THREE.Mesh(new THREE.BoxGeometry(0.42, 7.05, 0.42), this.mats.trim);
      rearPil.position.set(colX, 3.725, porchBackZ + 0.38);
      rearPil.receiveShadow = true;
      g.add(rearPil);
    }

    // Helper for divided-light porch sash + lower raised Colonial wainscot + upper transom bay
    const addPorchGlazedBay = (width, rotY, x, z, isSide = false) => {
      const bg = new THREE.Group();
      bg.position.set(x, 0, z);
      bg.rotation.y = rotY;
      const frameD = 0.22;
      const bar = 0.08;

      // Backing solid lower wainscot frame (y: 0.25 .. 2.30)
      const wainH = 2.05;
      const wainCenterY = 1.275;
      const wainOuter = new THREE.Mesh(new THREE.BoxGeometry(width, wainH, frameD), this.mats.trim);
      wainOuter.position.set(0, wainCenterY, 0);
      const wainRecess = new THREE.Mesh(new THREE.BoxGeometry(width - 0.34, wainH - 0.42, 0.05), trimInsetMat);
      wainRecess.position.set(0, wainCenterY, frameD / 2 + 0.005);
      const wainRaised = new THREE.Mesh(new THREE.BoxGeometry(width - 0.56, wainH - 0.68, 0.07), this.mats.trim);
      wainRaised.position.set(0, wainCenterY, frameD / 2 + 0.015);
      const wainSill = new THREE.Mesh(new THREE.BoxGeometry(width + 0.06, 0.09, frameD + 0.14), this.mats.trim);
      wainSill.position.set(0, 2.32, 0.03);
      bg.add(wainOuter, wainRecess, wainRaised, wainSill);

      // Middle 8-lite glass window (y: 2.35 .. 6.00 -> 2 cols x 4 rows)
      const winBot = 2.35;
      const winTop = 6.00;
      const winH = winTop - winBot;
      const winCY = (winBot + winTop) / 2;
      const glassPane = new THREE.Mesh(new THREE.BoxGeometry(width - 0.14, winH - 0.08, 0.06), this.porchGlassMat);
      glassPane.position.set(0, winCY, -0.02);
      bg.add(glassPane);

      // Outer window sash stiles
      const sL = new THREE.Mesh(new THREE.BoxGeometry(bar, winH, frameD), this.mats.trim);
      sL.position.set(-width / 2 + bar / 2, winCY, 0);
      const sR = new THREE.Mesh(new THREE.BoxGeometry(bar, winH, frameD), this.mats.trim);
      sR.position.set(width / 2 - bar / 2, winCY, 0);
      bg.add(sL, sR);

      // 1 vertical muntin + 3 horizontal muntins (2x4 divided-light grid)
      const vMunt = new THREE.Mesh(new THREE.BoxGeometry(0.055, winH, 0.11), this.mats.trim);
      vMunt.position.set(0, winCY, 0.01);
      bg.add(vMunt);
      for (const frac of [0.25, 0.5, 0.75]) {
        const hMunt = new THREE.Mesh(new THREE.BoxGeometry(width - bar, 0.055, 0.11), this.mats.trim);
        hMunt.position.set(0, winBot + winH * frac, 0.01);
        bg.add(hMunt);
      }

      // Horizontal transom header bar (y: 6.00 .. 6.32)
      const tHeader = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.32, frameD + 0.04), this.mats.trim);
      tHeader.position.set(0, 6.16, 0.01);
      bg.add(tHeader);

      // Upper 3-lite transom (y: 6.32 .. 7.12 -> 3 cols x 1 row)
      const trBot = 6.32;
      const trTop = 7.12;
      const trH = trTop - trBot;
      const trCY = (trBot + trTop) / 2;
      const trGlass = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, trH - 0.06, 0.06), this.porchGlassMat);
      trGlass.position.set(0, trCY, -0.02);
      const trTopBar = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.12, frameD), this.mats.trim);
      trTopBar.position.set(0, trTop + 0.04, 0);
      const trL = new THREE.Mesh(new THREE.BoxGeometry(bar, trH, frameD), this.mats.trim);
      trL.position.set(-width / 2 + bar / 2, trCY, 0);
      const trR = new THREE.Mesh(new THREE.BoxGeometry(bar, trH, frameD), this.mats.trim);
      trR.position.set(width / 2 - bar / 2, trCY, 0);
      bg.add(trGlass, trTopBar, trL, trR);
      for (const frac of [1 / 3, 2 / 3]) {
        const vm = new THREE.Mesh(new THREE.BoxGeometry(0.055, trH, 0.11), this.mats.trim);
        vm.position.set(-width / 2 + width * frac, trCY, 0.01);
        bg.add(vm);
      }

      // Inner framing trim for side walls
      if (isSide) {
        const botRail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.14, frameD), this.mats.trim);
        botRail.position.set(0, 0.27, 0);
        bg.add(botRail);
      }

      g.add(bg);
    };

    // 11c. Front sidelight bays (left & right of recessed center doorway)
    const frontWallZ = porchFrontZ - 0.24;
    addPorchGlazedBay(1.55, 0, porchX - 2.12, frontWallZ, false);
    addPorchGlazedBay(1.55, 0, porchX + 2.12, frontWallZ, false);

    // 11d. Center recessed doorway niche, panelled front door, "20" house number plaque & 4-lite transom
    const doorOpenW = 2.65;
    // Shaded side reveals & ceiling of recessed alcove
    const alcoveD = 0.78;
    const alcoveMidZ = porchFrontZ - 0.56;
    const revL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.75, alcoveD), recessShadowMat);
    revL.position.set(porchX - doorOpenW / 2 + 0.07, 3.075, alcoveMidZ);
    const revR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.75, alcoveD), recessShadowMat);
    revR.position.set(porchX + doorOpenW / 2 - 0.07, 3.075, alcoveMidZ);
    const revCeil = new THREE.Mesh(new THREE.BoxGeometry(doorOpenW, 0.16, alcoveD + 0.1), recessShadowMat);
    revCeil.position.set(porchX, 5.92, alcoveMidZ);
    g.add(revL, revR, revCeil);

    // Solid white vestibule inner backing box behind the door niche to block daylight leaks
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(porchW - 0.65, 7.05, 0.24), this.mats.trim);
    backWall.position.set(porchX, 3.725, porchFrontZ - 0.92);
    g.add(backWall);

    // Recessed panelled front door (at z = porchFrontZ - 0.80)
    const doorZ = porchFrontZ - 0.80;
    const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(2.15, 5.55, 0.12), this.mats.trim);
    doorLeaf.position.set(porchX, 2.975, doorZ);
    const doorFrameL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.68, 0.18), this.mats.trim);
    doorFrameL.position.set(porchX - 1.12, 3.04, doorZ + 0.04);
    const doorFrameR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 5.68, 0.18), this.mats.trim);
    doorFrameR.position.set(porchX + 1.12, 3.04, doorZ + 0.04);
    const doorLite = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.85, 0.14), this.porchGlassMat);
    doorLite.position.set(porchX, 4.42, doorZ + 0.01);
    // Lower raised door panels
    for (const pxOff of [-0.46, 0.46]) {
      const pRec = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.65, 0.04), trimInsetMat);
      pRec.position.set(porchX + pxOff, 1.55, doorZ + 0.07);
      const pRaise = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.35, 0.06), this.mats.trim);
      pRaise.position.set(porchX + pxOff, 1.55, doorZ + 0.08);
      g.add(pRec, pRaise);
    }
    const doorknob = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 10), brassMat);
    doorknob.position.set(porchX + 0.84, 2.65, doorZ + 0.13);
    g.add(doorLeaf, doorFrameL, doorFrameR, doorLite, doorknob);

    // Door header bar + "20" house number plaque (y: 5.95 .. 6.32)
    const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(doorOpenW + 0.16, 0.37, 0.26), this.mats.trim);
    doorHeader.position.set(porchX, 6.135, porchFrontZ - 0.24);
    const numMat = new THREE.MeshStandardMaterial({
      map: this.textures.houseNumber20,
      roughness: 0.45,
      metalness: 0.02,
    });
    const numPlaque = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.34, 0.04), numMat);
    numPlaque.position.set(porchX, 6.135, porchFrontZ - 0.09);
    g.add(doorHeader, numPlaque);

    // 4-lite transom window above front door (y: 6.32 .. 7.12)
    const dTrGlass = new THREE.Mesh(new THREE.BoxGeometry(doorOpenW - 0.12, 0.74, 0.06), this.porchGlassMat);
    dTrGlass.position.set(porchX, 6.72, porchFrontZ - 0.26);
    const dTrTop = new THREE.Mesh(new THREE.BoxGeometry(doorOpenW + 0.16, 0.14, 0.24), this.mats.trim);
    dTrTop.position.set(porchX, 7.14, porchFrontZ - 0.24);
    g.add(dTrGlass, dTrTop);
    for (const frac of [0.25, 0.5, 0.75]) {
      const vm = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.80, 0.12), this.mats.trim);
      vm.position.set(porchX - doorOpenW / 2 + doorOpenW * frac, 6.72, porchFrontZ - 0.22);
      g.add(vm);
    }

    // 11e. Left & right side vestibule walls (dual raised wainscot + dual 2x4 glass bays + 6-lite transom)
    const sideZStart = porchBackZ + 0.45;
    const sideZEnd = porchFrontZ - 0.65;
    const sideSpan = sideZEnd - sideZStart; // 3.00
    const bayD = (sideSpan - 0.16) / 2;     // 1.42
    const sideMidZ = (sideZStart + sideZEnd) / 2;
    for (const sideSign of [-1, 1]) {
      const sx = porchX + sideSign * (porchW / 2 - 0.30);
      const rotY = sideSign > 0 ? Math.PI / 2 : -Math.PI / 2;
      addPorchGlazedBay(bayD, rotY, sx, sideZStart + bayD / 2, true);
      addPorchGlazedBay(bayD, rotY, sx, sideZEnd - bayD / 2, true);
      // Center vertical mullion dividing the two side bays
      const midPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, 7.0, 0.18), this.mats.trim);
      midPost.position.set(sx, 3.70, sideMidZ);
      g.add(midPost);
    }

    // 11f. Multi-tier classical entablature (y: 7.25 .. 8.20)
    const architrave = new THREE.Mesh(
      new THREE.BoxGeometry(porchW + 0.25, 0.20, porchD + 0.20),
      this.mats.trim
    );
    architrave.position.set(porchX, 7.35, porchZ + 0.04);
    const frieze = new THREE.Mesh(
      new THREE.BoxGeometry(porchW + 0.12, 0.37, porchD + 0.08),
      friezeMat
    );
    frieze.position.set(porchX, 7.635, porchZ + 0.04);
    const bedMould = new THREE.Mesh(
      new THREE.BoxGeometry(porchW + 0.55, 0.12, porchD + 0.45),
      this.mats.trim
    );
    bedMould.position.set(porchX, 7.88, porchZ + 0.14);
    const crownCornice = new THREE.Mesh(
      new THREE.BoxGeometry(porchW + 0.95, 0.26, porchD + 0.78),
      this.mats.trim
    );
    crownCornice.position.set(porchX, 8.07, porchZ + 0.24);
    crownCornice.castShadow = true;
    crownCornice.receiveShadow = true;
    g.add(architrave, frieze, bedMould, crownCornice);

    // 11g. Classical triangular pediment with recessed tympanum & proud raking cornice mouldings (y: 8.20 .. 10.30)
    const pedHalfW = porchW / 2 + 0.375;
    const pedPeakH = 2.10;
    const pedBackZ = porchBackZ;
    const pedFrontZ = porchFrontZ + 0.25;

    const pedShape = new THREE.Shape();
    pedShape.moveTo(-pedHalfW, 0);
    pedShape.lineTo(0, pedPeakH);
    pedShape.lineTo(pedHalfW, 0);
    pedShape.closePath();
    const pedMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(pedShape, { depth: pedFrontZ - pedBackZ, bevelEnabled: false }),
      this.mats.trim
    );
    pedMesh.position.set(porchX, 8.20, pedBackZ);
    pedMesh.castShadow = true;
    g.add(pedMesh);

    // Recessed tympanum triangle framed inside proud moulding border on front face
    const tymInsetW = pedHalfW - 0.85;
    const tymInsetH = pedPeakH - 0.62;
    const tymShape = new THREE.Shape();
    tymShape.moveTo(-tymInsetW, 0.22);
    tymShape.lineTo(0, 0.22 + tymInsetH);
    tymShape.lineTo(tymInsetW, 0.22);
    tymShape.closePath();
    const tymMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(tymShape, { depth: 0.06, bevelEnabled: false }),
      trimInsetMat
    );
    tymMesh.position.set(porchX, 8.20, pedFrontZ + 0.01);
    g.add(tymMesh);

    // Horizontal bottom tie-beam & proud raking cornice moulding beams
    const tieBeam = new THREE.Mesh(
      new THREE.BoxGeometry(pedHalfW * 2 + 0.25, 0.24, 0.22),
      this.mats.trim
    );
    tieBeam.position.set(porchX, 8.32, pedFrontZ + 0.14);
    tieBeam.castShadow = true;
    g.add(tieBeam);

    const rakeLen = Math.hypot(pedHalfW + 0.26, pedPeakH + 0.10);
    const rakeAngle = Math.atan2(pedPeakH + 0.10, pedHalfW + 0.26);
    for (const rSign of [-1, 1]) {
      const rakeBeam = new THREE.Mesh(new THREE.BoxGeometry(rakeLen, 0.26, 0.26), this.mats.trim);
      rakeBeam.position.set(porchX + rSign * (pedHalfW / 2 + 0.06), 8.20 + pedPeakH / 2 + 0.08, pedFrontZ + 0.18);
      rakeBeam.rotation.z = -rSign * rakeAngle;
      rakeBeam.castShadow = true;
      g.add(rakeBeam);
    }

    // Pitched slate gable roof planes resting atop the pediment
    const pRoofD = (porchFrontZ + 0.55) - (porchBackZ - 0.10);
    const pRoofZ = (porchFrontZ + 0.55 + porchBackZ - 0.10) / 2;
    const pRoofSlopeLen = Math.hypot(pedHalfW + 0.35, pedPeakH + 0.16);
    const pRoofAngle = Math.atan2(pedPeakH + 0.16, pedHalfW + 0.35);
    const pRoofGeo = new THREE.BoxGeometry(pRoofSlopeLen, 0.22, pRoofD);
    tileBoxUVs(pRoofGeo, pRoofSlopeLen, 0.22, pRoofD, 3.6);
    const pRoofL = new THREE.Mesh(pRoofGeo, this.mats.slate);
    pRoofL.position.set(porchX - (pedHalfW / 2 + 0.12), 8.20 + pedPeakH / 2 + 0.22, pRoofZ);
    pRoofL.rotation.z = pRoofAngle;
    pRoofL.castShadow = true;
    pRoofL.receiveShadow = true;
    const pRoofR = new THREE.Mesh(pRoofGeo, this.mats.slate);
    pRoofR.position.set(porchX + (pedHalfW / 2 + 0.12), 8.20 + pedPeakH / 2 + 0.22, pRoofZ);
    pRoofR.rotation.z = -pRoofAngle;
    pRoofR.castShadow = true;
    pRoofR.receiveShadow = true;
    const pRidgeCap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, pRoofD + 0.08), this.mats.darkMetal);
    pRidgeCap.position.set(porchX, 8.20 + pedPeakH + 0.30, pRoofZ);
    g.add(pRoofL, pRoofR, pRidgeCap);

    // 12. Playroom Wing 3-Sided Pitched Hip Roof (right side)
    g.add(
      buildAttachedHipRoof({
        xWall: brickMaxX,      // 14.387 (tucks 0.25 into main house wall)
        xOut: 23.245 + 1.0,    // 24.245 (~12" overhang past playroom outer brick)
        zMin: -2.054 - 1.0,    // -3.054 (~12" overhang at back)
        zMax: 13.20,           // tucks cleanly behind main house pent-roof eave (14.062)
        yEave: 8.70,           // slightly lower fascia matching front2.jpg, avoids bargeboard clipping
        yPeak: 11.10,          // cleanly below Floor 2 right window sills (11.68)
        hipInset: 4.5,
        fasciaH: 0.44,
        trimMat: this.mats.trim,
        slateMat: this.mats.slate,
        darkMetalMat: this.mats.darkMetal,
      })
    );

    // 13. Mudroom & Downstairs Bath Bump-Out 3-Sided Pitched Hip Roof (left side) + White Steps + Tesla Powerwall/EV Charger
    g.add(
      buildAttachedHipRoof({
        xWall: brickMinX,      // -14.779 (tucks 0.25 into main house wall)
        xOut: -21.014 - 1.0,   // -22.014 (~12" overhang past mudroom/bath outer wall)
        zMin: -11.004 - 1.0,   // -12.004 (~12" overhang at back)
        zMax: 2.179 + 1.0,     // +3.179 (~12" overhang over mudroom entry door)
        yEave: 8.92,
        yPeak: 11.20,          // cleanly below Floor 2 left window sills (11.68)
        hipInset: 4.0,
        fasciaH: 0.44,
        trimMat: this.mats.trim,
        slateMat: this.mats.slate,
        darkMetalMat: this.mats.darkMetal,
      })
    );

    // Photo-matched Mudroom base skirt, corner trim, door casing & wrap-around 2-step stairs
    // Reference outer faces: brick x=-14.779, mudroom left siding x=-21.014, front siding z=2.179, driveway y=-1.08
    const mudCast = this.options.quality !== "low";

    // White base skirt / watertable fascia wrapping foundation below siding
    const mudFrontSkirt = new THREE.Mesh(new THREE.BoxGeometry(6.28, 1.18, 0.10), this.mats.trim);
    mudFrontSkirt.position.set(-17.92, -0.51, 2.19);
    mudFrontSkirt.receiveShadow = true;
    const mudLeftSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.18, 7.09), this.mats.trim);
    mudLeftSkirt.position.set(-21.01, -0.51, -1.305);
    mudLeftSkirt.receiveShadow = true;
    g.add(mudFrontSkirt, mudLeftSkirt);

    // White vertical corner trim boards & mudroom door exterior casing
    const mudCornerFL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 8.55, 0.09), this.mats.trim);
    mudCornerFL.position.set(-20.84, 4.275, 2.20);
    const mudCornerSide = new THREE.Mesh(new THREE.BoxGeometry(0.09, 8.55, 0.42), this.mats.trim);
    mudCornerSide.position.set(-21.04, 4.275, 2.00);
    const mudCornerFR = new THREE.Mesh(new THREE.BoxGeometry(0.38, 8.55, 0.09), this.mats.trim);
    mudCornerFR.position.set(-14.97, 4.275, 2.20);
    const mudTrimDivider = new THREE.Mesh(new THREE.BoxGeometry(0.09, 8.55, 0.34), this.mats.trim);
    mudTrimDivider.position.set(-21.04, 4.275, -4.61);
    const mudDoorTrimL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 6.72, 0.10), this.mats.trim);
    mudDoorTrimL.position.set(-19.46, 3.36, 2.20);
    const mudDoorTrimR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 6.72, 0.10), this.mats.trim);
    mudDoorTrimR.position.set(-16.57, 3.36, 2.20);
    const mudDoorTrimTop = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.34, 0.11), this.mats.trim);
    mudDoorTrimTop.position.set(-18.01, 6.84, 2.20);
    const mudThreshold = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.28, 0.20), this.mats.trim);
    mudThreshold.position.set(-18.01, -0.08, 2.28);
    mudThreshold.receiveShadow = true;
    g.add(mudCornerFL, mudCornerSide, mudCornerFR, mudTrimDivider, mudDoorTrimL, mudDoorTrimR, mudDoorTrimTop, mudThreshold);

    // Top Step (upper box step): white riser + 2 dark espresso-brown bullnose deck planks
    const topRiser = new THREE.Mesh(new THREE.BoxGeometry(5.07, 0.35, 1.12), this.mats.trim);
    topRiser.position.set(-17.315, -0.475, 2.74);
    topRiser.castShadow = mudCast;
    topRiser.receiveShadow = true;
    g.add(topRiser);

    for (const tz of [2.4725, 3.0775]) {
      const topPlank = new THREE.Mesh(new THREE.BoxGeometry(5.14, 0.10, 0.585), this.mats.mudStepTread);
      topPlank.position.set(-17.35, -0.25, tz);
      topPlank.castShadow = mudCast;
      topPlank.receiveShadow = true;
      g.add(topPlank);
    }

    // Bottom Step (wrap-around L-shaped lower box step): white riser + dark espresso-brown bullnose planks
    const botRiser = new THREE.Mesh(new THREE.BoxGeometry(6.57, 0.36, 2.24), this.mats.trim);
    botRiser.position.set(-18.065, -0.92, 3.30);
    botRiser.castShadow = mudCast;
    botRiser.receiveShadow = true;
    g.add(botRiser);

    // 4 composite deck planks across z=2.18..4.49 with subtle 0.02 ft groove seams
    const botPlankZ = [2.46, 3.035, 3.615, 4.205];
    const botPlankD = [0.555, 0.555, 0.56, 0.57];
    for (let i = 0; i < botPlankZ.length; i++) {
      const botPlank = new THREE.Mesh(new THREE.BoxGeometry(6.64, 0.10, botPlankD[i]), this.mats.mudStepTread);
      botPlank.position.set(-18.10, -0.69, botPlankZ[i]);
      botPlank.castShadow = mudCast;
      botPlank.receiveShadow = true;
      g.add(botPlank);
    }

    // Concrete foundation plinth flush under left Mudroom & Downstairs Bath wing (zero protruding ledge!)
    const mudFoundation = makeTiledBox(6.5, 3.6, 12.6, this.mats.concrete, 4.0, false);
    mudFoundation.position.set(-17.55, -1.75, -4.4);
    g.add(mudFoundation);

    // Fix 4: Solid concrete crawlspace foundation filling the front-right Living Room setback (x: 1.75..14.15, z: 6.0..12.16)
    const frontCrawlFoundation = makeTiledBox(12.4, 8.32, 6.16, this.mats.concrete, 4.0, false);
    frontCrawlFoundation.position.set(7.95, -4.09, 9.08);
    g.add(frontCrawlFoundation);

    // Photo-accurate Tesla Powerwall 3 (pushed left next to brick/siding transition) & energy conduits/hardware
    const pwGroup = new THREE.Group();
    const pwHeatsink = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.62, 2.08), this.mats.stainless);
    pwHeatsink.position.set(-21.10, 2.25, -3.30);
    const pwFaceMat = new THREE.MeshStandardMaterial({
      map: this.textures.powerwallFace,
      roughness: 0.22,
      metalness: 0.08,
    });
    const pwBodyMats = [
      this.mats.powerwall, pwFaceMat,
      this.mats.powerwall, this.mats.powerwall,
      this.mats.powerwall, this.mats.powerwall,
    ];
    const pwBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.70, 2.16), pwBodyMats);
    pwBox.position.set(-21.30, 2.25, -3.30);
    pwGroup.add(pwHeatsink, pwBox);
    this._energyFlow = buildPowerwallAndEnergyFlow(g, {
      glowTex: this.textures.lightGlow,
      quality: this.options.quality,
      conduitMat: this.mats.stainless,
      darkMetalMat: this.mats.darkMetal,
      powerwallMat: this.mats.powerwall,
      glassMat: this.mats.glass,
    });
    this._registerDevice(pwBox, "sensor.my_home_percentage_charged", "Tesla Powerwall 3", "battery", null, "powerwall");
    if (this._energyFlow?.stormBadge) {
      this._registerDevice(
        this._energyFlow.stormBadge,
        "sensor.my_home_percentage_charged",
        "Tesla Powerwall 3",
        "battery",
        null,
        "powerwall"
      );
    }
    if (this._energyFlow?.gatewayBox) {
      this._registerDevice(
        this._energyFlow.gatewayBox,
        "sensor.my_home_grid_power",
        "Tesla Backup Gateway",
        "solar",
        null,
        "solar"
      );
    }
    if (this._energyFlow?.meterBox) {
      this._registerDevice(
        this._energyFlow.meterBox,
        "sensor.my_home_grid_power",
        "Utility Electric Meter",
        "solar",
        null,
        "solar"
      );
    }

    // SPAN Drive EV Charger with wordmark faceplate, lower holster bay & docked J1772 plug/cable
    const evBack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.62, 0.68), this.mats.darkMetal);
    evBack.position.set(-21.13, 3.22, 0.65);
    const evFaceMat = new THREE.MeshStandardMaterial({
      map: this.textures.spanFace,
      roughness: 0.24,
      metalness: 0.06,
    });
    const evMats = [
      this.mats.darkMetal, evFaceMat,
      this.mats.powerwall, this.mats.powerwall,
      this.mats.powerwall, this.mats.powerwall,
    ];
    const evBox = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.38, 0.58), evMats);
    evBox.position.set(-21.27, 3.32, 0.65);
    const evLedMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 0.15,
    });
    const evLed = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.30), evLedMat);
    evLed.position.set(-21.34, 2.66, 0.65);
    // Inner static cable wrap around charger body
    const cable1 = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.052, 8, 22), this.mats.darkMetal);
    cable1.rotation.y = Math.PI / 2;
    cable1.position.set(-21.15, 3.16, 0.65);
    // Docked SPAN Drive J1772 plug handle & outer coiled loop (hidden while connected to EV9)
    this._spanDockedPlug = new THREE.Group();
    const dockedPlugObj = buildSpanDrivePlugMesh({ includeOpenFlap: false });
    dockedPlugObj.group.position.set(-21.26, 2.52, 0.65);
    const cable2 = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.05, 8, 22), this.mats.darkMetal);
    cable2.rotation.y = Math.PI / 2;
    cable2.position.set(-21.21, 3.10, 0.68);
    this._spanDockedPlug.add(dockedPlugObj.group, cable2);
    this._registerDevice(evBox, "binary_sensor.span_panel_drive_car_charger_charging", "SPAN Drive EV Charger", "binary_active", evLedMat, "ev_charger");
    g.add(pwGroup, evBack, evBox, evLed, cable1, this._spanDockedPlug);

    // 14. Exterior light fixtures
    this._addExteriorLightFixtures(g, porchX, porchZ, mainMinX, mainMaxX, mainMinZ, mainMaxZ, soffitY);
  }

  _addExteriorLightFixtures(g, porchX, porchZ, mainMinX, mainMaxX, mainMinZ, mainMaxZ, soffitY) {
    const glowTex = this.textures.lightGlow;
    const mkBulb = (x, y, z, r = 0.2, color = 0xffe0a0, glowScale = 0, glowMap = glowTex) => {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(color),
        emissiveIntensity: 0,
      });
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 8), mat);
      m.position.set(x, y, z);
      g.add(m);
      let glowMat = null;
      if (glowScale > 0) {
        glowMat = new THREE.SpriteMaterial({
          map: glowMap,
          color: color,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const sprite = new THREE.Sprite(glowMat);
        sprite.scale.set(glowScale, glowScale, 1);
        sprite.position.set(x, y, z);
        g.add(sprite);
      }
      return { mesh: m, mat, glowMat };
    };

    const porchBulb = mkBulb(porchX, 6.45, porchZ + 0.45, 0.24, 0xffb866, 3.0);
    this.exteriorLights.push({
      entity_id: "light.front_porch",
      mats: [porchBulb.mat],
      glows: [porchBulb.glowMat],
    });

    // Hyperbolic scalloped wall-wash texture for permanent WLED eave pucks:
    // crisp warm arch near the soffit widening rapidly into a smooth, diffuse brick wash below.
    const washTex = (() => {
      const cw = 128;
      const ch = 256;
      const cv = document.createElement("canvas");
      cv.width = cw;
      cv.height = ch;
      const ctx = cv.getContext("2d");
      const img = ctx.createImageData(cw, ch);
      const smooth = (a, b, x) => {
        const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
        return u * u * (3 - 2 * u);
      };
      const d0 = 0.038;
      const coneSlope = 0.56;
      for (let y = 0; y < ch; y++) {
        const t = y / (ch - 1);
        const rcone = d0 + coneSlope * Math.pow(t, 0.82);
        const halfW = rcone > d0 ? Math.sqrt(Math.max(0, rcone * rcone - d0 * d0)) : 0.005;
        const blur = 0.022 + 0.24 * Math.pow(t, 0.88);
        const topCut = smooth(0.008, 0.042, t);
        const vertFade = (0.34 / Math.pow(1 + 2.6 * t, 1.18)) * Math.pow(1 - t, 0.85);
        const crownSigma = 0.055 + 0.22 * t;
        const crownEnv = smooth(0.012, 0.048, t) * (1 - smooth(0.06, 0.28, t));
        for (let x = 0; x < cw; x++) {
          const dx = Math.abs((x + 0.5) / cw - 0.5);
          const arch = 1 - smooth(Math.max(0, halfW - blur * 0.45), halfW + blur, dx);
          const crown = Math.exp(-0.5 * (dx / crownSigma) * (dx / crownSigma)) * crownEnv;
          const edgeWindow = 1 - smooth(0.36, 0.495, dx);
          const a = Math.min(1, (arch * vertFade + crown * 0.62) * topCut * edgeWindow);
          const idx = (y * cw + x) * 4;
          img.data[idx] = 255;
          img.data[idx + 1] = 255;
          img.data[idx + 2] = 255;
          img.data[idx + 3] = Math.round(a * 255);
        }
      }
      ctx.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(cv);
      if ("SRGBColorSpace" in THREE) tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    })();
    const washGeo = new THREE.PlaneGeometry(1, 1);
    const haloGeo = new THREE.PlaneGeometry(1.45, 1.45);

    // Distribute LED puck lights along 3D polyline runs. Each puck projects its hyperbolic wall wash
    // flush onto its true brick/clapboard/frieze wall plane plus a soft soffit under-glow halo.
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const addInstancedLightRun = (runs, r, colorHex, entityId, meta = null) => {
      const positions = [];
      for (const run of runs) {
        const {
          pts,
          spacing = 1.75,
          normal = [0, 1],
          wallCoord = null,
          washW = 6.4,
          washH = 9.2,
          minY = -1.2,
          minYFn = null,
        } = run;
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const dist = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
          const count = run.count || Math.max(2, Math.round(dist / spacing));
          for (let k = 0; k < count; k++) {
            const t = pts.length === 2 && run.includeEnd !== false && count > 1
              ? k / (count - 1)
              : k / count;
            positions.push({
              p: [
                a[0] + (b[0] - a[0]) * t,
                a[1] + (b[1] - a[1]) * t,
                a[2] + (b[2] - a[2]) * t,
              ],
              n: normal,
              wallCoord,
              washW,
              washH,
              minY,
              minYFn,
            });
          }
          if (meta && dist > 0.2) {
            const va = new THREE.Vector3(a[0], a[1], a[2]);
            const vb = new THREE.Vector3(b[0], b[1], b[2]);
            const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
            const dir = new THREE.Vector3().subVectors(vb, va).normalize();
            const hitCyl = new THREE.Mesh(
              new THREE.CylinderGeometry(0.85, 0.85, dist, 6),
              hitMat
            );
            hitCyl.position.copy(mid);
            hitCyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
            g.add(hitCyl);
            this._registerLightTarget(hitCyl, entityId, meta.label, meta.popupKey, meta.embedEntities);
          }
        }
        if (!(pts.length === 2 && run.includeEnd !== false)) {
          const last = pts[pts.length - 1];
          positions.push({
            p: [last[0], last[1], last[2]],
            n: normal,
            wallCoord,
            washW,
            washH,
            minY,
            minYFn,
          });
        }
      }

      const count = positions.length;
      const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      const bulbInst = new THREE.InstancedMesh(new THREE.SphereGeometry(r, 8, 8), bulbMat, count);
      const haloMat = new THREE.MeshBasicMaterial({
        map: glowTex,
        color: 0xffffff,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const haloInst = new THREE.InstancedMesh(haloGeo, haloMat, count);
      const washMat = new THREE.MeshBasicMaterial({
        map: washTex,
        color: 0xffffff,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const washInst = new THREE.InstancedMesh(washGeo, washMat, count);
      const dummy = new THREE.Object3D();
      const dark = new THREE.Color(0x2a2c31);
      const zeroCol = new THREE.Color(0, 0, 0);
      positions.forEach(({ p, n, wallCoord, washW, washH, minY, minYFn }, idx) => {
        dummy.position.set(p[0], p[1], p[2]);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bulbInst.setMatrixAt(idx, dummy.matrix);
        bulbInst.setColorAt(idx, dark);

        dummy.position.set(p[0], p[1] + 0.04, p[2]);
        dummy.rotation.set(Math.PI / 2, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        haloInst.setMatrixAt(idx, dummy.matrix);
        haloInst.setColorAt(idx, zeroCol);

        const wx = n[0] !== 0 && wallCoord !== null ? wallCoord : p[0] + n[0] * 0.045;
        const wz = n[1] !== 0 && wallCoord !== null ? wallCoord : p[2] + n[1] * 0.045;
        const clampMinY = minYFn ? minYFn(p[0], p[2]) : minY;
        const actualH = Math.max(1.8, Math.min(washH, p[1] - 0.04 - clampMinY));
        dummy.position.set(wx, p[1] - actualH / 2 - 0.04, wz);
        dummy.rotation.set(0, Math.atan2(n[0], n[1]), 0);
        dummy.scale.set(washW, actualH, 1);
        dummy.updateMatrix();
        washInst.setMatrixAt(idx, dummy.matrix);
        washInst.setColorAt(idx, zeroCol);
      });
      bulbInst.instanceMatrix.needsUpdate = true;
      haloInst.instanceMatrix.needsUpdate = true;
      washInst.instanceMatrix.needsUpdate = true;
      haloInst.visible = false;
      washInst.visible = false;
      haloInst.renderOrder = 2;
      washInst.renderOrder = 2;
      g.add(bulbInst, haloInst, washInst);
      if (meta) {
        this._registerLightTarget(bulbInst, entityId, meta.label, meta.popupKey, meta.embedEntities);
      }
      this.wledRuns.push({
        entity_id: entityId,
        count,
        bulbInst,
        haloInst,
        washInst,
        cfg: null,
        on: false,
        dark,
      });
    };

    const permLightMeta = {
      label: "Permanent Outdoor Lights",
      popupKey: "permanent_outdoor_lights",
      embedEntities: [
        "light.permanent_outdoor_lights",
        "light.driveway_camera_floodlight_floodlight",
        "light.backyard_camera_floodlight_floodlight",
        "light.driveway_floodlight",
        "light.backyard_floodlight",
        "light.light_string_left_side",
        "light.light_string_right_side",
      ],
    };

    // Exact permanent outdoor light run — LEFT side (matches night Photos 5, 6 & 7)
    addInstancedLightRun(
      [
        // Mudroom left eave (~7 pucks)
        {
          pts: [[-21.58, 8.44, -11.3], [-21.58, 8.44, 2.55]],
          spacing: 1.95,
          normal: [-1, 0],
          wallCoord: -21.06,
          washW: 6.2,
          washH: 9.2,
          minY: -1.05,
        },
        // Mudroom front eave (~4 pucks)
        {
          pts: [[-20.85, 8.44, 2.75], [-15.35, 8.44, 2.75]],
          spacing: 1.75,
          normal: [0, 1],
          wallCoord: 2.225,
          washW: 5.8,
          washH: 9.2,
          minY: -1.05,
        },
        // Left Gambrel Gable Rake (back slope -> peak -> front slope, matching Photo 5)
        {
          pts: [
            [-15.45, 9.25, -13.2],
            [-15.45, 20.55, -6.85],
            [-15.45, 24.32, 0.05],
            [-15.45, 20.55, 6.95],
            [-15.45, 9.25, 13.3],
          ],
          spacing: 1.85,
          normal: [-1, 0],
          wallCoord: -14.825,
          washW: 6.8,
          washH: 13.2,
          minYFn: (_x, z) => (z >= -12.1 && z <= 3.25 ? 9.05 : -1.05),
        },
        // Main front eave left of porch (2-3 pucks)
        {
          pts: [[-14.35, 8.54, 13.35], [-12.15, 8.54, 13.35]],
          spacing: 1.6,
          normal: [0, 1],
          wallCoord: 12.56,
          washW: 6.2,
          washH: 9.4,
          minY: -1.05,
        },
        // Front porch vestibule left cornice (3 pucks)
        {
          pts: [[-11.82, 7.86, 12.95], [-11.82, 7.86, 16.05]],
          spacing: 1.5,
          normal: [-1, 0],
          wallCoord: -11.58,
          washW: 4.0,
          washH: 3.6,
          minY: 3.8,
        },
        // Front porch vestibule front cornice (5 pucks, Photo 7)
        {
          pts: [[-10.95, 7.86, 16.68], [-4.65, 7.86, 16.68]],
          spacing: 1.57,
          count: 5,
          normal: [0, 1],
          wallCoord: 16.46,
          washW: 4.2,
          washH: 3.6,
          minY: 3.8,
        },
        // Front porch vestibule right cornice (3 pucks)
        {
          pts: [[-3.78, 7.86, 16.05], [-3.78, 7.86, 12.95]],
          spacing: 1.5,
          normal: [1, 0],
          wallCoord: -4.02,
          washW: 4.0,
          washH: 3.6,
          minY: 3.8,
        },
      ],
      0.15,
      0xffdba4,
      "light.light_string_left_side",
      permLightMeta
    );

    // Exact permanent outdoor light run — RIGHT side (matches night Photos 1, 2, 3, 4 & 7)
    addInstancedLightRun(
      [
        // Main front eave right of porch (12 pucks, Photo 7)
        {
          pts: [[-3.35, 8.54, 13.35], [13.95, 8.54, 13.35]],
          spacing: 1.57,
          count: 12,
          normal: [0, 1],
          wallCoord: 12.56,
          washW: 6.4,
          washH: 9.4,
          minY: -1.05,
        },
        // Playroom front eave (5 pucks, Photos 1 & 7)
        {
          pts: [[15.15, 8.24, 13.02], [22.65, 8.24, 13.02]],
          spacing: 1.85,
          count: 5,
          normal: [0, 1],
          wallCoord: 12.56,
          washW: 6.2,
          washH: 9.2,
          minY: -1.15,
        },
        // Playroom right eave (9 pucks)
        {
          pts: [[23.82, 8.24, 11.95], [23.82, 8.24, -1.75]],
          spacing: 1.7,
          count: 9,
          normal: [1, 0],
          wallCoord: 23.295,
          washW: 6.0,
          washH: 9.2,
          minY: -1.15,
        },
        // Right Gambrel Gable Rake (front slope -> peak -> back slope, mirroring left gable)
        {
          pts: [
            [15.06, 9.25, 13.3],
            [15.06, 20.55, 6.95],
            [15.06, 24.32, 0.05],
            [15.06, 20.55, -6.85],
            [15.06, 9.25, -13.2],
          ],
          spacing: 1.85,
          normal: [1, 0],
          wallCoord: 14.433,
          washW: 6.8,
          washH: 13.2,
          minYFn: (_x, z) => {
            if (z < -3.05 || z > 13.25) return -1.05;
            if (z < 1.45) return 8.75 + ((z + 3.05) / 4.5) * 2.35;
            if (z > 8.7) return 8.75 + ((13.2 - z) / 4.5) * 2.35;
            return 11.1;
          },
        },
      ],
      0.15,
      0xffdba4,
      "light.light_string_right_side",
      permLightMeta
    );

    const dwBulb = mkBulb(-14.35, 7.55, 12.75, 0.24, 0xeef6ff, 9.5, this.textures.floodStarburst);
    this.exteriorLights.push({
      entity_id: "light.driveway_camera_floodlight_floodlight",
      fallback_ids: ["light.driveway_floodlight"],
      mats: [dwBulb.mat],
      glows: [dwBulb.glowMat],
    });

    // 4 post-cap globe lights mounted directly on top of the white deck railing corners
    const deckBulbs = [
      mkBulb(4.36, 2.85, -21.94, 0.2, 0xffdca0, 3.2),
      mkBulb(10.15, 2.85, -21.94, 0.2, 0xffdca0, 3.2),
      mkBulb(13.45, 2.85, -21.94, 0.2, 0xffdca0, 3.2),
      mkBulb(23.14, 2.85, -21.94, 0.2, 0xffdca0, 3.2),
    ];
    this.exteriorLights.push({
      entity_id: "light.back_deck_deck_lights",
      mats: deckBulbs.map((b) => b.mat),
      glows: deckBulbs.map((b) => b.glowMat),
    });

    // Backyard catenary string lights: playroom corner -> back-right deck corner -> exterior fence tree -> trampoline tree
    const bySpans = [
      // 1. Playroom corner -> back-right deck corner (along right white deck railing)
      { a: [23.14, 2.75, -2.05], b: [23.14, 2.75, -21.94], sag: 0.16 },
      // 2. Back-right deck corner -> tree just outside the wood privacy fence
      { a: [23.14, 2.75, -21.94], b: [47.4, 3.2, -26.8], sag: 1.15 },
      // 3. Exterior fence tree -> interior tree right next to trampoline & inside black fence
      { a: [47.4, 3.2, -26.8], b: [10.8, 3.6, -42.2], sag: 1.35 },
    ];
    const byBulbPts = [];
    const byMeta = {
      label: "Backyard String Lights",
      popupKey: "backyard_string_lights",
      embedEntities: ["light.backyard_switch_string_lights"],
    };
    for (const span of bySpans) {
      const va = new THREE.Vector3(...span.a);
      const vb = new THREE.Vector3(...span.b);
      const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
      mid.y -= span.sag;
      const curve = new THREE.CatmullRomCurve3([va, mid, vb]);

      const wire = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 20, 0.055, 6, false),
        this.mats.darkMetal
      );
      g.add(wire);

      const hitTube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 16, 0.95, 6, false),
        hitMat
      );
      g.add(hitTube);
      this._registerLightTarget(
        hitTube,
        "light.backyard_switch_string_lights",
        byMeta.label,
        byMeta.popupKey,
        byMeta.embedEntities
      );

      const len = curve.getLength();
      const nBulbs = Math.max(3, Math.floor(len / 2.4));
      for (let i = 1; i < nBulbs; i++) {
        const pt = curve.getPoint(i / nBulbs);
        pt.y -= 0.25;
        byBulbPts.push(pt);
      }
    }
    const byStrMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xffc275),
      emissiveIntensity: 0,
      roughness: 0.25,
    });
    const byStrInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.18, 8, 8),
      byStrMat,
      byBulbPts.length
    );
    const byDummy = new THREE.Object3D();
    const byGlows = [];
    byBulbPts.forEach((pt, idx) => {
      byDummy.position.copy(pt);
      byDummy.updateMatrix();
      byStrInst.setMatrixAt(idx, byDummy.matrix);
      if (this.options.quality !== "low" && glowTex) {
        const gm = new THREE.SpriteMaterial({
          map: glowTex,
          color: 0xffc275,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const sp = new THREE.Sprite(gm);
        sp.scale.set(2.6, 2.6, 1);
        sp.position.copy(pt);
        g.add(sp);
        byGlows.push(gm);
      }
    });
    byStrInst.instanceMatrix.needsUpdate = true;
    g.add(byStrInst);
    this._registerLightTarget(
      byStrInst,
      "light.backyard_switch_string_lights",
      byMeta.label,
      byMeta.popupKey,
      byMeta.embedEntities
    );
    this.exteriorLights.push({
      entity_id: "light.backyard_switch_string_lights",
      mats: [byStrMat],
      glows: byGlows,
    });

    const byBulb = mkBulb(22.85, 8.15, -3.35, 0.24, 0xeef6ff, 10.5, this.textures.floodStarburst);
    this.exteriorLights.push({
      entity_id: "light.backyard_camera_floodlight_floodlight",
      fallback_ids: ["light.backyard_floodlight"],
      mats: [byBulb.mat],
      glows: [byBulb.glowMat],
    });

    const shMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xffbe6b),
      emissiveIntensity: 0,
    });
    const shInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.18, 8, 8), shMat, 4);
    const shDummy = new THREE.Object3D();
    for (let i = 0; i < 4; i++) {
      shDummy.position.set(-3.5 + i * 1.4, -0.6, -15.3);
      shDummy.updateMatrix();
      shInst.setMatrixAt(i, shDummy.matrix);
    }
    shInst.instanceMatrix.needsUpdate = true;
    g.add(shInst);
    const shHitBox = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.6, 4.7), hitMat);
    shHitBox.position.set(-1.3, -1.2, -15.3);
    g.add(shHitBox);
    this._registerLightTarget(
      shInst,
      "light.outdoor_shower_string_lights",
      "Outdoor Shower Lights",
      "outdoor_shower_lights",
      ["light.outdoor_shower_string_lights"]
    );
    this._registerLightTarget(
      shHitBox,
      "light.outdoor_shower_string_lights",
      "Outdoor Shower Lights",
      "outdoor_shower_lights",
      ["light.outdoor_shower_string_lights"]
    );
    this.exteriorLights.push({ entity_id: "light.outdoor_shower_string_lights", mats: [shMat] });
  }

  _buildSiteAndBackyard() {
    const g = this.siteGroup;
    const isLow = this.options.quality === "low";
    const clamp01 = (v) => Math.max(0, Math.min(1, v));
    const smoothstep = (t) => t * t * (3 - 2 * t);

    // Sunken hillside firepit coordinates (16 ft diameter)
    const fpX = 35.4;
    const fpZ = -30.5;
    const fpY = -10.5;
    const fpR = 8.0;

    // Hemlock 5x5 timber-framed mulch play area behind deck (for 15 ft JumpFlex trampoline)
    const mulchPoly = [
      [5.2, -25.4],  // T0 front-left (uphill)
      [21.2, -25.4], // T1 front-right (16.0 ft front edge)
      [23.2, -36.8], // T2 back-right (alongside paver walkway)
      [18.8, -40.6], // T3 back-center-right
      [9.8, -40.6],  // T4 back-center-left
      [5.2, -37.4],  // T5 back-left (12.0 ft left edge; ~20.4 ft bowed back edge)
    ];
    const mulchTopY = -8.75;

    const isInsidePoly = (x, z, poly) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i];
        const [xj, zj] = poly[j];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
          inside = !inside;
        }
      }
      return inside;
    };

    // Retaining wall arc Z profile behind back-left yard (follows updated black fence arc)
    const getRetainingWallZ = (x) => {
      if (x < -3.31) return -29.4;
      if (x <= -1.0) {
        const t = (x - -3.31) / (-1.0 - -3.31);
        return -29.39 + t * (-37.0 - -29.39);
      }
      if (x <= 4.5) {
        const t = (x - -1.0) / (4.5 - -1.0);
        return -37.0 + t * (-42.5 - -37.0);
      }
      if (x <= 14.5) {
        const t = (x - 4.5) / (14.5 - 4.5);
        return -42.5 + t * (-44.8 - -42.5);
      }
      if (x <= 25.5) {
        const t = (x - 14.5) / (25.5 - 14.5);
        return -44.8 + t * (-45.2 - -44.8);
      }
      return -45.2;
    };

    // Unified terrain elevation helper used by ground mesh, fences, retaining walls, paths, firepit, trampoline & trees
    const getTerrainY = (x, z) => {
      let y = -1.25;
      if (x <= -14.8) {
        // Driveway corridor stays level all the way back to the shed doors, then drops underneath shed
        if (z < -11.5 && z > -17.5) {
          const t = (-11.5 - z) / 6.0;
          y = -1.25 - t * 6.95;
        } else if (z <= -17.5) {
          y = -8.2;
          if (z < -34.0) {
            y -= (-34.0 - z) * 0.14 + Math.max(0, 10 - x) * 0.03;
          }
        }
      } else {
        // Main yard: level front lawn right up to front foundation (z >= 6.0), smooth slope down to backyard
        if (z < 6.0 && z > -14.0) {
          const t = (6.0 - z) / 20.0;
          y = -1.25 - t * 6.95;
        } else if (z <= -14.0) {
          // Upper backyard terrace flat at y = -8.2 until z = -20.5
          y = -8.2;
          if (z < -20.5) {
            // Smooth hillside slope down to -10.4 from z = -20.5 to -38.5
            // Keeps under-deck walkout patio flat around x <= 22.8, z >= -23.5
            const rawSlopeT = smoothstep(clamp01((-20.5 - z) / 18.0));
            const patioBlend =
              x <= 22.8 && z > -24.5
                ? smoothstep(clamp01((-23.0 - z) / 2.0))
                : 1.0;
            const dropFactor = z <= -24.5 ? rawSlopeT : rawSlopeT * (0.38 + 0.62 * patioBlend);
            y -= dropFactor * 2.2;
          }
          // Gentle continued downhill slope past z = -37.0 (hilltop dropoff!)
          if (z < -37.0) {
            y -= (-37.0 - z) * 0.14;
          }
          if (z < -44.0) {
            y -= (-44.0 - z) * 0.16;
          }
        }
      }

      // Drop an extra ~2.4 ft outside/behind the curved retaining wall
      if (x >= -4.5 && x <= 27.0) {
        const wz = getRetainingWallZ(x);
        if (z < wz) {
          const dropT = smoothstep(clamp01((wz - z) / 3.2));
          y -= dropT * 2.4;
        }
      }

      // Depress terrain cleanly underneath level trampoline mulch pad so grass never clips through
      if (isInsidePoly(x, z, mulchPoly)) {
        y = Math.min(y, mulchTopY - 0.18);
      }

      // Carve sunken firepit basin flush to fpY - 0.18 so grass triangles never clip into pea gravel
      const distFp = Math.hypot(x - fpX, z - fpZ);
      if (distFp < fpR + 1.0) {
        const innerY = fpY - 0.18;
        if (distFp <= fpR + 0.45) {
          y = Math.min(y, innerY);
        } else if (z <= fpZ + 2.5) {
          const blend = smoothstep(clamp01((distFp - (fpR + 0.45)) / 0.55));
          y = innerY * (1 - blend) + y * blend;
        }
      }
      return y;
    };

    // 1. Sloped front-to-back terrain (168x156 ft; half subdivision on low quality for Pi 4)
    const groundGeo =
      isLow
        ? new THREE.PlaneGeometry(168, 156, 48, 44)
        : new THREE.PlaneGeometry(168, 156, 96, 88);
    groundGeo.rotateX(-Math.PI / 2);
    groundGeo.translate(8, 0, -18);
    const pos = groundGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      let y = getTerrainY(x, z);
      // Only excavate rear walkout basement footprint (never sink front lawn z >= 4.5!)
      if (x > -14.0 && x < 22.6 && z > -12.0 && z < 4.5) {
        y = -8.5;
      }
      // Drop terrain slightly beneath the asphalt street so no grass Z-fights through it
      if (z >= 28.8) {
        y = -1.52;
      }
      pos.setY(i, y);
    }
    groundGeo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({
      map: this.textures.grass,
      roughness: 0.96,
      metalness: 0.0,
    });
    this._groundMat = groundMat;
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    g.add(ground);

    // 2. Gravel Driveway (left side — extended back to front of shed at z = -12.0)
    const dwMat = new THREE.MeshStandardMaterial({
      map: this.textures.gravel,
      roughness: 0.95,
    });
    const paverMat = new THREE.MeshStandardMaterial({
      map: this.textures.concrete,
      color: 0xc2beb6,
      roughness: 0.88,
    });
    const driveway = new THREE.Mesh(new THREE.BoxGeometry(22.0, 0.2, 36.4), dwMat);
    driveway.position.set(-26.45, -1.18, 6.2);
    driveway.receiveShadow = true;
    g.add(driveway);

    // Concrete walkway flush against mudroom bottom step riser (z = 4.42) connecting to Whittier St sidewalk (z = 24.60)
    const mudWalkway = new THREE.Mesh(new THREE.BoxGeometry(3.80, 0.22, 20.18), this.mats.concrete);
    mudWalkway.position.set(-16.95, -1.16, 14.51);
    mudWalkway.receiveShadow = true;
    g.add(mudWalkway);
    const seamMat = new THREE.MeshStandardMaterial({ color: 0x8f8c84, roughness: 0.95 });
    for (let sz = 7.2; sz <= 23.0; sz += 3.2) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(3.81, 0.02, 0.06), seamMat);
      seam.position.set(-16.95, -1.045, sz);
      g.add(seam);
    }

    // White left-driveway vinyl privacy fence (visible in front2.jpg)
    const leftFence = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.5, 28.3), this.mats.trim);
    leftFence.position.set(-37.5, 1.05, 2.35);
    leftFence.castShadow = !isLow;
    leftFence.receiveShadow = true;
    g.add(leftFence);

    // Two dark wheeled trash/recycling bins behind the mudroom (visible in left_side2.jpg)
    const binMat = new THREE.MeshStandardMaterial({ color: 0x2f3530, roughness: 0.82 });
    const binLidMat = new THREE.MeshStandardMaterial({ color: 0x202521, roughness: 0.72 });
    for (const bx of [-16.2, -18.3]) {
      const bin = new THREE.Mesh(new THREE.BoxGeometry(1.65, 3.0, 1.65), binMat);
      bin.position.set(bx, 0.35, -11.5);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.2, 1.72), binLidMat);
      lid.position.set(bx, 1.92, -11.5);
      g.add(bin, lid);
    }

    // Exact 8ft wide x 10ft deep lean-to shed (8ft tall front -> 6ft tall rear),
    // front face aligned with back of house (z = -12.07), elevated on four 6"x6" posts with floor level to driveway!
    const shedX = -32.3;
    const shedW = 8.0;
    const shedFrontZ = -12.07;
    const shedBackZ = -22.07;
    const shedZ = (shedFrontZ + shedBackZ) / 2;
    const shedFloorY = -1.1;
    const shedFrontTopY = shedFloorY + 8.0; // +6.9
    const shedBackTopY = shedFloorY + 6.0;  // +4.9

    // Extruded right-trapezoid lean-to body (rotation.y = +PI/2 maps local x -> -worldZ)
    const shedShape = new THREE.Shape();
    shedShape.moveTo(-shedFrontZ, shedFloorY);
    shedShape.lineTo(-shedBackZ, shedFloorY);
    shedShape.lineTo(-shedBackZ, shedBackTopY);
    shedShape.lineTo(-shedFrontZ, shedFrontTopY);
    shedShape.closePath();

    const shedGeo = new THREE.ExtrudeGeometry(shedShape, { depth: shedW, bevelEnabled: false });
    scaleShapeUVs(shedGeo, 3.6);
    const dwShed = new THREE.Mesh(shedGeo, this.mats.clapboard);
    dwShed.rotation.y = Math.PI / 2;
    dwShed.position.set(shedX - shedW / 2, 0, 0);
    dwShed.castShadow = !isLow;
    dwShed.receiveShadow = true;

    const dwShedRim = new THREE.Mesh(new THREE.BoxGeometry(shedW + 0.25, 0.35, 10.25), this.mats.wood);
    dwShedRim.position.set(shedX, shedFloorY - 0.12, shedZ);

    // Slanted lean-to roof overhanging 0.5ft on all sides (highest at front)
    const shedFascia = buildRoofSlope(
      shedX - shedW / 2 - 0.5, shedX + shedW / 2 + 0.5,
      shedFrontZ + 0.5, shedFrontTopY + 0.1,
      shedBackZ - 0.5, shedBackTopY - 0.1,
      0.24, this.mats.trim, 4.0
    );
    const shedRoofTop = buildRoofSlope(
      shedX - shedW / 2 - 0.55, shedX + shedW / 2 + 0.55,
      shedFrontZ + 0.55, shedFrontTopY + 0.32,
      shedBackZ - 0.55, shedBackTopY + 0.12,
      0.22, this.mats.slate, 4.0
    );

    // Front double wood barn doors + trim frame
    const dwShedDoorFrame = new THREE.Mesh(new THREE.BoxGeometry(5.0, 6.5, 0.12), this.mats.trim);
    dwShedDoorFrame.position.set(shedX, shedFloorY + 3.25, shedFrontZ + 0.03);
    const dwShedDoor = new THREE.Mesh(new THREE.BoxGeometry(4.6, 6.2, 0.16), this.mats.wood);
    dwShedDoor.position.set(shedX, shedFloorY + 3.1, shedFrontZ + 0.07);
    g.add(dwShed, dwShedRim, shedFascia, shedRoofTop, dwShedDoorFrame, dwShedDoor);

    // Four 6"x6" (0.5 x 0.5 ft) wooden support posts down to backyard grade (y = -8.4)
    const shedPostGeo = new THREE.BoxGeometry(0.5, 7.3, 0.5);
    for (const [px, pz] of [
      [-35.9, -12.45],
      [-28.7, -12.45],
      [-35.9, -21.65],
      [-28.7, -21.65],
    ]) {
      const post = new THREE.Mesh(shedPostGeo, this.mats.wood);
      post.position.set(px, -4.75, pz);
      post.castShadow = !isLow;
      g.add(post);
    }

    // 3. Full-width Front Concrete Sidewalk + Curb + Asphalt Street + Red Brick Walkway
    const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(168, 0.24, 4.2), this.mats.concrete);
    sidewalk.position.set(8, -1.15, 26.5);
    sidewalk.receiveShadow = true;
    g.add(sidewalk);

    const curb = new THREE.Mesh(new THREE.BoxGeometry(168, 0.42, 0.45), this.mats.concrete);
    curb.position.set(8, -1.20, 28.8);
    curb.receiveShadow = true;
    g.add(curb);

    const asphaltMat = new THREE.MeshStandardMaterial({
      map: this.textures.gravel,
      color: 0x4b515a,
      roughness: 0.94,
      metalness: 0.02,
    });
    const street = new THREE.Mesh(new THREE.BoxGeometry(168, 0.24, 27.2), asphaltMat);
    street.position.set(8, -1.36, 42.6);
    street.receiveShadow = true;
    g.add(street);

    const drainGrate = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 1.4), this.mats.darkMetal);
    drainGrate.position.set(30.5, -1.23, 30.0);
    g.add(drainGrate);

    const walkway = makeTiledBox(4.4, 0.22, 10.5, this.mats.brickStep, 3.0, false);
    walkway.position.set(-7.8, -1.15, 20.5);
    g.add(walkway);

    // 3m: Exact 20 ft x 19 ft Back-Right Wrap-Around Deck flush with right side of playroom (x = 23.25)
    const deckRightX = 23.25;
    const deckLeftX = 4.25;   // 19.0 ft across back
    const deckBackZ = -22.05; // 20.0 ft from sunroom back (-2.05) to deck back railing (-22.05)
    const deckWoodMat = new THREE.MeshStandardMaterial({
      color: 0x6b5c4d,
      roughness: 0.9,
      metalness: 0.0,
    });

    const deckMain = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.55, 9.80), this.mats.redDeckBase);
    deckMain.position.set(13.75, -0.45, -17.15);
    deckMain.castShadow = !isLow;
    deckMain.receiveShadow = true;
    const deckMainTop = new THREE.Mesh(new THREE.BoxGeometry(18.92, 0.06, 9.72), deckWoodMat);
    deckMainTop.position.set(13.75, -0.15, -17.15);
    deckMainTop.receiveShadow = true;

    const deckWing = new THREE.Mesh(new THREE.BoxGeometry(9.05, 0.55, 10.35), this.mats.redDeckBase);
    deckWing.position.set(18.725, -0.45, -7.075);
    deckWing.castShadow = !isLow;
    deckWing.receiveShadow = true;
    const deckWingTop = new THREE.Mesh(new THREE.BoxGeometry(8.98, 0.06, 10.28), deckWoodMat);
    deckWingTop.position.set(18.725, -0.15, -7.075);
    deckWingTop.receiveShadow = true;
    g.add(deckMain, deckMainTop, deckWing, deckWingTop);

    // Realistic white deck railings (posts + top/bottom rails + instanced vertical balusters)
    const rMat = this.mats.trim;
    const balusterMatrices = [];
    const balDummy = new THREE.Object3D();
    const xAxisRef = new THREE.Vector3(1, 0, 0);

    const addDeckRailing = (x1, z1, x2, z2) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 0.2) return;
      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;
      const dir = new THREE.Vector3(x2 - x1, 0, z2 - z1).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(xAxisRef, dir);

      const topRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.16, 0.22), rMat);
      topRail.position.set(mx, 2.82, mz);
      topRail.quaternion.copy(quat);
      const botRail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, 0.18), rMat);
      botRail.position.set(mx, 0.20, mz);
      botRail.quaternion.copy(quat);
      g.add(topRail, botRail);

      const nPosts = Math.max(2, Math.round(len / 8.5) + 1);
      for (let i = 0; i < nPosts; i++) {
        const t = i / (nPosts - 1);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.1, 0.32), rMat);
        post.position.set(x1 + (x2 - x1) * t, 1.38, z1 + (z2 - z1) * t);
        post.castShadow = !isLow;
        g.add(post);
      }

      const nBal = Math.max(2, Math.floor(len / 0.55));
      for (let i = 1; i < nBal; i++) {
        const t = i / nBal;
        balDummy.position.set(x1 + (x2 - x1) * t, 1.50, z1 + (z2 - z1) * t);
        balDummy.rotation.set(0, 0, 0);
        balDummy.scale.set(1, 1, 1);
        balDummy.updateMatrix();
        balusterMatrices.push(balDummy.matrix.clone());
      }
    };

    addDeckRailing(23.14, -2.05, 23.14, -21.94);   // right side
    addDeckRailing(4.36, -12.42, 4.36, -21.94);   // left side
    addDeckRailing(4.36, -21.94, 10.05, -21.94);  // back left of stair opening
    addDeckRailing(13.45, -21.94, 23.14, -21.94); // back right of stair opening

    // 5 white deck support posts down to backyard grade
    for (const [px, pz] of [
      [4.45, -21.80],
      [10.15, -21.80],
      [13.45, -21.80],
      [23.05, -21.80],
      [23.05, -12.20],
    ]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.6, 0.45), rMat);
      post.position.set(px, -4.4, pz);
      g.add(post);
    }

    // Parallel Deck Stairs: landing extending 3.1 ft past back edge, 10 steps descending +X flush with x = 23.25
    const stairLanding = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.55, 3.1), this.mats.redDeckBase);
    stairLanding.position.set(11.75, -0.45, -23.60);
    stairLanding.castShadow = !isLow;
    stairLanding.receiveShadow = true;
    const stairLandingTop = new THREE.Mesh(new THREE.BoxGeometry(3.32, 0.06, 3.02), deckWoodMat);
    stairLandingTop.position.set(11.75, -0.15, -23.60);
    g.add(stairLanding, stairLandingTop);

    addDeckRailing(10.15, -22.05, 10.15, -25.05);
    addDeckRailing(10.15, -25.05, 13.45, -25.05);
    for (const [px, pz] of [
      [10.25, -24.95],
      [13.30, -24.95],
    ]) {
      const lp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7.6, 0.4), rMat);
      lp.position.set(px, -4.4, pz);
      g.add(lp);
    }

    const stairBotY = getTerrainY(23.25, -23.60);
    const stairSteps = 10;
    const stepW = (deckRightX - 13.45) / stairSteps; // 0.98 ft each -> bottom edge flush at 23.25!
    for (let s = 0; s < stairSteps; s++) {
      const sx = 13.45 + (s + 0.5) * stepW;
      const sy = -0.35 - ((s + 1) / stairSteps) * (-0.35 - (stairBotY + 0.25));
      const ds = new THREE.Mesh(new THREE.BoxGeometry(stepW + 0.08, 0.30, 3.05), rMat);
      ds.position.set(sx, sy, -23.60);
      ds.receiveShadow = true;
      const tread = new THREE.Mesh(new THREE.BoxGeometry(stepW + 0.04, 0.06, 2.98), deckWoodMat);
      tread.position.set(sx, sy + 0.16, -23.60);
      g.add(ds, tread);
    }

    // Sloped outer white handrail, lower rail, stringer beam, sloped balusters & bottom newel post
    const railStart = new THREE.Vector3(13.45, 2.82, -25.05);
    const railEnd = new THREE.Vector3(23.25, stairBotY + 3.15, -25.05);
    const railLen = railStart.distanceTo(railEnd);
    const railMid = new THREE.Vector3().addVectors(railStart, railEnd).multiplyScalar(0.5);
    const railDir = new THREE.Vector3().subVectors(railEnd, railStart).normalize();
    const stairHandrail = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.20, 0.22), rMat);
    stairHandrail.position.copy(railMid);
    stairHandrail.quaternion.setFromUnitVectors(xAxisRef, railDir);

    const lowRailStart = new THREE.Vector3(13.45, 0.25, -25.05);
    const lowRailEnd = new THREE.Vector3(23.25, stairBotY + 0.55, -25.05);
    const lowRailMid = new THREE.Vector3().addVectors(lowRailStart, lowRailEnd).multiplyScalar(0.5);
    const stairLowRail = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.14, 0.16), rMat);
    stairLowRail.position.copy(lowRailMid);
    stairLowRail.quaternion.setFromUnitVectors(xAxisRef, railDir);

    const botNewel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.35, 0.32), rMat);
    botNewel.position.set(23.25, stairBotY + 1.65, -25.05);
    g.add(stairHandrail, stairLowRail, botNewel);

    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      const bx = 13.45 + (23.25 - 13.45) * t;
      const topY = railStart.y + (railEnd.y - railStart.y) * t;
      const botY = lowRailStart.y + (lowRailEnd.y - lowRailStart.y) * t;
      balDummy.position.set(bx, (topY + botY) / 2, -25.05);
      balDummy.rotation.set(0, 0, 0);
      balDummy.scale.set(1, (topY - botY) / 2.55, 1);
      balDummy.updateMatrix();
      balusterMatrices.push(balDummy.matrix.clone());
    }

    if (balusterMatrices.length > 0) {
      const balInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.10, 2.55, 0.10),
        rMat,
        balusterMatrices.length
      );
      balusterMatrices.forEach((m, idx) => balInst.setMatrixAt(idx, m));
      balInst.instanceMatrix.needsUpdate = true;
      g.add(balInst);
    }

    // Stringer beam underneath parallel steps
    const strStart = new THREE.Vector3(13.45, -0.55, -25.05);
    const strEnd = new THREE.Vector3(23.25, stairBotY + 0.15, -25.05);
    const strLen = strStart.distanceTo(strEnd);
    const strMid = new THREE.Vector3().addVectors(strStart, strEnd).multiplyScalar(0.5);
    const strDir = new THREE.Vector3().subVectors(strEnd, strStart).normalize();
    const stairStringer = new THREE.Mesh(new THREE.BoxGeometry(strLen, 0.36, 0.22), rMat);
    stairStringer.position.copy(strMid);
    stairStringer.quaternion.setFromUnitVectors(xAxisRef, strDir);
    g.add(stairStringer);

    // Concrete walkout patio underneath the deck (fits cleanly inside z: -22.05)
    const patio = new THREE.Mesh(new THREE.BoxGeometry(18.2, 0.22, 9.6), this.mats.concrete);
    patio.position.set(13.65, -8.15, -17.2);
    patio.receiveShadow = true;
    g.add(patio);

    // Curved terrain-following tumbled grey paver walkway from deck stairs (23.25, -23.60) around firepit
    const walkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(23.25, 0, -23.60),
      new THREE.Vector3(24.15, 0, -26.80),
      new THREE.Vector3(24.65, 0, -30.50),
      new THREE.Vector3(25.55, 0, -34.40),
      new THREE.Vector3(28.10, 0, -37.80),
    ]);
    const walkSegs = 18;
    const walkPts = [];
    for (let i = 0; i <= walkSegs; i++) {
      const p = walkCurve.getPoint(i / walkSegs);
      const t = i / walkSegs;
      const smoothLinY = stairBotY * (1 - t) + (fpY + 0.10) * t;
      const py = Math.max(smoothLinY, getTerrainY(p.x, p.z) + 0.16);
      walkPts.push(new THREE.Vector3(p.x, py, p.z));
    }
    for (let i = 0; i < walkSegs; i++) {
      const a = walkPts[i];
      const b = walkPts[i + 1];
      const segLen = a.distanceTo(b) + 0.34;
      const segMid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      const segDir = new THREE.Vector3().subVectors(b, a).normalize();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.26, 3.2), this.mats.paverWalkway);
      slab.position.copy(segMid);
      slab.quaternion.setFromUnitVectors(xAxisRef, segDir);
      slab.receiveShadow = true;
      g.add(slab);
    }

    // Flared paver apron into the firepit entrance opening at (26.2, -30.5) -> (27.8, -30.5)
    const fpApron = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.26, 3.4), this.mats.paverWalkway);
    fpApron.position.set(26.5, fpY + 0.08, -30.5);
    fpApron.receiveShadow = true;
    g.add(fpApron);

    // Irregular flat grey flagstone stepping slabs at downhill end of walkway
    const flagMat = new THREE.MeshStandardMaterial({ color: 0x808384, roughness: 0.92 });
    const flagSpecs = [
      [27.8, -38.4, 1.35, 1.0, 0.15],
      [29.1, -38.9, 1.15, 0.88, -0.4],
      [28.5, -39.9, 1.45, 0.95, 0.6],
      [30.0, -40.2, 1.05, 0.82, 1.1],
    ];
    for (const [fx, fz, sx, sz, ry] of flagSpecs) {
      const flag = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.04, 0.18, 7), flagMat);
      flag.scale.set(sx, 1, sz);
      flag.rotation.y = ry;
      flag.position.set(fx, getTerrainY(fx, fz) + 0.09, fz);
      flag.receiveShadow = true;
      g.add(flag);
    }

    // Hemlock 5x5 timber-framed mulch play area + realistic 15 ft JumpFlex trampoline
    this._buildTrampolinePlayArea(g, mulchPoly, mulchTopY, getTerrainY, isLow);

    // Sunken 16 ft diameter Hillside Firepit Patio: pea gravel base + staggered tumbled block retaining wall + Solo Stove
    const fpBase = new THREE.Mesh(new THREE.CylinderGeometry(fpR, fpR, 0.36, 36), this.mats.peaGravel);
    fpBase.position.set(fpX, fpY, fpZ);
    fpBase.receiveShadow = true;
    g.add(fpBase);

    // Staggered 3D retaining wall blocks matching reference photo (open entrance gap 160°..202° facing walkway)
    const blockW = 1.18;
    const blockH = 0.56;
    const blockD = 0.84;
    const wallR = fpR + 0.42;
    const blockMatrices = [];
    const blockColors = [];
    const bDummy = new THREE.Object3D();
    const blockPalette = [0xdccfb8, 0xcac6be, 0xb0b2b0, 0xd4c6ae, 0xbdbab3];
    const tmpBlockCol = new THREE.Color();

    const getCourseCountAtDeg = (deg) => {
      // Normalize to [0, 360) where 0=+X, 90=+Z (house/uphill), 180=-X (walkway), 270=-Z (downhill/open)
      const a = ((deg % 360) + 360) % 360;
      if (a >= 160 && a <= 202) return 0; // clean walkway entrance gap
      if (a > 240 && a < 335) return 0;   // open downhill rear side
      if (a >= 10 && a <= 142) return 4;  // uphill front retaining wall
      if ((a > 142 && a <= 156) || (a >= 335 || a < 10)) return 3;
      if ((a > 156 && a < 160) || (a > 202 && a <= 225)) return 2;
      return 1; // low tapering edging along 225..240
    };

    const stepDeg = ((blockW + 0.03) / wallR) * (180 / Math.PI);
    const numAngles = Math.round(360 / stepDeg);
    for (let course = 0; course < 4; course++) {
      const stagger = course % 2 === 1 ? stepDeg * 0.5 : 0;
      for (let i = 0; i < numAngles; i++) {
        const deg = i * stepDeg + stagger;
        const maxCourses = getCourseCountAtDeg(deg);
        if (course >= maxCourses) continue;
        const rad = (deg * Math.PI) / 180;
        const bx = fpX + Math.cos(rad) * wallR;
        const bz = fpZ + Math.sin(rad) * wallR;
        const by = fpY + 0.14 + course * blockH + blockH / 2;
        bDummy.position.set(bx, by, bz);
        bDummy.rotation.set(0, -rad + Math.PI / 2, 0);
        bDummy.scale.set(1, 1, 1);
        bDummy.updateMatrix();
        blockMatrices.push(bDummy.matrix.clone());
        const hashIdx = Math.abs(Math.floor(Math.sin((i + 1) * 19.3 + course * 41.7) * 1000)) % blockPalette.length;
        tmpBlockCol.setHex(blockPalette[hashIdx]);
        blockColors.push(tmpBlockCol.clone());
      }
    }
    if (blockMatrices.length > 0) {
      const blockInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(blockW, blockH - 0.02, blockD),
        this.mats.retainingBlock,
        blockMatrices.length
      );
      blockMatrices.forEach((m, idx) => {
        blockInst.setMatrixAt(idx, m);
        blockInst.setColorAt(idx, blockColors[idx]);
      });
      blockInst.instanceMatrix.needsUpdate = true;
      if (blockInst.instanceColor) blockInst.instanceColor.needsUpdate = true;
      blockInst.castShadow = !isLow;
      blockInst.receiveShadow = true;
      g.add(blockInst);
    }

    // Large Solo Stove (Yukon 27") in center of pea gravel patio
    const soloGroup = new THREE.Group();
    soloGroup.position.set(fpX, fpY + 0.18, fpZ);
    const soloOuterMat = new THREE.MeshStandardMaterial({
      color: 0xb6b0a6,
      metalness: 0.72,
      roughness: 0.34,
      side: THREE.DoubleSide,
    });
    const soloBandMat = new THREE.MeshStandardMaterial({
      color: 0x7a6552,
      metalness: 0.6,
      roughness: 0.48,
      side: THREE.DoubleSide,
    });
    const soloDrum = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 1.38, 24, 1, true), soloOuterMat);
    soloDrum.position.y = 0.69;
    soloDrum.castShadow = !isLow;
    const soloBand = new THREE.Mesh(new THREE.CylinderGeometry(1.158, 1.158, 0.45, 24, 1, true), soloBandMat);
    soloBand.position.y = 0.28;
    const soloTopRing = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1.15, 0.18, 24, 1, true), soloOuterMat);
    soloTopRing.position.y = 1.47;
    const soloCavity = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.96, 0.92, 20), this.mats.fireboxDark);
    soloCavity.position.y = 0.56;
    const logMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.95 });
    for (let li = 0; li < 3; li++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.25, 7), logMat);
      log.position.set(Math.cos(li * 2.1) * 0.18, 1.05, Math.sin(li * 2.1) * 0.18);
      log.rotation.set(Math.PI / 2 - 0.15, li * 1.1, 0.2);
      soloGroup.add(log);
    }
    const ventInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.06, 8),
      this.mats.fireboxDark,
      20
    );
    const vDummy = new THREE.Object3D();
    for (let vi = 0; vi < 20; vi++) {
      const va = (vi / 20) * Math.PI * 2;
      vDummy.position.set(Math.cos(va) * 1.155, 0.12, Math.sin(va) * 1.155);
      vDummy.rotation.set(0, -va, Math.PI / 2);
      vDummy.updateMatrix();
      ventInst.setMatrixAt(vi, vDummy.matrix);
    }
    ventInst.instanceMatrix.needsUpdate = true;
    soloGroup.add(soloDrum, soloBand, soloTopRing, soloCavity, ventInst);
    g.add(soloGroup);

    // 4 Navy Adirondack chairs + small navy side bench (avoiding 180° walkway entrance)
    const makeAdirondackChair = () => {
      const cg = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.12, 1.75), this.mats.navyChair);
      seat.position.set(0, 1.05, 0.1);
      seat.rotation.x = 0.22;
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.65, 2.25, 0.12), this.mats.navyChair);
      back.position.set(0, 2.05, -0.78);
      back.rotation.x = -0.32;
      const armL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 2.05), this.mats.navyChair);
      armL.position.set(-0.98, 1.72, 0.05);
      const armR = armL.clone();
      armR.position.x = 0.98;
      const legFL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.72, 0.20), this.mats.navyChair);
      legFL.position.set(-0.88, 0.86, 0.78);
      const legFR = legFL.clone();
      legFR.position.x = 0.88;
      const legRL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.0, 0.22), this.mats.navyChair);
      legRL.position.set(-0.82, 0.5, -0.68);
      legRL.rotation.x = -0.35;
      const legRR = legRL.clone();
      legRR.position.x = 0.82;
      cg.add(seat, back, armL, armR, legFL, legFR, legRL, legRR);
      cg.traverse((obj) => {
        if (obj.isMesh) {
          obj.castShadow = !isLow;
          obj.receiveShadow = true;
        }
      });
      return cg;
    };

    const chairAnglesDeg = [35, 118, 240, 315];
    for (const deg of chairAnglesDeg) {
      const ang = (deg * Math.PI) / 180;
      const ch = makeAdirondackChair();
      ch.position.set(fpX + Math.cos(ang) * 4.6, fpY + 0.18, fpZ + Math.sin(ang) * 4.6);
      ch.rotation.y = Math.atan2(-Math.cos(ang), -Math.sin(ang));
      g.add(ch);
    }
    const sideBench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.15, 1.1), this.mats.navyChair);
    sideBench.position.set(fpX + 4.3, fpY + 0.76, fpZ + 4.3);
    sideBench.rotation.y = -0.78;
    sideBench.castShadow = !isLow;
    sideBench.receiveShadow = true;
    g.add(sideBench);

    // 6. Two Lennox AC / Heat Pump Units
    const buildAcUnit = (x, z, entityId) => {
      const unitGroup = new THREE.Group();
      const pad = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.35, 3.2), this.mats.concrete);
      pad.position.y = 0.17;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 3.1, 2.6),
        new THREE.MeshStandardMaterial({ color: 0x7b8085, roughness: 0.55, metalness: 0.35 })
      );
      body.position.y = 1.85;
      body.castShadow = !isLow;
      const fanMat = new THREE.MeshStandardMaterial({
        color: 0x1e2228,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
      });
      const grille = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.12, 12), fanMat);
      grille.position.y = 3.45;
      unitGroup.add(pad, body, grille);
      unitGroup.position.set(x, -8.2, z);
      g.add(unitGroup);
      this.acFans.push({ mat: fanMat, entity_id: entityId });
    };
    buildAcUnit(-6.8, -14.1, "climate.downstairs");
    buildAcUnit(-10.4, -14.1, "climate.upstairs");

    // 7. Cedar Outdoor Shower Enclosure with Translucent Pergola Roof
    const shGroup = new THREE.Group();
    const shWalls = new THREE.Mesh(new THREE.BoxGeometry(4.8, 6.2, 3.9), this.mats.wood);
    shWalls.position.y = 3.1;
    shWalls.castShadow = !isLow;
    shWalls.receiveShadow = true;
    const pergola = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.18, 4.7),
      new THREE.MeshStandardMaterial({
        color: 0xeee8d8,
        transparent: true,
        opacity: 0.58,
        roughness: 0.25,
      })
    );
    pergola.position.y = 7.4;
    shGroup.add(shWalls, pergola);
    shGroup.position.set(-1.3, -8.2, -15.3);
    g.add(shGroup);

    // 8. Wood fence: 4' spaced-picket front with cap trim (42" + 227" w/ 4' gate) + 6' privacy side (first 8' slopes 4'->6')
    const frontPicketMatrices = [];
    const fpDummy = new THREE.Object3D();

    const addFrontPicketRun = (x1, z1, x2, z2, isGate = false) => {
      const len = Math.hypot(x2 - x1, z2 - z1);
      const y1 = getTerrainY(x1, z1);
      const y2 = getTerrainY(x2, z2);
      const p1 = new THREE.Vector3(x1, y1, z1);
      const p2 = new THREE.Vector3(x2, y2, z2);
      const dir = new THREE.Vector3().subVectors(p2, p1).normalize();
      const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
      // Inward normal pointing toward yard (-Z for front fence, -X for W0->W1 run)
      const inNorm = new THREE.Vector3(dir.z, 0, -dir.x);
      const h = 4.0;
      const yaw = Math.atan2(-dir.z, dir.x);

      // Horizontal backing rails (yard-facing side)
      for (const ry of [0.85, 3.05]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(isGate ? len - 0.28 : len, 0.24, 0.14), this.mats.wood);
        rail.position.set(mid.x + inNorm.x * 0.08, mid.y + ry, mid.z + inNorm.z * 0.08);
        rail.quaternion.copy(quat);
        rail.castShadow = !isLow;
        rail.receiveShadow = true;
        g.add(rail);
      }

      // Thin continuous top cap trim strip flush across tops of pickets (slightly below post tops)
      const capRail = new THREE.Mesh(new THREE.BoxGeometry(isGate ? len - 0.26 : len, 0.12, 0.22), this.mats.wood);
      capRail.position.set(mid.x, mid.y + h - 0.02, mid.z);
      capRail.quaternion.copy(quat);
      capRail.castShadow = !isLow;
      capRail.receiveShadow = true;
      g.add(capRail);

      // 4x4 posts extending slightly above pickets
      const nPosts = isGate ? 2 : Math.max(2, Math.round(len / 7.5) + 1);
      for (let i = 0; i < nPosts; i++) {
        const t = i / (nPosts - 1);
        const px = x1 + (x2 - x1) * t;
        const pz = z1 + (z2 - z1) * t;
        const py = y1 + (y2 - y1) * t;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, h + 0.20, 0.34), this.mats.wood);
        post.position.set(px, py + (h + 0.20) / 2, pz);
        post.castShadow = !isLow;
        post.receiveShadow = true;
        g.add(post);
      }

      // Spaced vertical flat-top pickets (~4.5" wide, ~0.60 ft center-to-center) collected into 1 InstancedMesh
      const usableLen = len - 0.38;
      const nPickets = Math.max(2, Math.floor(usableLen / 0.60));
      for (let i = 0; i < nPickets; i++) {
        const t = (i + 0.5) / nPickets;
        const bx = x1 + (x2 - x1) * t;
        const bz = z1 + (z2 - z1) * t;
        const by = y1 + (y2 - y1) * t;
        fpDummy.position.set(bx - inNorm.x * 0.02, by + 3.92 / 2, bz - inNorm.z * 0.02);
        fpDummy.rotation.set(0, yaw, 0);
        fpDummy.scale.set(1, 1, 1);
        fpDummy.updateMatrix();
        frontPicketMatrices.push(fpDummy.matrix.clone());
      }

      if (isGate) {
        // Inside diagonal cross-brace, iron hinges & front-face vertical black iron gate pull/latch
        const diagLen = Math.hypot(len - 0.48, 2.2);
        const diag = new THREE.Mesh(new THREE.BoxGeometry(diagLen, 0.20, 0.12), this.mats.wood);
        diag.position.set(mid.x + inNorm.x * 0.11, mid.y + 1.95, mid.z + inNorm.z * 0.11);
        diag.quaternion.copy(quat);
        diag.rotateZ(Math.atan2(2.2, len - 0.48));
        g.add(diag);
        for (const hy of [0.95, 2.95]) {
          const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.22), this.mats.darkMetal);
          hinge.position.set(x1 + dir.x * 0.20 + inNorm.x * 0.10, y1 + hy, z1 + dir.z * 0.20 + inNorm.z * 0.10);
          g.add(hinge);
        }
        // Vertical black iron gate pull/latch on front face next to latch post
        const latch = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.75, 0.16), this.mats.darkMetal);
        latch.position.set(x2 - dir.x * 0.26 - inNorm.x * 0.12, y2 + 2.65, z2 - dir.z * 0.26 - inNorm.z * 0.12);
        g.add(latch);
      }
    };

    // Front 4' spaced-picket segments: W0->W1 (42"), W1->gate (89.5"), gate (48"), gate->W2 (89.5")
    const W0 = [23.25, 12.51];
    const W1 = [23.25, 16.01];
    const W2 = [42.17, 16.01];
    const W3 = [46.31, -43.18];
    addFrontPicketRun(W0[0], W0[1], W1[0], W1[1], false);
    addFrontPicketRun(W1[0], W1[1], 30.71, 16.01, false);
    addFrontPicketRun(30.71, 16.01, 34.71, 16.01, true);
    addFrontPicketRun(34.71, 16.01, W2[0], W2[1], false);

    if (frontPicketMatrices.length > 0) {
      const fpInst = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.38, 3.92, 0.09),
        this.mats.wood,
        frontPicketMatrices.length
      );
      frontPicketMatrices.forEach((m, idx) => fpInst.setMatrixAt(idx, m));
      fpInst.instanceMatrix.needsUpdate = true;
      fpInst.castShadow = !isLow;
      fpInst.receiveShadow = true;
      g.add(fpInst);
    }

    // Side 6' solid wood privacy fence (712" = 59.33 ft) along exact 4° outward splay W2 -> W3
    // First 8.0 ft slopes cleanly from 4.0 ft front fence height up to 6.0 ft privacy fence height
    const sideLen = Math.hypot(W3[0] - W2[0], W3[1] - W2[1]);
    const sideAngleY = Math.atan2(W3[0] - W2[0], -(W3[1] - W2[1]));
    const rampLen = 8.0;
    const getSideH = (d) => (d < rampLen ? 4.0 + 2.0 * (d / rampLen) : 6.0);
    const sideSampleD = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, sideLen];

    const sideFenceShape = new THREE.Shape();
    for (let i = 0; i < sideSampleD.length; i++) {
      const d = sideSampleD[i];
      const t = d / sideLen;
      const fx = W2[0] + (W3[0] - W2[0]) * t;
      const fz = W2[1] + (W3[1] - W2[1]) * t;
      const fy = getTerrainY(fx, fz) - 0.35; // embed slightly below grade so no slope gaps show
      if (i === 0) sideFenceShape.moveTo(d, fy);
      else sideFenceShape.lineTo(d, fy);
    }
    for (let i = sideSampleD.length - 1; i >= 0; i--) {
      const d = sideSampleD[i];
      const t = d / sideLen;
      const fx = W2[0] + (W3[0] - W2[0]) * t;
      const fz = W2[1] + (W3[1] - W2[1]) * t;
      sideFenceShape.lineTo(d, getTerrainY(fx, fz) + getSideH(d));
    }
    sideFenceShape.closePath();

    const sideFenceGeo = new THREE.ExtrudeGeometry(sideFenceShape, { depth: 0.24, bevelEnabled: false });
    scaleShapeUVs(sideFenceGeo, 4.0);
    const sideFenceMesh = new THREE.Mesh(sideFenceGeo, this.mats.wood);
    sideFenceMesh.rotation.y = Math.PI / 2 - sideAngleY;
    sideFenceMesh.position.set(W2[0], 0, W2[1]);
    sideFenceMesh.castShadow = !isLow;
    sideFenceMesh.receiveShadow = true;
    g.add(sideFenceMesh);

    // Interior 4x4 posts + sloped top trim cap + 2 yard-facing stringer rails along exact post stations
    const sideDir = new THREE.Vector3(W3[0] - W2[0], 0, W3[1] - W2[1]).normalize();
    const sideInNorm = new THREE.Vector3(sideDir.z, 0, -sideDir.x); // points toward yard (-X side)
    const sidePostD = [0, 8, 16, 24, 32, 40, 48, sideLen];
    for (let i = 0; i < sidePostD.length; i++) {
      const d = sidePostD[i];
      const t = d / sideLen;
      const ph = getSideH(d);
      const px = W2[0] + (W3[0] - W2[0]) * t + sideInNorm.x * 0.14;
      const pz = W2[1] + (W3[1] - W2[1]) * t + sideInNorm.z * 0.14;
      const py = getTerrainY(px, pz);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, ph + 0.12, 0.32), this.mats.wood);
      post.position.set(px, py + ph / 2, pz);
      post.castShadow = !isLow;
      g.add(post);
    }
    for (let i = 0; i < sidePostD.length - 1; i++) {
      const d1 = sidePostD[i];
      const d2 = sidePostD[i + 1];
      const t1 = d1 / sideLen;
      const t2 = d2 / sideLen;
      const ax = W2[0] + (W3[0] - W2[0]) * t1;
      const az = W2[1] + (W3[1] - W2[1]) * t1;
      const bx = W2[0] + (W3[0] - W2[0]) * t2;
      const bz = W2[1] + (W3[1] - W2[1]) * t2;
      const ay = getTerrainY(ax, az);
      const by = getTerrainY(bx, bz);
      const h1 = getSideH(d1);
      const h2 = getSideH(d2);

      // Sloped top cap rail (ramps smoothly 4'->6' on first 8 ft segment)
      const cA = new THREE.Vector3(ax, ay + h1 + 0.04, az);
      const cB = new THREE.Vector3(bx, by + h2 + 0.04, bz);
      const cLen = cA.distanceTo(cB);
      const cDir = new THREE.Vector3().subVectors(cB, cA).normalize();
      const cMid = new THREE.Vector3().addVectors(cA, cB).multiplyScalar(0.5);
      const topCap = new THREE.Mesh(new THREE.BoxGeometry(cLen, 0.16, 0.36), this.mats.wood);
      topCap.position.copy(cMid);
      topCap.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), cDir);
      g.add(topCap);

      // Lower stringer (1.2 ft) & upper stringer (h - 1.2 ft, ramping up on first segment)
      for (const [yOffA, yOffB] of [[1.2, 1.2], [h1 - 1.2, h2 - 1.2]]) {
        const sA = new THREE.Vector3(ax + sideInNorm.x * 0.18, ay + yOffA, az + sideInNorm.z * 0.18);
        const sB = new THREE.Vector3(bx + sideInNorm.x * 0.18, by + yOffB, bz + sideInNorm.z * 0.18);
        const sLen = sA.distanceTo(sB);
        const sDir = new THREE.Vector3().subVectors(sB, sA).normalize();
        const sMid = new THREE.Vector3().addVectors(sA, sB).multiplyScalar(0.5);
        const str = new THREE.Mesh(new THREE.BoxGeometry(sLen, 0.24, 0.14), this.mats.wood);
        str.position.copy(sMid);
        str.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), sDir);
        g.add(str);
      }
    }

    // Curved Black Aluminum Fence (purple dimensions: 114", 34", 4' gate, 33", then arc meeting W3)
    const blackFencePts = [
      [2.20, -12.42],  // B0: attached to house back brick wall
      [2.20, -21.92],  // B1: 114" (9.50 ft) straight out
      [1.32, -24.61],  // B2: 34" (2.83 ft) slight angle left (18°)
      [-1.03, -27.85], // B3: 4' gate (4.00 ft) further angle left (36°) — index i === 2 is the GATE!
      [-3.31, -29.39], // B4: 33" (2.75 ft) additional angle left (56°)
      [-1.00, -37.00], // B5: back arc along retaining wall
      [4.50, -42.50],  // B6
      [14.50, -44.80], // B7 (behind trampoline)
      [25.50, -45.20], // B8
      [36.50, -44.40], // B9
      [46.31, -43.18], // W3: meets exact end of 712" wood fence!
    ];
    const fenceHeight = 4.0;
    const postMatrices = [];
    const picketMatrices = [];
    const dummy = new THREE.Object3D();
    const xAxis = new THREE.Vector3(1, 0, 0);

    for (let i = 0; i < blackFencePts.length - 1; i++) {
      const [x1, z1] = blackFencePts[i];
      const [x2, z2] = blackFencePts[i + 1];
      const y1 = getTerrainY(x1, z1);
      const y2 = getTerrainY(x2, z2);
      const p1 = new THREE.Vector3(x1, y1, z1);
      const p2 = new THREE.Vector3(x2, y2, z2);
      const segLen = p1.distanceTo(p2);
      const segDir = new THREE.Vector3().subVectors(p2, p1).normalize();
      const segMid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);

      // Sloped top & bottom rails
      const railGeo = new THREE.BoxGeometry(segLen, 0.14, 0.14);
      const topRail = new THREE.Mesh(railGeo, this.mats.darkMetal);
      topRail.position.set(segMid.x, segMid.y + fenceHeight - 0.18, segMid.z);
      topRail.quaternion.setFromUnitVectors(xAxis, segDir);
      const botRail = new THREE.Mesh(railGeo, this.mats.darkMetal);
      botRail.position.set(segMid.x, segMid.y + 0.25, segMid.z);
      botRail.quaternion.setFromUnitVectors(xAxis, segDir);
      g.add(topRail, botRail);

      // 4' black gate detail on segment i === 2 (B2 -> B3)
      if (i === 2) {
        const midRail = new THREE.Mesh(new THREE.BoxGeometry(segLen - 0.2, 0.12, 0.12), this.mats.darkMetal);
        midRail.position.set(segMid.x, segMid.y + 2.0, segMid.z);
        midRail.quaternion.setFromUnitVectors(xAxis, segDir);
        g.add(midRail);
        for (const off of [-segLen / 2 + 0.22, segLen / 2 - 0.22]) {
          const stile = new THREE.Mesh(new THREE.BoxGeometry(0.14, fenceHeight - 0.15, 0.14), this.mats.darkMetal);
          stile.position.set(segMid.x + segDir.x * off, segMid.y + fenceHeight / 2, segMid.z + segDir.z * off);
          g.add(stile);
        }
        const latch = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.30, 0.22), this.mats.stainless);
        latch.position.set(segMid.x + segDir.x * (segLen / 2 - 0.25), segMid.y + 2.5, segMid.z + segDir.z * (segLen / 2 - 0.25));
        g.add(latch);
      }

      // Collect post transforms (slightly heavier posts at gate flanks)
      const isGateFlank = i === 2 || i === 3;
      dummy.position.set(x1, y1 + fenceHeight / 2, z1);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(isGateFlank ? 1.28 : 1, isGateFlank ? 1.04 : 1, isGateFlank ? 1.28 : 1);
      dummy.updateMatrix();
      postMatrices.push(dummy.matrix.clone());
      if (i === blackFencePts.length - 2) {
        dummy.position.set(x2, y2 + fenceHeight / 2, z2);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMatrices.push(dummy.matrix.clone());
      }

      // Collect vertical picket transforms every ~1.5 ft
      const picketCount = Math.max(2, Math.floor(segLen / 1.5));
      dummy.scale.set(1, 1, 1);
      for (let k = 1; k < picketCount; k++) {
        const t = k / picketCount;
        const px = x1 + (x2 - x1) * t;
        const pz = z1 + (z2 - z1) * t;
        const py = y1 + (y2 - y1) * t;
        dummy.position.set(px, py + fenceHeight / 2, pz);
        dummy.updateMatrix();
        picketMatrices.push(dummy.matrix.clone());
      }
    }

    // Batch ALL posts into 1 InstancedMesh & ALL pickets into 1 InstancedMesh (massive draw-call reduction for RPi 4!)
    const postInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.22, fenceHeight + 0.14, 0.22),
      this.mats.darkMetal,
      postMatrices.length
    );
    postMatrices.forEach((mat, idx) => postInst.setMatrixAt(idx, mat));
    postInst.instanceMatrix.needsUpdate = true;
    g.add(postInst);

    const picketInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.08, fenceHeight - 0.2, 0.08),
      this.mats.darkMetal,
      picketMatrices.length
    );
    picketMatrices.forEach((mat, idx) => picketInst.setMatrixAt(idx, mat));
    picketInst.instanceMatrix.needsUpdate = true;
    g.add(picketInst);

    // Existing rear stone retaining wall along updated curved back-left black fence arc
    const rwPts = [
      [-3.31, -29.39],
      [-1.00, -37.00],
      [4.50, -42.50],
      [14.50, -44.80],
      [25.50, -45.20],
    ];
    for (let i = 0; i < rwPts.length - 1; i++) {
      const [x1, z1] = rwPts[i];
      const [x2, z2] = rwPts[i + 1];
      const segLen = Math.hypot(x2 - x1, z2 - z1) + 0.35;
      const ang = Math.atan2(z2 - z1, x2 - x1);
      const midX = (x1 + x2) / 2;
      const midZ = (z1 + z2) / 2 - 0.6;
      const topY = getTerrainY(midX, (z1 + z2) / 2 + 0.4) + 0.15;
      const rwH = 2.85;
      const block = new THREE.Mesh(new THREE.BoxGeometry(segLen, rwH, 1.15), this.mats.stoneWall);
      block.position.set(midX, topY - rwH / 2, midZ);
      block.rotation.y = -ang;
      block.castShadow = !isLow;
      block.receiveShadow = true;
      g.add(block);
    }

    // 9. Photo-calibrated 34-tree Auto-Seasonal Instanced Forest + Outdoor Speaker + Vehicles + Env Systems
    // Backyard white outdoor speaker mounted under back deck rim beam
    addSmartSpeaker(
      g,
      "sonos_outdoor",
      14.0,
      -0.62,
      -21.82,
      Math.PI,
      this.furnPalette,
      (m, id, lbl, k, mat, pk) => this._registerDevice(m, id, lbl, k, mat, pk),
      "media_player.backyard",
      "Backyard Speaker"
    );

    this._forest = this._buildSeasonalForest(g, getTerrainY, isLow);
    this.setSeason(this.seasonMode);

    // Driveway Vehicles: Black Kia EV9 (inner/charger stall) & Gray Toyota Tacoma (outer/shed stall)
    const ev9 = buildKiaEV9((m, id, lbl, k, mat, pk) => this._registerDevice(m, id, lbl, k, mat, pk), this.options.quality);
    ev9.group.position.set(DRIVEWAY_STALLS.inner_charger.x, DRIVEWAY_STALLS.inner_charger.y, DRIVEWAY_STALLS.inner_charger.z);
    ev9.group.rotation.y = DRIVEWAY_STALLS.inner_charger.rotY;
    ev9.group.visible = false;
    g.add(ev9.group);

    const tacoma = buildToyotaTacoma((m, id, lbl, k, mat, pk) => this._registerDevice(m, id, lbl, k, mat, pk), this.options.quality);
    tacoma.group.position.set(DRIVEWAY_STALLS.outer_shed.x, DRIVEWAY_STALLS.outer_shed.y, DRIVEWAY_STALLS.outer_shed.z);
    tacoma.group.rotation.y = DRIVEWAY_STALLS.outer_shed.rotY;
    tacoma.group.visible = false;
    g.add(tacoma.group);

    this._vehicles = { ev9, tacoma };
    this._evCable = buildEVChargingCable(g);

    // Clickable outdoor area hit planes (low priority behind vehicles/devices/pins)
    const outHitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    const addOutdoorHit = (areaId, roomName, w, d, x, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), outHitMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      m.userData = { type: "room", area_id: areaId, roomName, isOutdoor: true, skipFloorFade: true };
      g.add(m);
      this.interactiveMeshes.push(m);
    };
    addOutdoorHit("driveway", "Driveway", 22.0, 34, -26.45, -1.04, 6.2);
    addOutdoorHit("backyard", "Backyard", 56, 36, 18.0, -8.0, -30.5);
    addOutdoorHit("front_porch", "Front Porch", 10, 12, -7.8, 0.25, 18.5);

    // 3D Ground Compass Ring + Sun-Path Sky Arc
    this._compass = buildCompassAndSunArc(
      g,
      this.houseData.meta?.compassHeading || 230,
      42.8517
    );

    // 3D Camera Field-of-View Cones
    this._fovCones = buildCameraFovCones(g, this.options.quality);

    // Live Weather Particle System (desktop/mobile) + tinting (all tiers)
    this._weather = buildWeatherSystem(g, this.options.quality);
  }

  _buildTrampolinePlayArea(parent, mulchPoly, mulchTopY, getTerrainY, isLow) {
    // 1. Level playground mulch pad extruded below terrain
    const mulchShape = new THREE.Shape();
    mulchPoly.forEach(([x, z], idx) => {
      if (idx === 0) mulchShape.moveTo(x, -z);
      else mulchShape.lineTo(x, -z);
    });
    mulchShape.closePath();
    const mulchGeo = new THREE.ExtrudeGeometry(mulchShape, { depth: 2.2, bevelEnabled: false });
    mulchGeo.rotateX(-Math.PI / 2);
    scaleShapeUVs(mulchGeo, 4.0);
    const mulchMesh = new THREE.Mesh(mulchGeo, this.mats.mulch);
    mulchMesh.position.y = mulchTopY - 2.2;
    mulchMesh.receiveShadow = true;
    parent.add(mulchMesh);

    // 2. Hemlock 5x5 timber retaining wall (1 timber high uphill -> 3 timbers high downhill, stepped along slope)
    const timberS = 0.42; // 5" x 5"
    const topCourseTopY = mulchTopY + 0.10; // crisp retaining lip above mulch
    const timberMat = this.mats.hemlockTimber;
    const xAxis = new THREE.Vector3(1, 0, 0);

    const addTimberBar = (ax, az, bx, bz, yCenter, shade = 1.0) => {
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.15) return;
      const dir = new THREE.Vector3(bx - ax, 0, bz - az).normalize();
      const mat = shade === 1.0 ? timberMat : timberMat.clone();
      if (shade !== 1.0) mat.color.multiplyScalar(shade);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, timberS - 0.015, timberS), mat);
      mesh.position.set((ax + bx) / 2, yCenter, (az + bz) / 2);
      mesh.quaternion.setFromUnitVectors(xAxis, dir);
      mesh.castShadow = !isLow;
      mesh.receiveShadow = true;
      parent.add(mesh);
    };

    for (let i = 0; i < mulchPoly.length; i++) {
      const A = mulchPoly[i];
      const B = mulchPoly[(i + 1) % mulchPoly.length];
      const dx = B[0] - A[0];
      const dz = B[1] - A[1];
      const edgeLen = Math.hypot(dx, dz);
      const ux = dx / edgeLen;
      const uz = dz / edgeLen;

      // Sample terrain along edge to determine course depth (split long side edges so bottom steps follow slope)
      const subSegs = i === 1 || i === 5 ? 3 : 1;
      for (let c = 0; c < 4; c++) {
        const yBottom = topCourseTopY - (c + 1) * timberS;
        const yCenter = yBottom + timberS / 2;
        const ext = (i + c) % 2 === 0 ? timberS * 0.5 : -timberS * 0.2;

        for (let s = 0; s < subSegs; s++) {
          const t1 = s / subSegs;
          const t2 = (s + 1) / subSegs;
          const sx = A[0] + dx * t1 - (s === 0 ? ux * ext : 0);
          const sz = A[1] + dz * t1 - (s === 0 ? uz * ext : 0);
          const ex = A[0] + dx * t2 + (s === subSegs - 1 ? ux * ext : 0);
          const ez = A[1] + dz * t2 + (s === subSegs - 1 ? uz * ext : 0);
          const mx = (sx + ex) / 2;
          const mz = (sz + ez) / 2;
          const minTerr = Math.min(getTerrainY(sx, sz), getTerrainY(mx, mz), getTerrainY(ex, ez));
          // Always draw top course (c === 0); draw lower courses whenever exposed or slightly buried for no gaps
          if (c === 0 || yBottom + timberS > minTerr - 0.14) {
            const shade = c === 0 ? 1.0 : c === 1 ? 0.94 : c === 2 ? 0.89 : 0.82;
            addTimberBar(sx, sz, ex, ez, yCenter, shade);
          }
        }
      }
    }

    // 3. Downhill river cobbles/boulders tucked along outer base of T1->T2->T3
    const rockDefs = [];
    for (const [edgeIdx, count] of [[1, 8], [2, 6]]) {
      const A = mulchPoly[edgeIdx];
      const B = mulchPoly[(edgeIdx + 1) % mulchPoly.length];
      const dx = B[0] - A[0];
      const dz = B[1] - A[1];
      const elen = Math.hypot(dx, dz);
      // Outward normal for CCW/CW polygon check: push away from trampoline center (14.2, -33.0)
      let nx = -dz / elen;
      let nz = dx / elen;
      const midX = (A[0] + B[0]) / 2;
      const midZ = (A[1] + B[1]) / 2;
      if ((midX - 14.2) * nx + (midZ - -33.0) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const rx = A[0] + dx * t + nx * (0.48 + ((k * 7) % 3) * 0.08);
        const rz = A[1] + dz * t + nz * (0.48 + ((k * 7) % 3) * 0.08);
        const ry = getTerrainY(rx, rz);
        const sc = 0.72 + ((k * 13) % 5) * 0.16;
        rockDefs.push({ x: rx, y: ry + sc * 0.16, z: rz, sx: sc * 1.15, sy: sc * 0.62, sz: sc * 0.95, ry: k * 1.1 });
      }
    }
    const rockInst = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.45, 1),
      new THREE.MeshStandardMaterial({ color: 0x8d8880, roughness: 0.92 }),
      rockDefs.length
    );
    const rDummy = new THREE.Object3D();
    rockDefs.forEach((r, idx) => {
      rDummy.position.set(r.x, r.y, r.z);
      rDummy.rotation.set(0, r.ry, 0);
      rDummy.scale.set(r.sx, r.sy, r.sz);
      rDummy.updateMatrix();
      rockInst.setMatrixAt(idx, rDummy.matrix);
    });
    rockInst.instanceMatrix.needsUpdate = true;
    rockInst.receiveShadow = true;
    parent.add(rockInst);

    // 4. Realistic 15 ft JumpFlex Trampoline (center = (14.2, mulchTopY, -33.0))
    const trX = 14.2;
    const trZ = -33.0;
    const trampGroup = new THREE.Group();
    trampGroup.position.set(trX, mulchTopY, trZ);

    const blackSteelMat = new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.42, metalness: 0.55 });
    const jumpGreenMat = new THREE.MeshStandardMaterial({ color: 0x74b72e, roughness: 0.52, metalness: 0.05 });
    const padBlackMat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.68, metalness: 0.04 });
    const orangeStrapMat = new THREE.MeshStandardMaterial({ color: 0xe67e22, roughness: 0.6 });
    const matMeshMat = new THREE.MeshStandardMaterial({
      map: this.textures.trampolineMat,
      roughness: 0.85,
      metalness: 0.02,
    });
    const netMat = new THREE.MeshStandardMaterial({
      map: this.textures.trampolineNet,
      transparent: true,
      opacity: 0.78,
      alphaTest: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
      roughness: 0.9,
    });

    const frameR = 7.35;
    const legRingR = 6.85;
    const matH = 3.0;
    const netH = 6.0;
    // Entrance faces the paver walkway toward (22.8, -28.0)
    const entranceAngle = Math.atan2(-28.0 - trZ, 22.8 - trX); // ~+0.527 rad

    // Ground base ring & top tubular steel frame ring
    const baseRing = new THREE.Mesh(new THREE.TorusGeometry(legRingR, 0.08, 8, 36), blackSteelMat);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = 0.08;
    const frameRing = new THREE.Mesh(new THREE.TorusGeometry(frameR, 0.11, 8, 36), blackSteelMat);
    frameRing.rotation.x = Math.PI / 2;
    frameRing.position.y = matH - 0.08;
    trampGroup.add(baseRing, frameRing);

    // 6 splayed black legs + 6 curved JumpFlex HERO enclosure poles positioned cleanly around entrance
    const poleAngles = [];
    const poleTopPts = [];
    const upAxis = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < 6; k++) {
      const ang = entranceAngle + (k + 0.5) * (Math.PI / 3);
      poleAngles.push(ang);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      // Splayed leg
      const pBot = new THREE.Vector3(legRingR * ca, 0.08, legRingR * sa);
      const pTop = new THREE.Vector3(frameR * ca, matH - 0.08, frameR * sa);
      const legDir = new THREE.Vector3().subVectors(pTop, pBot);
      const legLen = legDir.length();
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, legLen, 8), blackSteelMat);
      leg.position.addVectors(pBot, pTop).multiplyScalar(0.5);
      leg.quaternion.setFromUnitVectors(upAxis, legDir.normalize());
      leg.castShadow = !isLow;
      trampGroup.add(leg);

      // Curved enclosure pole
      const poleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(7.35 * ca, matH, 7.35 * sa),
        new THREE.Vector3(7.72 * ca, matH + 2.2, 7.72 * sa),
        new THREE.Vector3(7.62 * ca, matH + 4.4, 7.62 * sa),
        new THREE.Vector3(7.22 * ca, matH + netH, 7.22 * sa),
      ]);
      const pole = new THREE.Mesh(new THREE.TubeGeometry(poleCurve, 14, 0.11, 7, false), blackSteelMat);
      pole.castShadow = !isLow;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), blackSteelMat);
      const topPt = new THREE.Vector3(7.22 * ca, matH + netH, 7.22 * sa);
      cap.position.copy(topPt);
      poleTopPts.push(topPt);
      trampGroup.add(pole, cap);
    }

    // Circular black JumpFlex jumping mat + lime-green inner accent ring + black spring pad skirt
    const jumpMat = new THREE.Mesh(new THREE.CircleGeometry(6.45, 36), matMeshMat);
    jumpMat.rotation.x = -Math.PI / 2;
    jumpMat.position.y = matH + 0.03;
    jumpMat.receiveShadow = true;

    const greenRing = new THREE.Mesh(new THREE.RingGeometry(6.28, 6.62, 36), jumpGreenMat);
    greenRing.rotation.x = -Math.PI / 2;
    greenRing.position.y = matH + 0.045;

    const outerPad = new THREE.Mesh(new THREE.RingGeometry(6.60, 7.52, 36), padBlackMat);
    outerPad.rotation.x = -Math.PI / 2;
    outerPad.position.y = matH + 0.04;

    const valance = new THREE.Mesh(new THREE.CylinderGeometry(7.52, 7.56, 0.48, 36, 1, true), padBlackMat);
    valance.position.y = matH - 0.18;

    // Bright lime-green entrance pad strip spanning +-16° centered on entranceAngle
    const entStrip = new THREE.Mesh(
      new THREE.RingGeometry(6.62, 7.54, 10, 1, -entranceAngle - 0.28, 0.56),
      jumpGreenMat
    );
    entStrip.rotation.x = -Math.PI / 2;
    entStrip.position.y = matH + 0.055;
    trampGroup.add(jumpMat, greenRing, outerPad, valance, entStrip);

    // Semi-transparent safety enclosure net (LatheGeometry matching curved pole profile)
    const netProfile = [
      new THREE.Vector2(7.32, matH + 0.05),
      new THREE.Vector2(7.60, matH + 1.8),
      new THREE.Vector2(7.66, matH + 3.2),
      new THREE.Vector2(7.54, matH + 4.7),
      new THREE.Vector2(7.20, matH + netH - 0.08),
    ];
    const netMesh = new THREE.Mesh(new THREE.LatheGeometry(netProfile, 36), netMat);
    trampGroup.add(netMesh);

    // Lime-green top rim band connecting the 6 pole tops
    for (let k = 0; k < 6; k++) {
      const a = poleTopPts[k];
      const b = poleTopPts[(k + 1) % 6];
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      mid.y -= 0.14;
      const bandCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(a.x, a.y - 0.06, a.z),
        mid,
        new THREE.Vector3(b.x, b.y - 0.06, b.z),
      ]);
      const band = new THREE.Mesh(new THREE.TubeGeometry(bandCurve, 10, 0.09, 6, false), jumpGreenMat);
      trampGroup.add(band);
    }

    // Accessory 1: Lime-green JumpFlex Ladder (house/stairs side of entrance)
    const ladderAng = entranceAngle + 0.19;
    const ladderGrp = new THREE.Group();
    const lBot = new THREE.Vector3(8.25, 0.05, 0);
    const lTop = new THREE.Vector3(7.45, matH, 0);
    const lDir = new THREE.Vector3().subVectors(lTop, lBot);
    const lLen = lDir.length();
    const lNorm = lDir.clone().normalize();
    for (const lz of [-0.62, 0.62]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, lLen, 8), jumpGreenMat);
      rail.position.set((lBot.x + lTop.x) / 2, (lBot.y + lTop.y) / 2, lz);
      rail.quaternion.setFromUnitVectors(upAxis, lNorm);
      const hook = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.08), jumpGreenMat);
      hook.position.set(lTop.x - 0.12, lTop.y + 0.05, lz);
      ladderGrp.add(rail, hook);
    }
    for (const rt of [0.34, 0.66]) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 1.24), padBlackMat);
      rung.position.set(lBot.x + lDir.x * rt, lBot.y + lDir.y * rt, 0);
      ladderGrp.add(rung);
    }
    ladderGrp.rotation.y = -ladderAng;
    trampGroup.add(ladderGrp);

    // Accessory 2: Black padded Slide with orange side straps landing on paver walkway
    const slideAng = entranceAngle - 0.12;
    const slideEndR = 11.4;
    const slideEndWX = trX + Math.cos(slideAng) * slideEndR;
    const slideEndWZ = trZ + Math.sin(slideAng) * slideEndR;
    const slideEndLocalY = getTerrainY(slideEndWX, slideEndWZ) + 0.24 - mulchTopY;

    const slideGrp = new THREE.Group();
    const sStart = new THREE.Vector3(7.42, matH, 0);
    const sEnd = new THREE.Vector3(slideEndR, slideEndLocalY, 0);
    const sDir = new THREE.Vector3().subVectors(sEnd, sStart);
    const sLen = sDir.length();
    const sMid = new THREE.Vector3().addVectors(sStart, sEnd).multiplyScalar(0.5);
    const sQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), sDir.clone().normalize());

    const chute = new THREE.Mesh(new THREE.BoxGeometry(sLen, 0.08, 1.75), padBlackMat);
    chute.position.copy(sMid);
    chute.quaternion.copy(sQuat);
    slideGrp.add(chute);
    for (const sz of [-0.88, 0.88]) {
      const bolster = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, sLen, 8), padBlackMat);
      bolster.position.set(sMid.x, sMid.y + 0.09, sz);
      bolster.quaternion.setFromUnitVectors(upAxis, sDir.clone().normalize());
      slideGrp.add(bolster);
      // 3 pairs of bright orange strap tabs along outer edges
      for (const st of [0.22, 0.50, 0.78]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.12), orangeStrapMat);
        strap.position.set(
          sStart.x + sDir.x * st,
          sStart.y + sDir.y * st + 0.10,
          sz > 0 ? sz + 0.06 : sz - 0.06
        );
        strap.quaternion.copy(sQuat);
        slideGrp.add(strap);
      }
    }
    slideGrp.rotation.y = -slideAng;
    trampGroup.add(slideGrp);

    // Accessory 3: ProJam Basketball Hoop mounted on enclosure pole closest to deck stairs
    const hoopAng = poleAngles[0];
    const hoopGrp = new THREE.Group();
    const hoopPos = new THREE.Vector3(7.10, matH + netH - 0.8, 0);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.5, 2.2), padBlackMat);
    board.position.copy(hoopPos);
    const boardBorder = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.62, 2.32), jumpGreenMat);
    boardBorder.position.set(hoopPos.x + 0.03, hoopPos.y, 0);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.04, 8, 18), jumpGreenMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(hoopPos.x - 0.55, hoopPos.y - 0.25, 0);
    const bNet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.28, 0.85, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xe8edf0, wireframe: true, transparent: true, opacity: 0.75 })
    );
    bNet.position.set(hoopPos.x - 0.55, hoopPos.y - 0.68, 0);
    hoopGrp.add(boardBorder, board, rim, bNet);
    hoopGrp.rotation.y = -hoopAng;
    trampGroup.add(hoopGrp);

    parent.add(trampGroup);
  }

  _buildSeasonalForest(parent, getTerrainY, isLow) {
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x52453b, roughness: 0.96 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });

    // Low stone planter edging at base of front Crimson King maple
    const rmX = 21.5;
    const rmZ = 22.8;
    const rmBaseY = getTerrainY(rmX, rmZ);
    const rmPlanter = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.42, 3.0), this.mats.stoneWall);
    rmPlanter.position.set(rmX, rmBaseY + 0.16, rmZ);
    rmPlanter.receiveShadow = true;
    parent.add(rmPlanter);

    // Tree catalog: [x, z, heightFt, seed, kind ('crimson' | 'maple' | 'walnut')]
    const treeDefs = [
      // Front Crimson King Red Maple
      [21.5, 22.8, 33.5, 11, "crimson"],
      // Left-rear stand (behind shed & mudroom, visible in front2.jpg & left_side2.jpg)
      [-17.5, -35.5, 43.0, 21, "maple"],
      [-28.5, -39.0, 38.0, 22, "maple"],
      [-24.0, -50.5, 44.0, 23, "maple"],
      [-15.5, -45.5, 40.0, 24, "maple"],
      [-11.0, -56.0, 42.0, 25, "maple"],
      [-21.0, -64.0, 45.0, 26, "maple"],
      [-32.0, -58.0, 39.0, 27, "maple"],
      // Center-rear stand (2 interior maples kept cleanly inside moved black fence arc!)
      [2.2, -37.5, 44.0, 31, "maple"],
      [4.2, -48.5, 46.5, 32, "maple"],
      [10.8, -42.2, 47.0, 33, "maple"],
      [14.2, -50.5, 41.5, 34, "maple"],
      [-4.5, -49.5, 40.5, 35, "maple"],
      [-1.0, -60.0, 43.0, 36, "maple"],
      [7.5, -58.5, 45.0, 37, "maple"],
      [15.5, -61.5, 42.0, 38, "maple"],
      [-7.5, -69.0, 44.0, 39, "maple"],
      [3.0, -72.0, 46.0, 40, "maple"],
      [13.0, -74.0, 43.0, 41, "maple"],
      [21.0, -68.0, 42.0, 42, "maple"],
      // Right-rear & firepit hillside stand (outside black/wood fence; [47.4, -26.8] anchors string lights close outside wood fence)
      [47.4, -26.8, 38.0, 51, "maple"],
      [33.5, -48.5, 47.0, 52, "walnut"],
      [21.5, -51.0, 42.0, 53, "maple"],
      [28.0, -56.5, 44.5, 54, "maple"],
      [39.5, -46.5, 41.0, 55, "maple"],
      [47.2, -45.2, 40.0, 56, "maple"],
      [53.5, -38.0, 42.0, 57, "maple"],
      [26.0, -67.0, 44.0, 58, "maple"],
      [36.0, -64.0, 46.0, 59, "walnut"],
      [45.0, -58.0, 42.0, 60, "maple"],
      [54.0, -52.0, 40.0, 61, "maple"],
      [41.0, -75.0, 45.0, 62, "maple"],
      [51.0, -68.0, 43.0, 63, "maple"],
      [57.5, -18.0, 37.0, 64, "maple"],
    ];

    const branchMatrices = [];
    const canopyTransforms = [];
    const upAxis = new THREE.Vector3(0, 1, 0);
    const dummy = new THREE.Object3D();

    const pushSeg = (pA, pB, rBottom) => {
      const dir = pB.clone().sub(pA);
      const len = dir.length();
      if (len < 0.1) return;
      const mid = pA.clone().add(pB).multiplyScalar(0.5);
      dummy.position.copy(mid);
      dummy.quaternion.setFromUnitVectors(upAxis, dir.normalize());
      dummy.scale.set(rBottom, len, rBottom);
      dummy.updateMatrix();
      branchMatrices.push(dummy.matrix.clone());
    };

    const hash = (s) => {
      const v = Math.sin(s * 12.9898) * 43758.5453;
      return v - Math.floor(v);
    };

    for (const [tx, tz, h, seed, kind] of treeDefs) {
      const baseY = getTerrainY(tx, tz) - 0.6;
      const isCrimson = kind === "crimson";
      const isWalnut = kind === "walnut";
      const trunkR = isCrimson ? 1.85 : isWalnut ? 1.65 : 1.15 + hash(seed) * 0.45;
      const forkH = h * (isCrimson ? 0.48 : 0.42 + hash(seed + 1) * 0.1);
      const leanX = (hash(seed + 2) - 0.5) * 1.4;
      const leanZ = (hash(seed + 3) - 0.5) * 1.4;

      const p0 = new THREE.Vector3(tx, baseY, tz);
      const pFork = new THREE.Vector3(tx + leanX, baseY + forkH, tz + leanZ);
      pushSeg(p0, pFork, trunkR);

      const nLimbs = isCrimson ? 4 : isWalnut ? 5 : 4;
      for (let i = 0; i < nLimbs; i++) {
        const ang = (i / nLimbs) * Math.PI * 2 + hash(seed + i * 7) * 0.7;
        const spread = (isCrimson ? 7.8 : isWalnut ? 8.5 : 5.2) * (0.75 + hash(seed + i * 13) * 0.45);
        const limbTopY = baseY + forkH + (h - forkH) * (0.62 + hash(seed + i * 17) * 0.35);
        const pLimb = new THREE.Vector3(
          pFork.x + Math.cos(ang) * spread,
          limbTopY,
          pFork.z + Math.sin(ang) * spread
        );
        pushSeg(pFork, pLimb, trunkR * 0.54);

        // Two winter-visible secondary upper twigs per primary limb
        for (let k = 0; k < 2; k++) {
          const subAng = ang + (k === 0 ? -0.58 : 0.58) + (hash(seed + i * 29 + k) - 0.5) * 0.3;
          const subLen = 3.2 + hash(seed + i * 31 + k) * 2.8;
          const pSub = new THREE.Vector3(
            pLimb.x + Math.cos(subAng) * subLen,
            pLimb.y + 3.2 + hash(seed + i * 37 + k) * 2.8,
            pLimb.z + Math.sin(subAng) * subLen
          );
          pushSeg(pLimb, pSub, trunkR * 0.25);
        }

        // Leafy canopy lobe around limb tip (hidden in Winter!)
        const lobeR = (isCrimson ? 5.6 : isWalnut ? 5.8 : 4.6) * (0.82 + hash(seed + i * 41) * 0.38);
        dummy.position.set(pLimb.x, pLimb.y + lobeR * 0.22, pLimb.z);
        dummy.rotation.set(hash(seed + i) * 1.2, hash(seed + i * 3) * 2.0, 0);
        dummy.scale.set(lobeR, lobeR * 0.85, lobeR);
        dummy.updateMatrix();
        canopyTransforms.push({ matrix: dummy.matrix.clone(), seed: seed + i * 19, kind });
      }

      // Crown center lobe
      const crownR = isCrimson ? 7.2 : isWalnut ? 6.6 : 5.5;
      dummy.position.set(pFork.x, baseY + h * 0.88, pFork.z);
      dummy.rotation.set(0, seed, 0);
      dummy.scale.set(crownR, crownR * 0.82, crownR);
      dummy.updateMatrix();
      canopyTransforms.push({ matrix: dummy.matrix.clone(), seed: seed + 99, kind });
    }

    // 1 InstancedMesh for ALL trunks, limbs & winter branches (1 draw call!)
    const branchInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.32, 0.52, 1.0, isLow ? 5 : 7),
      barkMat,
      branchMatrices.length
    );
    branchMatrices.forEach((m, i) => branchInst.setMatrixAt(i, m));
    branchInst.instanceMatrix.needsUpdate = true;
    branchInst.castShadow = !isLow;
    branchInst.receiveShadow = true;
    parent.add(branchInst);

    // 1 InstancedMesh for ALL leafy canopies (1 draw call; hidden in winter!)
    const canopyInst = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(1.0, isLow ? 0 : 1),
      canopyMat,
      canopyTransforms.length
    );
    canopyTransforms.forEach((c, i) => canopyInst.setMatrixAt(i, c.matrix));
    canopyInst.instanceMatrix.needsUpdate = true;
    canopyInst.castShadow = !isLow;
    canopyInst.receiveShadow = true;
    parent.add(canopyInst);

    const springColors = [0x4c8040, 0x5c8e45, 0x3f6e38, 0x6c9a4c];
    const summerColors = [0x2d5a30, 0x376937, 0x3f7038, 0x4a682e];
    const fallColors = [0xb83728, 0xd95f24, 0xe08e26, 0x9e2d2b, 0xc47322];
    const tmpCol = new THREE.Color();

    return {
      branchInst,
      canopyInst,
      applySeason(season) {
        if (season === "winter") {
          canopyInst.visible = false;
          return;
        }
        canopyInst.visible = true;
        const palette =
          season === "spring" ? springColors : season === "fall" ? fallColors : summerColors;
        canopyTransforms.forEach((c, i) => {
          if (c.kind === "crimson") {
            tmpCol.setHex(season === "fall" ? 0x7c2326 : 0x432329);
          } else {
            const idx = Math.abs(Math.floor(c.seed)) % palette.length;
            tmpCol.setHex(palette[idx]);
          }
          canopyInst.setColorAt(i, tmpCol);
        });
        if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
      },
    };
  }

  _buildCameraPins() {
    // Use real camera mount positions verified from exterior photos!
    const realCams = [
      { entity_id: "camera.front_porch", label: "Front Porch", pos: [-6.2, 4.6, 16.45] },
      { entity_id: "camera.driveway", label: "Driveway", pos: [-14.35, 7.85, 12.75] },
      { entity_id: "camera.backyard", label: "Backyard", pos: [22.7, 8.2, -3.5] },
    ];
    for (const c of realCams) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        emissive: new THREE.Color(0x0284c7),
        emissiveIntensity: 0.55,
        roughness: 0.25,
      });
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 12), mat);
      pin.position.set(c.pos[0], c.pos[1], c.pos[2]);
      pin.userData = { type: "camera", entity_id: c.entity_id, label: c.label, popupKey: c.entity_id };
      this.exteriorGroup.add(pin);
      this.interactiveMeshes.push(pin);
      this.cameraPins.push({ ...c, mesh: pin });
    }
  }

  _setInteriorGroupsVisible(visible) {
    const vis = this.options.quality === "low" ? Boolean(visible) : true;
    for (let i = 0; i < 3; i++) {
      const ig = this.floorInteriorGroups[i];
      if (ig) ig.visible = vis;
    }
  }

  setView(view, animate = false) {
    this.currentView = view;
    const isExt = view === "exterior" || view === "back";
    const showCutawayWalls = !isExt;

    if (!isExt) {
      this._setInteriorGroupsVisible(true);
    } else if (!animate) {
      this._setInteriorGroupsVisible(false);
    }

    for (const wg of this.atticExtWalls) {
      wg.visible = view === "attic" || view === "dollhouse";
    }
    for (const stub of this.floor2CornerStubs) {
      stub.visible = showCutawayWalls;
    }
    for (const solid of this.floor2SideWallSolids) {
      solid.visible = showCutawayWalls;
    }

    const selIdx =
      view === "basement" ? 0
      : view === "downstairs" ? 1
      : view === "upstairs" ? 2
      : view === "attic" ? 3
      : -1;

    for (const tr of this._groupTransitions) {
      if (isExt) {
        if (tr.key === "floor_3") {
          // Hide Attic interior group in exterior/back so internal closets/walls never poke through roof
          tr.ty = tr.trueFloorY + 6;
          tr.tfade = 0;
        } else {
          tr.ty = tr.trueFloorY;
          tr.tfade = 1;
        }
      } else if (view === "dollhouse") {
        if (tr.key === "exterior") {
          tr.ty = 26;
          tr.tfade = 0;
        } else if (tr.key === "site") {
          tr.ty = -22;
          tr.tfade = 0;
        } else {
          const idx = Number(tr.key.split("_")[1]);
          tr.ty = idx === 0 ? -15.5 : idx === 1 ? -3.0 : idx === 2 ? 10.5 : 24.0;
          tr.tfade = 1;
        }
      } else if (selIdx >= 0) {
        if (tr.key === "exterior") {
          tr.ty = 26;
          tr.tfade = 0;
        } else if (tr.key === "site") {
          tr.ty = -20;
          tr.tfade = 0;
        } else {
          const idx = Number(tr.key.split("_")[1]);
          if (idx === selIdx) {
            tr.ty = 0;
            tr.tfade = 1;
          } else if (idx > selIdx) {
            tr.ty = 20 + (idx - selIdx) * 8;
            tr.tfade = 0;
          } else {
            tr.ty = -18 - (selIdx - idx) * 6;
            tr.tfade = 0;
          }
        }
      }

      const visThreshold = this.options.quality === "low" ? 0.25 : 0.02;
      if (!animate) {
        tr.y = tr.ty;
        tr.fade = tr.tfade;
        tr.group.position.y = tr.y;
        tr.group.visible = tr.fade > visThreshold;
        if (tr.uniforms.uFloorFade) tr.uniforms.uFloorFade.value = tr.fade;
        if (tr.uniforms.uFloorDeltaY) tr.uniforms.uFloorDeltaY.value = tr.trueFloorY - tr.y;
      } else {
        if (tr.tfade > visThreshold && !tr.group.visible) {
          tr.group.visible = true;
        }
      }
    }

    if (this._lastHass) {
      this._applyDynamicLighting(this._lastHass);
    }
    this._updateRoborockAnimating();
  }

  /**
   * Advance smooth floor/roof/site vertical glide & Bayer screen-door fade (FLOOR_TAU = 140ms).
   * Returns true while any group is still moving.
   */
  stepFloorTransitions(dtMs) {
    let moving = false;
    const visThreshold = this.options.quality === "low" ? 0.25 : 0.02;
    const k = 1 - Math.exp(-Math.max(1, Math.min(80, dtMs)) / FLOOR_TAU);
    for (const tr of this._groupTransitions) {
      const dy = tr.ty - tr.y;
      const df = tr.tfade - tr.fade;
      if (Math.abs(dy) < 0.03 && Math.abs(df) < 0.01) {
        if (dy !== 0 || df !== 0) {
          tr.y = tr.ty;
          tr.fade = tr.tfade;
          tr.group.position.y = tr.y;
          tr.group.visible = tr.fade > visThreshold;
          if (tr.uniforms.uFloorFade) tr.uniforms.uFloorFade.value = tr.fade;
          if (tr.uniforms.uFloorDeltaY) tr.uniforms.uFloorDeltaY.value = tr.trueFloorY - tr.y;
        }
        continue;
      }
      tr.y += dy * k;
      tr.fade += df * k;
      tr.group.position.y = tr.y;
      tr.group.visible = tr.fade > visThreshold;
      if (tr.uniforms.uFloorFade) tr.uniforms.uFloorFade.value = tr.fade;
      if (tr.uniforms.uFloorDeltaY) tr.uniforms.uFloorDeltaY.value = tr.trueFloorY - tr.y;
      moving = true;
    }
    if (!moving && (this.currentView === "exterior" || this.currentView === "back")) {
      this._setInteriorGroupsVisible(false);
    }
    return moving;
  }

  getCameraPreset(view, aspect = 1.6) {
    const mz = aspect < 0.85 ? 1.32 : aspect < 1.1 ? 1.14 : 1.0;
    switch (view) {
      case "exterior":
        return { pos: [26 * mz, 46 * mz, 98 * mz], target: [4, 2, -6] };
      case "back":
        return { pos: [52 * mz, 40 * mz, -96 * mz], target: [6, -2, -16] };
      case "basement":
        return { pos: [14 * mz, 34 * mz, 36 * mz], target: [3, 1, 0] };
      case "downstairs":
        return { pos: [10 * mz, 38 * mz, 40 * mz], target: [1, 1, 1] };
      case "upstairs":
        return { pos: [8 * mz, 30 * mz, 32 * mz], target: [0, 1, 0] };
      case "attic":
        return { pos: [6 * mz, 26 * mz, 28 * mz], target: [0, 1, 0] };
      case "dollhouse":
        return { pos: [48 * mz, 32 * mz, 58 * mz], target: [1, 5, 0] };
      default:
        return { pos: [26 * mz, 46 * mz, 98 * mz], target: [4, 2, -6] };
    }
  }

  getFloorViewForArea(areaId) {
    const outdoor = { driveway: null, backyard: null, front_porch: null };
    if (areaId in outdoor) return null;
    for (const f of this.houseData.floors || []) {
      if ((f.spaces || []).some((sp) => sp.area_id === areaId && !sp.isCloset)) {
        return f.id;
      }
    }
    return null;
  }

  getRoomCameraPreset(areaId, view, isDesktopSidePanel = true, aspect = 1.6) {
    const outdoorBounds = {
      driveway: { cx: -26.5, cz: 6.2, w: 22, d: 34, y: -1.0 },
      backyard: { cx: 18.0, cz: -30.5, w: 48, d: 34, y: -8.0 },
      front_porch: { cx: -7.8, cz: 16.5, w: 10, d: 12, y: 2.0 },
    };
    if (outdoorBounds[areaId]) {
      const ob = outdoorBounds[areaId];
      const dist = Math.max(24, Math.min(58, Math.max(ob.w, ob.d) * 1.15 + 10));
      const rightShift = isDesktopSidePanel && aspect > 1.05 ? dist * 0.14 : 0;
      return {
        pos: [ob.cx + dist * 0.25 + rightShift, ob.y + dist * 0.72, ob.cz + dist * 0.72],
        target: [ob.cx + rightShift, ob.y, ob.cz],
      };
    }

    let targetSpace = null;
    let floorIdx = 1;
    for (const f of this.houseData.floors || []) {
      const found = (f.spaces || []).find((sp) => sp.area_id === areaId && !sp.isCloset);
      if (found) {
        targetSpace = found;
        floorIdx = f.index;
        break;
      }
    }
    if (!targetSpace) return this.getCameraPreset(view, aspect);

    const b = getBounds(targetSpace.polygon);
    const fgY =
      this._groupTransitions.find((t) => t.key === `floor_${floorIdx}`)?.ty ??
      this.floorGroups[floorIdx]?.position.y ??
      0;
    const dist = Math.max(16, Math.min(40, Math.max(b.w, b.d) * 1.35 + 10));
    const rightShift = isDesktopSidePanel && aspect > 1.05 ? dist * 0.16 : 0;
    return {
      pos: [b.cx + dist * 0.22 + rightShift, fgY + dist * 0.82, b.cz + dist * 0.68],
      target: [b.cx + rightShift, fgY + 1.5, b.cz],
    };
  }

  setSelectedRoom(areaId) {
    this._selectedAreaId = areaId || null;
    if (this._lastHass) this._applyDynamicLighting(this._lastHass);
  }

  setSeason(mode = "auto") {
    this.seasonMode = mode || "auto";
    const resolved = resolveSeason(this.seasonMode);
    if (this._forest) this._forest.applySeason(resolved);
    this._updateGroundWeatherTint();
    return resolved;
  }

  _updateGroundWeatherTint() {
    if (!this._groundMat) return;
    if (this._weatherKind === "snow") {
      this._groundMat.color.setHex(0xdce6f0);
    } else if (this._weatherKind === "rain") {
      this._groundMat.color.setHex(0x889982);
    } else if (resolveSeason(this.seasonMode) === "winter") {
      this._groundMat.color.setHex(0xc2c7b8);
    } else {
      this._groundMat.color.setHex(0xffffff);
    }
  }

  setPreviewTimeMinutes(minutesOrNull) {
    this._previewMinutes = Number.isFinite(minutesOrNull) ? minutesOrNull : null;
    if (this._lastHass) this._applyDynamicLighting(this._lastHass);
  }

  setEnvToggles({ showCompass, showSunArc, showVehicles, showCameraFov, showWeather } = {}) {
    if (showCompass !== undefined) this.showCompass = Boolean(showCompass);
    if (showSunArc !== undefined) this.showSunArc = Boolean(showSunArc);
    if (showVehicles !== undefined) this.showVehicles = Boolean(showVehicles);
    if (showCameraFov !== undefined) this.showCameraFov = Boolean(showCameraFov);
    if (showWeather !== undefined) this.showWeather = Boolean(showWeather);
    if (this._lastHass) this._applyDynamicLighting(this._lastHass);
  }

  getSunInfo() {
    return this._lastSunInfo;
  }

  getMediaAnchorsForView() {
    const out = [];
    const isExt = this.currentView === "exterior" || this.currentView === "back";
    for (const anchor of HOUSE_MEDIA_ANCHORS) {
      if (anchor.floorIndex < 0) {
        if (!isExt) continue;
        out.push({
          ...anchor,
          id: anchor.entity_id,
          kind: anchor.isTv ? "tv" : "speaker",
          worldPos: new THREE.Vector3(anchor.localPos[0], anchor.localPos[1], anchor.localPos[2]),
        });
      } else {
        if (isExt) continue;
        const fg = this.floorGroups[anchor.floorIndex];
        if (!fg || !fg.visible) continue;
        const tr = this._groupTransitions.find((t) => t.key === `floor_${anchor.floorIndex}`);
        if (tr && tr.tfade < 0.5) continue;
        out.push({
          ...anchor,
          id: anchor.entity_id,
          kind: anchor.isTv ? "tv" : "speaker",
          worldPos: new THREE.Vector3(
            anchor.localPos[0],
            fg.position.y + anchor.localPos[1],
            anchor.localPos[2]
          ),
        });
      }
    }
    return out;
  }

  setHeatmapMode(enabled) {
    this.heatmapMode = Boolean(enabled);
  }

  setHeatmapScale(scale) {
    this.heatmapScale = scale === "fixed" ? "fixed" : "adaptive";
  }

  setShowHeatmapPins(show) {
    this.showHeatmapPins = Boolean(show);
  }

  getHeatmapInfo() {
    return this.heatmapInfo;
  }

  _updateHeatmap(states, isExt) {
    const readings = [];
    for (const s of this.tempSensors) {
      if (!s.enabled) continue;
      const raw = states?.[s.entity_id]?.state;
      const val = raw !== undefined && raw !== null && raw !== "" ? Number(raw) : NaN;
      if (!Number.isFinite(val)) continue;
      readings.push({ sensor: s, temp: val });
    }

    const { min, max, rawMin, rawMax } = computeAdaptiveRange(
      readings.map((r) => r.temp),
      this.heatmapScale
    );

    const count = Math.min(readings.length, MAX_HEATMAP_SENSORS);
    this.heatmapUniforms.uSensorCount.value = count;
    for (let i = 0; i < count; i++) {
      const { sensor, temp } = readings[i];
      const floorY = this.houseData.floors[sensor.floorIndex]?.floorY || 0;
      this.heatmapUniforms.uSensorPos.value[i].set(
        sensor.pos[0],
        floorY + sensor.pos[1],
        sensor.pos[2],
        sensor.floorIndex
      );
      this.heatmapUniforms.uSensorTemp.value[i] = temp;
    }
    this.heatmapUniforms.uTempMin.value = min;
    this.heatmapUniforms.uTempMax.value = max;
    const active = Boolean(this.heatmapMode && !isExt && count > 0);
    this.heatmapUniforms.uHeatmapStrength.value = active ? 1.0 : 0.0;

    const tmpCol = this._tmpHeatColor || (this._tmpHeatColor = new THREE.Color());
    for (const pin of this.sensorPins) {
      const raw = states?.[pin.sensor.entity_id]?.state;
      const val = raw !== undefined && raw !== null && raw !== "" ? Number(raw) : NaN;
      const valid = Number.isFinite(val);
      const vis = Boolean(active && this.showHeatmapPins && valid);
      pin.group.visible = vis;
      if (vis) {
        evalThermalColor(val, min, max, tmpCol);
        pin.sphereMat.color.copy(tmpCol);
        pin.sphereMat.emissive.copy(tmpCol);
        pin.sphereMat.emissiveIntensity = 0.85;
      }
    }

    this.heatmapInfo = {
      active,
      min,
      max,
      rawMin,
      rawMax,
      sensorCount: count,
      scale: this.heatmapScale,
    };
  }

  setLightingMode(mode) {
    this.lightingMode = mode || "auto";
  }

  updateFromHass(hass) {
    this._lastHass = hass;
    return this._applyDynamicLighting(hass);
  }

  /** Entity IDs (lights + WLED + Roborock + temp + media + vehicles + solar + weather + camera motion). */
  getExtraTrackedEntityIds() {
    const ids = [
      ...ROBOROCK_TRACKED_ENTITIES,
      "light.permanent_outdoor_lights",
      "light.driveway_camera_floodlight_floodlight",
      "light.backyard_camera_floodlight_floodlight",
      "light.driveway_floodlight",
      "light.backyard_floodlight",
      "weather.home",
      "sensor.my_home_solar_power",
      "sensor.my_home_percentage_charged",
      "sensor.my_home_battery_power",
      "sensor.my_home_grid_power",
      "binary_sensor.my_home_storm_watch_active",
      "binary_sensor.power_grid_status",
      "sensor.my_home_grid_status",
      "sensor.span_panel_pv_nameplate_capacity",
      "input_boolean.megan_car_home",
      "input_boolean.myles_car_home",
      "device_tracker.ev9_location",
      "binary_sensor.ev9_ev_battery_plug",
      "binary_sensor.ev9_ev_battery_charge",
      "binary_sensor.ev9_air_conditioner",
      "binary_sensor.ev9_engine",
      "sensor.ev9_ev_charging_power",
      "binary_sensor.span_panel_drive_car_charger_ev_connected",
      "binary_sensor.span_panel_drive_car_charger_charging",
      "sensor.span_panel_kia_ev9_power",
      "input_select.ev9_driveway_stall",
      "input_select.tacoma_driveway_stall",
    ];
    for (const anchor of HOUSE_MEDIA_ANCHORS) {
      ids.push(anchor.entity_id);
      if (anchor.ma_entity_id) ids.push(anchor.ma_entity_id);
      if (Array.isArray(anchor.fallback_entity_ids)) ids.push(...anchor.fallback_entity_ids);
    }
    if (this._fovCones) ids.push(...this._fovCones.getTrackedEntities());
    for (const s of this.tempSensors) {
      if (s.enabled && s.entity_id) ids.push(s.entity_id);
    }
    for (const run of this.wledRuns) {
      const base = run.entity_id.replace(/^light\./, "");
      ids.push(run.entity_id, `select.${base}_color_palette`, `number.${base}_speed`, `number.${base}_intensity`);
    }
    return ids;
  }

  _paintWledRun(run, tSec) {
    const { isNight, isDusk } = this._env;
    const bulbs = run.bulbInst;
    const halos = run.haloInst;
    const wash = run.washInst;
    const tmp = this._tmpColor || (this._tmpColor = new THREE.Color());
    const tmp2 = this._tmpColor2 || (this._tmpColor2 = new THREE.Color());
    const white = this._tmpWhite || (this._tmpWhite = new THREE.Color(1, 1, 1));
    if (!run.on || !run.cfg) {
      for (let i = 0; i < run.count; i++) bulbs.setColorAt(i, run.dark);
      bulbs.instanceColor.needsUpdate = true;
      if (halos) halos.visible = false;
      wash.visible = false;
      return;
    }
    const cfg = run.cfg;
    const animate = this.options.animateLights !== false;
    const b = cfg.brightness;
    const bulbK = (0.28 + 0.92 * b) * (isNight ? 1.0 : isDusk ? 0.88 : 0.72);
    const haloK = (isNight ? 0.52 : isDusk ? 0.28 : 0.05) * b;
    const washK = (isNight ? 1.22 : isDusk ? 0.68 : 0.12) * b;
    for (let i = 0; i < run.count; i++) {
      if (cfg.kind === "solid" || !animate) {
        tmp.copy(cfg.palette[0]);
      } else {
        wledBulbColor(cfg, i, run.count, tSec, tmp);
      }
      // Slight white core blend so physical LED pucks gleam crisply while keeping true hue/Kelvin
      tmp2.copy(tmp).lerp(white, 0.22).multiplyScalar(bulbK);
      bulbs.setColorAt(i, tmp2);
      if (halos) {
        tmp2.copy(tmp).multiplyScalar(haloK);
        halos.setColorAt(i, tmp2);
      }
      tmp2.copy(tmp).multiplyScalar(washK);
      wash.setColorAt(i, tmp2);
    }
    bulbs.instanceColor.needsUpdate = true;
    if (halos) {
      halos.instanceColor.needsUpdate = true;
      halos.visible = !this.heatmapMode;
    }
    wash.instanceColor.needsUpdate = true;
    wash.visible = !this.heatmapMode;
  }

  /** Advance WLED-style effects, Roborock, EV cable pulse, solar streak, FOV alert, & weather. */
  tickAnimations(nowMs, dtSec = 0.05) {
    let any = false;
    const t = nowMs / 1000;
    const isExt = this.currentView === "exterior" || this.currentView === "back";
    if (this.isAnimating && isExt) {
      for (const run of this.wledRuns) {
        if (run.on && run.cfg?.animated) {
          this._paintWledRun(run, t);
          any = true;
        }
      }
    }
    if (isExt) {
      if (this._evCable && this._evConnected) {
        this._evCable.update(true, this._evCharging, this._evTargetWorld, t, this._evMatrixWorld);
        if (this._evCharging) any = true;
      }
      const solarFlowActive = this._solarRatio > 0.02 && !this._lastSunInfo.isNight;
      if (
        this._energyFlow &&
        this.options.quality !== "low" &&
        (solarFlowActive || this._pwActiveFlow || this._gridActiveFlow || this._pwStormWatch || this._gridOutage)
      ) {
        if (this._energyFlow.tick(t)) any = true;
      }
      if (this._fovCones && this._cameraAlertActive && this._lastStates) {
        this._fovCones.update(this._lastStates, this.showCameraFov, this.options.quality === "low", t);
        any = true;
      }
      if (this._weather && this._weather.isAnimating()) {
        if (this._weather.tick(Math.min(0.1, dtSec), t)) any = true;
      }
    }
    if (this.isRobotAnimating) {
      if (this.tickRobot(nowMs)) any = true;
    }
    return any;
  }

  hasContinuousExteriorAnim() {
    if (this.currentView !== "exterior" && this.currentView !== "back") return false;
    const allowEnergyAnim = this.options.quality !== "low";
    const anyEnergyFlow =
      (this._solarRatio > 0.02 && !this._lastSunInfo.isNight) ||
      this._pwActiveFlow ||
      this._gridActiveFlow ||
      this._pwStormWatch ||
      this._gridOutage;
    return Boolean(
      this.isAnimating ||
      this._evCharging ||
      (allowEnergyAnim && anyEnergyFlow) ||
      this._cameraAlertActive ||
      this._weather?.isAnimating()
    );
  }

  _applyDynamicLighting(hass) {
    if (!hass?.states) return;
    const states = hass.states;

    const nowDate = new Date();
    const doy = getDayOfYear(nowDate);
    const liveSun = computeSunPosition(nowDate.getHours() * 60 + nowDate.getMinutes(), doy, 42.8517);
    let elevation = liveSun.elevation;
    let azimuth = liveSun.azimuth;
    const sunState = states[this.houseData.defaultBindings?.sun || "sun.sun"];
    if (this._previewMinutes !== null) {
      const pSun = computeSunPosition(this._previewMinutes, doy, 42.8517);
      elevation = pSun.elevation;
      azimuth = pSun.azimuth;
    } else if (sunState?.attributes) {
      if (Number.isFinite(sunState.attributes.elevation)) elevation = sunState.attributes.elevation;
      if (Number.isFinite(sunState.attributes.azimuth)) azimuth = sunState.attributes.azimuth;
    }

    let isNight = elevation < -2;
    let isDusk = elevation >= -2 && elevation < 10;
    if (this._previewMinutes === null) {
      if (this.lightingMode === "day") {
        elevation = 48; azimuth = 210; isNight = false; isDusk = false;
      } else if (this.lightingMode === "night") {
        elevation = -20; isNight = true; isDusk = false;
      }
    }
    this._lastSunInfo = {
      elevation,
      azimuth,
      sunriseMin: liveSun.sunriseMin,
      sunsetMin: liveSun.sunsetMin,
      isNight,
      isDusk,
    };

    const radEl = THREE.MathUtils.degToRad(Math.max(12, elevation));
    const radAz = THREE.MathUtils.degToRad(
      azimuth - (this.houseData.meta?.compassHeading || 230)
    );
    const radius = 58;
    // Fixed sign: CW azimuth from North places SSW afternoon sun onto front-left (+Z, -X)
    this.sunLight.position.set(
      -radius * Math.cos(radEl) * Math.sin(radAz),
      radius * Math.sin(radEl),
      radius * Math.cos(radEl) * Math.cos(radAz)
    );

    const isExt = this.currentView === "exterior" || this.currentView === "back";
    if (this._compass) {
      this._compass.update(azimuth, elevation, doy, this.showSunArc, this.showCompass && isExt);
    }

    // Weather state classification & zero-cost atmospheric tint
    if (this._weather) {
      this._weatherKind = this._weather.classify(states["weather.home"]?.state);
      this._weather.setWeather(this._weatherKind, this.showWeather && isExt);
      this._updateGroundWeatherTint();
    }
    const weatherDim =
      this._weatherKind === "rain" ? 0.65
      : this._weatherKind === "snow" ? 0.72
      : this._weatherKind === "cloudy" ? 0.8
      : 1.0;

    const isLowQ = this.options.quality === "low";
    if (isNight) {
      if (isExt) {
        // Dark night exterior baseline matching Photos 1 & 5 so floods/strings read with real contrast
        this.sunLight.intensity = 0.08;
        this.sunLight.color.setHex(0x7c96c8);
        this.hemiLight.intensity = isLowQ ? 0.16 : 0.14;
        this.hemiLight.color.setHex(0x1b2640);
        this.hemiLight.groundColor.setHex(0x090c12);
        if (this.fillLight) this.fillLight.intensity = 0.05;
      } else {
        // Dramatic nighttime cutaway contrast: unlit rooms stay dark, lit rooms shine vividly!
        this.sunLight.intensity = 0.08;
        this.sunLight.color.setHex(0x6b84b8);
        this.hemiLight.intensity = isLowQ ? 0.14 : 0.12;
        this.hemiLight.color.setHex(0x1b2438);
        this.hemiLight.groundColor.setHex(0x0a0d14);
        if (this.fillLight) this.fillLight.intensity = 0.06;
      }
    } else if (isDusk) {
      this.sunLight.intensity = (isExt ? 1.0 : 0.72) * weatherDim;
      this.sunLight.color.setHex(0xffa968);
      this.hemiLight.intensity = (isExt ? 0.62 : 0.42) + (isLowQ ? 0.08 : 0);
      this.hemiLight.color.setHex(0x8899c4);
      this.hemiLight.groundColor.setHex(0x3a3232);
      if (this.fillLight) this.fillLight.intensity = 0.28;
    } else {
      this.sunLight.intensity = 1.55 * weatherDim;
      this.sunLight.color.setHex(this._weatherKind === "cloudy" ? 0xeef2f6 : 0xfff5e4);
      this.hemiLight.intensity = isLowQ ? 1.08 : 0.96;
      this.hemiLight.color.setHex(0xdcebff);
      this.hemiLight.groundColor.setHex(0x586352);
      if (this.fillLight) this.fillLight.intensity = 0.46;
    }

    // 1. Compute per-room light blend & brightness (for exterior window night glow + heatmap)
    const roomBindings = this.houseData.defaultBindings?.rooms || {};
    const roomGlowMap = new Map();
    for (const [areaId, entry] of this.roomEntries.entries()) {
      const rb = roomBindings[areaId] || {};
      const lightIds = rb.lights || [];
      let anyOn = false;
      let maxBright = 0;
      const blendColor = new THREE.Color(0x000000);
      let onCount = 0;

      for (const lid of lightIds) {
        const s = states[lid];
        if (s && s.state === "on") {
          anyOn = true;
          const b = getLightBrightness(s);
          maxBright = Math.max(maxBright, b);
          blendColor.add(parseLightColor(s));
          onCount++;
        }
      }
      if (onCount > 0) blendColor.multiplyScalar(1 / onCount);
      roomGlowMap.set(areaId, { anyOn, maxBright, color: blendColor });

      // Subtle selection highlight when a room is zoomed/focused; zero emissive otherwise
      const isSelected = Boolean(this._selectedAreaId && this._selectedAreaId === areaId);
      for (const mesh of entry.meshes) {
        const m = mesh.material;
        if (isSelected) {
          m.emissive.setHex(0x0284c7);
          m.emissiveIntensity = 0.16;
        } else {
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
        }
      }
    }

    // 1b. Update 3D height-aware thermal gradient uniforms & sensor pins
    this._updateHeatmap(states, isExt);

    // 2. Dynamic fixed-pool PointLight assignment + per-fixture emissive bulbs/shades & radial floor/ground halos
    const candidates = [];
    for (const fx of this.lightFixtures) {
      const s = fx.fallback_ids
        ? resolveEntityState(states, fx.entity_id, fx.fallback_ids)
        : states[fx.entity_id];
      const on = Boolean(s && s.state === "on");
      const bright = on ? (fx.isWled ? getWledBrightness(s) : getLightBrightness(s)) : 0;
      const col = on
        ? fx.fixedColor
          ? fx.fixedColor.clone()
          : parseLightColor(s)
        : new THREE.Color(0x000000);

      if (fx.bulbMat) {
        fx.bulbMat.emissive.copy(col);
        let k = on ? (isNight ? 2.4 : isDusk ? 1.5 : 0.85) * bright : 0;
        const cmax = Math.max(col.r, col.g, col.b, 0.001);
        const cmin = Math.min(col.r, col.g, col.b);
        if (on && (cmax - cmin) / cmax > 0.35) k = Math.min(k, 1.1 / cmax);
        fx.bulbMat.emissiveIntensity = k;
      }

      if (fx.splashMat && fx.splashMesh) {
        const showSplash = fx.isExterior ? isExt && on && !this.heatmapMode : on && !this.heatmapMode;
        fx.splashMat.color.copy(col);
        const opScale = fx.opacityScale ?? 1.0;
        fx.splashMat.opacity = showSplash
          ? (fx.isExterior
              ? (isNight ? 0.36 : isDusk ? 0.16 : 0.04) * bright * fx.scale * opScale
              : (isNight ? 0.34 : isDusk ? 0.16 : 0.06) * bright * fx.scale * opScale)
          : 0;
        fx.splashMesh.visible = showSplash;
      }

      if (!on) continue;
      if (fx.isExterior) {
        if (isExt) {
          candidates.push({ fx, col, bright, state: s, score: bright * fx.scale * (isNight ? 1.25 : 0.5) });
        }
      } else {
        const fg = this.floorGroups[fx.floorIndex];
        if (fg && fg.visible && !isExt) {
          candidates.push({ fx, col, bright, state: s, score: bright * fx.scale });
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const poolMult = isNight ? 44 : isDusk ? 22 : 9;
    for (let i = 0; i < this.lightPool.length; i++) {
      const pl = this.lightPool[i];
      const pick = candidates[i];
      if (!pick) {
        pl.intensity = 0;
        continue;
      }
      const { fx, col, bright, state: pickState } = pick;
      const wy = fx.isExterior
        ? fx.localPos.y
        : (this.floorGroups[fx.floorIndex]?.position.y || 0) + fx.localPos.y;
      pl.position.set(fx.localPos.x, wy, fx.localPos.z);
      pl.color.copy(fx.isExterior ? vividColor(col, pickState) : col);
      pl.distance = fx.radius;
      pl.decay = fx.decay || 1.65;
      {
        const nonWarmRgb = col.b > col.r * 1.15 || col.g > col.r * 1.15;
        pl.intensity = poolMult * bright * fx.scale * (fx.isExterior && nonWarmRgb ? 0.72 : 1.0);
      }
    }

    // 3. Exterior bulbs (deck globes, shower lights, floods, porch) — scale honestly with brightness
    for (const ext of this.exteriorLights) {
      const s = ext.fallback_ids
        ? resolveEntityState(states, ext.entity_id, ext.fallback_ids)
        : states[ext.entity_id];
      const on = s && s.state === "on";
      const col = on ? vividColor(parseLightColor(s), s) : new THREE.Color(0x000000);
      const bright = on ? getLightBrightness(s) : 0;
      const mx = Math.max(col.r, col.g, col.b, 0.001);
      const nrm = new THREE.Color(col.r / mx, col.g / mx, col.b / mx);
      for (const mat of ext.mats) {
        mat.emissive.copy(on ? nrm : col);
        mat.color.setRGB(0.12 + nrm.r * 0.28, 0.12 + nrm.g * 0.28, 0.12 + nrm.b * 0.28);
        if (!on) mat.color.setHex(0xffffff);
        mat.emissiveIntensity = on ? (isNight ? 1.05 : 0.8) * Math.max(0.08, bright) : 0;
      }
      if (ext.glows) {
        for (const gm of ext.glows) {
          if (!gm) continue;
          gm.color.copy(on ? nrm : col);
          const nonWarmRgb = col.b > col.r * 1.15 || col.g > col.r * 1.15;
          gm.opacity = on
            ? (isNight ? 0.88 : isDusk ? 0.5 : 0.12) * Math.max(0.08, bright) * (nonWarmRgb ? 0.7 : 1)
            : 0;
        }
      }
    }

    // 3a. Enclosed Front Porch Vestibule lantern glow matching light.front_porch color/temp
    if (this.porchGlassMat) {
      const porchState = states["light.front_porch"];
      const porchOn = Boolean(porchState && porchState.state === "on");
      if (porchOn && (isNight || isDusk)) {
        const porchCol = parseLightColor(porchState);
        this.porchGlassMat.color.copy(porchCol);
        this.porchGlassMat.emissive.copy(porchCol);
        this.porchGlassMat.emissiveIntensity =
          (isNight ? 1.05 : 0.42) * getLightBrightness(porchState);
        this.porchGlassMat.opacity = isNight ? 0.86 : 0.64;
      } else {
        this.porchGlassMat.color.setHex(0x8fb9d6);
        this.porchGlassMat.emissive.setHex(0x000000);
        this.porchGlassMat.emissiveIntensity = 0;
        this.porchGlassMat.opacity = 0.46;
      }
    }

    // 3b. Permanent WLED / Lumary eave puck strings: per-puck animated colors + cone wall wash
    this._env = { isNight, isDusk };
    this._lastStates = states;
    let anyAnimated = false;
    for (const run of this.wledRuns) {
      const s = states[run.entity_id];
      run.on = Boolean(s && s.state === "on");
      if (run.on) {
        const primary = parseLightColor(s);
        const bright = getWledBrightness(s);
        run.cfg = resolveWledConfig(states, run.entity_id, primary, bright, this.options.stringColors);
        if (run.cfg.animated && this.options.animateLights !== false) anyAnimated = true;
      } else {
        run.cfg = null;
      }
      this._paintWledRun(run, performance.now() / 1000);
    }
    this.isAnimating = anyAnimated;

    // 4. Exterior window warm night glow matching each room's live lighting color/brightness
    for (const wg of this.windowGlows) {
      const rg = roomGlowMap.get(wg.area_id);
      if (rg && rg.anyOn && (isNight || isDusk)) {
        wg.glassMat.emissive.copy(rg.color);
        wg.glassMat.emissiveIntensity = (isNight ? 0.85 : 0.28) * rg.maxBright;
        wg.glassMat.opacity = isNight ? 0.78 : 0.56;
      } else {
        wg.glassMat.emissive.setHex(0x000000);
        wg.glassMat.emissiveIntensity = 0;
        wg.glassMat.opacity = 0.44;
      }
    }

    for (const sw of this.sensorWindows) {
      const isOpen = states[sw.sensor]?.state === "on";
      sw.sashMesh.position.y = isOpen ? sw.closedY + sw.openOffset : sw.closedY;
      if (isOpen) {
        sw.glassMat.color.setHex(0xff9f43);
        sw.glassMat.opacity = 0.72;
        sw.glassMat.emissive.setHex(0xf59e0b);
        sw.glassMat.emissiveIntensity = 0.55;
      } else {
        sw.glassMat.color.setHex(0x8fb9d6);
        const rg = sw.area_id ? roomGlowMap.get(sw.area_id) : null;
        if (rg && rg.anyOn && (isNight || isDusk)) {
          sw.glassMat.emissive.copy(rg.color);
          sw.glassMat.emissiveIntensity = (isNight ? 0.85 : 0.28) * rg.maxBright;
          sw.glassMat.opacity = isNight ? 0.78 : 0.56;
        } else {
          sw.glassMat.emissive.setHex(0x000000);
          sw.glassMat.emissiveIntensity = 0;
          sw.glassMat.opacity = 0.44;
        }
      }
    }

    for (const di of this.doorIndicators) {
      const lockState = states[di.lock]?.state;
      const contactOpen = states[di.contact]?.state === "on";
      let hex = 0x22c55e;
      if (contactOpen) hex = 0xef4444;
      else if (lockState === "unlocked") hex = 0xf59e0b;
      di.indicatorMat.color.setHex(hex);
      di.indicatorMat.emissive.setHex(hex);
      di.indicatorMat.emissiveIntensity = isNight ? 1.5 : 0.9;
    }

    for (const ac of this.acFans) {
      const st = states[ac.entity_id];
      const action = st?.attributes?.hvac_action || st?.state;
      if (action === "heating") {
        ac.mat.emissive.setHex(0xf97316);
        ac.mat.emissiveIntensity = 0.85;
      } else if (action === "cooling") {
        ac.mat.emissive.setHex(0x38bdf8);
        ac.mat.emissiveIntensity = 0.85;
      } else {
        ac.mat.emissive.setHex(0x000000);
        ac.mat.emissiveIntensity = 0;
      }
    }

    for (const dev of this.deviceIndicators) {
      const st = states[dev.entity_id];
      const val = st?.state;
      if (dev.kind === "media_player") {
        const on = val === "on" || val === "playing";
        dev.mat.emissive.setHex(on ? 0x38bdf8 : 0x0c1a2e);
        dev.mat.emissiveIntensity = on ? 0.75 : 0.15;
      } else if (dev.kind === "vacuum") {
        // Handled dynamically by _updateRoborock() with full status color & halo support
      } else if (dev.kind === "binary_active") {
        const on = val === "on";
        dev.mat.emissive.setHex(on ? 0x38bdf8 : 0x0f172a);
        dev.mat.emissiveIntensity = on ? 1.3 : 0.1;
      } else if (dev.kind === "oven") {
        const active = val && val !== "off" && val !== "idle" && val !== "unavailable";
        dev.mat.emissive.setHex(active ? 0xf97316 : 0x000000);
        dev.mat.emissiveIntensity = active ? 1.1 : 0;
      } else if (dev.kind === "battery") {
        const pct = Number(val);
        const col = Number.isFinite(pct)
          ? pct >= 50
            ? 0x22c55e
            : pct >= 20
            ? 0xf59e0b
            : 0xef4444
          : 0x22c55e;
        dev.mat.color.setHex(col);
        dev.mat.emissive.setHex(col);
        dev.mat.emissiveIntensity = isNight ? 1.2 : 0.75;
      } else {
        dev.mat.emissive.setHex(0x38bdf8);
        dev.mat.emissiveIntensity = 0.85;
      }
    }

    // Update speaker LED indicators
    for (const sp of this.speakerIndicators) {
      const s = states[sp.entity_id];
      const playing = s?.state === "playing";
      const paused = s?.state === "paused";
      if (playing) {
        sp.mat.color.setHex(0x22c55e);
        sp.mat.emissive.setHex(0x22c55e);
        sp.mat.emissiveIntensity = 1.4;
      } else if (paused) {
        sp.mat.color.setHex(0xf59e0b);
        sp.mat.emissive.setHex(0xf59e0b);
        sp.mat.emissiveIntensity = 0.9;
      } else {
        sp.mat.color.setHex(0x38bdf8);
        sp.mat.emissive.setHex(0x0ea5e9);
        sp.mat.emissiveIntensity = 0.2;
      }
    }

    // Update driveway vehicles (Kia EV9 & Toyota Tacoma) + live charging cable
    if (this._vehicles) {
      const { ev9, tacoma } = this._vehicles;
      const ev9StallEnt = states["input_select.ev9_driveway_stall"]?.state;
      const tacomaStallEnt = states["input_select.tacoma_driveway_stall"]?.state;

      const plugged =
        states["binary_sensor.ev9_ev_battery_plug"]?.state === "on" ||
        states["binary_sensor.span_panel_drive_car_charger_ev_connected"]?.state === "on";
      const charging =
        states["binary_sensor.ev9_ev_battery_charge"]?.state === "on" ||
        states["binary_sensor.span_panel_drive_car_charger_charging"]?.state === "on" ||
        Number(states["sensor.span_panel_kia_ev9_power"]?.state || 0) > 150 ||
        Number(states["sensor.ev9_ev_charging_power"]?.state || 0) > 0.15;

      let ev9Present = false;
      let ev9StallKey = "inner_charger";
      if (ev9StallEnt && ev9StallEnt !== "unknown" && ev9StallEnt !== "unavailable") {
        if (ev9StallEnt !== "away") {
          ev9Present = true;
          ev9StallKey = DRIVEWAY_STALLS[ev9StallEnt] ? ev9StallEnt : "inner_charger";
        }
      } else if (plugged) {
        ev9Present = true;
      } else if (states["device_tracker.ev9_location"]?.state === "not_home") {
        ev9Present = false;
      } else if (states["input_boolean.megan_car_home"]) {
        ev9Present = states["input_boolean.megan_car_home"].state === "on";
      } else if (states["device_tracker.ev9_location"]) {
        ev9Present = states["device_tracker.ev9_location"].state === "home";
      }

      let tacomaPresent = false;
      let tacomaStallKey = "outer_shed";
      if (tacomaStallEnt && tacomaStallEnt !== "unknown" && tacomaStallEnt !== "unavailable") {
        if (tacomaStallEnt !== "away") {
          tacomaPresent = true;
          tacomaStallKey = DRIVEWAY_STALLS[tacomaStallEnt] ? tacomaStallEnt : "outer_shed";
        }
      } else {
        const tacEnt = this.options.tacomaEntity || "input_boolean.myles_car_home";
        tacomaPresent = states[tacEnt]?.state === "on";
      }

      const ev9Pose = DRIVEWAY_STALLS[ev9StallKey];
      const ev9BackedIn = Boolean(plugged || charging);
      ev9.group.position.set(ev9Pose.x, ev9Pose.y, ev9Pose.z);
      // 0 = backed in (front facing +Z street, right-rear charge port near charger); Math.PI = front-first
      ev9.group.rotation.y = ev9BackedIn ? 0 : Math.PI;
      ev9.group.visible = Boolean(this.showVehicles && ev9Present);

      const hvacOn = states["binary_sensor.ev9_air_conditioner"]?.state === "on";
      const ev9Running = states["binary_sensor.ev9_engine"]?.state === "on";
      ev9.cabinGlowMat.emissive.setHex(hvacOn ? 0x38bdf8 : 0x000000);
      ev9.cabinGlowMat.emissiveIntensity = hvacOn ? 0.55 : 0;
      ev9.portLedMat.emissive.setHex(charging ? 0x22d3ee : plugged ? 0x22c55e : 0x38bdf8);
      ev9.portLedMat.emissiveIntensity = charging ? 1.6 : plugged ? 1.0 : 0.15;
      if (ev9.drlMat) ev9.drlMat.emissiveIntensity = ev9Running ? 0.85 : 0;
      if (ev9.amberMat) ev9.amberMat.emissiveIntensity = ev9Running ? 0.72 : 0;
      if (ev9.tailMat) ev9.tailMat.emissiveIntensity = ev9Running ? 0.58 : 0;

      const tacPose = DRIVEWAY_STALLS[tacomaStallKey];
      tacoma.group.position.set(tacPose.x, tacPose.y, tacPose.z);
      tacoma.group.rotation.y = tacPose.rotY;
      tacoma.group.visible = Boolean(this.showVehicles && tacomaPresent);

      this._evConnected = Boolean(this.showVehicles && ev9Present && plugged);
      this._evCharging = Boolean(this._evConnected && charging);
      if (this._evConnected) {
        ev9.group.updateMatrixWorld(true);
        this._evMatrixWorld.copy(ev9.group.matrixWorld);
        this._evTargetWorld.copy(ev9.chargePortLocal).applyMatrix4(ev9.group.matrixWorld);
      }
      if (this._spanDockedPlug) {
        this._spanDockedPlug.visible = !this._evConnected;
      }
      if (this._evCable) {
        this._evCable.update(
          this._evConnected,
          this._evCharging,
          this._evTargetWorld,
          performance.now() / 1000,
          this._evMatrixWorld
        );
      }
    }

    // Update Solar roof production light-streak
    const solarState = states["sensor.my_home_solar_power"];
    let solarW = Number(solarState?.state || 0);
    if (!Number.isFinite(solarW)) solarW = 0;
    const solarUnit = String(solarState?.attributes?.unit_of_measurement || "kW").toLowerCase();
    if (solarUnit === "kw") solarW *= 1000;
    const nameplateW = Math.max(1000, Number(states["sensor.span_panel_pv_nameplate_capacity"]?.state || 8740));
    this._solarRatio = Math.max(0, Math.min(1, solarW / nameplateW));
    // Subtle uniform golden tint/glow across the 19 roof panels scaled by live solar wattage
    const panelGlow = !isNight && this._solarRatio > 0.02 ? 0.05 + this._solarRatio * 0.24 : 0;
    const panelMats = new Set();
    for (const cell of this._solarPanelCells) {
      if (cell.material) panelMats.add(cell.material);
    }
    for (const pm of panelMats) {
      if (pm.emissive) {
        pm.emissive.setHex(panelGlow > 0 ? 0xf59e0b : 0x000000);
        pm.emissiveIntensity = panelGlow;
      }
    }

    // Update Tesla Powerwall 3 SoC LED, Storm Watch, Solar conduit, Grid mast & Eaton disconnect flows
    const pwSocRaw = Number(states["sensor.my_home_percentage_charged"]?.state);
    const pwSoc = Number.isFinite(pwSocRaw) ? pwSocRaw : 100;
    const pwBattState = states["sensor.my_home_battery_power"];
    let pwBattKw = Number(pwBattState?.state || 0);
    if (!Number.isFinite(pwBattKw)) pwBattKw = 0;
    const pwBattUnit = String(pwBattState?.attributes?.unit_of_measurement || "kW").toLowerCase();
    if (pwBattUnit === "w") pwBattKw /= 1000;

    const gridState = states["sensor.my_home_grid_power"];
    let gridKw = Number(gridState?.state || 0);
    if (!Number.isFinite(gridKw)) gridKw = 0;
    const gridUnit = String(gridState?.attributes?.unit_of_measurement || "kW").toLowerCase();
    if (gridUnit === "w") gridKw /= 1000;

    const pwStormWatch = states["binary_sensor.my_home_storm_watch_active"]?.state === "on";
    const gridBin = states["binary_sensor.power_grid_status"]?.state;
    const gridEnum = String(states["sensor.my_home_grid_status"]?.state || "").toLowerCase();
    const gridOutage =
      gridBin === "off" ||
      (gridBin !== "on" && gridEnum.startsWith("off_grid"));
    this._pwActiveFlow = Math.abs(pwBattKw) >= 0.05;
    this._gridActiveFlow = Math.abs(gridKw) >= 0.05;
    this._pwStormWatch = pwStormWatch;
    this._gridOutage = gridOutage;
    this._energyFlow?.update(
      {
        soc: pwSoc,
        battKw: pwBattKw,
        solarRatio: this._solarRatio,
        gridKw,
        stormWatch: pwStormWatch,
        gridOutage,
        isNight,
      },
      performance.now() / 1000
    );

    // Update Camera 3D Field-of-View Cones
    if (this._fovCones) {
      this._cameraAlertActive = this._fovCones.update(
        states,
        this.showCameraFov && isExt,
        this.options.quality === "low",
        performance.now() / 1000
      );
    }

    this._updateRoborock(hass);
    return { isNight, isDusk };
  }

  getRoomLabelsForView() {
    const out = [];
    for (const entry of this.roomEntries.values()) {
      const fg = this.floorGroups[entry.floorIndex];
      if (!fg || !fg.visible) continue;
      if (this.currentView === "exterior" || this.currentView === "back") continue;
      const tr = this._groupTransitions.find((t) => t.key === `floor_${entry.floorIndex}`);
      if (tr && tr.tfade < 0.5) continue;
      const worldPos = new THREE.Vector3(
        entry.localCenter.x,
        fg.position.y + 3.0,
        entry.localCenter.z
      );
      out.push({ ...entry, worldPos });
    }
    return out;
  }

  dispose() {
    this._energyFlow?.dispose?.();
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    Object.values(this.textures).forEach((t) => t?.dispose?.());
  }
}
