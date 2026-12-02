# 平台、构建与验收

从仓库根目录开始。通用安装包不预置中继。两个人可以用不同的系统，但须连到同一个兼容的 HTTPS 中继。本地桌面开发可用 `http://127.0.0.1:8448`。

| 平台 | 构建 | 本地密钥保护与通知 |
| --- | --- | --- |
| Android 7.0+ | JDK 21、SDK 36；`cd client && npm ci && npm run cap:sync`，再到 `android/` 执行 `./gradlew assembleRelease` | Android Keystore。系统通知须授权，精确闹钟受权限与系统策略约束。后台守候只显示通用来信提示，不把正文交给中继。 |
| Windows 10 / 11 x64 | `cd client && npm ci && npm run dist:win` | DPAPI；安装版和便携版均保留桌角挂件。没有 Authenticode 签名。 |
| macOS | 在 macOS 上运行 `cd client && npm ci && npm run dist:mac` | Keychain；通用 DMG（Intel + Apple 芯片）。正式分发需要 Developer ID Application 签名、Hardened Runtime 和 Apple 公证。配置采用 Electron Builder 的签名与公证环境变量，凭据不要放进仓库。 |
| Linux x86-64 / ARM64 | 对应架构的 Linux 上运行 `cd client && npm ci && npm run dist:linux` | GNOME Keyring 或 KWallet。密码库不可用时拒绝创建或读取本机密钥；不允许 Electron 的 `basic_text` 后备模式。X11 支持桌角挂件；Wayland 会话使用系统通知。 |
| iPhone / iPad 16+ | 在 macOS 上用 Xcode 26、Swift Package Manager；`cd client && npm ci && npm run cap:sync:ios` 后打开 `ios/App/App.xcodeproj` | 钥匙串密钥限本机且解锁后可读。已同步的嘱托可交由系统调度；没有 APNs，挂起后要重新打开才能同步新消息。 |
| 浏览器 | `cd client && npm ci && npm run build`；用 HTTPS 提供 `dist/` | WebCrypto 和 IndexedDB，不使用系统密码库。当前没有离线安装和浏览器后台推送。 |

Linux `.deb` 用 `sudo apt install ./Nian-linux-<version>-amd64.deb`（ARM 对应 `arm64.deb`）。AppImage 需要系统的 FUSE 支持；确认校验值后执行 `chmod +x ./Nian-linux-<version>-x86_64.AppImage` 即可运行。使用轻量 X11 桌面时，先在当前会话启动并解锁 GNOME Keyring，必要时加 `--password-store=gnome-libsecret`。在 Wayland 下若要继续收信，请最小化而不是关闭窗口。不推荐绕过应用沙箱。

Apple CI 打包未公证的 macOS 测试 DMG，检查两个架构；iOS 任务编译、安装到 iPhone 模拟器、重开并留一张截图。两者都不是面向用户的签名安装包。给真机装 iOS 应用需要选择自己的签名团队和描述文件。iOS 的「隐藏后台预览」不阻止截图；手机的系统通知也可能按系统设置在锁屏显示内容。

## 发布前核对

1. 用干净安装做完「第一次用念念 → 输入中文昵称 → 保存并继续 → 先自己用」。官网变体用预填地址，通用变体手填同一个 HTTPS 中继。另测空昵称和不可达地址；失败后输入应仍在。
2. 强制结束进程（Android 用 `adb shell am force-stop app.nian.mobile`，不清除数据），重新打开，检查昵称、设备身份、服务器与一条本机记录均未改变。为旧版覆盖升级单独保留一个含首启残留数据的安装场景。
3. 用两台设备完成配对、对码、来信、回响、嘱托确认、多设备关联与恢复。测试前台、后台、拒绝通知、系统设置重新授权、精确闹钟和延后提醒；摄像头测试既要覆盖授权，也要覆盖拒绝后改用数字码。
4. 桌面端检查关闭窗口后是否正确收进挂件，透明部分能否点击穿透，来信、悬停、拖动和退出是否正常。Linux 另测 Keyring 缺失时不生成 `vault.key`。开启系统减弱动效再走一遍关键交互。
5. 验证 APK 签名、Android 备份/明文传输标志、平台包架构与安装文件校验值。通用包及其内嵌资源不得含私有部署地址，任何安装包都不含 `VITE_DEMO` 的演示内容。只有经过验收的文件才放进同一变体的目录，用 `node scripts/stage-downloads.mjs <安装包目录> <站点>/download` 生成下载列表和 SHA-256。

## 1.1.1 升级提示

如果旧版还没保存过个人资料，升级可自动修复只留下服务器配置的首启残留。若新版提示本机数据读不了，先保留原数据，不要反复卸载；从仍可用的旧设备关联，或按恢复码流程找回身份。恢复码不是聊天记录备份。若曾把旧版应用数据复制到不受信任的位置，请将那份副本视为可能泄露，不要继续使用它。
