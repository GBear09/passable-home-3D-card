/**
 * Live Roborock Q Revo position tracker for Passable Home 3D Card.
 *
 * Extracts exact (x, y) + heading from RoborockCustomMap PNG images
 * (`image.roborock_q_revo_downstairs_custom` / `upstairs_custom`) using
 * calibration_points and verified rigid Vacuum (mm) -> 3D House (ft) transforms,
 * with automatic fallback to `sensor.roborock_q_revo_current_room` patrol.
 */

export const MM_TO_FT = 1 / 304.8;

// Living room left partition wall inner face: x = -5.1417 (solid between z = 0.69 and z = 4.33)
export const DOCK_POSE = Object.freeze({
  floorIndex: 1,
  x: -4.55,
  z: 2.65,
  rotY: Math.PI / 2, // facing +X into the living room
});

export const DOCK_BOT_POSE = Object.freeze({
  floorIndex: 1,
  x: -4.02,
  z: 2.65,
  rotY: Math.PI / 2,
});

export const ROBOROCK_ENTITIES = Object.freeze({
  vacuum: "vacuum.roborock_q_revo",
  cleaningBinary: "binary_sensor.roborock_q_revo_cleaning",
  status: "sensor.roborock_q_revo_status",
  selectedMap: "select.roborock_q_revo_selected_map",
  currentRoom: "sensor.roborock_q_revo_current_room",
  downstairsMap: "image.roborock_q_revo_downstairs_custom",
  upstairsMap: "image.roborock_q_revo_upstairs_custom",
});

export const ROBOROCK_TRACKED_ENTITIES = Object.freeze(Object.values(ROBOROCK_ENTITIES));

const ACTIVE_VAC_STATES = new Set(["cleaning", "returning", "paused", "error"]);

const ACTIVE_STATUS_STATES = new Set([
  "starting",
  "charger_disconnected",
  "remote_control_active",
  "cleaning",
  "returning_home",
  "manual_mode",
  "paused",
  "spot_cleaning",
  "error",
  "docking",
  "going_to_target",
  "zoned_cleaning",
  "segment_cleaning",
  "going_to_wash_the_mop",
  "mapping",
  "patrol",
  "robot_status_mopping",
  "clean_mop_cleaning",
  "clean_mop_mopping",
  "segment_mopping",
  "segment_clean_mop_cleaning",
  "segment_clean_mop_mopping",
  "zoned_mopping",
  "zoned_clean_mop_cleaning",
  "zoned_clean_mop_mopping",
  "back_to_dock_washing_duster",
]);

const INACTIVE_STATUS_STATES = new Set([
  "charging",
  "charging_complete",
  "idle",
  "docked",
  "emptying_the_bin",
  "washing_the_mop",
  "air_drying_stopping",
  "unknown",
  "unavailable",
]);

const DOWNSTAIRS_ROOM_MAP = Object.freeze({
  "living room": "living_room",
  living_room: "living_room",
  kitchen: "kitchen",
  "dining room": "dining_room",
  dining_room: "dining_room",
  playroom: "playroom",
  entryway: "front_foyer",
  "front foyer": "front_foyer",
  front_foyer: "front_foyer",
  bathroom: "downstairs_bath",
  "downstairs bath": "downstairs_bath",
  downstairs_bath: "downstairs_bath",
  "side entryway": "mudroom",
  mudroom: "mudroom",
});

const UPSTAIRS_ROOM_MAP = Object.freeze({
  "master bedroom": "master_bedroom",
  master_bedroom: "master_bedroom",
  "maggie's room": "maggie_s_room",
  "maggies room": "maggie_s_room",
  maggie_s_room: "maggie_s_room",
  "max's room": "max_s_room",
  "maxs room": "max_s_room",
  max_s_room: "max_s_room",
  office: "office",
  bathroom: "upstairs_bath",
  "upstairs bath": "upstairs_bath",
  upstairs_bath: "upstairs_bath",
  hallway: "upstairs_hallway",
  "upstairs hallway": "upstairs_hallway",
  upstairs_hallway: "upstairs_hallway",
});

const FLOOR_CLAMPS = Object.freeze({
  1: { minX: -20.1, maxX: 22.3, minZ: -11.5, maxZ: 11.6 },
  2: { minX: -13.8, maxX: 13.4, minZ: -11.5, maxZ: 11.6 },
});

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Transform Roborock vacuum coordinates (mm) into 3D house coordinates (ft).
 */
