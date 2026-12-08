import * as esbuild from "esbuild";

await esbuild.build({
  entryPoints: ["src/lib/weekly-report-bundle-entry.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outfile: "sync-relay/weekly-story-bundle.mjs",
  alias: { "@": "./src" },
  define: { "import.meta.env.VITE_SYNC_RELAY_URL": "undefined" },
  logLevel: "info",
});
