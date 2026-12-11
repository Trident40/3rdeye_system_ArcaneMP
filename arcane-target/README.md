# arcane-target

A third-eye targeting system for **ArcaneMP** (Hogwarts Legacy multiplayer), in the spirit of FiveM's `ox_target` / `qb-target`.

Hold **Left Alt** and an eye appears in the middle of the screen. When you aim at something that has options (another player, an NPC, a beast, a prop or a spot in the world), the eye lights up and the options appear next to it. **Left-click** to open the menu, then click an option.

Your other resources add the options through exports. arcane-target handles the eye, the ray, the menu, the distance checks and the security.

- Standalone. It needs no Foundations resources, though it works alongside them.
- Written in TypeScript against `@hogwartsmp/types` **1.17.4**.
- Server-authoritative. The client only reports what it aimed at, and the server re-checks the target, the distance and your `canInteract` before anything runs.

---

## Contents

1. [Install](#install)
2. [Controls](#controls)
3. [Configuration](#configuration)
4. [Quick start](#quick-start)
5. [Options](#options): every field
6. [Targets](#targets): what you can attach options to
7. [Player-to-player interactions](#player-to-player-interactions)
8. [Props / world objects](#props--world-objects)
9. [Zones](#zones)
10. [NPCs, beasts and characters](#npcs-beasts-and-characters)
11. [Menus: opening your own UI](#menus-opening-your-own-ui)
12. [Callbacks vs events](#callbacks-vs-events)
13. [Client-only options](#client-only-options)
14. [Turning the eye off](#turning-the-eye-off)
15. [Removing options](#removing-options)
16. [Full API reference](#api-reference)
17. [TypeScript](#typescript)
18. [Security model](#security-model)
19. [Console commands and debugging](#console-commands-and-debugging)
20. [Building from source](#building-from-source)
21. [Known limitations](#known-limitations)

---

## Install

1. Copy the `arcane-target` folder into your server's `resources/` folder:

   ```text
   server/
   └── resources/
       └── arcane-target/
           ├── package.json
           ├── config.json
           ├── dist/server.js
           ├── dist/client.js
           └── ui/
   ```

   `dist/` is already built. You only need Node to rebuild it after you change the source (see [Building from source](#building-from-source)).

2. Restart the server. ArcaneMP picks up every folder in `resources/`. You should see this in the console:

   ```text
   [arcane-target] ready (key lalt, hold mode)
   ```

3. In **each resource that uses it**, add the dependency to that resource's `package.json`. This makes arcane-target start first and stops the "undeclared dependency" warning:

   ```json
   {
     "name": "my-resource",
     "mafiahub": {
       "serverScripts": ["server/main.js"],
       "resourceDependencies": ["arcane-target"]
     }
   }
   ```

4. *(Optional)* Drop `arcane-target-examples` into `resources/` too. It's a working demo of everything in this README. In game, try `/barrel`, `/where`, `/eyeoff` and `/eyeon`, then hold Left Alt and aim at the barrel or another player.

Players don't install anything. The client half ships to them automatically when they join.

---

## Controls

| Action | Default |
| --- | --- |
| Show the eye | Hold **Left Alt** (`"mode": "toggle"` makes it press-to-toggle) |
| Open the menu on the current target | **Left-click** |
| Pick an option | Click it, or press its number key **1–9**, or use **↑/↓** or **W/S** and then **Enter**/**E** |
| Close | Release Alt, **Esc**, **right-click**, or click empty space |

While the eye is held, only spellcasting is blocked, so the click doesn't also fire a spell. You can still walk and look around. Set `"freezeMovement": true` to stop the player in place while aiming instead.

---

## Configuration

Edit `config.json` in the resource folder, then restart the resource. The server reads it and sends it to every client, so players can't change it.

| Key | Default | Meaning |
| --- | --- | --- |
| `activationKey` | `"lalt"` | Key that shows the eye. Any ArcaneMP key name: `lalt`, `g`, `f3`, `mouse4`, … |
| `mode` | `"hold"` | `"hold"` or `"toggle"` |
| `selectKey` | `"mouse1"` | Opens the menu on the current target |
| `rayLength` | `1500` | How far the eye ray reaches, in cm (15 m) |
| `defaultDistance` | `300` | Max player→target distance for an option that doesn't set its own, in cm |
| `traceIntervalMs` | `50` | How often the eye re-aims (min 16) |
| `traceCharacters` | `true` | Also trace character capsules, which is needed to target non-hostile players |
| `freezeMovement` | `false` | Also stop the player moving while the eye is held (casting is always blocked) |
| `zoneGridCm` | `25` | How far the aim point must move before zones are re-checked |
| `resolveRatePerSecond` | `20` | Server rate limit on "what's here?" requests per player |
| `distanceToleranceCm` | `150` | Slack on the server's distance check (entity origin vs. where you aimed) |
| `canInteractTimeoutMs` | `250` | An async `canInteract` slower than this counts as "no" |
| `theme` | … | Colours: `eye`, `active`, `text`, `background`, `accent` (any CSS colour) |
| `debug` | `false` | Logs resolves and selects to the server console |

Distances are Hogwarts Legacy world units: **centimetres** (100 = 1 m).

---

## Quick start

In any **server** script:

```js
const Target = Imports.get("arcane-target");

Target.addGlobalNpc([
  {
    name: "talk",
    label: "Talk",
    icon: "💬",
    distance: 250,
    onSelect: ({ player, entity }) => {
      player.sendChat(`You talk to NPC #${entity.id}.`);
    },
  },
], { resource: "my-resource" });
```

That's the whole integration. Hold Alt, aim at any NPC within 2.5 m, click, then click **Talk**.

Always pass `{ resource: "<your resource name>" }`. arcane-target then removes your options automatically when your resource stops or restarts, so you never get duplicates or dead handlers.

---

## Options

Every `add*` call takes one option or an array of them. An array becomes a menu.

```js
{
  name: "search",            // required, unique within this registration
  label: "Search barrel",    // required, the text shown
  icon: "🛢️",                // optional: emoji/glyph, or an image URL (fw://resources/my-res/ui/icon.png)
  distance: 200,             // optional, max cm from the player; default config.defaultDistance
  order: 0,                  // optional, lower sorts first, then alphabetical
  args: { loot: "common" },  // optional, anything; passed back to you

  canInteract: (ctx) => true,      // optional, hide the option unless this returns true (may be async)
  onSelect: (ctx) => { ... },      // optional, runs on the SERVER when picked (may be async)
  serverEvent: "my:event",         // optional, Events.emit("my:event", ctx) on the server bus
  clientEvent: "my:clientEvent",   // optional, sent to the selecting player's client: { option, args, hit }
}
```

You can combine `onSelect`, `serverEvent` and `clientEvent` on one option. They all fire, in that order.

### The context (`ctx`)

Every server `canInteract` and `onSelect` receives:

| Field | What it is |
| --- | --- |
| `player` | The ArcaneMP `Player` using the eye |
| `entity` | The live target: a `Player`, `NPC`, `Beast`, `WorldObject` or `Character`, or `null` for zones and level objects |
| `hit.entity` | `{ type, id }` of the target, or `null` |
| `hit.levelObject` | The placed level object's key, or `null` |
| `hit.location` | Where the eye ray hit, `{ x, y, z }` |
| `distance` | Player → target in cm, measured on the server |
| `registrationId` | The id your `add*` call returned |
| `option` | The option's `name` |
| `args` | The option's `args` |

`canInteract` runs twice: when the player aims (to decide what to show) and again on click (in case things changed). Keep it fast. If it throws or takes longer than `canInteractTimeoutMs`, the option is hidden.

---

## Targets

| Export | Attaches options to |
| --- | --- |
| `addGlobalPlayer(options, meta)` | Every other player |
| `addGlobalNpc(options, meta)` | Every NPC |
| `addGlobalBeast(options, meta)` | Every beast |
| `addGlobalObject(options, meta)` | Every world object (prop) |
| `addGlobalCharacter(options, meta)` | Every scripted character |
| `addEntity(ids, options, meta)` | Specific entities by network id (`entity.id`) |
| `addModel(models, options, meta)` | World objects whose `modelPath` matches (`meta.match`: `"exact"` default, or `"contains"`) |
| `addLevelObject(keys, options, meta)` | Placed level objects (the map's own chests, benches, doors…) by `LevelObjects` key |
| `addSphereZone({ center, radius, areaId? }, options, meta)` | Any surface you aim at inside a sphere |
| `addBoxZone({ center, size, heading?, areaId? }, options, meta)` | Any surface inside a (rotated) box |
| `add(targetSpec, options, meta)` | The generic form behind all of the above |

When one thing matches several registrations, for example a barrel that has `addEntity`, `addModel` and `addGlobalObject` options, the player sees all of them in one menu.

`meta` is `{ resource?: string, id?: string }`. With an `id`, registering again under the same id **replaces** the old one, which is handy for options you rebuild. Every `add*` returns the registration id.

---

## Player-to-player interactions

`addGlobalPlayer` options show when you aim at **another** player, never at yourself. `ctx.player` is the one aiming and `ctx.entity` is the one being aimed at.

```js
const Target = Imports.get("arcane-target");
const RES = "my-social";

Target.addGlobalPlayer([
  {
    name: "wave",
    label: "Wave",
    icon: "👋",
    distance: 500,
    onSelect: ({ player, entity }) => {
      entity.sendChat(`${player.nickname} waves at you.`);
      player.sendChat(`You wave at ${entity.nickname}.`);
    },
  },
  {
    name: "giveGold",
    label: "Give 10 Galleons",
    icon: "🪙",
    distance: 200,
    canInteract: ({ player }) => getGold(player) >= 10,    // your own economy
    onSelect: ({ player, entity }) => transferGold(player, entity, 10),
  },
], { resource: RES });
```

### Request → accept flows

`canInteract` sees both players, so you can show different options to each side. This duel invite is from the examples:

```js
const pending = new Map(); // challengedId -> challengerId

Target.addGlobalPlayer([
  {
    name: "duel", label: "Challenge to a duel", icon: "⚔️",
    canInteract: ({ entity }) => !pending.has(entity.id),
    onSelect: ({ player, entity }) => {
      pending.set(entity.id, player.id);
      entity.sendChat(`${player.nickname} challenges you! Aim at them and pick "Accept duel".`);
      setTimeout(() => pending.delete(entity.id), 30_000);
    },
  },
  {
    name: "accept", label: "Accept duel", icon: "✅",
    // Only the challenged player sees this, and only while aiming at the challenger.
    canInteract: ({ player, entity }) => pending.get(player.id) === entity.id,
    onSelect: ({ player, entity }) => { pending.delete(player.id); startDuel(entity, player); },
  },
], { resource: "my-duels" });
```

### Role-gated options (staff, guards, prefects…)

```js
Target.addGlobalPlayer([
  { name: "kick", label: "Kick from server", icon: "🚫",
    canInteract: ({ player }) => isStaff(player.accountId),
    onSelect: ({ entity }) => entity.kick("Kicked by staff") },
], { resource: "my-admin" });
```

Players who fail `canInteract` never see the option, and the server checks it again on click, so a modified client can't trigger it.

---

## Props / world objects

### A prop you spawn

Spawn the object, then attach options to its id. Remove the registration when you destroy the object.

```js
const BARREL = "/Game/Environment/BanditCamps/Interactables/SM_Int_BCProps_Barrel_001_W.SM_Int_BCProps_Barrel_001_W";

const barrel = WorldObject.create("loot-barrel-1", BARREL, { x: 1200, y: 5600, z: 310 });
const regId = Target.addEntity(barrel.id, [
  { name: "search", label: "Search", icon: "🔍", onSelect: ({ player }) => giveLoot(player) },
  { name: "smash", label: "Smash", icon: "💥", onSelect: () => { barrel.destroy(); Target.remove(regId); } },
], { resource: "my-loot" });
```

### Every prop of a model

`addModel` matches by mesh path, so it also covers props that **other** resources spawn later:

```js
Target.addModel("Cauldron", [
  { name: "brew", label: "Brew a potion", icon: "⚗️", clientEvent: "potions:openBrewing" },
], { resource: "my-potions", match: "contains" });
```

Use `match: "exact"` (the default) with the full `/Game/...` path when a substring would catch too much.

### The map's own placed objects

Benches, chests and other objects placed in the level have no entity id, but they have a `LevelObjects` key that's the same on every client. Turn `debug` on, aim at one, and the key shows in the server log. Then:

```js
Target.addLevelObject("<key from the log>", [
  { name: "sit", label: "Sit", icon: "🪑", onSelect: ({ player }) => sitPlayer(player) },
], { resource: "my-furniture" });
```

---

## Zones

A zone matches whatever surface you aim at inside it: a wall, a counter, a patch of floor. Use one when there's nothing targetable at the spot.

```js
// Sphere: center + radius (cm)
Target.addSphereZone({ center: { x: 100, y: 200, z: 300 }, radius: 120 }, [
  { name: "pray", label: "Light a candle", icon: "🕯️", onSelect: ({ player }) => player.sendChat("The candle flickers.") },
], { resource: "my-chapel" });

// Box: center, full size, heading in degrees around Z
Target.addBoxZone({ center: { x: 500, y: -40, z: 310 }, size: { x: 400, y: 120, z: 200 }, heading: 35 }, [
  { name: "counter", label: "Ring the bell", icon: "🔔", serverEvent: "shop:ring" },
], { resource: "my-shop" });
```

Add `areaId: "Overland"` (or a dungeon's area id) when the same coordinates exist on more than one map. The zone then only matches players in that area.

Use `/where` in the examples resource to read your position, or log `player.position`.

---

## NPCs, beasts and characters

```js
Target.addGlobalNpc([{ name: "greet", label: "Greet", onSelect: ({ player }) => player.sendChat("Hello!") }], { resource: RES });
Target.addGlobalBeast([{ name: "pet", label: "Pet", icon: "🐾", distance: 200, onSelect: petBeast }], { resource: RES });

// One specific NPC you spawned:
const shopkeeper = NPC.create("<enemy id>", { x: 0, y: 0, z: 0, disposition: "friendly" });
Target.addEntity(shopkeeper.id, [
  { name: "shop", label: "Browse wares", icon: "🛒", clientEvent: "shop:open" },
  { name: "talk", label: "Talk", icon: "💬", onSelect: startDialogue },
], { resource: "my-shop" });
```

---

## Menus: opening your own UI

The eye's menu is the list of options itself. For anything bigger, such as a shop, a dialogue or a crafting screen, use `clientEvent` to tell the selecting player's client to open **your** web view:

```js
// server
Target.addEntity(shopkeeper.id, [
  { name: "shop", label: "Browse wares", icon: "🛒", clientEvent: "shop:open", args: { shopId: "honeydukes" } },
], { resource: "my-shop" });

Events.onClient("shop:buy", (player, payload) => {
  // Validate: does the item exist, can they afford it, are they still near the shop?
});
```

```js
// client
let view = null;
Events.on("shop:open", ({ args }) => {
  if (view !== null) return;
  view = Web.createView("fw://resources/my-shop/ui/index.html", { focus: true });
  Web.on(view, "ready", () => Web.emit(view, "stock", loadStock(args.shopId)));
  Web.on(view, "buy", (p) => Events.emitServer("shop:buy", p));
  Web.on(view, "close", () => { Web.destroyView(view); view = null; });
});
```

The `clientEvent` payload is `{ option, args, hit }`. See the ArcaneMP *Web views* guide for the page side.

**Want the menu content to depend on state?** Put the logic in `canInteract`, for example "Unlock" when locked and "Lock" when unlocked. Each is its own option and only the right one shows:

```js
Target.addEntity(door.id, [
  { name: "lock",   label: "Lock",   icon: "🔒", canInteract: () => !isLocked(door), onSelect: () => setLocked(door, true) },
  { name: "unlock", label: "Unlock", icon: "🔓", canInteract: () =>  isLocked(door), onSelect: () => setLocked(door, false) },
], { resource: "my-doors" });
```

---

## Callbacks vs events

Use whichever fits your code:

| Style | Use it when |
| --- | --- |
| `onSelect: (ctx) => {...}` | The logic lives in the resource that registers the option |
| `serverEvent: "name"` | Another server resource should handle it: `Events.on("name", (ctx) => …)` |
| `clientEvent: "name"` | The selecting player's client should react (open UI, play a sound) |

arcane-target also emits **`arcane-target:selected`** with the `ctx` on the server bus after every successful selection, which is useful for logging and analytics.

---

## Client-only options

For purely cosmetic things that need no server (play a local sound, show a tooltip), a **client** script can register options locally:

```js
// client script
const Target = Imports.get("arcane-target");

Target.addLocal({ type: "global", entityType: "beast" }, [
  { name: "admire", label: "Admire", icon: "🦄", onSelect: (ctx) => Game.notify("What a magnificent beast.") },
  { name: "photo",  label: "Take a photo", event: "camera:snap" },          // client bus event
  { name: "report", label: "Report", serverEvent: "reports:beast" },        // Events.emitServer(...)
], { resource: "my-resource" });
```

Local options support the same targets except `model` (the client can't read models). They're checked on the client only, so **never** put anything that changes game state behind a local option without validating it on the server.

Other client exports: `removeLocal(id)`, `setEnabled(bool, holder)`, `isActive()` and `close()`.

---

## Turning the eye off

**Server**, for one player (cuffed, in a cutscene, in a minigame):

```js
Target.setPlayerEnabled(player, false);
// …later
Target.setPlayerEnabled(player, true);
```

**Client**, locally (your own UI is open, the player is flying):

```js
Target.setEnabled(false, "my-resource");   // each holder is independent
Target.setEnabled(true,  "my-resource");
```

The eye stays off while **any** holder has it off, so two resources can't fight over it.

---

## Removing options

```js
const id = Target.addGlobalNpc([...], { resource: RES });

Target.removeOption(id, "talk");        // drop one option (removes the registration once it's empty)
Target.remove(id);                      // drop the whole registration
Target.removeResource(RES);             // drop everything you registered
```

With `meta.resource` set, all of this happens automatically when your resource stops.

---

## API reference

### Server: `Imports.get("arcane-target")`

| Export | Returns |
| --- | --- |
| `add(target, options, meta?)` | registration id |
| `addGlobalPlayer / addGlobalNpc / addGlobalBeast / addGlobalObject / addGlobalCharacter(options, meta?)` | registration id |
| `addEntity(ids, options, meta?)` | registration id |
| `addModel(models, options, meta?)` | registration id (`meta.match`: `"exact"` / `"contains"`) |
| `addLevelObject(keys, options, meta?)` | registration id |
| `addSphereZone({ center, radius, areaId? }, options, meta?)` | registration id |
| `addBoxZone({ center, size, heading?, areaId? }, options, meta?)` | registration id |
| `remove(id)` | `boolean` |
| `removeOption(id, names)` | `boolean` |
| `removeResource(resource)` | number removed |
| `setPlayerEnabled(player, enabled)` | — |
| `list()` | every registration (debugging) |

### Client: `Imports.get("arcane-target")` in a client script

| Export | Returns |
| --- | --- |
| `addLocal(target, options, meta?)` | registration id |
| `removeLocal(id)` | `boolean` |
| `setEnabled(enabled, holder?)` | — |
| `isActive()` | `boolean` |
| `close()` | — |

### Target spec (for `add` / `addLocal`)

```ts
{ type: "global", entityType: "player" | "npc" | "worldObject" | "beast" | "character" | "any" }
{ type: "entity", ids: number[] }
{ type: "model", models: string[], match?: "exact" | "contains" }     // server only
{ type: "levelObject", keys: string[] }
{ type: "sphere", center: {x,y,z}, radius: number, areaId?: string }
{ type: "box", center: {x,y,z}, size: {x,y,z}, heading?: number, areaId?: string }
```

Bad input throws a readable `arcane-target: …` error from the `add*` call, so mistakes show up at startup.

---

## TypeScript

Copy `types/arcane-target.d.ts` into your resource for full autocomplete:

```ts
import type { ArcaneTargetServer, ServerSelectContext } from "./arcane-target";

const Target = Imports.get("arcane-target") as unknown as ArcaneTargetServer;

Target.addGlobalPlayer([{
  name: "wave",
  label: "Wave",
  onSelect: (ctx: ServerSelectContext<Player, Player>) => ctx.entity?.sendChat(`${ctx.player.nickname} waves.`),
}], { resource: "my-resource" });
```

Use `ArcaneTargetClient` for the client exports.

---

## Security model

- The client only says "I'm aiming at X at point P". The server checks that X exists, isn't the player themselves, and that P is within reach. It then runs `canInteract` and returns only the options that passed.
- On click, the server re-checks the same target from scratch: that it still exists and still matches, the distance against the **server's** positions, and `canInteract` again. Only then does `onSelect` run. A client can only pick an option the server offered it in its latest answer.
- Requests are rate-limited per player (`resolveRatePerSecond`).
- Your handlers still own their own rules. If an option gives items, check inventory space and so on inside `onSelect`.
- `clientEvent` and client-local options run on the player's machine. Anything they send back with `Events.emitServer` must be validated like any other client message.

---

## Console commands and debugging

In the server console:

```text
target list     # every registration: id, type, owning resource, option names
target debug    # toggle debug logging (resolves, selects, level-object keys)
```

The eye doesn't appear:
- Check the server log shows `[arcane-target] ready`.
- Check `activationKey` isn't a key your keyboard layout or another mod already uses.
- The eye won't open while chat or a focused web view has your input.

There's no option on something:
- Is it within the option's `distance`? The default is 3 m.
- Does `canInteract` return `true`?
- Run `target debug`, aim at the thing, and see what the server logs. A `0 option(s)` line means nothing matched.

Other players aren't targetable: keep `traceCharacters` on. ArcaneMP's normal visibility trace only reports players who are PvP-hostile.

---

## Building from source

```sh
cd resources/arcane-target
npm install
npm run typecheck   # both halves against @hogwartsmp/types
npm run build       # writes dist/server.js and dist/client.js
npm test            # smoke tests against a mocked runtime
```

Layout:

```text
src/shared/match.ts   target matching, validation, config — used by both sides
src/server/main.ts    registry, exports, resolve/select, rate limiting
src/client/main.ts    key polling, eye ray, menu, client-local options
ui/                   the eye + menu overlay (plain HTML/CSS/JS)
types/                public API types for consumers
```

Match `@hogwartsmp/types` to your server's ArcaneMP version.

---

## Known limitations

- **Not yet tested in a live game.** The resource typechecks against the real 1.17.4 declarations and passes its tests against a mocked runtime. In-game behaviour such as key handling and trace hits still needs a play test on a real server.
- **Left Alt.** ArcaneMP doesn't fire key *bindings* while Alt is held, so arcane-target *polls* `Key.isDown` instead. That's expected to work, but if Alt+click misbehaves on your setup, set `activationKey` to another key (for example `"g"` or `"mouse4"`) or use `"mode": "toggle"`.
- **No bone targeting** (wheels, doors of a vehicle, and so on). ArcaneMP only reports bones on the local player's own body.
- **No nested sub-menus.** Use `clientEvent` to open your own UI for deeper menus.
