var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/server/main.ts
var fs = __toESM(require("fs"));
var path = __toESM(require("path"));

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

// src/server/main.ts
var RESOURCE = "arcane-target";
function loadConfig() {
  const candidates = [
    typeof __dirname !== "undefined" ? path.join(__dirname, "..", "config.json") : "",
    path.resolve("resources", RESOURCE, "config.json")
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      return mergeConfig(JSON.parse(fs.readFileSync(file, "utf8")));
    } catch (e) {
      if (e?.code !== "ENOENT") console.warn(`config.json unreadable (${file}): ${e.message}`);
    }
  }
  console.warn("config.json not found, using defaults");
  return mergeConfig({});
}
var config = loadConfig();
var dbg = (...a) => {
  if (config.debug) console.log("[debug]", ...a);
};
var registrations = /* @__PURE__ */ new Map();
var nextId = 1;
function register(spec, options, meta) {
  const target = validateSpec(spec, true);
  const opts = normalizeOptions(options, config.defaultDistance);
  const id = meta?.id ? String(meta.id) : `${meta?.resource ?? "anon"}:${nextId++}`;
  const prev = registrations.get(id);
  if (prev && meta?.resource && prev.resource && prev.resource !== meta.resource) {
    throw new Error(`arcane-target: id "${id}" belongs to resource "${prev.resource}"`);
  }
  registrations.set(id, { id, resource: meta?.resource ?? null, spec: target, options: opts });
  dbg(`registered ${id} (${target.type}) options=[${opts.map((o) => o.name).join(", ")}]`);
  invalidateClients();
  return id;
}
function remove(id) {
  const ok = registrations.delete(id);
  if (ok) invalidateClients();
  return ok;
}
function removeOption(id, names) {
  const reg = registrations.get(id);
  if (!reg) return false;
  const drop = new Set(Array.isArray(names) ? names : [names]);
  const before = reg.options.length;
  reg.options = reg.options.filter((o) => !drop.has(o.name));
  if (reg.options.length === 0) registrations.delete(id);
  if (reg.options.length !== before) invalidateClients();
  return reg.options.length !== before;
}
function removeResource(resource) {
  let n = 0;
  for (const [id, reg] of registrations) if (reg.resource === resource) {
    registrations.delete(id);
    n++;
  }
  if (n) {
    invalidateClients();
    dbg(`removed ${n} registrations of ${resource}`);
  }
  return n;
}
var invalidateTimer = null;
function invalidateClients() {
  if (invalidateTimer) return;
  invalidateTimer = setTimeout(() => {
    invalidateTimer = null;
    Events.emitAllClients(EV.invalidate, {});
  }, 100);
}
function findEntity(type, id) {
  try {
    switch (type) {
      case "player":
        return PlayerManager.getById(id);
      case "npc":
        return NPCManager.getAll().find((e) => e.id === id) ?? null;
      case "beast":
        return BeastManager.getAll().find((e) => e.id === id) ?? null;
      case "worldObject":
        return WorldObjectManager.getAll().find((e) => e.id === id) ?? null;
      case "character":
        return CharacterManager.getAll().find((e) => e.id === id) ?? null;
    }
  } catch (e) {
    dbg(`findEntity ${type}:${id} failed`, e);
  }
  return null;
}
var states = /* @__PURE__ */ new Map();
function stateOf(player) {
  let s = states.get(player.id);
  if (!s) {
    s = { enabled: true, tokens: config.resolveRatePerSecond, refilledAt: Date.now(), last: null };
    states.set(player.id, s);
  }
  return s;
}
function takeToken(s) {
  const now = Date.now();
  s.tokens = Math.min(config.resolveRatePerSecond, s.tokens + (now - s.refilledAt) / 1e3 * config.resolveRatePerSecond);
  s.refilledAt = now;
  if (s.tokens < 1) return false;
  s.tokens -= 1;
  return true;
}
function parseHit(player, raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = raw;
  if (!isVec3(r.location)) return null;
  const location = pick(r.location);
  if (dist(player.position, location) > config.rayLength + 600) return null;
  let entityRef = null;
  let entity = null;
  if (r.entity && typeof r.entity === "object") {
    const e = r.entity;
    if (ENTITY_TYPES.includes(e.type) && Number.isInteger(e.id)) {
      entity = findEntity(e.type, e.id);
      if (!entity) return null;
      if (e.type === "player" && entity.id === player.id) return null;
      entityRef = { type: e.type, id: e.id };
    }
  }
  const levelObject = typeof r.levelObject === "string" && r.levelObject.length < 512 ? r.levelObject : null;
  let areaId = null;
  try {
    areaId = player.location()?.areaId ?? null;
  } catch {
  }
  return {
    entity,
    hit: { entity: entityRef, levelObject, location, modelPath: entity?.modelPath ?? null, areaId }
  };
}
function targetDistance(player, parsed) {
  return dist(player.position, parsed.entity ? parsed.entity.position : parsed.hit.location);
}
function makeCtx(player, parsed, reg, opt) {
  const { modelPath: _m, areaId: _a, ...hit } = parsed.hit;
  return {
    player,
    entity: parsed.entity,
    hit,
    distance: targetDistance(player, parsed),
    registrationId: reg.id,
    option: opt.name,
    args: opt.raw.args
  };
}
async function checkCanInteract(opt, ctx) {
  const fn = opt.raw.canInteract;
  if (typeof fn !== "function") return true;
  try {
    const result = await Promise.race([
      Promise.resolve(fn(ctx)),
      new Promise((res) => setTimeout(() => res(false), config.canInteractTimeoutMs))
    ]);
    return result !== false;
  } catch (e) {
    console.warn(`canInteract of "${ctx.registrationId}/${opt.name}" threw:`, e?.message ?? e);
    return false;
  }
}
async function resolveFor(player, parsed) {
  const options = [];
  const keys = /* @__PURE__ */ new Set();
  const checks = [];
  for (const reg of registrations.values()) {
    if (!specMatches(reg.spec, parsed.hit)) continue;
    for (const opt of reg.options) {
      checks.push(checkCanInteract(opt, makeCtx(player, parsed, reg, opt)).then((ok) => {
        if (!ok) return;
        const key = optionKey(reg.id, opt.name);
        keys.add(key);
        options.push({ key, label: opt.label, icon: opt.icon, distance: opt.distance, order: opt.order });
      }));
    }
  }
  await Promise.all(checks);
  return { options, keys };
}
Events.onClient(EV.resolve, async (player, payload) => {
  const s = stateOf(player);
  const p = payload ?? {};
  const seq = Number.isInteger(p.seq) ? p.seq : -1;
  const reply = (options2) => player.emit(EV.resolved, JSON.stringify({ seq, options: options2 }));
  if (!s.enabled || seq < 0) return reply([]);
  if (!takeToken(s)) return;
  const parsed = parseHit(player, p.hit);
  if (!parsed) {
    s.last = null;
    return reply([]);
  }
  const { options, keys } = await resolveFor(player, parsed);
  if (!PlayerManager.getById(player.id)) return;
  s.last = { seq, hit: parsed.hit, keys };
  dbg(`${player.nickname} resolve #${seq}`, parsed.hit.entity ?? parsed.hit.levelObject ?? "zone", `${options.length} option(s)`);
  reply(options);
});
Events.onClient(EV.select, async (player, payload) => {
  const s = stateOf(player);
  const p = payload ?? {};
  const fail = (reason) => player.emit(EV.selectResult, JSON.stringify({ ok: false, reason }));
  if (!s.enabled) return fail("disabled");
  if (!s.last || p.seq !== s.last.seq || typeof p.key !== "string" || !s.last.keys.has(p.key)) return fail("stale");
  const split = splitKey(p.key);
  if (!split) return fail("stale");
  const reg = registrations.get(split[0]);
  const opt = reg?.options.find((o) => o.name === split[1]);
  if (!reg || !opt) return fail("gone");
  const parsed = parseHit(player, { ...s.last.hit });
  if (!parsed || !specMatches(reg.spec, parsed.hit)) return fail("gone");
  const ctx = makeCtx(player, parsed, reg, opt);
  if (ctx.distance > opt.distance + config.distanceToleranceCm) return fail("tooFar");
  if (!await checkCanInteract(opt, ctx)) return fail("denied");
  s.last = null;
  dbg(`${player.nickname} selected ${reg.id}/${opt.name}`);
  player.emit(EV.selectResult, JSON.stringify({ ok: true }));
  try {
    if (typeof opt.raw.onSelect === "function") await opt.raw.onSelect(ctx);
  } catch (e) {
    console.warn(`onSelect of "${reg.id}/${opt.name}" threw:`, e?.stack ?? e);
  }
  if (opt.raw.serverEvent) void Events.emit(opt.raw.serverEvent, ctx).catch((e) => console.warn(`${opt.raw.serverEvent} handler failed:`, e));
  if (opt.raw.clientEvent) player.emit(opt.raw.clientEvent, JSON.stringify({ option: opt.name, args: opt.raw.args ?? null, hit: ctx.hit }));
  void Events.emit("arcane-target:selected", ctx).catch(() => {
  });
});
function pushConfig(player) {
  const s = stateOf(player);
  const { canInteractTimeoutMs: _a, resolveRatePerSecond: _b, distanceToleranceCm: _c, ...clientConfig } = config;
  player.emit(EV.config, JSON.stringify({ config: clientConfig, enabled: s.enabled }));
}
Events.on("playerConnect", (player) => pushConfig(player));
Events.onClient(EV.ready, (player) => pushConfig(player));
Events.on("playerDisconnected", (player) => {
  states.delete(player.id);
});
Events.on("resourceStop", (name) => {
  if (name !== RESOURCE) removeResource(name);
});
var many = (v) => Array.isArray(v) ? v : [v];
var api = {
  add: (target, options, meta) => register(target, options, meta),
  addGlobalPlayer: (o, m) => register({ type: "global", entityType: "player" }, o, m),
  addGlobalNpc: (o, m) => register({ type: "global", entityType: "npc" }, o, m),
  addGlobalBeast: (o, m) => register({ type: "global", entityType: "beast" }, o, m),
  addGlobalObject: (o, m) => register({ type: "global", entityType: "worldObject" }, o, m),
  addGlobalCharacter: (o, m) => register({ type: "global", entityType: "character" }, o, m),
  addEntity: (ids, o, m) => register({ type: "entity", ids: many(ids) }, o, m),
  addModel: (models, o, m) => register({ type: "model", models: many(models), match: m?.match }, o, m),
  addLevelObject: (keys, o, m) => register({ type: "levelObject", keys: many(keys) }, o, m),
  addSphereZone: (zone, o, m) => register({ type: "sphere", ...zone }, o, m),
  addBoxZone: (zone, o, m) => register({ type: "box", ...zone }, o, m),
  remove,
  removeOption,
  removeResource,
  setPlayerEnabled(player, enabled) {
    const p = player;
    if (!p || typeof p.id !== "number") throw new TypeError("arcane-target: setPlayerEnabled needs a Player");
    const s = stateOf(p);
    s.enabled = !!enabled;
    if (!enabled) s.last = null;
    p.emit(EV.enabled, JSON.stringify({ enabled: s.enabled }));
  },
  list: () => [...registrations.values()].map((r) => ({ id: r.id, resource: r.resource, target: r.spec, options: r.options.map((o) => o.name) }))
};
for (const [name, fn] of Object.entries(api)) Exports.register(name, fn);
Events.on("consoleCommand", (command, args) => {
  if (command !== "target") return;
  if (args[0] === "list") {
    const all = api.list();
    console.log(`${all.length} registration(s)`);
    for (const r of all) console.log(`  ${r.id}  [${r.target.type}]  ${r.resource ?? "-"}  -> ${r.options.join(", ")}`);
  } else if (args[0] === "debug") {
    config.debug = !config.debug;
    console.log(`debug ${config.debug ? "on" : "off"}`);
  } else {
    console.log("usage: target list | target debug");
  }
});
console.log(`ready (key ${config.activationKey}, ${config.mode} mode)`);
