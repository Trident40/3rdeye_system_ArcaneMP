// arcane-target-examples — client.
const Target = Imports.get("arcane-target");

// Receives clientEvent payloads: { option, args, hit }.
Events.on("examples:openBoard", () => {
  Game.notify("Notice: Quidditch tryouts on Saturday.");
});

// A tiny "menu": in a real resource, open your own web view here (see the Web views guide).
Events.on("examples:openShop", (payload) => {
  Game.notify(`Stall "${payload.args.stall}": type 1 for a Chocolate Frog, 2 for Wiggenweld.`);
  const unbind = () => { Key.unbind("1"); Key.unbind("2"); };
  Key.bind("1", () => { Events.emitServer("examples:buy", { item: "Chocolate Frog" }); unbind(); });
  Key.bind("2", () => { Events.emitServer("examples:buy", { item: "Wiggenweld Potion" }); unbind(); });
  setTimeout(unbind, 10000);
});

// A client-only option: purely cosmetic, no server round trip.
Target.addLocal({ type: "global", entityType: "beast" }, [
  { name: "admire", label: "Admire creature", icon: "🦄", onSelect: () => Game.notify("What a magnificent beast.") },
], { resource: "arcane-target-examples" });
