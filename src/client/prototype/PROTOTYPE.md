# PROTOTYPE — Bureau 界面样稿（一次性，不合入 main）

问题：Bureau 插件界面只有原生控件堆叠，没有层级。三套结构不同的方案在同一份模拟数据上对比。

结论（2026-12-24，用户选定）：**全部栏目采用方案 A「标签工作台」**。B「侧栏索引」、C「进度看板」只作参考，不实现。

- 打开 `bureau-ui.prototype.html`（单文件），底部切换条或 ←/→ 切换方案；`?variant=A` 直达。
- 源文件：`tokens.css`（DSH rc.4 主题 token 副本）、`shell.*`（宿主示意与切换条）、`data.js`（模拟数据）、`variant-{a,b,c}.*`。
- 改动后运行 `node src/client/prototype/build.mjs` 重新生成单文件。

实现规格见 https://github.com/gowithmoon/dsh-bureau/issues/55 。
