// arcane-target — client. Polls the eye key, casts the eye ray, asks the server what the target offers,
// and draws the eye and menu in one web view. Client-local registrations (addLocal) are matched here.
import type { ClientTargetOption, ClientSelectContext, TargetSpec, RegisterMeta, TargetEntityType, ArcaneTargetClient, Vec3 } from "../../types/arcane-target";
import {
  EV, DEFAULT_CONFIG, mergeConfig, validateSpec, normalizeOptions, specMatches, optionKey, splitKey, dist, sortOptions,
  type TargetConfig, type NormalizedOption, type WireOption, type HitForMatch,
} from "../shared/match";

const RESOURCE = "arcane-target";
const UI_URL = `fw://resources/${RESOURCE}/ui/index.html`;
const RAD = Math.PI / 180;

let config: TargetConfig = DEFAULT_CONFIG;
let configured = false;
let serverEnabled = true;
const localHolds = new Set<string>();
const dbg = (...a: unknown[]) => { if (config.debug) console.log("[debug]", ...a); };

// ---------------------------------------------------------------- view

let view: number | null = null;
let viewReady = false;
let viewShown = false;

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
    Web.emit(view!, "theme", config.theme);
  });
  Web.on(view, "select", (p: unknown) => onMenuSelect((p as { key?: unknown })?.key));
  Web.on(view, "close", () => close());
}

function ui(name: string, payload: unknown) {
  if (view !== null && viewReady) Web.emit(view, name, payload);
}
function setViewShown(shown: boolean) {
  if (view === null || shown === viewShown) return;
  viewShown = shown;
  if (shown) Web.showView(view); else Web.hideView(view);
}

// ---------------------------------------------------------------- local registrations

interface LocalRegistration {
  id: string;
  resource: string | null;
  spec: Exclude<TargetSpec, { type: "model" }>;
  options: NormalizedOption<ClientTargetOption>[];
}
const locals = new Map<string, LocalRegistration>();
let nextLocal = 1;

// ---------------------------------------------------------------- aiming state

interface Current {
  key: string;
  hit: HitForMatch;
  seq: number;
  sentAt: number;
  server: WireOption[] | null;
  local: WireOption[];
}
let active = false;
let toggled = false;
let menuOpen = false;
let current: Current | null = null;
let seq = 0;
let prevActivation = false;
let prevSelect = false;
let lastUi = "";
let menuOptions: WireOption[] = [];
let menuSeq = -1;
let inputHeld = false;
let waitForRelease = false;

function enabled() {
  return configured && serverEnabled && localHolds.size === 0;
}

function holdInput(on: boolean) {
  if (on === inputHeld) return;
  inputHeld = on;
  // Only casting is blocked while aiming, so the select click doesn't also fire a spell; walking and looking stay free.
  LocalPlayer.setCastingEnabled(!on);
  if (config.freezeMovement) {
    if (on) LocalPlayer.stopPlayerInput(); else LocalPlayer.restorePlayerInput();
  }
}

function trace(): HitForMatch | null {
  const cam = Camera.capture();
  if (!cam) return null;
  const pitch = cam.rotation.pitch * RAD, yaw = cam.rotation.yaw * RAD;
  const start = cam.position;
  const end = {
    x: start.x + Math.cos(pitch) * Math.cos(yaw) * config.rayLength,
    y: start.y + Math.cos(pitch) * Math.sin(yaw) * config.rayLength,
    z: start.z + Math.sin(pitch) * config.rayLength,
  };
  // The visibility channel only reports other players while they're PvP-hostile, so characters get a second, pawn-only trace.
  let best = World.lineTrace(start, end);
  if (config.traceCharacters) {
    const pawn = World.lineTrace(start, end, { objectTypes: ["pawn"] });
    if (pawn?.entity && (!best || pawn.distance <= best.distance + 1)) best = pawn;
  }
  if (!best || best.startPenetrating) return null;
  return {
    entity: best.entity ? { type: best.entity.type as TargetEntityType, id: best.entity.id } : null,
    levelObject: best.levelObject,
    location: { x: best.location.x, y: best.location.y, z: best.location.z },
  };
}

function hitKey(hit: HitForMatch): string {
  if (hit.entity) return `e:${hit.entity.type}:${hit.entity.id}`;
  if (hit.levelObject) return `l:${hit.levelObject}`;
  const g = config.zoneGridCm;
  return `p:${Math.round(hit.location.x / g)}:${Math.round(hit.location.y / g)}:${Math.round(hit.location.z / g)}`;
}

function sendResolve(c: Current) {
  c.seq = ++seq;
  c.sentAt = Date.now();
  Events.emitServer(EV.resolve, { seq: c.seq, hit: { entity: c.hit.entity, levelObject: c.hit.levelObject, location: c.hit.location } });
}

