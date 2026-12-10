# Sealos 对象存储：path-style S3 API。由 release / mirror-probe 工作流 source。
# 调用前要设好 MIRROR_S3_ENDPOINT、MIRROR_S3_BUCKET、AWS_ACCESS_KEY_ID、AWS_SECRET_ACCESS_KEY。
# 不要在这里打印密钥。
#
# 大于一片的文件走分片（create-multipart-upload / upload-part / complete-multipart-upload）。
# 同一个文件的多个分片同时上传，并发上限默认 4，可用 MIRROR_S3_PART_CONCURRENCY 调整。
# 某一片失败只重传那一片；任一片最终失败则整文件失败，不完成缺片的 multipart。
# 这一轮分片都失败，或小文件 put-object 失败，整个文件再试。
# 每次 aws 调用都有硬超时。套接字无进度则由 cli-read-timeout 提前断开，慢但还在传的分片可以继续。
# 并发有上限，避免慢链路上太多连接同时没进度、每片都撞上读超时。
#
# schedulemini/v<版本>/ 下同名且字节数相同的对象跳过，重跑不用再传已经成功的安装包。
# schedulemini/latest.json 和 schedulemini/android-latest.json 每次覆盖，大小相同也写。
#
# 默认：分片 5MiB（S3 非末片下限），同时 4 片，数据请求硬超时 1200 秒，head/create/abort 60 秒，
# 无进度 120 秒断开，每个分片最多 3 次，每个文件最多 3 次。
# 可用 MIRROR_S3_PART_SIZE、MIRROR_S3_PART_CONCURRENCY、MIRROR_S3_REQUEST_TIMEOUT、
# MIRROR_S3_META_TIMEOUT、MIRROR_S3_READ_TIMEOUT、MIRROR_S3_CONNECT_TIMEOUT、
# MIRROR_S3_PART_ATTEMPTS、MIRROR_S3_ATTEMPTS、MIRROR_S3_RETRY_DELAY 覆盖。
#
# Sealos 对象存储基于 MinIO，上述分片接口是 MinIO 实现的 S3 API。
# 校验和保持 WHEN_REQUIRED，避免 AWS CLI 默认 CRC32 头被兼容端点拒绝。

mirror_s3_setup() {
  if [ -z "${MIRROR_S3_ENDPOINT:-}" ] || [ -z "${MIRROR_S3_BUCKET:-}" ]; then
    echo "mirror s3 endpoint or bucket is empty" >&2
    return 1
  fi
  if [ -z "${AWS_ACCESS_KEY_ID:-}" ] || [ -z "${AWS_SECRET_ACCESS_KEY:-}" ]; then
    echo "mirror s3 credentials are empty" >&2
    return 1
  fi
  if ! command -v timeout >/dev/null 2>&1; then
    echo "mirror: timeout command is required" >&2
    return 1
  fi
  MIRROR_S3_ENDPOINT="${MIRROR_S3_ENDPOINT%/}"
  export MIRROR_S3_ENDPOINT MIRROR_S3_BUCKET
  export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
  export AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED
  export AWS_RESPONSE_CHECKSUM_VALIDATION=WHEN_REQUIRED
  # 内层不再重试，避免和脚本自己的重试叠在一起把一次卡死放大。
  export AWS_MAX_ATTEMPTS=1
  export AWS_RETRY_MODE=standard
  local connect_timeout read_timeout
  connect_timeout=$(mirror_s3_positive_or "${MIRROR_S3_CONNECT_TIMEOUT:-}" 20)
  read_timeout=$(mirror_s3_positive_or "${MIRROR_S3_READ_TIMEOUT:-}" 120)
  mkdir -p "${HOME}/.aws"
  cat > "${HOME}/.aws/config" <<EOF
[default]
region = ${AWS_DEFAULT_REGION}
cli_connect_timeout = ${connect_timeout}
cli_read_timeout = ${read_timeout}
max_attempts = 1
retry_mode = standard
request_checksum_calculation = when_required
response_checksum_validation = when_required
s3 =
    addressing_style = path
EOF
}

