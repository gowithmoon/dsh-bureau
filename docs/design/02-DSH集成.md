# 02 DSH 集成

核对对象：本机 DSH 0.3.0-rc.4（Node v26.15.1），安装目录 `~/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh/`，下文 `D/` 指其 `node_modules/@deepseek-ai/`，`SK/` 指 `D/dsh-agent-preset/skills/dsh-doc/`。

## 1. 硬约束

1. 不改 DSH 源码，不覆盖自带预设与插件行，只新增本插件 Host 行。
2. 不向会话日志追加自定义事件；插件数据自存（[ADR-0003](../adr/0003-plugin-owned-message-store.md)）。
3. Client 不 require DSH Client 包，React 取自浏览器模块表；不用整页 iframe；样式用 `--dsw-alias-*` 主题 token。
4. 不新开端口，不提供对外 API，不联网，不遥测，不自动更新。
5. 插件不提供文件与命令工具，不绕过 DSH 权限、审批与沙箱。
6. 不保存模型密钥与 MCP 凭据，不复制技能目录与 MCP 配置。

## 2. 已核实的能力

| 能力 | 用法 | 证据 |
| --- | --- | --- |
| 创建与恢复会话 | `ctx.agents.create({ meta: { cwd }, setup })`、`ctx.agents.resume({ resumeSessionId, setup })`；resume 不接受 meta | `D/dsh-agent/src/index.ts:67-196` |
| 驱动会话 | `agent.followup()` 唤醒；`inject()` 不唤醒；`cancel(cause, { keepInbox })`；`inbox.remove(id)` | `D/dsh-agent/src/runtime-types.ts` |
| 工具注册与限制 | `tools.register`、`tools.restrict({ allow, deny })`、同步 `tools.guard()` | `D/dsh-tools/src/contracts.ts:502-525` |
| 调用者身份 | `ToolExecutionInput.agent?` 可选；缺失时必须拒绝 | `contracts.ts:262` |
| 技能注册表 | `ctx.skills.list/get/registerProvider` | Service 目录 |
| 全量技能目录不可隐藏 | 作用域挂了 `tool-skill` 就会出现目录 | `D/dsh-tool-skill/README.zh.md` |
| MCP 工具名 | `mcp__<server>__<tool>`、加载器 `mcp__<server>__load_tools`；资源工具用 `server` 参数 | `D/dsh-mcp-client/README.zh.md`，`dsh-mcp-resources` |
| 按需加载的工具不受 restrict 影响 | 需用 guard 拦截 | `dsh-mcp-client/README.zh.md` |
| 工作区列表 | `ctx.workspaceRegistry.list()` | `D/dsh-workspace/README.zh.md:59-61` |
| 领域存储 | `storageDomain`，默认 JSON 后端（`~/.dsh/storages`），全量内存 | `D/dsh-base/cordis.patch.yml:196-204` |
| 数据目录 | `dshPath('data', 'bureau', ...)` | `D/dsh-home-paths/README.md:49-53` |
| `node:sqlite` | Node v26.15.1 可用 | 实测 |
| Client 槽位 | `sidebar.panellist`（左侧图标）、`main`（keyed 页面，已占用 key 仅 `conversation`）、`sidebar.right.pane.tab`（右侧页签，官方时间线插件即用此） | Slots 实测，`D/dsh-timeline` |
| 打开会话 | Client `uiWorkspace.openSession(target)`；切面板 `layout.selectPanel` | Client Service 目录 |
| 原生提问 | `userQuestions` / `ask_user_question` | Service 目录 |
| 版本约束 | `engines.dsh: ^0.3.0-rc.4`（必须带 prerelease） | `SK/references/dsh-version.md` |
| 安装 | `plugin_manager install_bundle` 本地目录（链接安装）；改动后 `set_plugin enabled:true` 重组 | `SK/references/host-plugin.md` |

## 3. 角色注入

- 协调者对话与成员会话都用默认预设，在 `setup(agentCtx)` 里注册提示词段、插件工具与 guard；这些注册随 Agent dispose 释放，插件另在自己的 effect 中保留 disposer。
- 成员会话禁用 `ask_user_question`（`tools.restrict` deny + guard）。
- 协调者首版不收窄基础工具（[ADR-0001](../adr/0001-follow-dsh-default-preset.md)）。

## 4. 技能隔离

主方案：在成员 Agent 作用域内让技能目录只包含被分配技能（例如作用域内注册过滤后的提供方，或其他阶段 0 找到的手段），并用 guard 拒绝加载未分配技能。

降级：若默认预设的全量目录无法在成员作用域过滤，技能分配降级为「推荐」：提示词告知成员应使用的技能，界面在技能分配处注明「仅为推荐，DSH 当前无法对单个成员隐藏技能」。不为此维护自有预设。

## 5. MCP 隔离

在成员 Agent 作用域注册同步 guard，每次执行读取最新成员记录：

- `mcp__<server>__*`（含 `load_tools`）的 server 不在名单 → 拒绝。
- `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` 的 `server` 参数不在名单 → 拒绝。
- 同时用 `tools.restrict` deny 已知的未分配服务器工具，减少模型看到它们。

回退：若 guard 有漏洞，改为在成员作用域按名单 `agentCtx.plugin(McpClient, config)` 挂载并隐藏全局 MCP 工具；前提是能从 `mcpManager.list()` 读到可挂载的配置，否则重新评估，禁止插件自存凭据。

## 6. Client 与 Host 通信

两种候选，阶段 0 定：

- DSH 原生 `@Remote` 方法（自带认证、流式、peer），Client 经 `ctx.remote` 调用。优先。
- `ctx.webServer.register('/bureau/api/*')`，`auth` 默认 required，Client 同源 fetch。

实时刷新首选流式通道；不可行则 2 秒轮询。

## 7. 依赖解析

Host 代码若需 import DSH 包（如 `defineDomain`、`McpClient`），本地链接安装能否解析到 DSH 自身的同一实例需阶段 0 验证；不行则只用 `ctx.*` 服务，DSH 包仅作 `peerDependencies` 与类型。

## 8. 安全

- 每个插件工具先确认调用者是插件登记的会话（按 sessionId 查绑定），再校验角色、任务群归属与参与关系；不信任模型传入的身份参数。
- 发送者由调用会话推断，任何参数不能指定发送者。
- 工作区必须在 `workspaceRegistry.list()` 中（[ADR-0002](../adr/0002-room-workspace-from-dsh-registry.md)）。
- 界面纯文本渲染，不用 innerHTML，不加载外部资源。
- 日志不写消息正文、人设与凭据。
- 依赖最少，禁止带网络、遥测或安装脚本的依赖。
