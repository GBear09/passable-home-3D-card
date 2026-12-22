import * as THREE from "three";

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

function addRug(parent, w, d, x, z, color = 0xcfc9bf) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, 0.035, d),
    mkMat(color, 0.96, 0.0)
  );
  m.position.set(x, 0.04, z);
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/**
 * Wall-mounted TV oriented so local +Z (screen front) points in world
 * direction (sin(rotY), 0, cos(rotY)).
 */
function addTV(parent, w, h, x, y, z, rotY, palette, registerDevice, entityId, label, popupKey = null) {
  const tg = new THREE.Group();
  tg.position.set(x, y, z);
  tg.rotation.y = rotY;

  const bezel = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.12), palette.darkSteel);
  bezel.position.set(0, 0, -0.05);
  bezel.receiveShadow = true;
  tg.add(bezel);

  const screenMat = palette.tvScreen.clone();
  const screen = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), screenMat);
  screen.position.set(0, 0, 0.06);
  tg.add(screen);

  parent.add(tg);
  if (registerDevice && entityId) {
    registerDevice(screen, entityId, label, "media_player", screenMat, popupKey);
    registerDevice(bezel, entityId, label, "media_player", null, popupKey);
  }
  return tg;
}

/**
 * Shared reusable material palette for furniture & smart devices (lightweight, zero shadow casters).
 */
export function createFurniturePalette(textures) {
  return {
    graySofa: mkMat(0x8d8983, 0.88),
    blueSofa: mkMat(0x3a5f82, 0.86),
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
    butcher: new THREE.MeshStandardMaterial({
      map: textures.butcherBlock,
      roughness: 0.55,
    }),
    granite: new THREE.MeshStandardMaterial({
      map: textures.darkGranite,
      roughness: 0.28,
      metalness: 0.12,
    }),
    whitePorcelain: mkMat(0xf7f7f5, 0.2, 0.05),
    greyDresser: mkMat(0x6d6c69, 0.68),
    crateWhite: mkMat(0xe8e8e6, 0.45, 0.2),
    roborockWhite: mkMat(0xf2f2ef, 0.3, 0.15),
  };
}

/**
 * Build recognizable, low-poly furniture & smart home devices for a room space.
 * Returns a THREE.Group positioned in floor-local coordinates (y = 0 at floor surface).
 */
