# 平台、构建与验收

从仓库根目录开始。通用安装包不预置中继。两个人可以用不同的系统，但须连到同一个兼容的 HTTPS 中继。本地桌面开发可用 `http://127.0.0.1:8448`。

本轮实际测过的环境、未测设备和发布阻塞见 [1.3.0 候选版验收记录](acceptance-1.3.0.md)。

| 平台 | 构建 | 本地密钥保护与通知 |
| --- | --- | --- |
| Android 7.0+ | JDK 21、SDK 36；`cd client && npm ci && npm run cap:sync`，再到 `android/` 执行 `./gradlew assembleRelease` | Android Keystore。系统通知须授权，精确闹钟受权限与系统策略约束。后台守候只显示通用来信提示，不把正文交给中继。 |
| Windows 10 / 11 x64 | `cd client && npm ci && npm run dist:win` 构建本地包；公开发行使用签名发布流程 | DPAPI；安装版和便携版均保留桌角挂件。旧版 1.1.1 未签名。 |
| macOS | 在 macOS 上运行 `cd client && npm ci && npm run dist:mac` | Keychain；通用 DMG（Intel + Apple 芯片）。正式分发需要 Developer ID Application 签名、Hardened Runtime 和 Apple 公证。配置采用 Electron Builder 的签名与公证环境变量，凭据不要放进仓库。 |
| Linux x86-64 / ARM64 | 对应架构的 Linux 上运行 `cd client && npm ci && npm run dist:linux` | GNOME Keyring 或 KWallet。密码库不可用时拒绝创建或读取本机密钥；不允许 Electron 的 `basic_text` 后备模式。X11 支持桌角挂件；Wayland 会话使用系统通知。 |
| iPhone / iPad 16+ | 在 macOS 上用 Xcode 26、Swift Package Manager；`cd client && npm ci && npm run cap:sync:ios` 后打开 `ios/App/App.xcodeproj` | 钥匙串密钥限本机且解锁后可读。已同步的嘱托可交由系统调度；没有 APNs，挂起后要重新打开才能同步新消息。 |
| 浏览器 | `cd client && npm ci && npm run build`；用 HTTPS 提供 `dist/` | WebCrypto 和 IndexedDB，不使用系统密码库。当前没有离线安装和浏览器后台推送。 |

Linux `.deb` 用 `sudo apt install ./Nian-linux-<version>-amd64.deb`（ARM 对应 `arm64.deb`）。AppImage 需要系统的 FUSE 支持；确认校验值后执行 `chmod +x ./Nian-linux-<version>-x86_64.AppImage` 即可运行。使用轻量 X11 桌面时，先在当前会话启动并解锁 GNOME Keyring，必要时加 `--password-store=gnome-libsecret`。在 Wayland 下若要继续收信，请最小化而不是关闭窗口。不推荐绕过应用沙箱。

Apple CI 打包未公证的 macOS 测试 DMG，检查两个架构；iOS 任务编译、安装到 iPhone 模拟器、重开并留一张截图。两者都不是面向用户的签名安装包。给真机装 iOS 应用需要选择自己的签名团队和描述文件。iOS 的「隐藏后台预览」不阻止截图；手机的系统通知也可能按系统设置在锁屏显示内容。

## 更新与签名

- 「我们 → 版本更新」可手动检查、关闭自动检查或跳过这一个版本。通用包查询本项目的 GitHub 稳定发行版；官网包可在构建时通过 `VITE_NIAN_UPDATE_SITE` 指定 HTTPS 官网源，读取 `download/release.json`。它与 `VITE_NIAN_SERVER` 和用户选择的中继独立。版本查询不携带应用身份、消息或设备标识；正常的 HTTP 请求仍会向发布站点暴露 IP 等连接信息。
- Windows 已签名安装版可在应用内下载，在本机同时核对清单的 SHA-256、Authenticode 证书主体、可信时间戳和安装器版本。必须手动确认才打开系统安装器；便携版、Android、Linux、macOS 走浏览器下载和系统安装。iOS/iPadOS 与浏览器能查版本，但当前没有 App Store 分发或浏览器离线安装包；没有适配包时不会推送错误的下载。
- 正式 Windows 构建需要受系统信任的 Authenticode 发布者证书（或 Microsoft Artifact Signing 公共信任服务）；自签名和 SHA-256 都不能代替发布者签名。按 Electron Builder 配置证书选择/签名服务，在 Windows 上设置 `NIAN_SIGNED_WINDOWS=1`、`NIAN_WINDOWS_PUBLISHER`（`SignerCertificate.Subject` 的完整公开主体）后运行 `scripts/release.sh`。脚本验证应用 EXE、安装器和便携包均签名且带时间戳。无签名时生成的只是本地 QA 包。
- 公布文件前用 `node scripts/stage-downloads.mjs <安装包目录> <站点>/download --public`。若目录含 EXE，只能在 Windows 上用同一 `NIAN_WINDOWS_PUBLISHER` 通过签名核验。官网和 GitHub 分别验收，不能混合下载包；不要将 CI 的临时签名、未公证的 Apple 包或未实测的架构加入公开清单。
- 正式构建把发布方 Ed25519 公钥（32 字节、小写十六进制）通过 `NIAN_RELEASE_PUBLIC_KEY` 固定在客户端里。**没有公钥的构建可以检查版本，只能打开配置好的发布页**；有公钥的构建遇到未签名或不匹配的清单会报错，不沿用旧链接。
- 在离线签名步骤提供 `NIAN_RELEASE_KEY_FILE`（PKCS#8 PEM）及其 `NIAN_RELEASE_KEY_PASSWORD`。私钥与口令在代码库外分开保管，不交给前端构建器。`--public` 会检查公私钥是否匹配，再对渠道、版本及所有适配包的名称、大小和 SHA-256 签名。官网签名要用与客户端相同的 `VITE_NIAN_UPDATE_SITE`；通用渠道留空，将工具输出的 `nian-manifest-v1` 注释放进对应 GitHub Release 正文。两种签名不能互换。旧公钥不能直接验证新密钥；换钥前先通过旧信任链分发含新公钥的过渡版本。如果旧密钥丢失，须通过独立可信的系统分发渠道重新安装。
- 从未签名的 1.1.1 首次迁移需手动走可信的下载渠道；旧程序不会自己获得新的更新逻辑。单机发布脚本只有在设置 `NIAN_PUBLIC_RELEASE=1` 时才生成正式签名清单；默认输出供验收，不直接部署。
- Windows 预览版不设为 latest，不进入稳定清单，不启用应用内安装。GitHub **pre-release** 提供须手填中继的通用包。官网使用 `--public --link-windows-preview` 暂存稳定清单后，可运行 `node scripts/stage-windows-preview.mjs <已验收的官网EXE目录> <站点>/download`：只在独立版本目录写入安装版、便携版及其校验值，无需传入发布私钥。Windows 卡片明确标注未签名；预览目录不可用时才退回 GitHub 版本说明。两个渠道的文件不得混用。

