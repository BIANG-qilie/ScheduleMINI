import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const FAKE_AWS = `#!/usr/bin/env bash
set -euo pipefail
log="\${FAKE_AWS_LOG:?}"
state="\${FAKE_STATE:?}"
line="CALL"
for arg in "\$@"; do
  line+="\$(printf '\\t%s' "\$arg")"
done
lock="\${log}.lock"
touch "\$lock"
(
  flock 200
  printf '%s\\n' "\$line" >> "\$log"
) 200>>"\$lock"

declare -A opt=()
sub=""
args=("\$@")
i=0
while [ "\$i" -lt "\${#args[@]}" ]; do
  a="\${args[\$i]}"
  case "\$a" in
    --cli-connect-timeout|--cli-read-timeout|--endpoint-url|--bucket|--key|--body|--content-type|--cache-control|--content-disposition|--query|--output|--upload-id|--part-number|--multipart-upload)
      opt["\$a"]="\${args[\$((i + 1))]:-}"
      i=\$((i + 2))
      ;;
    s3api)
      sub="\${args[\$((i + 1))]:-}"
      i=\$((i + 2))
      ;;
    *)
      echo "fake aws: unexpected argument: \$a" >&2
      exit 1
      ;;
  esac
done

if [ -z "\${opt[--cli-read-timeout]:-}" ] || [ -z "\${opt[--cli-connect-timeout]:-}" ]; then
  echo "fake aws: missing cli timeout" >&2
  exit 1
fi

if [ -n "\${FAKE_SLEEP_ON:-}" ] && [ "\$sub" = "\$FAKE_SLEEP_ON" ]; then
  sleep "\${FAKE_SLEEP_SECS:-30}"
fi

dec() {
  local f="\$1"
  if [ ! -f "\$f" ]; then
    return 1
  fi
  local lock="\${f}.lock"
  touch "\$lock"
  if (
    flock 200
    n=\$(cat "\$f")
    if [ "\$n" -gt 0 ]; then
      echo \$((n - 1)) > "\$f"
      exit 0
    fi
    exit 1
  ) 200>>"\$lock"; then
    return 0
  fi
  return 1
}

track_inflight() {
  local delta="\$1"
  local lock="\$state/inflight.lock"
  touch "\$lock"
  (
    flock 200
    n=0
    max=0
    if [ -f "\$state/inflight" ]; then
      n=\$(cat "\$state/inflight")
    fi
    n=\$((n + delta))
    if [ "\$n" -lt 0 ]; then
      n=0
    fi
    printf '%s\\n' "\$n" > "\$state/inflight"
    if [ -f "\$state/max_inflight" ]; then
      max=\$(cat "\$state/max_inflight")
    fi
    if [ "\$n" -gt "\$max" ]; then
      printf '%s\\n' "\$n" > "\$state/max_inflight"
    fi
  ) 200>>"\$lock"
}

case "\$sub" in
  head-object)
    key="\${opt[--key]}"
    resp=""
    while IFS=\$(printf '\\t') read -r hk hv; do
      if [ "\$hk" = "\$key" ]; then
        resp="\$hv"
        break
      fi
    done < "\$state/heads"
    if [ -z "\$resp" ]; then
      resp="missing"
    fi
    if [ "\$resp" = "missing" ]; then
      echo "An error occurred (404) when calling the HeadObject operation: Not Found" >&2
      exit 254
    fi
    if [ "\$resp" = "error" ]; then
      echo "Could not connect to the endpoint URL" >&2
      exit 255
    fi
    printf '%s\\n' "\$resp"
    ;;
  create-multipart-upload)
    if dec "\$state/create_fails"; then
      echo "simulated create failure" >&2
      exit 1
    fi
    n=1
    if [ -f "\$state/next_id" ]; then
      n=\$(cat "\$state/next_id")
    fi
    echo \$((n + 1)) > "\$state/next_id"
    printf 'upload-%s\\n' "\$n"
    ;;
  upload-part)
    if [ -n "\${FAKE_PART_SLEEP:-}" ]; then
      track_inflight 1
    fi
    if dec "\$state/part_fails"; then
      if [ -n "\${FAKE_PART_SLEEP:-}" ]; then
        track_inflight -1
      fi
      echo "simulated part failure" >&2
      exit 1
    fi
    pn="\${opt[--part-number]}"
    if [ "\${FAKE_SLOW_PART:-}" = "\$pn" ]; then
      sleep "\${FAKE_SLOW_SECS:-0.2}"
    fi
    if [ -n "\${FAKE_PART_SLEEP:-}" ]; then
      sleep "\$FAKE_PART_SLEEP"
    fi
    cp "\${opt[--body]}" "\$state/body-part-\$pn"
    printf '%s\\n' "\$pn" >> "\$state/finish-order"
    if [ -n "\${FAKE_PART_SLEEP:-}" ]; then
      track_inflight -1
    fi
    printf '"etag-%s"\\n' "\$pn"
    ;;
  complete-multipart-upload)
    if dec "\$state/complete_fails"; then
      echo "simulated complete failure" >&2
      exit 1
    fi
    src="\${opt[--multipart-upload]}"
    src="\${src#file://}"
    cp "\$src" "\$state/complete.json"
    printf '{}\\n'
    ;;
  abort-multipart-upload)
    printf '%s\\n' "\${opt[--upload-id]}" >> "\$state/aborts"
    ;;
  put-object)
    if dec "\$state/put_fails"; then
      echo "simulated put failure" >&2
      exit 1
    fi
    cp "\${opt[--body]}" "\$state/put-body"
    printf '{}\\n'
    ;;
  delete-object)
    printf '%s\\n' "\${opt[--key]}" >> "\$state/deletes"
    ;;
  *)
    echo "fake aws: unknown subcommand \$sub" >&2
    exit 1
    ;;
esac
`;

