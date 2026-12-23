#!/usr/bin/env bash
# 一次性撤下 0.3.7 对外分发。
# 1. 正式 Release v0.3.7（id 473212389）改为 draft，资产保留。
# 2. 镜像 schedulemini/latest.json 与 android-latest.json 改回 0.3.6。
# 不删除、不移动 git tag；不改 v0.3.2–v0.3.6；不上传安装包；不改产品版本。
set -euo pipefail

REPO="BIANG-qilie/ScheduleMINI"
RELEASE_ID="473212389"
VERSION="0.3.6"
PREV_TAG="v0.3.6"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

missing=()
[ -z "${GH_TOKEN:-}" ] && missing+=("GH_TOKEN")
[ -z "${MIRROR_S3_ENDPOINT:-}" ] && missing+=("MIRROR_S3_ENDPOINT")
[ -z "${MIRROR_S3_BUCKET:-}" ] && missing+=("MIRROR_S3_BUCKET")
[ -z "${MIRROR_PUBLIC_BASE:-}" ] && missing+=("MIRROR_PUBLIC_BASE")
[ -z "${AWS_ACCESS_KEY_ID:-}" ] && missing+=("MIRROR_S3_ACCESS_KEY")
[ -z "${AWS_SECRET_ACCESS_KEY:-}" ] && missing+=("MIRROR_S3_SECRET_KEY")
if [ "${#missing[@]}" -gt 0 ]; then
  echo "withdraw aborted, missing: ${missing[*]}" >&2
  exit 1
fi

MIRROR_PUBLIC_BASE="${MIRROR_PUBLIC_BASE%/}"
export MIRROR_PUBLIC_BASE
export GH_REPO="$REPO"

app_base="$(node -e "
  const fs = require('fs');
  const s = fs.readFileSync('src/lib/update/mirror-endpoints.ts','utf8');
  const m = s.match(/MIRROR_PUBLIC_BASE\\s*=\\s*\"([^\"]+)\"/);
  if (!m) process.exit(1);
  process.stdout.write(m[1]);
")"
if [ "$MIRROR_PUBLIC_BASE" != "$app_base" ]; then
  echo "MIRROR_PUBLIC_BASE does not match the in-app mirror host" >&2
  exit 1
fi

json_version() {
  node -e 'const fs=require("fs"); const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); if(!j.version) process.exit(2); process.stdout.write(String(j.version).trim());' "$1"
}

echo "preflight public manifests"
mkdir -p artifacts/withdraw
curl -fsS "${MIRROR_PUBLIC_BASE}/schedulemini/latest.json" -o artifacts/withdraw/live-latest.json
curl -fsS "${MIRROR_PUBLIC_BASE}/schedulemini/android-latest.json" -o artifacts/withdraw/live-android.json
desk_ver="$(json_version artifacts/withdraw/live-latest.json)"
and_ver="$(json_version artifacts/withdraw/live-android.json)"
case "$desk_ver" in
  0.3.6|0.3.7) ;;
  *) echo "refusing to overwrite desktop manifest ${desk_ver}" >&2; exit 1 ;;
esac
case "$and_ver" in
  0.3.6|0.3.7) ;;
  *) echo "refusing to overwrite android manifest ${and_ver}" >&2; exit 1 ;;
esac

latest="$(gh api "repos/${REPO}/releases/latest" --jq .tag_name)"
case "$latest" in
  v0.3.6|v0.3.7) ;;
  *) echo "refusing: releases/latest is ${latest}" >&2; exit 1 ;;
esac

list_tags() {
  git ls-remote origin \
    refs/tags/v0.3.2 \
    refs/tags/v0.3.3 \
    refs/tags/v0.3.4 \
    refs/tags/v0.3.5 \
    refs/tags/v0.3.6 \
    refs/tags/v0.3.7 | sort
}

list_tags > artifacts/withdraw/tags-before.txt
for tag in v0.3.2 v0.3.3 v0.3.4 v0.3.5 v0.3.6 v0.3.7; do
  if ! grep -q "refs/tags/${tag}$" artifacts/withdraw/tags-before.txt; then
    echo "missing tag ${tag} before withdraw" >&2
    exit 1
  fi
done

check_kept_release() {
  local tag="$1" id="$2" got
  got="$(gh api "repos/${REPO}/releases/tags/${tag}" --jq '"\(.id) \(.draft) \(.tag_name)"')"
  if [ "$got" != "${id} false ${tag}" ]; then
    echo "release ${tag} changed: ${got}" >&2
    exit 1
  fi
}

