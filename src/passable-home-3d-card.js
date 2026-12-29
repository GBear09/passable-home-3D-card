/**
 * Passable Home 3D Card
 * Version: 2.0.15
 *
 * Interactive Material 3 Expressive Three.js 3D Home Assistant Lovelace card
 * generated from CubiCasa floor plan geometry (PropertyData_0.json) and wired
 * to real Home Assistant areas, lights, locks, windows, climate, media,
 * vehicles, weather, solar, and cameras.
 */

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import houseData from "./house-data.json";
import interiorOverrides from "./interior-overrides.json";
import { HouseScene, HOUSE_MEDIA_ANCHORS } from "./scene-builder.js";
import { formatMinutes12h } from "./vehicles-and-env.js";

const CARD_VERSION = "2.0.15";

const LitElement = Object.getPrototypeOf(
  customElements.get("ha-panel-lovelace") ||
    customElements.get("hui-entities-card") ||
    customElements.get("hui-masonry-view") ||
    customElements.get("hc-main")
);
const html = LitElement.prototype.html;
const css = LitElement.prototype.css;

console.info(
  `%c PASSABLE-HOME-3D-CARD %c v${CARD_VERSION} IS LOADED `,
  "color: white; background: #0284c7; font-weight: bold; padding: 2px 6px; border-radius: 4px 0 0 4px;",
  "color: #0284c7; background: #e0f2fe; font-weight: bold; padding: 2px 6px; border-radius: 0 4px 4px 0;"
);

const VIEW_OPTIONS = [
  { id: "exterior", label: "Exterior", short: "Ext", icon: "mdi:home" },
  { id: "attic", label: "Attic", short: "3rd", icon: "mdi:home-roof" },
  { id: "upstairs", label: "2nd Floor", short: "2nd", icon: "mdi:numeric-2-box-outline" },
  { id: "downstairs", label: "1st Floor", short: "1st", icon: "mdi:numeric-1-box-outline" },
  { id: "basement", label: "Basement", short: "B", icon: "mdi:stairs-down" },
  { id: "dollhouse", label: "Exploded", short: "All", icon: "mdi:layers-triple-outline" },
];

function _fireMoreInfo(el, entityId) {
  if (!entityId) return;
  el.dispatchEvent(
    new CustomEvent("hass-more-info", {
      detail: { entityId },
      bubbles: true,
      composed: true,
    })
  );
}

function _prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

