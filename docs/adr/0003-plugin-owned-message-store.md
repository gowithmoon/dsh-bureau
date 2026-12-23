# 任务群消息存插件自有 SQLite，不写进 DSH 会话

任务群、进度卡与消息是插件自己的数据：小记录（成员、部门、任务群、绑定、读游标、叫法）存 `ctx.storageDomain`（默认 JSON 后端），消息存 `node:sqlite` 数据库，位于 `$DSH_HOME/data/bureau/`。不向 DSH 会话日志追加自定义事件，不复制会话正文。storageDomain 全量常驻内存、无索引，不适合持续增长的消息。

## Consequences

两个存储之间没有跨库事务：先写消息，再异步唤醒，唤醒失败不回滚消息、可重试。
