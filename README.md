<p align="center">
  <img src="docs/hero.svg" alt="念念 · 念念不忘，必有回响" width="100%" />
</p>

<p align="center">
  想起你，就捎一句。出门带伞，到了说一声。<br/>
  消息在设备之间端到端加密，中继服务器只经手密文。
</p>

<p align="center">
  <a href="../../releases/latest"><img alt="release" src="https://img.shields.io/github/v/release/Odinbaba/nian?style=flat-square&color=ff5d7a&label=release"></a>
  <a href="../../actions/workflows/ci.yml"><img alt="ci" src="https://img.shields.io/github/actions/workflow/status/Odinbaba/nian/ci.yml?style=flat-square&label=ci"></a>
  <a href="docs/platforms.md"><img alt="平台与验收状态" src="https://img.shields.io/badge/platforms-build%20guide-1f1a24?style=flat-square"></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-1f1a24?style=flat-square"></a>
</p>

<p align="center">
  <img src="docs/screenshots/home.jpg" width="22%" alt="念" />
  <img src="docs/screenshots/island.jpg" width="22%" alt="收到一念" />
  <img src="docs/screenshots/remind.jpg" width="22%" alt="嘱托" />
  <img src="docs/screenshots/moments.jpg" width="22%" alt="结绳" />
</p>

---

古人结绳记事，在绳上打一个结，就记住了一件事。念念沿用了这个意象：两个人配对叫「系上」，配对码叫「结绳码」，每天的来往结成一根绳，用来核对身份的那首四句诗叫「同心诗」。

## 能做什么

**念一下。** 首页中间是一个「念」字，长按就会有一束光沿着红线跑到对方屏幕上。按得越久念得越深（一念、念念、念念不忘），对方手机震动的时间与你按住的相当。也有十几句现成的话，或者自己写一句、挑一个落下的样子。对方回一声，你这边能看到。

**嘱托。** 「每天 11 点、15 点提醒她喝水」「工作日每两小时提醒我起来走走」——直接这样写，念念会在本机解析成提醒。嘱托同步到对方设备，到点在对方那边响起；对方点了「知道啦」「稍后」或「完成了」，你都看得到。两个人都要完成的叫「仪式」，比如一起早睡。

**心问、灵犀、红线。** 每天有一个两人共享的问题，只有两个人都写下，答案才会揭晓。三十秒之内两人同时念了对方，算一次灵犀。每天都念过对方，红线就连着。

**结绳。** 一天一个结：两个人都念过的那天系成整结，只有一头的留半个，空着的日子绳子松一点，同时想起彼此的那天多一粒光。点开一个结，能看到那天的话和心问。纪念日倒数、写给未来某天才能拆开的信、一起要做的事也在「时光」里，可以导出成一张卡片。

**不打扰。** 勿扰时段、勿扰一小时、每小时弹窗上限、每人每天的紧急次数上限。被拦下的念不会丢，只是不弹出来。

**不止一根线。** 可以同时和恋人、家人、朋友各系一根线，彼此互不相通。一个人可以有多台设备，扫码关联，随时移除。

### 月老：页边的朱批

<p align="center">
  <img src="docs/screenshots/yuelao.jpg" width="30%" alt="结绳小记与诗囊" />
  <img src="docs/screenshots/tied.jpg" width="30%" alt="结成了：同心诗" />
</p>

月老是可选的 AI，用你自己的 API Key（OpenAI、Gemini、Claude、OpenAI 兼容接口，或本地 Ollama）。它不是聊天窗口，也不替任何人发话，只在页边写几行带朱印的小字：

- 心问两人都作答后，留一句批语；
- 写念时可以「文言一下」，采纳后对方会看到「经月老润色」；
- 本机解析不了的嘱托，请它看看，生成草稿由你确认；
- 月底写一页竖排的「结绳小记」；
- 允许联网时，每天至多一次随节气采几句古诗，**只有在它引用的网页上逐字找得到**的句子才收进两人共享的「诗囊」。

边界是写在代码里的：两个人都在「我们 → 月老」里同意才会出现，且只做双方都勾选的那几项，任何一方随时可以关掉。密钥只在本机：桌面端由系统钥匙串加密、只在主进程里使用，请求只允许发往所选服务商的源；手机端存在本机加密存储里。每次请求读了什么，本机都有记录。开启后，相关内容会由开启者的设备直接发给其选择的服务商（不经过中继），这已在端到端加密之外；选择本地 Ollama 时，内容不离开设备。

