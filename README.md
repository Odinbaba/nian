<p align="center">
  <img src="docs/hero.svg" alt="念念 · 念念不忘，必有回响" width="100%" />
</p>

<p align="center">
  给两个人用的提醒与心意。长按一下是想念，说一句话是惦记。<br/>
  消息在设备之间端到端加密，中继服务器只经手密文。
</p>

<p align="center">
  <a href="../../releases/latest"><img alt="release" src="https://img.shields.io/github/v/release/Odinbaba/nian?style=flat-square&color=ff5d7a&label=release"></a>
  <a href="../../actions/workflows/ci.yml"><img alt="ci" src="https://img.shields.io/github/actions/workflow/status/Odinbaba/nian/ci.yml?style=flat-square&label=ci"></a>
  <img alt="platforms" src="https://img.shields.io/badge/Android%20%C2%B7%20Windows-1f1a24?style=flat-square">
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-1f1a24?style=flat-square"></a>
</p>

<p align="center">
  <img src="docs/screenshots/home.jpg" width="22%" alt="念" />
  <img src="docs/screenshots/island.jpg" width="22%" alt="收到一念" />
  <img src="docs/screenshots/remind.jpg" width="22%" alt="嘱托" />
  <img src="docs/screenshots/moments.jpg" width="22%" alt="时光" />
</p>

---

古人结绳记事，在绳上打一个结，就记住了一件事。念念沿用了这个意象：两个人配对叫「系上」，配对码叫「结绳码」，用来核对身份的八个字叫「同心码」。

## 能做什么

**念一下。** 首页中间是一个「念」字，长按就会有一束光沿着红线跑到对方屏幕上。也有十几句现成的话，或者自己写一句、挑一个落下的样子。对方回一声，你这边能看到。

**嘱托。** 「每天 11 点、15 点提醒她喝水」「工作日每两小时提醒我起来走走」——直接这样写，念念会在本机解析成提醒。嘱托同步到对方设备，到点在对方那边响起；对方点了「知道啦」「稍后」或「完成了」，你都看得到。两个人都要完成的叫「仪式」，比如一起早睡。

**心问、灵犀、红线。** 每天有一个两人共享的问题，只有两个人都写下，答案才会揭晓。三十秒之内两人同时念了对方，算一次灵犀。每天都念过对方，红线就连着。

**时光。** 念的轨迹、纪念日倒数、写给未来某天才能拆开的信、一起要做的事。可以导出成一张卡片。

**不打扰。** 勿扰时段、勿扰一小时、每小时弹窗上限、每人每天的紧急次数上限。被拦下的念不会丢，只是不弹出来。

**不止一根线。** 可以同时和恋人、家人、朋友各系一根线，彼此互不相通。一个人可以有多台设备，扫码关联，随时移除。

### 电脑上：屏幕一角

在 Windows 上关掉窗口，念念会收进屏幕右下角，变成一个小小的结，头像是对方。

<p align="center">
  <img src="docs/screenshots/dock-panel.jpg" width="38%" alt="展开的挂件" />
  <img src="docs/screenshots/dock-thought.jpg" width="38%" alt="来信" />
</p>

悬停可以看到对方此刻的状态；点开是快捷一念、今日心问和下一个嘱托；按住就念对方一下；拖到哪儿都行，松手会贴向最近的屏幕边缘。消息来了从结里浮出来，几条叠在一起，悬停时暂停倒计时。透明区域不拦鼠标。也可以用 `Ctrl` `Alt` `N` 在任何地方念一下。

## 设计

<p align="center">
  <img src="docs/architecture.svg" alt="系统结构、信封格式、配对流程与密钥层级" width="100%" />
</p>

**a** 客户端是一套 React 代码，分别装进 Electron 和 Capacitor。加密、同步和提醒调度都在引擎里完成，界面只负责展示。桌面挂件是一个单独的沙箱窗口，只能拿到用于显示的快照。

**b** 每条消息会为接收方的每一台设备单独封一次：X-Wing（ML-KEM-768 + X25519）协商出密钥，XChaCha20-Poly1305 加密，再由发送设备用 Ed25519 签名。明文先填充到固定档位，长度不会泄露内容。

**c** 结绳码一共 8 位：前 2 位是公开的门牌号，后 6 位是 CPace 口令，只存在于两台设备上。服务器即使作恶也只有一次猜测机会，猜错这个码就作废。握手完成后双方交换并钉住对方的身份密钥。

