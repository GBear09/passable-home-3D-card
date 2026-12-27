import * as THREE from "three";

export const MAX_HEATMAP_SENSORS = 24;

export const HEATMAP_COLOR_STOPS = [
  { stop: 0.0, hex: "#1d63dc", rgb: [0.114, 0.388, 0.863], label: "Cool" },
  { stop: 0.25, hex: "#14b8c4", rgb: [0.078, 0.722, 0.769], label: "Chilly" },
  { stop: 0.5, hex: "#28c76f", rgb: [0.157, 0.78, 0.435], label: "Balanced" },
  { stop: 0.75, hex: "#f59e0b", rgb: [0.961, 0.62, 0.043], label: "Warm" },
  { stop: 1.0, hex: "#ef4444", rgb: [0.937, 0.267, 0.267], label: "Hot" },
];

export const DEFAULT_TEMP_SENSORS = [
  // Floor 0: Basement (floorY = -8.25, ceilingH = 7.42)
  {
    entity_id: "sensor.basement_temperature",
    label: "Bonus Room",
    type: "ecobee",
    floorIndex: 0,
    area_id: "basement_exercise_area",
    pos: [13.7, 5.0, -0.5],
    enabled: true,
  },

  // Floor 1: 1st Floor / Downstairs (floorY = 0.0, ceilingH = 8.25)
  {
    entity_id: "sensor.bathroom_temperature",
    label: "Downstairs Bath",
    type: "ecobee",
    floorIndex: 1,
    area_id: "downstairs_bath",
    pos: [-14.8, 5.0, -5.6],
    enabled: true,
  },
  {
    entity_id: "sensor.kitchen_sensor_temperature",
    label: "Kitchen (Hue)",
    type: "hue",
    floorIndex: 1,
    area_id: "kitchen",
    pos: [-13.7, 7.9, -11.3],
    enabled: true,
  },
  {
    entity_id: "sensor.kitchen_temperature",
    label: "Kitchen",
    type: "ecobee",
    floorIndex: 1,
    area_id: "kitchen",
    pos: [-6.8, 5.0, 0.15],
    enabled: true,
  },
  {
    entity_id: "sensor.entryway_sensor_temperature",
    label: "Front Foyer (Hue)",
    type: "hue",
    floorIndex: 1,
    area_id: "front_foyer",
    pos: [-5.9, 7.9, 11.6],
    enabled: true,
  },
  {
    entity_id: "sensor.downstairs_temperature",
    label: "Dining Room",
    type: "ecobee",
    floorIndex: 1,
    area_id: "dining_room",
    pos: [4.1, 5.0, 0.15],
    enabled: true,
  },
  {
    entity_id: "sensor.living_room_temperature",
    label: "Living Room",
    type: "ecobee",
    floorIndex: 1,
    area_id: "living_room",
    pos: [1.7, 5.0, 0.9],
    enabled: true,
  },
  {
    entity_id: "sensor.living_room_sensor_temperature",
    label: "Living Room (Hue)",
    type: "hue",
    floorIndex: 1,
    area_id: "living_room",
    pos: [13.4, 7.9, 11.6],
    enabled: true,
  },
  {
    entity_id: "sensor.playroom_temperature",
    label: "Playroom",
    type: "ecobee",
    floorIndex: 1,
    area_id: "playroom",
    pos: [14.6, 5.0, 2.6],
    enabled: true,
  },
  // Disabled by default until DPS310 temperature offset is calibrated in HA
  {
    entity_id: "sensor.radar_sensor_living_room_dps310_temperature",
    label: "Living Room (MSR-2)",
    type: "msr2",
    floorIndex: 1,
    area_id: "living_room",
    pos: [11.8, 3.2, 1.95],
    enabled: false,
  },

  // Floor 2: 2nd Floor / Upstairs (floorY = 9.0833, ceilingH = 7.75)
  {
    entity_id: "sensor.maxs_room_temperature",
    label: "Max's Room",
    type: "ecobee",
    floorIndex: 2,
    area_id: "max_s_room",
    pos: [-7.6, 4.8, 0.15],
    enabled: true,
  },
  {
    entity_id: "sensor.upstairs_temperature",
    label: "Upstairs Hallway",
    type: "ecobee",
    floorIndex: 2,
    area_id: "upstairs_hallway",
    pos: [-2.4, 5.0, 0.9],
    enabled: true,
  },
  {
    entity_id: "sensor.upstairs_hallway_sensor_temperature",
    label: "Upstairs Hallway (Hue)",
    type: "hue",
    floorIndex: 2,
    area_id: "upstairs_hallway",
    pos: [0.8, 7.4, 2.5],
    enabled: true,
  },
  {
    entity_id: "sensor.office_temperature",
    label: "Office",
    type: "ecobee",
    floorIndex: 2,
    area_id: "office",
    pos: [-3.7, 5.0, 4.3],
    enabled: true,
  },
  {
    entity_id: "sensor.master_bedroom_temperature",
    label: "Master Bedroom",
    type: "ecobee",
    floorIndex: 2,
    area_id: "master_bedroom",
    pos: [6.9, 5.0, 1.75],
    enabled: true,
  },
  {
    entity_id: "sensor.maggies_room_temperature",
    label: "Maggie's Room",
    type: "ecobee",
    floorIndex: 2,
    area_id: "maggie_s_room",
    pos: [12.9, 3.2, -1.2],
    enabled: true,
  },

  // Floor 3: Attic / 3rd Floor (floorY = 17.6667, ceilingH = 7.0, cutaway wallTop = 5.2)
  {
    entity_id: "sensor.madeleines_room_temperature",
    label: "Madeleine's Room",
    type: "ecobee",
    floorIndex: 3,
    area_id: "madeleine_s_room",
    pos: [3.1, 4.8, -2.1],
    enabled: true,
  },
];

