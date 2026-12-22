import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cardRoot = path.resolve(__dirname, "..");
const workspaceRoot = path.resolve(cardRoot, "..", "..");

const INPUT_PATH = path.join(
  workspaceRoot,
  "house_capture",
  "floorplan",
  "Property Data",
  "PropertyData_0.json"
);
const OUTPUT_PATH = path.join(cardRoot, "src", "house-data.json");

const CENTER_X_IN = 270.0;
const CENTER_Y_IN = 215.0;

const toFtX = (inX) => Number(((inX - CENTER_X_IN) / 12).toFixed(4));
const toFtZ = (inY) => Number(((inY - CENTER_Y_IN) / 12).toFixed(4));
const toFt = (inVal) => Number((inVal / 12).toFixed(4));

const FLOOR_CONFIG = [
  {
    index: 0,
    id: "basement",
    label: "Basement",
    shortLabel: "B",
    floorY: -8.25,
    ceilingHeight: Number((89 / 12).toFixed(4)),
    slopedRoof: false,
    belowGround: true,
  },
  {
    index: 1,
    id: "downstairs",
    label: "1st Floor",
    shortLabel: "1st",
    floorY: 0.0,
    ceilingHeight: Number((99 / 12).toFixed(4)),
    slopedRoof: false,
    belowGround: false,
  },
  {
    index: 2,
    id: "upstairs",
    label: "2nd Floor",
    shortLabel: "2nd",
    floorY: Number(((99 + 10) / 12).toFixed(4)),
    ceilingHeight: Number((93 / 12).toFixed(4)),
    slopedRoof: false,
    belowGround: false,
  },
  {
    index: 3,
    id: "attic",
    label: "Attic (3rd)",
    shortLabel: "3rd",
    floorY: Number(((99 + 10 + 93 + 10) / 12).toFixed(4)),
    ceilingHeight: Number((84 / 12).toFixed(4)),
    slopedRoof: true,
    belowGround: false,
  },
];

function polygonCentroidIn(coords) {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of coords) {
    sx += x;
    sy += y;
  }
  const n = coords.length || 1;
  return [sx / n, sy / n];
}

function mapSpaceToArea(floorIdx, space) {
  const name = String(space.name || "").trim().toUpperCase();
  const [cx, cy] = polygonCentroidIn(space.boundaryPolygon?.coordinates || [[0, 0]]);

  if (floorIdx === 0) {
    if (name === "LAUNDRY") return { area_id: "laundry_room", name: "Laundry Room", isCloset: false };
    if (name === "BASEMENT") return { area_id: "basement_exercise_area", name: "Bonus Room", isCloset: false };
    if (name === "WORKSHOP") return { area_id: "workshop", name: "Workshop", isCloset: false };
    if (name === "STORAGE") return { area_id: "basement_storage", name: "Basement Storage", isCloset: false };
    return { area_id: "basement_exercise_area", name: space.name || "Basement", isCloset: false };
  }

  if (floorIdx === 1) {
    if (name === "FOYER") return { area_id: "front_foyer", name: "Front Foyer", isCloset: false };
    if (name === "DINING AREA") return { area_id: "dining_room", name: "Dining Room", isCloset: false };
    if (name === "LIVING ROOM") return { area_id: "living_room", name: "Living Room", isCloset: false };
    if (name === "ENTRY") return { area_id: "mudroom", name: "Mudroom", isCloset: false };
    if (name === "KITCHEN") return { area_id: "kitchen", name: "Kitchen", isCloset: false };
    if (name === "WC") return { area_id: "downstairs_bath", name: "Downstairs Bath", isCloset: false };
    if (name === "PLAYROOM") return { area_id: "playroom", name: "Playroom", isCloset: false };
    if (name === "UNDEFINED") return { area_id: "front_foyer", name: "Coat Closet", isCloset: true };
    return { area_id: "front_foyer", name: space.name || "Room", isCloset: false };
  }

  if (floorIdx === 2) {
    if (name === "PRIMARY BEDROOM") return { area_id: "master_bedroom", name: "Master Bedroom", isCloset: false };
    if (name === "OFFICE") return { area_id: "office", name: "Office", isCloset: false };
    if (name === "HALL") return { area_id: "upstairs_hallway", name: "Upstairs Hallway", isCloset: false };
    if (name === "BATH") return { area_id: "upstairs_bath", name: "Upstairs Bath", isCloset: false };
    if (name === "BEDROOM") {
      if (cx < 250) return { area_id: "max_s_room", name: "Max's Room", isCloset: false };
      return { area_id: "maggie_s_room", name: "Maggie's Room", isCloset: false };
    }
    if (name === "UNDEFINED") {
      if (cy > 250 && cx >= 230 && cx <= 270) {
        return { area_id: "master_bedroom", name: "Primary Closet", isCloset: true };
      }
      if (cx > 290) {
        return { area_id: "maggie_s_room", name: "Maggie's Closet", isCloset: true };
      }
      return { area_id: "upstairs_hallway", name: "Hall Closet", isCloset: true };
    }
    return { area_id: "upstairs_hallway", name: space.name || "Hall", isCloset: false };
  }

  if (floorIdx === 3) {
    if (name === "BEDROOM") return { area_id: "madeleine_s_room", name: "Madeleine's Room", isCloset: false };
    if (name === "ROOM") return { area_id: "madeleine_s_room", name: "Attic Closet", isCloset: true };
    return { area_id: "madeleine_s_room", name: space.name || "Attic", isCloset: false };
  }

  return { area_id: "unknown", name: space.name || "Room", isCloset: false };
}

