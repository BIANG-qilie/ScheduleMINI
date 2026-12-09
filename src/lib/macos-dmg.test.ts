import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { macosDmgCommands, macosDmgPlan } from "../../scripts/macos-dmg.mjs";

describe("macOS dmg", () => {
  it("卷名和应用包仍是念念笔记，安装包文件名是 ScheduleMINI", () => {
    const version = JSON.parse(readFileSync("package.json", "utf8")).version as string;
    const plan = macosDmgPlan();
    expect(plan.productName).toBe("念念笔记");
    expect(plan.volname).toBe("念念笔记");
    expect(plan.version).toBe(version);
    expect(plan.appPath.endsWith(`${path.sep}念念笔记.app`)).toBe(true);
    expect(plan.outName).toBe(`ScheduleMINI-${version}-universal.dmg`);
    expect(plan.outName).not.toMatch(/[^\x00-\x7F]/);

    const stagingDir = "/tmp/schedulemini-dmg";
    const mountPoint = "/tmp/schedulemini-mnt";
    const rwPath = "/tmp/schedulemini-rw.dmg";
    const commands = macosDmgCommands({
      appPath: plan.appPath,
      productName: plan.productName,
      outPath: plan.outPath,
      stagingDir,
      rwPath,
      mountPoint,
    });
    const create = commands.find((command) => command[0] === "hdiutil" && command[1] === "create");
    const convert = commands.find((command) => command[0] === "hdiutil" && command[1] === "convert");
    const detach = commands.find((command) => command[0] === "hdiutil" && command[1] === "detach");
    expect(create).toEqual([
      "hdiutil",
      "create",
      "-volname",
      "念念笔记",
      "-srcfolder",
      stagingDir,
      "-ov",
      "-format",
      "UDRW",
      "-fs",
      "APFS",
      "-anyowners",
      rwPath,
    ]);
    expect(create?.includes(plan.appPath)).toBe(false);
    expect(convert?.slice(-2)).toEqual(["-o", plan.outPath]);
    expect(detach).toEqual(["hdiutil", "detach", mountPoint, "-force"]);
    expect(commands.some((command) => command.join(" ").includes("bundle_dmg"))).toBe(false);
    expect(path.basename(rwPath)).toMatch(/^[\x20-\x7E]+$/);
  });

  it("正式发版只让 Tauri 打 app，dmg 交给脚本", () => {
    const yml = readFileSync(".github/workflows/release.yml", "utf8");
    const macos = yml.slice(yml.indexOf("\n  macos:"), yml.indexOf("\n  mirror:"));
    const windows = yml.slice(yml.indexOf("\n  windows:"), yml.indexOf("\n  macos:"));
    expect(macos).toContain("--bundles app");
    expect(macos).toContain("node scripts/macos-dmg.mjs");
    expect(macos).toContain(
      'gh release upload "v${VERSION}" "ScheduleMINI-${VERSION}-universal.dmg" --clobber',
    );
    expect(windows).not.toContain("--bundles app");
    expect(windows).not.toContain("macos-dmg.mjs");
  });
});