echo "draft release ${RELEASE_ID}"
before="$(gh api "repos/${REPO}/releases/${RELEASE_ID}" --jq '{id,tag_name,draft,target_commitish}')"
# 0 = already draft, 1 = still published, 2 = wrong release
release_state() {
  node -e '
const j = JSON.parse(process.argv[1]);
const b = JSON.parse(process.argv[2]);
if (j.id !== 473212389 || j.tag_name !== "v0.3.7" || j.target_commitish !== b.target_commitish) {
  console.error(j);
  process.exit(2);
}
process.exit(j.draft ? 0 : 1);
' "$1" "$before"
}

drafted=0
for attempt in 1 2 3 4 5; do
  state="$(gh api "repos/${REPO}/releases/${RELEASE_ID}" --jq '{id,tag_name,draft,target_commitish}')"
  rc=0
  release_state "$state" || rc=$?
  if [ "$rc" -eq 0 ]; then
    drafted=1
    echo "release ${RELEASE_ID} is draft"
    break
  fi
  if [ "$rc" -ne 1 ]; then
    echo "release ${RELEASE_ID} identity changed" >&2
    exit 1
  fi
  echo "PATCH draft attempt ${attempt}"
  gh api --method PATCH \
    -H "Accept: application/vnd.github+json" \
    "repos/${REPO}/releases/${RELEASE_ID}" \
    --input - > artifacts/withdraw/patch.json <<'EOF' || true
{"draft":true}
EOF
  sleep 3
done

if [ "$drafted" -ne 1 ]; then
  state="$(gh api "repos/${REPO}/releases/${RELEASE_ID}" --jq '{id,tag_name,draft,target_commitish}')"
  rc=0
  release_state "$state" || rc=$?
  if [ "$rc" -eq 0 ]; then
    drafted=1
    echo "release ${RELEASE_ID} is draft"
  elif [ "$rc" -ne 1 ]; then
    echo "release ${RELEASE_ID} identity changed" >&2
    exit 1
  fi
fi
if [ "$drafted" -ne 1 ]; then
  echo "draft did not apply; deleting release object ${RELEASE_ID} only" >&2
  gh api --method DELETE "repos/${REPO}/releases/${RELEASE_ID}"
fi

echo "wait until releases/latest is v0.3.6"
latest=""
for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
  latest="$(gh api "repos/${REPO}/releases/latest" --jq .tag_name)"
  if [ "$latest" = "v0.3.6" ]; then
    break
  fi
  sleep 5
done
if [ "$latest" != "v0.3.6" ]; then
  echo "releases/latest is ${latest}" >&2
  exit 1
fi

list_tags > artifacts/withdraw/tags-after.txt
if ! cmp -s artifacts/withdraw/tags-before.txt artifacts/withdraw/tags-after.txt; then
  echo "git tags changed during withdraw" >&2
  diff -u artifacts/withdraw/tags-before.txt artifacts/withdraw/tags-after.txt >&2 || true
  exit 1
fi

check_kept_release v0.3.2 462579229
check_kept_release v0.3.3 464268121
check_kept_release v0.3.4 464507236
check_kept_release v0.3.5 467676747
check_kept_release v0.3.6 469078784

if gh api "repos/${REPO}/releases/${RELEASE_ID}" --jq '{id,tag_name,draft}' > artifacts/withdraw/after.json; then
  node -e '
const fs = require("fs");
const j = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
if (j.id !== 473212389 || j.tag_name !== "v0.3.7" || j.draft !== true) {
  console.error(j);
  process.exit(1);
}
' artifacts/withdraw/after.json
  echo "v0.3.7 remains as draft ${RELEASE_ID}"
else
  if git ls-remote --exit-code origin refs/tags/v0.3.7 >/dev/null; then
    echo "release object removed; tag v0.3.7 still present"
  else
    echo "tag v0.3.7 missing after release delete" >&2
    exit 1
  fi
fi

echo "build 0.3.6 mirror manifests"
mkdir -p artifacts/withdraw/assets
gh release download "$PREV_TAG" --dir artifacts/withdraw/assets --pattern latest.json --clobber
gh release download "$PREV_TAG" --dir artifacts/withdraw/assets --pattern 'ScheduleMINI-0.3.6-universal.apk' --clobber
test -f artifacts/withdraw/assets/latest.json
test -f artifacts/withdraw/assets/ScheduleMINI-0.3.6-universal.apk
test "$(json_version artifacts/withdraw/assets/latest.json)" = "$VERSION"

node scripts/mirror-manifests.mjs rewrite-latest \
  artifacts/withdraw/assets/latest.json "$MIRROR_PUBLIC_BASE" "$VERSION" \
  artifacts/withdraw/assets/mirror-latest.json