async function matchLocal(hit: HitForMatch, distance: number): Promise<WireOption[]> {
  const out: WireOption[] = [];
  for (const reg of locals.values()) {
    if (!specMatches(reg.spec, hit)) continue;
    for (const opt of reg.options) {
      if (typeof opt.raw.canInteract === "function") {
        try {
          if ((await opt.raw.canInteract(localCtx(reg, opt, hit, distance))) === false) continue;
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

function localCtx(reg: LocalRegistration, opt: NormalizedOption<ClientTargetOption>, hit: HitForMatch, distance: number): ClientSelectContext {
  return { hit: { entity: hit.entity, levelObject: hit.levelObject, location: hit.location }, distance, registrationId: reg.id, option: opt.name, args: opt.raw.args };
}

function playerDistance(to: Vec3): number {
  const me = LocalPlayer.getPosition();
  return me ? dist(me, to) : Infinity;
}

function visibleOptions(): WireOption[] {
  if (!current) return [];
  const d = playerDistance(current.hit.location);
  return [...(current.server ?? []), ...current.local].filter((o) => d <= o.distance).sort(sortOptions);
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

  // Activation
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
    prevSelect = Key.isDown(config.selectKey); // don't treat an already-held click as a select
  }

  // Aim
  let hit: HitForMatch | null = null;
  try { hit = trace(); } catch (e) { dbg("trace failed", e); }
  const key = hit ? hitKey(hit) : "none";

  if (!hit) {
    current = null;
  } else if (!current || current.key !== key) {
    const c: Current = { key, hit, seq: 0, sentAt: 0, server: null, local: [] };
    current = c;
    sendResolve(c);
    const d = playerDistance(hit.location);
    void matchLocal(hit, d).then((local) => { if (current === c) { c.local = local; pushUi(); } });
  } else if (current.server === null && Date.now() - current.sentAt > 500) {
    sendResolve(current); // lost to the server's rate limit: ask again
  }

  pushUi();

  // Select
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

function onMenuSelect(key: unknown) {
  if (!menuOpen || typeof key !== "string") return;
  const opt = menuOptions.find((o) => o.key === key);
  const hit = current?.hit;
  close();
  if (!opt || !hit) return;

  if (!opt.local) {
    Events.emitServer(EV.select, { seq: menuSeq, key });
    return;
  }
  const split = splitKey(key);
  const reg = split && locals.get(split[0]);
  const o = reg?.options.find((x) => x.name === split![1]);
  if (!reg || !o) return;
  const d = playerDistance(hit.location);
  if (d > o.distance) return;
  const ctx = localCtx(reg, o, hit, d);
  try { void Promise.resolve(o.raw.onSelect?.(ctx)).catch((e) => console.warn(`onSelect ${reg.id}/${o.name}:`, e)); }
  catch (e) { console.warn(`onSelect ${reg.id}/${o.name}:`, e); }
  if (o.raw.event) void Events.emit(o.raw.event, ctx).catch(() => {});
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
  // The key may still be down: wait for a fresh press before the eye opens again.
  prevActivation = true;
  waitForRelease = true;
}

// ---------------------------------------------------------------- network

Events.on(EV.config, (payload: unknown) => {
  const p = payload as { config?: unknown; enabled?: boolean };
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

Events.on(EV.resolved, (payload: unknown) => {
  const p = payload as { seq?: number; options?: WireOption[] };
  if (!current || p?.seq !== current.seq || !Array.isArray(p.options)) return;
  current.server = p.options.map((o) => ({ ...o, local: false }));
  pushUi();
});

Events.on(EV.selectResult, (payload: unknown) => {
  const p = payload as { ok?: boolean; reason?: string };
  if (p?.ok) return;
  const text: Record<string, string> = { tooFar: "You're too far away.", denied: "You can't do that right now.", gone: "That's no longer there." };
  if (p?.reason && text[p.reason]) Game.notify(text[p.reason]);
});

Events.on(EV.enabled, (payload: unknown) => {
  serverEnabled = (payload as { enabled?: boolean })?.enabled !== false;
  if (!serverEnabled) close();
});

Events.on(EV.invalidate, () => {
  if (current && active && !menuOpen) sendResolve(current);
});

Events.on("resourceStop", (name: unknown) => {
  if (typeof name !== "string" || name === RESOURCE) return;
  for (const [id, reg] of locals) if (reg.resource === name) locals.delete(id);
  localHolds.delete(name);
});

// ---------------------------------------------------------------- exports

const api: ArcaneTargetClient = {
  addLocal(target, options, meta?: RegisterMeta) {
    const spec = validateSpec(target, false) as LocalRegistration["spec"];
    const opts = normalizeOptions(options, config.defaultDistance);
    const id = meta?.id ? String(meta.id) : `local:${meta?.resource ?? "anon"}:${nextLocal++}`;
    locals.set(id, { id, resource: meta?.resource ?? null, spec, options: opts });
    if (current) current.key = ""; // re-match on the next tick
    return id;
  },
  removeLocal(id) {
    const ok = locals.delete(id);
    if (ok && current) current.key = "";
    return ok;
  },
  setEnabled(on, holder = "default") {
    if (on) localHolds.delete(holder); else { localHolds.add(holder); close(); }
  },
  isActive: () => active,
  close,
};
for (const [name, fn] of Object.entries(api)) Exports.register(name, fn);

Events.emitServer(EV.ready, {});