export function evalThermalColor(tempF, minTemp, maxTemp, outColor = new THREE.Color()) {
  const span = Math.max(0.5, maxTemp - minTemp);
  const k = Math.max(0, Math.min(1, (Number(tempF) - minTemp) / span));
  const c0 = HEATMAP_COLOR_STOPS[0].rgb;
  const c1 = HEATMAP_COLOR_STOPS[1].rgb;
  const c2 = HEATMAP_COLOR_STOPS[2].rgb;
  const c3 = HEATMAP_COLOR_STOPS[3].rgb;
  const c4 = HEATMAP_COLOR_STOPS[4].rgb;

  let a, b, t;
  if (k < 0.25) {
    a = c0; b = c1; t = k * 4.0;
  } else if (k < 0.5) {
    a = c1; b = c2; t = (k - 0.25) * 4.0;
  } else if (k < 0.75) {
    a = c2; b = c3; t = (k - 0.5) * 4.0;
  } else {
    a = c3; b = c4; t = (k - 0.75) * 4.0;
  }
  outColor.setRGB(
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  );
  return outColor;
}

export function computeAdaptiveRange(temps, mode = "adaptive", fixedMin = 58, fixedMax = 80) {
  if (!temps || !temps.length) {
    return { min: fixedMin, max: fixedMax, rawMin: null, rawMax: null };
  }
  const rawMin = Math.min(...temps);
  const rawMax = Math.max(...temps);
  if (mode === "fixed") {
    return { min: fixedMin, max: fixedMax, rawMin, rawMax };
  }
  const span = Math.max(4.0, rawMax - rawMin);
  const mid = (rawMin + rawMax) * 0.5;
  return {
    min: mid - span * 0.5,
    max: mid + span * 0.5,
    rawMin,
    rawMax,
  };
}

export function createHeatmapUniforms() {
  return {
    uHeatmapStrength: { value: 0.0 },
    uSensorCount: { value: 0 },
    uSensorPos: {
      value: Array.from({ length: MAX_HEATMAP_SENSORS }, () => new THREE.Vector4()),
    },
    uSensorTemp: { value: new Float32Array(MAX_HEATMAP_SENSORS) },
    uTempMin: { value: 60.0 },
    uTempMax: { value: 72.0 },
  };
}

const BAYER_DITHER_GLSL = `
float passableBayer4(vec2 fragCoord) {
  int bx = int(mod(fragCoord.x, 4.0));
  int by = int(mod(fragCoord.y, 4.0));
  int bi = by * 4 + bx;
  if (bi == 0) return 0.0 / 16.0;
  if (bi == 1) return 8.0 / 16.0;
  if (bi == 2) return 2.0 / 16.0;
  if (bi == 3) return 10.0 / 16.0;
  if (bi == 4) return 12.0 / 16.0;
  if (bi == 5) return 4.0 / 16.0;
  if (bi == 6) return 14.0 / 16.0;
  if (bi == 7) return 6.0 / 16.0;
  if (bi == 8) return 3.0 / 16.0;
  if (bi == 9) return 11.0 / 16.0;
  if (bi == 10) return 1.0 / 16.0;
  if (bi == 11) return 9.0 / 16.0;
  if (bi == 12) return 15.0 / 16.0;
  if (bi == 13) return 7.0 / 16.0;
  if (bi == 14) return 13.0 / 16.0;
  return 5.0 / 16.0;
}
`;

export function patchMaterialWithFloorFade(material, floorUniforms) {
  if (!material || material.userData?.floorFadePatched || material.userData?.heatmapPatched) {
    return material;
  }
  if (!floorUniforms.uFloorFade) {
    floorUniforms.uFloorFade = { value: 1.0 };
  }
  material.userData = { ...(material.userData || {}), floorFadePatched: true };
  material.customProgramCacheKey = () => "passable-fade-v1";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFloorFade = floorUniforms.uFloorFade;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uFloorFade;
${BAYER_DITHER_GLSL}`
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
if (uFloorFade < 0.999) {
  if (uFloorFade <= 0.005) discard;
  if (uFloorFade <= passableBayer4(gl_FragCoord.xy) + 0.02) discard;
}`
      );
  };
  return material;
}