**d** 身份密钥签发设备名册，设备密钥签发预密钥。签名预密钥每天轮换，一次性预密钥用过即删。恢复码经 Argon2id 派生密钥后加密身份，服务器只保存一段打不开的数据。

| 中继知道 | 中继不知道 |
| --- | --- |
| 随机 ID、公钥、签过名的设备名册 | 名字、头像、关系、纪念日 |
| 哪两个 ID 系在一起 | 消息、心问、嘱托与回应的内容 |
| 密文的到达时间、接收设备、长度档位 | 提醒时间、提醒对象、是否完成 |

完整的威胁模型、线上格式与已知局限写在 [docs/protocol.md](docs/protocol.md)。

## 开始使用

念念需要一台中继。它是一个静态链接的 Go 程序，常驻内存约 10 MB，不需要 Docker。

```bash
# 域名已解析到这台 Ubuntu / Debian 服务器
scp release/nian-server-linux-amd64 deploy/install.sh you@server:~/
ssh you@server
mv nian-server-linux-amd64 nian-server && chmod +x nian-server install.sh
sudo ./install.sh --domain nian.example.com --email you@example.com
```

脚本会创建专用用户，安装带沙箱的 systemd 服务（`MemoryMax=64M`），申请并自动续期证书，配置 nginx（HSTS、CSP、限流、不记访问日志），最后做一次端到端检查。如果 443 端口上已经有 `ssl_preread` 的 SNI 分流，它只在映射表里追加一行；每一步改动都先过 `nginx -t`，失败自动回滚。重复运行即升级，`--uninstall` 卸载。

客户端从 [Releases](../../releases) 下载。第一次打开时填入中继地址即可；两个人用同一台中继。也可以在构建时用 `VITE_NIAN_SERVER` 预置地址。

| 平台 | 文件 |
| --- | --- |
| Android 7.0+ | `Nian-<version>.apk`，签名证书 SHA-256 `b1:98:86:b1:95:ba:cf:a5:c7:81:9d:13:af:8e:2f:16:e1:f0:26:ef:26:a8:0b:cd:23:f0:e7:d5:8b:ca:c2:f4` |
| Windows 10 / 11 | `Nian-Setup-<version>.exe`（安装版）、`Nian-Portable-<version>.exe`（便携版） |

Windows 安装包没有代码签名，SmartScreen 会提示未知发布者；请先对照 `SHA256SUMS.txt`。

## 开发

需要 Go 1.26+、Node 22+；构建 Android 还需要 JDK 21 和 Android SDK 36。

```bash
cd server && go test ./...
cd client && npm ci && npx vitest run

# 用真实中继跑端到端测试：两个人、三台设备，配对、消息、心问、灵犀、多设备、恢复
go build -o /tmp/nian-server ./server
NIAN_SERVER_BIN=/tmp/nian-server npx vitest run src/core/engine.e2e.test.ts

# 带演示数据的界面，不连接任何服务器
npm run dev
#   http://localhost:5199/?demo=1&tab=home         tab = home | remind | moments | us
#   http://localhost:5199/?demo=1&dock=panel#dock  dock = idle | panel | thought | reminder | resonance | tip
```

打包全部产物（中继、Windows 安装包与便携版、签名 APK、下载页）：

```bash
export NIAN_KEYSTORE=/path/to/release.jks NIAN_KEYSTORE_PASSWORD=... NIAN_KEY_ALIAS=nian
export VITE_NIAN_SERVER=https://nian.example.com   # 可选
scripts/release.sh
```

```
server/            Go 中继：认证、名册校验、预密钥、密文队列、WebSocket、CPace 信箱、恢复保险箱
client/src/core/   与界面无关的引擎（协议、配对、同步、调度、中文嘱托解析）及其测试
client/src/ui/     React 界面；Dock.tsx 是桌面挂件
client/electron/   Windows 外壳：app:// 源、挂件窗口、托盘、快捷键、DPAPI
client/android/    Capacitor 外壳与原生插件：Keystore、后台守候、开机自启、防截屏
deploy/install.sh  中继部署脚本
web/               下载页（纯静态，无第三方脚本）
docs/              协议文档与图
```

## 局限与计划

目前没有双棘轮，泄露后不能自愈；签名仍是经典的 Ed25519；心问答案的「封存」只是客户端约定。这些都写在协议文档里。接下来想做的：iOS 与 macOS、后量子棘轮、加密的图片与语音、可复现构建与代码签名。

安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。代码以 [MIT](LICENSE) 许可发布。