function normalizeWallQuad(polyCoords, isExternal) {
  if (!polyCoords || polyCoords.length < 4) return null;
  // Convert to feet first
  const pts = polyCoords.slice(0, 4).map(([x, y]) => [toFtX(x), toFtZ(y)]);
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  const e01 = dist(pts[0], pts[1]);
  const e12 = dist(pts[1], pts[2]);
  const e23 = dist(pts[2], pts[3]);
  const e30 = dist(pts[3], pts[0]);

  let sA, sB, thickness;
  if (e01 + e23 >= e12 + e30) {
    // 0-1 and 2-3 are the long sides; midlines are avg(0,3) -> avg(1,2)
    sA = [(pts[0][0] + pts[3][0]) / 2, (pts[0][1] + pts[3][1]) / 2];
    sB = [(pts[1][0] + pts[2][0]) / 2, (pts[1][1] + pts[2][1]) / 2];
    thickness = (e12 + e30) / 2;
  } else {
    sA = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
    sB = [(pts[3][0] + pts[2][0]) / 2, (pts[3][1] + pts[2][1]) / 2];
    thickness = (e01 + e23) / 2;
  }

  const length = dist(sA, sB);
  if (length < 0.05) return null;

  const angle = Math.atan2(sB[1] - sA[1], sB[0] - sA[0]);

  // Estimate outward normal for external walls using edge orientation vs floor center
  return {
    start: [Number(sA[0].toFixed(4)), Number(sA[1].toFixed(4))],
    end: [Number(sB[0].toFixed(4)), Number(sB[1].toFixed(4))],
    thickness: Number(Math.max(0.25, Math.min(0.85, thickness)).toFixed(4)),
    length: Number(length.toFixed(4)),
    angle: Number(angle.toFixed(6)),
    isExternal,
    openings: [],
  };
}

function projectPointOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return { t: 0, dist: Math.hypot(px - ax, pz - az) };
  const t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  const projX = ax + t * dx;
  const projZ = az + t * dz;
  return { t, dist: Math.hypot(px - projX, pz - projZ) };
}

function matchSensorToWindow(floorIdx, winCoordsIn) {
  const midX = (winCoordsIn[0][0] + winCoordsIn[1][0]) / 2;
  const midY = (winCoordsIn[0][1] + winCoordsIn[1][1]) / 2;
  const near = (tx, ty, tol = 22) => Math.hypot(midX - tx, midY - ty) <= tol;

  if (floorIdx === 1) {
    if (near(161.2, 73.2)) return "binary_sensor.kitchen_window_sink_open";
    if (near(352.25, 73.2)) return "binary_sensor.dining_room_window_left_open";
    if (near(518.9, 357.9)) return "binary_sensor.playroom_window_front_right_open";
  }
  if (floorIdx === 2) {
    if (near(262.3, 73.2)) return "binary_sensor.bathroom_window_open";
    if (near(435.4, 151.0)) return "binary_sensor.maggie_s_window_side_yard";
    if (near(99.9, 152.0)) return "binary_sensor.max_s_window_driveway_open";
    if (near(370.55, 357.9)) return "binary_sensor.master_bed_window_front_right_open";
  }
  return null;
}

