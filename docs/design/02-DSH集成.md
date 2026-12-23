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

- 创建协调者与成员会话时保存当前默认预设与工作目录，显式调用 `workspace.attachSession` 归入工作区。在 `setup(agentCtx)` 挂载预设并注册提示词段、工具与 guard；恢复时以记录的预设重跑 `setup`，不重设 cwd。作用域注册随 Agent 释放。
- 成员会话禁用 `ask_user_question`（`tools.restrict` deny + guard）。
- 协调者首版不收窄基础工具（[ADR-0001](../adr/0001-follow-dsh-default-preset.md)）。

## 4. 推荐技能

首版按推荐处理。提示词列出推荐项，界面注明不隐藏全局技能、不提供隔离保证。不维护自有预设，不注册 `bureau_skill`；原生加载工具的 guard 只能作为补强。

## 5. MCP 隔离

在成员 Agent 作用域注册同步 guard，每次执行读取最新成员记录：

- 普通工具及按需加载器的真实服务器归属须明确且在名单内；归属不明或歧义时拒绝，不以工具名前缀猜测。
- `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` 的 `server` 参数不在名单 → 拒绝。
- 同时用 `tools.restrict` deny 已知的未分配服务器工具，减少模型看到它们。

`mcpManager.list()` 不提供可重挂载配置；不为回退方案自存凭据或复制配置。调用 guard 不等于隐藏工具目录。

## 6. Client 与 Host 通信

首版使用 DSH `webServer` 注册须登录的插件内部路由，Client 同源调用，变化通知使用 SSE。复用宿主监听器，不另开端口或提供公开 API。自定义严格 `@Remote` 因本机缺官方生成器未实测，不判为传输失败。

## 7. 依赖解析

链接安装的探针按包名导入 DSH 自带包失败。正式 Host 优先使用 `ctx.*`，不硬编码安装目录或另外安装一份 DSH 运行时包。

## 8. 安全

- 每个插件工具先确认调用者是插件登记的会话（按 sessionId 查绑定），再校验角色、任务群归属与参与关系；不信任模型传入的身份参数。
- 发送者由调用会话推断，任何参数不能指定发送者。
- 工作区必须在 `workspaceRegistry.list()` 中（[ADR-0002](../adr/0002-room-workspace-from-dsh-registry.md)）。
- 界面纯文本渲染，不用 innerHTML，不加载外部资源。
- 日志不写消息正文、人设与凭据。
- 依赖最少，禁止带网络、遥测或安装脚本的依赖。