class PassableHome3DCard extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      _config: { state: true },
      _activeView: { state: true },
      _showLabels: { state: true },
      _heatmap: { state: true },
      _heatmapScale: { state: true },
      _showHeatmapPins: { state: true },
      _heatmapInfo: { state: true },
      _lightingMode: { state: true },
      _selectedRoom: { state: true },
      _customPopup: { state: true },
      _isMobile: { state: true },
      _projectedLabels: { state: true },
      _floatingMedia: { state: true },
      _showSunPanel: { state: true },
      _previewMinutes: { state: true },
      _sunInfo: { state: true },
      _webglError: { state: true },
    };
  }

  constructor() {
    super();
    this._config = {
      title: "",
      default_view: "exterior",
      height: 540,
      quality: "auto",
      render_scale: 1.0,
      bottom_offset: 0,
      show_labels: true,
      show_heatmap: false,
      heatmap_scale: "adaptive",
      show_heatmap_pins: true,
      include_msr2: false,
      heatmap_sensors: null,
      lighting_mode: "auto",
      enable_shadows: true,
      season: "auto",
      show_compass: true,
      show_sun_arc: true,
      show_floating_media: true,
      show_vehicles: true,
      show_camera_fov: true,
      show_weather: true,
      kiosk_idle_seconds: 0,
      popups: null,
    };
    this._activeView = "exterior";
    this._showLabels = true;
    this._heatmap = false;
    this._heatmapScale = "adaptive";
    this._showHeatmapPins = true;
    this._heatmapInfo = null;
    this._lightingMode = "auto";
    this._selectedRoom = null;
    this._customPopup = null;
    this._popupCardEl = null;
    this._sheetTouch = null;
    this._sheetCloseTimer = null;
    this._isMobile =
      typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia("(max-width: 768px)").matches
        : false;
    this._mobileMq = null;
    this._onMobileMqChange = (e) => {
      this._isMobile = Boolean(e.matches);
    };
    this._projectedLabels = [];
    this._floatingMedia = [];
    this._showSunPanel = false;
    this._previewMinutes = null;
    this._sunInfo = null;
    this._zoomedAreaId = null;
    this._webglError = null;

    this._renderer = null;
    this._scene = null;
    this._camera = null;
    this._controls = null;
    this._house = null;
    this._raycaster = new THREE.Raycaster();
    this._pointer = new THREE.Vector2();
    this._downPos = { x: 0, y: 0 };
    this._rafId = null;
    this._animTimer = null;
    this._isInteracting = false;
    this._pointerActive = false;
    this._settleTimer = null;
    this._activeDpr = 0;
    this._skyBgCache = null;
    this._skyBgMood = "";
    this._camAnim = null;
    this._resizeObserver = null;
    this._needsRender = false;
    this._isRenderingFrame = false;
    this._labelCache = new Map();
    this._mediaCache = new Map();
    this._labelsPendingDom = false;
    this._mediaPendingDom = false;
    this._lastLabelStateSig = "";
    this._lastMediaStateSig = "";
    this._projVec = new THREE.Vector3();
    this._tmpFwd = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._compassDialEl = null;
    this._lastW = 0;
    this._lastH = 0;
    this._lastFrameNow = 0;
    this._lastInteractionAt = performance.now();
    this._lastStateChangeAt = performance.now();
    this._kioskTimer = null;
    this._northSnapToggle = false;
    this._lastHassSig = "";
    this._trackedEntityIds = null;
    this._lastShadowEnvKey = "";
  }

  static getStubConfig() {
    return {
      type: "custom:passable-home-3d-card",
      title: "My Home 3D",
      default_view: "exterior",
      height: 540,
      show_labels: true,
      show_heatmap: false,
      lighting_mode: "auto",
      enable_shadows: true,
    };
  }

  static getConfigElement() {
    return document.createElement("passable-home-3d-card-editor");
  }

  getGridOptions() {
    return {
      columns: 12,
      min_columns: 6,
      rows: 7,
      min_rows: 5,
    };
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    const rawHeight = config.height;
    const height =
      rawHeight === "fill" || rawHeight === "auto"
        ? rawHeight
        : Math.max(320, Number(rawHeight || 540));
    const quality = config.quality || "auto";
    const rawScale = Number(config.render_scale);
    const renderScale = Number.isFinite(rawScale)
      ? Math.max(0.4, Math.min(1.0, rawScale))
      : quality === "low"
      ? 0.68
      : 1.0;
    const rawBottomOffset = Number(config.bottom_offset);
    const bottomOffset = Number.isFinite(rawBottomOffset) ? Math.max(0, rawBottomOffset) : 0;

    const rawKiosk = Number(config.kiosk_idle_seconds);
    const kioskIdleSeconds = Number.isFinite(rawKiosk)
      ? Math.max(0, rawKiosk)
      : quality === "low"
      ? 90
      : 0;

    this._config = {
      title: config.title || "",
      default_view: config.default_view || "exterior",
      height,
      quality,
      render_scale: renderScale,
      bottom_offset: bottomOffset,
      animate_lights:
        config.animate_lights !== undefined
          ? Boolean(config.animate_lights)
          : quality !== "low",
      string_light_colors: config.string_light_colors || null,
      show_labels: config.show_labels !== false,
      show_heatmap: Boolean(config.show_heatmap),
      heatmap_scale: config.heatmap_scale === "fixed" ? "fixed" : "adaptive",
      show_heatmap_pins: config.show_heatmap_pins !== false,
      include_msr2: Boolean(config.include_msr2),
      heatmap_sensors: Array.isArray(config.heatmap_sensors) ? config.heatmap_sensors : null,
      lighting_mode: config.lighting_mode || "auto",
      enable_shadows: config.enable_shadows !== false,
      season: config.season || "auto",
      show_compass: config.show_compass !== false,
      show_sun_arc: config.show_sun_arc !== false,
      show_floating_media: config.show_floating_media !== false,
      show_vehicles: config.show_vehicles !== false,
      show_camera_fov: config.show_camera_fov !== false,
      show_weather: config.show_weather !== false,
      kiosk_idle_seconds: kioskIdleSeconds,
      popups: config.popups || null,
    };
    this._activeView = this._config.default_view;
    this._showLabels = this._config.show_labels;
    this._heatmap = this._config.show_heatmap;
    this._heatmapScale = this._config.heatmap_scale;
    this._showHeatmapPins = this._config.show_heatmap_pins;
    this._lightingMode = this._config.lighting_mode;

    if (this._house) {
      this._house.setLightingMode(this._lightingMode);
      this._house.setHeatmapMode(this._heatmap);
      this._house.setHeatmapScale(this._heatmapScale);
      this._house.setShowHeatmapPins(this._showHeatmapPins);
      this._house.setSeason(this._config.season);
      this._house.setEnvToggles({
        showCompass: this._config.show_compass,
        showSunArc: this._config.show_sun_arc,
        showVehicles: this._config.show_vehicles,
        showCameraFov: this._config.show_camera_fov,
        showWeather: this._config.show_weather,
      });
      this._switchView(this._activeView, false);
      this._syncHass(true);
    }
  }

  connectedCallback() {
    super.connectedCallback();
    if (typeof window !== "undefined" && window.matchMedia) {
      this._mobileMq = window.matchMedia("(max-width: 768px)");
      this._isMobile = this._mobileMq.matches;
      this._mobileMq.addEventListener?.("change", this._onMobileMqChange);
    }
    if (this._renderer) {
      this._requestRender();
    } else if (this.hasUpdated) {
      // Lovelace caches & re-attaches card elements when switching views; firstUpdated() does not re-fire.
      this.updateComplete.then(() => {
        if (this.isConnected && !this._renderer) {
          this._initThree();
        }
      });
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._mobileMq) {
      this._mobileMq.removeEventListener?.("change", this._onMobileMqChange);
      this._mobileMq = null;
    }
    this._closeMobileDialog();
    if (this._sheetCloseTimer) {
      clearTimeout(this._sheetCloseTimer);
      this._sheetCloseTimer = null;
    }
    this._stopLoop();
    this._destroyPopupCard();
    this._selectedRoom = null;
    this._customPopup = null;
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._house) {
      this._house.dispose();
      this._house = null;
    }
    if (this._controls) {
      this._controls.dispose();
      this._controls = null;
    }
    if (this._renderer) {
      this._renderer.dispose();
      this._renderer = null;
    }
    this._lastW = 0;
    this._lastH = 0;
    this._lastHassSig = "";
    this._lastShadowEnvKey = "";
    this._labelsPendingDom = false;
    this._mediaPendingDom = false;
    this._labelCache.clear();
    this._mediaCache.clear();
    this._compassDialEl = null;
    this._lastLabelStateSig = "";
    this._lastMediaStateSig = "";
    if (this._kioskTimer) {
      clearInterval(this._kioskTimer);
      this._kioskTimer = null;
    }
    if (this._settleTimer) {
      clearTimeout(this._settleTimer);
      this._settleTimer = null;
    }
    this._isInteracting = false;
    this._pointerActive = false;
    this._activeDpr = 0;
    if (this._skyBgCache) {
      Object.values(this._skyBgCache).forEach((t) => t?.dispose?.());
      this._skyBgCache = null;
    }
    this._skyBgMood = "";
    const container = this.renderRoot?.querySelector(".canvas-stage");
    if (container) container.innerHTML = "";
  }

  firstUpdated() {
    this._initThree();
  }

  updated(changed) {
    if (changed.has("hass")) {
      if (this._house) this._syncHass();
      if (this._popupCardEl) this._popupCardEl.hass = this.hass;
    }
    if (changed.has("_projectedLabels") || changed.has("_showLabels")) {
      this._labelsPendingDom = false;
      this._rebuildLabelCache();
      if (this._showLabels && this._projectedLabels.length > 0) {
        this._projectLabelPositions();
      }
    }
    if (changed.has("_floatingMedia") || changed.has("_activeView")) {
      this._mediaPendingDom = false;
      this._rebuildMediaCache();
      if (this._config.show_floating_media && this._floatingMedia.length > 0) {
        this._projectMediaPositions();
      }
    }
    if (
      changed.has("_isMobile") ||
      changed.has("_selectedRoom") ||
      changed.has("_customPopup")
    ) {
      const hasPopup = Boolean(this._selectedRoom || this._customPopup);
      if (this._isMobile && hasPopup) {
        this._openMobileDialog();
      } else {
        this._closeMobileDialog();
      }
      // If switching mobile<->desktop while a custom popup is open, re-mount card into new host
      if (changed.has("_isMobile") && this._customPopup && this._popupCardEl) {
        const host = this.renderRoot?.querySelector(".popup-card-host");
        if (host && this._popupCardEl.parentNode !== host) {
          host.innerHTML = "";
          host.appendChild(this._popupCardEl);
        }
      }
    }
  }

  _applyLowSkyBackground(isNight, isDusk) {
    if (this._config.quality !== "low" || !this._scene) return;
    const mood = isNight ? "night" : isDusk ? "dusk" : "day";
    if (this._skyBgMood === mood && this._scene.background) return;
    this._skyBgMood = mood;
    if (!this._skyBgCache) {
      const makeGrad = (c0, c1, c2) => {
        const cv = document.createElement("canvas");
        cv.width = 1;
        cv.height = 64;
        const ctx = cv.getContext("2d");
        const grad = ctx.createLinearGradient(0, 0, 0, 64);
        grad.addColorStop(0, c0);
        grad.addColorStop(0.58, c1);
        grad.addColorStop(1, c2);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 1, 64);
        const tex = new THREE.CanvasTexture(cv);
        if ("SRGBColorSpace" in THREE) tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        return tex;
      };
      this._skyBgCache = {
        day: makeGrad("#cfe5ff", "#e6f0fa", "#d5e2d0"),
        dusk: makeGrad("#314169", "#8b6a7a", "#e3a27a"),
        night: makeGrad("#0c1426", "#162238", "#1a2433"),
      };
    }
    this._scene.background = this._skyBgCache[mood];
  }

  _setInteracting(active) {
    if (this._config.quality !== "low" || !this._renderer) return;
    if (active) {
      if (this._settleTimer) {
        clearTimeout(this._settleTimer);
        this._settleTimer = null;
      }
      if (!this._isInteracting) {
        this._isInteracting = true;
        if (this._lastW >= 10 && this._lastH >= 10) {
          this._applyPixelRatio(this._lastW, this._lastH);
          this._renderer.setSize(this._lastW, this._lastH, false);
        }
      }
    } else if (this._isInteracting && !this._pointerActive && !this._settleTimer) {
      this._settleTimer = setTimeout(() => {
        this._settleTimer = null;
        if (this._pointerActive || !this._renderer) return;
        this._isInteracting = false;
        if (this._lastW >= 10 && this._lastH >= 10) {
          this._applyPixelRatio(this._lastW, this._lastH);
          this._renderer.setSize(this._lastW, this._lastH, false);
        }
        this._requestRender();
      }, 160);
    }
  }

  _applyPixelRatio(w, h) {
    if (!this._renderer) return;
    const dpr = window.devicePixelRatio || 1;
    const isLow = this._config.quality === "low";
    const scale = this._config.render_scale || (isLow ? 0.68 : 1.0);
    let targetDpr;
    if (isLow) {
      const dragScale = Math.max(0.35, Math.min(0.45, scale * 0.62));
      targetDpr = Math.min(dpr, 1) * (this._isInteracting ? dragScale : scale);
    } else if (this._config.quality === "high") {
      targetDpr = Math.min(dpr, 2) * scale;
    } else {
      // Auto: preserve crisp Retina sharpness on phones/smaller cards while capping massive full-screen desktop framebuffers (~1.65M px)
      const budgetDpr = Math.sqrt(1650000 / Math.max(1, w * h));
      targetDpr = Math.max(0.85, Math.min(dpr, 1.5, budgetDpr)) * scale;
    }
    if (Math.abs(targetDpr - (this._activeDpr || 0)) > 0.005) {
      this._activeDpr = targetDpr;
      this._renderer.setPixelRatio(targetDpr);
    }
  }

  _markShadowsDirty() {
    if (this._renderer?.shadowMap?.enabled) {
      this._renderer.shadowMap.needsUpdate = true;
    }
  }

  _collectTrackedEntityIds(house) {
    const ids = new Set(["sun.sun"]);
    const rooms = houseData.defaultBindings?.rooms || {};
    for (const rb of Object.values(rooms)) {
      if (!rb) continue;
      for (const k of ["lights", "windows", "locks", "contacts"]) {
        if (Array.isArray(rb[k])) rb[k].forEach((id) => id && ids.add(id));
      }
      if (rb.temperature) ids.add(rb.temperature);
      if (rb.motion) ids.add(rb.motion);
    }
    if (house) {
      (house.exteriorLights || []).forEach((x) => x.entity_id && ids.add(x.entity_id));
      (house.sensorWindows || []).forEach((x) => x.sensor && ids.add(x.sensor));
      (house.doorIndicators || []).forEach((x) => {
        if (x.lock) ids.add(x.lock);
        if (x.contact) ids.add(x.contact);
      });
      (house.acFans || []).forEach((x) => x.entity_id && ids.add(x.entity_id));
      (house.deviceIndicators || []).forEach((x) => x.entity_id && ids.add(x.entity_id));
      (house.lightFixtures || []).forEach((x) => x.entity_id && ids.add(x.entity_id));
      (house.getExtraTrackedEntityIds?.() || []).forEach((id) => ids.add(id));
    }
    return Array.from(ids);
  }

  _computeHassSignature(hass) {
    const states = hass?.states;
    if (!states || !this._trackedEntityIds) return "";
    const isLow = this._config.quality === "low";
    let sig = `${this._activeView}|${this._lightingMode}|${this._heatmap ? 1 : 0}|${this._heatmapScale}|${this._showHeatmapPins ? 1 : 0}`;
    for (let i = 0; i < this._trackedEntityIds.length; i++) {
      const id = this._trackedEntityIds[i];
      const s = states[id];
      if (!s) continue;
      const a = s.attributes;
      if (isLow) {
        if (id === "sensor.my_home_solar_power") {
          const raw = Number(s.state);
          const unit = String(a?.unit_of_measurement || "kW").toLowerCase();
          const w = Number.isFinite(raw) ? (unit === "kw" ? raw * 1000 : raw) : 0;
          const q = w <= 175 ? 0 : Math.max(1, Math.round(w / 350));
          sig += `;${id}=${q}`;
          continue;
        }
        if (id === "sensor.my_home_battery_power" || id === "sensor.my_home_grid_power") {
          const raw = Number(s.state);
          const unit = String(a?.unit_of_measurement || "kW").toLowerCase();
          const w = Number.isFinite(raw) ? (unit === "kw" ? raw * 1000 : raw) : 0;
          const q = Math.abs(w) < 50 ? 0 : Math.round(w / 250);
          sig += `;${id}=${q}`;
          continue;
        }
        if (id === "sensor.my_home_percentage_charged") {
          const raw = Number(s.state);
          sig += `;${id}=${Number.isFinite(raw) ? Math.round(raw) : "na"}`;
          continue;
        }
        if (id === "sensor.span_panel_kia_ev9_power") {
          sig += `;${id}=${Number(s.state) > 150 ? 1 : 0}`;
          continue;
        }
        if (id === "sensor.ev9_ev_charging_power") {
          sig += `;${id}=${Number(s.state) > 0.15 ? 1 : 0}`;
          continue;
        }
        const isTemp =
          id.endsWith("_temperature") ||
          a?.unit_of_measurement === "°F" ||
          a?.unit_of_measurement === "°C";
        if (isTemp) {
          const raw = Number(s.state);
          if (Number.isFinite(raw)) {
            sig += `;${id}=${this._heatmap ? Math.round(raw * 2) : Math.round(raw)}`;
            continue;
          }
        }
      }
      sig += `;${id}=${s.state}`;
      if (a) {
        if (a.brightness !== undefined) sig += `b${a.brightness}`;
        if (a.color_temp_kelvin !== undefined) sig += `k${a.color_temp_kelvin}`;
        if (Array.isArray(a.rgb_color)) sig += `r${a.rgb_color[0]},${a.rgb_color[1]},${a.rgb_color[2]}`;
        if (Array.isArray(a.hs_color)) sig += `h${a.hs_color[0]},${a.hs_color[1]}`;
        if (a.hvac_action !== undefined) sig += `a${a.hvac_action}`;
        if (a.effect !== undefined) sig += `f${a.effect}`;
        if (a.entity_picture !== undefined) sig += `p${a.entity_picture}`;
        if (a.media_title !== undefined) sig += `t${a.media_title}`;
        if (a.media_artist !== undefined) sig += `ma${a.media_artist}`;
        if (a.app_name !== undefined) sig += `ap${a.app_name}`;
        if (a.source !== undefined) sig += `sc${a.source}`;
        if (a.volume_level !== undefined) sig += `vl${Math.round(Number(a.volume_level) * 100)}`;
        if (Array.isArray(a.group_members)) sig += `gm${a.group_members.join(",")}`;
        if (a.unit_of_measurement !== undefined) sig += `u${a.unit_of_measurement}`;
        if (id === "sun.sun" && a.elevation !== undefined) {
          if (isLow) {
            if (this._lightingMode === "auto" && this._previewMinutes === null) {
              sig += `e${Math.round(Number(a.elevation) * 2)}z${Math.round(Number(a.azimuth || 0) / 2)}`;
            }
          } else {
            sig += `e${a.elevation}`;
          }
        }
      }
    }
    return sig;
  }

  _initThree() {
    if (this._renderer) return;
    const container = this.renderRoot.querySelector(".canvas-stage");
    if (!container) return;

    try {
      const isLow = this._config.quality === "low";
      const width = container.clientWidth || 640;
      const height =
        container.clientHeight ||
        (typeof this._config.height === "number" ? this._config.height : 540);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 420);

      const renderer = new THREE.WebGLRenderer({
        antialias: !isLow,
        alpha: !isLow,
        stencil: false,
        precision: isLow ? "mediump" : "highp",
        powerPreference: "high-performance",
      });
      this._renderer = renderer;
      this._applyPixelRatio(width, height);
      renderer.setSize(width, height);
      this._lastW = width;
      this._lastH = height;
      renderer.shadowMap.enabled = this._config.enable_shadows !== false;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      if ("SRGBColorSpace" in THREE) {
        renderer.outputColorSpace = THREE.SRGBColorSpace;
      }
      if (isLow) {
        renderer.toneMapping = THREE.NoToneMapping;
      } else {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.06;
      }

      container.innerHTML = "";
      container.appendChild(renderer.domElement);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = isLow ? 0.2 : 0.08;
      controls.maxPolarAngle = Math.PI * 0.49;
      controls.minDistance = 10;
      controls.maxDistance = 210;
      controls.addEventListener("start", () => {
        this._pointerActive = true;
        this._setInteracting(true);
      });
      controls.addEventListener("end", () => {
        this._pointerActive = false;
        this._setInteracting(false);
      });
      controls.addEventListener("change", () => {
        this._requestRender();
      });

      const house = new HouseScene(houseData, interiorOverrides, {
        defaultView: this._activeView,
        lightingMode: this._lightingMode,
        quality: this._config.quality,
        animateLights: this._config.animate_lights,
        stringColors: this._config.string_light_colors,
        heatmapScale: this._heatmapScale,
        showHeatmapPins: this._showHeatmapPins,
        includeMsr2: this._config.include_msr2,
        heatmapSensors: this._config.heatmap_sensors,
        season: this._config.season,
        showCompass: this._config.show_compass,
        showSunArc: this._config.show_sun_arc,
        showVehicles: this._config.show_vehicles,
        showCameraFov: this._config.show_camera_fov,
        showWeather: this._config.show_weather,
        onAsyncUpdate: () => this._requestRender(),
      });
      scene.add(house.root);

      this._scene = scene;
      this._camera = camera;
      this._renderer = renderer;
      this._controls = controls;
      this._house = house;
      this._applyLowSkyBackground(false, false);
      this._trackedEntityIds = this._collectTrackedEntityIds(house);

      // Pointer click vs orbit drag detection
      const dom = renderer.domElement;
      dom.addEventListener("pointerdown", (e) => {
        this._downPos = { x: e.clientX, y: e.clientY };
        this._markInteraction();
      });
      dom.addEventListener(
        "wheel",
        () => {
          this._markInteraction();
          this._setInteracting(true);
        },
        { passive: true }
      );
      // Use the synthesized `click` (not pointerup) so touch taps don't leave a ghost click
      // that lands on the freshly-opened popup backdrop and instantly closes it.
      dom.addEventListener("click", (e) => {
        const dist = Math.hypot(e.clientX - this._downPos.x, e.clientY - this._downPos.y);
        if (dist < 10) {
          this._handleCanvasClick(e);
        }
      });

      if (!this._kioskTimer) {
        this._kioskTimer = setInterval(() => this._checkKioskIdle(), 5000);
      }

      this._resizeObserver = new ResizeObserver(() => this._handleResize());
      this._resizeObserver.observe(container);

      house.setHeatmapMode(this._heatmap);
      house.setHeatmapScale(this._heatmapScale);
      house.setShowHeatmapPins(this._showHeatmapPins);
      house.setLightingMode(this._lightingMode);
      this._switchView(this._activeView, false);
      this._syncHass(true);
      this._markShadowsDirty();
      this._requestRender();
    } catch (err) {
      console.error("[passable-home-3d-card] WebGL initialization failed:", err);
      this._webglError = err?.message || "WebGL is unavailable on this device.";
    }
  }

  _handleResize() {
    if (!this._renderer || !this._camera) return;
    const container = this.renderRoot.querySelector(".canvas-stage");
    if (!container) return;
    const w = container.clientWidth || 0;
    const h = container.clientHeight || 0;
    if (w < 10 || h < 10 || (w === this._lastW && h === this._lastH)) return;
    this._lastW = w;
    this._lastH = h;
    this._applyPixelRatio(w, h);
    this._camera.aspect = w / h;
    this._camera.updateProjectionMatrix();
    this._renderer.setSize(w, h);
    this._requestRender();
  }

  _markInteraction() {
    this._lastInteractionAt = performance.now();
  }

  _checkKioskIdle() {
    const idleSec = Number(this._config.kiosk_idle_seconds || 0);
    if (idleSec <= 0) return;
    if (this._selectedRoom || this._customPopup) return;
    const elapsedSec = (performance.now() - this._lastInteractionAt) / 1000;
    if (elapsedSec >= idleSec) {
      if (this._activeView !== this._config.default_view || this._zoomedAreaId) {
        this._zoomedAreaId = null;
        this._house?.setSelectedRoom?.(null);
        this._switchView(this._config.default_view, true);
      }
      if (this._previewMinutes !== null) {
        this._previewMinutes = null;
        this._house?.setPreviewTimeMinutes?.(null);
        this._syncSunInfo();
      }
      this._showSunPanel = false;
    }
  }

  _syncSunInfo() {
    if (!this._house?.getSunInfo) return;
    const info = this._house.getSunInfo();
    if (!info) return;
    const prev = this._sunInfo;
    if (
      !prev ||
      prev.sunriseMin !== info.sunriseMin ||
      prev.sunsetMin !== info.sunsetMin ||
      prev.currentMin !== info.currentMin ||
      Math.abs((prev.elevation || 0) - (info.elevation || 0)) > 0.5
    ) {
      this._sunInfo = { ...info };
    }
  }

  _animateCameraTo(posArr, targetArr, duration = 560) {
    if (!this._camera || !this._controls) return;
    const targetPos = new THREE.Vector3(...posArr);
    const targetLook = new THREE.Vector3(...targetArr);
    if (duration <= 0 || _prefersReducedMotion()) {
      this._camAnim = null;
      this._camera.position.copy(targetPos);
      this._controls.target.copy(targetLook);
      this._controls.update();
      this._requestRender();
    } else {
      this._camAnim = {
        startTime: performance.now(),
        duration,
        fromPos: this._camera.position.clone(),
        toPos: targetPos,
        fromLook: this._controls.target.clone(),
        toLook: targetLook,
      };
      this._setInteracting(true);
      this._requestRender();
    }
  }

  _switchView(view, animate = true) {
    this._activeView = view;
    this._markInteraction();
    if (!this._house || !this._camera || !this._controls) return;
    this._house.setView(view, animate && !_prefersReducedMotion());
    this._syncHeatmapInfo();
    this._syncSunInfo();
    this._markShadowsDirty();
    const preset = this._house.getCameraPreset(view, this._camera.aspect || 1.6);
    this._animateCameraTo(preset.pos, preset.target, animate ? 520 : 0);
  }

  _onCompassClick() {
    this._markInteraction();
    this._northSnapToggle = !this._northSnapToggle;
    if (this._northSnapToggle && this._camera && this._controls) {
      const dist = this._camera.position.distanceTo(this._controls.target);
      const heading = Number(houseData.meta?.compassHeading ?? 230);
      // North direction in world XZ is (sin(h), cos(h)), so put camera at South (-sin(h), -cos(h)) looking North
      const nX = Math.sin(THREE.MathUtils.degToRad(heading));
      const nZ = Math.cos(THREE.MathUtils.degToRad(heading));
      const horiz = dist * 0.72;
      const vert = dist * 0.68;
      const t = this._controls.target;
      this._animateCameraTo([t.x - nX * horiz, t.y + vert, t.z - nZ * horiz], [t.x, t.y, t.z], 520);
    } else {
      this._switchView(this._activeView, true);
    }
  }

  _syncHass(force = false) {
    if (!this._house) return;
    const sig = this._computeHassSignature(this.hass);
    if (!force && sig && sig === this._lastHassSig) return;
    this._lastHassSig = sig;
    this._lastStateChangeAt = performance.now();
    const env = this._house.updateFromHass(this.hass);
    this._syncHeatmapInfo();
    this._syncSunInfo();
    this._syncMediaList();
    if (this._scene && env) {
      this.toggleAttribute("data-night", Boolean(env.isNight));
      this.toggleAttribute("data-dusk", Boolean(env.isDusk));
      this._applyLowSkyBackground(Boolean(env.isNight), Boolean(env.isDusk));
    }
    const states = this.hass?.states || {};
    let openWinSig = "";
    for (const sw of this._house.sensorWindows || []) {
      if (states[sw.sensor]?.state === "on") openWinSig += "1";
      else openWinSig += "0";
    }
    const shadowEnvKey = `${env?.isNight ? 1 : 0}|${env?.isDusk ? 1 : 0}|${openWinSig}`;
    if (shadowEnvKey !== this._lastShadowEnvKey) {
      this._lastShadowEnvKey = shadowEnvKey;
      this._markShadowsDirty();
    }
    this._requestRender();
  }

  _requestRender() {
    this._needsRender = true;
    if (this._animTimer != null) {
      clearTimeout(this._animTimer);
      this._animTimer = null;
    }
    if (this._isRenderingFrame) return;
    if (this._rafId == null) {
      this._rafId = requestAnimationFrame((now) => this._renderFrame(now));
    }
  }

  _stopLoop() {
    if (this._rafId != null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this._animTimer != null) {
      clearTimeout(this._animTimer);
      this._animTimer = null;
    }
    this._needsRender = false;
  }

  _renderFrame(now) {
    this._rafId = null;
    if (!this._renderer || !this._scene || !this._camera) return;

    this._isRenderingFrame = true;
    this._needsRender = false;
    let keepGoing = false;
    let animOnlyLoop = false;

    const dtMs = this._lastFrameNow ? Math.min(80, Math.max(1, now - this._lastFrameNow)) : 16;
    this._lastFrameNow = now;

    if (this._camAnim) {
      const t = Math.min(1, (now - this._camAnim.startTime) / this._camAnim.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this._camera.position.lerpVectors(this._camAnim.fromPos, this._camAnim.toPos, ease);
      this._controls.target.lerpVectors(this._camAnim.fromLook, this._camAnim.toLook, ease);
      if (t < 1) keepGoing = true;
      else this._camAnim = null;
    }

    const dampingChanged = this._controls.update();
    if (dampingChanged) keepGoing = true;

    let floorsMoving = false;
    let skipDraw = false;
    const isLow = this._config.quality === "low";
    if (this._house) {
      floorsMoving = this._house.stepFloorTransitions(dtMs);
      if (floorsMoving) keepGoing = true;

      const idleSleep = isLow && now - (this._lastInteractionAt || 0) > 30000;
      const wantExtAnim =
        (!idleSleep || Boolean(this._house._cameraAlertActive)) &&
        Boolean(this._house.hasContinuousExteriorAnim?.());
      const wantRobot = Boolean(this._house.isRobotAnimating);
      if (wantExtAnim || wantRobot) {
        const interval = isLow ? 160 : 50;
        if (now - (this._lastAnimT || 0) >= interval) {
          const dtSec = Math.min(0.16, (now - (this._lastAnimT || now - 50)) / 1000);
          this._lastAnimT = now;
          this._house.tickAnimations(performance.now(), dtSec);
        } else if (!this._needsRender && !dampingChanged && !this._camAnim && !floorsMoving) {
          skipDraw = true;
        }
        if (!keepGoing && !this._needsRender) {
          animOnlyLoop = true;
        }
        keepGoing = true;
      }
    }

    if (!skipDraw) {
      this._renderer.render(this._scene, this._camera);
      this._updateProjectedLabels();
      this._updateProjectedMedia();
      this._updateCompassDial();
    }

    if (
      isLow &&
      this._isInteracting &&
      !this._pointerActive &&
      !this._camAnim &&
      !dampingChanged &&
      !floorsMoving
    ) {
      this._setInteracting(false);
    }

    this._isRenderingFrame = false;

    if (animOnlyLoop && !this._needsRender && this._rafId == null) {
      const interval = isLow ? 160 : 50;
      const remaining = Math.max(16, interval - (now - (this._lastAnimT || 0)));
      if (this._animTimer == null) {
        this._animTimer = setTimeout(() => {
          this._animTimer = null;
          this._requestRender();
        }, remaining);
      }
    } else if ((keepGoing || this._needsRender) && this._rafId == null) {
      this._rafId = requestAnimationFrame((t) => this._renderFrame(t));
    }
  }

  _updateCompassDial() {
    if (!this._config.show_compass || !this._camera || !this._controls) return;
    if (!this._compassDialEl || !this._compassDialEl.isConnected) {
      this._compassDialEl = this.renderRoot?.querySelector(".compass-dial") || null;
    }
    if (!this._compassDialEl) return;
    const heading = Number(houseData.meta?.compassHeading ?? 230);
    const hRad = THREE.MathUtils.degToRad(heading);
    const nX = Math.sin(hRad);
    const nZ = Math.cos(hRad);
    this._tmpFwd.subVectors(this._controls.target, this._camera.position);
    this._tmpFwd.y = 0;
    if (this._tmpFwd.lengthSq() < 1e-6) return;
    this._tmpFwd.normalize();
    this._tmpRight.set(-this._tmpFwd.z, 0, this._tmpFwd.x);
    const sx = nX * this._tmpRight.x + nZ * this._tmpRight.z;
    const sy = nX * this._tmpFwd.x + nZ * this._tmpFwd.z;
    const deg = THREE.MathUtils.radToDeg(Math.atan2(sx, sy));
    this._compassDialEl.style.transform = `rotate(${deg.toFixed(1)}deg)`;
  }

  _syncHeatmapInfo() {
    if (!this._house?.getHeatmapInfo) return;
    const info = this._house.getHeatmapInfo();
    const prev = this._heatmapInfo;
    if (
      !prev ||
      prev.active !== info.active ||
      prev.min !== info.min ||
      prev.max !== info.max ||
      prev.sensorCount !== info.sensorCount ||
      prev.scale !== info.scale
    ) {
      this._heatmapInfo = { ...info };
    }
  }

  _syncLabelList() {
    if (!this._showLabels || !this._house) {
      if (this._projectedLabels.length) {
        this._projectedLabels = [];
        this._lastLabelStateSig = "";
        this._labelCache.clear();
        this._labelsPendingDom = false;
      }
      return false;
    }
    const entries = this._house.getRoomLabelsForView();
    const states = this.hass?.states || {};
    const bindings = houseData.defaultBindings?.rooms || {};
    const labels = entries.map((entry) => {
      const rb = bindings[entry.area_id] || {};
      const tempState = rb.temperature ? states[rb.temperature]?.state : null;
      const temp =
        tempState !== null && tempState !== undefined && !Number.isNaN(Number(tempState))
          ? `${Math.round(Number(tempState))}°`
          : "";
      const motion = rb.motion ? states[rb.motion]?.state === "on" : false;
      const lightsOn = (rb.lights || []).filter((id) => states[id]?.state === "on").length;
      return {
        area_id: entry.area_id,
        name: entry.name,
        temp,
        motion,
        lightsOn,
      };
    });

    const sig =
      `${this._activeView}|` +
      labels
        .map((l) => `${l.area_id}:${l.temp},${l.motion ? 1 : 0},${l.lightsOn}`)
        .join("|");
    if (sig !== this._lastLabelStateSig) {
      this._lastLabelStateSig = sig;
      this._projectedLabels = labels;
      this._labelCache.clear();
      this._labelsPendingDom = true;
      return true;
    }
    return false;
  }

  _rebuildLabelCache() {
    this._labelCache.clear();
    this.renderRoot?.querySelectorAll(".room-pill[data-area-id]").forEach((el) => {
      el.style.display = "none";
      this._labelCache.set(el.dataset.areaId, el);
    });
  }

  _updateProjectedLabels() {
    if (!this._showLabels || !this._house || !this._camera || !this._renderer) {
      if (this._projectedLabels.length) this._syncLabelList();
      return;
    }
    const pending = this._syncLabelList();
    if (pending || this._labelsPendingDom) return;
    this._projectLabelPositions();
  }

  _projectLabelPositions() {
    if (this._labelsPendingDom || !this._showLabels || !this._house || !this._camera || !this._renderer) {
      return;
    }
    const entries = this._house.getRoomLabelsForView();
    if (!entries.length) return;

    const canvas = this._renderer.domElement;
    const w = this._lastW || canvas.clientWidth;
    const h = this._lastH || canvas.clientHeight;
    if (w < 10 || h < 10) return;

    let cacheValid = this._labelCache.size === entries.length;
    if (cacheValid) {
      for (const entry of entries) {
        const el = this._labelCache.get(entry.area_id);
        if (!el || !el.isConnected || el.dataset.areaId !== entry.area_id) {
          cacheValid = false;
          break;
        }
      }
    }
    if (!cacheValid) {
      this._rebuildLabelCache();
    }

    this._camera.updateMatrixWorld();
    const legendVisible =
      this._heatmap &&
      this._activeView !== "exterior" &&
      this._activeView !== "back";
    const bottomMargin = legendVisible ? 92 : 55;

    for (const entry of entries) {
      const el = this._labelCache.get(entry.area_id);
      if (!el) continue;
      this._projVec.copy(entry.worldPos).project(this._camera);
      if (this._projVec.z > 1 || this._projVec.z < -1) {
        if (el._lastDisplay !== "none") {
          el._lastDisplay = "none";
          el.style.display = "none";
        }
        continue;
      }
      const sx = Math.round((this._projVec.x * 0.5 + 0.5) * w);
      const sy = Math.round((-this._projVec.y * 0.5 + 0.5) * h);
      if (sx < 10 || sx > w - 10 || sy < 40 || sy > h - bottomMargin) {
        if (el._lastDisplay !== "none") {
          el._lastDisplay = "none";
          el.style.display = "none";
        }
        continue;
      }
      if (el._lastDisplay !== "inline-flex") {
        el._lastDisplay = "inline-flex";
        el.style.display = "inline-flex";
      }
      const tf = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%)`;
      if (el._lastTransform !== tf) {
        el._lastTransform = tf;
        el.style.transform = tf;
      }
    }
  }

  _resolveMediaState(anchor, states) {
    const candidates = [
      anchor.entity_id,
      anchor.ma_entity_id,
      ...(Array.isArray(anchor.fallback_entity_ids) ? anchor.fallback_entity_ids : []),
    ].filter(Boolean);
    let bestId = anchor.entity_id;
    let bestState = states[anchor.entity_id] || null;
    for (const id of candidates) {
      const s = states[id];
      if (!s) continue;
      if (s.state === "playing" || s.state === "paused" || s.state === "buffering" || s.state === "on") {
        return { entityId: id, stateObj: s };
      }
      if (!bestState || bestState.state === "unavailable" || bestState.state === "unknown") {
        bestId = id;
        bestState = s;
      }
    }
    return { entityId: bestId, stateObj: bestState };
  }

  _syncMediaList() {
    if (!this._config.show_floating_media || !this._house) {
      if (this._floatingMedia.length) {
        this._floatingMedia = [];
        this._lastMediaStateSig = "";
        this._mediaCache.clear();
        this._mediaPendingDom = false;
      }
      return false;
    }
    const anchors = this._house.getMediaAnchorsForView?.() || [];
    const states = this.hass?.states || {};
    const groupLeaders = new Map();

    // First pass: resolve Sonos/MA group leaders to collapse followers
    for (const a of anchors) {
      const { entityId, stateObj } = this._resolveMediaState(a, states);
      const gm = stateObj?.attributes?.group_members;
      if (Array.isArray(gm) && gm.length > 1) {
        const leader = gm[0];
        if (!groupLeaders.has(leader)) groupLeaders.set(leader, gm);
      } else if (stateObj?.attributes?.group_members?.length === 1) {
        groupLeaders.set(entityId, stateObj.attributes.group_members);
      }
    }

    const items = [];
    for (const a of anchors) {
      const { entityId, stateObj } = this._resolveMediaState(a, states);
      const st = stateObj?.state || "off";
      const attrs = stateObj?.attributes || {};
      const isPlaying = st === "playing" || st === "buffering";
      const isActive = isPlaying || st === "paused" || (Boolean(a.isTv || a.kind === "tv") && st === "on");
      const gm = Array.isArray(attrs.group_members) ? attrs.group_members : [];
      const isFollower = gm.length > 1 && gm[0] !== a.entity_id && gm[0] !== entityId;
      const groupCount = gm.length > 1 && !isFollower ? gm.length - 1 : 0;

      const title =
        attrs.media_title ||
        attrs.app_name ||
        attrs.source ||
        (isActive ? (a.isTv || a.kind === "tv" ? "On" : "Playing") : "");
      const artist = attrs.media_artist || attrs.media_album_name || "";
      const artwork = attrs.entity_picture || "";
      items.push({
        id: a.id || a.entity_id,
        entityId,
        label: a.label,
        area_id: a.area_id,
        kind: a.isTv || a.kind === "tv" ? "tv" : "speaker",
        state: st,
        isPlaying,
        isActive,
        isFollower,
        groupCount,
        title,
        artist,
        artwork,
      });
    }

    const sig =
      `${this._activeView}|` +
      items
        .map(
          (i) =>
            `${i.id}:${i.entityId},${i.state},${i.isFollower ? 1 : 0},${i.groupCount},${i.title},${i.artist},${i.artwork}`
        )
        .join("|");
    if (sig !== this._lastMediaStateSig) {
      this._lastMediaStateSig = sig;
      this._floatingMedia = items;
      this._mediaCache.clear();
      this._mediaPendingDom = true;
      return true;
    }
    return false;
  }

  _rebuildMediaCache() {
    this._mediaCache.clear();
    this.renderRoot?.querySelectorAll(".media-anchor[data-media-id]").forEach((el) => {
      el.style.display = "none";
      this._mediaCache.set(el.dataset.mediaId, el);
    });
  }

  _updateProjectedMedia() {
    if (!this._config.show_floating_media || !this._house || !this._camera || !this._renderer) {
      if (this._floatingMedia.length) this._syncMediaList();
      return;
    }
    const pending = this._syncMediaList();
    if (pending || this._mediaPendingDom) return;
    this._projectMediaPositions();
  }

  _projectMediaPositions() {
    if (
      this._mediaPendingDom ||
      !this._config.show_floating_media ||
      !this._house ||
      !this._camera ||
      !this._renderer
    ) {
      return;
    }
    const anchors = this._house.getMediaAnchorsForView?.() || [];
    if (!anchors.length) return;
    const canvas = this._renderer.domElement;
    const w = this._lastW || canvas.clientWidth;
    const h = this._lastH || canvas.clientHeight;
    if (w < 10 || h < 10) return;

    let cacheValid = this._mediaCache.size === anchors.length;
    if (cacheValid) {
      for (const a of anchors) {
        const key = a.id || a.entity_id;
        const el = this._mediaCache.get(key);
        if (!el || !el.isConnected || el.dataset.mediaId !== key) {
          cacheValid = false;
          break;
        }
      }
    }
    if (!cacheValid) {
      this._rebuildMediaCache();
    }

    this._camera.updateMatrixWorld();
    for (const a of anchors) {
      const el = this._mediaCache.get(a.id || a.entity_id);
      if (!el) continue;
      this._projVec.copy(a.worldPos).project(this._camera);
      if (this._projVec.z > 1 || this._projVec.z < -1) {
        if (el._lastDisplay !== "none") {
          el._lastDisplay = "none";
          el.style.display = "none";
        }
        continue;
      }
      const sx = Math.round((this._projVec.x * 0.5 + 0.5) * w);
      const sy = Math.round((-this._projVec.y * 0.5 + 0.5) * h);
      if (sx < 14 || sx > w - 14 || sy < 44 || sy > h - 62) {
        if (el._lastDisplay !== "none") {
          el._lastDisplay = "none";
          el.style.display = "none";
        }
        continue;
      }
      if (el._lastDisplay !== "inline-flex") {
        el._lastDisplay = "inline-flex";
        el.style.display = "inline-flex";
      }
      const tf = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%)`;
      if (el._lastTransform !== tf) {
        el._lastTransform = tf;
        el.style.transform = tf;
      }
    }
  }

  _toggleMediaPlayPause(e, entityId) {
    e.stopPropagation();
    this._markInteraction();
    if (!this.hass || !entityId) return;
    this.hass.callService("media_player", "media_play_pause", { entity_id: entityId });
  }

  _openMediaPopup(item) {
    this._markInteraction();
    const customCfg = this._resolveCardPopup("device", item.entityId);
    if (customCfg) {
      this._openCustomPopup(item.label || item.entityId, customCfg);
      return;
    }
    if (
      (typeof customElements !== "undefined" && customElements.get("passable-media-player-card")) ||
      (typeof window !== "undefined" && window.loadCardHelpers)
    ) {
      this._openCustomPopup(item.label || "Media Player", {
        type: "custom:passable-media-player-card",
        entity: item.entityId,
        compact: true,
      });
      return;
    }
    _fireMoreInfo(this, item.entityId);
  }

  _handleCanvasClick(e) {
    if (!this._house || !this._camera || !this._renderer) return;
    const rect = this._renderer.domElement.getBoundingClientRect();
    this._pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this._pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this._raycaster.setFromCamera(this._pointer, this._camera);
    const hits = this._raycaster.intersectObjects(this._house.interactiveMeshes, false);
    const visibleHits = hits.filter((h) => {
      let obj = h.object;
      while (obj) {
        if (!obj.visible) return false;
        obj = obj.parent;
      }
      return true;
    });
    if (!visibleHits.length) {
      if (this._selectedRoom || this._customPopup) this._backdropClose();
      return;
    }

    // Prioritize interactive devices, cameras & locks over room floor polygons
    const priorityHit = visibleHits.find(
      (h) => h.object.userData?.type && h.object.userData.type !== "room"
    );
    const data = (priorityHit || visibleHits[0]).object.userData;
    if (data.type === "light") {
      const customCfg = this._resolveCardPopup("device", data.entity_id, data.popupKey);
      if (customCfg) {
        this._openCustomPopup(data.label || data.entity_id, customCfg);
        return;
      }
      const embedEntities =
        Array.isArray(data.embedEntities) && data.embedEntities.length
          ? data.embedEntities
          : [data.entity_id];
      if (
        (typeof customElements !== "undefined" && customElements.get("passable-lighting-card")) ||
        (typeof window !== "undefined" && window.loadCardHelpers)
      ) {
        this._openCustomPopup(data.label || "Outdoor Lights", {
          type: "custom:passable-lighting-card",
          display_mode: "room_embed",
          room_name: data.label || "Outdoor Lights",
          embed_entities: embedEntities,
        });
        return;
      }
      _fireMoreInfo(this, data.entity_id);
      return;
    }
    if (data.type === "device" || data.type === "camera") {
      const customCfg = this._resolveCardPopup(data.type, data.entity_id, data.popupKey);
      if (customCfg) {
        this._openCustomPopup(data.label || data.entity_id, customCfg);
        return;
      }
      _fireMoreInfo(this, data.entity_id);
      return;
    }
    if (data.type === "lock") {
      const customCfg = this._resolveCardPopup("lock", data.lock, data.popupKey);
      if (customCfg) {
        this._openCustomPopup(data.label || "Locks", customCfg);
        return;
      }
      this._toggleLock(data.lock);
      return;
    }
    if (data.type === "room") {
      this._openRoomTarget(data.area_id, data.roomName);
    }
  }

  _resolveCardPopup(type, key, fallbackKey = null, areaId = null) {
    const popups = this._config?.popups;
    if (!popups || typeof popups !== "object") return null;

    if (type === "room") {
      const specific = popups.rooms?.[areaId];
      if (specific && typeof specific === "object") return { ...specific };
      if (popups.room_template && typeof popups.room_template === "object") {
        return { ...popups.room_template, area: areaId };
      }
      return null;
    }

    const devices = popups.devices;
    if (devices && typeof devices === "object") {
      const cfg = (key && devices[key]) || (fallbackKey && devices[fallbackKey]);
      if (cfg && typeof cfg === "object") return { ...cfg };
    }
    return null;
  }

  _openRoomTarget(areaId, roomName) {
    this._markInteraction();
    this._zoomedAreaId = areaId;
    if (this._house) {
      this._house.setSelectedRoom?.(areaId);
      const targetFloor = this._house.getFloorViewForArea?.(areaId);
      const isExt = this._activeView === "exterior" || this._activeView === "back";
      if (targetFloor && isExt) {
        this._activeView = targetFloor;
        this._house.setView(targetFloor, !_prefersReducedMotion());
      }
      const preset = this._house.getRoomCameraPreset?.(
        areaId,
        this._activeView,
        !this._isMobile,
        this._camera?.aspect || 1.6
      );
      if (preset) {
        this._animateCameraTo(preset.pos, preset.target, 620);
      }
    }

    const customCfg = this._resolveCardPopup("room", areaId, null, areaId);
    if (customCfg) {
      this._openCustomPopup(roomName, customCfg);
      return;
    }
    const isOutdoor = areaId === "driveway" || areaId === "backyard" || areaId === "front_porch";
    if (
      !isOutdoor &&
      ((typeof customElements !== "undefined" && customElements.get("passable-room-card")) ||
        (typeof window !== "undefined" && window.loadCardHelpers))
    ) {
      this._openCustomPopup(roomName, {
        type: "custom:passable-room-card",
        area: areaId,
      });
      return;
    }
    this._openRoomPopup(areaId, roomName);
  }

  _openRoomPopup(areaId, roomName) {
    this._popupOpenedAt = performance.now();
    this._customPopup = null;
    this._destroyPopupCard();
    this._selectedRoom = { area_id: areaId, name: roomName };
  }

  async _openCustomPopup(title, cardConfig) {
    this._popupOpenedAt = performance.now();
    this._selectedRoom = null;
    this._destroyPopupCard();
    this._customPopup = { title: title || "", cardConfig };
    await this.updateComplete;
    const host = this.renderRoot.querySelector(".popup-card-host");
    if (!host || !this._customPopup || this._customPopup.cardConfig !== cardConfig) return;

    let el = null;
    try {
      if (typeof window !== "undefined" && window.loadCardHelpers) {
        const helpers = await window.loadCardHelpers();
        el = helpers.createCardElement(cardConfig);
      }
    } catch (err) {
      console.warn("[passable-home-3d-card] loadCardHelpers failed:", err);
      el = null;
    }

    if (!el) {
      const rawType = String(cardConfig.type || "");
      const tag = rawType.startsWith("custom:") ? rawType.slice(7) : rawType;
      if (tag) {
        el = document.createElement(tag);
        if (typeof el.setConfig === "function") {
          el.setConfig(cardConfig);
        }
      }
    }

    if (!el || !this._customPopup || this._customPopup.cardConfig !== cardConfig) return;
    el.hass = this.hass;
    host.innerHTML = "";
    host.appendChild(el);
    this._popupCardEl = el;
  }

  _destroyPopupCard() {
    if (this._popupCardEl) {
      this._popupCardEl.remove();
      this._popupCardEl = null;
    }
  }

  _backdropClose() {
    // Ignore stray taps/ghost clicks arriving right after the popup opens
    if (performance.now() - (this._popupOpenedAt || 0) < 450) return;
    this._closePopup();
  }

  _openMobileDialog() {
    const dlg = this.renderRoot?.querySelector(".mobile-popup-dialog");
    if (dlg && !dlg.open) {
      try {
        dlg.showModal();
      } catch {
        // Ignore if already open or detached
      }
    }
  }

  _closeMobileDialog() {
    const dlg = this.renderRoot?.querySelector(".mobile-popup-dialog");
    if (dlg && dlg.open) {
      try {
        dlg.close();
      } catch {
        // Ignore if already closed
      }
    }
  }

  _onSheetTouchStart(e) {
    if (!e.touches || e.touches.length !== 1) return;
    const t = e.touches[0];
    const target = e.target;
    if (
      target?.closest?.('input[type="range"], .dimmer-range, .slider-track')
    ) {
      return;
    }
    const sheet = e.currentTarget;
    const fromHeader = Boolean(target?.closest?.(".sheet-drag-handle, .popup-header"));
    const scrollArea =
      sheet.querySelector(".popup-card-host") || sheet.querySelector(".popup-body");
    if (!fromHeader && scrollArea && scrollArea.scrollTop > 1) return;

    this._sheetTouch = {
      sheet,
      scrollArea,
      startX: t.clientX,
      startY: t.clientY,
      curY: t.clientY,
      startTime: performance.now(),
      dragging: false,
      lockedAxis: null,
      fromHeader,
    };
  }

  _onSheetTouchMove(e) {
    const st = this._sheetTouch;
    if (!st || !e.touches || e.touches.length !== 1) return;
    if (st.lockedAxis === "x" || st.lockedAxis === "scroll") return;
    const t = e.touches[0];
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;
    st.curY = t.clientY;

    if (!st.dragging) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        st.lockedAxis = "x";
        return;
      }
      if (dy < 0) {
        if (!st.fromHeader) {
          st.lockedAxis = "scroll";
          return;
        }
        return;
      }
      if (dy > 8 && Math.abs(dy) > Math.abs(dx)) {
        if (!st.fromHeader && st.scrollArea && st.scrollArea.scrollTop > 1) {
          st.lockedAxis = "scroll";
          return;
        }
        st.dragging = true;
        st.sheet.style.animation = "none";
        st.sheet.style.transition = "none";
      } else {
        return;
      }
    }

    if (e.cancelable) e.preventDefault();
    const offset = Math.max(0, dy);
    st.sheet.style.transform = `translateY(${offset}px)`;
    st.sheet.style.opacity = String(Math.max(0.45, 1 - offset / 520));
  }

  _onSheetTouchEnd() {
    const st = this._sheetTouch;
    this._sheetTouch = null;
    if (!st || !st.dragging) return;

    const dy = Math.max(0, st.curY - st.startY);
    const elapsed = Math.max(1, performance.now() - st.startTime);
    const vy = dy / elapsed;
    const sheet = st.sheet;

    if (dy > 90 || (dy > 36 && vy > 0.45)) {
      sheet.style.transition = "transform 0.2s ease-out, opacity 0.18s ease-out";
      sheet.style.transform = "translateY(100%)";
      sheet.style.opacity = "0";
      if (this._sheetCloseTimer) clearTimeout(this._sheetCloseTimer);
      this._sheetCloseTimer = setTimeout(() => {
        this._sheetCloseTimer = null;
        sheet.style.transition = "";
        sheet.style.transform = "";
        sheet.style.opacity = "";
        sheet.style.animation = "";
        this._closePopup();
      }, 190);
    } else {
      sheet.style.transition =
        "transform 0.24s var(--md-sys-motion-expressive-spatial, ease), opacity 0.2s ease";
      sheet.style.transform = "";
      sheet.style.opacity = "";
      setTimeout(() => {
        if (sheet) {
          sheet.style.transition = "";
          sheet.style.animation = "";
        }
      }, 250);
    }
  }

  _closePopup() {
    if (this._sheetCloseTimer) {
      clearTimeout(this._sheetCloseTimer);
      this._sheetCloseTimer = null;
    }
    this._sheetTouch = null;
    this._closeMobileDialog();
    this._selectedRoom = null;
    this._customPopup = null;
    this._destroyPopupCard();
    if (this._zoomedAreaId) {
      this._zoomedAreaId = null;
      this._house?.setSelectedRoom?.(null);
      if (this._house && this._camera) {
        const preset = this._house.getCameraPreset(this._activeView, this._camera.aspect || 1.6);
        this._animateCameraTo(preset.pos, preset.target, 520);
      }
    }
  }

  _toggleLight(entityId) {
    if (!this.hass || !entityId) return;
    this.hass.callService("light", "toggle", { entity_id: entityId });
  }

  _setLightBrightness(entityId, pct) {
    if (!this.hass || !entityId) return;
    const brightnessPct = Math.max(0, Math.min(100, Number(pct)));
    if (brightnessPct === 0) {
      this.hass.callService("light", "turn_off", { entity_id: entityId });
    } else {
      this.hass.callService("light", "turn_on", {
        entity_id: entityId,
        brightness_pct: brightnessPct,
      });
    }
  }

  _setRoomLightsAll(lightIds, on) {
    if (!this.hass || !lightIds?.length) return;
    this.hass.callService("light", on ? "turn_on" : "turn_off", {
      entity_id: lightIds,
    });
  }

  _toggleLock(entityId) {
    if (!this.hass || !entityId) return;
    const isLocked = this.hass.states?.[entityId]?.state === "locked";
    this.hass.callService("lock", isLocked ? "unlock" : "lock", {
      entity_id: entityId,
    });
  }

  _cycleLightingMode() {
    const order = ["auto", "day", "night"];
    const next = order[(order.indexOf(this._lightingMode) + 1) % order.length];
    this._lightingMode = next;
    if (this._house) {
      this._house.setLightingMode(next);
      this._markShadowsDirty();
      this._syncHass(true);
    }
  }

  _toggleHeatmap() {
    this._heatmap = !this._heatmap;
    if (this._house) {
      this._house.setHeatmapMode(this._heatmap);
      this._syncHass(true);
    }
  }

  _toggleHeatmapPins() {
    this._showHeatmapPins = !this._showHeatmapPins;
    if (this._house) {
      this._house.setShowHeatmapPins(this._showHeatmapPins);
      this._syncHass(true);
    }
  }

  _toggleHeatmapScale() {
    this._heatmapScale = this._heatmapScale === "adaptive" ? "fixed" : "adaptive";
    if (this._house) {
      this._house.setHeatmapScale(this._heatmapScale);
      this._syncHass(true);
    }
  }

  _toggleLabels() {
    this._showLabels = !this._showLabels;
    this._requestRender();
  }

  _toggleSunPanel() {
    this._markInteraction();
    this._showSunPanel = !this._showSunPanel;
    if (this._showSunPanel && (this._activeView !== "exterior" && this._activeView !== "back")) {
      this._switchView("exterior", true);
    }
    this._syncSunInfo();
  }

  _onSunSliderInput(val) {
    this._markInteraction();
    const minutes = Math.max(0, Math.min(1439, Number(val)));
    this._previewMinutes = minutes;
    if (this._house) {
      this._house.setPreviewTimeMinutes?.(minutes);
      this._syncSunInfo();
      this._markShadowsDirty();
      this._syncHass(true);
    }
  }

  _resetSunSlider() {
    this._markInteraction();
    this._previewMinutes = null;
    if (this._house) {
      this._house.setPreviewTimeMinutes?.(null);
      this._syncSunInfo();
      this._markShadowsDirty();
      this._syncHass(true);
    }
  }

  _computeSummary() {
    const states = this.hass?.states || {};
    const rooms = houseData.defaultBindings?.rooms || {};
    let lightsOn = 0;
    let openWindows = 0;
    let unlockedLocks = 0;
    const temps = [];

    for (const rb of Object.values(rooms)) {
      for (const l of rb.lights || []) {
        if (states[l]?.state === "on") lightsOn++;
      }
      for (const w of rb.windows || []) {
        if (states[w]?.state === "on") openWindows++;
      }
      for (const lk of rb.locks || []) {
        if (states[lk]?.state === "unlocked") unlockedLocks++;
      }
      if (rb.temperature && states[rb.temperature]) {
        const v = Number(states[rb.temperature].state);
        if (Number.isFinite(v)) temps.push(v);
      }
    }
    const avgTemp = temps.length
      ? `${(temps.reduce((a, b) => a + b, 0) / temps.length).toFixed(1)}°`
      : "--";
    const gridBin = states["binary_sensor.power_grid_status"]?.state;
    const gridEnum = String(states["sensor.my_home_grid_status"]?.state || "").toLowerCase();
    const gridOutage =
      gridBin === "off" ||
      (gridBin !== "on" && gridEnum.startsWith("off_grid"));
    const stormWatch = states["binary_sensor.my_home_storm_watch_active"]?.state === "on";
    const rawSoc = Number(states["sensor.my_home_percentage_charged"]?.state);
    const batteryPct = Number.isFinite(rawSoc) ? Math.round(rawSoc) : null;
    return { lightsOn, openWindows, unlockedLocks, avgTemp, gridOutage, stormWatch, batteryPct };
  }

  _openPowerwallPopup(fallbackEntityId = "binary_sensor.my_home_storm_watch_active") {
    const customCfg =
      this._resolveCardPopup("device", "sensor.my_home_percentage_charged", "powerwall") ||
      this._resolveCardPopup("device", "solar_array", "solar");
    if (customCfg) {
      this._openCustomPopup("Tesla Powerwall 3", customCfg);
      return;
    }
    _fireMoreInfo(this, fallbackEntityId);
  }

  _openStormWatchPopup() {
    this._openPowerwallPopup("binary_sensor.my_home_storm_watch_active");
  }

  render() {
    const summary = this._computeSummary();
    const lightIcon =
      this._lightingMode === "day"
        ? "mdi:weather-sunny"
        : this._lightingMode === "night"
        ? "mdi:weather-night"
        : "mdi:theme-light-dark";

    const viewportStyle =
      this._config.height === "fill" || this._config.height === "auto"
        ? `--home3d-bottom-offset: ${this._config.bottom_offset}px; height: var(--home3d-avail-height); min-height: 360px;`
        : `--home3d-bottom-offset: ${this._config.bottom_offset}px; height: ${this._config.height}px;`;

    return html`
      <ha-card class="home3d-card">
        <div
          class="viewport"
          style="${viewportStyle}"
        >
          <div class="canvas-stage"></div>

          ${this._webglError
            ? html`
                <div class="error-overlay">
                  <ha-icon icon="mdi:alert-circle-outline"></ha-icon>
                  <div>${this._webglError}</div>
                </div>
              `
            : ""}

          <!-- Top single-line M3 status strip -->
          <div class="hud-top">
            <div class="summary-strip-main">
              <div class="hero-zone-title-row">
                <ha-icon icon="mdi:cube-outline" class="title-icon"></ha-icon>
                ${this._config.title
                  ? html`<span class="card-title">${this._config.title}</span>`
                  : ""}
              </div>
              <div class="strip-chips">
                <span class="status-chip ${summary.lightsOn > 0 ? "chip-warm" : ""}">
                  <ha-icon icon="mdi:lightbulb-on-outline"></ha-icon>
                  ${summary.lightsOn}
                </span>
                <span class="status-chip strip-secondary-metric">
                  <ha-icon icon="mdi:thermometer"></ha-icon>
                  ${summary.avgTemp}
                </span>
                ${summary.gridOutage
                  ? html`
                      <button
                        type="button"
                        class="status-chip chip-outage"
                        title="Power Grid Outage — Powerwall Backup Active"
                        @click=${() => this._openPowerwallPopup("binary_sensor.power_grid_status")}
                      >
                        <ha-icon icon="mdi:transmission-tower-off"></ha-icon>
                        <span class="power-chip-label">Grid Outage</span>
                        ${summary.batteryPct !== null
                          ? html`<span class="power-chip-pct">${summary.batteryPct}%</span>`
                          : ""}
                      </button>
                    `
                  : summary.stormWatch
                  ? html`
                      <button
                        type="button"
                        class="status-chip chip-storm"
                        title="Powerwall 3 Storm Watch Active"
                        @click=${() => this._openPowerwallPopup("binary_sensor.my_home_storm_watch_active")}
                      >
                        <ha-icon icon="mdi:weather-lightning"></ha-icon>
                        <span class="storm-chip-label power-chip-label">Storm Watch</span>
                        ${summary.batteryPct !== null
                          ? html`<span class="storm-chip-pct power-chip-pct">${summary.batteryPct}%</span>`
                          : ""}
                      </button>
                    `
                  : ""}
                ${summary.openWindows > 0
                  ? html`
                      <span class="status-chip chip-alert">
                        <ha-icon icon="mdi:window-open-variant"></ha-icon>
                        ${summary.openWindows}
                      </span>
                    `
                  : ""}
                ${summary.unlockedLocks > 0
                  ? html`
                      <span class="status-chip chip-alert">
                        <ha-icon icon="mdi:lock-open-variant-outline"></ha-icon>
                        ${summary.unlockedLocks}
                      </span>
                    `
                  : ""}
              </div>
              <div class="strip-actions">
                <button
                  class="icon-circle-btn ${this._heatmap ? "active" : ""}"
                  title="Temperature Heatmap"
                  @click=${() => this._toggleHeatmap()}
                >
                  <ha-icon icon="mdi:thermometer-lines"></ha-icon>
                </button>
                <button
                  class="icon-circle-btn ${this._showLabels ? "active" : ""}"
                  title="Room Labels"
                  @click=${() => this._toggleLabels()}
                >
                  <ha-icon icon="mdi:label-outline"></ha-icon>
                </button>
                <button
                  class="icon-circle-btn ${this._showSunPanel ? "active" : ""}"
                  title="Sun Path & Time Preview"
                  @click=${() => this._toggleSunPanel()}
                >
                  <ha-icon icon="mdi:sun-clock"></ha-icon>
                </button>
                <button
                  class="icon-circle-btn"
                  title="Lighting: ${this._lightingMode}"
                  @click=${() => this._cycleLightingMode()}
                >
                  <ha-icon icon="${lightIcon}"></ha-icon>
                </button>
                <button
                  class="icon-circle-btn ${this._activeView === "back" ? "active" : ""}"
                  title="Backyard View"
                  @click=${() =>
                    this._switchView(this._activeView === "back" ? "exterior" : "back")}
                >
                  <ha-icon icon="mdi:rotate-3d-variant"></ha-icon>
                </button>
                <button
                  class="icon-circle-btn"
                  title="Reset Camera"
                  @click=${() => this._switchView(this._activeView, true)}
                >
                  <ha-icon icon="mdi:crosshairs-gps"></ha-icon>
                </button>
              </div>
            </div>
          </div>

          <!-- 2D Interactive Compass Rose -->
          ${this._config.show_compass
            ? html`
                <button
                  class="hud-compass"
                  title="Click to align North / reset view"
                  @click=${() => this._onCompassClick()}
                >
                  <span class="compass-dial">
                    <span class="compass-n">N</span>
                    <span class="compass-needle-n"></span>
                    <span class="compass-needle-s"></span>
                  </span>
                </button>
              `
            : ""}

          <!-- Projected floating media cards & speaker pins -->
          ${this._config.show_floating_media && this._floatingMedia.length > 0
            ? html`
                <div class="floating-media-layer">
                  ${this._floatingMedia.map((m) =>
                    m.isActive && !m.isFollower
                      ? html`
                          <div
                            class="media-anchor media-card ${m.isPlaying ? "is-playing" : ""}"
                            data-media-id=${m.id}
                            @click=${(e) => {
                              e.stopPropagation();
                              this._openMediaPopup(m);
                            }}
                          >
                            ${m.artwork
                              ? html`<img class="media-art" src=${m.artwork} alt="" />`
                              : html`
                                  <span class="media-art-fallback">
                                    <ha-icon
                                      icon="${m.kind === "tv" ? "mdi:television" : "mdi:speaker"}"
                                    ></ha-icon>
                                  </span>
                                `}
                            <div class="media-meta">
                              <div class="media-title-row">
                                <span class="media-title">${m.title || m.label}</span>
                                ${m.groupCount > 0
                                  ? html`<span class="media-group-badge">+${m.groupCount}</span>`
                                  : ""}
                              </div>
                              <div class="media-sub">
                                ${m.isPlaying
                                  ? html`<span class="media-eq"><i></i><i></i><i></i></span>`
                                  : ""}
                                <span class="media-artist">${m.artist || m.label}</span>
                              </div>
                            </div>
                            <button
                              class="media-pp-btn"
                              aria-label="${m.isPlaying ? "Pause" : "Play"}"
                              @click=${(e) => this._toggleMediaPlayPause(e, m.entityId)}
                            >
                              <ha-icon
                                icon="${m.isPlaying ? "mdi:pause" : "mdi:play"}"
                              ></ha-icon>
                            </button>
                          </div>
                        `
                      : m.isFollower
                      ? html`
                          <button
                            class="media-anchor media-pin is-follower"
                            data-media-id=${m.id}
                            title="${m.label} (Grouped)"
                            @click=${(e) => {
                              e.stopPropagation();
                              this._openMediaPopup(m);
                            }}
                          >
                            <ha-icon icon="mdi:link-variant"></ha-icon>
                          </button>
                        `
                      : html`
                          <button
                            class="media-anchor media-pin"
                            data-media-id=${m.id}
                            title="${m.label}"
                            @click=${(e) => {
                              e.stopPropagation();
                              this._openMediaPopup(m);
                            }}
                          >
                            <ha-icon
                              icon="${m.kind === "tv" ? "mdi:television" : "mdi:speaker"}"
                            ></ha-icon>
                          </button>
                        `
                  )}
                </div>
              `
            : ""}

          <!-- Sun Path Time-of-Day Scrubber -->
          ${this._showSunPanel && this._sunInfo
            ? html`
                <div class="sun-panel-wrap">
                  <div class="sun-panel">
                    <span class="sun-edge">
                      <ha-icon icon="mdi:weather-sunny"></ha-icon>
                      ${formatMinutes12h(this._sunInfo.sunriseMin)}
                    </span>
                    <input
                      class="sun-slider"
                      type="range"
                      min="0"
                      max="1439"
                      step="5"
                      .value=${String(
                        this._previewMinutes !== null
                          ? this._previewMinutes
                          : Math.round(this._sunInfo.currentMin || 720)
                      )}
                      @input=${(e) => this._onSunSliderInput(e.target.value)}
                    />
                    <span class="sun-now">
                      ${formatMinutes12h(
                        this._previewMinutes !== null
                          ? this._previewMinutes
                          : this._sunInfo.currentMin || 720
                      )}
                    </span>
                    <span class="sun-edge">
                      ${formatMinutes12h(this._sunInfo.sunsetMin)}
                    </span>
                    ${this._previewMinutes !== null
                      ? html`
                          <button
                            class="sun-live-btn"
                            @click=${() => this._resetSunSlider()}
                          >
                            Live
                          </button>
                        `
                      : ""}
                  </div>
                </div>
              `
            : ""}

          <!-- Projected 2D room labels -->
          ${this._showLabels && this._projectedLabels.length > 0
            ? html`
                <div class="label-layer">
                  ${this._projectedLabels.map(
                    (lbl) => html`
                      <button
                        class="room-pill ${lbl.lightsOn > 0 ? "is-lit" : ""}"
                        data-area-id=${lbl.area_id}
                        @click=${(e) => {
                          e.stopPropagation();
                          this._openRoomTarget(lbl.area_id, lbl.name);
                        }}
                      >
                        ${lbl.motion ? html`<span class="motion-dot"></span>` : ""}
                        <span class="pill-name">${lbl.name}</span>
                        ${lbl.temp ? html`<span class="pill-temp">${lbl.temp}</span>` : ""}
                      </button>
                    `
                  )}
                </div>
              `
            : ""}

          <!-- Thermal Heatmap Legend Pill -->
          ${this._heatmap && this._heatmapInfo?.active
            ? html`
                <div class="heatmap-legend-wrap">
                  <div class="heatmap-legend">
                    <span class="hm-temp">${this._heatmapInfo.min.toFixed(1)}°</span>
                    <div class="hm-bar"></div>
                    <span class="hm-temp">${this._heatmapInfo.max.toFixed(1)}°</span>
                    <button
                      class="hm-ctrl-btn ${this._heatmapScale === "adaptive" ? "active" : ""}"
                      title="Toggle Adaptive / Fixed Scale"
                      @click=${() => this._toggleHeatmapScale()}
                    >
                      ${this._heatmapScale === "adaptive" ? "Auto" : "Fixed"}
                    </button>
                    <button
                      class="hm-icon-btn ${this._showHeatmapPins ? "active" : ""}"
                      title="Toggle Sensor Pins"
                      @click=${() => this._toggleHeatmapPins()}
                    >
                      <ha-icon
                        icon="${this._showHeatmapPins ? "mdi:map-marker" : "mdi:map-marker-off"}"
                      ></ha-icon>
                    </button>
                  </div>
                </div>
              `
            : ""}

          <!-- Bottom Floor Switcher Pill Bar -->
          <div class="hud-bottom">
            <div class="floor-bar" role="tablist">
              ${VIEW_OPTIONS.map(
                (v) => html`
                  <button
                    class="floor-pill ${this._activeView === v.id ? "active" : ""}"
                    role="tab"
                    aria-selected=${this._activeView === v.id}
                    @click=${() => this._switchView(v.id, true)}
                  >
                    <ha-icon icon="${v.icon}"></ha-icon>
                    <span class="floor-label-full">${v.label}</span>
                    <span class="floor-label-short">${v.short}</span>
                  </button>
                `
              )}
            </div>
          </div>
        </div>

        ${this._customPopup
          ? this._renderCustomPopup()
          : this._selectedRoom
          ? this._renderRoomPopup()
          : ""}
      </ha-card>
    `;
  }

  _renderCustomPopup() {
    const title = this._customPopup?.title || "";
    const inner = html`
      ${this._isMobile ? html`<div class="sheet-drag-handle"></div>` : ""}
      <div class="popup-header">
        <button
          class="close-button"
          aria-label="Close"
          @click=${() => this._closePopup()}
        >
          <ha-icon icon="mdi:close"></ha-icon>
        </button>
        <div class="popup-title-wrap">
          <div class="popup-title">${title}</div>
        </div>
      </div>
      <div class="popup-card-host"></div>
    `;
    if (this._isMobile) {
      return html`
        <dialog
          class="mobile-popup-dialog"
          @cancel=${(e) => {
            e.preventDefault();
            this._closePopup();
          }}
          @click=${(e) => {
            if (e.target === e.currentTarget) this._backdropClose();
          }}
        >
          <div
            class="mobile-sheet"
            @click=${(e) => e.stopPropagation()}
            @touchstart=${(e) => this._onSheetTouchStart(e)}
            @touchmove=${(e) => this._onSheetTouchMove(e)}
            @touchend=${() => this._onSheetTouchEnd()}
            @touchcancel=${() => this._onSheetTouchEnd()}
          >
            ${inner}
          </div>
        </dialog>
      `;
    }
    return html`
      <div class="side-panel-dock">
        <div class="popup-dialog popup-dialog-card" @click=${(e) => e.stopPropagation()}>
          ${inner}
        </div>
      </div>
    `;
  }

  _renderRoomPopup() {
    const { area_id, name } = this._selectedRoom;
    const states = this.hass?.states || {};
    const rb = houseData.defaultBindings?.rooms?.[area_id] || {};
    const lights = rb.lights || [];
    const windows = rb.windows || [];
    const locks = rb.locks || [];
    const contacts = rb.contacts || [];
    const temp = rb.temperature ? states[rb.temperature]?.state : null;
    const motion = rb.motion ? states[rb.motion]?.state === "on" : false;
    const roomMedia = HOUSE_MEDIA_ANCHORS.filter((a) => a.area_id === area_id);
    const isOutdoor = area_id === "driveway" || area_id === "backyard" || area_id === "front_porch";
    const ev9Home =
      states["device_tracker.ev9_location"]?.state === "home" ||
      states["input_boolean.megan_car_home"]?.state === "on";
    const ev9Plugged =
      states["binary_sensor.ev9_ev_battery_plug"]?.state === "on" ||
      states["binary_sensor.span_panel_drive_car_charger_ev_connected"]?.state === "on";
    const ev9Charging =
      states["binary_sensor.ev9_ev_battery_charge"]?.state === "on" ||
      states["binary_sensor.span_panel_drive_car_charger_charging"]?.state === "on";
    const ev9Watts = Number(states["sensor.ev9_ev_charging_power"]?.state || 0);
    const tacomaHome = states["input_boolean.myles_car_home"]?.state === "on";
    const solarKw = Number(states["sensor.my_home_solar_power"]?.state || 0);

    const inner = html`
      ${this._isMobile ? html`<div class="sheet-drag-handle"></div>` : ""}
      <div class="popup-header">
        <button
          class="close-button"
          aria-label="Close"
          @click=${() => this._closePopup()}
        >
          <ha-icon icon="mdi:close"></ha-icon>
        </button>
        <div class="popup-title-wrap">
          <div class="popup-title">${name}</div>
          <div class="popup-subtitle">
            ${temp && !Number.isNaN(Number(temp)) ? `${Number(temp).toFixed(1)}°F` : ""}
            ${motion ? " · Occupied" : ""}
          </div>
        </div>
        ${lights.length > 0
          ? html`
              <div class="popup-header-actions">
                <button
                  class="mini-tonal-btn"
                  @click=${() => this._setRoomLightsAll(lights, true)}
                >
                  All On
                </button>
                <button
                  class="mini-tonal-btn"
                  @click=${() => this._setRoomLightsAll(lights, false)}
                >
                  Off
                </button>
              </div>
            `
          : ""}
      </div>

      <div class="popup-body">
        ${lights.length > 0
          ? html`
              <div class="section-label">Lighting</div>
              <div class="light-list">
                ${lights.map((lid) => {
                  const s = states[lid];
                  const isOn = s?.state === "on";
                  const fname = s?.attributes?.friendly_name || lid;
                  const supportsDim =
                    Number.isFinite(s?.attributes?.brightness) ||
                    s?.attributes?.supported_color_modes?.some(
                      (m) => m !== "onoff" && m !== "unknown"
                    );
                  const pct = isOn
                    ? Number.isFinite(s?.attributes?.brightness)
                      ? Math.round((s.attributes.brightness / 255) * 100)
                      : 100
                    : 0;
                  return html`
                    <div class="light-item-row ${isOn ? "on" : ""}">
                      <div class="light-row-top">
                        <button
                          class="light-toggle-btn ${isOn ? "on" : ""}"
                          @click=${() => this._toggleLight(lid)}
                        >
                          <ha-icon
                            icon="${isOn ? "mdi:lightbulb-on" : "mdi:lightbulb-outline"}"
                          ></ha-icon>
                        </button>
                        <span
                          class="light-name"
                          @click=${() => _fireMoreInfo(this, lid)}
                        >
                          ${fname}
                        </span>
                        <span class="light-pct">${isOn ? `${pct}%` : "Off"}</span>
                      </div>
                      ${supportsDim
                        ? html`
                            <div class="slider-track">
                              <div
                                class="slider-fill"
                                style="width: ${pct}%;"
                              ></div>
                              <input
                                class="dimmer-range"
                                type="range"
                                min="0"
                                max="100"
                                .value=${String(pct)}
                                @change=${(e) =>
                                  this._setLightBrightness(lid, e.target.value)}
                              />
                            </div>
                          `
                        : ""}
                    </div>
                  `;
                })}
              </div>
            `
          : isOutdoor
          ? html`
              <div class="section-label">Property Status</div>
              <div class="chip-grid">
                ${area_id === "driveway"
                  ? html`
                      <span class="entity-chip ${ev9Home ? "ok" : ""}">
                        <ha-icon icon="mdi:car-electric"></ha-icon>
                        EV9: ${ev9Home ? (ev9Charging ? `Charging (${Math.round(ev9Watts)}W)` : ev9Plugged ? "Plugged In" : "Home") : "Away"}
                      </span>
                      <span class="entity-chip ${tacomaHome ? "ok" : ""}">
                        <ha-icon icon="mdi:car-pickup"></ha-icon>
                        Tacoma: ${tacomaHome ? "Home" : "Away"}
                      </span>
                    `
                  : ""}
                ${area_id === "backyard" && Number.isFinite(solarKw)
                  ? html`
                      <span class="entity-chip ok">
                        <ha-icon icon="mdi:solar-power-variant"></ha-icon>
                        Solar: ${solarKw.toFixed(2)} kW
                      </span>
                    `
                  : ""}
              </div>
            `
          : html`<div class="empty-note">No mapped lights in this room yet.</div>`}

        ${roomMedia.length > 0
          ? html`
              <div class="section-label">Media</div>
              <div class="chip-grid">
                ${roomMedia.map((a) => {
                  const { entityId, stateObj } = this._resolveMediaState(a, states);
                  const st = stateObj?.state || "off";
                  const active = st === "playing" || st === "paused" || st === "on";
                  const title =
                    stateObj?.attributes?.media_title ||
                    stateObj?.attributes?.app_name ||
                    st;
                  return html`
                    <button
                      class="entity-chip ${active ? "ok" : ""}"
                      @click=${() => this._openMediaPopup({ entityId, label: a.label })}
                    >
                      <ha-icon icon="${a.isTv ? "mdi:television" : "mdi:speaker"}"></ha-icon>
                      <span>${a.label}: ${title}</span>
                    </button>
                  `;
                })}
              </div>
            `
          : ""}

        ${locks.length > 0 || contacts.length > 0 || windows.length > 0
          ? html`
              <div class="section-label">Openings & Security</div>
              <div class="chip-grid">
                ${locks.map((lk) => {
                  const s = states[lk];
                  const locked = s?.state === "locked";
                  return html`
                    <button
                      class="entity-chip ${locked ? "ok" : "warn"}"
                      @click=${() => this._toggleLock(lk)}
                    >
                      <ha-icon
                        icon="${locked ? "mdi:lock" : "mdi:lock-open-variant"}"
                      ></ha-icon>
                      <span>${s?.attributes?.friendly_name || lk}: ${s?.state || "?"}</span>
                    </button>
                  `;
                })}
                ${contacts.map((cid) => {
                  const s = states[cid];
                  const open = s?.state === "on";
                  return html`
                    <button
                      class="entity-chip ${open ? "warn" : "ok"}"
                      @click=${() => _fireMoreInfo(this, cid)}
                    >
                      <ha-icon
                        icon="${open ? "mdi:door-open" : "mdi:door-closed"}"
                      ></ha-icon>
                      <span>${s?.attributes?.friendly_name || cid}: ${open ? "Open" : "Closed"}</span>
                    </button>
                  `;
                })}
                ${windows.map((wid) => {
                  const s = states[wid];
                  const open = s?.state === "on";
                  return html`
                    <button
                      class="entity-chip ${open ? "warn" : "ok"}"
                      @click=${() => _fireMoreInfo(this, wid)}
                    >
                      <ha-icon
                        icon="${open ? "mdi:window-open-variant" : "mdi:window-closed-variant"}"
                      ></ha-icon>
                      <span>${s?.attributes?.friendly_name || wid}: ${open ? "Open" : "Closed"}</span>
                    </button>
                  `;
                })}
              </div>
            `
          : ""}
      </div>
    `;

    if (this._isMobile) {
      return html`
        <dialog
          class="mobile-popup-dialog"
          @cancel=${(e) => {
            e.preventDefault();
            this._closePopup();
          }}
          @click=${(e) => {
            if (e.target === e.currentTarget) this._backdropClose();
          }}
        >
          <div
            class="mobile-sheet"
            @click=${(e) => e.stopPropagation()}
            @touchstart=${(e) => this._onSheetTouchStart(e)}
            @touchmove=${(e) => this._onSheetTouchMove(e)}
            @touchend=${() => this._onSheetTouchEnd()}
            @touchcancel=${() => this._onSheetTouchEnd()}
          >
            ${inner}
          </div>
        </dialog>
      `;
    }

    return html`
      <div class="side-panel-dock">
        <div class="popup-dialog" @click=${(e) => e.stopPropagation()}>
          ${inner}
        </div>
      </div>
    `;
  }

  static get styles() {
    return css`
      :host {
        display: block;
        container-type: inline-size;
        --home3d-bg-top: #cfe5ff;
        --home3d-bg-mid: #e6f0fa;
        --home3d-bg-bot: #d5e2d0;
      }

      :host([data-dusk]) {
        --home3d-bg-top: #314169;
        --home3d-bg-mid: #8b6a7a;
        --home3d-bg-bot: #e3a27a;
      }

      :host([data-night]) {
        --home3d-bg-top: #0c1426;
        --home3d-bg-mid: #162238;
        --home3d-bg-bot: #1a2433;
      }

      .home3d-card {
        position: relative;
        overflow: hidden;
        padding: 0;
        border-radius: var(--ha-card-border-radius, 24px);
        background: var(--md-sys-color-surface-container, var(--card-background-color, #ffffff));
        color: var(--md-sys-color-on-surface, var(--primary-text-color, #1a1c1e));
        border: 1px solid var(--md-sys-color-outline-variant, rgba(128, 128, 128, 0.18));
      }

      .viewport {
        position: relative;
        width: 100%;
        min-height: 320px;
        --home3d-avail-height: calc(
          100dvh - var(--header-height, 56px) - var(--passable-navbar-bottom-offset, 0px) - var(--home3d-bottom-offset, 0px) - 16px
        );
        background: linear-gradient(
          180deg,
          var(--home3d-bg-top) 0%,
          var(--home3d-bg-mid) 58%,
          var(--home3d-bg-bot) 100%
        );
        transition: background 0.6s var(--md-sys-motion-expressive-effects, ease);
        user-select: none;
        touch-action: none;
      }

      .canvas-stage {
        position: absolute;
        inset: 0;
      }

      .error-overlay {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        background: var(--md-sys-color-surface-container-high, rgba(255, 255, 255, 0.92));
        color: var(--md-sys-color-error, #ba1a1a);
        z-index: 20;
      }

      .hud-top {
        position: absolute;
        top: 12px;
        left: 12px;
        right: 12px;
        z-index: 7;
        pointer-events: none;
      }

      .summary-strip-main {
        pointer-events: auto;
        display: flex;
        align-items: center;
        flex-wrap: nowrap;
        gap: 8px;
        padding: 6px 8px 6px 12px;
        border-radius: 999px;
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container, var(--card-background-color, #ffffff)) 94%,
          transparent
        );
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
      }

      .hero-zone-title-row {
        display: flex;
        align-items: center;
        flex-wrap: nowrap;
        gap: 6px;
        min-width: 0;
        overflow: hidden;
        flex: 1 1 auto;
      }

      .title-icon {
        --mdc-icon-size: 18px;
        color: var(--md-sys-color-primary, #0284c7);
        flex-shrink: 0;
      }

      .card-title {
        font-size: 14px;
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .strip-chips {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }

      .status-chip {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 3px 8px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        background: var(--md-sys-color-surface-container-highest, rgba(128, 128, 128, 0.14));
        color: var(--md-sys-color-on-surface, inherit);
        --mdc-icon-size: 14px;
      }

      .status-chip.chip-warm {
        background: rgba(245, 158, 11, 0.22);
        color: #b45309;
      }

      .status-chip.chip-alert {
        background: rgba(239, 68, 68, 0.2);
        color: #b91c1c;
      }

      .status-chip.chip-outage {
        border: 1px solid rgba(239, 68, 68, 0.58);
        background: rgba(239, 68, 68, 0.22);
        color: var(--md-sys-color-error, #dc2626);
        cursor: pointer;
        font-family: inherit;
        white-space: nowrap;
        animation: outageChipPulse 2.0s ease-in-out infinite;
        transition: background 0.18s var(--md-sys-motion-expressive-effects, ease),
          transform 0.15s var(--md-sys-motion-expressive-spatial, ease);
      }

      .status-chip.chip-outage:hover {
        background: rgba(239, 68, 68, 0.32);
      }

      .status-chip.chip-outage:active {
        transform: scale(0.95);
      }

      @keyframes outageChipPulse {
        0%, 100% {
          box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.42);
          opacity: 1;
        }
        50% {
          box-shadow: 0 0 11px 2px rgba(239, 68, 68, 0.52);
          opacity: 0.92;
        }
      }

      .status-chip.chip-storm {
        border: 1px solid rgba(56, 189, 248, 0.5);
        background: rgba(56, 189, 248, 0.22);
        color: var(--md-sys-color-primary, #0284c7);
        cursor: pointer;
        font-family: inherit;
        white-space: nowrap;
        animation: stormChipPulse 2.6s ease-in-out infinite;
        transition: background 0.18s var(--md-sys-motion-expressive-effects, ease),
          transform 0.15s var(--md-sys-motion-expressive-spatial, ease);
      }

      .status-chip.chip-storm:hover {
        background: rgba(56, 189, 248, 0.32);
      }

      .status-chip.chip-storm:active {
        transform: scale(0.95);
      }

      @keyframes stormChipPulse {
        0%, 100% {
          box-shadow: 0 0 0 0 rgba(56, 189, 248, 0.35);
          opacity: 1;
        }
        50% {
          box-shadow: 0 0 10px 2px rgba(56, 189, 248, 0.45);
          opacity: 0.92;
        }
      }

      .strip-actions {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }

      .icon-circle-btn {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        background: var(--md-sys-color-surface-container-high, rgba(128, 128, 128, 0.14));
        color: var(--md-sys-color-on-surface, inherit);
        --mdc-icon-size: 17px;
        transition: background 0.2s var(--md-sys-motion-expressive-spatial, ease),
          transform 0.15s var(--md-sys-motion-expressive-spatial, ease);
      }

      .icon-circle-btn.active {
        background: var(--md-sys-color-primary, #0284c7);
        color: var(--md-sys-color-on-primary, #ffffff);
      }

      .icon-circle-btn:active {
        transform: scale(0.92);
      }

      .hud-compass {
        position: absolute;
        top: 64px;
        left: 12px;
        width: 44px;
        height: 44px;
        border-radius: 50%;
        border: 1px solid var(--md-sys-color-outline-variant, rgba(128, 128, 128, 0.24));
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container, #ffffff) 92%,
          transparent
        );
        color: var(--md-sys-color-on-surface, #1a1c1e);
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.14);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        z-index: 7;
        transition: transform 0.15s var(--md-sys-motion-expressive-spatial, ease);
      }

      .hud-compass:active {
        transform: scale(0.92);
      }

      .compass-dial {
        position: relative;
        width: 34px;
        height: 34px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        will-change: transform;
      }

      .compass-n {
        position: absolute;
        top: -1px;
        font-size: 9px;
        font-weight: 800;
        color: #dc2626;
        line-height: 1;
      }

      .compass-needle-n {
        position: absolute;
        top: 9px;
        width: 0;
        height: 0;
        border-left: 3.5px solid transparent;
        border-right: 3.5px solid transparent;
        border-bottom: 9px solid #dc2626;
      }

      .compass-needle-s {
        position: absolute;
        bottom: 7px;
        width: 0;
        height: 0;
        border-left: 3.5px solid transparent;
        border-right: 3.5px solid transparent;
        border-top: 9px solid currentColor;
        opacity: 0.42;
      }

      .floating-media-layer {
        position: absolute;
        inset: 0;
        pointer-events: none;
        z-index: 5;
      }

      .media-anchor {
        position: absolute;
        left: 0;
        top: 0;
        display: none;
        pointer-events: auto;
        will-change: transform;
      }

      .media-card {
        align-items: center;
        gap: 7px;
        max-width: 196px;
        padding: 5px 7px 5px 5px;
        border-radius: 14px;
        border: 1px solid rgba(128, 128, 128, 0.24);
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container-high, #ffffff) 95%,
          transparent
        );
        color: var(--md-sys-color-on-surface, #1a1c1e);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
        cursor: pointer;
      }

      .media-card.is-playing {
        border-color: color-mix(in srgb, var(--md-sys-color-primary, #0284c7) 65%, transparent);
      }

      .media-art,
      .media-art-fallback {
        width: 30px;
        height: 30px;
        border-radius: 8px;
        flex-shrink: 0;
        object-fit: cover;
      }

      .media-art-fallback {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: var(--md-sys-color-secondary-container, rgba(2, 132, 199, 0.16));
        color: var(--md-sys-color-on-secondary-container, #0284c7);
        --mdc-icon-size: 16px;
      }

      .media-meta {
        display: flex;
        flex-direction: column;
        min-width: 0;
        max-width: 112px;
      }

      .media-title-row {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
      }

      .media-title {
        font-size: 11px;
        font-weight: 700;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .media-group-badge {
        font-size: 9px;
        font-weight: 800;
        padding: 1px 4px;
        border-radius: 999px;
        background: var(--md-sys-color-primary, #0284c7);
        color: var(--md-sys-color-on-primary, #ffffff);
        flex-shrink: 0;
      }

      .media-sub {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 10px;
        opacity: 0.74;
        min-width: 0;
      }

      .media-artist {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .media-eq {
        display: inline-flex;
        align-items: flex-end;
        gap: 1.5px;
        height: 9px;
        flex-shrink: 0;
      }

      .media-eq i {
        display: block;
        width: 2px;
        height: 4px;
        border-radius: 2px;
        background: var(--md-sys-color-primary, #0284c7);
        animation: home3d-eq 0.9s ease-in-out infinite;
      }

      .media-eq i:nth-child(2) {
        animation-delay: 0.2s;
      }

      .media-eq i:nth-child(3) {
        animation-delay: 0.4s;
      }

      @keyframes home3d-eq {
        0%, 100% { height: 3px; }
        50% { height: 9px; }
      }

      .media-pp-btn {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        border: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        cursor: pointer;
        background: var(--md-sys-color-secondary-container, rgba(2, 132, 199, 0.16));
        color: var(--md-sys-color-on-secondary-container, #0284c7);
        --mdc-icon-size: 14px;
        padding: 0;
      }

      .media-pin {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 1px solid rgba(128, 128, 128, 0.28);
        align-items: center;
        justify-content: center;
        padding: 0;
        cursor: pointer;
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container, #ffffff) 90%,
          transparent
        );
        color: var(--md-sys-color-on-surface-variant, #475569);
        --mdc-icon-size: 13px;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
      }

      .media-pin.is-follower {
        width: 20px;
        height: 20px;
        color: var(--md-sys-color-primary, #0284c7);
        border-color: color-mix(in srgb, var(--md-sys-color-primary, #0284c7) 48%, transparent);
        --mdc-icon-size: 11px;
      }

      .sun-panel-wrap {
        position: absolute;
        bottom: 64px;
        left: 12px;
        right: 12px;
        display: flex;
        justify-content: center;
        pointer-events: none;
        z-index: 7;
      }

      .sun-panel {
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 6px 12px;
        border-radius: 999px;
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container, #ffffff) 94%,
          transparent
        );
        border: 1px solid var(--md-sys-color-outline-variant, rgba(128, 128, 128, 0.2));
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
        font-size: 11px;
        font-weight: 700;
        max-width: min(480px, 94%);
      }

      .sun-edge {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        white-space: nowrap;
        opacity: 0.76;
        --mdc-icon-size: 14px;
      }

      .sun-now {
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        min-width: 58px;
        text-align: center;
        color: var(--md-sys-color-primary, #0284c7);
      }

      .sun-slider {
        width: 140px;
        accent-color: var(--md-sys-color-primary, #0284c7);
        cursor: pointer;
      }

      .sun-live-btn {
        border: none;
        border-radius: 999px;
        padding: 3px 9px;
        font-size: 10px;
        font-weight: 700;
        cursor: pointer;
        background: var(--md-sys-color-primary, #0284c7);
        color: var(--md-sys-color-on-primary, #ffffff);
      }

      .label-layer {
        position: absolute;
        inset: 0;
        pointer-events: none;
        z-index: 4;
      }

      .room-pill {
        position: absolute;
        left: 0;
        top: 0;
        display: none;
        will-change: transform;
        pointer-events: auto;
        align-items: center;
        gap: 5px;
        padding: 3px 9px;
        border-radius: 999px;
        border: 1px solid rgba(128, 128, 128, 0.22);
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container-high, #ffffff) 95%,
          transparent
        );
        color: var(--md-sys-color-on-surface, #1a1c1e);
        font-size: 11px;
        font-weight: 600;
        white-space: nowrap;
        cursor: pointer;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
      }

      .room-pill.is-lit {
        border-color: rgba(245, 158, 11, 0.65);
      }

      .room-pill:hover {
        filter: brightness(0.96);
      }

      .motion-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #22c55e;
      }

      .pill-temp {
        opacity: 0.78;
        font-variant-numeric: tabular-nums;
      }

      .heatmap-legend-wrap {
        position: absolute;
        bottom: 64px;
        left: 12px;
        right: 12px;
        display: flex;
        justify-content: center;
        pointer-events: none;
        z-index: 7;
      }

      .heatmap-legend {
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 5px 10px 5px 12px;
        border-radius: 999px;
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container, var(--card-background-color, #ffffff)) 94%,
          transparent
        );
        color: var(--md-sys-color-on-surface, var(--primary-text-color, #1a1c1e));
        border: 1px solid var(--md-sys-color-outline-variant, rgba(128, 128, 128, 0.18));
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.14);
        font-size: 11px;
        font-weight: 700;
      }

      .hm-temp {
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .hm-bar {
        width: 112px;
        height: 8px;
        border-radius: 999px;
        background: linear-gradient(
          90deg,
          #1d63dc 0%,
          #14b8c4 25%,
          #28c76f 50%,
          #f59e0b 75%,
          #ef4444 100%
        );
      }

      .hm-ctrl-btn {
        border: none;
        border-radius: 999px;
        padding: 3px 8px;
        font-size: 10px;
        font-weight: 700;
        cursor: pointer;
        background: var(--md-sys-color-surface-container-high, rgba(128, 128, 128, 0.14));
        color: var(--md-sys-color-on-surface, inherit);
        transition: background 0.2s var(--md-sys-motion-expressive-spatial, ease),
          color 0.2s var(--md-sys-motion-expressive-effects, ease);
      }

      .hm-ctrl-btn.active {
        background: var(--md-sys-color-primary, #0284c7);
        color: var(--md-sys-color-on-primary, #ffffff);
      }

      .hm-icon-btn {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        background: var(--md-sys-color-surface-container-high, rgba(128, 128, 128, 0.14));
        color: var(--md-sys-color-on-surface, inherit);
        --mdc-icon-size: 14px;
        transition: background 0.2s var(--md-sys-motion-expressive-spatial, ease),
          color 0.2s var(--md-sys-motion-expressive-effects, ease);
      }

      .hm-icon-btn.active {
        background: var(--md-sys-color-primary, #0284c7);
        color: var(--md-sys-color-on-primary, #ffffff);
      }

      .hud-bottom {
        position: absolute;
        bottom: 12px;
        left: 12px;
        right: 12px;
        display: flex;
        justify-content: center;
        pointer-events: none;
        z-index: 7;
      }

      .floor-bar {
        pointer-events: auto;
        display: flex;
        align-items: center;
        gap: 4px;
        max-width: 100%;
        overflow-x: auto;
        scrollbar-width: none;
        padding: 5px;
        border-radius: 999px;
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container, var(--card-background-color, #ffffff)) 94%,
          transparent
        );
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
      }

      .floor-bar::-webkit-scrollbar {
        display: none;
      }

      .floor-pill {
        border: none;
        background: transparent;
        color: var(--md-sys-color-on-surface-variant, inherit);
        display: inline-flex;
        align-items: center;
        flex-shrink: 0;
        white-space: nowrap;
        gap: 5px;
        padding: 7px 12px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        --mdc-icon-size: 16px;
        transition: background 0.2s var(--md-sys-motion-expressive-spatial, ease),
          color 0.2s var(--md-sys-motion-expressive-effects, ease);
      }

      .floor-pill.active {
        background: var(--md-sys-color-primary, #0284c7);
        color: var(--md-sys-color-on-primary, #ffffff);
      }

      .floor-label-short {
        display: none;
      }

      @container (max-width: 560px) {
        .floor-label-full {
          display: none;
        }
        .floor-label-short {
          display: inline;
        }
        .floor-pill {
          padding: 7px 9px;
        }
      }

      @container (max-width: 520px) {
        .storm-chip-label,
        .power-chip-label {
          display: none;
        }
      }

      @container (max-width: 480px) {
        .heatmap-legend-wrap {
        position: absolute;
        bottom: 64px;
        left: 12px;
        right: 12px;
        display: flex;
        justify-content: center;
        pointer-events: none;
        z-index: 7;
      }

      .heatmap-legend {
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 5px 10px 5px 12px;
        border-radius: 999px;
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container, var(--card-background-color, #ffffff)) 94%,
          transparent
        );
        color: var(--md-sys-color-on-surface, var(--primary-text-color, #1a1c1e));
        border: 1px solid var(--md-sys-color-outline-variant, rgba(128, 128, 128, 0.18));
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.14);
        font-size: 11px;
        font-weight: 700;
      }

      .hm-temp {
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .hm-bar {
        width: 112px;
        height: 8px;
        border-radius: 999px;
        background: linear-gradient(
          90deg,
          #1d63dc 0%,
          #14b8c4 25%,
          #28c76f 50%,
          #f59e0b 75%,
          #ef4444 100%
        );
      }

      .hm-ctrl-btn {
        border: none;
        border-radius: 999px;
        padding: 3px 8px;
        font-size: 10px;
        font-weight: 700;
        cursor: pointer;
        background: var(--md-sys-color-surface-container-high, rgba(128, 128, 128, 0.14));
        color: var(--md-sys-color-on-surface, inherit);
        transition: background 0.2s var(--md-sys-motion-expressive-spatial, ease),
          color 0.2s var(--md-sys-motion-expressive-effects, ease);
      }

      .hm-ctrl-btn.active {
        background: var(--md-sys-color-primary, #0284c7);
        color: var(--md-sys-color-on-primary, #ffffff);
      }

      .hm-icon-btn {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        background: var(--md-sys-color-surface-container-high, rgba(128, 128, 128, 0.14));
        color: var(--md-sys-color-on-surface, inherit);
        --mdc-icon-size: 14px;
        transition: background 0.2s var(--md-sys-motion-expressive-spatial, ease),
          color 0.2s var(--md-sys-motion-expressive-effects, ease);
      }

      .hm-icon-btn.active {
        background: var(--md-sys-color-primary, #0284c7);
        color: var(--md-sys-color-on-primary, #ffffff);
      }

      .hud-bottom {
          bottom: 10px;
          left: 8px;
          right: 8px;
        }
        .floor-bar {
          gap: 2px;
          padding: 4px;
        }
        .floor-pill {
          padding: 6px 8px;
          gap: 3px;
          font-size: 11px;
          --mdc-icon-size: 15px;
        }
      }

      @media (max-width: 768px) {
        .viewport {
          max-height: var(--home3d-avail-height);
        }
      }

      @container (max-width: 420px) {
        .strip-secondary-metric {
          display: none;
        }
      }

      /* M3 Expressive Side-Docked Popup Panel (leaves the 3D home unobstructed!) */
      .side-panel-dock {
        position: absolute;
        top: 64px;
        right: 12px;
        bottom: 68px;
        width: min(390px, 44%);
        display: flex;
        flex-direction: column;
        justify-content: flex-start;
        align-items: stretch;
        pointer-events: none;
        z-index: 30;
      }

      .popup-dialog {
        pointer-events: auto;
        width: 100%;
        max-height: 100%;
        overflow-y: auto;
        border-radius: 26px;
        background: color-mix(
          in srgb,
          var(--md-sys-color-surface-container-high, var(--card-background-color, #ffffff)) 96%,
          transparent
        );
        color: var(--md-sys-color-on-surface, var(--primary-text-color, #1a1c1e));
        border: 1px solid var(--md-sys-color-outline-variant, rgba(128, 128, 128, 0.2));
        box-shadow: 0 12px 36px rgba(0, 0, 0, 0.28);
        display: flex;
        flex-direction: column;
      }

      .popup-dialog-card {
        width: 100%;
        max-height: 100%;
      }

      @container (max-width: 640px) {
        .side-panel-dock {
          top: auto;
          left: 8px;
          right: 8px;
          bottom: 66px;
          width: auto;
          max-height: 58%;
        }
      }

      .popup-card-host {
        padding: 8px 14px 16px;
        overflow-y: auto;
        flex: 1 1 auto;
        min-height: 0;
      }

      /* Mobile Top-Layer Native <dialog> M3 Expressive Bottom Sheet */
      .mobile-popup-dialog {
        padding: 0;
        border: none;
        background: transparent;
        max-width: 100vw;
        max-height: 100dvh;
        width: 100vw;
        margin: 0;
        overflow: visible;
      }

      .mobile-popup-dialog[open] {
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        align-items: stretch;
        height: 100dvh;
      }

      .mobile-popup-dialog::backdrop {
        background: rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
      }

      .mobile-sheet {
        width: 100%;
        max-height: 88dvh;
        display: flex;
        flex-direction: column;
        border-radius: 28px 28px 0 0;
        overflow: hidden;
        background: var(--md-sys-color-surface-container-high, var(--card-background-color, #ffffff));
        color: var(--md-sys-color-on-surface, var(--primary-text-color, #1a1c1e));
        box-shadow: 0 -8px 32px rgba(0, 0, 0, 0.28);
        padding-bottom: env(safe-area-inset-bottom, 0px);
        animation: home3d-sheet-in 0.34s var(--md-sys-motion-expressive-spatial, ease) both;
      }

      @keyframes home3d-sheet-in {
        from {
          transform: translateY(36px);
          opacity: 0;
        }
        to {
          transform: translateY(0);
          opacity: 1;
        }
      }

      .sheet-drag-handle {
        width: 38px;
        height: 4px;
        border-radius: 999px;
        background: var(--md-sys-color-outline-variant, rgba(128, 128, 128, 0.42));
        margin: 10px auto 2px;
        flex-shrink: 0;
        touch-action: none;
      }

      .mobile-sheet .popup-header {
        touch-action: none;
      }

      .mobile-sheet .popup-card-host,
      .mobile-sheet .popup-body {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
      }

      .popup-header {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 14px 16px;
        border-bottom: 1px solid var(--md-sys-color-outline-variant, rgba(128, 128, 128, 0.16));
      }

      .close-button {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        border: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        background: var(--md-sys-color-surface-container-highest, rgba(128, 128, 128, 0.14));
        color: var(--md-sys-color-on-surface, inherit);
        --mdc-icon-size: 20px;
      }

      .popup-title-wrap {
        flex: 1 1 auto;
        min-width: 0;
      }

      .popup-title {
        font-size: 17px;
        font-weight: 700;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .popup-subtitle {
        font-size: 12px;
        opacity: 0.72;
      }

      .popup-header-actions {
        display: flex;
        gap: 6px;
        flex-shrink: 0;
      }

      .mini-tonal-btn {
        border: none;
        border-radius: 999px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        background: var(--md-sys-color-secondary-container, rgba(2, 132, 199, 0.14));
        color: var(--md-sys-color-on-secondary-container, #0284c7);
      }

      .popup-body {
        padding: 14px 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .section-label {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        opacity: 0.65;
      }

      .light-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .light-item-row {
        padding: 10px 12px;
        border-radius: 18px;
        background: var(--md-sys-color-surface-container, rgba(128, 128, 128, 0.08));
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .light-row-top {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .light-toggle-btn {
        width: 34px;
        height: 34px;
        border-radius: 50%;
        border: none;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: var(--md-sys-color-surface-container-highest, rgba(128, 128, 128, 0.18));
        color: var(--md-sys-color-on-surface, inherit);
        --mdc-icon-size: 18px;
      }

      .light-toggle-btn.on {
        background: rgba(245, 158, 11, 0.25);
        color: #d97706;
      }

      .light-name {
        flex: 1;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .light-pct {
        font-size: 12px;
        font-weight: 600;
        opacity: 0.72;
        font-variant-numeric: tabular-nums;
      }

      .slider-track {
        position: relative;
        height: 20px;
        border-radius: 999px;
        background: var(--md-sys-color-surface-container-highest, rgba(128, 128, 128, 0.2));
        overflow: hidden;
      }

      .slider-fill {
        position: absolute;
        top: 0;
        bottom: 0;
        left: 0;
        background: var(--md-sys-color-primary, #0284c7);
        border-radius: 999px;
        pointer-events: none;
      }

      .dimmer-range {
        position: relative;
        width: 100%;
        height: 100%;
        margin: 0;
        opacity: 0;
        cursor: pointer;
      }

      .chip-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .entity-chip {
        border: none;
        border-radius: 14px;
        padding: 7px 10px;
        font-size: 12px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        --mdc-icon-size: 16px;
      }

      .entity-chip.ok {
        background: rgba(34, 197, 94, 0.16);
        color: #15803d;
      }

      .entity-chip.warn {
        background: rgba(245, 158, 11, 0.22);
        color: #b45309;
      }

      .empty-note {
        font-size: 13px;
        opacity: 0.65;
      }

      @media (prefers-reduced-motion: reduce) {
        .viewport,
        .icon-circle-btn,
        .hud-compass,
        .room-pill,
        .floor-pill,
        .hm-ctrl-btn,
        .hm-icon-btn,
        .media-eq i,
        .status-chip.chip-outage,
        .status-chip.chip-storm,
        .mobile-sheet {
          transition: none !important;
          animation: none !important;
        }
      }
    `;
  }
}

