// Runs dist/server.js and dist/client.js against a mocked ArcaneMP runtime, wired together.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const tick = () => new Promise((r) => setImmediate(r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function bus() {
  const h = new Map();
  return {
    on(n, f) { (h.get(n) ?? h.set(n, []).get(n)).push(f); return () => {}; },
    async emit(n, ...a) { for (const f of h.get(n) ?? []) await f(...a); },
    has: (n) => (h.get(n) ?? []).length,
  };
}

function setup() {
  const serverBus = bus(), clientBus = bus(), fromClient = bus();
  const exportsS = {}, exportsC = {};
  const timers = [];
  const notes = [];

  // ---- server world
  const me = { id: 1, nickname: "Tester", position: { x: 0, y: 0, z: 0 }, location: () => ({ areaId: "Overland" }),
    emit: (name, json) => clientBus.emit(name, json == null ? undefined : JSON.parse(json)) };
  const npc = { id: 50, position: { x: 200, y: 0, z: 0 } };
  const obj = { id: 60, position: { x: 250, y: 0, z: 0 }, modelPath: "/Game/Props/Cauldron_01" };
  const serverGlobals = {
    console: { log() {}, warn: (...a) => notes.push(a.join(" ")), info() {} },
    setTimeout, clearTimeout, setInterval: () => 0,
    Events: {
      on: serverBus.on, emit: serverBus.emit, onClient: fromClient.on,
      emitAllClients: (n, p) => clientBus.emit(n, p),
    },
    Exports: { register: (n, f) => { exportsS[n] = f; return true; } },
    PlayerManager: { getById: (id) => (id === 1 ? me : null), getAll: () => [me] },
    NPCManager: { getAll: () => [npc] }, BeastManager: { getAll: () => [] },
    WorldObjectManager: { getAll: () => [obj] }, CharacterManager: { getAll: () => [] },
  };
  const sctx = vm.createContext({ ...serverGlobals, require: createRequire(path.join(root, "dist/server.js")), __dirname: path.join(root, "dist"), module: { exports: {} }, process });
  vm.runInContext(fs.readFileSync(path.join(root, "dist/server.js"), "utf8"), sctx);

  // ---- client
  const keys = new Set();
  let aim = null; // what the trace returns
  const ui = [];
  let focused = false;
  const pageHandlers = {};
  const clientGlobals = {
    console: { log() {}, warn: (...a) => notes.push(a.join(" ")) },
    setTimeout, clearTimeout,
    setInterval: (f) => { timers.push(f); return timers.length; },
    Promise,
    Events: { on: clientBus.on, emit: clientBus.emit, emitServer: (n, p) => fromClient.emit(n, me, JSON.parse(JSON.stringify(p ?? null))) },
    Exports: { register: (n, f) => { exportsC[n] = f; return true; } },
    Key: { isDown: (k) => keys.has(k) },
    Camera: { capture: () => ({ position: { x: -300, y: 0, z: 0 }, rotation: { pitch: 0, yaw: 0, roll: 0 } }) },
    World: { lineTrace: (s, e, o) => (o?.objectTypes ? (aim?.pawn ?? null) : (aim?.vis ?? null)) },
    LocalPlayer: { getPosition: () => me.position, setCastingEnabled() {}, stopPlayerInput: () => true, restorePlayerInput: () => true },
    Game: { notify: (t) => notes.push("notify:" + t) },
    Web: {
      createView: () => 7, on: (v, n, f) => { pageHandlers[n] = f; }, emit: (v, n, p) => ui.push([n, p]),
      showView() {}, hideView() {}, focusView: (v, f = true) => { focused = f; },
    },
  };
  const cctx = vm.createContext(clientGlobals);
  vm.runInContext(fs.readFileSync(path.join(root, "dist/client.js"), "utf8"), cctx);

  return {
    me, npc, obj, keys, ui, notes, exportsS, exportsC, serverBus,
    setAim(a) { aim = a; },
    async run(n = 1) { for (let i = 0; i < n; i++) { for (const f of timers) f(); await tick(); await tick(); } },
    page: (n, p) => pageHandlers[n]?.(p),
    get focused() { return focused; },
    lastState: () => { const v = [...ui].reverse().find(([n]) => n === "state")?.[1]; return v && JSON.parse(JSON.stringify(v)); },
  };
}

const hitOn = (entity, location) => ({ location, impactPoint: location, normal: { x: 0, y: 0, z: 1 }, impactNormal: { x: 0, y: 0, z: 1 },
  distance: 400, time: 0.3, startPenetrating: false, objectType: "pawn", surface: null, actor: null, component: null, bone: null, levelObject: null, entity });

