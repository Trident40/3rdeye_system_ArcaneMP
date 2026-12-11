// arcane-target-examples — server. Every registration passes { resource: RES } so it is removed when this resource stops.
const RES = "arcane-target-examples";
const Target = Imports.get("arcane-target");

// ---------------------------------------------------------------- 1. Player-to-player interactions
// Shown when you aim the eye at ANOTHER player (never yourself).

const pendingDuels = new Map(); // targetId -> challengerId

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
    name: "duel",
    label: "Challenge to a duel",
    icon: "⚔️",
    distance: 400,
    // Hide the option while a challenge to that player is already pending.
    canInteract: ({ entity }) => !pendingDuels.has(entity.id),
    onSelect: ({ player, entity }) => {
      pendingDuels.set(entity.id, player.id);
      entity.sendChat(`${player.nickname} challenges you to a duel! Aim at them and pick "Accept duel".`);
      setTimeout(() => pendingDuels.delete(entity.id), 30000);
    },
  },
  {
    name: "accept",
    label: "Accept duel",
    icon: "✅",
    distance: 400,
    // Only shown to the challenged player, while aiming at the challenger.
    canInteract: ({ player, entity }) => pendingDuels.get(player.id) === entity.id,
    onSelect: ({ player, entity }) => {
      pendingDuels.delete(player.id);
      player.sendChat(`Duel with ${entity.nickname} accepted.`);
      entity.sendChat(`${player.nickname} accepted your duel.`);
      // Start your duel here (see the PvP guides: Pvp / WandLink APIs).
    },
  },
  {
    // Event style: any other resource can listen for "examples:inspectPlayer" on the server bus.
    name: "inspect",
    label: "Inspect",
    icon: "🔍",
    serverEvent: "examples:inspectPlayer",
  },
], { id: "examples:players", resource: RES });

Events.on("examples:inspectPlayer", (ctx) => {
  ctx.player.sendChat(`${ctx.entity.nickname} is ${Math.round(ctx.distance / 100)} m away.`);
});

// ---------------------------------------------------------------- 2. A prop you spawn yourself
// Spawn a world object, then attach options to its network id.

const BARREL = "/Game/Environment/BanditCamps/Interactables/SM_Int_BCProps_Barrel_001_W.SM_Int_BCProps_Barrel_001_W";
let barrelReg = null;

function spawnBarrel(at) {
  const barrel = WorldObject.create("examples-barrel", BARREL, { x: at.x + 200, y: at.y, z: at.z });
  if (!barrel) return null;
  if (barrelReg) Target.remove(barrelReg);
  barrelReg = Target.addEntity(barrel.id, [
    { name: "search", label: "Search barrel", icon: "🛢️", onSelect: ({ player }) => player.sendChat("You find 3 Galleons.") },
    { name: "kick", label: "Kick it over", icon: "🦶", onSelect: () => { barrel.destroy(); Target.remove(barrelReg); barrelReg = null; } },
  ], { id: "examples:barrel", resource: RES });
  return barrel;
}

// ---------------------------------------------------------------- 3. Every prop of one model
// addModel matches world objects by modelPath — including ones other resources spawn later.

Target.addModel("Barrel", [
  { name: "lean", label: "Lean on barrel", icon: "🧍", order: 10, onSelect: ({ player }) => player.sendChat("You lean on the barrel.") },
], { id: "examples:anyBarrel", resource: RES, match: "contains" });

// ---------------------------------------------------------------- 4. A zone (works on plain level geometry)
// Aim at any surface inside the box. Change the coordinates to a spot on your map ("/where" below helps).

Target.addBoxZone({ center: { x: 0, y: 0, z: 0 }, size: { x: 300, y: 300, z: 200 }, heading: 0 }, [
  { name: "noticeboard", label: "Read noticeboard", icon: "📜", clientEvent: "examples:openBoard" },
], { id: "examples:board", resource: RES });

// ---------------------------------------------------------------- 5. NPCs
Target.addGlobalNpc([
  { name: "greet", label: "Greet", icon: "🎩", onSelect: ({ player }) => player.sendChat("The witch nods at you.") },
], { id: "examples:npcs", resource: RES });

// ---------------------------------------------------------------- 6. Opening your own menu
// clientEvent sends the event to the selecting player's client; the client script opens whatever UI you like.
Target.addGlobalObject([
  { name: "shop", label: "Open stall", icon: "🛒", clientEvent: "examples:openShop", args: { stall: "general" } },
], { id: "examples:shop", resource: RES });

// The client sends back what was bought. Treat it as a claim and validate it.
Events.onClient("examples:buy", (player, payload) => {
  const item = payload && typeof payload.item === "string" ? payload.item : null;
  if (!["Chocolate Frog", "Wiggenweld Potion"].includes(item)) return;
  player.sendChat(`You bought a ${item}.`);
});

// ---------------------------------------------------------------- chat helpers for testing
Events.on("chatCommand", (player, _message, command) => {
  if (command === "barrel") {
    spawnBarrel(player.position);
    player.sendChat("Barrel spawned 2 m away. Hold Left Alt and aim at it.");
  } else if (command === "where") {
    const p = player.position;
    player.sendChat(`x=${Math.round(p.x)} y=${Math.round(p.y)} z=${Math.round(p.z)}`);
  } else if (command === "eyeoff") {
    Target.setPlayerEnabled(player, false);
  } else if (command === "eyeon") {
    Target.setPlayerEnabled(player, true);
  }
});