class PassableHome3DCardEditor extends LitElement {
  static get properties() {
    return {
      hass: { type: Object },
      _config: { state: true },
    };
  }

  setConfig(config) {
    this._config = { ...config };
  }

  _update(key, value) {
    const next = { ...(this._config || {}), [key]: value };
    this._config = next;
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: next },
        bubbles: true,
        composed: true,
      })
    );
  }

  render() {
    const c = this._config || {};
    return html`
      <div class="editor-grid">
        <label>
          <span>Title</span>
          <input
            type="text"
            placeholder="Home Title"
            .value=${c.title || ""}
            @input=${(e) => this._update("title", e.target.value)}
          />
        </label>
        <label>
          <span>Default View</span>
          <select
            .value=${c.default_view || "exterior"}
            @change=${(e) => this._update("default_view", e.target.value)}
          >
            ${VIEW_OPTIONS.map(
              (v) => html`<option value=${v.id}>${v.label}</option>`
            )}
          </select>
        </label>
        <label>
          <span>Height (px)</span>
          <input
            type="number"
            min="320"
            max="1200"
            .value=${typeof c.height === "number" ? String(c.height) : "540"}
            @change=${(e) => this._update("height", Number(e.target.value))}
          />
        </label>
        <label>
          <span>Quality</span>
          <select
            .value=${c.quality || "auto"}
            @change=${(e) => this._update("quality", e.target.value)}
          >
            <option value="auto">Auto</option>
            <option value="low">Low (RPi / Wallpanel)</option>
            <option value="high">High</option>
          </select>
        </label>
        <label>
          <span>Lighting Mode</span>
          <select
            .value=${c.lighting_mode || "auto"}
            @change=${(e) => this._update("lighting_mode", e.target.value)}
          >
            <option value="auto">Auto (Follow Sun)</option>
            <option value="day">Day</option>
            <option value="night">Night</option>
          </select>
        </label>
        <label class="row">
          <input
            type="checkbox"
            .checked=${c.show_labels !== false}
            @change=${(e) => this._update("show_labels", e.target.checked)}
          />
          <span>Show Room Labels</span>
        </label>
        <label class="row">
          <input
            type="checkbox"
            .checked=${Boolean(c.show_heatmap)}
            @change=${(e) => this._update("show_heatmap", e.target.checked)}
          />
          <span>Temperature Heatmap</span>
        </label>
        <label>
          <span>Heatmap Scale</span>
          <select
            .value=${c.heatmap_scale || "adaptive"}
            @change=${(e) => this._update("heatmap_scale", e.target.value)}
          >
            <option value="adaptive">Adaptive (Auto Min/Max)</option>
            <option value="fixed">Fixed (58°F – 80°F)</option>
          </select>
        </label>
        <label class="row">
          <input
            type="checkbox"
            .checked=${c.show_heatmap_pins !== false}
            @change=${(e) => this._update("show_heatmap_pins", e.target.checked)}
          />
          <span>Show Sensor Pins</span>
        </label>
        <label class="row">
          <input
            type="checkbox"
            .checked=${c.enable_shadows !== false}
            @change=${(e) => this._update("enable_shadows", e.target.checked)}
          />
          <span>Enable Shadows</span>
        </label>
        <label>
          <span>Tree Season</span>
          <select
            .value=${c.season || "auto"}
            @change=${(e) => this._update("season", e.target.value)}
          >
            <option value="auto">Auto (New England)</option>
            <option value="winter">Winter (Bare)</option>
            <option value="spring">Spring</option>
            <option value="summer">Summer</option>
            <option value="fall">Fall Foliage</option>
          </select>
        </label>
        <label class="row">
          <input
            type="checkbox"
            .checked=${c.show_compass !== false}
            @change=${(e) => this._update("show_compass", e.target.checked)}
          />
          <span>Show Compass & Sun Arc</span>
        </label>
        <label class="row">
          <input
            type="checkbox"
            .checked=${c.show_floating_media !== false}
            @change=${(e) => this._update("show_floating_media", e.target.checked)}
          />
          <span>Show Floating Media Boxes</span>
        </label>
        <label class="row">
          <input
            type="checkbox"
            .checked=${c.show_vehicles !== false}
            @change=${(e) => this._update("show_vehicles", e.target.checked)}
          />
          <span>Show Driveway Vehicles</span>
        </label>
        <label class="row">
          <input
            type="checkbox"
            .checked=${c.show_camera_fov !== false}
            @change=${(e) => this._update("show_camera_fov", e.target.checked)}
          />
          <span>Show Camera FOV Cones</span>
        </label>
        <label class="row">
          <input
            type="checkbox"
            .checked=${c.show_weather !== false}
            @change=${(e) => this._update("show_weather", e.target.checked)}
          />
          <span>Show Weather Effects</span>
        </label>
        <label>
          <span>Kiosk Idle Return (seconds, 0 = off)</span>
          <input
            type="number"
            min="0"
            max="600"
            .value=${String(c.kiosk_idle_seconds ?? 0)}
            @change=${(e) => this._update("kiosk_idle_seconds", Number(e.target.value))}
          />
        </label>
      </div>
    `;
  }

  static get styles() {
    return css`
      .editor-grid {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 8px 0;
      }
      label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 13px;
        font-weight: 500;
      }
      label.row {
        flex-direction: row;
        align-items: center;
        gap: 8px;
      }
      input[type="text"],
      input[type="number"],
      select {
        padding: 8px 10px;
        border-radius: 10px;
        border: 1px solid var(--md-sys-color-outline-variant, rgba(128, 128, 128, 0.35));
        background: var(--md-sys-color-surface-container, var(--card-background-color, #ffffff));
        color: var(--md-sys-color-on-surface, inherit);
        font-size: 14px;
      }
    `;
  }
}

if (!customElements.get("passable-home-3d-card")) {
  customElements.define("passable-home-3d-card", PassableHome3DCard);
}
if (!customElements.get("passable-home-3d-card-editor")) {
  customElements.define("passable-home-3d-card-editor", PassableHome3DCardEditor);
}

window.customCards = window.customCards || [];
window.customCards.push({
  type: "passable-home-3d-card",
  name: "Passable Home 3D Card",
  description:
    "Interactive Material 3 Expressive 3D floor plan and exterior model built from CubiCasa data.",
  preview: true,
});
