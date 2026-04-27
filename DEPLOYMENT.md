# 部署说明

## 结论

这个项目最适合 **单服务部署**，不建议一开始拆分前后端。

原因很直接：
- `server/src/index.ts` 已经同时托管 API、静态资源与 SPA fallback
- `web/` 构建产物天然给 `server/` 消费
- 数据层是 SQLite，本身更适合与服务进程放在同一运行单元，并挂一个持久化卷

## 推荐方案 A：单容器部署

适合：Railway、Render、Fly.io、自建云主机、任意支持 Docker 的平台。

### 运行时要求

- 暴露一个 HTTP 端口，默认 `3000`
- 挂载一个持久化目录保存 SQLite 数据
- 支持设置环境变量

### 推荐环境变量

```env
HOST=0.0.0.0
PORT=3000
DATA_DIR=/data
DATABASE_PATH=/data/bookmarks.db
SEED_PATH=/app/server/data/seed.json
```

### 推荐挂载

- 容器内挂载目录：`/data`
- 作用：持久化 `bookmarks.db` 及相关 WAL 文件

### Docker 镜像

仓库根目录已提供 `Dockerfile`，可直接用于：
- 本地构建镜像
- GitHub Actions 发布到 GHCR
- 部署平台直接从仓库构建

## 推荐方案 B：GitHub Actions + GHCR + 外部运行平台

这是当前最小可落地的 CI/CD 方案：

1. `ci.yml` 负责构建校验
2. `publish-image.yml` 负责把镜像发布到 `ghcr.io/<owner>/<repo>`
3. 部署平台从 GHCR 拉取镜像上线

优点：
- 不需要额外的镜像仓库密钥
- 只要 GitHub 仓库创建完成，就能先跑通 CI 与镜像发布
- 后续迁移平台成本低

注意：真正把应用跑起来，仍然需要目标部署平台权限。

## 备选方案 C：前后端拆分部署

只在以下场景考虑：
- 前端必须上 Vercel / Netlify / 静态 CDN
- 后端必须上独立容器平台
- 需要前端与 API 分域名治理

额外成本：
- 需要单独处理前端 API Base URL
- 需要确认 CORS 与 Cookie/缓存策略
- SQLite 仍然只能跟后端一起部署，前端拆出去并不能简化数据层

当前项目不建议优先采用该方案。

## GitHub Actions 建议分层

### 1. CI：`.github/workflows/ci.yml`

职责：
- 安装 `web/` 依赖并构建
- 安装 `server/` 依赖并构建
- 作为 push / PR 的基础质量门禁

### 2. CD：`.github/workflows/publish-image.yml`

职责：
- 在 `main` 分支推送后构建 Docker 镜像
- 自动推送到 GHCR
- 给后续部署平台消费

## 最小缺失项

如果要真正上线，还差这些外部条件：

### 连接 GitHub 并 push

至少需要其一：
- GitHub SSH 私钥已在当前环境可用
- GitHub PAT（至少具备 repo 写权限）
- 已登录的 GitHub CLI / 浏览器态

### 运行时部署

至少需要其一：
- Railway / Render / Fly.io 的项目创建权限
- 一台可 SSH 登录的云服务器
- 其他容器平台的部署凭证

### 可选但常见的补充项

- 自定义域名与 DNS 管理权限
- HTTPS 证书托管能力（多数平台会自动提供）
- 备份策略（建议定时备份 SQLite 数据目录）

## 上线前检查清单

- GitHub 仓库已创建
- `main` 分支已推送
- GitHub Actions 已启用
- CI 首次执行通过
- 如果使用 GHCR，仓库具备 package 写权限
- 部署平台已配置持久化卷
- 已设置 `DATA_DIR` / `DATABASE_PATH` / `SEED_PATH`
- 首次启动后能访问 `/api/health`
- 页面首页与 SPA 路由能正常打开
