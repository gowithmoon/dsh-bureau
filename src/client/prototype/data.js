/* PROTOTYPE — Bureau 界面样稿的模拟数据。字段沿用 src/shared/*.ts；为方便，进度卡与唤醒告警直接挂在 room 上。不连接任何接口。 */
(function () {
  const NL = String.fromCharCode(10)
  const at = (day, time) => new Date('2026-12-' + day + 'T' + time + ':00+08:00').getTime()
  const lines = (...parts) => parts.join(NL)

  const defaultLabels = { coordinator: '秘书长', employee: '员工', department: '部门', room: '项目组', direct: '单聊', progress: '进度', report: '汇报' }
  const labelNames = { coordinator: '协调者', employee: '成员', department: '部门', room: '任务群', direct: '直聊', progress: '进度卡', report: '汇报' }

  const workspaces = [
    { path: '/home/litcu/workspace/codes/shop-web', name: 'shop-web' },
    { path: '/home/litcu/workspace/codes/dsh-bureau', name: 'dsh-bureau' },
    { path: '/home/litcu/notes/research', name: 'research' },
    { path: '/home/litcu/workspace/codes/infra-scripts', name: 'infra-scripts' }
  ]

  const department = (id, order, name, duty, color, extra) => Object.assign({ id, order, name, duty, color, builtin: true, defaultPersona: '', defaultSkills: [], defaultMcp: [] }, extra)
  const departments = [
    department('product', 0, '产品', '需求与路线规划', ''),
    department('engineering', 1, '研发', '架构与实现', '#3d6fd6', { defaultPersona: '你是务实的工程师：先读代码再动手，改完运行测试，说明改了什么。', defaultSkills: ['tdd', 'code-review'], defaultMcp: ['codegraph'] }),
    department('design', 2, '设计', '用户体验与界面设计', '#c2611f', { defaultPersona: '你关注信息层级与可用性，每次给出可以比较的方案。', defaultSkills: ['design-taste-frontend', 'prototype'] }),
    department('data', 3, '数据', '数据分析与指标', '#2f8f6b', { defaultSkills: ['research', 'office'] }),
    department('quality', 4, '质量', '测试与质量保障', '#8a6a12', { defaultSkills: ['tdd', 'diagnosing-bugs'] }),
    department('security', 5, '安全', '安全与风险管理', ''),
    department('content', 6, '内容与市场', '内容制作与市场传播', '#b03a64'),
    department('operations', 7, '运营与行政', '运营与行政支持', ''),
    department('research', 8, '研究', '调研与探索', '#4f7a8c', { defaultSkills: ['research'] }),
    department('growth', 9, '增长小组', '拉新与转化实验', '#5e7f2e', { builtin: false, defaultPersona: '你负责设计小步快跑的增长实验，先写假设和指标。' })
  ]

  const capabilities = { skills: ['code-review', 'codebase-design', 'design-taste-frontend', 'diagnosing-bugs', 'office', 'pr', 'prototype', 'research', 'tdd'], mcp: ['codegraph', 'github', 'playwright'], warnings: [] }

  const employee = (id, name, title, departmentIds, skills, mcp, persona, disabled) => ({ id, name, title, departmentIds, skills, mcp, persona: persona || '', disabled: !!disabled })
  const employees = [
    employee('e-lin', '林舟', '视觉设计师', ['design'], ['design-taste-frontend', 'prototype', 'research'], ['playwright', 'figma'], '你是视觉设计师，擅长首页与营销页。先给结论，再给依据。'),
    employee('e-zhou', '周衡', '前端工程师', ['engineering'], ['tdd', 'code-review', 'diagnosing-bugs', 'codebase-design', 'pr'], ['codegraph', 'github'], '你是前端工程师，熟悉 React 与性能优化。'),
    employee('e-chen', '陈默', '性能工程师', ['engineering', 'quality'], ['diagnosing-bugs', 'tdd'], ['codegraph'], '你专注排查慢请求和内存问题，结论要有数据。'),
    employee('e-gu', '顾宁', '测试工程师', ['quality'], ['tdd', 'code-review'], [], '你负责测试与回归，发现问题先给复现步骤。'),
    employee('e-xu', '许言', '文案', ['content'], ['research'], [], '你写简短、具体的中文文案，避免空话。'),
    employee('e-bai', '白露', '数据分析师', ['data'], ['research', 'office'], ['github'], '你做数据分析与周报。', true),
    employee('e-shen', '沈越', '', [], [], [], '')
  ]
  // 已有单聊的员工 → 原生会话 id；其余员工第一次打开单聊需要选工作区
  const directSessions = { 'e-zhou': 's-d-zhou' }

  const conversations = [
    { kind: 'coordinator', sessionId: 's-c1', title: '官网改版规划', workspace: workspaces[0], preset: 'default', createdAt: at(22, '10:14'), roomCount: 2 },
    { kind: 'coordinator', sessionId: 's-c2', title: 'Bureau 界面重做', workspace: workspaces[1], preset: 'default', createdAt: at(24, '09:30'), roomCount: 2 },
    { kind: 'coordinator', sessionId: 's-c3', title: '', workspace: workspaces[2], preset: 'default', createdAt: at(20, '16:05'), roomCount: 1 }
  ]

  const step = (title, status, detail) => detail ? { title, status, detail } : { title, status }
  const rooms = [
    { id: 'r-home', title: '首页改版 · 视觉与文案', workspacePath: workspaces[0].path, ownerSessionId: 's-c1', participantIds: ['e-lin', 'e-zhou', 'e-xu'], archived: false, createdAt: at(22, '10:20'), updatedAt: at(24, '15:42'), lastMessageAt: at(24, '15:42'),
      progress: { roomId: 'r-home', updatedAt: at(24, '15:40'), steps: [step('调研竞品首页', 'done'), step('出三版首屏草图', 'done', '草图在 design/home-v2/，建议用 A 版'), step('确定主标语', 'running', '许言给出两版，等用户确认'), step('实现桌面端首屏', 'pending'), step('移动端走查', 'pending')] } },
    { id: 'r-checkout', title: '结账流程性能排查', workspacePath: workspaces[0].path, ownerSessionId: 's-c1', participantIds: ['e-zhou', 'e-chen', 'e-gu'], archived: false, createdAt: at(23, '11:02'), updatedAt: at(24, '14:08'), lastMessageAt: at(24, '14:08'),
      progress: { roomId: 'r-checkout', updatedAt: at(24, '14:05'), steps: [step('复现慢请求', 'done', '提交订单接口 P95 2.8 秒，本地可复现'), step('补充压测脚本', 'failed', 'mock-inventory 服务未启动，脚本无法运行'), step('定位瓶颈', 'blocked', '需要生产环境只读日志，等用户提供访问方式'), step('修复并验证', 'pending'), step('回归测试', 'pending')] },
      wakeWarnings: [{ target: 'e-chen', code: 'session_unavailable' }] },
    { id: 'r-ui', title: 'Bureau 界面样稿', workspacePath: workspaces[1].path, ownerSessionId: 's-c2', participantIds: ['e-lin', 'e-zhou'], archived: false, createdAt: at(24, '09:35'), updatedAt: at(24, '16:02'), lastMessageAt: at(24, '16:02'),
      progress: { roomId: 'r-ui', updatedAt: at(24, '16:02'), steps: [step('盘点现有界面', 'done'), step('出三套样稿', 'running', '方案 A、B 已完成，C 进行中'), step('用户选定方案', 'pending')] } },
    { id: 'r-login', title: '登录失败重试改造', workspacePath: workspaces[0].path, ownerSessionId: 's-c1', participantIds: ['e-zhou', 'e-gu'], archived: false, createdAt: at(21, '14:00'), updatedAt: at(23, '18:20'), lastMessageAt: at(23, '18:20'),
      progress: { roomId: 'r-login', updatedAt: at(23, '18:20'), steps: [step('改为指数退避', 'done'), step('补充单元测试', 'done'), step('回归测试', 'done', '登录相关 42 个用例全部通过')] } },
    { id: 'r-docs', title: 'API 文档整理', workspacePath: workspaces[1].path, ownerSessionId: 's-c2', participantIds: [], archived: false, createdAt: at(24, '16:10'), updatedAt: at(24, '16:10'), progress: null },
    { id: 'r-weekly', title: 'Q3 数据周报', workspacePath: workspaces[2].path, ownerSessionId: 's-c3', participantIds: ['e-bai'], archived: true, createdAt: at(20, '16:20'), updatedAt: at(21, '18:40'), lastMessageAt: at(21, '18:30'),
      progress: { roomId: 'r-weekly', updatedAt: at(21, '18:30'), steps: [step('整理数据', 'done'), step('撰写周报', 'done', '周报在 reports/q3.md')] } }
  ]

  let seq = 0
  const message = (createdAt, senderKind, kind, content, extra) => Object.assign({ id: 'm' + (++seq), seq, createdAt, senderKind, kind, content, mentions: [] }, extra)
  const lin = { senderEmployeeId: 'e-lin', senderName: '林舟', senderTitle: '视觉设计师' }
  const zhou = { senderEmployeeId: 'e-zhou', senderName: '周衡', senderTitle: '前端工程师' }
  const chen = { senderEmployeeId: 'e-chen', senderName: '陈默', senderTitle: '性能工程师' }
  const gu = { senderEmployeeId: 'e-gu', senderName: '顾宁', senderTitle: '测试工程师' }
  const xu = { senderEmployeeId: 'e-xu', senderName: '许言', senderTitle: '文案' }
  const bai = { senderEmployeeId: 'e-bai', senderName: '白露', senderTitle: '数据分析师' }
  const mention = (...ids) => ({ mentions: ids })
  const messages = {
    'r-home': [
      message(at(22, '10:20'), 'system', 'system', '秘书长创建了项目组，参与者：林舟、周衡、许言。'),
      message(at(22, '10:21'), 'coordinator', 'text', lines('@林舟 先出三版首屏草图，重点是新品区和促销位的主次。', '@许言 同时准备两版主标语。'), mention('e-lin', 'e-xu')),
      message(at(22, '10:48'), 'employee', 'text', '收到。看了 5 个竞品首页，共同点是首屏只留一个主行动。草图今晚给。', lin),
      message(at(23, '21:15'), 'employee', 'report', lines('三版首屏草图在 design/home-v2/：', 'A 版主推新品，B 版主推会员，C 版是活动日版式。', '建议用 A，促销位放到第二屏。'), lin),
      message(at(24, '09:05'), 'user', 'text', '@林舟 A 版可以。促销位能再小一点吗？', mention('e-lin')),
      message(at(24, '09:40'), 'employee', 'text', '可以，促销位改成一行横条，已更新为 A2。', lin),
      message(at(24, '15:38'), 'employee', 'report', lines('两版主标语：', '「每天都有新到的」', '「把好东西放在手边」', '更推荐第一版，具体、好记。'), xu),
      message(at(24, '15:42'), 'coordinator', 'text', '@周衡 主标语确认后开始实现桌面端首屏，确认前可以先搭页面结构。', mention('e-zhou'))
    ],
    'r-checkout': [
      message(at(23, '11:02'), 'system', 'system', '秘书长创建了项目组，参与者：周衡、陈默、顾宁、赵一。'),
      message(at(23, '11:03'), 'coordinator', 'text', lines('@陈默 先复现慢请求，给出 P95。', '@顾宁 准备压测脚本。'), mention('e-chen', 'e-gu')),
      message(at(23, '12:10'), 'employee', 'text', '我之前在库存校验里加过缓存，可以先看 inventory/cache.ts。', { senderEmployeeId: 'e-zhao', senderName: '赵一', senderDeleted: true }),
      message(at(23, '16:30'), 'employee', 'report', lines('已复现：提交订单接口 P95 2.8 秒，本地数据也能复现。', '慢在库存校验这一步，具体原因要看生产日志。'), chen),
      message(at(23, '17:05'), 'employee', 'error', '运行压测脚本失败：依赖的 mock-inventory 服务未启动。', gu),
      message(at(24, '14:08'), 'coordinator', 'text', '定位瓶颈需要生产环境的只读日志。请提供访问方式，或告诉我可以用哪份脱敏日志。')
    ],
    'r-ui': [
      message(at(24, '09:35'), 'system', 'system', '秘书长创建了项目组，参与者：林舟、周衡。'),
      message(at(24, '09:36'), 'coordinator', 'text', '@林舟 @周衡 先盘点现有界面，再出三套结构不同的样稿。', mention('e-lin', 'e-zhou')),
      message(at(24, '11:20'), 'employee', 'report', '盘点完成：现有界面是原生控件直接堆叠，没有层级。问题最大的是项目组页。', lin),
      message(at(24, '16:02'), 'employee', 'text', '方案 A、B 已写完，C 进行中。', zhou)
    ],
    'r-login': [
      message(at(21, '14:00'), 'system', 'system', '秘书长创建了项目组，参与者：周衡、顾宁。'),
      message(at(23, '17:40'), 'employee', 'report', '重试改为指数退避，上限 5 次，已提交 PR。', zhou),
      message(at(23, '18:20'), 'employee', 'report', '回归测试通过：登录相关 42 个用例全部通过。', gu)
    ],
    'r-docs': [],
    'r-weekly': [
      message(at(20, '16:20'), 'system', 'system', '秘书长创建了项目组，参与者：白露。'),
      message(at(21, '17:50'), 'employee', 'report', 'Q3 周报已完成，放在 reports/q3.md。', bai),
      message(at(21, '18:30'), 'coordinator', 'text', '周报已确认，这个项目组可以归档了。')
    ]
  }

  // DSH 原生会话列表（宿主侧栏示意）；role 对应 Bureau 在侧栏行尾标注的角色
  const sessions = [
    { id: 's-c2', title: 'Bureau 界面重做', group: '今天', role: 'coordinator' },
    { id: 's-t-ui-lin', title: 'Bureau 界面样稿 · 林舟', group: '今天', role: 'employee', name: '林舟', roomId: 'r-ui' },
    { id: 's-d-zhou', title: '与周衡单聊', group: '今天', role: 'direct', name: '周衡' },
    { id: 's-c1', title: '官网改版规划', group: '本周', role: 'coordinator' },
    { id: 's-t-home-lin', title: '首页改版 · 林舟', group: '本周', role: 'employee', name: '林舟', roomId: 'r-home' },
    { id: 's-t-checkout-chen', title: '结账流程性能排查 · 陈默', group: '本周', role: 'employee', name: '陈默', roomId: 'r-checkout' },
    { id: 's-x1', title: '修复登录重试逻辑', group: '本周' },
    { id: 's-c3', title: 'research · 12月20日 16:05', group: '更早', role: 'coordinator' },
    { id: 's-x2', title: '阅读 rolldown 文档', group: '更早' }
  ]

  window.BUREAU_MOCK = { now: at(24, '16:20'), focusRoom: 'r-checkout', labels: {}, defaultLabels, labelNames, workspaces, departments, capabilities, employees, directSessions, conversations, rooms, messages, sessions }
})()
