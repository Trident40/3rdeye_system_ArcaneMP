(() => {
  // src/shared/match.ts
  var ENTITY_TYPES = ["player", "npc", "worldObject", "beast", "character"];
  function isVec3(v) {
    if (!v || typeof v !== "object") return false;
    const o = v;
    return [o.x, o.y, o.z].every((n) => typeof n === "number" && Number.isFinite(n));
  }
  function dist(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  function inSphere(p, center, radius) {
    return dist(p, center) <= radius;
  }
  function inBox(p, center, size, heading = 0) {
    const rad = -heading * Math.PI / 180;
    const dx = p.x - center.x, dy = p.y - center.y;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    return Math.abs(lx) <= size.x / 2 && Math.abs(ly) <= size.y / 2 && Math.abs(p.z - center.z) <= size.z / 2;
  }
  function specMatches(spec, hit) {
    switch (spec.type) {
      case "global":
        return !!hit.entity && (spec.entityType === "any" || spec.entityType === hit.entity.type);
      case "entity":
        return !!hit.entity && spec.ids.includes(hit.entity.id);
      case "model": {
        if (!hit.entity || hit.entity.type !== "worldObject" || !hit.modelPath) return false;
        const m = hit.modelPath.toLowerCase();
        return spec.models.some((x) => spec.match === "contains" ? m.includes(x.toLowerCase()) : m === x.toLowerCase());
      }
      case "levelObject":
        return !!hit.levelObject && spec.keys.includes(hit.levelObject);
      case "sphere":
        if (spec.areaId && hit.areaId !== void 0 && hit.areaId !== spec.areaId) return false;
        return inSphere(hit.location, spec.center, spec.radius);
      case "box":
        if (spec.areaId && hit.areaId !== void 0 && hit.areaId !== spec.areaId) return false;
        return inBox(hit.location, spec.center, spec.size, spec.heading ?? 0);
    }
  }
  function validateSpec(spec, allowModel) {
    if (!spec || typeof spec !== "object") throw new TypeError("arcane-target: target must be an object");
    const s = spec;
    const arr = (v, kind) => {
      if (!Array.isArray(v) || v.length === 0) throw new TypeError(`arcane-target: ${kind} must be a non-empty array`);
      return v;
    };
    switch (s.type) {
      case "global":
        if (s.entityType !== "any" && !ENTITY_TYPES.includes(s.entityType)) throw new TypeError(`arcane-target: unknown entityType "${s.entityType}"`);
        return { type: "global", entityType: s.entityType };
      case "entity":
        return { type: "entity", ids: arr(s.ids, "ids").map((n) => {
          if (!Number.isInteger(n)) throw new TypeError("arcane-target: ids must be integers");
          return n;
        }) };
      case "model":
        if (!allowModel) throw new TypeError("arcane-target: model targets are server-only");
        return { type: "model", models: arr(s.models, "models").map(String), match: s.match === "contains" ? "contains" : "exact" };
      case "levelObject":
        return { type: "levelObject", keys: arr(s.keys, "keys").map(String) };
      case "sphere":
        if (!isVec3(s.center) || !(s.radius > 0)) throw new TypeError("arcane-target: sphere needs center {x,y,z} and radius > 0");
        return { type: "sphere", center: pick(s.center), radius: s.radius, areaId: s.areaId };
      case "box":
        if (!isVec3(s.center) || !isVec3(s.size)) throw new TypeError("arcane-target: box needs center and size {x,y,z}");
        return { type: "box", center: pick(s.center), size: pick(s.size), heading: Number(s.heading) || 0, areaId: s.areaId };
      default:
        throw new TypeError(`arcane-target: unknown target type "${s.type}"`);
    }
  }
  function pick(v) {
    return { x: v.x, y: v.y, z: v.z };
  }
  function normalizeOptions(options, defaultDistance) {
    const list = Array.isArray(options) ? options : [options];
    if (list.length === 0) throw new TypeError("arcane-target: at least one option is required");
    const seen = /* @__PURE__ */ new Set();
    return list.map((o) => {
      if (!o || typeof o.name !== "string" || !o.name) throw new TypeError("arcane-target: every option needs a name");
      if (typeof o.label !== "string" || !o.label) throw new TypeError(`arcane-target: option "${o.name}" needs a label`);
      if (seen.has(o.name)) throw new TypeError(`arcane-target: duplicate option name "${o.name}"`);
      seen.add(o.name);
      return {
        name: o.name,
        label: o.label,
        icon: typeof o.icon === "string" ? o.icon : null,
        distance: typeof o.distance === "number" && o.distance > 0 ? o.distance : defaultDistance,
        order: typeof o.order === "number" ? o.order : 0,
        raw: o
      };
    });
  }
  var KEY_SEP = "";
  var optionKey = (regId, name) => regId + KEY_SEP + name;
  function splitKey(key) {
    const i = key.indexOf(KEY_SEP);
    return i <= 0 ? null : [key.slice(0, i), key.slice(i + 1)];
  }
  function sortOptions(a, b) {
    return a.order - b.order || a.label.localeCompare(b.label);
  }
  var EV = {
    ready: "arcane-target:ready",
    config: "arcane-target:config",
    resolve: "arcane-target:resolve",
    resolved: "arcane-target:resolved",
    select: "arcane-target:select",
    selectResult: "arcane-target:selectResult",
    enabled: "arcane-target:enabled",
    invalidate: "arcane-target:invalidate"
  };
  var DEFAULT_CONFIG = {
    activationKey: "lalt",
    mode: "hold",
    selectKey: "mouse1",
    rayLength: 1500,
    defaultDistance: 300,
    traceIntervalMs: 50,
    traceCharacters: true,
    freezeMovement: false,
    zoneGridCm: 25,
    resolveRatePerSecond: 20,
    distanceToleranceCm: 150,
    canInteractTimeoutMs: 250,
    theme: { eye: "rgba(235,228,210,0.85)", active: "#7fd6ff", text: "#f3ecdc", background: "rgba(18,16,24,0.82)", accent: "#c9a45c" },
    debug: false
  };
  function mergeConfig(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    const out = { ...DEFAULT_CONFIG, ...r, theme: { ...DEFAULT_CONFIG.theme, ...r.theme ?? {} } };
    if (out.mode !== "hold" && out.mode !== "toggle") out.mode = "hold";
    for (const k of ["rayLength", "defaultDistance", "traceIntervalMs", "zoneGridCm", "resolveRatePerSecond", "distanceToleranceCm", "canInteractTimeoutMs"]) {
      if (!(typeof out[k] === "number" && out[k] > 0)) out[k] = DEFAULT_CONFIG[k];
    }
    out.traceIntervalMs = Math.max(16, out.traceIntervalMs);
    return out;
  }

  // src/client/main.ts
  var RESOURCE = "arcane-target";
  var UI_URL = `fw://resources/${RESOURCE}/ui/index.html`;
  var RAD = Math.PI / 180;
  var config = DEFAULT_CONFIG;
  var configured = false;
  var serverEnabled = true;
  var localHolds = /* @__PURE__ */ new Set();
  var dbg = (...a) => {
    if (config.debug) console.log("[debug]", ...a);
  };
  var view = null;
  var viewReady = false;
  var viewShown = false;
  function ensureView() {
    if (view !== null) return;
    try {
      view = Web.createView(UI_URL, { visible: false, zIndex: 900 });
    } catch (e) {
      console.warn("could not create the eye view:", e);
      return;
    }
    Web.on(view, "ready", () => {
      viewReady = true;
      Web.emit(view, "theme", config.theme);
    });
    Web.on(view, "select", (p) => onMenuSelect(p?.key));
    Web.on(view, "close", () => close());
  }
  function ui(name, payload) {
    if (view !== null && viewReady) Web.emit(view, name, payload);
  }
  function setViewShown(shown) {
    if (view === null || shown === viewShown) return;
    viewShown = shown;
    if (shown) Web.showView(view);
    else Web.hideView(view);
  }
  var locals = /* @__PURE__ */ new Map();
  var nextLocal = 1;
  var active = false;
  var toggled = false;
  var menuOpen = false;
  var current = null;
  var seq = 0;
  var prevActivation = false;
  var prevSelect = false;
  var lastUi = "";
  var menuOptions = [];
  var menuSeq = -1;
  var inputHeld = false;
  var waitForRelease = false;
  function enabled() {
    return configured && serverEnabled && localHolds.size === 0;
  }
  function holdInput(on) {
    if (on === inputHeld) return;
    inputHeld = on;
    LocalPlayer.setCastingEnabled(!on);
    if (config.freezeMovement) {
      if (on) LocalPlayer.stopPlayerInput();
      else LocalPlayer.restorePlayerInput();
    }
  }
  function trace() {
    const cam = Camera.capture();
    if (!cam) return null;
    const pitch = cam.rotation.pitch * RAD, yaw = cam.rotation.yaw * RAD;
    const start = cam.position;
    const end = {
      x: start.x + Math.cos(pitch) * Math.cos(yaw) * config.rayLength,
      y: start.y + Math.cos(pitch) * Math.sin(yaw) * config.rayLength,
      z: start.z + Math.sin(pitch) * config.rayLength
    };
    let best = World.lineTrace(start, end);
    if (config.traceCharacters) {
      const pawn = World.lineTrace(start, end, { objectTypes: ["pawn"] });
      if (pawn?.entity && (!best || pawn.distance <= best.distance + 1)) best = pawn;
    }
    if (!best || best.startPenetrating) return null;
    return {
      entity: best.entity ? { type: best.entity.type, id: best.entity.id } : null,
      levelObject: best.levelObject,
      location: { x: best.location.x, y: best.location.y, z: best.location.z }
    };
  }
  function hitKey(hit) {
    if (hit.entity) return `e:${hit.entity.type}:${hit.entity.id}`;
    if (hit.levelObject) return `l:${hit.levelObject}`;
    const g = config.zoneGridCm;
    return `p:${Math.round(hit.location.x / g)}:${Math.round(hit.location.y / g)}:${Math.round(hit.location.z / g)}`;
  }
  function sendResolve(c) {
    c.seq = ++seq;
    c.sentAt = Date.now();
    Events.emitServer(EV.resolve, { seq: c.seq, hit: { entity: c.hit.entity, levelObject: c.hit.levelObject, location: c.hit.location } });
  }
  async function matchLocal(hit, distance) {
    const out = [];
    for (const reg of locals.values()) {
      if (!specMatches(reg.spec, hit)) continue;
      for (const opt of reg.options) {
        if (typeof opt.raw.canInteract === "function") {
          try {
            if (await opt.raw.canInteract(localCtx(reg, opt, hit, distance)) === false) continue;
          } catch (e) {
            console.warn(`local canInteract ${reg.id}/${opt.name} threw:`, e);
            continue;
          }
        }
        out.push({ key: optionKey(reg.id, opt.name), label: opt.label, icon: opt.icon, distance: opt.distance, order: opt.order, local: true });
      }
    }
    return out;
  }
  function localCtx(reg, opt, hit, distance) {
    return { hit: { entity: hit.entity, levelObject: hit.levelObject, location: hit.location }, distance, registrationId: reg.id, option: opt.name, args: opt.raw.args };
  }
  function playerDistance(to) {
    const me = LocalPlayer.getPosition();
    return me ? dist(me, to) : Infinity;
  }
  function visibleOptions() {
    if (!current) return [];
    const d = playerDistance(current.hit.location);
    return [...current.server ?? [], ...current.local].filter((o) => d <= o.distance).sort(sortOptions);
  }
  function pushUi() {
    const options = visibleOptions().map(({ key, label, icon }) => ({ key, label, icon }));
    const state = JSON.stringify({ active, options });
    if (state === lastUi) return;
    lastUi = state;
    ui("state", { active, options });
  }
  function tick() {
    if (!configured || menuOpen) return;
    const down = enabled() && Key.isDown(config.activationKey);
    if (config.mode === "toggle") {
      if (down && !prevActivation) toggled = !toggled;
      if (!enabled()) toggled = false;
    }
    prevActivation = down;
    if (waitForRelease && !down) waitForRelease = false;
    const want = !waitForRelease && (config.mode === "hold" ? down : toggled);
    if (!want) {
      if (active) deactivate();
      return;
    }
    if (!active) {
      active = true;
      holdInput(true);
      setViewShown(true);
      prevSelect = Key.isDown(config.selectKey);
    }
    let hit = null;
    try {
      hit = trace();
    } catch (e) {
      dbg("trace failed", e);
    }
    const key = hit ? hitKey(hit) : "none";
    if (!hit) {
      current = null;
    } else if (!current || current.key !== key) {
      const c = { key, hit, seq: 0, sentAt: 0, server: null, local: [] };
      current = c;
      sendResolve(c);
      const d = playerDistance(hit.location);
      void matchLocal(hit, d).then((local) => {
        if (current === c) {
          c.local = local;
          pushUi();
        }
      });
    } else if (current.server === null && Date.now() - current.sentAt > 500) {
      sendResolve(current);
    }
    pushUi();
    const sel = Key.isDown(config.selectKey);
    if (sel && !prevSelect && visibleOptions().length > 0) openMenu();
    prevSelect = sel;
  }
  function openMenu() {
    if (!current || view === null) return;
    menuOptions = visibleOptions();
    menuSeq = current.seq;
    menuOpen = true;
    const releaseKey = config.mode === "hold" && /^[lr]?alt$/i.test(config.activationKey) ? "Alt" : null;
    ui("menu", { open: true, releaseKey, options: menuOptions.map(({ key, label, icon }) => ({ key, label, icon })) });
    Web.focusView(view, true);
  }
  function onMenuSelect(key) {
    if (!menuOpen || typeof key !== "string") return;
    const opt = menuOptions.find((o2) => o2.key === key);
    const hit = current?.hit;
    close();
    if (!opt || !hit) return;
    if (!opt.local) {
      Events.emitServer(EV.select, { seq: menuSeq, key });
      return;
    }
    const split = splitKey(key);
    const reg = split && locals.get(split[0]);
    const o = reg?.options.find((x) => x.name === split[1]);
    if (!reg || !o) return;
    const d = playerDistance(hit.location);
    if (d > o.distance) return;
    const ctx = localCtx(reg, o, hit, d);
    try {
      void Promise.resolve(o.raw.onSelect?.(ctx)).catch((e) => console.warn(`onSelect ${reg.id}/${o.name}:`, e));
    } catch (e) {
      console.warn(`onSelect ${reg.id}/${o.name}:`, e);
    }
    if (o.raw.event) void Events.emit(o.raw.event, ctx).catch(() => {
    });
    if (o.raw.serverEvent) Events.emitServer(o.raw.serverEvent, { option: o.name, args: o.raw.args ?? null, hit: ctx.hit });
  }
  function deactivate() {
    active = false;
    toggled = false;
    current = null;
    holdInput(false);
    lastUi = "";
    ui("state", { active: false, options: [] });
    setViewShown(false);
  }
  function close() {
    if (menuOpen) {
      menuOpen = false;
      if (view !== null) Web.focusView(view, false);
      ui("menu", { open: false, options: [] });
    }
    deactivate();
    prevActivation = true;
    waitForRelease = true;
  }
  Events.on(EV.config, (payload) => {
    const p = payload;
    config = mergeConfig(p?.config);
    serverEnabled = p?.enabled !== false;
    if (!configured) {
      configured = true;
      setInterval(tick, config.traceIntervalMs);
    }
    ensureView();
    if (viewReady) ui("theme", config.theme);
    dbg("configured", config.activationKey, config.mode);
  });
  Events.on(EV.resolved, (payload) => {
    const p = payload;
    if (!current || p?.seq !== current.seq || !Array.isArray(p.options)) return;
    current.server = p.options.map((o) => ({ ...o, local: false }));
    pushUi();
  });
  Events.on(EV.selectResult, (payload) => {
    const p = payload;
    if (p?.ok) return;
    const text = { tooFar: "You're too far away.", denied: "You can't do that right now.", gone: "That's no longer there." };
    if (p?.reason && text[p.reason]) Game.notify(text[p.reason]);
  });
  Events.on(EV.enabled, (payload) => {
    serverEnabled = payload?.enabled !== false;
    if (!serverEnabled) close();
  });
  Events.on(EV.invalidate, () => {
    if (current && active && !menuOpen) sendResolve(current);
  });
  Events.on("resourceStop", (name) => {
    if (typeof name !== "string" || name === RESOURCE) return;
    for (const [id, reg] of locals) if (reg.resource === name) locals.delete(id);
    localHolds.delete(name);
  });
  var api = {
    addLocal(target, options, meta) {
      const spec = validateSpec(target, false);
      const opts = normalizeOptions(options, config.defaultDistance);
      const id = meta?.id ? String(meta.id) : `local:${meta?.resource ?? "anon"}:${nextLocal++}`;
      locals.set(id, { id, resource: meta?.resource ?? null, spec, options: opts });
      if (current) current.key = "";
      return id;
    },
    removeLocal(id) {
      const ok = locals.delete(id);
      if (ok && current) current.key = "";
      return ok;
    },
    setEnabled(on, holder = "default") {
      if (on) localHolds.delete(holder);
      else {
        localHolds.add(holder);
        close();
      }
    },
    isActive: () => active,
    close
  };
  for (const [name, fn] of Object.entries(api)) Exports.register(name, fn);
  Events.emitServer(EV.ready, {});
})();
