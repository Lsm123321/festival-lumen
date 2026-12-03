# 节日藏光 · Lumen Birthday

一个带倒计时开幕、卡包收集、粒子生日体验、老虎机抽奖、御印保底和心愿审核的生日活动站点。

## 本地运行

要求 Node.js 24 或更新版本（使用内置 `node:sqlite`）。

```bash
LUMEN_ORIGIN=http://127.0.0.1:4196 \
LUMEN_PORT=4196 \
LUMEN_ADMIN_PASSWORD='请改成至少 12 位的管理员密码' \
node server.mjs
```

首次启动会在 `~/.lumen-birthday/birthday.sqlite` 创建数据库和管理员账号。也可以复制 `.env.example` 为 `.env` 后由运行环境加载。启动后访问 `http://127.0.0.1:4196/login`，管理员入口为 `/manage`。

## 服务器部署

`deploy/` 下提供了 Docker 运行方式和 Caddy 反向代理示例。生产环境把运行数据放在挂载目录中，不要提交到仓库：

```bash
docker network create lumen_net
docker run -d --name lumen-festival --restart unless-stopped \
  --network lumen_net \
  -p 127.0.0.1:4197:4196 \
  -e LUMEN_HOST=0.0.0.0 \
  -e LUMEN_PORT=4196 \
  -e LUMEN_ORIGIN=https://festival.example.com \
  -e LUMEN_DATA_DIR=/data \
  -v /root/lumen-festival/app:/app:ro \
  -v /root/lumen-festival/data:/data \
  -w /app node:24-alpine node server.mjs
```

把 `deploy/Caddyfile` 中的域名替换成实际域名，并让 Caddy 与 `lumen-festival` 同处 `lumen_net` 网络即可。

## 数据与隐私

- 账号密码只保存 scrypt 哈希，不保存明文。
- SQLite 数据库、会话、个人题赠、心愿和票根属于运行数据，已被 `.gitignore` 排除。
- 管理员重置会清除该来宾的卡牌、抽奖、票根和心愿记录，但保留账号、资料、抽奖额度和预设。
- 公开仓库只包含源码和公开素材，不包含任何生产数据库。

## 测试

```bash
npm --prefix smart_pro31 test
node --test tests/*.test.mjs
npm --prefix smart_pro31 run check
```