# 正整数原样返回，否则用 fallback。
mirror_s3_positive_or() {
  local value="$1" fallback="$2"
  case "$value" in
    ''|*[!0-9]*|0) printf '%s' "$fallback" ;;
    *) printf '%s' "$value" ;;
  esac
}

mirror_s3_file_size() {
  stat -c %s "$1"
}

mirror_s3_sleep() {
  local attempt="$1"
  local base="${MIRROR_S3_RETRY_DELAY:-5}"
  # 0 表示不等待，测试和紧接着的重试都用得上。
  case "$base" in
    ''|*[!0-9]*) base=5 ;;
  esac
  local delay=$((base * attempt))
  if [ "$delay" -gt 0 ]; then
    sleep "$delay"
  fi
}

# mirror_s3_run <timeout-seconds> <aws args...>
mirror_s3_run() {
  local timeout_secs="$1"
  shift
  local status
  set +e
  timeout --signal=TERM --kill-after=5 "$timeout_secs" aws \
    --cli-connect-timeout "$(mirror_s3_positive_or "${MIRROR_S3_CONNECT_TIMEOUT:-}" 20)" \
    --cli-read-timeout "$(mirror_s3_positive_or "${MIRROR_S3_READ_TIMEOUT:-}" 120)" \
    "$@"
  status=$?
  set -e
  if [ "$status" -eq 124 ] || [ "$status" -eq 137 ]; then
    echo "mirror: request exceeded ${timeout_secs}s" >&2
  fi
  return "$status"
}

mirror_s3_aws_meta() {
  mirror_s3_run "$(mirror_s3_positive_or "${MIRROR_S3_META_TIMEOUT:-}" 60)" "$@"
}

mirror_s3_aws_data() {
  mirror_s3_run "$(mirror_s3_positive_or "${MIRROR_S3_REQUEST_TIMEOUT:-}" 1200)" "$@"
}