function matchDoorBindings(floorIdx, doorCoordsIn, isEntry) {
  const midX = (doorCoordsIn[0][0] + doorCoordsIn[1][0]) / 2;
  const midY = (doorCoordsIn[0][1] + doorCoordsIn[1][1]) / 2;
  const near = (tx, ty, tol = 26) => Math.hypot(midX - tx, midY - ty) <= tol;

  if (floorIdx === 1 && isEntry) {
    if (near(175.85, 357.9)) {
      return {
        label: "Front Door",
        lock: "lock.front_door",
        contact: "binary_sensor.front_door_open",
      };
    }
    if (near(53.85, 233.9)) {
      return {
        label: "Mudroom Door",
        lock: "lock.mudroom_door",
        contact: "binary_sensor.mudroom_door_open",
      };
    }
  }
  return null;
}

function deduplicateOpenings(rawOpenings) {
  const kept = [];
  for (const op of rawOpenings) {
    const mx = (op.start[0] + op.end[0]) / 2;
    const mz = (op.start[1] + op.end[1]) / 2;
    const dup = kept.find((k) => {
      if (k.kind !== op.kind) return false;
      const kmx = (k.start[0] + k.end[0]) / 2;
      const kmz = (k.start[1] + k.end[1]) / 2;
      return Math.hypot(mx - kmx, mz - kmz) < 0.75;
    });
    if (dup) {
      // Preserve richest metadata
      if (!dup.sensor && op.sensor) dup.sensor = op.sensor;
      if (!dup.lock && op.lock) dup.lock = op.lock;
      if (!dup.contact && op.contact) dup.contact = op.contact;
      if (!dup.label && op.label) dup.label = op.label;
      if (!dup.entry && op.entry) dup.entry = op.entry;
    } else {
      kept.push({ ...op });
    }
  }
  return kept;
}

