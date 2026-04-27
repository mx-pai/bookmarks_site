# bookmarks_site

一个单仓库书签管理站点，采用 `Fastify + better-sqlite3 + React + Vite`。

当前代码结构已经适合直接作为 **一个新的 GitHub 仓库** 整体挂上去，推荐把本目录内容作为仓库根目录。

## 仓库结构

```text
.
├─ server/                 # Fastify API + SQLite
│  ├─ src/                 # 后端源码
│  ├─ data/                # 本地数据目录（seed.json 需要保留，db/favicons 不建议入库）
│  └─ .env.example         # 后端部署环境变量示例
├─ web/                    # React + Vite 前端
│  ├─ src/                 # 前端源码
│  └─ dist/                # 前端构建产物（不入库）
├─ .github/workflows/      # GitHub Actions
├─ Dockerfile              # 单服务部署镜像
├─ .dockerignore
├─ .gitignore
└─ DEPLOYMENT.md           # 部署方案与上线说明
```

## 运行方式

### 本地开发

```bash
cd server && npm ci && npm run dev
cd web && npm ci && npm run dev
```

默认开发形态：
- 前端运行在 Vite dev server
- `/api` 通过 `web/vite.config.ts` 代理到 `http://localhost:3000`

### 本地构建

```bash
cd web && npm ci && npm run build
cd server && npm ci && npm run build
```

### 生产启动

```bash
cd server && npm ci && npm run build && npm start
```

生产模式下由后端同时负责：
- `/api/*` API
- `/` 前端静态资源
- SPA fallback 到 `web/dist/index.html`

## 环境变量

当前后端支持以下部署变量：

- `HOST`：监听地址，默认 `0.0.0.0`
- `PORT`：监听端口，默认 `3000`
- `DATA_DIR`：SQLite 数据目录，未设置时默认 `server/data`
- `DATABASE_PATH`：数据库文件路径，优先级高于 `DATA_DIR`
- `SEED_PATH`：首启种子数据路径，默认 `server/data/seed.json`

示例见 `server/.env.example`。

## GitHub 新仓库初始化建议

推荐流程：

```bash
git init
git add .
git commit -m "chore: initialize bookmarks_site"
git branch -M main
git remote add origin git@github.com:mx-pai/<repo-name>.git
git push -u origin main
```

如果使用 HTTPS 推送，可改为：

```bash
git remote add origin https://github.com/mx-pai/<repo-name>.git
```

## 已准备好的 GitHub Actions

- `.github/workflows/ci.yml`
  - 对 `web/` 与 `server/` 分别执行 `npm ci` + `npm run build`
  - 适合作为最小 CI
- `.github/workflows/publish-image.yml`
  - 在 `main` 分支推送或手动触发时构建 Docker 镜像
  - 发布到 `ghcr.io/<owner>/<repo>`
  - 使用 GitHub 自带 `GITHUB_TOKEN`，不额外依赖镜像仓库密钥

## 推荐部署形态

首选 **单服务容器部署**，原因：

- 后端已经内建静态资源托管与 SPA fallback
- SQLite 需要持久化卷，单服务更简单
- 书签站规模适合单体部署，不需要前后端拆分带来的额外域名、CORS、回源配置

具体部署建议与替代方案见 `DEPLOYMENT.md`。

## 仍然缺少的最小外部条件

把项目真正挂到 GitHub 并上线，至少还需要：

1. 一个 GitHub 仓库创建权限，或可用的 GitHub 登录态 / PAT / SSH key
2. 一个实际运行平台：例如 Railway、Render、Fly.io、云服务器或其他容器平台
3. 对应平台的部署权限或密钥
4. 一个可持久化的目录 / volume 用来保存 SQLite 数据文件

## 建议的下一步

1. 先创建 GitHub 空仓库
2. 推送当前目录内容
3. 确认默认分支为 `main`
4. 让 GitHub Actions 先跑通 CI
5. 再选择部署平台，按 `DEPLOYMENT.md` 完成运行时上线
