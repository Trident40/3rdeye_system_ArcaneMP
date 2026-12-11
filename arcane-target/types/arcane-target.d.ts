/**
 * arcane-target public API types.
 *
 * Copy this file into your own resource (or reference it) for autocomplete:
 *
 *   import type { ArcaneTargetServer } from "./arcane-target";
 *   const Target = Imports.get("arcane-target") as unknown as ArcaneTargetServer;
 *
 * All distances are Hogwarts Legacy world centimetres (100 = 1 m).
 */

export interface Vec3 { x: number; y: number; z: number }

/** Entity kinds a line trace can report, as the runtime names them. */
export type TargetEntityType = "player" | "npc" | "worldObject" | "beast" | "character";

/** What a registration attaches its options to. */
export type TargetSpec =
  /** Every entity of one kind ("any" = every replicated entity). */
  | { type: "global"; entityType: TargetEntityType | "any" }
  /** Specific entities by network id. */
  | { type: "entity"; ids: number[] }
  /** World objects whose modelPath matches. Server only: the client cannot read models. */
  | { type: "model"; models: string[]; match?: "exact" | "contains" }
  /** Placed level objects by their LevelObjects key (same on every client). */
  | { type: "levelObject"; keys: string[] }
  /** A sphere in the world: aiming at any surface inside it counts. */
  | { type: "sphere"; center: Vec3; radius: number; areaId?: string }
  /** An axis-aligned box rotated by heading (degrees, around Z). size is full width/depth/height. */
  | { type: "box"; center: Vec3; size: Vec3; heading?: number; areaId?: string };

/** What the client aimed at, as validated by the server. */
export interface TargetHitInfo {
  entity: { type: TargetEntityType; id: number } | null;
  levelObject: string | null;
  /** World point the eye ray hit. Client-reported; the server checks it is plausible. */
  location: Vec3;
}

/** Passed to canInteract and onSelect on the SERVER. */
export interface ServerSelectContext<P = any, E = any> {
  /** The player using the eye (ArcaneMP Player). */
  player: P;
  /** The live server entity that was targeted (Player, NPC, Beast, WorldObject, Character), or null for zones / level objects. */
  entity: E | null;
  hit: TargetHitInfo;
  /** Player → target distance in cm, measured on the server. */
  distance: number;
  /** Registration id the option belongs to. */
  registrationId: string;
  /** The option's name. */
  option: string;
  /** Whatever you put in the option's args. */
  args: unknown;
}

/** Passed to canInteract and onSelect on the CLIENT (client-local registrations). */
export interface ClientSelectContext {
  hit: TargetHitInfo;
  distance: number;
  registrationId: string;
  option: string;
  args: unknown;
}

interface BaseOption<Ctx> {
  /** Unique within this registration. Used by removeOption. */
  name: string;
  /** Text shown in the menu. */
  label: string;
  /** Optional icon: an emoji, a short glyph, or an image URL (fw://resources/... or https://...). */
  icon?: string;
  /** Max player → target distance in cm. Defaults to config.defaultDistance. */
  distance?: number;
  /** Lower sorts first. Default 0, then label. */
  order?: number;
  /** Anything; handed back to you in the context and in events. */
  args?: unknown;
  /** Return false (or a Promise of false) to hide the option. Checked when the player aims AND again on select. */
  canInteract?: (ctx: Ctx) => boolean | Promise<boolean>;
  /** Runs when the player picks the option. */
  onSelect?: (ctx: Ctx) => unknown;
}

export interface ServerTargetOption extends BaseOption<ServerSelectContext> {
  /**
   * Server bus event emitted on select, for resources that prefer events to callbacks:
   *   Events.on("my:event", (ctx: ServerSelectContext) => { ... })
   */
  serverEvent?: string;
  /** Client event sent to the selecting player only (payload: { option, args, hit }). */
  clientEvent?: string;
}

export interface ClientTargetOption extends BaseOption<ClientSelectContext> {
  /** Client bus event emitted on select (payload: ClientSelectContext). */
  event?: string;
  /** Server event sent via Events.emitServer on select (payload: { option, args, hit }). Validate it on the server. */
  serverEvent?: string;
}

export interface RegisterMeta {
  /** Stable id. Re-registering the same id replaces it. Auto-generated if omitted. */
  id?: string;
  /** Your resource's name. Set it and your registrations are removed automatically when your resource stops. */
  resource?: string;
}

/** Server exports: Imports.get("arcane-target") on the server. Every add* returns the registration id. */
export interface ArcaneTargetServer {
  add(target: TargetSpec, options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  addGlobalPlayer(options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  addGlobalNpc(options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  addGlobalBeast(options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  addGlobalObject(options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  addGlobalCharacter(options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  addEntity(ids: number | number[], options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  addModel(models: string | string[], options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta & { match?: "exact" | "contains" }): string;
  addLevelObject(keys: string | string[], options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  addSphereZone(zone: { center: Vec3; radius: number; areaId?: string }, options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  addBoxZone(zone: { center: Vec3; size: Vec3; heading?: number; areaId?: string }, options: ServerTargetOption | ServerTargetOption[], meta?: RegisterMeta): string;
  /** Removes a whole registration. */
  remove(registrationId: string): boolean;
  /** Removes one or more options (by name) from a registration. */
  removeOption(registrationId: string, names: string | string[]): boolean;
  /** Removes everything registered with meta.resource = name. */
  removeResource(resource: string): number;
  /** Turns the eye off/on for one player (e.g. while restrained, in a cutscene). */
  setPlayerEnabled(player: unknown, enabled: boolean): void;
  /** Debug listing of registrations. */
  list(): Array<{ id: string; resource: string | null; target: TargetSpec; options: string[] }>;
}

/** Client exports: Imports.get("arcane-target") in a client script. For purely local, cosmetic options. */
export interface ArcaneTargetClient {
  /** "model" targets are not supported on the client. */
  addLocal(target: Exclude<TargetSpec, { type: "model" }>, options: ClientTargetOption | ClientTargetOption[], meta?: RegisterMeta): string;
  removeLocal(registrationId: string): boolean;
  /** Turns the eye off/on locally (your resource's hold; the eye stays off while any resource holds it off). */
  setEnabled(enabled: boolean, holder?: string): void;
  isActive(): boolean;
  /** Closes the eye and menu if open. */
  close(): void;
}
