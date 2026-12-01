import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import path from "node:path";

export function atomicWriteFile(dest: string, text: string) {
  mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  const fd = openSync(tmp, "w");
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    replaceFile(tmp, dest);
  } catch (error) {
    try {
      unlinkSync(tmp);
    } catch {
      // 临时文件留在目录里也盖不住正式配置
    }
    throw error;
  }
}

function replaceFile(tmp: string, dest: string) {
  try {
    renameSync(tmp, dest);
    return;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EEXIST" && code !== "EPERM" && code !== "EACCES") throw error;
  }
  const bak = `${dest}.replacing`;
  try {
    unlinkSync(bak);
  } catch {
    // 没有上次留下的备份
  }
  try {
    renameSync(dest, bak);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") throw error;
  }
  try {
    renameSync(tmp, dest);
  } catch (error) {
    try {
      renameSync(bak, dest);
    } catch {
      // 备份已经不在
    }
    throw error;
  }
  try {
    unlinkSync(bak);
  } catch {
    // 正式文件已经就位
  }
}

export function readTextIfExists(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
