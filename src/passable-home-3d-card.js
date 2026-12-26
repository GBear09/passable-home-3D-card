/**
 * Passable Home 3D Card
 * Version: 1.5.0
 *
 * Interactive Material 3 Expressive Three.js 3D Home Assistant Lovelace card
 * generated from CubiCasa floor plan geometry (PropertyData_0.json) and wired
 * to real Home Assistant areas, lights, locks, windows, climate, and cameras.
 */

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import houseData from "./house-data.json";
import interiorOverrides from "./interior-overrides.json";
import { HouseScene } from "./scene-builder.js";

const CARD_VERSION = "1.8.0";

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
    this._camAnim = null;
    this._resizeObserver = null;
    this._needsRender = false;
    this._isRenderingFrame = false;
    this._labelCache = new Map();
    this._labelsPendingDom = false;
    this._lastLabelStateSig = "";
    this._projVec = new THREE.Vector3();
    this._lastW = 0;
    this._lastH = 0;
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

    this._config = {
      title: config.title || "",
      default_view: config.default_view || "exterior",
      height,
      quality,
      render_scale: renderScale,
      bottom_offset: bottomOffset,
      animate_lights: config.animate_lights !== false,
      string_light_colors: config.string_light_colors || null,
      show_labels: config.show_labels !== false,
      show_heatmap: Boolean(config.show_heatmap),
      heatmap_scale: config.heatmap_scale === "fixed" ? "fixed" : "adaptive",
      show_heatmap_pins: config.show_heatmap_pins !== false,
      include_msr2: Boolean(config.include_msr2),
      heatmap_sensors: Array.isArray(config.heatmap_sensors) ? config.heatmap_sensors : null,
      lighting_mode: config.lighting_mode || "auto",
      enable_shadows: config.enable_shadows !== false,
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
    this._labelCache.clear();
    this._lastLabelStateSig = "";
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

  _applyPixelRatio(w, h) {
    if (!this._renderer) return;
    const dpr = window.devicePixelRatio || 1;
    const isLow = this._config.quality === "low";
    const scale = this._config.render_scale || (isLow ? 0.68 : 1.0);
    let targetDpr;
    if (isLow) {
      targetDpr = Math.min(dpr, 1) * scale;
    } else if (this._config.quality === "high") {
      targetDpr = Math.min(dpr, 2) * scale;
    } else {
      // Auto: preserve crisp Retina sharpness on phones/smaller cards while capping massive full-screen desktop framebuffers (~1.65M px)
      const budgetDpr = Math.sqrt(1650000 / Math.max(1, w * h));
      targetDpr = Math.max(0.85, Math.min(dpr, 1.5, budgetDpr)) * scale;
    }
    this._renderer.setPixelRatio(targetDpr);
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
    let sig = `${this._activeView}|${this._lightingMode}|${this._heatmap ? 1 : 0}|${this._heatmapScale}|${this._showHeatmapPins ? 1 : 0}`;
    for (let i = 0; i < this._trackedEntityIds.length; i++) {
      const id = this._trackedEntityIds[i];
      const s = states[id];
      if (!s) continue;
      const a = s.attributes;
      sig += `;${id}=${s.state}`;
      if (a) {
        if (a.brightness !== undefined) sig += `b${a.brightness}`;
        if (a.color_temp_kelvin !== undefined) sig += `k${a.color_temp_kelvin}`;
        if (Array.isArray(a.rgb_color)) sig += `r${a.rgb_color[0]},${a.rgb_color[1]},${a.rgb_color[2]}`;
        if (Array.isArray(a.hs_color)) sig += `h${a.hs_color[0]},${a.hs_color[1]}`;
        if (a.hvac_action !== undefined) sig += `a${a.hvac_action}`;
        if (a.effect !== undefined) sig += `f${a.effect}`;
        if (a.entity_picture !== undefined) sig += `p${a.entity_picture}`;
        if (id === "sun.sun" && a.elevation !== undefined) sig += `e${a.elevation}`;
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
      const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 280);

      const renderer = new THREE.WebGLRenderer({
        antialias: !isLow,
        alpha: true,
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
      controls.dampingFactor = isLow ? 0.14 : 0.08;
      controls.maxPolarAngle = Math.PI * 0.49;
      controls.minDistance = 12;
      controls.maxDistance = 115;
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
        onAsyncUpdate: () => this._requestRender(),
      });
      scene.add(house.root);

      this._scene = scene;
      this._camera = camera;
      this._renderer = renderer;
      this._controls = controls;
      this._house = house;
      this._trackedEntityIds = this._collectTrackedEntityIds(house);

      // Pointer click vs orbit drag detection
      const dom = renderer.domElement;
      dom.addEventListener("pointerdown", (e) => {
        this._downPos = { x: e.clientX, y: e.clientY };
      });
      // Use the synthesized `click` (not pointerup) so touch taps don't leave a ghost click
      // that lands on the freshly-opened popup backdrop and instantly closes it.
      dom.addEventListener("click", (e) => {
        const dist = Math.hypot(e.clientX - this._downPos.x, e.clientY - this._downPos.y);
        if (dist < 10) {
          this._handleCanvasClick(e);
        }
      });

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

  _switchView(view, animate = true) {
    this._activeView = view;
    if (!this._house || !this._camera || !this._controls) return;
    this._house.setView(view);
    this._syncHeatmapInfo();
    this._markShadowsDirty();
    const preset = this._house.getCameraPreset(view);
    const targetPos = new THREE.Vector3(...preset.pos);
    const targetLook = new THREE.Vector3(...preset.target);

    if (!animate || _prefersReducedMotion()) {
      this._camAnim = null;
      this._camera.position.copy(targetPos);
      this._controls.target.copy(targetLook);
      this._controls.update();
      this._requestRender();
    } else {
      this._camAnim = {
        startTime: performance.now(),
        duration: 520,
        fromPos: this._camera.position.clone(),
        toPos: targetPos,
        fromLook: this._controls.target.clone(),
        toLook: targetLook,
      };
      this._requestRender();
    }
  }

  _syncHass(force = false) {
    if (!this._house) return;
    const sig = this._computeHassSignature(this.hass);
    if (!force && sig && sig === this._lastHassSig) return;
    this._lastHassSig = sig;
    const env = this._house.updateFromHass(this.hass);
    this._syncHeatmapInfo();
    if (this._scene && env) {
      this.toggleAttribute("data-night", Boolean(env.isNight));
      this.toggleAttribute("data-dusk", Boolean(env.isDusk));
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
    this._needsRender = false;
  }

  _renderFrame(now) {
    this._rafId = null;
    if (!this._renderer || !this._scene || !this._camera) return;

    this._isRenderingFrame = true;
    this._needsRender = false;
    let keepGoing = false;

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

    // WLED / Lumary string-light effects & live Roborock robot tracking tick at a capped frame rate
    let skipDraw = false;
    if (this._house) {
      const exteriorView = this._activeView === "exterior" || this._activeView === "back";
      const wantWled = this._house.isAnimating && exteriorView;
      const wantRobot = Boolean(this._house.isRobotAnimating);
      if (wantWled || wantRobot) {
        keepGoing = true;
        const interval = this._config.quality === "low" ? 125 : 50;
        if (now - (this._lastAnimT || 0) >= interval) {
          this._lastAnimT = now;
          this._house.tickAnimations(performance.now());
        } else if (!this._needsRender && !dampingChanged && !this._camAnim) {
          skipDraw = true;
        }
      }
    }

    if (!skipDraw) {
      this._renderer.render(this._scene, this._camera);
      this._updateProjectedLabels();
    }

    this._isRenderingFrame = false;

    if ((keepGoing || this._needsRender) && this._rafId == null) {
      this._rafId = requestAnimationFrame((t) => this._renderFrame(t));
    }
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
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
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
        el.style.display = "none";
        continue;
      }
      const sx = Math.round((this._projVec.x * 0.5 + 0.5) * w);
      const sy = Math.round((-this._projVec.y * 0.5 + 0.5) * h);
      if (sx < 10 || sx > w - 10 || sy < 40 || sy > h - bottomMargin) {
        el.style.display = "none";
        continue;
      }
      el.style.display = "inline-flex";
      el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%)`;
    }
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
    const customCfg = this._resolveCardPopup("room", areaId, null, areaId);
    if (customCfg) {
      this._openCustomPopup(roomName, customCfg);
    } else {
      this._openRoomPopup(areaId, roomName);
    }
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
    return { lightsOn, openWindows, unlockedLocks, avgTemp };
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
          : html`<div class="empty-note">No mapped lights in this room yet.</div>`}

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
        z-index: 5;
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
        z-index: 5;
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
        z-index: 5;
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

      @container (max-width: 480px) {
        .heatmap-legend-wrap {
        position: absolute;
        bottom: 64px;
        left: 12px;
        right: 12px;
        display: flex;
        justify-content: center;
        pointer-events: none;
        z-index: 5;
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
        .room-pill,
        .floor-pill,
        .hm-ctrl-btn,
        .hm-icon-btn,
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