function buildHouseData() {
  const raw = JSON.parse(fs.readFileSync(INPUT_PATH, "utf-8"));
  const floors = raw.floors.map((floor, floorIdx) => {
    const cfg = FLOOR_CONFIG[floorIdx];
    const spaces = [];
    const rawOpenings = [];

    for (const sp of floor.spaces || []) {
      const mapped = mapSpaceToArea(floorIdx, sp);
      const polyIn = sp.boundaryPolygon?.coordinates || [];
      const polyFt = polyIn.map(([x, y]) => [toFtX(x), toFtZ(y)]);
      const [cxIn, cyIn] = polygonCentroidIn(polyIn);
      const centroid = [toFtX(cxIn), toFtZ(cyIn)];

      const fixedFurniture = (sp.fixedFurniture || [])
        .filter((f) => f.class && f.class !== "Misc")
        .map((f) => ({
          class: f.class,
          polygon: (f.boundingPolygon?.coordinates || []).map(([x, y]) => [toFtX(x), toFtZ(y)]),
        }));

      const fixedStructures = (sp.fixedStructures || []).map((s) => ({
        class: s.class,
        polygon: (s.boundingPolygon?.coordinates || []).map(([x, y]) => [toFtX(x), toFtZ(y)]),
      }));

      spaces.push({
        id: sp.id,
        area_id: mapped.area_id,
        name: mapped.name,
        rawName: sp.name,
        spaceType: sp.spaceType,
        isCloset: mapped.isCloset,
        polygon: polyFt,
        centroid,
        areaSqFt: Number(((sp.grossArea || 0) * 1.0).toFixed(1)),
        fixedFurniture,
        fixedStructures,
      });

      for (const d of sp.doors || []) {
        const coordsIn = d.location?.coordinates;
        if (!coordsIn || coordsIn.length < 2) continue;
        const p1 = [toFtX(coordsIn[0][0]), toFtZ(coordsIn[0][1])];
        const p2 = [toFtX(coordsIn[1][0]), toFtZ(coordsIn[1][1])];
        const width = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        const bindings = matchDoorBindings(floorIdx, coordsIn, Boolean(d.entry));
        rawOpenings.push({
          kind: "door",
          start: p1,
          end: p2,
          width: Number(width.toFixed(4)),
          entry: Boolean(d.entry),
          operationType: d.operationType || "Swing",
          area_id: mapped.area_id,
          label: bindings?.label || null,
          lock: bindings?.lock || null,
          contact: bindings?.contact || null,
          sensor: null,
        });
      }

      for (const w of sp.windows || []) {
        const coordsIn = w.location?.coordinates;
        if (!coordsIn || coordsIn.length < 2) continue;
        const p1 = [toFtX(coordsIn[0][0]), toFtZ(coordsIn[0][1])];
        const p2 = [toFtX(coordsIn[1][0]), toFtZ(coordsIn[1][1])];
        const width = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
        const sensor = matchSensorToWindow(floorIdx, coordsIn);
        rawOpenings.push({
          kind: "window",
          start: p1,
          end: p2,
          width: Number(width.toFixed(4)),
          direction: w.direction ?? 0,
          compassHeading: w.compassHeading ?? 0,
          area_id: mapped.area_id,
          sensor,
        });
      }
    }

    const openings = deduplicateOpenings(rawOpenings);

    const extWalls = (floor.walls?.external || [])
      .map((w) => normalizeWallQuad(w.boundingPolygon?.coordinates, true))
      .filter(Boolean);
    const intWalls = (floor.walls?.internal || [])
      .map((w) => normalizeWallQuad(w.boundingPolygon?.coordinates, false))
      .filter(Boolean);
    const allWalls = [...extWalls, ...intWalls];

    // Tag mudroom exterior walls so the 3D builder can apply taupe clapboard siding
    if (floorIdx === 1) {
      for (const w of extWalls) {
        const mx = (w.start[0] + w.end[0]) / 2;
        const mz = (w.start[1] + w.end[1]) / 2;
        // Only the Mudroom (ENTRY, z: -4.53..+1.58) gets taupe clapboard siding; Downstairs Bath behind it is brick
        if (mx < -14.3 && mz > -4.75 && mz < 2.5) {
          w.materialTag = "mudroom_siding";
        }
      }
    }

    // Attach each opening to its closest matching wall segment
    for (const op of openings) {
      const mx = (op.start[0] + op.end[0]) / 2;
      const mz = (op.start[1] + op.end[1]) / 2;
      const opAngle = Math.atan2(op.end[1] - op.start[1], op.end[0] - op.start[0]);

      let bestWall = null;
      let bestScore = Infinity;

      for (const w of allWalls) {
        // Check angular alignment (parallel within ~18 deg)
        let dAng = Math.abs(Math.sin(opAngle - w.angle));
        if (dAng > 0.35) continue;

        const proj = projectPointOnSegment(mx, mz, w.start[0], w.start[1], w.end[0], w.end[1]);
        if (proj.t < -0.08 || proj.t > 1.08) continue;
        if (proj.dist > 0.75) continue;

        // Prefer external walls for windows & entry doors
        const typePenalty =
          (op.kind === "window" || op.entry) && !w.isExternal ? 0.5 : 0;
        const score = proj.dist + typePenalty;
        if (score < bestScore) {
          bestScore = score;
          bestWall = w;
        }
      }

      if (bestWall) {
        const p1 = projectPointOnSegment(
          op.start[0],
          op.start[1],
          bestWall.start[0],
          bestWall.start[1],
          bestWall.end[0],
          bestWall.end[1]
        );
        const p2 = projectPointOnSegment(
          op.end[0],
          op.end[1],
          bestWall.start[0],
          bestWall.start[1],
          bestWall.end[0],
          bestWall.end[1]
        );
        const dStart = Math.max(0.05, Math.min(p1.t, p2.t) * bestWall.length);
        const dEnd = Math.min(bestWall.length - 0.05, Math.max(p1.t, p2.t) * bestWall.length);
        if (dEnd - dStart > 0.25) {
          bestWall.openings.push({
            kind: op.kind,
            dStart: Number(dStart.toFixed(4)),
            dEnd: Number(dEnd.toFixed(4)),
            width: Number((dEnd - dStart).toFixed(4)),
            entry: op.entry || false,
            operationType: op.operationType || null,
            area_id: op.area_id,
            sensor: op.sensor || null,
            lock: op.lock || null,
            contact: op.contact || null,
            label: op.label || null,
          });
        }
      }
    }

    // Sort openings along each wall
    for (const w of allWalls) {
      w.openings.sort((a, b) => a.dStart - b.dStart);
    }

    // Align Floor 1 Mudroom bump-out flush with the brick Downstairs Bath wall (x = -20.66)
    if (cfg.index === 1) {
      const flushExtX = -20.66;
      const flushIntX = -20.41;
      for (const w of extWalls) {
        if (w.start[0] < flushExtX) w.start[0] = flushExtX;
        if (w.end[0] < flushExtX) w.end[0] = flushExtX;
        w.length = Number(Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]).toFixed(4));
        w.angle = Number(Math.atan2(w.end[1] - w.start[1], w.end[0] - w.start[0]).toFixed(6));
      }
      for (let i = extWalls.length - 1; i >= 0; i--) {
        if (extWalls[i].length < 0.15) extWalls.splice(i, 1);
      }
      for (const sp of spaces) {
        if (sp.area_id === "mudroom" && Array.isArray(sp.polygon)) {
          let sx = 0, sz = 0;
          for (const pt of sp.polygon) {
            if (pt[0] < flushIntX) pt[0] = flushIntX;
            sx += pt[0];
            sz += pt[1];
          }
          if (sp.polygon.length) {
            sp.centroid = [
              Number((sx / sp.polygon.length).toFixed(4)),
              Number((sz / sp.polygon.length).toFixed(4)),
            ];
          }
          // Remove stale CoatCloset fixed box that sat outside the aligned -20.66 wall
          // (we render the real interior coat rack & shoe bench inside mudroom in furniture-builder.js)
          if (Array.isArray(sp.fixedFurniture)) {
            sp.fixedFurniture = sp.fixedFurniture
              .filter((f) => !(f.class || "").includes("Closet"))
              .map((f) => ({
                ...f,
                polygon: (f.polygon || []).map((pt) => [
                  pt[0] < flushIntX ? flushIntX : pt[0],
                  pt[1],
                ]),
              }));
          }
        }
      }
    }

    // Compute overall bounds of floor in feet
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const w of extWalls) {
      minX = Math.min(minX, w.start[0], w.end[0]);
      maxX = Math.max(maxX, w.start[0], w.end[0]);
      minZ = Math.min(minZ, w.start[1], w.end[1]);
      maxZ = Math.max(maxZ, w.start[1], w.end[1]);
    }

    return {
      ...cfg,
      bounds: {
        minX: Number(minX.toFixed(4)),
        maxX: Number(maxX.toFixed(4)),
        minZ: Number(minZ.toFixed(4)),
        maxZ: Number(maxZ.toFixed(4)),
      },
      spaces,
      walls: {
        external: extWalls,
        internal: intWalls,
      },
    };
  });

  const houseData = {
    meta: {
      address: "",
      compassHeading: raw.compassHeading ?? 161,
      unit: "ft",
      centerInches: [CENTER_X_IN, CENTER_Y_IN],
      totalLivingAreaAboveGround: raw.totalLivingAreaAboveGround || 1777,
      totalNonLivingAreaBelowGround: raw.totalNonLivingAreaBelowGround || 759,
      generatedAt: new Date().toISOString(),
    },
    floors,
    defaultBindings: {
      sun: "sun.sun",
      climate: [
        {
          entity_id: "climate.downstairs",
          area_id: "dining_room",
          label: "Downstairs HVAC",
          floorIndex: 1,
        },
        {
          entity_id: "climate.upstairs",
          area_id: "upstairs_hallway",
          label: "Upstairs HVAC",
          floorIndex: 2,
        },
      ],
      rooms: {
        basement_exercise_area: {
          lights: [
            "light.basement_exercise_area_main_lights",
            "light.basement_stairs_main_lights",
          ],
          temperature: "sensor.basement_temperature",
          motion: "binary_sensor.basement_motion",
        },
        laundry_room: {
          lights: [],
          temperature: null,
          motion: null,
        },
        workshop: {
          lights: ["light.workshop_main_lights"],
          temperature: null,
          motion: null,
        },
        basement_storage: {
          lights: ["light.basement_storage_room_lights"],
          temperature: null,
          motion: null,
        },
        front_foyer: {
          lights: ["light.front_foyer_pendants", "light.main_stairs_main_lights"],
          temperature: "sensor.entryway_sensor_temperature",
          motion: "binary_sensor.entryway_sensor_motion",
          locks: ["lock.front_door"],
          contacts: ["binary_sensor.front_door_open"],
        },
        mudroom: {
          lights: [],
          temperature: null,
          motion: null,
          locks: ["lock.mudroom_door"],
          contacts: ["binary_sensor.mudroom_door_open"],
        },
        downstairs_bath: {
          lights: [],
          temperature: "sensor.bathroom_temperature",
          motion: "binary_sensor.bathroom_motion",
        },
        kitchen: {
          lights: ["light.kitchen_main_lights", "light.kitchen_island_pendants"],
          temperature: "sensor.kitchen_temperature",
          motion: "binary_sensor.kitchen_motion",
          windows: ["binary_sensor.kitchen_window_sink_open"],
        },
        dining_room: {
          lights: ["light.dining_room_chandelier", "light.buffet_lamp"],
          temperature: "sensor.downstairs_temperature",
          motion: "binary_sensor.downstairs_motion",
          windows: ["binary_sensor.dining_room_window_left_open"],
        },
        living_room: {
          lights: ["light.hue_color_lamp_1", "light.table_lamp"],
          temperature: "sensor.living_room_temperature",
          motion: "binary_sensor.living_room_confirmed_motion",
        },
        playroom: {
          lights: [],
          temperature: "sensor.playroom_temperature",
          motion: "binary_sensor.playroom_motion",
          windows: ["binary_sensor.playroom_window_front_right_open"],
        },
        master_bedroom: {
          lights: ["light.master_bedroom_main_lights", "light.lamp"],
          temperature: "sensor.master_bedroom_temperature",
          motion: "binary_sensor.master_bedroom_motion",
          windows: ["binary_sensor.master_bed_window_front_right_open"],
        },
        maggie_s_room: {
          lights: [
            "light.bedroom_1_main_lights",
            "light.bookshelf_lamp",
            "light.maggie_s_closet_lights",
          ],
          temperature: "sensor.maggies_room_temperature",
          motion: "binary_sensor.maggies_room_motion",
          windows: ["binary_sensor.maggie_s_window_side_yard"],
        },
        max_s_room: {
          lights: ["light.bedroom_2_main_lights", "light.bookshelf_lamp_2"],
          temperature: "sensor.maxs_room_temperature",
          motion: "binary_sensor.maxs_room_motion",
          windows: ["binary_sensor.max_s_window_driveway_open"],
        },
        office: {
          lights: ["light.office_main_lights"],
          temperature: "sensor.office_temperature",
          motion: "binary_sensor.office_motion",
        },
        upstairs_bath: {
          lights: [],
          temperature: null,
          motion: null,
          windows: ["binary_sensor.bathroom_window_open"],
        },
        upstairs_hallway: {
          lights: ["light.upstairs_hallway_main_lights"],
          temperature: "sensor.upstairs_temperature",
          motion: "binary_sensor.upstairs_motion",
          contacts: ["binary_sensor.upstairs_hallway_door_contact"],
        },
        madeleine_s_room: {
          lights: [
            "light.bedroom_3_main_lights",
            "light.bedroom_3_stairs",
            "light.hue_color_lamp_2",
          ],
          temperature: "sensor.madeleines_room_temperature",
          motion: "binary_sensor.motion_sensor_madeleine_s_room_occupancy",
        },
      },
      exteriorLights: [
        { entity_id: "light.front_porch", label: "Front Porch", kind: "porch" },
        { entity_id: "light.light_string_left_side", label: "Left Eave Lights", kind: "eave_left" },
        { entity_id: "light.light_string_right_side", label: "Right Eave Lights", kind: "eave_right" },
        { entity_id: "light.driveway_floodlight", label: "Driveway Floodlight", kind: "driveway_flood" },
        { entity_id: "light.back_deck_deck_lights", label: "Back Deck Lights", kind: "deck" },
        { entity_id: "light.backyard_switch_string_lights", label: "Backyard String Lights", kind: "backyard_string" },
        { entity_id: "light.backyard_floodlight", label: "Backyard Floodlight", kind: "backyard_flood" },
        { entity_id: "light.outdoor_shower_string_lights", label: "Outdoor Shower Lights", kind: "shower_string" },
      ],
      cameras: [
        { entity_id: "camera.front_porch", label: "Front Porch", pos: [-7.2, 6.9, 13.8] },
        { entity_id: "camera.driveway", label: "Driveway", pos: [-14.8, 8.2, 11.9] },
        { entity_id: "camera.backyard", label: "Backyard", pos: [14.3, 8.6, -12.3] },
      ],
    },
  };

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(houseData, null, 2), "utf-8");

  console.log(`Generated ${OUTPUT_PATH}`);
  for (const f of floors) {
    const extCount = f.walls.external.length;
    const intCount = f.walls.internal.length;
    const opCount = [...f.walls.external, ...f.walls.internal].reduce(
      (s, w) => s + w.openings.length,
      0
    );
    console.log(
      `  Floor ${f.index} (${f.label}): y=${f.floorY}ft, h=${f.ceilingHeight}ft, spaces=${f.spaces.length}, extWalls=${extCount}, intWalls=${intCount}, matchedOpenings=${opCount}`
    );
  }
}

buildHouseData();
