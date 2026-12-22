# Error Hub 管理网页

按项目查看异常、筛选匿名事件和关联账号的事件、追踪版本回归和每日趋势。项目固定为 desktop、webclient、platform 和 mobile。仅管理员可按用户 ID 或部分姓名搜索，在详情中查看账号、次数、最后发生时间和事件当时的姓名。mobile 始终匿名。账号标识由客户端提供，仅用于排查异常，不能证明用户身份。

[服务端](https://github.com/linlay/error-hub-server) · [接口文档](https://github.com/linlay/error-hub-server/blob/main/plans/02-api.md) · [桌面预览](https://github.com/linlay/error-hub-server/blob/main/plans/preview.png) · [手机预览](https://github.com/linlay/error-hub-server/blob/main/plans/preview-mobile.png)

## 开发

使用 Node.js 22.12 或更高版本。将 `error-hub-server` 与 `error-hub-website` 克隆到同一父目录。在服务端目录运行 `go run ./cmd/error-hub`，然后在本仓库执行以下命令。

```sh
npm ci
npm run dev
```

Vite 将 API 请求代理到本机 8188 端口。首次登录和管理员设置见[服务端说明](https://github.com/linlay/error-hub-server#第一次使用)。

## 构建和测试

- `npm run build` 运行 TypeScript 检查并输出 `dist/`，可独立执行。
- 在相邻的 `error-hub-server` 目录中运行 `make check`，会构建嵌入网页的 Go 程序，并在临时数据库上运行浏览器回归测试。
- 已有最新的 `../error-hub-server/bin/error-hub` 时，可在本仓库执行 `npm test`。测试需要本机 Chrome 或 Playwright Chromium，可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定路径。
