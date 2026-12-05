# AGENTS.md -- 黄金矿工双人联机版

## 项目定位

基于 TypeScript + HTML5 Canvas + Node.js (`ws`) 构建的 Web 网页版「黄金矿工 · 双人联机」合作闯关小游戏，同时支持在线房间联机（权威服务端状态同步）与本地同屏双人。

## 目录结构

- `shared/`: 前后端共用的纯确定性游戏引擎、关卡生成器、常量与 WebSocket 协议类型。
  - `shared/types.ts`: 玩家、矿石、钩爪、商店、事件与 WS 消息契约。
  - `shared/constants.ts`: 画布尺寸、钩爪速度/重量曲线、过关目标金额曲线。
  - `shared/levels.ts`: 第 1-8 关手调布局与随机派对关卡事件生成。
  - `shared/engine.ts`: 纯状态机（双人合力拉重物、连锁炸药桶、商店、断线暂停恢复）。
- `server/`: Node.js HTTP 静态托管与 `/ws` 权威房间服务器。
  - `server/roomManager.ts`: 4 位房间码管理、60Hz 权威模拟 / 30Hz 广播、180 秒大厅保活与 30 秒局内断线重连。
  - `server/index.ts`: 单端口 HTTP + WS 服务入口，导出 `createAppServer`。
- `client/`: Vite + Canvas 2D 前端界面、音效与网络客户端。
  - `client/src/renderer.ts`: 矿场、角色、钩爪、矿石、粒子与飘字绘制。
  - `client/src/audio.ts`: Web Audio API 复古街机合成音效。
  - `client/src/net.ts`: WebSocket 自动重连客户端。
  - `client/src/app.ts`: 首页、大厅、联机/本地游戏、商店与结算 UI 控制。
- `tests/`: Vitest 单元测试与真实 WebSocket 联机集成测试。

## 工程边界与关键约束

1. **ESM `.js` 扩展名导入**: `package.json` 启用 `"type": "module"`，`shared/`、`server/` 与 `tests/` 内的相对导入统一使用 `.js` 扩展名，保证 Vite、Vitest、`tsx` 与 `tsc -p tsconfig.server.json` (`NodeNext`) 解析一致。
2. **权威逻辑唯一源**: 物理、碰撞、扣分与商店逻辑只写在 `shared/engine.ts`；线上模式仅在服务端执行 `stepGame`，本地同屏双人直接复用同一函数。

## 验证入口

- 类型检查: `npm run typecheck`
- 单元与联机集成测试: `npm test`
- 生产构建: `npm run build`
- 生产启动: `npm start` (默认监听 `PORT=3000`)