### 电脑上：屏幕一角

在支持浮窗的桌面环境中，关掉窗口，念念会收进屏幕一角。灯亮了，才展开给你看来信。Linux 的 Wayland 会话改用系统通知，不模拟浮窗，也不抢快捷键。

<p align="center">
  <img src="docs/screenshots/dock-panel.jpg" width="38%" alt="展开的挂件" />
  <img src="docs/screenshots/dock-thought.jpg" width="38%" alt="来信" />
</p>

悬停可以看到对方最后更新的状态；点开是快捷一念、今日心问和下一个嘱托；按住就念对方一下。拖动后松手，挂件会贴向最近的屏幕边缘。几条来信会叠起来，悬停时暂缓收回；透明的地方不拦鼠标。快捷键是 Windows / X11 的 `Ctrl` `Alt` `N`，或 macOS 的 `⌘` `⌥` `N`（取决于系统能否注册）。

## 设计

<p align="center">
  <img src="docs/architecture.svg" alt="系统结构、信封格式、配对流程与密钥层级" width="100%" />
</p>

**a** 客户端是一套 React 代码，分别装进 Electron 和 Capacitor。加密、同步和提醒调度都在引擎里完成，界面只负责展示。桌面挂件是一个单独的沙箱窗口，只能拿到用于显示的快照。

**b** 每条消息会为接收方的每一台设备单独封一次：X-Wing（ML-KEM-768 + X25519）协商出密钥，XChaCha20-Poly1305 加密，再由发送设备用 Ed25519 签名。明文先填充到固定档位，以减少精确长度带来的泄露。