export function patchMaterialWithHeatmap(
  material,
  sharedUniforms,
  floorUniforms,
  surfaceConfig = {}
) {
  if (!material || material.userData?.heatmapPatched) return material;
  const enableFloorFade = surfaceConfig.enableFloorFade !== false;
  if (enableFloorFade && !floorUniforms.uFloorFade) {
    floorUniforms.uFloorFade = { value: 1.0 };
  }
  const albedoMix = surfaceConfig.albedoMix ?? 0.58;
  const emissiveGain = surfaceConfig.emissiveGain ?? 0.5;

  material.userData = {
    ...(material.userData || {}),
    heatmapPatched: true,
    floorFadePatched: enableFloorFade,
    _heatmapArgs: { sharedUniforms, floorUniforms, surfaceConfig },
  };
  material.customProgramCacheKey = () =>
    enableFloorFade ? "passable-heatmap-v2" : "passable-heatmap-nofade-v2";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHeatmapStrength = sharedUniforms.uHeatmapStrength;
    shader.uniforms.uSensorCount = sharedUniforms.uSensorCount;
    shader.uniforms.uSensorPos = sharedUniforms.uSensorPos;
    shader.uniforms.uSensorTemp = sharedUniforms.uSensorTemp;
    shader.uniforms.uTempMin = sharedUniforms.uTempMin;
    shader.uniforms.uTempMax = sharedUniforms.uTempMax;
    shader.uniforms.uFloorDeltaY = floorUniforms.uFloorDeltaY;
    shader.uniforms.uFloorIndex = floorUniforms.uFloorIndex;
    if (enableFloorFade) shader.uniforms.uFloorFade = floorUniforms.uFloorFade;
    shader.uniforms.uHeatmapAlbedoMix = { value: albedoMix };
    shader.uniforms.uHeatmapEmissiveGain = { value: emissiveGain };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uFloorDeltaY;
varying vec3 vHeatmapHousePos;`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
vec4 hmWorldPos = modelMatrix * vec4(transformed, 1.0);
vHeatmapHousePos = hmWorldPos.xyz + vec3(0.0, uFloorDeltaY, 0.0);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uHeatmapStrength;
uniform int uSensorCount;
uniform vec4 uSensorPos[${MAX_HEATMAP_SENSORS}];
uniform float uSensorTemp[${MAX_HEATMAP_SENSORS}];
uniform float uTempMin;
uniform float uTempMax;
uniform float uFloorIndex;
${enableFloorFade ? "uniform float uFloorFade;" : ""}
uniform float uHeatmapAlbedoMix;
uniform float uHeatmapEmissiveGain;
varying vec3 vHeatmapHousePos;
${enableFloorFade ? BAYER_DITHER_GLSL : ""}

vec3 hmThermalRamp(float t) {
  float k = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.114, 0.388, 0.863);
  vec3 c1 = vec3(0.078, 0.722, 0.769);
  vec3 c2 = vec3(0.157, 0.780, 0.435);
  vec3 c3 = vec3(0.961, 0.620, 0.043);
  vec3 c4 = vec3(0.937, 0.267, 0.267);
  if (k < 0.25) return mix(c0, c1, k * 4.0);
  if (k < 0.50) return mix(c1, c2, (k - 0.25) * 4.0);
  if (k < 0.75) return mix(c2, c3, (k - 0.50) * 4.0);
  return mix(c3, c4, (k - 0.75) * 4.0);
}

float hmSampleTemp(vec3 p) {
  float sumW = 0.0;
  float sumT = 0.0;
  for (int i = 0; i < ${MAX_HEATMAP_SENSORS}; i++) {
    if (i >= uSensorCount) break;
    vec4 sp = uSensorPos[i];
    vec3 d = p - sp.xyz;
    float dy = d.y * 0.85;
    float floorDiff = abs(uFloorIndex - sp.w);
    float slabPenalty = floorDiff > 0.25 ? (14.0 * floorDiff) : 0.0;
    float distSq = d.x * d.x + d.z * d.z + dy * dy + slabPenalty * slabPenalty + 2.25;
    float w = pow(distSq, -1.35);
    sumW += w;
    sumT += w * uSensorTemp[i];
  }
  return sumW > 0.0 ? (sumT / sumW) : 0.5 * (uTempMin + uTempMax);
}`
      );
    if (enableFloorFade) {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
if (uFloorFade < 0.999) {
  if (uFloorFade <= 0.005) discard;
  if (uFloorFade <= passableBayer4(gl_FragCoord.xy) + 0.02) discard;
}`
      );
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
vec3 hmCachedColor = vec3(0.0);
bool hmActive = (uHeatmapStrength > 0.001 && uSensorCount > 0);
if (hmActive) {
  float hmT = hmSampleTemp(vHeatmapHousePos);
  hmCachedColor = hmThermalRamp((hmT - uTempMin) / max(0.5, uTempMax - uTempMin));
  diffuseColor.rgb = mix(diffuseColor.rgb, hmCachedColor, uHeatmapStrength * uHeatmapAlbedoMix);
}`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
if (hmActive) {
  totalEmissiveRadiance += hmCachedColor * (uHeatmapStrength * uHeatmapEmissiveGain);
}`
      );
  };
  return material;
}
