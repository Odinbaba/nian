# KNOT 协议 v1 · 技术白皮书

> 念念的端到端加密协议。目标：**两个人之间的每一念、每一条嘱托，只有两个人的设备能读懂**——服务器、网络、甚至未来的量子计算机都不行。

- [1. 威胁模型](#1-威胁模型)
- [2. 密码学原语](#2-密码学原语)
- [3. 身份与设备名册](#3-身份与设备名册)
- [4. 配对：结绳码 + CPace](#4-配对结绳码--cpace)
- [5. 预密钥与信封](#5-预密钥与信封)
- [6. 多设备](#6-多设备)
- [7. 同步模型与本地调度](#7-同步模型与本地调度)
- [8. 恢复码](#8-恢复码)
- [9. 本地存储](#9-本地存储)
- [10. 服务器能看到什么](#10-服务器能看到什么)
- [11. 已知局限](#11-已知局限)
- [12. 测试向量与验证](#12-测试向量与验证)

---

## 1. 威胁模型

| 对手 | 能力 | 念念的保证 |
| --- | --- | --- |
| 被动网络窃听者 | 截获全部流量 | TLS 之内还有端到端加密；内容、长度档位之外一无所获 |
| **恶意或被攻破的服务器** | 读写数据库、篡改/重放/丢弃消息、伪造 API 响应 | 读不到内容；无法冒充任一方或注入设备；篡改与重放被检测；丢弃只能造成「未送达」 |
| “先存储、后解密”的量子对手 | 现在录下流量，将来用量子计算机破解 | 消息机密性由 X-Wing（ML-KEM-768 + X25519）混合 KEM 保护 |
| 偷到旧设备的人 | 物理接触设备 | 本地数据由 OS 密钥库保护；可从其它设备一键移出该设备，其令牌与名册条目立即失效 |
| 猜结绳码的人 | 在线尝试配对 | 每个码只能被领取一次，猜错即作废；成功概率 10⁻⁶ / 次 |

不在保护范围内：已被植入恶意软件并完全控制的终端；双方本人主动泄露。

## 2. 密码学原语

全部使用经审计的 [noble](https://paulmillr.com/noble/) 系列纯 JS 实现，服务端使用 Go 标准库。

| 用途 | 原语 |
| --- | --- |
| 签名 | Ed25519 |
| 密钥封装 | **X-Wing**（`draft-connolly-cfrg-xwing-kem`）：ML-KEM-768 ⊕ X25519，SHA3 组合器 |
| PAKE | **CPace**（`draft-irtf-cfrg-cpace`）：ristretto255 + SHA-512 |
| AEAD | XChaCha20-Poly1305（192 位随机 nonce） |
| KDF | HKDF-SHA256；HMAC-SHA256 用于密钥确认 |
| 口令派生 | Argon2id（t=3, m=16 MiB） |
| 散列 | SHA-256 / SHA-512 |

所有签名与派生都带**域分隔标签**：`label || 0x00 || data`，标签见 `client/src/core/protocol.ts` 的 `CTX`，与 `server/verify.go` 一致。

## 3. 身份与设备名册

- 每个人有一把**身份密钥** IK（Ed25519）。`pid = base64url(SHA-256(IK)[0:16])`——身份是**自证明**的，服务器无法替换。
- 每台设备有一把**设备签名密钥** DSK（Ed25519）。`did = base64url(SHA-256(DSK)[0:16])`。
- **名册（roster）**是 IK 签名的设备清单：

```json
{ "v":1, "pid":"…", "ik":"…", "ver":1764600000000, "ts":…, "devices":[{ "id":"…", "dsk":"…", "at":… }] }
```

  `sig = Ed25519(IK, "nian/roster/v1" || 0x00 || body)`。`ver` 单调递增（取 `max(旧ver+1, 当前毫秒)`），旧版本被服务器与客户端同时拒绝，防回滚。

- 对方在配对时**钉住**你的 IK。此后任何名册都必须由这把 IK 签名，服务器无法向你的名册塞入设备。
- **同心码**：`SHA-256("nian/safety/v1" || 0x00 || sort(IK_A, IK_B))` 的前 8 字节，映射为 256 个汉字中的 8 个（64 位）。双方当面或通话比对，即可排除配对时的任何中间人（包括理论上的服务器作恶）。

## 4. 配对：结绳码 + CPace

```
结绳码 = 2 位门牌（公开，交给服务器路由） + 6 位密钥（只在两台设备上）
例：3748 2913  →  门牌 "37"，密钥 "482913"
```

1. A 调用 `POST /v1/pair/open` 得到门牌、`mailbox`（16 字节随机）和自己的能力令牌 `cap`。
2. B 输入码，`POST /v1/pair/join {nameplate}`。**门牌在被领取的瞬间即从服务器删除**——第二个人无法再尝试。
3. 双方运行 CPace：
   - `sid = mailbox`，`CI = "nian/pair/v1/<mode>/<nameplate>"`，`PRS = 6 位密钥`
   - `g = ristretto255.deriveToCurve(SHA-512(lv_cat(DSI, PRS, zpad, CI, sid)))`
   - 交换 `Y = y·g`，计算 `K = y·Y'`（拒绝单位元），`ISK = SHA-512(lv_cat(DSI_ISK, sid, K) || lv_cat(Ya,"A") || lv_cat(Yb,"B"))`
4. **密钥确认**：各发 `HMAC-SHA256(ISK, "nian/pair/confirm/<side>")`，不符则发送中止并关闭信箱——结绳码作废。
5. 由 ISK 派生两个方向的 AEAD 密钥，交换身份包（IK、签名名册、资料；邀请方附带 `bondId` 与一次性 `joinToken`）。
6. 双方屏幕显示由 ISK 派生的 4 个表情（SAS），可选核对。

CPace 让 6 位短码具备完整的安全性：离线暴力破解不可能，在线攻击者（包括服务器）每个码只有一次 10⁻⁶ 的机会。实现通过了 CFRG 草案 Appendix B.3 的全部测试向量（`cpace.test.ts`）。

## 5. 预密钥与信封

每台设备向服务器发布：

- 一把**签名预密钥** SPK（X-Wing），每 24 小时轮换，私钥保留 21 天后销毁；
- 一批**一次性预密钥** OTK（X-Wing，每批 50 把，低于 30 自动补充），**用后即焚**。

每把预密钥都由该设备 DSK 签名：`Ed25519(DSK, "nian/spk|otk/v1" || 0x00 || u32(id) || pub)`。**发送方只信任与对方名册（由钉住的 IK 签名）中 DSK 相符的预密钥**——服务器既不能替换预密钥，也不能伪造新设备。

**信封**（每条消息、每台接收设备各一份）：

```
header = "N1" | flags(otk?) | sender_did(16) | recipient_did(16) | kid(u32) | xwing_ct(1120) | nonce(24)
ss     = X-Wing.Encaps(recipient prekey)
key    = HKDF-SHA256(ikm=ss, salt=SHA-256(header), info="nian/msg/v1")
ct     = XChaCha20-Poly1305(key, nonce, pad(plaintext), aad=header)
sig    = Ed25519(sender DSK, "nian/env/v1" || 0x00 || header || ct)
envelope = header | ct | sig
```

- `pad()`：`u32 长度 || 明文 || 0…`，填充到 256 B, 512 B, 1 KiB … 64 KiB 档位，隐藏长度。
- 接收方先用名册中的发送方 DSK 验签，再解封装、解密；内层 JSON 的 `pid` 必须与名册所属人一致；内层 `id` 去重防重放；OTK 私钥在成功解密后立即删除（前向保密）。

## 6. 多设备

- **关联新设备**：旧设备生成 `link` 类型结绳码，新设备加入 CPace 信箱后发送自己的 DSK 公钥；旧设备在加密通道内交付 IK 私钥、关系列表与最近记录快照；新设备签发 `ver+1` 的名册并注册。全过程服务器只转发 CPace 密文。
- **扇出**：每条消息分别加密给对方的每台设备，以及自己的其它设备（用于同步）。
- **移出设备**：任意设备签发不含该设备的新名册。服务器立即删除该设备的令牌、预密钥与待收队列并断开其连接；对方客户端收到 `roster` 事件后重新拉取并按钉住的 IK 验证。

## 7. 同步模型与本地调度

所有内容是**记录（record）**：`{id, type, bond, by, at, ts, dev, del?, data}`，按 `(at, dev)` 做 LWW 合并。类型：`thought`（一念）、`reminder`（嘱托）、`event`（知道啦/稍后/完成）、`reaction`（回响）、`anniv`（纪念日）、`capsule`（时光信）、`wish`（心愿）、`answer`（心问的答案，id 为 `ans:{bond}:{day}:{pid}`，接收端只认 `by` 与 id 中 pid 一致的记录）、`profile`、`presence`、`bondmeta`。

权限在接收端校验：伴侣只能写自己创作的记录；`profile/presence` 只能由本人写；`bondmeta` 双方皆可写。

**嘱托在接收方设备上本地触发**——服务器不知道提醒内容，也不知道提醒时间。Android 使用系统精确闹钟预排 8 天内的提醒；桌面端在常驻进程中调度。离线期间错过的提醒在恢复后补发（最多回溯 6 小时）。

## 8. 恢复码

可选。生成 20 位随机码（32 字符表，100 位熵）：

```
lookup = SHA-256("nian/vault/lookup/v1" || 0x00 || code)
key    = Argon2id(code, salt="nian/vault/key/v1", t=3, m=16 MiB)
blob   = XChaCha20-Poly1305(key, {IK 私钥, 资料, 关系, 最近记录}, aad=lookup)
```

服务器只按 `lookup` 存取 `blob`。恢复时生成新的 DSK 并签发只含新设备的名册——旧设备被一并移出。

## 9. 本地存储

所有本地数据（密钥、记录、会话）以 XChaCha20-Poly1305 加密存于 IndexedDB，键名作为 AAD 防止槽位互换。数据密钥：

- Windows：Electron `safeStorage`（DPAPI，绑定当前 Windows 用户）
- Android：Android Keystore 中的 AES-256-GCM 包装密钥（有硬件则在硬件中）；禁用云备份与设备迁移；可开启 `FLAG_SECURE` 防截屏
- 浏览器：不可导出的 WebCrypto AES-GCM 密钥

## 10. 服务器能看到什么

| 服务器知道 | 服务器不知道 |
| --- | --- |
| 随机化的 pid / did、公钥、签名名册 | 名字、头像、关系、纪念日 |
| 谁和谁在同一个 bond 里（两个随机 id） | 任何消息、提醒、回响的内容 |
| 密文的到达时间、接收设备、填充后的长度档位 | 提醒时间、提醒对象、是否完成 |
| 结绳码的 2 位门牌 | 结绳码的 6 位密钥 |

服务器不记录访问日志（nginx `access_log off`），不记录来源 IP；密文最长保留 21 天，送达确认后立即删除（SQLite `secure_delete=ON`）。

## 11. 已知局限

- **没有双棘轮**：前向保密的粒度是「每条消息一把一次性预密钥」，OTK 耗尽时退化为「24 小时轮换的签名预密钥」（窗口 ≤ 21 天）；未提供泄露后自愈（PCS）。对两个人的低频消息场景，这是可靠性与安全性的折中。
- 认证（签名）是经典密码学 Ed25519；后量子保护针对机密性（与 Signal PQXDH、Apple PQ3 首版相同取舍）。
- 同 SNI 分流部署时，服务器看到的来源 IP 都是 `127.0.0.1`，因此限流按设备与全局维度而非 IP。
- 时光信的「到期才能拆」由客户端约定保证，不是时间锁密码学。
- Android 后台通知不含内容（服务进程拿不到密文），只提示「TA 念了你一下」。

## 12. 测试向量与验证

```bash
cd client && npx vitest run                     # CPace CFRG 向量、信封、名册、解析器
cd server && go test ./...                      # API、权限、名册回滚、伪造预密钥
NIAN_SERVER_BIN=../server/nian-server npx vitest run src/core/engine.e2e.test.ts   # 真服务端全流程
```