export function buildRoomFurniture(space, floor, palette, registerDevice = null, registerLamp = null) {
  if (!space || space.isCloset) return null;
  const b = getBounds(space.polygon);
  const id = space.area_id;
  const g = new THREE.Group();
  g.name = `furniture_${id}`;

  const addLampShade = (rTop, rBot, h, x, y, z, entityId) => {
    const shadeMat = palette.lampShade.clone();
    shadeMat.emissiveIntensity = 0;
    const shade = addCyl(g, rTop, rBot, h, x, y, z, shadeMat, 12);
    if (registerLamp && entityId) {
      registerLamp(entityId, shadeMat, [x, y, z]);
    }
    return shade;
  };

  // ── 1ST FLOOR ──────────────────────────────────────────────────────────────
  if (floor.index === 1 && id === "kitchen") {
    // 3 stools tucked along the butcher-block kitchen island
    for (let i = -1; i <= 1; i++) {
      const sx = -8.75 + i * 1.6;
      const sz = -2.85;
      addCyl(g, 0.1, 0.14, 2.0, sx, 1.0, sz, palette.darkSteel, 6);
      addBox(g, 0.9, 0.12, 0.9, sx, 2.04, sz, palette.warmWood);
    }
    // TouchKio Wall Panel glowing screen on front wall near foyer doorway
    addBox(g, 1.5, 1.05, 0.1, -6.2, 4.6, 0.18, palette.darkSteel);
    addBox(g, 1.36, 0.9, 0.12, -6.2, 4.6, 0.2, palette.panelGlow);
    return g;
  }

  if (floor.index === 1 && id === "dining_room") {
    // Round dark pedestal dining table + 5 beige chairs
    addCyl(g, 0.35, 0.95, 2.35, 8.2, 1.2, -5.8, palette.darkWood, 12);
    addCyl(g, 2.55, 2.55, 0.18, 8.2, 2.45, -5.8, palette.darkWood, 18);
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.3;
      const cx = 8.2 + Math.cos(ang) * 3.15;
      const cz = -5.8 + Math.sin(ang) * 3.15;
      addBox(g, 1.25, 0.22, 1.25, cx, 1.48, cz, palette.creamFabric, -ang);
      addBox(g, 0.2, 1.85, 1.2, cx + Math.cos(ang) * 0.55, 2.25, cz + Math.sin(ang) * 0.55, palette.creamFabric, -ang);
    }
    // 3e: Dark wood buffet/credenza along right-front wall (clear of deck door at z = -7.3..-4.7!)
    addBox(g, 1.65, 2.85, 4.1, 12.75, 1.44, -2.15, palette.darkWood);
    addCyl(g, 0.22, 0.32, 0.85, 12.75, 3.28, -0.8, palette.chrome, 10);
    addLampShade(0.45, 0.65, 0.72, 12.75, 3.95, -0.8, "light.buffet_lamp");
    // White dog crate in back-left corner
    addBox(g, 3.4, 2.25, 2.15, 3.9, 1.15, -10.55, palette.crateWhite);
    // Ecobee Downstairs Thermostat on wall near Living Room archway
    addBox(g, 0.45, 0.45, 0.14, 2.75, 4.75, 0.08, palette.darkSteel);
    const thermoMat = palette.panelGlow.clone();
    const thermoScreen = addBox(g, 0.35, 0.35, 0.16, 2.75, 4.75, 0.09, thermoMat);
    if (registerDevice) {
      registerDevice(thermoScreen, "climate.downstairs", "Downstairs Thermostat", "climate", thermoMat, "thermostat_downstairs");
    }
    return g;
  }

  if (floor.index === 1 && id === "living_room") {
    addRug(g, 11.5, 8.2, 6.2, 6.2, 0xcac3b7);
    // 3d: Gray L-shaped sectional sofa along front window & LEFT side (opening toward back-right TV!)
    addBox(g, 8.4, 1.45, 3.0, 6.6, 0.74, 9.8, palette.graySofa);
    addBox(g, 8.4, 1.65, 0.7, 6.6, 1.95, 11.05, palette.graySofa);
    addBox(g, 3.0, 1.45, 5.6, 3.8, 0.74, 6.2, palette.graySofa);
    addBox(g, 0.7, 1.65, 5.6, 2.55, 1.95, 6.2, palette.graySofa);
    // Dark leather square ottoman centered inside the L
    addBox(g, 3.1, 1.25, 2.8, 6.8, 0.64, 6.4, palette.leatherDark);
    // Wood console table tucked behind left arm + glowing Living Room lamp
    addBox(g, 1.3, 2.35, 4.4, 1.55, 1.2, 6.4, palette.walnut);
    addCyl(g, 0.25, 0.38, 0.9, 1.55, 2.8, 8.0, palette.chrome, 10);
    addLampShade(0.52, 0.72, 0.75, 1.55, 3.55, 8.0, "light.table_lamp");
    // 3a: Corner wall-mounted Living Room TV facing (-X, +Z) directly toward L-sectional!
    addTV(
      g, 3.6, 2.15, 11.8, 5.0, 1.95, -Math.PI * 0.25,
      palette, registerDevice, "media_player.living_room_tv_2", "Living Room TV", "tv_living_room"
    );
    // White Roborock Q Revo dock left of fireplace with status LED ring
    const dock = addBox(g, 1.2, 1.75, 1.2, -3.7, 0.9, 1.65, palette.roborockWhite);
    const bot = addCyl(g, 0.52, 0.52, 0.28, -3.7, 0.16, 2.45, palette.roborockWhite, 12);
    const ringMat = mkMat(0x22c55e, 0.3, 0.1, {
      emissive: new THREE.Color(0x22c55e),
      emissiveIntensity: 0.45,
    });
    const ring = addCyl(g, 0.32, 0.32, 0.06, -3.7, 0.31, 2.45, ringMat, 12);
    if (registerDevice) {
      registerDevice(bot, "vacuum.roborock_q_revo", "Roborock Q Revo", "vacuum", ringMat, "roborock");
      registerDevice(dock, "vacuum.roborock_q_revo", "Roborock Q Revo", "vacuum", null, "roborock");
      registerDevice(ring, "vacuum.roborock_q_revo", "Roborock Q Revo", "vacuum", null, "roborock");
    }
    return g;
  }

  if (floor.index === 1 && id === "playroom") {
    addRug(g, 6.4, 8.4, 18.6, 5.6, 0x9aa4ac);
    // Wooden train table
    addBox(g, 3.4, 1.4, 2.4, 19.6, 0.72, 0.4, palette.warmWood);
    // White play kitchen
    addBox(g, 1.3, 2.9, 2.6, 21.6, 1.47, 4.2, palette.whiteWood);
    return g;
  }

  if (floor.index === 1 && id === "mudroom") {
    // Dark wood coat rack & shoe bench against left/back wall (flush at x = -20.41)
    addBox(g, 1.4, 1.6, 4.2, -19.65, 0.82, -2.5, palette.darkWood);
    addBox(g, 0.3, 2.2, 4.2, -20.2, 4.1, -2.5, palette.darkWood);
    return g;
  }

  // ── 2ND FLOOR ──────────────────────────────────────────────────────────────
  if (floor.index === 2 && id === "master_bedroom") {
    addRug(g, 8.8, 7.6, 7.6, 5.6, 0xbab4ab);
    // 3c: Slate-indigo accent wall panel on BACK wall behind headboard
    addBox(g, 11.2, 7.2, 0.14, 7.9, 3.65, 1.68, palette.slateBlue);
    // 3c: Tufted gray king bed (headboard against BACK wall, foot facing FRONT +Z!)
    addBox(g, 6.1, 1.6, 6.4, 7.6, 0.82, 5.2, palette.sageBedding);
    addBox(g, 6.2, 3.6, 0.45, 7.6, 1.85, 2.0, palette.graySofa);
    // Nightstands flanking headboard along back wall + Master lamp
    addBox(g, 1.5, 1.8, 1.5, 3.6, 0.92, 2.5, palette.greyDresser);
    addBox(g, 1.5, 1.8, 1.5, 11.6, 0.92, 2.5, palette.greyDresser);
    addLampShade(0.25, 0.36, 0.72, 11.6, 2.2, 2.5, "light.lamp");
    // 3c: Dark gray wood dresser in FRONT-LEFT corner (where lamp used to be)
    addBox(g, 2.4, 3.6, 1.7, 1.4, 1.82, 10.6, palette.greyDresser);
    // 3b: Master Bedroom TV in FRONT-RIGHT corner facing back-left (-X, -Z) toward bed!
    addTV(
      g, 2.8, 1.65, 12.1, 5.0, 10.4, -Math.PI * 0.75,
      palette, registerDevice, "media_player.master_bedroom_tv", "Master Bedroom TV", "tv_master"
    );
    return g;
  }

  if (floor.index === 2 && id === "upstairs_hallway") {
    // Ecobee Upstairs Thermostat on hallway wall
    addBox(g, 0.45, 0.45, 0.14, -2.5, 4.75, 0.45, palette.darkSteel);
    const upThermoMat = palette.panelGlow.clone();
    const upThermoScreen = addBox(g, 0.35, 0.35, 0.16, -2.5, 4.75, 0.46, upThermoMat);
    if (registerDevice) {
      registerDevice(upThermoScreen, "climate.upstairs", "Upstairs Thermostat", "climate", upThermoMat, "thermostat_upstairs");
    }
    return g;
  }

  if (floor.index === 2 && id === "maggie_s_room") {
    addRug(g, 7.2, 7.2, 8.2, -5.8, 0xc0c2c4);
    // White loft/captains bed along left wall
    addBox(g, 3.4, 2.8, 6.4, 4.4, 1.42, -7.8, palette.whiteWood);
    addBox(g, 3.1, 0.35, 6.0, 4.4, 2.95, -7.8, palette.creamFabric);
    // Pink Lego table in back-right corner
    addBox(g, 2.8, 1.65, 2.0, 11.7, 0.85, -10.5, palette.pinkTable);
    // White bookshelf + lamp under right window
    addBox(g, 1.4, 2.5, 4.6, 12.9, 1.27, -5.6, palette.whiteWood);
    addLampShade(0.28, 0.36, 0.8, 12.9, 2.92, -6.9, "light.bookshelf_lamp");
    return g;
  }

  if (floor.index === 2 && id === "max_s_room") {
    // White full bed in back-right corner
    addBox(g, 4.6, 1.7, 6.2, -6.8, 0.87, -8.5, palette.navyBedding);
    addBox(g, 4.8, 3.4, 0.35, -6.8, 1.75, -11.55, palette.whiteWood);
    addBox(g, 4.8, 2.3, 0.3, -6.8, 1.18, -5.4, palette.whiteWood);
    // White dresser between windows
    addBox(g, 3.2, 3.1, 1.7, -11.8, 1.57, -10.5, palette.whiteWood);
    // Gray glider armchair near left wall
    addBox(g, 2.5, 2.0, 2.5, -12.2, 1.02, -3.5, palette.graySofa);
    // White bookshelf + lamp near doorway
    addBox(g, 2.8, 2.5, 1.1, -9.8, 1.27, -1.2, palette.whiteWood);
    addLampShade(0.22, 0.3, 0.65, -9.1, 2.85, -1.2, "light.bookshelf_lamp_2");
    return g;
  }

  if (floor.index === 2 && id === "office") {
    addRug(g, 4.8, 5.2, -6.6, 7.6, 0x9b8d82);
    // Walnut-top white-base desk along right wall + Office TV/monitor + cream swivel chair
    addBox(g, 2.2, 2.45, 5.6, -4.1, 1.24, 7.8, palette.walnut);
    addBox(g, 1.4, 2.35, 1.6, -4.1, 1.2, 5.8, palette.whiteWood);
    addTV(
      g, 3.4, 2.0, -3.5, 3.65, 7.8, -Math.PI / 2,
      palette, registerDevice, "media_player.office_tv_2", "Office TV", "tv_office"
    );
    addCyl(g, 0.95, 0.8, 1.65, -6.2, 0.85, 7.8, palette.creamFabric, 10);
    // Window bench under front windows
    addBox(g, 4.8, 1.65, 1.8, -6.8, 0.84, 10.9, palette.walnut);
    // Pipe bookshelf on left wall
    addBox(g, 1.1, 5.6, 2.6, -10.2, 2.82, 6.2, palette.darkWood);
    return g;
  }

  // ── 3RD FLOOR (ATTIC) ──────────────────────────────────────────────────────
  if (floor.index === 3 && id === "madeleine_s_room") {
    // Exposed brick chimney column near center (capped cleanly for attic cutaway)
    addBox(g, 2.3, 5.1, 2.0, -1.3, 2.55, -1.0, palette.walnut);
    // 3h: Coral-red trundle bed rotated 90° CW (headboard against RIGHT gable wall, trundle extending BACK -Z!)
    addBox(g, 0.4, 2.6, 3.5, 13.45, 1.32, 1.0, palette.coralBed);
    addBox(g, 6.2, 1.65, 3.4, 10.35, 0.84, 1.0, palette.coralBed);
    addBox(g, 5.8, 0.3, 3.1, 10.35, 1.82, 1.0, palette.creamFabric);
    addBox(g, 5.4, 0.85, 3.0, 10.35, 0.44, -2.1, palette.coralBed);
    // 3i: White vanity desk & stool aligned parallel to 45° slanted closet wall [3.98, -3.40] -> [1.02, -0.45]
    addBox(g, 3.2, 2.65, 1.6, 3.10, 1.34, -1.32, palette.whiteWood, Math.PI * 0.25);
    addBox(g, 1.1, 1.45, 1.1, 4.12, 0.74, -0.30, palette.creamFabric, Math.PI * 0.25);
    // Accent Hue lamp on vanity desk wired to light.hue_color_lamp_2
    addCyl(g, 0.16, 0.22, 0.5, 3.1, 2.88, -1.32, palette.chrome, 10);
    addLampShade(0.28, 0.42, 0.55, 3.1, 3.35, -1.32, "light.hue_color_lamp_2");
    // White dresser near left/back
    addBox(g, 2.8, 2.8, 1.5, -10.2, 1.42, -1.8, palette.whiteWood);
    return g;
  }

  // ── BASEMENT ───────────────────────────────────────────────────────────────
  if (floor.index === 0 && id === "basement_exercise_area") {
    // 3f: Blue sofa on inner/left side facing +X toward walkout French doors & TV!
    addBox(g, 2.8, 1.55, 6.4, 5.4, 0.8, -4.4, palette.blueSofa);
    addBox(g, 0.65, 1.6, 6.4, 4.2, 1.95, -4.4, palette.blueSofa);
    // 3g: Dark wood credenza/dresser & Sony BRAVIA TV on RIGHT wall between French doors & Storage door!
    addBox(g, 1.5, 2.4, 4.2, 12.9, 1.22, -2.05, palette.darkWood);
    addTV(
      g, 3.8, 2.2, 13.55, 4.55, -2.05, -Math.PI / 2,
      palette, registerDevice, "media_player.living_room_bravia_xr_55x90j", "Basement Sony TV", "tv_basement"
    );
    // Peloton bike along back wall clear of French doors
    addBox(g, 1.4, 3.4, 3.6, 7.5, 1.72, -10.2, palette.darkSteel);
    addBox(g, 1.3, 0.85, 0.14, 7.5, 4.0, -11.2, palette.tvScreen);
    // Keyboard in alcove
    addBox(g, 3.6, 2.3, 1.1, 6.8, 1.17, 1.4, palette.darkSteel);
    // White SPAN Smart Panel mounted on front-left wall near basement stairs!
    const spanBody = addBox(g, 1.45, 3.5, 0.3, -7.8, 4.6, 11.55, palette.spanWhite);
    const spanMat = palette.panelGlow.clone();
    const spanLed = addBox(g, 0.9, 0.12, 0.32, -7.8, 5.2, 11.57, spanMat);
    if (registerDevice) {
      registerDevice(spanBody, "sensor.span_panel_current_power", "SPAN Smart Panel", "power", spanMat, "span_panel");
      registerDevice(spanLed, "sensor.span_panel_current_power", "SPAN Smart Panel", "power", null, "span_panel");
    }
    return g;
  }

  if (floor.index === 0 && id === "workshop") {
    // Red rolling tool chest
    addBox(g, 3.6, 4.0, 1.6, -2.0, 2.02, -5.2, palette.redMetal);
    // Wood workbench
    addBox(g, 5.8, 2.8, 2.6, -7.5, 1.42, -9.2, palette.warmWood);
    return g;
  }

  if (floor.index === 0 && id === "basement_storage") {
    // Wood shelving racks along right wall (tucked cleanly inside bounds)
    addBox(g, 1.6, 5.4, 7.6, 21.4, 2.72, 4.4, palette.warmWood);
    addBox(g, 1.6, 5.4, 3.6, 17.6, 2.72, 8.2, palette.warmWood);
    return g;
  }

  void b;
  return null;
}