# 版本目录里的对象可以按大小跳过。两个根清单永远不跳过。
mirror_s3_can_skip_key() {
  case "$1" in
    schedulemini/latest.json|schedulemini/android-latest.json)
      return 1
      ;;
    schedulemini/v*/*)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

# 成功时把 ContentLength 打到 stdout。不存在返回 1，其它错误返回 2。
mirror_s3_remote_size() {
  local key="$1" out err status
  err=$(mktemp)
  set +e
  out=$(mirror_s3_aws_meta s3api head-object \
    --endpoint-url "$MIRROR_S3_ENDPOINT" \
    --bucket "$MIRROR_S3_BUCKET" \
    --key "$key" \
    --query ContentLength \
    --output text 2>"$err")
  status=$?
  set -e
  if [ "$status" -ne 0 ]; then
    if grep -Eq '404|Not Found|NoSuchKey|NotFound' "$err"; then
      rm -f "$err"
      return 1
    fi
    if [ -s "$err" ]; then
      cat "$err" >&2
    fi
    rm -f "$err"
    return 2
  fi
  rm -f "$err"
  out=$(printf '%s' "$out" | tr -d '[:space:]')
  case "$out" in
    ''|*[!0-9]*)
      echo "mirror: unexpected size for ${key}" >&2
      return 2
      ;;
  esac
  printf '%s' "$out"
}

# 返回 0 表示跳过。清单、探测对象、大小不同、远端没有，都返回 1。
mirror_s3_should_skip() {
  local key="$1" file="$2"
  if ! mirror_s3_can_skip_key "$key"; then
    return 1
  fi
  local local_size remote_size status
  local_size=$(mirror_s3_file_size "$file")
  set +e
  remote_size=$(mirror_s3_remote_size "$key")
  status=$?
  set -e
  if [ "$status" -ne 0 ]; then
    return 1
  fi
  if [ "$remote_size" = "$local_size" ]; then
    echo "mirror: skip ${key} (${local_size} bytes already present)" >&2
    return 0
  fi
  return 1
}

mirror_s3_put_single() {
  local key="$1" file="$2" content_type="$3" cache_control="$4" disposition="$5"
  local -a args
  args=(
    s3api put-object
    --endpoint-url "$MIRROR_S3_ENDPOINT"
    --bucket "$MIRROR_S3_BUCKET"
    --key "$key"
    --body "$file"
    --content-type "$content_type"
  )
  if [ -n "$cache_control" ]; then
    args+=(--cache-control "$cache_control")
  fi
  if [ -n "$disposition" ]; then
    args+=(--content-disposition "$disposition")
  fi
  mirror_s3_aws_data "${args[@]}" >/dev/null
}

mirror_s3_create_multipart() {
  local key="$1" content_type="$2" cache_control="$3" disposition="$4"
  local -a args out err status
  args=(
    s3api create-multipart-upload
    --endpoint-url "$MIRROR_S3_ENDPOINT"
    --bucket "$MIRROR_S3_BUCKET"
    --key "$key"
    --content-type "$content_type"
  )
  if [ -n "$cache_control" ]; then
    args+=(--cache-control "$cache_control")
  fi
  if [ -n "$disposition" ]; then
    args+=(--content-disposition "$disposition")
  fi
  err=$(mktemp)
  set +e
  out=$(mirror_s3_aws_meta "${args[@]}" --query UploadId --output text 2>"$err")
  status=$?
  set -e
  if [ "$status" -ne 0 ]; then
    if [ -s "$err" ]; then
      cat "$err" >&2
    fi
    rm -f "$err"
    return "$status"
  fi
  rm -f "$err"
  out=$(printf '%s' "$out" | tr -d '[:space:]')
  if [ -z "$out" ] || [ "$out" = "None" ]; then
    echo "mirror: create-multipart-upload returned no upload id for ${key}" >&2
    return 1
  fi
  printf '%s' "$out"
}

mirror_s3_upload_part() {
  local key="$1" upload_id="$2" part_number="$3" part_file="$4"
  local out err status
  err=$(mktemp)
  set +e
  out=$(mirror_s3_aws_data s3api upload-part \
    --endpoint-url "$MIRROR_S3_ENDPOINT" \
    --bucket "$MIRROR_S3_BUCKET" \
    --key "$key" \
    --upload-id "$upload_id" \
    --part-number "$part_number" \
    --body "$part_file" \
    --query ETag \
    --output text 2>"$err")
  status=$?
  set -e
  if [ "$status" -ne 0 ]; then
    if [ -s "$err" ]; then
      cat "$err" >&2
    fi
    rm -f "$err"
    return "$status"
  fi
  rm -f "$err"
  out=$(printf '%s' "$out" | tr -d '[:space:]')
  if [ -z "$out" ] || [ "$out" = "None" ]; then
    echo "mirror: upload-part returned no etag for ${key} part ${part_number}" >&2
    return 1
  fi
  printf '%s' "$out"
}

mirror_s3_etag_token() {
  local etag="$1"
  etag=${etag#\"}
  etag=${etag%\"}
  case "$etag" in
    ''|*\"*|*\\*|*[[:space:]]*)
      return 1
      ;;
  esac
  printf '%s' "$etag"
}

mirror_s3_upload_one_part() {
  local key="$1" upload_id="$2" part_number="$3" part_file="$4" etag_file="$5"
  local part_attempts attempt etag token
  part_attempts=$(mirror_s3_positive_or "${MIRROR_S3_PART_ATTEMPTS:-}" 3)
  attempt=1
  while [ "$attempt" -le "$part_attempts" ]; do
    if etag=$(mirror_s3_upload_part "$key" "$upload_id" "$part_number" "$part_file"); then
      if ! token=$(mirror_s3_etag_token "$etag"); then
        echo "mirror: unexpected etag for ${key} part ${part_number}" >&2
        return 1
      fi
      printf '%s\n' "$token" > "$etag_file"
      return 0
    fi
    echo "mirror: part ${part_number} of ${key} failed (attempt ${attempt}/${part_attempts})" >&2
    if [ "$attempt" -lt "$part_attempts" ]; then
      mirror_s3_sleep "$attempt"
    fi
    attempt=$((attempt + 1))
  done
  return 1
}

# 参数在调用时已经展开。后台函数各自持有自己的分片号，避免循环变量串片。
mirror_s3_upload_one_part_locked() {
  local slot_file="$1"
  shift
  (
    flock 9
    mirror_s3_upload_one_part "$@"
  ) 9>>"$slot_file"
}

mirror_s3_upload_parts() {
  local key="$1" file="$2" upload_id="$3" parts_file="$4" work="$5" part_size="$6"
  local size part_count part_number concurrency part_file part_bytes token first
  local slot=0 failed=0 pid status=0
  local -a pids=()
  size=$(mirror_s3_file_size "$file")
  if [ "$size" -le 0 ]; then
    echo "mirror: no parts produced for ${key}" >&2
    return 1
  fi
  part_count=$(( (size + part_size - 1) / part_size ))
  concurrency=$(mirror_s3_positive_or "${MIRROR_S3_PART_CONCURRENCY:-}" 4)
  if ! command -v flock >/dev/null 2>&1; then
    concurrency=1
  fi
  if [ "$concurrency" -gt "$part_count" ]; then
    concurrency=$part_count
  fi

  part_number=1
  while [ "$part_number" -le "$part_count" ]; do
    part_file="${work}/part-${part_number}"
    if ! dd if="$file" of="$part_file" bs="$part_size" skip="$((part_number - 1))" count=1 status=none; then
      echo "mirror: could not read part ${part_number} of ${key}" >&2
      return 1
    fi
    part_bytes=$(mirror_s3_file_size "$part_file")
    if [ "$part_bytes" -eq 0 ]; then
      echo "mirror: empty part ${part_number} of ${key}" >&2
      return 1
    fi
    echo "mirror: ${key} part ${part_number} (${part_bytes} bytes)" >&2
    part_number=$((part_number + 1))
  done

  if [ "$concurrency" -eq 1 ]; then
    part_number=1
    while [ "$part_number" -le "$part_count" ]; do
      if ! mirror_s3_upload_one_part "$key" "$upload_id" "$part_number" \
        "${work}/part-${part_number}" "${work}/etag-${part_number}"; then
        return 1
      fi
      part_number=$((part_number + 1))
    done
  else
    part_number=1
    while [ "$part_number" -le "$part_count" ]; do
      slot=$(( (part_number - 1) % concurrency ))
      mirror_s3_upload_one_part_locked "${work}/slot-${slot}" \
        "$key" "$upload_id" "$part_number" \
        "${work}/part-${part_number}" "${work}/etag-${part_number}" &
      pids+=("$!")
      part_number=$((part_number + 1))
    done
    for pid in "${pids[@]}"; do
      set +e
      wait "$pid"
      status=$?
      set -e
      if [ "$status" -ne 0 ]; then
        failed=1
      fi
    done
    if [ "$failed" -ne 0 ]; then
      return 1
    fi
  fi

  printf '%s' '{"Parts":[' > "$parts_file"
  first=1
  part_number=1
  while [ "$part_number" -le "$part_count" ]; do
    if [ ! -s "${work}/etag-${part_number}" ]; then
      echo "mirror: missing etag for ${key} part ${part_number}" >&2
      return 1
    fi
    token=$(tr -d '[:space:]' < "${work}/etag-${part_number}")
    if [ -z "$token" ]; then
      echo "mirror: missing etag for ${key} part ${part_number}" >&2
      return 1
    fi
    if [ "$first" -eq 0 ]; then
      printf ',' >> "$parts_file"
    fi
    first=0
    printf '{"ETag":"\\"%s\\"","PartNumber":%d}' "$token" "$part_number" >> "$parts_file"
    part_number=$((part_number + 1))
  done
  if [ "$first" -eq 1 ]; then
    echo "mirror: no parts produced for ${key}" >&2
    return 1
  fi
  printf ']}\n' >> "$parts_file"
}

mirror_s3_complete_multipart() {
  local key="$1" upload_id="$2" parts_file="$3"
  mirror_s3_aws_data s3api complete-multipart-upload \
    --endpoint-url "$MIRROR_S3_ENDPOINT" \
    --bucket "$MIRROR_S3_BUCKET" \
    --key "$key" \
    --upload-id "$upload_id" \
    --multipart-upload "file://${parts_file}" >/dev/null
}

mirror_s3_abort_multipart() {
  local key="$1" upload_id="$2"
  if [ -z "$upload_id" ]; then
    return 0
  fi
  mirror_s3_aws_meta s3api abort-multipart-upload \
    --endpoint-url "$MIRROR_S3_ENDPOINT" \
    --bucket "$MIRROR_S3_BUCKET" \
    --key "$key" \
    --upload-id "$upload_id" >/dev/null 2>&1 || true
}

mirror_s3_finish_multipart() {
  local key="$1" upload_id="$2" parts_file="$3"
  local attempt attempts
  attempts=$(mirror_s3_positive_or "${MIRROR_S3_PART_ATTEMPTS:-}" 3)
  attempt=1
  while [ "$attempt" -le "$attempts" ]; do
    if mirror_s3_complete_multipart "$key" "$upload_id" "$parts_file"; then
      return 0
    fi
    echo "mirror: complete ${key} failed (attempt ${attempt}/${attempts})" >&2
    if [ "$attempt" -lt "$attempts" ]; then
      mirror_s3_sleep "$attempt"
    fi
    attempt=$((attempt + 1))
  done
  mirror_s3_abort_multipart "$key" "$upload_id"
  return 1
}

mirror_s3_put_multipart() {
  local key="$1" file="$2" content_type="$3" cache_control="$4" disposition="$5" part_size="$6"
  local upload_id="" parts_file work
  parts_file=$(mktemp) || return 1
  if ! work=$(mktemp -d); then
    rm -f -- "$parts_file"
    return 1
  fi
  if ! upload_id=$(mirror_s3_create_multipart "$key" "$content_type" "$cache_control" "$disposition"); then
    rm -rf -- "$work" "$parts_file"
    return 1
  fi
  if ! mirror_s3_upload_parts "$key" "$file" "$upload_id" "$parts_file" "$work" "$part_size"; then
    mirror_s3_abort_multipart "$key" "$upload_id"
    rm -rf -- "$work" "$parts_file"
    return 1
  fi
  if ! mirror_s3_finish_multipart "$key" "$upload_id" "$parts_file"; then
    rm -rf -- "$work" "$parts_file"
    return 1
  fi
  rm -rf -- "$work" "$parts_file"
  return 0
}

mirror_s3_put_once() {
  local key="$1" file="$2" content_type="$3" cache_control="$4" disposition="$5"
  local size part_size
  size=$(mirror_s3_file_size "$file")
  part_size=$(mirror_s3_positive_or "${MIRROR_S3_PART_SIZE:-}" 5242880)
  if [ "$size" -gt "$part_size" ]; then
    mirror_s3_put_multipart "$key" "$file" "$content_type" "$cache_control" "$disposition" "$part_size"
    return $?
  fi
  mirror_s3_put_single "$key" "$file" "$content_type" "$cache_control" "$disposition"
  return $?
}

# mirror_s3_put <key> <file> <content-type> [cache-control] [content-disposition]
mirror_s3_put() {
  local key="$1" file="$2" content_type="$3" cache_control="${4:-}" disposition="${5:-}"
  if [ ! -f "$file" ]; then
    echo "mirror: file not found: ${file}" >&2
    return 1
  fi
  if mirror_s3_should_skip "$key" "$file"; then
    return 0
  fi
  local attempts attempt size
  attempts=$(mirror_s3_positive_or "${MIRROR_S3_ATTEMPTS:-}" 3)
  size=$(mirror_s3_file_size "$file")
  echo "mirror: uploading ${key} (${size} bytes)" >&2
  attempt=1
  while [ "$attempt" -le "$attempts" ]; do
    if mirror_s3_put_once "$key" "$file" "$content_type" "$cache_control" "$disposition"; then
      echo "mirror: uploaded ${key}" >&2
      return 0
    fi
    echo "mirror: upload ${key} failed (attempt ${attempt}/${attempts})" >&2
    if [ "$attempt" -lt "$attempts" ]; then
      mirror_s3_sleep "$attempt"
    fi
    attempt=$((attempt + 1))
  done
  return 1
}

mirror_s3_delete() {
  mirror_s3_aws_meta s3api delete-object \
    --endpoint-url "$MIRROR_S3_ENDPOINT" \
    --bucket "$MIRROR_S3_BUCKET" \
    --key "$1" >/dev/null
}
