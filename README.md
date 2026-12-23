# Bureau

Bureau 是 DSH 的团队协作插件。当前可从左侧栏打开 Bureau，查看对话、项目组、员工、部门和设置五个占位栏目；尚未提供业务操作。

## 开发

目标环境：DSH `0.3.0-rc.4`、Node `v26.15.1`、pnpm `12.30.1`。只安装开发依赖，不安装另一份 DSH 或 React 运行时。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm test
pnpm build
```

构建同时生成 `dist/host.js` 和 `dist/client.js`。Host 通过 `ctx.*` 访问 DSH，Client 通过 DSH 的浏览器模块表使用 React。`src/host/bureau.ts` 是 Host 操作入口；`test/memory-capabilities.ts` 提供不启动 DSH 的能力替身。会话、工作区、技能和 MCP 目前只定义接口，存储只检查宿主是否提供领域存储能力。

## 隔离安装与热重组

只在新建的隔离 profile/数据目录操作，不要在日常 `web` profile 安装开发副本。从本仓库根目录构建后启动：

```sh
BUREAU_TEST_ROOT=$(mktemp -d)
env -u DSH_PROFILE -u DSH_PROFILE_DIR -u DSH_WEB_URL \
  DSH_HOME="$BUREAU_TEST_ROOT/home" DSH_AGENTS_HOME="$BUREAU_TEST_ROOT/agents" \
  dsh --profile bureau-dev --from-default-profile web --no-open --host 127.0.0.1 --port 0
```

1. 在本机打开该进程打印的登录地址（不要分享登录链接）。在「插件管理」添加本仓库根目录的**绝对路径**；DSH 会链接本地目录。若从另一台机器验收，使用 SSH 隧道，不要把监听地址改成公开接口。
2. 验证左侧有 Bureau 图标，点击后看到五个栏目；切换中英文与明暗主题，确认文案与主题一致、控制台无槽位错误。到插件管理检查名称、说明和图标。
3. 在已登录的同源页面请求 `./api/bureau/status` 应得 `200` 和 `{"ready":true}`；未登录访问应为 `401`。没有领域存储能力时返回 `503`。此路由仅用于页面就绪检查，不是公开业务接口。
4. 修改并运行 `pnpm build`，在**隔离实例**中对 `include:bureau` 执行 `plugin_manager` 的 `set_plugin`（`enabled: true`）。即使已启用，该动作也会触发重组；看 `application: applied` 后再检查页面或路由。不要用重复安装代替重组。
5. 停用或卸载，确认左侧图标和页面消失、路由不再返回 Bureau 的 JSON。结束测试时停止隔离实例，再清理此次 `mktemp` 创建的目录。
