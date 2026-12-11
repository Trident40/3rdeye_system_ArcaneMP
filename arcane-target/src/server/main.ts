// arcane-target — server. Owns every server registration and decides what each player may see and pick.
// The client only reports what its eye ray hit; everything here treats that as a claim and re-checks it.
import * as fs from "fs";
import * as path from "path";
import type {
  ServerTargetOption, ServerSelectContext, TargetSpec, RegisterMeta, Vec3, TargetEntityType, ArcaneTargetServer,
} from "../../types/arcane-target";
import {
  EV, mergeConfig, validateSpec, normalizeOptions, specMatches, optionKey, splitKey, dist, isVec3, pick,
  ENTITY_TYPES, type NormalizedOption, type WireOption, type HitForMatch, type TargetConfig,
} from "../shared/match";

const RESOURCE = "arcane-target";

// ---------------------------------------------------------------- config

function loadConfig(): TargetConfig {
  const candidates = [
    typeof __dirname !== "undefined" ? path.join(__dirname, "..", "config.json") : "",
    path.resolve("resources", RESOURCE, "config.json"),
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      return mergeConfig(JSON.parse(fs.readFileSync(file, "utf8")));
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") console.warn(`config.json unreadable (${file}): ${(e as Error).message}`);
    }
  }
  console.warn("config.json not found, using defaults");
  return mergeConfig({});
}
const config = loadConfig();
const dbg = (...a: unknown[]) => { if (config.debug) console.log("[debug]", ...a); };

// ---------------------------------------------------------------- registry

interface Registration {
  id: string;
  resource: string | null;
  spec: TargetSpec;
  options: NormalizedOption<ServerTargetOption>[];
}

const registrations = new Map<string, Registration>();
let nextId = 1;

function register(spec: unknown, options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string {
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

function remove(id: string): boolean {
  const ok = registrations.delete(id);
  if (ok) invalidateClients();
  return ok;
}

function removeOption(id: string, names: string | string[]): boolean {
  const reg = registrations.get(id);
  if (!reg) return false;
  const drop = new Set(Array.isArray(names) ? names : [names]);
  const before = reg.options.length;
  reg.options = reg.options.filter((o) => !drop.has(o.name));
  if (reg.options.length === 0) registrations.delete(id);
  if (reg.options.length !== before) invalidateClients();
  return reg.options.length !== before;
}

function removeResource(resource: string): number {
  let n = 0;
  for (const [id, reg] of registrations) if (reg.resource === resource) { registrations.delete(id); n++; }
  if (n) { invalidateClients(); dbg(`removed ${n} registrations of ${resource}`); }
  return n;
}

// Tell aiming clients to ask again after a change, at most every 100 ms.
let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
function invalidateClients() {
  if (invalidateTimer) return;
  invalidateTimer = setTimeout(() => { invalidateTimer = null; Events.emitAllClients(EV.invalidate, {}); }, 100);
}

// ---------------------------------------------------------------- entities

type AnyEntity = { id: number; position: Vec3; modelPath?: string };

function findEntity(type: TargetEntityType, id: number): AnyEntity | null {
  try {
    switch (type) {
      case "player": return PlayerManager.getById(id) as unknown as AnyEntity | null;
      case "npc": return (NPCManager.getAll().find((e) => e.id === id) ?? null) as unknown as AnyEntity | null;
      case "beast": return (BeastManager.getAll().find((e) => e.id === id) ?? null) as unknown as AnyEntity | null;
      case "worldObject": return (WorldObjectManager.getAll().find((e) => e.id === id) ?? null) as unknown as AnyEntity | null;
      case "character": return (CharacterManager.getAll().find((e) => e.id === id) ?? null) as unknown as AnyEntity | null;
    }
  } catch (e) {
    dbg(`findEntity ${type}:${id} failed`, e);
  }
  return null;
}

// ---------------------------------------------------------------- per-player state

interface Resolved {
  seq: number;
  hit: HitForMatch;
  keys: Set<string>;
}
interface PlayerState {
  enabled: boolean;
  tokens: number;
  refilledAt: number;
  last: Resolved | null;
}
const states = new Map<number, PlayerState>();
function stateOf(player: Player): PlayerState {
  let s = states.get(player.id);
  if (!s) { s = { enabled: true, tokens: config.resolveRatePerSecond, refilledAt: Date.now(), last: null }; states.set(player.id, s); }
  return s;
}
function takeToken(s: PlayerState): boolean {
  const now = Date.now();
  s.tokens = Math.min(config.resolveRatePerSecond, s.tokens + ((now - s.refilledAt) / 1000) * config.resolveRatePerSecond);
  s.refilledAt = now;
  if (s.tokens < 1) return false;
  s.tokens -= 1;
  return true;
}

// ---------------------------------------------------------------- resolving

interface ParsedHit {
  hit: HitForMatch;
  entity: AnyEntity | null;
}

/** Validates a client's hit claim and builds the server's view of it. Null = reject. */
function parseHit(player: Player, raw: unknown): ParsedHit | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isVec3(r.location)) return null;
  const location = pick(r.location);

  // The camera sits behind the player, so allow the ray length plus a margin.
  if (dist(player.position, location) > config.rayLength + 600) return null;

  let entityRef: HitForMatch["entity"] = null;
  let entity: AnyEntity | null = null;
  if (r.entity && typeof r.entity === "object") {
    const e = r.entity as Record<string, unknown>;
    if (ENTITY_TYPES.includes(e.type as TargetEntityType) && Number.isInteger(e.id)) {
      entity = findEntity(e.type as TargetEntityType, e.id as number);
      if (!entity) return null; // claimed an entity that doesn't exist
      if (e.type === "player" && entity.id === player.id) return null;
      entityRef = { type: e.type as TargetEntityType, id: e.id as number };
    }
  }
  const levelObject = typeof r.levelObject === "string" && r.levelObject.length < 512 ? r.levelObject : null;

  let areaId: string | null = null;
  try { areaId = player.location()?.areaId ?? null; } catch { /* travel */ }

  return {
    entity,
    hit: { entity: entityRef, levelObject, location, modelPath: entity?.modelPath ?? null, areaId },
  };
}

