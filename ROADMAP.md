# ROADMAP.md -- 黄金矿工双人联机版

## 当前状态

- 阶段: 8 关合作版（含盗宝精灵反方向慢起加速逃窜、水下秘境、宝藏狂欢节、地下赌场老虎机与最后 10 秒奖励翻倍）已完成开发测试并完成开源脱敏，可随时推送至公开 GitHub 仓库并接入 Render / Fly.io 云端托管。

## 进行中

- 暂无

## 待确认

- 推送 GitHub 后在 Render 绑定仓库启用免费云端永久网址。

## 最近完成

- 2026-12-05 19:12 修复 Render 部署失败（构建日志 `Exited with status 127`，原因为 `NODE_ENV=production` 下 `npm install` 跳过 `devDependencies` 导致找不到 `vite` / `tsc`）：将构建工具移入 `dependencies`、构建命令改为 `npm install --include=dev && npm run build`、`package-lock.json` 切换为官方 npm 源并声明 `engines.node`；待推送后在 Render 重新部署验证。
- 2026-12-05 15:49 完成开源脱敏与公开仓库初始化准备（清理测试昵称、本地环境备注与历史临时隧道域名，扩充 `.gitignore` 排除本地缓存与环境配置）。
- 2026-12-05 14:52 修复临时隧道过期守护逻辑，[scripts/tunnel.mjs](scripts/tunnel.mjs) 支持自动检测 `Unauthorized: Tunnel not found` 并重建新隧道。
- 2026-12-05 11:05 玩法二次强化上线（盗宝精灵偷后反方向先慢后快逃窜、8 关战役、水下秘境、宝藏狂欢节与最后 10 秒奖励翻倍 `x2`）。
- 2026-12-05 10:22 修复跨网房间「未找到房间」与体验调优（180 秒大厅保活、WS 心跳、`/api/info` 公网邀请链接、线段扫掠碰撞、慢速拉石、45 秒限时及矿工/机械爪重绘）。

## 最近验证

- 2026-12-05 14:52 公网穿透链路验证：`https://<random>.trycloudflare.com/` 返回 `HTTP/2 200`，`/api/health` 返回 `{"ok":true,...}`，`wss://<random>.trycloudflare.com/ws` 双人建房与加入实测通过。
- 2026-12-05 11:05 `npm run typecheck`、`npm test`（15/15）与 `npm run build` 均通过。
