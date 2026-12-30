# ROADMAP.md -- 黄金矿工双人联机版

## 当前状态

- 阶段: 纯静态网页版（PeerJS WebRTC P2P 联机 + 本地同屏双人）已完成改造，并配置 GitHub Pages 自动构建发布工作流。

## 进行中

- 推送 `main` 并启用 GitHub Pages 获取永久静态地址。

## 待确认

- 无

## 最近完成

- 2026-12-30 20:53 新增纯静态 WebRTC P2P 联机方案（[client/src/p2p.ts](client/src/p2p.ts)）：房主浏览器内置权威状态机并通过 PeerJS DataConnection 与好友同步，支持 `?room=XXXX` 邀请链接与 GitHub Pages 子路径相对资源（`base: './'`），并将构建产物发布至 `gh-pages` 分支托管（仍保留 `?mode=ws` 兼容原后端模式）。
- 2026-12-05 19:12 修复 Render 部署失败（构建日志 `Exited with status 127`，原因为 `NODE_ENV=production` 下 `npm install` 跳过 `devDependencies` 导致找不到 `vite` / `tsc`）：将构建工具移入 `dependencies`、构建命令改为 `npm install --include=dev && npm run build`、`package-lock.json` 切换为官方 npm 源并声明 `engines.node`；待推送后在 Render 重新部署验证。
- 2026-12-05 15:49 完成开源脱敏与公开仓库初始化准备（清理测试昵称、本地环境备注与历史临时隧道域名，扩充 `.gitignore` 排除本地缓存与环境配置）。
- 2026-12-05 14:52 修复临时隧道过期守护逻辑，[scripts/tunnel.mjs](scripts/tunnel.mjs) 支持自动检测 `Unauthorized: Tunnel not found` 并重建新隧道。
- 2026-12-05 11:05 玩法二次强化上线（盗宝精灵偷后反方向先慢后快逃窜、8 关战役、水下秘境、宝藏狂欢节与最后 10 秒奖励翻倍 `x2`）。
- 2026-12-05 10:22 修复跨网房间「未找到房间」与体验调优（180 秒大厅保活、WS 心跳、`/api/info` 公网邀请链接、线段扫掠碰撞、慢速拉石、45 秒限时及矿工/机械爪重绘）。

## 最近验证

- 2026-12-05 14:52 公网穿透链路验证：`https://<random>.trycloudflare.com/` 返回 `HTTP/2 200`，`/api/health` 返回 `{"ok":true,...}`，`wss://<random>.trycloudflare.com/ws` 双人建房与加入实测通过。
- 2026-12-05 11:05 `npm run typecheck`、`npm test`（15/15）与 `npm run build` 均通过。