function targetDistance(player: Player, parsed: ParsedHit): number {
  return dist(player.position, parsed.entity ? parsed.entity.position : parsed.hit.location);
}

function makeCtx(player: Player, parsed: ParsedHit, reg: Registration, opt: NormalizedOption<ServerTargetOption>): ServerSelectContext<Player> {
  const { modelPath: _m, areaId: _a, ...hit } = parsed.hit;
  return {
    player,
    entity: parsed.entity,
    hit: hit as ServerSelectContext["hit"],
    distance: targetDistance(player, parsed),
    registrationId: reg.id,
    option: opt.name,
    args: opt.raw.args,
  };
}

async function checkCanInteract(opt: NormalizedOption<ServerTargetOption>, ctx: ServerSelectContext): Promise<boolean> {
  const fn = opt.raw.canInteract;
  if (typeof fn !== "function") return true;
  try {
    const result = await Promise.race([
      Promise.resolve(fn(ctx)),
      new Promise<boolean>((res) => setTimeout(() => res(false), config.canInteractTimeoutMs)),
    ]);
    return result !== false;
  } catch (e) {
    console.warn(`canInteract of "${ctx.registrationId}/${opt.name}" threw:`, (e as Error)?.message ?? e);
    return false;
  }
}

async function resolveFor(player: Player, parsed: ParsedHit): Promise<{ options: WireOption[]; keys: Set<string> }> {
  const options: WireOption[] = [];
  const keys = new Set<string>();
  const checks: Promise<void>[] = [];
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
  const p = (payload ?? {}) as { seq?: unknown; hit?: unknown };
  const seq = Number.isInteger(p.seq) ? (p.seq as number) : -1;
  const reply = (options: WireOption[]) => player.emit(EV.resolved, JSON.stringify({ seq, options }));

  if (!s.enabled || seq < 0) return reply([]);
  if (!takeToken(s)) return; // over the rate: the client keeps its last answer and asks again
  const parsed = parseHit(player, p.hit);
  if (!parsed) { s.last = null; return reply([]); }

  const { options, keys } = await resolveFor(player, parsed);
  if (!PlayerManager.getById(player.id)) return; // left while canInteract ran
  s.last = { seq, hit: parsed.hit, keys };
  dbg(`${player.nickname} resolve #${seq}`, parsed.hit.entity ?? parsed.hit.levelObject ?? "zone", `${options.length} option(s)`);
  reply(options);
});