export function vacuumToHouse3D(vx, vy, floorIndex = 1) {
  const bounds = FLOOR_CLAMPS[floorIndex] || FLOOR_CLAMPS[1];
  if (floorIndex === 2) {
    return {
      x: clamp(80.217 - vx * MM_TO_FT, bounds.minX, bounds.maxX),
      z: clamp(-82.2501 + vy * MM_TO_FT, bounds.minZ, bounds.maxZ),
    };
  }
  return {
    x: clamp(-5.3083 - (vy - 27425) * MM_TO_FT, bounds.minX, bounds.maxX),
    z: clamp(0.525 - (vx - 28550) * MM_TO_FT, bounds.minZ, bounds.maxZ),
  };
}

/**
 * Compute robot Y-rotation (local +Z = front) from vacuum heading vector (dvx, dvy).
 */
export function vacuumHeadingToRotY(dvx, dvy, floorIndex = 1) {
  let dx3d, dz3d;
  if (floorIndex === 2) {
    dx3d = -dvx * MM_TO_FT;
    dz3d = dvy * MM_TO_FT;
  } else {
    dx3d = -dvy * MM_TO_FT;
    dz3d = -dvx * MM_TO_FT;
  }
  if (Math.hypot(dx3d, dz3d) < 1e-6) return null;
  return Math.atan2(dx3d, dz3d);
}

/**
 * Build a map-pixel (mx, my) -> vacuum (vx, vy) function from 3-point calibration_points.
 */
function buildMapToVacuum(calibrationPoints) {
  if (!Array.isArray(calibrationPoints) || calibrationPoints.length < 3) return null;
  const [p0, p1, p2] = calibrationPoints;
  if (!p0?.map || !p0?.vacuum || !p1?.map || !p1?.vacuum || !p2?.map || !p2?.vacuum) {
    return null;
  }
  const dmx1 = p1.map.x - p0.map.x;
  const dmy1 = p1.map.y - p0.map.y;
  const dmx2 = p2.map.x - p0.map.x;
  const dmy2 = p2.map.y - p0.map.y;
  const dvx1 = p1.vacuum.x - p0.vacuum.x;
  const dvy1 = p1.vacuum.y - p0.vacuum.y;
  const dvx2 = p2.vacuum.x - p0.vacuum.x;
  const dvy2 = p2.vacuum.y - p0.vacuum.y;
  const det = dmx1 * dmy2 - dmx2 * dmy1;
  if (Math.abs(det) < 1e-9) return null;

  return (mx, my) => {
    const dx = mx - p0.map.x;
    const dy = my - p0.map.y;
    const u = (dx * dmy2 - dmx2 * dy) / det;
    const v = (dmx1 * dy - dx * dmy1) / det;
    return {
      vx: p0.vacuum.x + u * dvx1 + v * dvx2,
      vy: p0.vacuum.y + u * dvy1 + v * dvy2,
    };
  };
}

/**
 * Detect the Roborock robot marker (opaque pure-white disc + gray LIDAR turret)
 * in raw RGBA ImageData and convert to 3D house coordinates + heading.
 *
 * Pure function so it can be unit-tested in Node without a browser DOM.
 */
