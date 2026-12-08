# 发版与自动更新

念念笔记先读 Sealos 国内镜像，镜像失败再读 GitHub Releases。GitHub 仍是唯一真源，签名校验不变。

| 端 | 来源 | 行为 |
| --- | --- | --- |
| 安卓版本提示 | `…/schedulemini/android-latest.json`，失败再请求 `api.github.com/.../releases/latest` | 启动时与每 6 小时检查一次，弹窗：更新 / 稍后 / 跳过此版本 |
| 桌面安装 | 先 `…/schedulemini/latest.json`，再 `releases/latest/download/latest.json`（Tauri updater，公钥不变） | 下载、安装、重启 |
| 安卓安装 | 镜像 APK 核对 sha256 后交给系统安装器；校验或下载失败再下 GitHub 上的同一包并再核对。镜像清单不存在时仍直接下 GitHub | 系统还会核对 APK 签名 |

设置 → 数据 → 关于：查看当前版本、手动检查更新。只有 `vX.Y.Z` 形式的正式 Release 参与比较；草稿、调试标签（如 `android-debug-ff4f`）不会触发提示。

## 版本号

`package.json` 是唯一版本源；`tauri.conf.json` 用 `"version": "../package.json"` 引用，`Cargo.toml` 由脚本同步：

```bash
npm version 0.3.0 --no-git-tag-version
npm run version:sync
```

## 一次性配置：签名密钥

Tauri updater 只安装用私钥签过名的包。公钥已写入 `src-tauri/tauri.conf.json` → `plugins.updater.pubkey`。私钥不进仓库，放进 GitHub → Settings → Secrets and variables → Actions：

| Secret | 值 |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | 私钥文件全文 |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 私钥密码（当前密钥无密码，留空字符串或不建） |

换密钥：`npx tauri signer generate -w ~/.tauri/schedulemini.key`，把新公钥写进 `tauri.conf.json`。换钥后旧版本无法自动升级到新签名的包，需要手动装一次。

## 一次性配置：安卓发布密钥

安卓只接受同一签名的覆盖安装。生成一次 keystore 并长期保存：

```bash
keytool -genkeypair -v -keystore schedulemini-release.jks -alias schedulemini \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 schedulemini-release.jks   # macOS: base64 -i schedulemini-release.jks
```

| Secret | 值 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 上面 base64 输出 |
| `ANDROID_KEYSTORE_PASSWORD` | keystore 密码 |
| `ANDROID_KEY_ALIAS` | `schedulemini` |
| `ANDROID_KEY_PASSWORD` | 密钥密码 |

已装调试签名包（如 `android-debug-ff4f`）的手机需卸载后装一次正式签名包，之后即可应用内更新。

## 发版

1. 改版本号并提交（见上），合入 `main`。
2. `git tag v0.3.0 && git push origin v0.3.0`。
3. `Release` workflow 构建 Windows（NSIS/MSI）与 macOS（universal）并发布 Release，附 `latest.json`；随后构建安卓 `ScheduleMINI-<版本>-universal.apk` 上传到同一 Release。五个已有密钥（`MIRROR_S3_ENDPOINT`、`MIRROR_S3_BUCKET`、`MIRROR_PUBLIC_BASE`、`MIRROR_S3_ACCESS_KEY`、`MIRROR_S3_SECRET_KEY`）齐全时，再把这些安装包和签名文件同步到镜像：`schedulemini/v<版本>/` 放文件，`schedulemini/latest.json` 只改下载地址、不动 `signature`，`schedulemini/android-latest.json` 带版本、APK 地址、sha256 和说明。密钥缺了就跳过镜像；密钥在且上传失败，或两个清单的公共缓存头不是短缓存，则这个 job 失败，GitHub Release 本身已经发出来了。
4. Release 标题由 workflow 从 `package.json` 的 version 拼成「念念笔记 v${VERSION}」。说明写在 workflow 里（安卓 notes、Windows 与 macOS 的 `releaseBody`，三处同一段），前几行会出现在更新弹窗。GitHub 发布完成后客户端就能检测到；镜像上的两个 json 要等安装包传完才写。

## 清单缓存

`schedulemini/latest.json` 和 `schedulemini/android-latest.json` 上传时写入 `Cache-Control: public, max-age=0, must-revalidate`。`schedulemini/v<版本>/` 里的安装包仍是 `public, max-age=31536000, immutable`。

上传结束后，工作流请求这两个公共地址，核对响应里的 `Cache-Control` 和 `Expires`。`no-cache`、`no-store`，或同时带 `max-age=0` 与 `must-revalidate`，才算通过。十年 `max-age`，或 `Expires` 落在 2037 年，镜像同步失败。只看到 HTTP 200 不算通过。手动探测（`mirror-probe`）同样会核对这两个地址。

发版后可以再查一次：

```bash
curl -sSI https://static-host-e3n8jbll-schedulemini.sealosgzg.site/schedulemini/latest.json
curl -sSI https://static-host-e3n8jbll-schedulemini.sealosgzg.site/schedulemini/android-latest.json
```

响应应带 `cache-control: public, max-age=0, must-revalidate`，并且没有 `Expires: Thu, 31 Dec 2037 23:55:55 GMT`。

Sealos 静态托管的控制台缓存策略是前提，包括这两个 JSON 路径上的 nginx 精确 location。关掉静态托管再打开，会按模板重建站点，自定义 location 会被清掉。

已经缓存过 0.3.0 清单的客户端不会自己恢复。应用内检查走 WebView 的 `fetch`，默认缓存会一直用那份带长期 `Expires` 的响应。清单请求改成 `cache: "no-store"` 只影响包含该改动的版本。桌面安装器读 `latest.json` 时用 reqwest，没有这份本地 HTTP 缓存；检查请求带 `Cache-Control: no-store`，下载版本化安装包时不带这个请求头。
