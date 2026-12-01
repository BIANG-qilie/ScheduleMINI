import { build } from "esbuild";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const version = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;
const outfile = path.join(root, "dist", "cli", "schedulemini.cjs");

await build({
  absWorkingDir: root,
  entryPoints: [path.join(root, "src", "cli", "main.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outfile,
  legalComments: "none",
  plugins: [
    {
      name: "at-alias",
      setup(build) {
        build.onResolve({ filter: /^@\// }, (args) => {
          const base = path.join(root, "src", args.path.slice(2));
          const candidates = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")];
          const found = candidates.find((candidate) => existsSync(candidate));
          return { path: found ?? `${base}.ts` };
        });
      },
    },
  ],
  define: {
    "import.meta.env.VITE_SYNC_RELAY_URL": '""',
  },
  banner: {
    js: `globalThis.__SCHEDULEMINI_VERSION__=${JSON.stringify(version)};`,
  },
});

const sea = process.argv.includes("--sea");
if (!sea) {
  process.stdout.write(`${outfile}\n`);
  process.exit(0);
}

const blob = path.join(root, "dist", "cli", "sea-prep.blob");
const seaConfig = path.join(root, "dist", "cli", "sea-config.json");
writeFileSync(
  seaConfig,
  JSON.stringify({
    main: outfile,
    output: blob,
    disableExperimentalSEAWarning: true,
  }),
);
execFileSync(process.execPath, ["--experimental-sea-config", seaConfig], {
  cwd: root,
  stdio: "inherit",
});

const outFlag = process.argv.indexOf("--out");
const ext = process.platform === "win32" ? ".exe" : "";
const dest =
  outFlag >= 0 && process.argv[outFlag + 1]
    ? path.resolve(process.argv[outFlag + 1])
    : path.join(root, "dist", "cli", `schedulemini${ext}`);
mkdirSync(path.dirname(dest), { recursive: true });
copyFileSync(process.execPath, dest);
chmodSync(dest, 0o755);
const postjectArgs = [
  dest,
  "NODE_SEA_BLOB",
  blob,
  "--sentinel-fuse",
  "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2",
  "--overwrite",
];
if (process.platform === "darwin") {
  postjectArgs.push("--macho-segment-name", "NODE_SEA");
}
execFileSync(process.execPath, [path.join(root, "node_modules", "postject", "dist", "cli.js"), ...postjectArgs], {
  cwd: root,
  stdio: "inherit",
});
process.stdout.write(`${dest}\n`);