**c** 结绳码一共 8 位：前 2 位是公开的门牌号，后 6 位是 CPace 口令，不上传给中继。代码一次有效，握手完成后设备记录对方的身份密钥；见面或通话时，还可以核对同心诗——对双方身份公钥做 SHA-256，取 64 bit 分成四段，各指向一份固定诗库中的一句。诗库是 65,536 句五言唐诗，可用 `client/scripts/build-verse.mjs` 从 [chinese-poetry](https://github.com/chinese-poetry/chinese-poetry)（MIT）的固定提交逐字节重建，客户端使用前校验其 SHA-256。同一对密钥在任何设备上都得到同一首诗，没有任何内容在运行时生成。

**d** 身份密钥签发设备名册，设备密钥签发预密钥。签名预密钥每天轮换，一次性预密钥用过即删。恢复码经 Argon2id 派生密钥后加密身份，服务器只保存一段打不开的数据。

| 中继知道 | 中继不知道 |
| --- | --- |
| 随机 ID、公钥、签过名的设备名册 | 名字、头像、关系、纪念日 |
| 哪两个 ID 系在一起 | 消息、心问、嘱托与回应的内容 |
| 密文的到达时间、接收设备、长度档位 | 提醒时间、提醒对象、是否完成 |

月老不经过中继，上表不包括它：开启后，开启者的设备会把双方同意的那部分内容直接发给所选的 AI 服务商。

完整的威胁模型、线上格式与已知局限写在 [docs/protocol.md](docs/protocol.md)。

## 开始使用

念念需要一台中继。它是一个静态链接的 Go 程序，常驻内存约 10 MB，不需要 Docker。

```bash
# 域名已解析到这台 Ubuntu / Debian 服务器
RELEASE_DIR=release/1.4.0.example  # 换成构建脚本打印的目录
scp "$RELEASE_DIR/nian-server-linux-amd64" deploy/install.sh you@server:~/
ssh you@server
mv nian-server-linux-amd64 nian-server && chmod +x nian-server install.sh
sudo ./install.sh --domain nian.example.com --email you@example.com
```

脚本会创建专用用户，安装带沙箱的 systemd 服务（`MemoryMax=64M`），申请并自动续期证书，配置 nginx（HSTS、CSP、限流、不记访问日志），最后检查本机与 HTTPS 入口。如果 443 端口上已经有 `ssl_preread` 的 SNI 分流，它只在映射表里追加一行；nginx 配置通过 `nginx -t` 后才重载。重复运行即升级，`--uninstall` 卸载。

客户端从 [Releases](../../releases) 下载。第一次打开时填入中继地址即可；两个人用同一台中继。也可以在构建时用 `VITE_NIAN_SERVER` 预置地址。

| 平台 | 文件 |
| --- | --- |
| Android 7.0+ | `Nian-<version>.apk`，当前签名证书 SHA-256 `b1:98:86:b1:95:ba:cf:a5:c7:81:9d:13:af:8e:2f:16:e1:f0:26:ef:26:a8:0b:cd:23:f0:e7:d5:8b:ca:c2:f4` |
| Windows 10 / 11 | `Nian-Setup-<version>.exe`（安装版）、`Nian-Portable-<version>.exe`（便携版） |
| Linux | 支持构建 x86-64 / ARM64 的 AppImage 与 `.deb`；需已解锁的系统密码库 |
| macOS | 提供 Intel 与 Apple 芯片通用 DMG 的打包配置；正式分发须签名并公证 |
| iOS / iPadOS 16+ | 提供 Xcode 工程；签名、上架和真机验收完成前不提供 IPA |

安装包以 [Releases](../../releases) 的附件为准。正式 Windows 发布要求 Authenticode 签名；标为 **Windows 预览版** 的附件未签名，不属于稳定更新通道，不要为运行预览版而关闭系统防护。`SHA256SUMS.txt` 验证文件是否完整，不代替发布者签名。

**更新。** 在「我们 → 版本更新」检查，也可以等应用打开后自动提醒。可以跳过一个版本或关闭自动检查。Android 用相同签名的 APK 覆盖安装；Linux 用系统安装器或替换 AppImage。只有受信任的 Windows 安装版才提供应用内下载，用户确认后才启动系统安装器。iOS、macOS 和浏览器也能查看版本；查询发布记录不表示该设备已有可安装的包。详见[平台说明](docs/platforms.md)和[版本记录](CHANGELOG.md)。

## 开发

需要 Go 1.26+、Node 22+；构建 Android 还需要 JDK 21 和 Android SDK 36。

```bash
(cd server && go test ./...)
(cd client && npm ci && npm test)

# 用真实中继跑端到端测试：两个人、三台设备，配对、消息、心问、灵犀、多设备、恢复
(cd server && go build -o /tmp/nian-server .)
(cd client && NIAN_SERVER_BIN=/tmp/nian-server npm test -- src/core/engine.e2e.test.ts)

# 带演示数据的界面，不连接任何服务器
(cd client && npm run dev)
#   http://localhost:5199/?demo=1&tab=home         tab = home | remind | moments | us
#   http://localhost:5199/?demo=1&dock=panel#dock  dock = idle | panel | thought | reminder | resonance | tip
```

打包当前系统的桌面版、中继、签名 APK 与下载页。每次构建会写入一个新的 `release/<version>.*` 目录，通用包与预填地址的包不要混放：

```bash
export NIAN_KEYSTORE=/path/to/release.jks NIAN_KEYSTORE_PASSWORD=... NIAN_KEY_ALIAS=nian
export VITE_NIAN_SERVER=https://nian.example.com   # 可选
export VITE_NIAN_UPDATE_SITE=https://nian.example.com   # 可选；省略则查 GitHub，独立于中继地址
scripts/release.sh
```

```
server/            Go 中继：认证、名册校验、预密钥、密文队列、WebSocket、CPace 信箱、恢复保险箱
client/src/core/   与界面无关的引擎（协议、配对、同步、调度、中文嘱托解析）及其测试
client/src/ui/     React 界面；Dock.tsx 是桌面挂件
client/electron/   Windows / macOS / Linux：app:// 源、沙箱挂件、托盘、系统密钥库
client/android/    Capacitor 外壳与原生插件：Keystore、后台守候、开机自启、防截屏
client/ios/        Capacitor Xcode 工程：钥匙串、提醒、后台预览遮挡
deploy/install.sh  中继部署脚本
web/               下载页（纯静态，无第三方脚本）
docs/              协议文档与图
```

## 局限与计划

目前没有双棘轮，密钥泄露后不能自愈；签名仍是经典的 Ed25519；心问答案的「封存」是官方客户端的展示规则；月老的输出来自第三方模型，诗囊只核对「原文在引用页上」，不核对出处是否权威。这些都写在协议文档里。iOS 未接入 APNs，不承诺后台实时收信；Android 后台守候也受系统权限和电池策略限制。

欢迎按[贡献指南](CONTRIBUTING.md)提交修复。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。代码以 [MIT](LICENSE) 许可发布。
