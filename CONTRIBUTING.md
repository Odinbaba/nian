# 参与念念

界面与桌角位于 `client/src/ui` 和 `client/electron`，本机加密、配对与同步位于 `client/src/core`，中继位于 `server`。修改数据格式或协议前请先读[协议与威胁模型](docs/protocol.md)；原生构建环境见[平台手册](docs/platforms.md)。

## 本地验证

```bash
(cd server && go vet ./... && go test ./... && go build -o /tmp/nian-test-relay .)
(cd client && npm ci && npm run typecheck && NIAN_SERVER_BIN=/tmp/nian-test-relay npm test && npx vite build)
```

端到端测试使用回环地址和临时资料；不要将测试指向已部署的中继。界面修改请检查窄屏、大字号、键盘焦点和系统减弱动态效果设置。桌角修改需要系统鼠标验收；网页事件不能代替桌面命中测试。

## 提交问题与改动

普通缺陷请说明版本、安装方式、平台、预期行为和实际行为。桌角问题请补充系统缩放、屏幕排列、使用的是安装版还是便携版；不要附真实聊天、配对码、恢复码、数据库、签名文件或完整日志。

拉取请求请说明用户可见的变化、验证命令和未测环境。如果涉及旧资料或安装升级，请交代如何保留原数据。签名和部署由维护者处理，构建密钥与运营配置不放进仓库。安全问题请走[私下报告渠道](SECURITY.md)，不要开公开 Issue。