export function detectRobotInImageData(imageData, calibrationPoints, floorIndex = 1) {
  if (!imageData || !imageData.data || !imageData.width || !imageData.height) return null;
  const mapToVac = buildMapToVacuum(calibrationPoints);
  if (!mapToVac) return null;

  const { data, width, height } = imageData;
  const step = 2;

  let wCount = 0;
  let wSumX = 0;
  let wSumY = 0;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y += step) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x += step) {
      const i = rowOff + x * 4;
      if (data[i + 3] === 255 && data[i] >= 250 && data[i + 1] >= 250 && data[i + 2] >= 250) {
        wCount++;
        wSumX += x;
        wSumY += y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // At stride 2, the ~1526px white robot disc yields ~380px (allow generous margin for scaling)
  if (wCount < 60 || wCount > 3000) return null;
  if (maxX - minX > 100 || maxY - minY > 100) return null;

  const mx = wSumX / wCount;
  const my = wSumY / wCount;

  // Locate gray LIDAR turret (127, 127, 127, 255) within ±38px of disc center
  const win = 38;
  const xStart = Math.max(0, Math.floor(mx - win));
  const xEnd = Math.min(width - 1, Math.ceil(mx + win));
  const yStart = Math.max(0, Math.floor(my - win));
  const yEnd = Math.min(height - 1, Math.ceil(my + win));

  let gCount = 0;
  let gSumX = 0;
  let gSumY = 0;

  for (let y = yStart; y <= yEnd; y++) {
    const rowOff = y * width * 4;
    for (let x = xStart; x <= xEnd; x++) {
      const i = rowOff + x * 4;
      if (
        data[i + 3] === 255 &&
        Math.abs(data[i] - 127) <= 6 &&
        Math.abs(data[i + 1] - 127) <= 6 &&
        Math.abs(data[i + 2] - 127) <= 6
      ) {
        gCount++;
        gSumX += x;
        gSumY += y;
      }
    }
  }

  const vac = mapToVac(mx, my);
  const pos3d = vacuumToHouse3D(vac.vx, vac.vy, floorIndex);

  let rotY = null;
  if (gCount >= 6) {
    const gx = gSumX / gCount;
    const gy = gSumY / gCount;
    const gVac = mapToVac(gx, gy);
    rotY = vacuumHeadingToRotY(gVac.vx - vac.vx, gVac.vy - vac.vy, floorIndex);
  }

  return {
    x: pos3d.x,
    z: pos3d.z,
    rotY,
    vx: vac.vx,
    vy: vac.vy,
    mapX: mx,
    mapY: my,
    whitePixels: wCount,
    lidarPixels: gCount,
  };
}

/**
 * Resolve room-name string from `sensor.roborock_q_revo_current_room` to a 3D floor centroid.
 */
export function resolveRoomFallback(roomName, floorIndex, roomCentroids) {
  const key = String(roomName || "").trim().toLowerCase();
  const map = floorIndex === 2 ? UPSTAIRS_ROOM_MAP : DOWNSTAIRS_ROOM_MAP;
  let areaId = map[key] || null;
  if (!areaId && key && key !== "unknown") {
    const normalized = key.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    areaId = map[normalized] || normalized;
  }
  const centroidMap = roomCentroids.get(floorIndex);
  if (areaId && centroidMap?.has(areaId)) {
    const c = centroidMap.get(areaId);
    return { area_id: areaId, x: c[0], z: c[1] };
  }
  if (floorIndex === 2) {
    return { area_id: "upstairs_hallway", x: -1.9, z: 0.0 };
  }
  return { area_id: "living_room", x: 3.5, z: 3.8 };
}

export class RoborockTracker {
  constructor(houseData, onPoseUpdated = null) {
    this.onPoseUpdated = typeof onPoseUpdated === "function" ? onPoseUpdated : null;
    this._roomCentroids = new Map();
    for (const fl of houseData?.floors || []) {
      const m = new Map();
      for (const sp of fl.spaces || []) {
        if (sp.isCloset || !sp.centroid) continue;
        if (!m.has(sp.area_id)) {
          m.set(sp.area_id, sp.centroid);
        }
      }
      this._roomCentroids.set(fl.index, m);
    }

    this._cachedPose = { 1: null, 2: null };
    this._lastMapSig = { 1: "", 2: "" };
    this._lastFetchAt = 0;
    this._reqSeq = 0;
    this._canvas = null;
    this._ctx = null;
  }

  _isActive(states) {
    const vacState = String(states[ROBOROCK_ENTITIES.vacuum]?.state || "").toLowerCase();
    const cleanBin = String(states[ROBOROCK_ENTITIES.cleaningBinary]?.state || "").toLowerCase();
    const status = String(states[ROBOROCK_ENTITIES.status]?.state || "").toLowerCase();

    if (ACTIVE_VAC_STATES.has(vacState)) return true;
    if (cleanBin === "on") return true;
    if (ACTIVE_STATUS_STATES.has(status) && !INACTIVE_STATUS_STATES.has(status)) return true;
    return false;
  }

  _resolveFloor(states) {
    const sel = String(states[ROBOROCK_ENTITIES.selectedMap]?.state || "").toLowerCase();
    return sel.includes("upstairs") ? 2 : 1;
  }

  update(hass) {
    const states = hass?.states || {};
    const vacState = String(states[ROBOROCK_ENTITIES.vacuum]?.state || "docked").toLowerCase();
    const status = String(states[ROBOROCK_ENTITIES.status]?.state || "").toLowerCase();
    const active = this._isActive(states);

    if (!active) {
      return {
        active: false,
        status: vacState,
        detailStatus: status,
        floorIndex: DOCK_BOT_POSE.floorIndex,
        x: DOCK_BOT_POSE.x,
        z: DOCK_BOT_POSE.z,
        rotY: DOCK_BOT_POSE.rotY,
        patrol: false,
        source: "dock",
      };
    }

    const floorIndex = this._resolveFloor(states);
    const mapEntityId =
      floorIndex === 2 ? ROBOROCK_ENTITIES.upstairsMap : ROBOROCK_ENTITIES.downstairsMap;
    const mapEntity = states[mapEntityId];
    const entityPicture = mapEntity?.attributes?.entity_picture || "";
    const calibrationPoints = mapEntity?.attributes?.calibration_points || null;
    const mapSig = `${mapEntity?.state || ""}|${entityPicture}`;

    if (
      typeof window !== "undefined" &&
      typeof fetch === "function" &&
      entityPicture &&
      calibrationPoints &&
      mapSig !== this._lastMapSig[floorIndex]
    ) {
      const now = Date.now();
      if (now - this._lastFetchAt >= 2000) {
        this._lastFetchAt = now;
        this._lastMapSig[floorIndex] = mapSig;
        this._fetchAndParseMap(entityPicture, calibrationPoints, floorIndex);
      }
    }

    const exact = this._cachedPose[floorIndex];
    if (exact) {
      return {
        active: true,
        status: vacState,
        detailStatus: status,
        floorIndex,
        x: exact.x,
        z: exact.z,
        rotY: exact.rotY,
        patrol: false,
        source: "map",
      };
    }

    const roomName = states[ROBOROCK_ENTITIES.currentRoom]?.state || "";
    const fb = resolveRoomFallback(roomName, floorIndex, this._roomCentroids);
    return {
      active: true,
      status: vacState,
      detailStatus: status,
      floorIndex,
      x: fb.x,
      z: fb.z,
      rotY: null,
      patrol: true,
      patrolRadius: 1.3,
      area_id: fb.area_id,
      source: "room",
    };
  }

  async _fetchAndParseMap(url, calibrationPoints, floorIndex) {
    const seq = ++this._reqSeq;
    try {
      const resp = await fetch(url, { credentials: "same-origin" });
      if (!resp.ok || seq !== this._reqSeq) return;
      const blob = await resp.blob();
      if (seq !== this._reqSeq) return;

      let source = null;
      let width = 0;
      let height = 0;
      if (typeof createImageBitmap === "function") {
        source = await createImageBitmap(blob);
        width = source.width;
        height = source.height;
      } else {
        const objUrl = URL.createObjectURL(blob);
        try {
          const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = objUrl;
          });
          source = img;
          width = img.naturalWidth || img.width;
          height = img.naturalHeight || img.height;
        } finally {
          URL.revokeObjectURL(objUrl);
        }
      }

      if (seq !== this._reqSeq || !width || !height) {
        source?.close?.();
        return;
      }

      if (!this._canvas) {
        this._canvas = document.createElement("canvas");
        this._ctx = this._canvas.getContext("2d", { willReadFrequently: true });
      }
      if (!this._ctx) {
        source?.close?.();
        return;
      }

      if (this._canvas.width !== width || this._canvas.height !== height) {
        this._canvas.width = width;
        this._canvas.height = height;
      } else {
        this._ctx.clearRect(0, 0, width, height);
      }

      this._ctx.drawImage(source, 0, 0);
      source?.close?.();

      const imageData = this._ctx.getImageData(0, 0, width, height);
      const detected = detectRobotInImageData(imageData, calibrationPoints, floorIndex);
      if (seq !== this._reqSeq || !detected) return;

      this._cachedPose[floorIndex] = detected;
      if (this.onPoseUpdated) this.onPoseUpdated();
    } catch {
      // Silently keep room-level fallback on fetch/CORS/decode errors
    }
  }
}