## 发布前核对

1. 用干净安装做完「第一次用念念 → 输入中文昵称 → 保存并继续 → 先自己用」。官网变体用预填地址，通用变体手填同一个 HTTPS 中继。另测空昵称和不可达地址；失败后输入应仍在。
2. 强制结束进程（Android 用 `adb shell am force-stop app.nian.mobile`，不清除数据），重新打开，检查昵称、设备身份、服务器与一条本机记录均未改变。为旧版覆盖升级单独保留一个含首启残留数据的安装场景。
3. 用两台设备完成配对、对码、来信、回响、嘱托确认、多设备关联与恢复。测试前台、后台、拒绝通知、系统设置重新授权、精确闹钟和延后提醒；摄像头测试既要覆盖授权，也要覆盖拒绝后改用数字码。
4. 桌面端在隔离用户或虚拟机中检查系统托盘、收进挂件、透明部分的点击穿透、连发来信、关闭、回复、回复失败后可重试、拖动和退出。Windows 覆盖 100% / 150% 缩放及主副屏切换；不把 `webContents.sendInputEvent` 当作真实鼠标验收。可用 `node client/scripts/desktop-pointer-smoke.cjs <安装器内的应用 EXE 或 Linux 二进制>`；Windows 设置 `NIAN_TEST_TRAY=1` 还会点实际的 Explorer 托盘项，Linux 用 X11 的 `xdotool`。Linux 另测密码库缺失时不生成 `vault.key`、Wayland 走系统通知。开启系统减弱动效再走一遍关键交互。
5. 验证 APK 签名、Android 备份/明文传输标志、平台包架构与安装文件校验值。通用包及其内嵌资源不得含私有部署地址，任何安装包都不含 `VITE_DEMO` 的演示内容。只有经过验收的文件才放进同一变体的目录，用 `node scripts/stage-downloads.mjs <安装包目录> <站点>/download` 生成下载列表和 SHA-256。
6. 用非生产的 HTTPS 发布源验收：同版本、不存在本机安装包、有效新版、离线、非法清单、截断下载、未签名或错误发布者、SHA-256 不符、用户取消、下载后升级并重开。用真实签名的连续两个 Windows 版本验证正向覆盖升级及本机资料保留。
7. 将每项验收记为通过、失败或未测，区分真机、模拟器、容器；物理平台、签名或关键回归缺项时，不用本地候选替换生产下载。网站部署只切换下载与静态页面，保留上一完整目录和旧安装包，不重启中继或修改其它服务。

桌面回归分两层：`desktop-pointer-smoke.cjs` 注入测试卡片，以系统鼠标检查点击、队列、失败与重试；`paired-notification-smoke.cjs <应用路径> <本机架构的中继路径>` 使用两个全新资料、结绳码和独立回环中继。后一项必须在发送方看到真实回响才通过。用通用版进行配对测试，避免意外连接正式中继。两个脚本都放在 `client/scripts/`，只在隔离的交互桌面运行。Linux X11 还需 `wmctrl` 和 `xdotool`，打包版不接受 `--no-sandbox`。

## 从 1.1.x / 1.3.1 升级

1.1.x 写入本机资料时误用了已清零的密钥，1.3.1 因此无法读取已有身份。1.3.2 起，首次启动会在一个事务内把整份资料迁移到正确的密钥：身份、配对、嘱托、心问回答和设置全部保留。迁移前会校验身份密钥对、名册签名和记录归属；任何一条失败都会整体回滚，原数据一个字节也不动。升级被其他窗口占用、磁盘不足或中途退出时也可以安全重试。

直接覆盖安装即可，不必先卸载，也不要清除数据。覆盖安装前请先退出正在运行的念念；安装器发现应用仍在运行时会提示。迁移只需几秒，完成后版本区内可正常检查更新。

若新版提示本机数据读不了，先保留原数据，不要反复卸载；确认用的是原来的系统账户。本机密钥文件丢失时程序不会重新生成密钥覆盖挽救机会。恢复码不是聊天记录备份。若曾把旧版应用数据复制到不受信任的位置，请将那份副本视为可能泄露，不要继续使用它。
