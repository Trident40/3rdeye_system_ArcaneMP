// Bundles src/ into dist/server.js (Node, CJS) and dist/client.js (sandboxed V8, IIFE).
import { build } from "esbuild";

const common = { bundle: true, sourcemap: false, legalComments: "inline", logLevel: "info" };
await Promise.all([
  build({ ...common, entryPoints: ["src/server/main.ts"], outfile: "dist/server.js", platform: "node", target: "node22", format: "cjs" }),
  build({ ...common, entryPoints: ["src/client/main.ts"], outfile: "dist/client.js", platform: "neutral", target: "es2022", format: "iife" }),
]);
