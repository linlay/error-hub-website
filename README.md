# Telemetry 管理台

管理台提供项目概览、异常排查、版本与工具链分布、反馈处理和按日使用洞察。管理员可模拟灰度开关、发布签名版本通道、回滚配置和查看审计记录。只读成员只能访问分配给自己的项目。

[服务端](https://github.com/linlay/error-hub-server) · [接口文档](https://github.com/linlay/error-hub-server/blob/main/plans/02-api.md) · [使用洞察](https://github.com/linlay/error-hub-server/blob/main/plans/preview-usage.png) · [灰度模拟](https://github.com/linlay/error-hub-server/blob/main/plans/preview-rollout.png)

## 开发

使用 Node.js 22.12 或更高版本。将两个仓库分别放在 `telemetry/telemetry-server` 和 `telemetry/telemetry-website`。请配套使用升级后的服务端，旧版项目、账号及异常协议的差异见[升级提示](https://github.com/linlay/error-hub-server#第一次使用)。

在相邻的 `telemetry-server` 目录执行 `go run ./cmd/error-hub`，然后在本仓库运行以下命令。Vite 将 API 请求代理至本机 8188 端口。

```sh
npm ci
npm run dev
```

## 构建和验证

- 本仓库执行 `npm run build` 可独立完成类型检查并输出 `dist/`。
- 在相邻的 `telemetry-server` 目录执行 `make check` 可构建内嵌管理台的 Go 程序，并在独立的临时数据库上跑浏览器回归。
- 已构建 `../telemetry-server/bin/telemetry` 时，本仓库执行 `npm test`。测试会读取服务端仓库的 `projects.yml` 及 `contracts/v1/` 示例，使用本机 Chrome 或 Playwright Chromium。