// ---------------------------------------------------------------- selecting

Events.onClient(EV.select, async (player, payload) => {
  const s = stateOf(player);
  const p = (payload ?? {}) as { seq?: unknown; key?: unknown };
  const fail = (reason: string) => player.emit(EV.selectResult, JSON.stringify({ ok: false, reason }));

  if (!s.enabled) return fail("disabled");
  if (!s.last || p.seq !== s.last.seq || typeof p.key !== "string" || !s.last.keys.has(p.key)) return fail("stale");
  const split = splitKey(p.key);
  if (!split) return fail("stale");
  const reg = registrations.get(split[0]);
  const opt = reg?.options.find((o) => o.name === split[1]);
  if (!reg || !opt) return fail("gone");

  // Re-check everything against the current world: the target still exists, still matches, still in range.
  const parsed = parseHit(player, { ...s.last.hit });
  if (!parsed || !specMatches(reg.spec, parsed.hit)) return fail("gone");
  const ctx = makeCtx(player, parsed, reg, opt);
  if (ctx.distance > opt.distance + config.distanceToleranceCm) return fail("tooFar");
  if (!(await checkCanInteract(opt, ctx))) return fail("denied");

  s.last = null; // one selection per resolve
  dbg(`${player.nickname} selected ${reg.id}/${opt.name}`);
  player.emit(EV.selectResult, JSON.stringify({ ok: true }));

  try {
    if (typeof opt.raw.onSelect === "function") await opt.raw.onSelect(ctx);
  } catch (e) {
    console.warn(`onSelect of "${reg.id}/${opt.name}" threw:`, (e as Error)?.stack ?? e);
  }
  if (opt.raw.serverEvent) void Events.emit(opt.raw.serverEvent, ctx).catch((e) => console.warn(`${opt.raw.serverEvent} handler failed:`, e));
  if (opt.raw.clientEvent) player.emit(opt.raw.clientEvent, JSON.stringify({ option: opt.name, args: opt.raw.args ?? null, hit: ctx.hit }));
  void Events.emit("arcane-target:selected", ctx).catch(() => {});
});

// ---------------------------------------------------------------- lifecycle

function pushConfig(player: Player) {
  const s = stateOf(player);
  const { canInteractTimeoutMs: _a, resolveRatePerSecond: _b, distanceToleranceCm: _c, ...clientConfig } = config;
  player.emit(EV.config, JSON.stringify({ config: clientConfig, enabled: s.enabled }));
}

Events.on("playerConnect", (player) => pushConfig(player));
Events.onClient(EV.ready, (player) => pushConfig(player));
Events.on("playerDisconnected", (player) => { states.delete(player.id); });
Events.on("resourceStop", (name) => { if (name !== RESOURCE) removeResource(name); });

// ---------------------------------------------------------------- exports

const many = <T>(v: T | T[]) => (Array.isArray(v) ? v : [v]);

const api: ArcaneTargetServer = {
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
    const p = player as Player;
    if (!p || typeof p.id !== "number") throw new TypeError("arcane-target: setPlayerEnabled needs a Player");
    const s = stateOf(p);
    s.enabled = !!enabled;
    if (!enabled) s.last = null;
    p.emit(EV.enabled, JSON.stringify({ enabled: s.enabled }));
  },
  list: () => [...registrations.values()].map((r) => ({ id: r.id, resource: r.resource, target: r.spec, options: r.options.map((o) => o.name) })),
};

for (const [name, fn] of Object.entries(api)) Exports.register(name, fn);

// ---------------------------------------------------------------- console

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
