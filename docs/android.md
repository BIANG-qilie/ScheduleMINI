# Android

手机包复用桌面同一套界面、日程存储和加密中继。窄屏（≤760px）打开就是「此刻」：双方的现在与下一程，以及共处。称呼在「设置 → 我们」里填写，最多八个字。此刻、周视图和主屏幕小组件显示这个称呼；空着时沿用原来的名字。对方给你的称呼在同一页写成一行「称你」。共处的开始、暂停和不记入的结束会同步到对方设备，只有记入才写入共同日程。底栏进入周、列表、新建和设置。桌面窗口仍是周视图 / 列表。

主屏幕小组件「此刻」在添加时选择自己、对方或双方，默认双方。它读应用配置目录里的 `widget-snapshot.json`。这份文件在打开应用和保存日程时，从同一份 `config.json` 写出来。点小组件打开「此刻」。悬浮窗、托盘和开机自启只在桌面。

长按主屏幕，选小部件，找到念念笔记的「此刻」。已放上的小组件可以再编辑，改看自己、对方或双方。

另一枚小组件叫「纪念日和倒数日」，约 2×2，和「此刻」分开。添加时从纪念日或已经设为倒数日的日程里选一件，多枚可以各钉一件。纪念日按本地零点换天数；当天写「就是今天」或「今天就是第 x 次」。倒数日在开始前多于一天只写天数，不足一天写小时和分钟，进行中只写「进行中」，单次结束后写结束那天，按周的则走到下一次。点进去打开对应的纪念日或倒数日。它读同一目录里的 `mark-widget-snapshot.json`，和此刻的快照一起在打开应用、保存日程或纪念日时写出。

## 靠近后确认共处

两台已经用同一个邀请码配好的手机，在应用打开、蓝牙打开时靠近并保持一会儿，会弹出「开始共处？」。点「确认开始」才开始。勾选「以后自动确认」并确认过之后，这台手机以后靠近直接开始。这个偏好只写在本机，不进同步的配置。手机发出的是由邀请码推出的短标识，不是邀请码。未配对、单人模式、邀请码不同、蓝牙关着，都不弹框，也不开始。离开不结束共处。桌面没有蓝牙，共处仍只靠手动的「开启共处」。应用退到后台后不再保证能发现靠近。

权限：Android 12 及以上是 `BLUETOOTH_SCAN`（`neverForLocation`）、`BLUETOOTH_ADVERTISE`、`BLUETOOTH_CONNECT`。更早的系统扫描还要 `ACCESS_FINE_LOCATION`，安装时带 `BLUETOOTH` 和 `BLUETOOTH_ADMIN`。

## 环境

- Node.js 20+
- Rust stable，以及 Android 目标：

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
```

- JDK 17
- Android SDK、NDK、平台工具。装好后：

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export NDK_HOME="$ANDROID_HOME/ndk/<ndk 版本目录>"
```

Tauri 会读这两个变量。NDK 用 SDK Manager 安装的当前 side-by-side 版本即可。

## 初始化（已进仓库）

`src-tauri/gen/android` 是 `tauri android init` 的工程。Android 只开主窗口，配置在 `src-tauri/tauri.android.conf.json`。清单权限：`INTERNET`（中继）、`POST_NOTIFICATIONS`（开始前提醒）。Debug 包允许 http 中继；正式包走 https。

若要在新机器上重做初始化：

```bash
npm install
npm run tauri android init
```

## 装到手机的包

```bash
npm install
npm run tauri android build -- --apk --target aarch64
```

产物：`src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`

```bash
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk
```

正式包把前端打进 APK，从 `tauri.localhost` 本地加载。设置了 `ANDROID_KEYSTORE_PATH` 等环境变量时用发布密钥签名，否则用本机调试签名。应用内更新要求新旧包签名一致，发给别人的包统一走 Release workflow（见 [release.md](release.md)）。

## 应用内更新

启动时先请求镜像上的 `android-latest.json`（5 秒）。地址必须在镜像域名的 `schedulemini/` 下面，并且带 64 位 sha256；下载后核对，通过才打开系统安装界面。核对或下载失败则改下 GitHub Release 里的 APK，并再用同一 sha256 核对一次。镜像打不开、或清单不合法时，仍直接走 GitHub（这一路没有清单哈希，只靠系统核对 APK 签名）。未允许安装未知应用时提示「去开启」。清单权限 `REQUEST_INSTALL_PACKAGES`，经 `FileProvider` 交给安装器。

不要把 `--debug` 包发给别人。debug 包不带前端，启动时去连电脑上的开发服务器 `127.0.0.1:45231`，没有电脑就一直停在启动画面。

启动顺序：系统先画纸色启动底和图标，HTML 里内联同色的「念念笔记」，React 挂上后直接出「此刻」。节假日数据、编辑器、提醒和同步都在首屏之后再加载。字体不阻塞首屏，拿不到 Google Fonts 时用系统字体。

## 开发

连着电脑看界面、改前端：

```bash
npm run tauri android dev
```

模拟器或已连接的设备都要先能被 `adb devices` 看到。