sha="$(sha256sum artifacts/withdraw/assets/ScheduleMINI-0.3.6-universal.apk | awk '{print $1}')"
gh release view "$PREV_TAG" --json body --jq '.body // ""' > artifacts/withdraw/assets/notes.md
node scripts/mirror-manifests.mjs android-manifest \
  "$MIRROR_PUBLIC_BASE" "$VERSION" "ScheduleMINI-0.3.6-universal.apk" "$sha" \
  artifacts/withdraw/assets/notes.md artifacts/withdraw/assets/android-latest.json

node --input-type=module - "$MIRROR_PUBLIC_BASE" "$sha" <<'EOF'
import { readFileSync } from "node:fs";
const base = process.argv[2].replace(/\/+$/, "");
const sha = process.argv[3];
const latest = JSON.parse(readFileSync("artifacts/withdraw/assets/mirror-latest.json", "utf8"));
const android = JSON.parse(readFileSync("artifacts/withdraw/assets/android-latest.json", "utf8"));
const source = JSON.parse(readFileSync("artifacts/withdraw/assets/latest.json", "utf8"));
if (latest.version !== "0.3.6") throw new Error(latest.version);
const prefix = `${base}/schedulemini/v0.3.6/`;
for (const [name, platform] of Object.entries(latest.platforms)) {
  if (!platform.url.startsWith(prefix)) throw new Error(`${name} ${platform.url}`);
  if (platform.url.includes("github.com")) throw new Error(platform.url);
  if (platform.signature !== source.platforms[name].signature) throw new Error(name);
}
if (android.version !== "0.3.6") throw new Error(android.version);
if (android.apkUrl !== `${prefix}ScheduleMINI-0.3.6-universal.apk`) throw new Error(android.apkUrl);
if (android.sha256 !== sha) throw new Error(android.sha256);
EOF

while IFS= read -r url; do
  [ -n "$url" ] || continue
  code="$(curl -sS -o /dev/null -w '%{http_code}' -I "$url")"
  if [ "$code" != "200" ]; then
    echo "mirror object ${url} status ${code}" >&2
    exit 1
  fi
  echo "mirror object 200 ${url}"
done < <(node -e '
const fs = require("fs");
const latest = JSON.parse(fs.readFileSync("artifacts/withdraw/assets/mirror-latest.json","utf8"));
const android = JSON.parse(fs.readFileSync("artifacts/withdraw/assets/android-latest.json","utf8"));
const urls = new Set(Object.values(latest.platforms).map((p) => p.url));
urls.add(android.apkUrl);
for (const url of urls) console.log(url);
')

# shellcheck disable=SC1091
source scripts/mirror-s3.sh
mirror_s3_setup
manifest_cache="$(node scripts/mirror-cache.mjs header)"
if [ "$manifest_cache" != "public, max-age=0, must-revalidate" ]; then
  echo "unexpected manifest cache header: ${manifest_cache}" >&2
  exit 1
fi

echo "upload manifests"
mirror_s3_put "schedulemini/latest.json" artifacts/withdraw/assets/mirror-latest.json \
  "application/json" "$manifest_cache"
mirror_s3_put "schedulemini/android-latest.json" artifacts/withdraw/assets/android-latest.json \
  "application/json" "$manifest_cache"

echo "check public manifests"
ok=0
for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
  if node --input-type=module - "$MIRROR_PUBLIC_BASE" <<'EOF'
import { readFileSync } from "node:fs";
import { checkLiveManifestHeaders } from "./scripts/mirror-cache.mjs";
const base = process.argv[2].replace(/\/+$/, "");
const observed = await checkLiveManifestHeaders(base);
const expected = JSON.parse(readFileSync("artifacts/withdraw/assets/mirror-latest.json", "utf8"));
const expectedAndroid = JSON.parse(readFileSync("artifacts/withdraw/assets/android-latest.json", "utf8"));
for (const path of ["schedulemini/latest.json", "schedulemini/android-latest.json"]) {
  const res = await fetch(`${base}/${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  const body = await res.json();
  const want = path.endsWith("android-latest.json") ? expectedAndroid : expected;
  if (JSON.stringify(body) !== JSON.stringify(want)) {
    throw new Error(`${path} body is not the 0.3.6 manifest`);
  }
}
console.log(observed.map((item) => `${item.url} cache-control=${item.cacheControl}`).join("\n"));
EOF
  then
    ok=1
    break
  fi
  echo "public manifest not updated yet"
  sleep 5
done
if [ "$ok" != 1 ]; then
  echo "public manifests did not return 0.3.6 with a short cache" >&2
  exit 1
fi

echo "WITHDRAW_OK latest=$(gh api "repos/${REPO}/releases/latest" --jq .tag_name) desktop=0.3.6 android=0.3.6"
