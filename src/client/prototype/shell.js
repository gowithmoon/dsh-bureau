/* PROTOTYPE — 样稿外壳：DSH 宿主示意、方案切换条、内存中的模拟写入与共享工具。各方案只负责 Bureau 自己的界面与样式。 */
(function () {
  const M = window.BUREAU_MOCK
  const variants = {}
  const order = []
  const sections = ['conversation', 'room', 'employee', 'department', 'settings']
  const state = { variant: 'A', view: 'page', theme: 'light', section: 'room', mode: 'normal', session: 's-c1' }
  const variantState = {}
  const drafts = {}
  const scrollMemory = {}
  let app, toastEl, toastTimer, pendingMention

  // ---------- 小工具 ----------
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
  ESC[String.fromCharCode(39)] = '&#39;'
  ESC[String.fromCharCode(34)] = '&quot;'
  const esc = value => String(value == null ? '' : value).split('').map(c => ESC[c] || c).join('')
  const pad = n => String(n).padStart(2, '0')
  const parts = ms => { const d = new Date(ms + 8 * 3600000); return { m: d.getUTCMonth() + 1, d: d.getUTCDate(), hm: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) } }
  const time = ms => { const p = parts(ms), n = parts(M.now); if (p.m === n.m && p.d === n.d) return p.hm; if (p.m === n.m && p.d === n.d - 1) return '昨天 ' + p.hm; return p.m + '月' + p.d + '日' }
  const fullTime = ms => { const p = parts(ms); return p.m + '月' + p.d + '日 ' + p.hm }
  const timeTag = (ms, full) => `<time datetime='${new Date(ms).toISOString()}' title='${fullTime(ms)}'>${full ? fullTime(ms) : time(ms)}</time>`

  const ICONS = {
    bureau: [36, `<path d='M8 28h20M10 28V15l8-7 8 7v13M14 17v6m4-6v6m4-6v6'/>`],
    chat: [24, `<path d='M5 5.5h14v10H10.5L6.5 19v-3.5H5z'/>`],
    direct: [24, `<path d='M5 5.5h14v10H10.5L6.5 19v-3.5H5z'/><path d='M9 10.5h6'/>`],
    room: [24, `<circle cx='9' cy='8.5' r='3'/><path d='M3.5 19a5.5 5.5 0 0 1 11 0'/><path d='M15 5.8a3 3 0 0 1 0 5.4M17 14.2a5.2 5.2 0 0 1 3.5 4.8'/>`],
    person: [24, `<circle cx='12' cy='8' r='3.5'/><path d='M5 20a7 7 0 0 1 14 0'/>`],
    department: [24, `<rect x='4' y='4' width='7' height='7' rx='1.5'/><rect x='13' y='4' width='7' height='7' rx='1.5'/><rect x='4' y='13' width='7' height='7' rx='1.5'/><rect x='13' y='13' width='7' height='7' rx='1.5'/>`],
    settings: [24, `<path d='M4 7h9M17 7h3M4 17h3M11 17h9'/><circle cx='15' cy='7' r='2'/><circle cx='9' cy='17' r='2'/>`],
    coordinator: [24, `<path d='M12 3.5l2.3 4.7 5.2.8-3.8 3.6.9 5.1L12 15.3l-4.6 2.4.9-5.1-3.8-3.6 5.2-.8z'/>`],
    plus: [24, `<path d='M12 5v14M5 12h14'/>`],
    edit: [24, `<path d='M4.5 19.5h4l10-10-4-4-10 10z'/><path d='M13 7l4 4'/>`],
    trash: [24, `<path d='M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7'/>`],
    archive: [24, `<rect x='3.5' y='4.5' width='17' height='4.5' rx='1'/><path d='M5 9v10h14V9M10 13h4'/>`],
    restore: [24, `<path d='M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3.8h3.8'/>`],
    more: [24, `<circle cx='6' cy='12' r='1.3' fill='currentColor' stroke='none'/><circle cx='12' cy='12' r='1.3' fill='currentColor' stroke='none'/><circle cx='18' cy='12' r='1.3' fill='currentColor' stroke='none'/>`],
    'chevron-down': [24, `<path d='M6.5 9.5l5.5 5.5 5.5-5.5'/>`],
    'chevron-right': [24, `<path d='M9.5 6.5l5.5 5.5-5.5 5.5'/>`],
    'chevron-left': [24, `<path d='M14.5 6.5L9 12l5.5 5.5'/>`],
    check: [24, `<path d='M5 12.5l4.5 4.5L19 7.5'/>`],
    close: [24, `<path d='M6.5 6.5l11 11M17.5 6.5l-11 11'/>`],
    open: [24, `<path d='M13.5 5H19v5.5M19 5l-8 8M18 14v5H5V6h5'/>`],
    copy: [24, `<rect x='8.5' y='8.5' width='11' height='11' rx='2'/><path d='M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5'/>`],
    folder: [24, `<path d='M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2h7.2a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z'/>`],
    send: [24, `<path d='M12 19V5.5M6.5 11L12 5.5l5.5 5.5'/>`],
    report: [24, `<path d='M7 3.5h7l4 4v13H7z'/><path d='M14 3.5v4h4M10 12.5h5M10 16h5'/>`],
    alert: [24, `<path d='M12 4.5l8.5 15h-17z'/><path d='M12 10v4M12 16.8v.2'/>`],
    sun: [24, `<circle cx='12' cy='12' r='4'/><path d='M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4'/>`],
    moon: [24, `<path d='M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z'/>`],
    filter: [24, `<path d='M4.5 6h15M7.5 12h9M10.5 18h3'/>`],
    workspace: [24, `<path d='M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2h7.2a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z'/>`],
    reset: [24, `<path d='M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3.8h3.8'/>`]
  }
  const icon = (name, size = 16, label) => {
    const [box, body] = ICONS[name] || ICONS.more
    const a11y = label ? `role='img' aria-label='${esc(label)}'` : `aria-hidden='true'`
    return `<svg class='ico' width='${size}' height='${size}' viewBox='0 0 ${box} ${box}' fill='none' stroke='currentColor' stroke-width='${box === 36 ? 2.4 : 1.7}' stroke-linecap='round' stroke-linejoin='round' ${a11y}>${body}</svg>`
  }

  const STATUS = { pending: '待开始', running: '进行中', done: '已完成', blocked: '受阻', failed: '失败' }
  const STATUS_ICON = {
    pending: `<circle cx='12' cy='12' r='7' stroke-dasharray='2.6 2.4'/>`,
    running: `<circle cx='12' cy='12' r='7'/><path d='M12 5a7 7 0 0 1 0 14z' fill='currentColor' stroke='none'/>`,
    done: `<circle cx='12' cy='12' r='8.5' fill='currentColor' stroke='none'/><path class='ico-cut' d='M8.4 12.3l2.5 2.5 4.8-5'/>`,
    blocked: `<circle cx='12' cy='12' r='8.5' fill='currentColor' stroke='none'/><path class='ico-cut' d='M8.5 12h7'/>`,
    failed: `<circle cx='12' cy='12' r='8.5' fill='currentColor' stroke='none'/><path class='ico-cut' d='M9.4 9.4l5.2 5.2M14.6 9.4l-5.2 5.2'/>`
  }
  const statusIcon = (status, size = 14) => `<svg class='ico st-${status}' width='${size}' height='${size}' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' role='img' aria-label='${STATUS[status]}'>${STATUS_ICON[status]}</svg>`

  // 界面文案：取自 locale/zh.json 与 directory.zh.json 的现有词条，{room} 等占位由叫法替换
  const T = {
    unavailable: 'Bureau 尚未就绪。请重试；如果问题持续，请在插件管理中检查状态。',
    failed: 'Bureau 未能完成请求。', retry: '重试', loading: '正在加载…',
    noWorkspaces: '请先在 DSH 中添加工作区。', noConversations: '还没有对话。', newConversation: '新建对话', chooseWorkspace: '选择工作区',
    roomsEmpty: '还没有{room}。请在原生对话中让{coordinator}创建。', roomsActiveEmpty: '没有进行中的{room}。',
    archiveExplain: '归档后只读，不再唤醒任何会话，可随时恢复。', archiveReadOnly: '已归档，恢复后才能发言。',
    progressEmpty: '还没有{progress}。', messagesEmpty: '还没有消息。', noParticipants: '还没有参与者。',
    progressDirect: '{direct}会话不关联{room}。', progressUnrelated: '当前会话未关联{room}。', progressNoRooms: '当前会话没有未归档的{room}。',
    noEmployees: '暂无{employee}。', noDepartments: '暂无{department}。',
    skillsHelp: '仅作推荐，不会隐藏 DSH 全局技能。', mcpHelp: '空名单拒绝 MCP 调用。',
    deleteEmployee: '{name}将从所有{room}移出。历史消息保留并标为已删除，DSH 会话不会删除。',
    deleteDepartment: '相关{employee}会移除此{department}，不会删除任何人。',
    labelHelp: '从下一回合起生效，包括已有对话。', directHelp: '{employee}在{direct}中不能使用提问卡片。',
    session_unavailable: '消息已保存，但未能唤醒{target}：会话不可用。', wake_failed: '消息已保存，但未能唤醒{target}：投递失败。'
  }

  // ---------- 数据视图 ----------
  function context() {
    const empty = state.mode === 'empty'
    const data = empty ? { workspaces: [], departments: [], capabilities: M.capabilities, employees: [], conversations: [], rooms: [], messages: {} } : M
    const labels = Object.assign({}, M.defaultLabels, M.labels)
    const text = (key, vars) => (T[key] || key).replace(/[{](\w+)[}]/g, (all, name) => vars && name in vars ? vars[name] : name in labels ? labels[name] : all)
    const employee = id => data.employees.find(e => e.id === id)
    const department = id => data.departments.find(d => d.id === id)
    const ctx = {
      M, data, labels, state, failed: state.mode === 'error', T, text, esc, time, fullTime, timeTag, icon, statusIcon, STATUS, sections,
      vs: variantState[state.variant] || (variantState[state.variant] = {}),
      draft: roomId => drafts[roomId] || '',
      sectionName: key => key === 'room' || key === 'employee' || key === 'department' ? labels[key] : key === 'conversation' ? '对话' : '设置',
      employee, department,
      room: id => data.rooms.find(r => r.id === id),
      conversation: id => data.conversations.find(c => c.sessionId === id),
      participants: room => room.participantIds.map(employee).filter(Boolean),
      messagesOf: id => data.messages[id] || [],
      roomsOf: sessionId => data.rooms.filter(r => r.ownerSessionId === sessionId),
      roomsOfEmployee: id => data.rooms.filter(r => r.participantIds.includes(id)),
      departmentsOf: e => e.departmentIds.map(department).filter(Boolean),
      membersOf: id => data.employees.filter(e => e.departmentIds.includes(id)),
      workspaceName: path => (M.workspaces.find(w => w.path === path) || { name: path.split('/').pop() }).name,
      color: e => { const d = e && e.departmentIds && e.departmentIds.map(department).find(x => x && x.color); return d ? d.color : '' },
      phase: room => phase(room), currentStep: room => currentStep(room), stepCounts: room => stepCounts(room),
      author: m => m.senderName || (m.senderKind === 'coordinator' ? labels.coordinator : m.senderKind === 'user' ? '我' : m.senderKind === 'system' ? '系统' : labels.employee),
      sessionProgress: id => sessionProgress(id, data),
      wakeText: roomId => wakeText(roomId, data, labels)
    }
    ctx.avatar = (who, size) => avatar(ctx, who, size)
    ctx.senderAvatar = (m, size) => m.senderKind === 'employee' ? avatar(ctx, employee(m.senderEmployeeId) || { name: m.senderName, gone: m.senderDeleted }, size) : avatar(ctx, m.senderKind, size)
    return ctx
  }

  function avatar(ctx, who, size) {
    const style = size ? ` style='--size:${size}px'` : ''
    if (who === 'coordinator') return `<span class='avatar avatar-co'${style} aria-hidden='true'>${icon('coordinator', Math.round((size || 28) * 0.55))}</span>`
    if (who === 'user') return `<span class='avatar avatar-user'${style} aria-hidden='true'>我</span>`
    if (who === 'system') return `<span class='avatar avatar-system'${style} aria-hidden='true'>${icon('bureau', Math.round((size || 28) * 0.6))}</span>`
    const color = ctx.color(who)
    const css = (size ? `--size:${size}px;` : '') + (color ? `--c:${color};` : '')
    return `<span class='avatar${who.gone ? ' avatar-gone' : ''}'${css ? ` style='${css}'` : ''} aria-hidden='true'>${esc((who.name || '?').slice(0, 1))}</span>`
  }

  const stepsOf = room => (room.progress && room.progress.steps) || []
  function phase(room) {
    const steps = stepsOf(room)
    if (!steps.length) return 'idle'
    if (steps.some(s => s.status === 'blocked' || s.status === 'failed')) return 'attention'
    if (steps.every(s => s.status === 'done')) return 'done'
    if (steps.some(s => s.status === 'running' || s.status === 'done')) return 'running'
    return 'idle'
  }
  function currentStep(room) {
    const steps = stepsOf(room)
    return steps.find(s => s.status === 'blocked' || s.status === 'failed') || steps.find(s => s.status === 'running') || steps.find(s => s.status === 'pending') || steps[steps.length - 1]
  }
  function stepCounts(room) {
    const counts = { pending: 0, running: 0, done: 0, blocked: 0, failed: 0, total: 0 }
    for (const s of stepsOf(room)) { counts[s.status]++; counts.total++ }
    return counts
  }
  function sessionProgress(id, data) {
    const session = M.sessions.find(s => s.id === id) || {}
    const open = rooms => rooms.filter(r => r && !r.archived)
    if (data.conversations.some(c => c.sessionId === id)) return { kind: 'coordinator', rooms: open(data.rooms.filter(r => r.ownerSessionId === id)) }
    if (session.role === 'employee') return { kind: 'task', rooms: open([data.rooms.find(r => r.id === session.roomId)]) }
    if (session.role === 'direct') return { kind: 'direct', rooms: [] }
    return { kind: 'unrelated', rooms: [] }
  }
  function mentionTargets(roomId, data, labels) {
    const room = data.rooms.find(r => r.id === roomId)
    const people = room ? room.participantIds.map(id => data.employees.find(e => e.id === id)).filter(Boolean) : []
    return [{ id: 'coordinator', name: labels.coordinator, coordinator: true }].concat(people)
  }
  function mentioned(roomId, text, data, labels) {
    return mentionTargets(roomId, data, labels).filter(t => text.includes('@' + t.name))
  }
  function wakeText(roomId, data, labels) {
    const names = mentioned(roomId, drafts[roomId] || '', data, labels).map(t => t.name)
    return '发送后唤醒：' + (names.length ? names.join('、') : labels.coordinator)
  }

  // ---------- 模拟写入（只改内存） ----------
  const mock = {
    send(roomId, text) {
      const data = context().data, labels = context().labels
      const list = data.messages[roomId] || (data.messages[roomId] = [])
      const targets = mentioned(roomId, text, data, labels)
      list.push({ id: 'm' + Date.now(), seq: list.length + 100, createdAt: M.now, senderKind: 'user', kind: 'text', content: text, mentions: targets.map(t => t.id) })
      const room = data.rooms.find(r => r.id === roomId)
      if (room) room.lastMessageAt = M.now
      return targets.length ? targets.map(t => t.name).join('、') : labels.coordinator
    },
    createConversation(path) {
      const workspace = M.workspaces.find(w => w.path === path)
      const id = 's-new-' + Date.now()
      M.conversations.unshift({ kind: 'coordinator', sessionId: id, title: '', workspace, preset: 'default', createdAt: M.now, roomCount: 0 })
      M.sessions.unshift({ id, title: workspace.name + ' · 12月24日 16:20', group: '今天', role: 'coordinator' })
      return id
    },
    openDirect(employee, path) {
      let id = M.directSessions[employee.id]
      if (!id) {
        id = 's-d-' + employee.id
        M.directSessions[employee.id] = id
        M.sessions.unshift({ id, title: '与' + employee.name + '单聊', group: '今天', role: 'direct', name: employee.name, path })
      }
      return id
    },
    saveEmployee(input, id) {
      if (id) Object.assign(M.employees.find(e => e.id === id), input)
      else { id = 'e-' + Date.now(); M.employees.push(Object.assign({ id, disabled: false, persona: '', skills: [], mcp: [], departmentIds: [], title: '' }, input)) }
      return id
    },
    deleteEmployee(id) {
      M.employees.splice(M.employees.findIndex(e => e.id === id), 1)
      for (const room of M.rooms) room.participantIds = room.participantIds.filter(x => x !== id)
    },
    saveDepartment(input, id) {
      if (id) Object.assign(M.departments.find(d => d.id === id), input)
      else { id = 'd-' + Date.now(); M.departments.push(Object.assign({ id, builtin: false, order: M.departments.length, duty: '', color: '', defaultPersona: '', defaultSkills: [], defaultMcp: [] }, input)) }
      return id
    },
    copyDepartment(id) {
      const source = M.departments.find(d => d.id === id)
      return mock.saveDepartment(Object.assign({}, source, { id: undefined, builtin: false, name: source.name + ' 副本', order: M.departments.length }))
    },
    deleteDepartment(id) {
      M.departments.splice(M.departments.findIndex(d => d.id === id), 1)
      for (const e of M.employees) e.departmentIds = e.departmentIds.filter(x => x !== id)
    },
    applyDefaults(departmentId, employeeIds, fields) {
      const d = M.departments.find(x => x.id === departmentId)
      for (const e of M.employees.filter(x => employeeIds.includes(x.id))) {
        if (fields.includes('persona')) e.persona = d.defaultPersona
        if (fields.includes('skills')) e.skills = d.defaultSkills.slice()
        if (fields.includes('mcp')) e.mcp = d.defaultMcp.slice()
      }
    },
    setLabels(labels) { M.labels = labels }
  }

  // ---------- 宿主示意 ----------
  function roleLabel(ctx, s) {
    if (s.role === 'coordinator') return ctx.labels.coordinator
    return (s.role === 'direct' ? ctx.labels.direct : ctx.labels.employee) + ' · ' + s.name
  }
  function host(ctx, v) {
    const page = state.view === 'page'
    const groups = [...new Set(M.sessions.map(s => s.group))]
    const row = s => `<button type='button' class='host-session' data-act='host-session' data-id='${s.id}' aria-current='${!page && state.session === s.id}'><span>${esc(s.title)}</span>${s.role ? `<span class='host-role' title='${esc(roleLabel(ctx, s))}'>${icon(s.role === 'coordinator' ? 'coordinator' : s.role === 'direct' ? 'direct' : 'person', 14, roleLabel(ctx, s))}</span>` : ''}</button>`
    return `<div class='host'>
      <aside class='host-side' aria-label='DSH 侧栏（宿主示意）'>
        <div class='host-brand'>DSH<small>宿主示意</small></div>
        <button type='button' class='host-new' data-act='host-only'>${icon('plus')}新建会话</button>
        <nav class='host-panels' aria-label='面板'>
          <button type='button' data-act='host-chat' aria-current='${!page}'>${icon('chat', 18)}会话</button>
          <button type='button' data-act='host-bureau' aria-current='${page}'>${icon('bureau', 18)}Bureau</button>
        </nav>
        ${groups.map(g => `<div class='host-group'>${esc(g)}</div>` + M.sessions.filter(s => s.group === g).map(row).join('')).join('')}
      </aside>
      <div class='host-top'><b>DSH</b><button type='button' data-act='host-bureau' aria-current='${page}'>Bureau</button><button type='button' data-act='host-chat' aria-current='${!page}'>原生聊天</button></div>
      <main class='host-main'>${page ? `<section class='bureau v${state.variant}' data-section='${state.section}' aria-label='Bureau'>${v.render(ctx)}</section>` : chatView(ctx, v)}</main>
    </div>`
  }
  function chatView(ctx, v) {
    const s = M.sessions.find(x => x.id === state.session) || M.sessions[0]
    const conv = M.conversations.find(c => c.sessionId === s.id)
    const path = conv ? conv.workspace.path : s.roomId ? (M.rooms.find(r => r.id === s.roomId) || {}).workspacePath : s.path
    return `<div class='host-chat'>
      <div class='host-chat-main'>
        <header class='host-chat-head'><b>${esc(s.title)}</b>${path ? `<span>${esc(path)}</span>` : ''}</header>
        <div class='host-chat-log'>${transcript(ctx, s, conv)}</div>
        <div class='host-chat-compose'><span>给 DSH 发消息</span>${icon('send')}</div>
      </div>
      <aside class='host-right' aria-label='右栏（宿主示意）'>
        <div class='host-right-tabs' role='tablist'><button type='button' role='tab' aria-selected='false' data-act='host-only'>文件</button><button type='button' role='tab' aria-selected='true'>${esc('任务' + ctx.labels.progress)}</button></div>
        <div class='host-right-body v${state.variant}'>${v.progressTab(ctx, s.id)}</div>
      </aside>
    </div>`
  }
  function transcript(ctx, s, conv) {
    const L = ctx.labels
    const room = s.roomId && M.rooms.find(r => r.id === s.roomId)
    const script = conv && !M.rooms.some(r => r.ownerSessionId === s.id) ? [['assistant', '你好，我是' + L.coordinator + '。告诉我要做什么，我来建' + L.room + '、安排' + L.employee + '。']]
      : conv ? [['user', '把首页改版和结账性能问题分别建' + L.room + '推进，人选你来定。'], ['assistant', '已创建两个' + L.room + '：「首页改版 · 视觉与文案」由林舟、周衡、许言负责；「结账流程性能排查」由周衡、陈默、顾宁负责。' + L.progress + '会在右栏更新。']]
      : room ? [['assistant', '已读取' + L.room + '「' + room.title + '」的新消息，开始处理分配给我的步骤。']]
      : s.role === 'direct' ? [['user', '帮我看一下商品列表页为什么滚动会卡。'], ['assistant', '我先读列表组件的实现，再给你结论。']]
      : [['user', '登录失败后重试三次就锁定，帮我改成指数退避。'], ['assistant', '好的，我先看现在的重试实现。']]
    return script.map(([who, text]) => `<div class='host-msg host-msg-${who}'>${esc(text)}</div>`).join('')
  }

  function bar(v) {
    const seg = (act, value, label, current) => `<button type='button' data-act='${act}' data-value='${value}' aria-pressed='${current === value}'>${label}</button>`
    return `<div class='proto-bar' role='toolbar' aria-label='样稿切换（不属于设计）'>
      <button type='button' data-act='proto-prev' aria-label='上一个方案'>${icon('chevron-left')}</button>
      <span class='proto-name' aria-live='polite'><b>${state.variant}</b>${esc(v.name)}</span>
      <button type='button' data-act='proto-next' aria-label='下一个方案'>${icon('chevron-right')}</button>
      <span class='proto-group'>${seg('proto-view', 'page', '插件页', state.view)}${seg('proto-view', 'chat', '原生聊天', state.view)}</span>
      <span class='proto-group'>${seg('proto-mode', 'normal', '常规', state.mode)}${seg('proto-mode', 'empty', '空态', state.mode)}${seg('proto-mode', 'error', '出错', state.mode)}</span>
      <button type='button' data-act='proto-theme' aria-label='切换明暗主题'>${icon(state.theme === 'dark' ? 'sun' : 'moon')}</button>
      <span class='proto-tag'>样稿 · 示例数据</span>
    </div>`
  }

  // ---------- 渲染与事件 ----------
  function render() {
    const v = variants[state.variant]
    const ctx = context()
    document.body.toggleAttribute('data-ds-dark-theme', state.theme === 'dark')
    document.querySelectorAll('[data-scroll-key]').forEach(el => { scrollMemory[el.dataset.scrollKey] = el.scrollTop })
    const focused = document.activeElement && document.activeElement.id
    app.innerHTML = host(ctx, v) + bar(v)
    document.querySelectorAll('[data-scroll-key]').forEach(el => {
      const key = el.dataset.scrollKey
      el.scrollTop = key in scrollMemory ? scrollMemory[key] : el.hasAttribute('data-scroll-end') ? el.scrollHeight : 0
    })
    const target = (focused && document.getElementById(focused)) || document.querySelector('[data-autofocus]')
    if (target) target.focus({ preventScroll: true })
    if (v.mount) v.mount(app, ctx)
    try { history.replaceState(null, '', '?' + new URLSearchParams({ variant: state.variant, view: state.view, section: state.section, theme: state.theme, mode: state.mode, session: state.session })) } catch (error) { /* file:// 下可能不允许 */ }
  }
  function toast(message) {
    toastEl.textContent = message
    toastEl.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { toastEl.hidden = true }, 2600)
  }
  function cycle(step) {
    const index = order.indexOf(state.variant)
    state.variant = order[(index + step + order.length) % order.length]
  }
  function openRoom(id) {
    state.view = 'page'
    state.section = 'room'
    const v = variants[state.variant]
    const ctx = context()
    if (v.openRoom) v.openRoom(ctx, id)
    else ctx.vs.room = id
  }
  function openSession(id) {
    state.view = 'chat'
    state.session = id
  }

  const shared = {
    'proto-prev': () => cycle(-1),
    'proto-next': () => cycle(1),
    'proto-theme': () => { state.theme = state.theme === 'dark' ? 'light' : 'dark' },
    'proto-view': el => { state.view = el.dataset.value },
    'proto-mode': el => { state.mode = el.dataset.value },
    'host-bureau': () => { state.view = 'page' },
    'host-chat': () => { state.view = 'chat' },
    'host-session': el => openSession(el.dataset.id),
    'host-only': () => { toast('这是 DSH 宿主功能，样稿不演示。'); return false },
    'section': el => { state.section = el.dataset.value },
    'open-session': el => openSession(el.dataset.id),
    'open-room': el => openRoom(el.dataset.id),
    'retry': () => { state.mode = 'normal'; toast('已重新加载。') },
    'mention': el => {
      if (!pendingMention) return false
      const { roomId, start, caret } = pendingMention
      const box = document.querySelector(`[data-compose='${roomId}']`)
      const value = '@' + el.dataset.name + ' '
      box.value = box.value.slice(0, start) + value + box.value.slice(caret)
      drafts[roomId] = box.value
      pendingMention = undefined
      const list = document.querySelector(`[data-mention-for='${roomId}']`)
      if (list) list.hidden = true
      box.focus()
      box.setSelectionRange(start + value.length, start + value.length)
      updateWake(roomId)
      return false
    },
    'send': el => send(el.dataset.room)
  }
  function send(roomId) {
    const text = (drafts[roomId] || '').trim()
    if (!text) return false
    const woken = mock.send(roomId, text)
    drafts[roomId] = ''
    for (const key of Object.keys(scrollMemory)) if (key.includes(roomId)) delete scrollMemory[key]
    toast('已发送，正在唤醒' + woken + '。')
  }
  function updateWake(roomId) {
    const ctx = context()
    document.querySelectorAll(`[data-wake-for='${roomId}']`).forEach(el => { el.textContent = ctx.wakeText(roomId) })
  }
  function updateMentions(box) {
    const roomId = box.dataset.compose
    const list = document.querySelector(`[data-mention-for='${roomId}']`)
    if (!list) return
    const ctx = context()
    const text = box.value, caret = box.selectionStart
    const at = text.lastIndexOf('@', caret - 1)
    const query = at >= 0 ? text.slice(at + 1, caret) : ''
    const valid = at >= 0 && box.selectionStart === box.selectionEnd && (at === 0 || text[at - 1].trim() === '') && query.split('').every(c => c.trim() !== '' && c !== '@')
    const options = valid ? mentionTargets(roomId, ctx.data, ctx.labels).filter(t => t.name.toLowerCase().includes(query.toLowerCase())) : []
    pendingMention = options.length ? { roomId, start: at, caret } : undefined
    list.hidden = !options.length
    list.innerHTML = options.map(t => {
      const meta = t.coordinator ? '' : [t.title].concat(ctx.departmentsOf(t).map(d => d.name)).filter(Boolean).join(' · ')
      return `<button type='button' class='mention-option' data-act='mention' data-name='${esc(t.name)}'>${ctx.avatar(t.coordinator ? 'coordinator' : t, 22)}<b>@${esc(t.name)}</b><span>${esc(meta)}</span></button>`
    }).join('')
  }

  function onClick(event) {
    const el = event.target.closest('[data-act]')
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return
    const act = el.dataset.act
    const v = variants[state.variant]
    if (el.tagName === 'A') event.preventDefault()
    if (shared[act]) { if (shared[act](el) !== false) render(); return }
    if (v.onAction && v.onAction(act, el, context()) !== false) render()
  }
  function onInput(event) {
    const el = event.target
    // 失焦时 textarea 会补发 change；此时重建候选列表会替换掉正在点击的按钮，所以只响应 input
    if (el.matches('[data-compose]')) { if (event.type === 'input') { drafts[el.dataset.compose] = el.value; updateMentions(el); updateWake(el.dataset.compose) } return }
    const v = variants[state.variant]
    if (el.dataset.input && v.onInput && v.onInput(el.dataset.input, el, context(), event.type) === true) render()
  }
  function onKey(event) {
    const el = event.target
    const v = variants[state.variant]
    if (el.matches && el.matches('[data-compose]')) {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); if (send(el.dataset.compose) !== false) render(); return }
      if (event.key === 'Escape' && pendingMention) { event.preventDefault(); document.querySelector(`[data-mention-for='${el.dataset.compose}']`).hidden = true; pendingMention = undefined; return }
      if (event.key === 'ArrowDown' && pendingMention) { event.preventDefault(); const first = document.querySelector(`[data-mention-for='${el.dataset.compose}'] button`); if (first) first.focus(); return }
    }
    if (event.key === 'Escape') { if (v.onAction && v.onAction('escape', null, context()) !== false) render(); return }
    if (el.closest && el.closest('input, textarea, select, [contenteditable], [role=tablist], [data-keys]')) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { cycle(event.key === 'ArrowLeft' ? -1 : 1); render() }
  }
  function onSelect(event) {
    if (event.target.matches && event.target.matches('[data-compose]')) updateMentions(event.target)
  }

  function start() {
    const params = new URLSearchParams(location.search)
    const init = window.PROTO_INIT || {}
    const pick = (key, allowed) => { const value = init[key] || params.get(key); if (allowed.includes(value)) state[key] = value }
    pick('variant', order); pick('view', ['page', 'chat']); pick('theme', ['light', 'dark']); pick('section', sections); pick('mode', ['normal', 'empty', 'error'])
    const session = init.session || params.get('session')
    if (M.sessions.some(s => s.id === session)) state.session = session
    if (!init.theme && !params.get('theme') && matchMedia('(prefers-color-scheme: dark)').matches) state.theme = 'dark'
    app = document.createElement('div')
    toastEl = document.createElement('div')
    toastEl.className = 'proto-toast'
    toastEl.setAttribute('role', 'status')
    toastEl.hidden = true
    document.body.append(app, toastEl)
    document.addEventListener('click', onClick)
    document.addEventListener('input', onInput)
    document.addEventListener('change', onInput)
    document.addEventListener('keydown', onKey)
    document.addEventListener('keyup', onSelect)
    document.addEventListener('mouseup', onSelect)
    render()
  }

  window.Proto = { register(key, def) { variants[key] = def; order.push(key) }, start, render, toast, mock, esc, icon, statusIcon, context, openSession, openRoom, state }
})()
