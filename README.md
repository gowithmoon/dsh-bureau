# Bureau

Bureau 是 DSH 网页端的团队协作插件。从左侧栏打开 Bureau，在「对话」里选好已登记的工作区，再点「新建对话」，即可在 DSH 原生聊天中请秘书长建项目组、给员工派活。工作区选择会保留在当前浏览器。在「项目组」查看消息、汇报和进度；原生聊天右栏也可查看相关进度。在「员工」和「部门」维护团队，从「员工」打开单聊，在「设置」修改界面叫法。

项目组消息为纯文本；项目组可归档与恢复，不能删除或更换工作区。会话沿用 DSH 默认预设和已配置的模型，唤醒可能触发额外的模型请求。技能名单仅作推荐，MCP 调用限已分配的服务器，员工不能使用提问卡片。Bureau 本身不外联。

项目组消息保存在 `$DSH_HOME/data/bureau/messages.db`。员工、部门、项目组、进度、设置和会话绑定保存在 DSH 的 `bureau` 存储域（默认 JSON 后端为 `$DSH_HOME/storages/bureau/`）。原生聊天历史仍由 DSH 保存。停用插件会移除 Bureau 界面、停止唤醒，不会清除已保存的数据。

## 开发

目标环境：DSH `0.3.0-rc.4`、Node `v26.15.1`、pnpm `12.30.1`。只安装开发依赖；开发用 React 和 DOM 环境仅用于测试，发布的客户端仍使用 DSH 提供的 React。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm test
pnpm build
```

构建同时生成 `dist/host.js` 和 `dist/client.js`。Host 通过 `ctx.*` 访问 DSH，Client 通过 DSH 的浏览器模块表使用 React。`src/host/bureau.ts` 是 Host 操作入口；`test/memory-capabilities.ts` 提供不启动 DSH 的能力替身。

## 隔离安装与热重组

只在新建的隔离 profile/数据目录操作，不要在日常 `web` profile 安装开发副本。从本仓库根目录构建后启动：

```sh
BUREAU_TEST_ROOT=$(mktemp -d)
env -u DSH_PROFILE -u DSH_PROFILE_DIR -u DSH_WEB_URL \
  DSH_HOME="$BUREAU_TEST_ROOT/home" DSH_AGENTS_HOME="$BUREAU_TEST_ROOT/agents" \
  dsh --profile bureau-dev --from-default-profile web --no-open --host 127.0.0.1 --port 0
```

1. 在本机打开该进程打印的登录地址（不要分享登录链接）。在「插件管理」添加本仓库根目录的**绝对路径**；DSH 会链接本地目录。若从另一台机器验收，使用 SSH 隧道，不要把监听地址改成公开接口。
2. 在「插件管理」点开 Bureau 详情，分别切换中文与英文，确认名称、图标及说明可见；说明应包含从哪里开始、当前限制、模型使用和两处数据位置。此项无需启用插件。启用后验证左侧 Bureau 入口及五个栏目，切换中英文与明暗主题，确认文案与主题一致、控制台无槽位错误。
3. 在已登录的同源页面请求 `./api/bureau/status` 应得 `200` 和 `{"ready":true}`；未登录访问应为 `401`。没有领域存储能力时返回 `503`。此路由仅用于页面就绪检查，不是公开业务接口。
4. 修改并运行 `pnpm build`，在**隔离实例**中对 `include:bureau` 执行 `plugin_manager` 的 `set_plugin`（`enabled: true`）。即使已启用，该动作也会触发重组；看 `application: applied` 后再检查页面或路由。不要用重复安装代替重组。
5. 停用或卸载，确认左侧图标和页面消失、路由不再返回 Bureau 的 JSON。结束测试时停止隔离实例，再清理此次 `mktemp` 创建的目录。
