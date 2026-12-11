// Pure matching logic shared by the server and client bundles. No runtime globals here.
import type { TargetSpec, TargetEntityType, Vec3 } from "../../types/arcane-target";

export const ENTITY_TYPES: readonly TargetEntityType[] = ["player", "npc", "worldObject", "beast", "character"];

export interface HitForMatch {
  entity: { type: TargetEntityType; id: number } | null;
  levelObject: string | null;
  location: Vec3;
  /** Server only: modelPath of the targeted world object. */
  modelPath?: string | null;
  /** Server only: the player's areaId, for zones that set one. */
  areaId?: string | null;
}

export function isVec3(v: unknown): v is Vec3 {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return [o.x, o.y, o.z].every((n) => typeof n === "number" && Number.isFinite(n));
}

export function dist(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function inSphere(p: Vec3, center: Vec3, radius: number): boolean {
  return dist(p, center) <= radius;
}

/** Box centred on `center`, `size` = full extents, rotated `heading` degrees around Z. */
export function inBox(p: Vec3, center: Vec3, size: Vec3, heading = 0): boolean {
  const rad = (-heading * Math.PI) / 180;
  const dx = p.x - center.x, dy = p.y - center.y;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  return Math.abs(lx) <= size.x / 2 && Math.abs(ly) <= size.y / 2 && Math.abs(p.z - center.z) <= size.z / 2;
}

/** True when this target spec applies to the hit. */
export function specMatches(spec: TargetSpec, hit: HitForMatch): boolean {
  switch (spec.type) {
    case "global":
      return !!hit.entity && (spec.entityType === "any" || spec.entityType === hit.entity.type);
    case "entity":
      return !!hit.entity && spec.ids.includes(hit.entity.id);
    case "model": {
      if (!hit.entity || hit.entity.type !== "worldObject" || !hit.modelPath) return false;
      const m = hit.modelPath.toLowerCase();
      return spec.models.some((x) => (spec.match === "contains" ? m.includes(x.toLowerCase()) : m === x.toLowerCase()));
    }
    case "levelObject":
      return !!hit.levelObject && spec.keys.includes(hit.levelObject);
    case "sphere":
      if (spec.areaId && hit.areaId !== undefined && hit.areaId !== spec.areaId) return false;
      return inSphere(hit.location, spec.center, spec.radius);
    case "box":
      if (spec.areaId && hit.areaId !== undefined && hit.areaId !== spec.areaId) return false;
      return inBox(hit.location, spec.center, spec.size, spec.heading ?? 0);
  }
}

/** Throws a readable error for a malformed spec, so the registering resource finds out at register time. */
export function validateSpec(spec: unknown, allowModel: boolean): TargetSpec {
  if (!spec || typeof spec !== "object") throw new TypeError("arcane-target: target must be an object");
  const s = spec as Record<string, any>;
  const arr = (v: unknown, kind: string) => {
    if (!Array.isArray(v) || v.length === 0) throw new TypeError(`arcane-target: ${kind} must be a non-empty array`);
    return v;
  };
  switch (s.type) {
    case "global":
      if (s.entityType !== "any" && !ENTITY_TYPES.includes(s.entityType)) throw new TypeError(`arcane-target: unknown entityType "${s.entityType}"`);
      return { type: "global", entityType: s.entityType };
    case "entity":
      return { type: "entity", ids: arr(s.ids, "ids").map((n: unknown) => { if (!Number.isInteger(n)) throw new TypeError("arcane-target: ids must be integers"); return n as number; }) };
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

export function pick(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

export interface NormalizedOption<O> {
  name: string;
  label: string;
  icon: string | null;
  distance: number;
  order: number;
  raw: O;
}

export function normalizeOptions<O extends { name: string; label: string; icon?: string; distance?: number; order?: number }>(
  options: O | O[],
  defaultDistance: number,
): NormalizedOption<O>[] {
  const list = Array.isArray(options) ? options : [options];
  if (list.length === 0) throw new TypeError("arcane-target: at least one option is required");
  const seen = new Set<string>();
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
      raw: o,
    };
  });
}

/** Wire format of one option sent to the client UI. `key` = "<registrationId>\u0001<optionName>". */
export interface WireOption {
  key: string;
  label: string;
  icon: string | null;
  distance: number;
  order: number;
  local?: boolean;
}

export const KEY_SEP = "\u0001";
export const optionKey = (regId: string, name: string) => regId + KEY_SEP + name;
export function splitKey(key: string): [string, string] | null {
  const i = key.indexOf(KEY_SEP);
  return i <= 0 ? null : [key.slice(0, i), key.slice(i + 1)];
}

export function sortOptions(a: WireOption, b: WireOption): number {
  return a.order - b.order || a.label.localeCompare(b.label);
}

/** Network event names. */
export const EV = {
  ready: "arcane-target:ready",
  config: "arcane-target:config",
  resolve: "arcane-target:resolve",
  resolved: "arcane-target:resolved",
  select: "arcane-target:select",
  selectResult: "arcane-target:selectResult",
  enabled: "arcane-target:enabled",
  invalidate: "arcane-target:invalidate",
} as const;

export interface TargetConfig {
  activationKey: string;
  mode: "hold" | "toggle";
  selectKey: string;
  rayLength: number;
  defaultDistance: number;
  traceIntervalMs: number;
  traceCharacters: boolean;
  freezeMovement: boolean;
  zoneGridCm: number;
  resolveRatePerSecond: number;
  distanceToleranceCm: number;
  canInteractTimeoutMs: number;
  theme: { eye: string; active: string; text: string; background: string; accent: string };
  debug: boolean;
}

export const DEFAULT_CONFIG: TargetConfig = {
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
  debug: false,
};

export function mergeConfig(raw: unknown): TargetConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<TargetConfig>;
  const out: TargetConfig = { ...DEFAULT_CONFIG, ...r, theme: { ...DEFAULT_CONFIG.theme, ...(r.theme ?? {}) } };
  if (out.mode !== "hold" && out.mode !== "toggle") out.mode = "hold";
  for (const k of ["rayLength", "defaultDistance", "traceIntervalMs", "zoneGridCm", "resolveRatePerSecond", "distanceToleranceCm", "canInteractTimeoutMs"] as const) {
    if (!(typeof out[k] === "number" && out[k] > 0)) out[k] = DEFAULT_CONFIG[k];
  }
  out.traceIntervalMs = Math.max(16, out.traceIntervalMs);
  return out;
}