test("npc option: aim, resolve, open menu, select runs server handler", async () => {
  const t = setup();
  await tick(); await tick();
  t.page("ready");
  const calls = [];
  const id = t.exportsS.addGlobalNpc([
    { name: "talk", label: "Talk", icon: "💬", onSelect: (ctx) => calls.push(["talk", ctx.entity.id, Math.round(ctx.distance)]) },
    { name: "secret", label: "Secret", canInteract: () => false },
    { name: "far", label: "Far away thing", distance: 50 },
  ], { resource: "test-res" });
  assert.match(id, /^test-res:/);

  t.setAim({ pawn: hitOn({ type: "npc", id: 50 }, { x: 200, y: 0, z: 90 }) });
  t.keys.add("lalt");
  await t.run(3);
  const st = t.lastState();
  assert.equal(st.active, true);
  assert.deepEqual(st.options.map((o) => o.label), ["Talk"], "canInteract=false and out-of-range options hidden");

  t.keys.add("mouse1");
  await t.run(1);
  assert.equal(t.focused, true, "menu focused on click");
  const menu = [...t.ui].reverse().find(([n]) => n === "menu")[1];
  t.page("select", { key: menu.options[0].key });
  await tick(); await tick(); await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [["talk", 50, 200]]);
  assert.equal(t.focused, false);
});

test("model, zone, events, removal, rate-limited claims", async () => {
  const t = setup();
  await tick(); await tick();
  t.page("ready");
  const got = [];
  t.serverBus.on("cauldron:brew", (ctx) => got.push(["brew", ctx.entity.id]));
  t.exportsS.addModel("cauldron", [{ name: "brew", label: "Brew", serverEvent: "cauldron:brew" }], { match: "contains", resource: "potions" });
  t.exportsS.addSphereZone({ center: { x: 150, y: 0, z: 0 }, radius: 100 }, [{ name: "sit", label: "Sit", onSelect: () => got.push(["sit"]) }], { id: "bench" });

  // aim at the cauldron object
  t.setAim({ vis: { ...hitOn({ type: "worldObject", id: 60 }, { x: 250, y: 0, z: 40 }), objectType: "worldDynamic" } });
  t.keys.add("lalt");
  await t.run(3);
  assert.deepEqual(t.lastState().options.map((o) => o.label), ["Brew"]);
  t.keys.add("mouse1"); await t.run(1);
  let menu = [...t.ui].reverse().find(([n]) => n === "menu")[1];
  t.page("select", { key: menu.options[0].key });
  await tick(); await tick(); await tick();
  assert.deepEqual(got, [["brew", 60]]);

  // zone: aim at the floor inside the sphere (needs a fresh alt press)
  t.keys.clear(); await t.run(1);
  t.setAim({ vis: { ...hitOn(null, { x: 160, y: 20, z: 0 }), objectType: "worldStatic" } });
  t.keys.add("lalt"); await t.run(3);
  assert.deepEqual(t.lastState().options.map((o) => o.label), ["Sit"]);

  // removing the resource's registrations invalidates
  assert.equal(t.exportsS.removeResource("potions"), 1);
  assert.equal(t.exportsS.list().length, 1);
  await t.serverBus.emit("resourceStop", "nobody");
  assert.equal(t.exportsS.list().length, 1);
  assert.equal(t.exportsS.remove("bench"), true);
  await wait(120); await t.run(2);
  assert.deepEqual(t.lastState().options, []);
});

test("bad registrations throw readable errors", () => {
  const t = setup();
  assert.throws(() => t.exportsS.add({ type: "nope" }, [{ name: "a", label: "A" }]), /unknown target type/);
  assert.throws(() => t.exportsS.addGlobalNpc([{ name: "a" }]), /needs a label/);
  assert.throws(() => t.exportsS.addGlobalNpc([{ name: "a", label: "A" }, { name: "a", label: "B" }]), /duplicate/);
  assert.throws(() => t.exportsC.addLocal({ type: "model", models: ["x"] }, [{ name: "a", label: "A" }]), /server-only/);
});

test("client-local option and setPlayerEnabled", async () => {
  const t = setup();
  await tick(); await tick();
  t.page("ready");
  const local = [];
  t.exportsC.addLocal({ type: "global", entityType: "npc" }, [{ name: "inspect", label: "Inspect", onSelect: (c) => local.push(c.hit.entity.id) }]);
  t.setAim({ pawn: hitOn({ type: "npc", id: 50 }, { x: 200, y: 0, z: 90 }) });
  t.keys.add("lalt"); await t.run(3);
  assert.deepEqual(t.lastState().options.map((o) => o.label), ["Inspect"]);
  t.keys.add("mouse1"); await t.run(1);
  const menu = [...t.ui].reverse().find(([n]) => n === "menu")[1];
  t.page("select", { key: menu.options[0].key });
  await tick();
  assert.deepEqual(local, [50]);

  t.exportsS.setPlayerEnabled(t.me, false);
  t.keys.clear(); await t.run(1);
  t.keys.add("lalt"); await t.run(2);
  assert.notEqual(t.lastState()?.active, true, "eye stays off while disabled");
});
