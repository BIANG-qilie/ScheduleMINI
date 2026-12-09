#!/usr/bin/env node
/**
 * 生成 macOS 安装包。
 * Tauri 自带的 bundle_dmg.sh 会挂载读写镜像再弹出；失败时日志只剩
 * “failed to run bundle_dmg.sh”，看不到 hdiutil 的输出。
 * 这里直接调用 hdiutil：卷内是 productName.app，文件名是 ScheduleMINI-<version>-universal.dmg。
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function readProductVersion(rootDir = root) {
  const productName = JSON.parse(
    readFileSync(path.join(rootDir, "src-tauri/tauri.conf.json"), "utf8"),
  ).productName;
  const version = JSON.parse(readFileSync(path.join(rootDir, "package.json"), "utf8")).version;
  if (!productName || !version) {
    throw new Error("缺少 productName 或 version");
  }
  return { productName, version };
}

export function macosDmgPlan(rootDir = root) {
  const { productName, version } = readProductVersion(rootDir);
  const appPath = path.join(
    rootDir,
    "src-tauri/target/universal-apple-darwin/release/bundle/macos",
    `${productName}.app`,
  );
  const outName = `ScheduleMINI-${version}-universal.dmg`;
  if (!/^ScheduleMINI-\d+\.\d+\.\d+-universal\.dmg$/.test(outName)) {
    throw new Error(`dmg 文件名不符合 ScheduleMINI-<version>-universal.dmg：${outName}`);
  }
  return {
    productName,
    version,
    appPath,
    outPath: path.join(rootDir, outName),
    outName,
    volname: productName,
  };
}

/**
 * 先把 .app 放进一个只含该包的目录再 -srcfolder，卷根才会是「念念笔记.app」，
 * 而不是包内的 Contents。Applications 替身在挂载后单独创建，避免 hdiutil 跟着链走。
 */
export function macosDmgCommands({ appPath, productName, outPath, stagingDir, rwPath, mountPoint }) {
  const stagedApp = path.join(stagingDir, `${productName}.app`);
  return [
    ["ditto", appPath, stagedApp],
    [
      "hdiutil",
      "create",
      "-volname",
      productName,
      "-srcfolder",
      stagingDir,
      "-ov",
      "-format",
      "UDRW",
      "-fs",
      "APFS",
      "-anyowners",
      rwPath,
    ],
    [
      "hdiutil",
      "attach",
      rwPath,
      "-mountpoint",
      mountPoint,
      "-readwrite",
      "-nobrowse",
      "-noverify",
      "-noautoopen",
    ],
    ["ln", "-sfn", "/Applications", path.join(mountPoint, "Applications")],
    ["hdiutil", "detach", mountPoint, "-force"],
    ["hdiutil", "convert", rwPath, "-format", "UDZO", "-o", outPath],
  ];
}

function run(command) {
  const [bin, ...args] = command;
  console.log(["+", bin, ...args].join(" "));
  const result = spawnSync(bin, args, {
    stdio: "inherit",
    env: {
      ...process.env,
      LANG: process.env.LANG && process.env.LANG !== "C" ? process.env.LANG : "en_US.UTF-8",
    },
  });
  if (result.status !== 0) {
    throw new Error(`${bin} 退出码 ${result.status ?? "null"}`);
  }
}

function createDmg() {
  const plan = macosDmgPlan();
  if (!existsSync(plan.appPath)) {
    throw new Error(`找不到应用包：${plan.appPath}`);
  }
  rmSync(plan.outPath, { force: true });
  const stagingDir = mkdtempSync(path.join(tmpdir(), "schedulemini-dmg-"));
  const mountPoint = mkdtempSync(path.join(tmpdir(), "schedulemini-mnt-"));
  const rwPath = path.join(tmpdir(), `schedulemini-rw-${process.pid}.dmg`);
  const commands = macosDmgCommands({
    appPath: plan.appPath,
    productName: plan.productName,
    outPath: plan.outPath,
    stagingDir,
    rwPath,
    mountPoint,
  });
  let detached = false;
  try {
    for (const command of commands) {
      run(command);
      if (command[0] === "hdiutil" && command[1] === "detach") detached = true;
    }
    console.log(plan.outPath);
  } finally {
    if (!detached) {
      spawnSync("hdiutil", ["detach", mountPoint, "-force"], { stdio: "ignore" });
    }
    rmSync(stagingDir, { recursive: true, force: true });
    rmSync(mountPoint, { recursive: true, force: true });
    rmSync(rwPath, { force: true });
  }
}

const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  if (process.argv.includes("--print")) {
    const plan = macosDmgPlan();
    process.stdout.write(`${JSON.stringify(plan)}\n`);
  } else if (process.platform !== "darwin") {
    console.error("打包 dmg 需要 macOS 上的 hdiutil");
    process.exit(2);
  } else {
    try {
      createDmg();
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    }
  }
}