type RunOptions = {
  key: string;
  body?: Buffer | string;
  cache?: string;
  disposition?: string;
  contentType?: string;
  heads?: Array<[string, string]>;
  env?: Record<string, string>;
  putFails?: number;
  partFails?: number;
  createFails?: number;
  completeFails?: number;
  missingFile?: boolean;
  command?: string;
};

type RunResult = {
  status: number | null;
  stdout: string;
  stderr: string;
  log: string;
  state: string;
  home: string;
  file: string;
};

function writeCount(dir: string, name: string, count: number | undefined) {
  if (count == null) return;
  writeFileSync(path.join(dir, name), `${count}\n`);
}

function runMirror(options: RunOptions): RunResult {
  const dir = mkdtempSync(path.join(tmpdir(), "mirror-s3-"));
  const home = path.join(dir, "home");
  const bin = path.join(dir, "bin");
  const state = path.join(dir, "state");
  const file = path.join(dir, "payload.bin");
  mkdirSync(home);
  mkdirSync(bin);
  mkdirSync(state);
  writeFileSync(path.join(bin, "aws"), FAKE_AWS, { mode: 0o755 });
  chmodSync(path.join(bin, "aws"), 0o755);
  writeFileSync(path.join(state, "heads"), "");
  if (options.heads?.length) {
    writeFileSync(
      path.join(state, "heads"),
      options.heads.map(([key, value]) => `${key}\t${value}`).join("\n") + "\n",
    );
  }
  writeCount(state, "put_fails", options.putFails);
  writeCount(state, "part_fails", options.partFails);
  writeCount(state, "create_fails", options.createFails);
  writeCount(state, "complete_fails", options.completeFails);
  const payload = options.body ?? Buffer.from("abcdefghi");
  if (!options.missingFile) writeFileSync(file, payload);
  const log = path.join(dir, "aws.log");
  writeFileSync(log, "");
  const env: Record<string, string> = {
    PATH: `${bin}:/usr/bin:/bin`,
    HOME: home,
    TMPDIR: dir,
    LANG: "C",
    FAKE_AWS_LOG: log,
    FAKE_STATE: state,
    MIRROR_S3_ENDPOINT: "https://s3.example.invalid",
    MIRROR_S3_BUCKET: "test-bucket",
    AWS_ACCESS_KEY_ID: "AKIATEST",
    AWS_SECRET_ACCESS_KEY: "super-secret-value",
    AWS_DEFAULT_REGION: "us-east-1",
    MIRROR_S3_PART_SIZE: "8",
    MIRROR_S3_REQUEST_TIMEOUT: "30",
    MIRROR_S3_META_TIMEOUT: "30",
    MIRROR_S3_READ_TIMEOUT: "5",
    MIRROR_S3_CONNECT_TIMEOUT: "2",
    MIRROR_S3_ATTEMPTS: "3",
    MIRROR_S3_PART_ATTEMPTS: "3",
    MIRROR_S3_RETRY_DELAY: "0",
    KEY: options.key,
    FILE: file,
    TYPE: options.contentType ?? "application/octet-stream",
    CACHE: options.cache ?? "public, max-age=31536000, immutable",
    ...options.env,
  };
  if (options.disposition != null) env.DISP = options.disposition;
  const command =
    options.command ??
    `
set -euo pipefail
source scripts/mirror-s3.sh
mirror_s3_setup
if [ -n "\${DISP+x}" ]; then
  mirror_s3_put "$KEY" "$FILE" "$TYPE" "$CACHE" "$DISP"
else
  mirror_s3_put "$KEY" "$FILE" "$TYPE" "$CACHE"
fi
`;
  const result = spawnSync("bash", ["-c", command], {
    cwd: root,
    env,
    encoding: "utf8",
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    log: readFileSync(log, "utf8"),
    state,
    home,
    file,
  };
}

function calls(log: string): string[][] {
  return log
    .split("\n")
    .filter((line) => line.startsWith("CALL"))
    .map((line) => line.split("\t").slice(1));
}

function subcommands(log: string): string[] {
  return calls(log).map((args) => args[args.indexOf("s3api") + 1]);
}

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

function assertNoSecret(result: RunResult) {
  const configPath = path.join(result.home, ".aws", "config");
  const config = readFileSync(configPath, "utf8");
  for (const text of [result.stdout, result.stderr, result.log, config]) {
    expect(text).not.toContain("super-secret-value");
  }
}

function assertTimeouts(log: string) {
  const seen = calls(log);
  expect(seen.length).toBeGreaterThan(0);
  for (const args of seen) {
    expect(args).toContain("--cli-connect-timeout");
    expect(args).toContain("--cli-read-timeout");
  }
}

const IMMUTABLE = "public, max-age=31536000, immutable";
const MANIFEST_CACHE = "public, max-age=0, must-revalidate";
const DISPOSITION = 'attachment; filename="App.tar.gz"';

describe("镜像上传", () => {
  it("大于一片的文件走分片，并带上原来的类型、缓存和附件名", () => {
    const body = Buffer.from("abcdefghi");
    const key = "schedulemini/v0.3.7/App.tar.gz";
    const result = runMirror({
      key,
      body,
      disposition: DISPOSITION,
      contentType: "application/octet-stream",
      cache: IMMUTABLE,
    });
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
    expect(subcommands(result.log)).toEqual([
      "head-object",
      "create-multipart-upload",
      "upload-part",
      "upload-part",
      "complete-multipart-upload",
    ]);
    const create = calls(result.log).find((args) => args.includes("create-multipart-upload"));
    expect(create).toBeTruthy();
    expect(argValue(create!, "--content-type")).toBe("application/octet-stream");
    expect(argValue(create!, "--cache-control")).toBe(IMMUTABLE);
    expect(argValue(create!, "--content-disposition")).toBe(DISPOSITION);
    expect(argValue(create!, "--key")).toBe(key);
    const part1 = readFileSync(path.join(result.state, "body-part-1"));
    const part2 = readFileSync(path.join(result.state, "body-part-2"));
    expect(Buffer.concat([part1, part2]).equals(body)).toBe(true);
    expect(JSON.parse(readFileSync(path.join(result.state, "complete.json"), "utf8"))).toEqual({
      Parts: [
        { ETag: '"etag-1"', PartNumber: 1 },
        { ETag: '"etag-2"', PartNumber: 2 },
      ],
    });
    expect(subcommands(result.log)).not.toContain("put-object");
    assertTimeouts(result.log);
    assertNoSecret(result);
    expect(readFileSync(path.join(result.home, ".aws", "config"), "utf8")).toContain(
      "addressing_style = path",
    );
    expect(result.stderr).toContain("mirror: uploaded schedulemini/v0.3.7/App.tar.gz");
  });

  it("一片以内的版本化文件仍用 put-object，头和单次请求超时保持不变", () => {
    const body = Buffer.from("sig");
    const key = "schedulemini/v0.3.7/App.tar.gz.sig";
    const result = runMirror({
      key,
      body,
      disposition: 'attachment; filename="App.tar.gz.sig"',
      cache: IMMUTABLE,
    });
    expect(result.status).toBe(0);
    expect(subcommands(result.log)).toEqual(["head-object", "put-object"]);
    const put = calls(result.log).find((args) => args.includes("put-object"))!;
    expect(argValue(put, "--cache-control")).toBe(IMMUTABLE);
    expect(argValue(put, "--content-disposition")).toBe('attachment; filename="App.tar.gz.sig"');
    expect(argValue(put, "--content-type")).toBe("application/octet-stream");
    expect(readFileSync(path.join(result.state, "put-body")).equals(body)).toBe(true);
    assertTimeouts(result.log);
  });

  it("刚好等于分片大小的文件用一次 put-object", () => {
    const result = runMirror({
      key: "schedulemini/v0.3.7/exact.bin",
      body: Buffer.from("12345678"),
    });
    expect(result.status).toBe(0);
    expect(subcommands(result.log)).toEqual(["head-object", "put-object"]);
  });

  it("某一分片失败只重传那一片，其余分片只传一次", () => {
    const result = runMirror({
      key: "schedulemini/v0.3.7/App.tar.gz",
      body: Buffer.from("abcdefghi"),
      partFails: 1,
    });
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
    const names = subcommands(result.log);
    expect(names.filter((name) => name === "upload-part")).toHaveLength(3);
    expect(names.filter((name) => name === "create-multipart-upload")).toHaveLength(1);
    expect(names.filter((name) => name === "complete-multipart-upload")).toHaveLength(1);
    expect(names).not.toContain("abort-multipart-upload");
    const uploadIds = calls(result.log)
      .filter((args) => args.includes("upload-part"))
      .map((args) => argValue(args, "--upload-id"));
    expect(new Set(uploadIds).size).toBe(1);
    const failedParts = [...result.stderr.matchAll(/part (\d+) of \S+ failed \(attempt (\d+)/g)];
    expect(failedParts).toHaveLength(1);
    expect(failedParts[0]?.[2]).toBe("1");
    expect(result.stderr).not.toContain("attempt 2/3");
    expect(readFileSync(path.join(result.state, "body-part-1")).length).toBeGreaterThan(0);
    expect(readFileSync(path.join(result.state, "body-part-2")).length).toBeGreaterThan(0);
  });

  it("完成请求失败时先重试完成，不重传已经成功的分片", () => {
    const result = runMirror({
      key: "schedulemini/v0.3.7/App.tar.gz",
      body: Buffer.from("abcdefghi"),
      completeFails: 1,
      env: { MIRROR_S3_ATTEMPTS: "1" },
    });
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
    const names = subcommands(result.log);
    expect(names.filter((name) => name === "upload-part")).toHaveLength(2);
    expect(names.filter((name) => name === "complete-multipart-upload")).toHaveLength(2);
    expect(names).not.toContain("abort-multipart-upload");
  });

  it("分片多次失败会中止本次上传，整文件再试时换一个 upload id", () => {
    const result = runMirror({
      key: "schedulemini/v0.3.7/App.tar.gz",
      body: Buffer.from("abcdefghi"),
      partFails: 100,
      env: { MIRROR_S3_PART_ATTEMPTS: "2", MIRROR_S3_ATTEMPTS: "2" },
    });
    expect(result.status).not.toBe(0);
    const names = subcommands(result.log);
    expect(names.filter((name) => name === "create-multipart-upload")).toHaveLength(2);
    expect(names.filter((name) => name === "upload-part")).toHaveLength(8);
    expect(names.filter((name) => name === "abort-multipart-upload")).toHaveLength(2);
    expect(names).not.toContain("complete-multipart-upload");
    const aborts = readFileSync(path.join(result.state, "aborts"), "utf8").trim().split("\n");
    expect(aborts).toEqual(["upload-1", "upload-2"]);
    expect(result.stderr).toContain("upload schedulemini/v0.3.7/App.tar.gz failed (attempt 1/2)");
    expect(result.stderr).toContain("upload schedulemini/v0.3.7/App.tar.gz failed (attempt 2/2)");
  });

  it("小文件 put-object 失败会按文件重试，成功后不再继续", () => {
    const result = runMirror({
      key: "schedulemini/probe-1.txt",
      body: Buffer.from("probe"),
      putFails: 2,
      cache: "no-cache",
    });
    expect(result.status).toBe(0);
    expect(subcommands(result.log)).toEqual(["put-object", "put-object", "put-object"]);
    expect(result.stderr).toContain("upload schedulemini/probe-1.txt failed (attempt 1/3)");
    expect(result.stderr).toContain("mirror: uploaded schedulemini/probe-1.txt");
  });

  it("单次请求超过硬超时会被打断并重试，不会一直挂着", () => {
    const started = Date.now();
    const result = runMirror({
      key: "schedulemini/probe-slow.txt",
      body: Buffer.from("probe"),
      env: {
        FAKE_SLEEP_ON: "put-object",
        FAKE_SLEEP_SECS: "30",
        MIRROR_S3_REQUEST_TIMEOUT: "1",
        MIRROR_S3_ATTEMPTS: "2",
        MIRROR_S3_RETRY_DELAY: "0",
      },
    });
    const elapsed = Date.now() - started;
    expect(result.status).not.toBe(0);
    expect(elapsed).toBeLessThan(20_000);
    expect(subcommands(result.log)).toEqual(["put-object", "put-object"]);
    expect(result.stderr).toContain("mirror: request exceeded 1s");
    expect(result.stderr).not.toContain("super-secret-value");
  });

  it("同一版本目录里同名同大小的安装包跳过", () => {
    const body = Buffer.from("abcdefghi");
    const key = "schedulemini/v0.3.7/App.tar.gz";
    const result = runMirror({
      key,
      body,
      heads: [[key, String(body.length)]],
      disposition: DISPOSITION,
    });
    expect(result.status).toBe(0);
    expect(subcommands(result.log)).toEqual(["head-object"]);
    expect(result.stderr).toContain(`mirror: skip ${key} (${body.length} bytes already present)`);
    expect(result.stderr).not.toContain("mirror: uploaded");
  });

  it("同名但大小不同，或远端没有，仍然上传", () => {
    const replaced = runMirror({
      key: "schedulemini/v0.3.7/App.tar.gz.sig",
      body: Buffer.from("newsig"),
      heads: [["schedulemini/v0.3.7/App.tar.gz.sig", "3"]],
    });
    expect(replaced.status).toBe(0);
    expect(subcommands(replaced.log)).toEqual(["head-object", "put-object"]);

    const missing = runMirror({
      key: "schedulemini/v0.3.7/missing.bin",
      body: Buffer.from("123456789"),
      heads: [["schedulemini/v0.3.7/missing.bin", "missing"]],
    });
    expect(missing.status).toBe(0);
    expect(subcommands(missing.log)[0]).toBe("head-object");
    expect(subcommands(missing.log)).toContain("create-multipart-upload");
  });

  it("head 失败时不跳过，改为上传", () => {
    const result = runMirror({
      key: "schedulemini/v0.3.7/App.tar.gz.sig",
      body: Buffer.from("sig"),
      heads: [["schedulemini/v0.3.7/App.tar.gz.sig", "error"]],
    });
    expect(result.status).toBe(0);
    expect(subcommands(result.log)).toEqual(["head-object", "put-object"]);
    expect(result.stderr).toContain("Could not connect");
  });

  it("两个根清单大小相同也覆盖，并写入调用方给的短缓存", () => {
    for (const key of ["schedulemini/latest.json", "schedulemini/android-latest.json"]) {
      const body = Buffer.from('{"v":1}');
      const result = runMirror({
        key,
        body,
        cache: MANIFEST_CACHE,
        contentType: "application/json",
        heads: [[key, String(body.length)]],
      });
      expect({ key, status: result.status, stderr: result.stderr }).toMatchObject({ key, status: 0 });
      expect(subcommands(result.log)).toEqual(["put-object"]);
      const put = calls(result.log)[0];
      expect(argValue(put, "--key")).toBe(key);
      expect(argValue(put, "--cache-control")).toBe(MANIFEST_CACHE);
      expect(argValue(put, "--content-type")).toBe("application/json");
      expect(put).not.toContain("--content-disposition");
      expect(readFileSync(path.join(result.state, "put-body"), "utf8")).toBe('{"v":1}');
      expect(result.stderr).toContain(`mirror: uploaded ${key}`);
      expect(result.stderr).not.toContain("mirror: skip");
    }
  });

  it("版本目录以外的同名同大小对象不跳过", () => {
    const body = Buffer.from("probe");
    const key = "schedulemini/probe-9.txt";
    const result = runMirror({
      key,
      body,
      heads: [[key, String(body.length)]],
      cache: "no-cache",
    });
    expect(result.status).toBe(0);
    expect(subcommands(result.log)).toEqual(["put-object"]);
  });

  it("校验和仍是 WHEN_REQUIRED，配置保持 path-style", () => {
    const result = runMirror({
      key: "schedulemini/probe-setup.txt",
      body: Buffer.from("x"),
      command: `
set -euo pipefail
source scripts/mirror-s3.sh
mirror_s3_setup
printf '%s\\n' "$AWS_REQUEST_CHECKSUM_CALCULATION"
printf '%s\\n' "$AWS_RESPONSE_CHECKSUM_VALIDATION"
printf '%s\\n' "$AWS_MAX_ATTEMPTS"
`,
    });
    expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toMatchObject({
      status: 0,
    });
    expect(result.stdout).toBe("WHEN_REQUIRED\nWHEN_REQUIRED\n1\n");
    const config = readFileSync(path.join(result.home, ".aws", "config"), "utf8");
    expect(config).toContain("addressing_style = path");
    expect(config).toContain("cli_read_timeout = 5");
    expect(config).toContain("request_checksum_calculation = when_required");
    expect(config).not.toContain("super-secret-value");
    expect(config).not.toContain("AKIATEST");
  });

  it("同一文件的分片同时上传，并发不超过上限，完成清单仍按分片号排序", () => {
    const started = Date.now();
    const result = runMirror({
      key: "schedulemini/v0.3.7/App.tar.gz",
      body: Buffer.from("12345678901234567890123456789012"),
      env: {
        MIRROR_S3_PART_CONCURRENCY: "2",
        FAKE_PART_SLEEP: "0.25",
      },
    });
    const elapsed = Date.now() - started;
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
    expect(subcommands(result.log).filter((name) => name === "upload-part")).toHaveLength(4);
    expect(readFileSync(path.join(result.state, "max_inflight"), "utf8").trim()).toBe("2");
    expect(elapsed).toBeLessThan(1_400);
    const parts = JSON.parse(readFileSync(path.join(result.state, "complete.json"), "utf8")).Parts;
    expect(parts.map((part: { PartNumber: number }) => part.PartNumber)).toEqual([1, 2, 3, 4]);
    const bodies = [1, 2, 3, 4].map((part) => readFileSync(path.join(result.state, `body-part-${part}`)));
    expect(Buffer.concat(bodies).equals(Buffer.from("12345678901234567890123456789012"))).toBe(true);
  });

  it("后完成的分片不会打乱完成清单的顺序", () => {
    const result = runMirror({
      key: "schedulemini/v0.3.7/App.tar.gz",
      body: Buffer.from("abcdefghi"),
      env: {
        MIRROR_S3_PART_CONCURRENCY: "2",
        FAKE_SLOW_PART: "1",
        FAKE_SLOW_SECS: "0.2",
      },
    });
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
    const finish = readFileSync(path.join(result.state, "finish-order"), "utf8").trim().split("\n");
    expect(finish[0]).toBe("2");
    expect(JSON.parse(readFileSync(path.join(result.state, "complete.json"), "utf8")).Parts).toEqual([
      { ETag: '"etag-1"', PartNumber: 1 },
      { ETag: '"etag-2"', PartNumber: 2 },
    ]);
  });

  it("并发设成 1 时一片失败就不再传后面的片，也不完成缺片上传", () => {
    const result = runMirror({
      key: "schedulemini/v0.3.7/App.tar.gz",
      body: Buffer.from("abcdefghi"),
      partFails: 100,
      env: { MIRROR_S3_PART_CONCURRENCY: "1", MIRROR_S3_PART_ATTEMPTS: "2", MIRROR_S3_ATTEMPTS: "1" },
    });
    expect(result.status).not.toBe(0);
    const names = subcommands(result.log);
    expect(names.filter((name) => name === "upload-part")).toHaveLength(2);
    expect(names.filter((name) => name === "abort-multipart-upload")).toHaveLength(1);
    expect(names).not.toContain("complete-multipart-upload");
    expect(result.stderr).toContain("part 1 of schedulemini/v0.3.7/App.tar.gz failed (attempt 1/2)");
    expect(result.stderr).not.toContain("part 2 of");
  });

  it("密钥为空时失败，并且不把密钥写出来", () => {
    const result = runMirror({
      key: "schedulemini/probe-1.txt",
      env: { AWS_SECRET_ACCESS_KEY: "" },
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("mirror s3 credentials are empty");
    expect(result.stderr).not.toContain("super-secret-value");
    expect(result.log).toBe("");
  });
});

describe("发布工作流仍先传安装包，再写两个清单", () => {
  const releaseYml = readFileSync(path.join(root, ".github/workflows/release.yml"), "utf8");

  it("版本目录里的对象在两个根清单之前上传", () => {
    const assetPut = releaseYml.indexOf('mirror_s3_put "${prefix}/${base}"');
    const latestPut = releaseYml.indexOf('mirror_s3_put "schedulemini/latest.json"');
    const androidPut = releaseYml.indexOf('mirror_s3_put "schedulemini/android-latest.json"');
    expect(assetPut).toBeGreaterThan(0);
    expect(latestPut).toBeGreaterThan(assetPut);
    expect(androidPut).toBeGreaterThan(latestPut);
    expect(releaseYml).toContain("public, max-age=31536000, immutable");
    expect(releaseYml).toContain('"$manifest_cache"');
    expect(releaseYml).toContain("node scripts/mirror-cache.mjs check");
  });
});
