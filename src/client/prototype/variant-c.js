/* PROTOTYPE — 方案 C「进度看板」：项目组按进度阶段分列，「需要处理」列加宽并写出原因；点卡片从右侧滑出大面板（消息日志 / 进度 / 信息）；员工按部门分列成花名册；部门用行内展开编辑。 */
(function () {
  const { esc, icon } = Proto
  const order = ['conversation', 'room', 'employee', 'department', 'settings']
  const labelKeys = ['coordinator', 'employee', 'department', 'room', 'direct', 'progress', 'report']
  const palette = ['#3d6fd6', '#c2611f', '#2f8f6b', '#8a6a12', '#b03a64', '#4f7a8c', '#5e7f2e', '#7a5bb5']
  const fieldNames = { persona: '人设', skills: '推荐技能', mcp: 'MCP 服务器' }
  const PHASES = [['attention', '需要处理'], ['running', '进行中'], ['idle', '未开始'], ['done', '已完成']]
  const setMember = (list, value, on) => on ? (list.includes(value) ? list : list.concat(value)) : list.filter(x => x !== value)
  const byOrder = (a, b) => a.order - b.order
  const convTitle = (ctx, c) => c.title || c.workspace.name + ' · ' + ctx.fullTime(c.createdAt)
  const empty = (name, text, action) => `<div class='c-empty'>${icon(name, 30)}<p>${esc(text)}</p>${action || ''}</div>`
  const dot = d => `<i class='c-dot' style='--c:${(d && d.color) || 'var(--dsw-alias-label-caption)'}'></i>`
  const meter = room => { const s = room.progress ? room.progress.steps : []; return s.length ? `<span class='c-meter' aria-hidden='true'>${s.map(x => `<i class='st-${x.status}'></i>`).join('')}</span>` : '' }

  function render(ctx) {
    const section = ctx.state.section, vs = ctx.vs, L = ctx.labels
    const tools = {
      room: `<button type='button' class='c-toggle' data-act='c-show-archived' aria-pressed='${!!vs.showArchived}'>${icon('archive', 15)}显示已归档</button>`,
      employee: `<button type='button' id='c-new-employee' class='c-btn c-btn-primary' data-act='c-new-employee'>${icon('plus', 15)}新建${esc(L.employee)}</button>`,
      department: `<button type='button' class='c-btn' data-act='c-restore-builtin'>${icon('restore', 15)}补回内置模板</button><button type='button' id='c-new-dept' class='c-btn c-btn-primary' data-act='c-new-dept'>${icon('plus', 15)}新建${esc(L.department)}</button>`,
      conversation: `<button type='button' id='c-new-conv' class='c-btn c-btn-primary' data-act='c-new-conv' aria-expanded='${!!vs.newConv}'>${icon('plus', 15)}新建对话</button>`,
      settings: ''
    }
    return `<div class='c'>
      <header class='c-head'>
        <h1>${icon('bureau', 20)}<span>Bureau</span></h1>
        <div class='c-seg' role='group' aria-label='Bureau 栏目'>${order.map(key => `<button type='button' data-act='section' data-value='${key}' aria-pressed='${section === key}'>${esc(ctx.sectionName(key))}</button>`).join('')}</div>
        <div class='c-head-tools'>${ctx.failed ? '' : tools[section]}</div>
      </header>
      <div class='c-body c-body-${section}' data-scroll-key='c-body-${section}'>${ctx.failed ? `<div class='c-alert' role='alert'>${icon('alert')}<span>${esc(ctx.T.unavailable)}</span><button type='button' class='c-btn c-btn-sm' data-act='retry'>${esc(ctx.T.retry)}</button></div>` : VIEWS[section](ctx)}</div>
      ${ctx.failed ? '' : panel(ctx)}
    </div>`
  }

  // ---------- 项目组看板 ----------
  function board(ctx) {
    const vs = ctx.vs, L = ctx.labels, rooms = ctx.data.rooms
    if (!rooms.length) return empty('room', ctx.text('roomsEmpty'))
    const cols = PHASES.map(([key, name]) => ({ key, name, rooms: rooms.filter(r => !r.archived && ctx.phase(r) === key) }))
    if (vs.showArchived) cols.push({ key: 'archived', name: '已归档', rooms: rooms.filter(r => r.archived) })
    if (!cols.some(c => c.key === vs.col)) vs.col = (cols.find(c => c.rooms.length) || cols[0]).key
    return `<div class='c-board-wrap'>
      <div class='c-colswitch' role='group' aria-label='切换列'>${cols.map(c => `<button type='button' data-act='c-col' data-value='${c.key}' aria-pressed='${vs.col === c.key}'>${c.name}<span>${c.rooms.length}</span></button>`).join('')}</div>
      <div class='c-board' style='--cols:${cols.map(c => c.key === 'attention' ? '1.55fr' : c.key === 'archived' ? '0.85fr' : '1fr').join(' ')}'>${cols.map(c => `<section class='c-col c-col-${c.key}' data-on='${vs.col === c.key}' aria-label='${c.name}'>
        <h2>${c.name}<span>${c.rooms.length}</span></h2>
        <div class='c-cards'>${c.rooms.map(r => card(ctx, r, c.key)).join('') || `<p class='c-col-empty'>${c.key === 'attention' ? '没有受阻或失败的步骤' : '暂无'}</p>`}</div>
      </section>`).join('')}</div>
    </div>`
  }
  function card(ctx, r, col) {
    const step = ctx.currentStep(r)
    const last = ctx.messagesOf(r.id).filter(m => m.kind !== 'system').slice(-1)[0]
    const people = ctx.participants(r)
    return `<button type='button' id='c-card-${r.id}' class='c-card' data-act='c-open' data-id='${r.id}' aria-current='${ctx.vs.room === r.id && !!ctx.vs.panel}'>
      <span class='c-card-top'><b>${esc(r.title)}</b>${ctx.timeTag(r.lastMessageAt || r.createdAt)}</span>
      ${meter(r)}
      ${step ? `<span class='c-card-step'>${ctx.statusIcon(step.status, 13)}<span>${esc(step.title)}</span></span>` : `<span class='c-card-step c-muted'>${esc(ctx.text('progressEmpty'))}</span>`}
      ${col === 'attention' && step && step.detail ? `<span class='c-card-why'>${esc(step.detail)}</span>` : ''}
      ${last ? `<span class='c-card-last'><b>${esc(ctx.author(last))}</b>${esc(last.content.split(String.fromCharCode(10))[0])}</span>` : ''}
      <span class='c-card-foot'><span class='c-stack'>${people.slice(0, 4).map(p => ctx.avatar(p, 20)).join('')}</span><span>${icon('folder', 13)}${esc(ctx.workspaceName(r.workspacePath))}</span></span>
    </button>`
  }

  // ---------- 右侧大面板 ----------
  function panel(ctx) {
    const p = ctx.vs.panel
    if (!p || p.section !== ctx.state.section) return ''
    const inner = p.kind === 'room' ? roomPanel(ctx, ctx.room(p.id)) : employeePanel(ctx, p.id)
    if (!inner) return ''
    return `<button type='button' class='c-scrim' data-act='c-close' aria-label='关闭' tabindex='-1'></button><aside class='c-panel' role='dialog' aria-modal='true' aria-labelledby='c-panel-title'>${inner}</aside>`
  }
  function highlight(text, names) {
    let html = esc(text)
    for (const name of names) html = html.split('@' + esc(name)).join(`<span class='c-mention'>@${esc(name)}</span>`)
    return html
  }
  function roomPanel(ctx, room) {
    if (!room) return ''
    const vs = ctx.vs, L = ctx.labels
    const conv = ctx.conversation(room.ownerSessionId)
    const view = vs.view || 'messages'
    const phase = room.archived ? '已归档' : (PHASES.find(([k]) => k === ctx.phase(room)) || [])[1]
    const title = vs.renaming
      ? `<div class='c-rename'><input id='c-rename-input' class='c-input' data-input='rename' value='${esc(vs.renameValue)}' maxlength='80' aria-label='标题' data-autofocus><button type='button' class='c-btn c-btn-sm c-btn-primary' data-act='c-rename-save'>保存</button><button type='button' class='c-btn c-btn-sm' data-act='c-rename-cancel'>取消</button></div>`
      : `<h2 id='c-panel-title'>${esc(room.title)}</h2>${room.archived ? '' : `<button type='button' id='c-rename' class='c-icon-btn' data-act='c-rename' aria-label='修改标题'>${icon('edit', 15)}</button>`}`
    const archive = room.archived ? `<button type='button' class='c-btn c-btn-sm' data-act='c-restore'>${icon('restore', 14)}恢复</button>`
      : vs.confirmArchive ? `<span class='c-ask' role='group' aria-label='确认归档'><span>${esc(ctx.T.archiveExplain)}</span><button type='button' class='c-btn c-btn-sm' data-act='c-archive-no' data-autofocus>取消</button><button type='button' class='c-btn c-btn-sm c-btn-danger' data-act='c-archive-yes'>确认归档</button></span>`
      : `<button type='button' id='c-archive' class='c-btn c-btn-sm c-btn-ghost' data-act='c-archive'>${icon('archive', 14)}归档</button>`
    const views = [['messages', '消息'], ['progress', L.progress], ['info', '参与者与信息']]
    const body = view === 'progress' ? progressView(ctx, room) : view === 'info' ? infoView(ctx, room) : logView(ctx, room)
    return `<header class='c-panel-head'>
        <div class='c-panel-title'>${title}<button type='button' id='c-close' class='c-icon-btn c-close' data-act='c-close' aria-label='关闭' ${vs.renaming || vs.confirmArchive ? '' : 'data-autofocus'}>${icon('close')}</button></div>
        <div class='c-panel-facts'><span class='c-phase c-phase-${room.archived ? 'archived' : ctx.phase(room)}'>${esc(phase)}</span><span title='${esc(room.workspacePath)}'>${icon('folder', 13)}${esc(ctx.workspaceName(room.workspacePath))}</span><button type='button' class='c-link' data-act='open-session' data-id='${room.ownerSessionId}'>${icon('coordinator', 13)}${esc(conv ? convTitle(ctx, conv) : '已不可用')}${icon('open', 12)}</button><span class='c-spacer'></span>${archive}</div>
        <div class='c-views' role='group' aria-label='视图'>${views.map(([k, n]) => `<button type='button' data-act='c-view' data-value='${k}' aria-pressed='${view === k}'>${esc(n)}</button>`).join('')}</div>
      </header>
      ${body}`
  }
  function logView(ctx, room) {
    const L = ctx.labels, list = ctx.messagesOf(room.id)
    const names = [L.coordinator].concat(ctx.data.employees.map(e => e.name))
    const today = ctx.fullTime(ctx.M.now).split(' ')[0], yesterday = ctx.fullTime(ctx.M.now - 86400000).split(' ')[0]
    let day = ''
    const rows = list.map(m => {
      const [d, hm] = ctx.fullTime(m.createdAt).split(' ')
      const sep = d === day ? '' : `<li class='c-log-day'>${d === today ? '今天' : d === yesterday ? '昨天' : d}</li>`
      day = d
      const kind = m.kind === 'report' ? `<span class='c-kind is-report'>${icon('report', 12)}${esc(L.report)}</span>` : m.kind === 'error' ? `<span class='c-kind is-error'>${icon('alert', 12)}出错</span>` : ''
      const who = m.kind === 'system' ? '<span class=c-muted>系统</span>' : `<b>${esc(ctx.author(m))}${m.senderDeleted ? '（已删除）' : ''}</b>${m.senderTitle && !m.senderDeleted ? `<span>${esc(m.senderTitle)}</span>` : m.senderKind === 'coordinator' ? '<span>协调</span>' : ''}${kind}`
      return sep + `<li class='c-log c-log-${m.kind} c-from-${m.senderKind}'><time datetime='${new Date(m.createdAt).toISOString()}'>${hm}</time><div class='c-log-who'>${who}</div><div class='c-log-text'>${highlight(m.content, names)}</div></li>`
    }).join('')
    const warnings = (room.wakeWarnings || []).map(w => `<div class='c-warn' role='alert'>${icon('alert', 14)}${esc(ctx.text(w.code, { target: (ctx.employee(w.target) || { name: L.coordinator }).name }))}</div>`).join('')
    const compose = room.archived ? `<div class='c-readonly'>${icon('archive', 14)}${esc(ctx.T.archiveReadOnly)}<button type='button' class='c-btn c-btn-sm' data-act='c-restore'>恢复</button></div>` : `<div class='c-compose'>
        <div class='c-mentions' data-mention-for='${room.id}' hidden></div>
        <textarea id='c-draft-${room.id}' data-compose='${room.id}' rows='2' maxlength='32000' aria-label='消息内容' placeholder='输入消息，@ 提及参与者；Ctrl+Enter 发送'>${esc(ctx.draft(room.id))}</textarea>
        <div class='c-compose-bar'><span data-wake-for='${room.id}'>${esc(ctx.wakeText(room.id))}</span><button type='button' class='c-btn c-btn-sm c-btn-primary' data-act='send' data-room='${room.id}'>发送</button></div>
      </div>`
    return `<ol class='c-logs' data-scroll-key='c-log-${room.id}' data-scroll-end aria-label='消息'>${rows || `<li class='c-log-empty'>${esc(ctx.T.messagesEmpty)}</li>`}</ol><div class='c-panel-foot'>${warnings}${compose}</div>`
  }
  function progressView(ctx, room) {
    const steps = room.progress ? room.progress.steps : []
    if (!steps.length) return `<div class='c-panel-body'>${empty('room', ctx.text('progressEmpty'))}</div>`
    const cur = ctx.currentStep(room)
    return `<div class='c-panel-body'><ol class='c-timeline'>${steps.map(s => `<li class='c-tl st-${s.status}${s === cur ? ' is-current' : ''}'>${ctx.statusIcon(s.status, 18)}<div><b>${esc(s.title)}</b><span class='c-tl-status'>${ctx.STATUS[s.status]}</span>${s.detail ? `<p>${esc(s.detail)}</p>` : ''}</div></li>`).join('')}</ol><p class='c-muted c-small'>${ctx.timeTag(room.progress.updatedAt, true)} 由${esc(ctx.labels.coordinator)}更新</p></div>`
  }
  function infoView(ctx, room) {
    const people = ctx.participants(room), L = ctx.labels
    return `<div class='c-panel-body'>
      <h3 class='c-sub'>参与者<span>${people.length + 1}</span></h3>
      <ul class='c-people'><li>${ctx.avatar('coordinator', 28)}<span><b>${esc(L.coordinator)}</b><small>所属对话的协调者</small></span></li>${people.map(p => `<li>${ctx.avatar(p, 28)}<span><b>${esc(p.name)}</b><small>${esc([p.title].concat(ctx.departmentsOf(p).map(d => d.name)).filter(Boolean).join(' · '))}</small></span></li>`).join('')}</ul>
      <h3 class='c-sub'>信息</h3>
      <dl class='c-facts'><dt>工作区</dt><dd class='c-mono'>${esc(room.workspacePath)}</dd><dt>创建于</dt><dd>${ctx.fullTime(room.createdAt)}</dd><dt>最近消息</dt><dd>${room.lastMessageAt ? ctx.fullTime(room.lastMessageAt) : '无'}</dd></dl>
    </div>`
  }

  // ---------- 员工花名册 ----------
  function roster(ctx) {
    const d = ctx.data, L = ctx.labels
    if (!d.employees.length) return empty('person', ctx.text('noEmployees'))
    const cols = d.departments.slice().sort(byOrder).map(x => ({ d: x, people: ctx.membersOf(x.id) })).filter(c => c.people.length)
    const none = d.employees.filter(e => !ctx.departmentsOf(e).length)
    if (none.length) cols.push({ d: null, people: none })
    const person = (e, key) => {
      const rooms = ctx.roomsOfEmployee(e.id).filter(r => !r.archived)
      return `<li class='c-person${e.disabled ? ' is-off' : ''}'>
        <div class='c-person-top'><button type='button' id='c-p-${key}-${e.id}' class='c-person-name' data-act='c-edit-employee' data-id='${e.id}'>${ctx.avatar(e, 28)}<span><b>${esc(e.name)}</b><small>${esc(e.title || '未设职位')}</small></span></button>
          <button type='button' class='c-switch' role='switch' aria-checked='${!e.disabled}' aria-label='启用${esc(e.name)}' data-act='c-toggle' data-id='${e.id}'><span></span></button></div>
        ${rooms.length ? `<ul class='c-person-rooms'>${rooms.map(r => { const s = ctx.currentStep(r); return `<li><button type='button' class='c-mini' data-act='open-room' data-id='${r.id}'>${s ? ctx.statusIcon(s.status, 12) : ''}<span>${esc(r.title)}</span></button></li>` }).join('')}</ul>` : `<p class='c-person-idle'>${e.disabled ? '已停用' : '空闲'}</p>`}
        <button type='button' id='c-direct-${key}-${e.id}' class='c-btn c-btn-sm c-direct' data-act='c-direct' data-id='${e.id}' ${e.disabled ? 'disabled' : ''}>${icon('direct', 14)}${esc(L.direct)}</button>
      </li>`
    }
    return `<div class='c-roster'>${cols.map(c => { const key = c.d ? c.d.id : 'none'; return `<section class='c-rcol' aria-label='${esc(c.d ? c.d.name : '未分配')}'><h2>${dot(c.d)}${esc(c.d ? c.d.name : '未分配')}<span>${c.people.length}</span></h2><ul>${c.people.map(e => person(e, key)).join('')}</ul></section>` }).join('')}</div>
      ${directPicker(ctx)}`
  }
  function directPicker(ctx) {
    const vs = ctx.vs, e = vs.directPick && ctx.employee(vs.directPick), L = ctx.labels
    if (!e) return ''
    const list = ctx.data.workspaces
    return `<div class='c-sheet' role='dialog' aria-label='与${esc(e.name)}${esc(L.direct)}'><b>第一次与${esc(e.name)}${esc(L.direct)}，选择工作区</b>${list.length ? `<div class='c-pills'>${list.map((w, i) => `<label class='c-pill'><input type='radio' name='c-direct-ws' data-input='direct-ws' value='${esc(w.path)}' ${vs.directPath === w.path ? 'checked' : ''} ${i === 0 ? 'data-autofocus' : ''}>${icon('folder', 13)}${esc(w.name)}</label>`).join('')}</div>` : `<span class='c-muted'>${esc(ctx.T.noWorkspaces)}</span>`}<span class='c-spacer'></span><button type='button' class='c-btn c-btn-sm' data-act='c-direct-cancel'>取消</button><button type='button' class='c-btn c-btn-sm c-btn-primary' data-act='c-direct-open' ${vs.directPath ? '' : 'disabled'}>打开${esc(L.direct)}</button></div>`
  }
  function chips(kind, values, all, label) {
    const known = new Set(all)
    const options = [...new Set(all.concat(values))]
    if (!options.length) return `<p class='c-muted c-small'>无可选项。</p>`
    return `<div class='c-chips'>${options.map(v => { const gone = !known.has(v); return `<label class='c-chip${gone ? ' is-gone' : ''}'><input type='checkbox' data-input='${kind}' value='${esc(v)}' ${values.includes(v) ? 'checked' : ''} ${gone && !values.includes(v) ? 'disabled' : ''}>${label ? label(v) : esc(v)}${gone ? '<small>已不可用</small>' : ''}</label>` }).join('')}</div>`
  }
  function employeePanel(ctx, id) {
    const vs = ctx.vs, f = vs.form, L = ctx.labels, caps = ctx.data.capabilities
    const e = id && ctx.employee(id)
    const depts = ctx.data.departments.slice().sort(byOrder)
    const del = vs.confirm ? `<span class='c-ask' role='group' aria-label='确认删除'><span>${esc(ctx.text('deleteEmployee', { name: e.name }))}</span><button type='button' class='c-btn c-btn-sm' data-act='c-delete-no' data-autofocus>取消</button><button type='button' class='c-btn c-btn-sm c-btn-danger' data-act='c-delete-yes'>删除</button></span>`
      : e ? `<button type='button' id='c-delete' class='c-btn c-btn-sm c-btn-ghost c-danger' data-act='c-delete' >${icon('trash', 14)}删除</button>` : ''
    return `<header class='c-panel-head'><div class='c-panel-title'><h2 id='c-panel-title'>${esc(e ? '编辑' + L.employee + '：' + e.name : '新建' + L.employee)}</h2><button type='button' class='c-icon-btn c-close' data-act='c-close' aria-label='关闭'>${icon('close')}</button></div></header>
      <div class='c-panel-body c-form'>
        <div class='c-form-row'><label class='c-field'><span>名称</span><input id='c-f-name' class='c-input' data-input='f-name' value='${esc(f.name)}' maxlength='40' aria-invalid='${!!vs.formError}' data-autofocus>${vs.formError ? `<em class='c-error'>${esc(vs.formError)}</em>` : ''}</label>
          <label class='c-field'><span>职位</span><input id='c-f-title' class='c-input' data-input='f-title' value='${esc(f.title)}'></label></div>
        ${e ? '' : `<label class='c-field'><span>从${esc(L.department)}模板预填</span><select id='c-f-template' class='c-input' data-input='f-template'><option value=''>不使用模板</option>${depts.map(d => `<option value='${d.id}' ${f.template === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>`}
        <label class='c-field'><span>人设</span><textarea id='c-f-persona' class='c-input' rows='5' data-input='f-persona'>${esc(f.persona)}</textarea></label>
        <fieldset class='c-field'><legend>所属${esc(L.department)}</legend>${chips('f-dept', f.departmentIds, depts.map(d => d.id), v => { const d = ctx.department(v); return d ? dot(d) + esc(d.name) : esc(v) })}</fieldset>
        <fieldset class='c-field'><legend>推荐技能</legend>${chips('f-skill', f.skills, caps.skills)}<small>${esc(ctx.T.skillsHelp)}</small></fieldset>
        <fieldset class='c-field'><legend>允许的 MCP 服务器</legend>${chips('f-mcp', f.mcp, caps.mcp)}<small>${esc(ctx.T.mcpHelp)}</small></fieldset>
      </div>
      <footer class='c-panel-foot c-panel-actions'>${del}<span class='c-spacer'></span>${vs.confirm ? '' : `<button type='button' class='c-btn' data-act='c-close'>取消</button><button type='button' class='c-btn c-btn-primary' data-act='c-save-employee'>保存</button>`}</footer>`
  }

  // ---------- 部门 ----------
  function departments(ctx) {
    const vs = ctx.vs, d = ctx.data, L = ctx.labels
    const list = d.departments.slice().sort(byOrder)
    const rows = (vs.deptOpen === 'new' ? [null] : []).concat(list).map(x => {
      const id = x ? x.id : 'new', open = vs.deptOpen === id
      const head = x ? `${dot(x)}<b>${esc(x.name)}</b><span class='c-muted'>${esc(x.duty || '未填写职掌')}</span><span class='c-dept-meta'>${ctx.membersOf(x.id).length} 人</span><span class='c-dept-meta'>${x.builtin ? '内置' : '自建'}</span>` : `${icon('plus', 14)}<b>新建${esc(L.department)}</b>`
      return `<li class='c-dept${open ? ' is-open' : ''}'><button type='button' id='c-dept-${id}' class='c-dept-head' data-act='c-dept' data-id='${id}' aria-expanded='${open}'>${head}${icon(open ? 'chevron-down' : 'chevron-right', 15)}</button>${open ? deptBody(ctx, x) : ''}</li>`
    }).join('')
    return list.length || vs.deptOpen === 'new' ? `<ul class='c-depts'>${rows}</ul>` : empty('department', ctx.text('noDepartments'))
  }
  function deptBody(ctx, x) {
    const vs = ctx.vs, f = vs.form, caps = ctx.data.capabilities, L = ctx.labels
    if (x && vs.apply) {
      const a = vs.apply
      if (a.step === 2) return `<div class='c-dept-body'><p>将 ${esc(ctx.data.employees.filter(e => a.employees.includes(e.id)).map(e => e.name).join('、'))} 的「${a.fields.map(k => fieldNames[k]).join('、')}」整体替换为「${esc(x.name)}」的默认值？</p><div class='c-row-actions'><span class='c-spacer'></span><button type='button' class='c-btn c-btn-sm' data-act='c-apply-back' data-autofocus>返回</button><button type='button' class='c-btn c-btn-sm c-btn-primary' data-act='c-apply-yes'>确认替换</button></div></div>`
      return `<div class='c-dept-body'><fieldset class='c-field'><legend>应用到${esc(L.employee)}</legend>${chips('apply-emp', a.employees, ctx.data.employees.map(e => e.id), v => { const e = ctx.employee(v); return ctx.avatar(e, 18) + esc(e.name) })}</fieldset><fieldset class='c-field'><legend>替换字段</legend>${chips('apply-field', a.fields, ['persona', 'skills', 'mcp'], v => fieldNames[v])}</fieldset><div class='c-row-actions'><span class='c-spacer'></span><button type='button' class='c-btn c-btn-sm' data-act='c-apply-cancel'>取消</button><button type='button' class='c-btn c-btn-sm c-btn-primary' data-act='c-apply-next' ${a.employees.length && a.fields.length ? '' : 'disabled'}>下一步</button></div></div>`
    }
    const colors = [''].concat(palette).map(c => `<label class='c-color' title='${c || '无颜色'}'><input type='radio' name='c-d-color' data-input='d-color' value='${c}' ${f.color === c ? 'checked' : ''}><span class='${c ? '' : 'is-none'}' style='--c:${c || 'transparent'}'></span><span class='sr-only'>${c || '无颜色'}</span></label>`).join('')
    const tools = x ? (vs.confirm ? `<span class='c-ask' role='group' aria-label='确认删除'><span>${esc(ctx.text('deleteDepartment'))}</span><button type='button' class='c-btn c-btn-sm' data-act='c-delete-no' data-autofocus>取消</button><button type='button' class='c-btn c-btn-sm c-btn-danger' data-act='c-dept-delete-yes'>删除</button></span>`
      : `<button type='button' class='c-btn c-btn-sm c-btn-ghost' data-act='c-dept-copy'>${icon('copy', 14)}复制</button><button type='button' class='c-btn c-btn-sm c-btn-ghost' data-act='c-apply'>${icon('person', 14)}应用默认值…</button><button type='button' id='c-delete' class='c-btn c-btn-sm c-btn-ghost c-danger' data-act='c-delete'>${icon('trash', 14)}删除</button>`) : ''
    return `<div class='c-dept-body c-form'>
      <div class='c-form-row'><label class='c-field'><span>名称</span><input id='c-d-name' class='c-input' data-input='d-name' value='${esc(f.name)}' maxlength='40' aria-invalid='${!!vs.formError}' data-autofocus>${vs.formError ? `<em class='c-error'>${esc(vs.formError)}</em>` : ''}</label><label class='c-field'><span>职掌</span><input id='c-d-duty' class='c-input' data-input='d-duty' value='${esc(f.duty)}'></label></div>
      <label class='c-field'><span>默认人设</span><textarea id='c-d-persona' class='c-input' rows='3' data-input='d-persona'>${esc(f.defaultPersona)}</textarea></label>
      <div class='c-form-row'><fieldset class='c-field'><legend>默认推荐技能</legend>${chips('d-skill', f.defaultSkills, caps.skills)}</fieldset><fieldset class='c-field'><legend>默认 MCP 服务器</legend>${chips('d-mcp', f.defaultMcp, caps.mcp)}</fieldset></div>
      <div class='c-form-row c-form-row-tight'><fieldset class='c-field'><legend>颜色</legend><div class='c-colors'>${colors}</div></fieldset><label class='c-field c-field-short'><span>排序</span><input id='c-d-order' class='c-input' type='number' step='1' data-input='d-order' value='${f.order}'></label></div>
      <div class='c-row-actions'>${tools}<span class='c-spacer'></span>${vs.confirm ? '' : `<button type='button' class='c-btn c-btn-sm' data-act='c-dept-cancel'>取消</button><button type='button' class='c-btn c-btn-sm c-btn-primary' data-act='c-dept-save'>保存</button>`}</div>
    </div>`
  }

  // ---------- 对话 ----------
  function conversations(ctx) {
    const vs = ctx.vs, d = ctx.data, L = ctx.labels
    const add = vs.newConv ? `<div class='c-sheet c-sheet-inline' role='group' aria-label='新建对话'><b>选择工作区</b>${d.workspaces.length ? `<div class='c-pills'>${d.workspaces.map((w, i) => `<label class='c-pill' title='${esc(w.path)}'><input type='radio' name='c-conv-ws' data-input='conv-ws' value='${esc(w.path)}' ${vs.convPath === w.path ? 'checked' : ''} ${i === 0 ? 'data-autofocus' : ''}>${icon('folder', 13)}${esc(w.name)}</label>`).join('')}</div><span class='c-spacer'></span><button type='button' class='c-btn c-btn-sm c-btn-primary' data-act='c-conv-create' ${vs.convPath ? '' : 'disabled'}>创建并打开</button>` : `<span class='c-muted'>${esc(ctx.T.noWorkspaces)}</span>`}</div>` : ''
    if (!d.conversations.length) return add + empty('coordinator', d.workspaces.length ? ctx.T.noConversations : ctx.T.noWorkspaces)
    return add + `<ul class='c-convs'>${d.conversations.map(c => { const rooms = ctx.roomsOf(c.sessionId); return `<li class='c-conv'>
      <button type='button' class='c-conv-main' data-act='open-session' data-id='${c.sessionId}'>${ctx.avatar('coordinator', 32)}<span><b>${esc(convTitle(ctx, c))}</b><small>${esc(c.workspace.path)} · ${ctx.fullTime(c.createdAt)}</small></span>${icon('open', 15)}</button>
      <div class='c-conv-rooms'>${rooms.length ? rooms.map(r => `<button type='button' class='c-conv-room' data-act='open-room' data-id='${r.id}'><span>${r.archived ? icon('archive', 12) : ''}${esc(r.title)}</span>${meter(r) || `<span class='c-muted c-small'>${r.archived ? '已归档' : '无进度'}</span>`}</button>`).join('') : `<span class='c-muted c-small'>还没有${esc(L.room)}</span>`}</div>
    </li>` }).join('')}</ul>`
  }

  // ---------- 设置 ----------
  function settings(ctx) {
    const vs = ctx.vs, M = ctx.M
    if (!vs.labelDraft) vs.labelDraft = Object.assign({}, ctx.labels)
    const d = vs.labelDraft
    return `<div class='c-settings'>
      <div class='c-labels'><p class='c-muted c-small'>${esc(ctx.T.labelHelp)}</p>${labelKeys.map(key => `<label class='c-label-row'><span>${esc(M.labelNames[key])}</span><input id='c-label-${key}' class='c-input' data-input='label' data-key='${key}' value='${esc(d[key])}' maxlength='40'><button type='button' class='c-icon-btn' data-act='c-label-reset' data-key='${key}' aria-label='恢复默认：${esc(M.defaultLabels[key])}' title='恢复默认：${esc(M.defaultLabels[key])}' ${d[key] === M.defaultLabels[key] ? 'hidden' : ''}>${icon('reset', 15)}</button></label>`).join('')}
        <div class='c-row-actions'><span class='c-spacer'></span><button type='button' class='c-btn' data-act='c-label-reset-all'>全部恢复默认</button><button type='button' class='c-btn c-btn-primary' data-act='c-label-save'>保存</button></div></div>
      <aside class='c-preview' aria-label='预览' aria-live='polite'>${preview(d)}</aside>
    </div>`
  }
  function preview(d) {
    return `<span class='c-muted c-small'>预览</span>
      <div class='c-seg c-seg-preview'><span>对话</span><span class='is-on'>${esc(d.room)}</span><span>${esc(d.employee)}</span><span>${esc(d.department)}</span><span>设置</span></div>
      <div class='c-card c-card-preview'><span class='c-card-top'><b>结账流程性能排查</b></span><span class='c-card-step'>${Proto.statusIcon('blocked', 13)}<span>定位瓶颈</span></span><span class='c-card-last'><b>${esc(d.coordinator)}</b>请提供只读日志的访问方式。</span></div>
      <div class='c-views c-views-preview'><span class='is-on'>消息</span><span>${esc(d.progress)}</span><span>参与者与信息</span></div>
      <div class='c-preview-tags'><span>${icon('direct', 13)}${esc(d.direct)}</span><span class='c-kind is-report'>${icon('report', 12)}${esc(d.report)}</span><span>任务${esc(d.progress)}</span></div>`
  }

  // ---------- 右栏进度 ----------
  function progressTab(ctx, sessionId) {
    const note = text => `<div class='c-tab-note'>${esc(text)}</div>`
    if (ctx.failed) return `<div class='c-tab-note' role='alert'>无法从 Bureau 加载${esc(ctx.labels.progress)}。<button type='button' class='c-btn c-btn-sm' data-act='retry'>重试</button></div>`
    const p = ctx.sessionProgress(sessionId)
    if (p.kind === 'direct') return note(ctx.text('progressDirect'))
    if (p.kind === 'unrelated') return note(ctx.text('progressUnrelated'))
    if (!p.rooms.length) return note(ctx.text('progressNoRooms'))
    const rank = { attention: 0, running: 1, idle: 2, done: 3 }
    const open = ctx.vs.tabOpen || {}
    return `<div class='c-ptab'>${p.rooms.slice().sort((a, b) => rank[ctx.phase(a)] - rank[ctx.phase(b)]).map(r => {
      const steps = r.progress ? r.progress.steps : [], cur = ctx.currentStep(r), c = ctx.stepCounts(r)
      const counts = ['done', 'running', 'failed', 'blocked', 'pending'].filter(k => c[k]).map(k => `<span>${ctx.statusIcon(k, 11)}${ctx.STATUS[k]} ${c[k]}</span>`).join('')
      return `<article class='c-ptab-room c-ptab-${ctx.phase(r)}'>
        <button type='button' class='c-ptab-title' data-act='open-room' data-id='${r.id}' title='在 Bureau 打开'>${esc(r.title)}</button>
        ${cur ? `<div class='c-ptab-now'><span class='c-ptab-label st-${cur.status}'>${ctx.STATUS[cur.status]}</span><b>${esc(cur.title)}</b>${cur.detail && (cur.status === 'blocked' || cur.status === 'failed' || cur.status === 'running') ? `<p>${esc(cur.detail)}</p>` : ''}</div>
        <div class='c-ptab-counts'>${counts}<button type='button' class='c-ptab-more' data-act='c-tab-more' data-id='${r.id}' aria-expanded='${!!open[r.id]}'>${open[r.id] ? '收起' : '全部步骤'}</button></div>
        ${open[r.id] ? `<ol class='c-ptab-steps'>${steps.map(s => `<li>${ctx.statusIcon(s.status, 12)}${esc(s.title)}</li>`).join('')}</ol>` : ''}` : `<p class='c-muted c-small'>${esc(ctx.text('progressEmpty'))}</p>`}
      </article>`
    }).join('')}</div>`
  }

  // ---------- 交互 ----------
  function editEmployee(ctx, id, opener) {
    const e = id && ctx.employee(id), vs = ctx.vs
    vs.form = e ? { name: e.name, title: e.title, persona: e.persona, departmentIds: e.departmentIds.slice(), skills: e.skills.slice(), mcp: e.mcp.slice(), template: '' } : { name: '', title: '', persona: '', departmentIds: [], skills: [], mcp: [], template: '' }
    vs.prior = undefined; vs.formError = ''; vs.confirm = false; vs.directPick = null
    vs.panel = { kind: 'employee', id, section: 'employee' }
    vs.returnFocus = opener
  }
  function openDept(ctx, id) {
    const vs = ctx.vs, d = id !== 'new' && ctx.department(id)
    vs.form = d ? { name: d.name, duty: d.duty, defaultPersona: d.defaultPersona, defaultSkills: d.defaultSkills.slice(), defaultMcp: d.defaultMcp.slice(), color: d.color || '', order: d.order } : { name: '', duty: '', defaultPersona: '', defaultSkills: [], defaultMcp: [], color: '', order: ctx.data.departments.length }
    vs.deptOpen = id; vs.formError = ''; vs.confirm = false; vs.apply = null
  }
  function closePanel(vs) {
    vs.focusNext = vs.returnFocus
    vs.panel = null; vs.confirm = false; vs.confirmArchive = false; vs.renaming = false
  }
  function applyTemplate(ctx, value) {
    const vs = ctx.vs, f = vs.form, d = ctx.department(value), prior = vs.prior
    const ids = f.departmentIds.filter(id => id !== f.template || (prior && prior.departmentIds.includes(id)))
    if (!d) { if (prior) Object.assign(f, { title: prior.title, persona: prior.persona, skills: prior.skills, mcp: prior.mcp, departmentIds: ids }); vs.prior = undefined; f.template = ''; return }
    if (!prior) vs.prior = JSON.parse(JSON.stringify(f))
    Object.assign(f, { template: value, title: d.duty, persona: d.defaultPersona, skills: d.defaultSkills.slice(), mcp: d.defaultMcp.slice(), departmentIds: setMember(ids, d.id, true) })
  }
  function onAction(act, el, ctx) {
    const vs = ctx.vs, id = el && el.dataset.id
    const room = vs.panel && vs.panel.kind === 'room' && ctx.room(vs.panel.id)
    const dept = vs.deptOpen && ctx.department(vs.deptOpen)
    switch (act) {
      case 'escape':
        if (vs.renaming) { vs.renaming = false; vs.focusNext = 'c-rename'; return }
        if (vs.confirmArchive) { vs.confirmArchive = false; vs.focusNext = 'c-archive'; return }
        if (vs.confirm) { vs.confirm = false; vs.focusNext = 'c-delete'; return }
        if (vs.panel) { closePanel(vs); return }
        if (vs.directPick) { vs.focusNext = vs.directReturn; vs.directPick = null; return }
        if (vs.apply) { vs.apply = null; return }
        if (vs.deptOpen) { vs.focusNext = 'c-dept-' + vs.deptOpen; vs.deptOpen = null; return }
        if (vs.newConv) { vs.newConv = false; vs.focusNext = 'c-new-conv'; return }
        return false
      case 'c-show-archived': vs.showArchived = !vs.showArchived; if (vs.showArchived) vs.col = 'archived'; return
      case 'c-col': vs.col = el.dataset.value; return
      case 'c-open': vs.panel = { kind: 'room', id, section: 'room' }; vs.room = id; vs.view = 'messages'; vs.returnFocus = el.id; vs.renaming = false; vs.confirmArchive = false; return
      case 'c-close': closePanel(vs); return
      case 'c-view': vs.view = el.dataset.value; return
      case 'c-rename': vs.renaming = true; vs.renameValue = room.title; return
      case 'c-rename-cancel': vs.renaming = false; vs.focusNext = 'c-rename'; return
      case 'c-rename-save': { const t = (vs.renameValue || '').trim(); if (!t) { Proto.toast('标题不能为空。'); return false } room.title = t; vs.renaming = false; vs.focusNext = 'c-rename'; Proto.toast('标题已更新。'); return }
      case 'c-archive': vs.confirmArchive = true; return
      case 'c-archive-no': vs.confirmArchive = false; vs.focusNext = 'c-archive'; return
      case 'c-archive-yes': room.archived = true; vs.confirmArchive = false; Proto.toast('已归档「' + room.title + '」。'); return
      case 'c-restore': room.archived = false; Proto.toast('已恢复「' + room.title + '」。'); return
      case 'c-new-employee': editEmployee(ctx, null, 'c-new-employee'); return
      case 'c-edit-employee': editEmployee(ctx, id, el.id); return
      case 'c-toggle': { const e = ctx.employee(id); e.disabled = !e.disabled; Proto.toast(e.name + (e.disabled ? ' 已停用。' : ' 已启用。')); return }
      case 'c-direct': { const s = ctx.M.directSessions[id]; if (s) { Proto.openSession(s); return } vs.directPick = id; vs.directPath = ''; vs.directReturn = el.id; return }
      case 'c-direct-cancel': vs.focusNext = vs.directReturn; vs.directPick = null; return
      case 'c-direct-open': { const sid = Proto.mock.openDirect(ctx.employee(vs.directPick), vs.directPath); vs.directPick = null; Proto.openSession(sid); return }
      case 'c-delete': vs.confirm = true; return
      case 'c-delete-no': vs.confirm = false; vs.focusNext = 'c-delete'; return
      case 'c-delete-yes': { const e = ctx.employee(vs.panel.id); Proto.mock.deleteEmployee(e.id); vs.panel = null; vs.confirm = false; vs.focusNext = 'c-new-employee'; Proto.toast('已删除「' + e.name + '」。'); return }
      case 'c-save-employee': {
        const f = vs.form, name = f.name.trim()
        if (!name) { vs.formError = '请输入非空名称，最多 40 个字符。'; vs.focusNext = 'c-f-name'; return }
        if (ctx.data.employees.some(e => e.name === name && e.id !== vs.panel.id)) { vs.formError = '此名称已被使用，请换一个名称。'; vs.focusNext = 'c-f-name'; return }
        Proto.mock.saveEmployee({ name, title: f.title, persona: f.persona, departmentIds: f.departmentIds, skills: f.skills, mcp: f.mcp }, vs.panel.id)
        closePanel(vs); Proto.toast('修改已保存。'); return
      }
      case 'c-new-dept': openDept(ctx, 'new'); return
      case 'c-dept': if (vs.deptOpen === id) { vs.deptOpen = null; vs.focusNext = el.id } else openDept(ctx, id); return
      case 'c-dept-cancel': vs.focusNext = 'c-dept-' + vs.deptOpen; vs.deptOpen = null; return
      case 'c-dept-save': {
        const f = vs.form, name = f.name.trim()
        if (!name) { vs.formError = '请输入非空名称，最多 40 个字符。'; vs.focusNext = 'c-d-name'; return }
        const saved = Proto.mock.saveDepartment(Object.assign({}, f, { name, order: Number(f.order) || 0 }), vs.deptOpen === 'new' ? null : vs.deptOpen)
        vs.deptOpen = null; vs.focusNext = 'c-dept-' + saved; Proto.toast('修改已保存。'); return
      }
      case 'c-dept-copy': { const copy = Proto.mock.copyDepartment(dept.id); openDept(ctx, copy); Proto.toast('已复制为「' + ctx.department(copy).name + '」。'); return }
      case 'c-dept-delete-yes': { const name = dept.name; Proto.mock.deleteDepartment(dept.id); vs.deptOpen = null; vs.confirm = false; vs.focusNext = 'c-new-dept'; Proto.toast('已删除「' + name + '」。'); return }
      case 'c-apply': vs.apply = { employees: ctx.membersOf(dept.id).map(e => e.id), fields: [], step: 1 }; return
      case 'c-apply-cancel': vs.apply = null; return
      case 'c-apply-next': vs.apply.step = 2; return
      case 'c-apply-back': vs.apply.step = 1; return
      case 'c-apply-yes': Proto.mock.applyDefaults(dept.id, vs.apply.employees, vs.apply.fields); Proto.toast('已替换 ' + vs.apply.employees.length + ' 人的默认值。'); vs.apply = null; return
      case 'c-restore-builtin': Proto.toast('内置模板齐全，没有需要补回的。'); return false
      case 'c-new-conv': vs.newConv = !vs.newConv; vs.convPath = ''; return
      case 'c-conv-create': { const sid = Proto.mock.createConversation(vs.convPath); vs.newConv = false; Proto.openSession(sid); Proto.toast('已创建对话。'); return }
      case 'c-label-reset': vs.labelDraft[el.dataset.key] = ctx.M.defaultLabels[el.dataset.key]; vs.focusNext = 'c-label-' + el.dataset.key; return
      case 'c-label-reset-all': vs.labelDraft = Object.assign({}, ctx.M.defaultLabels); Proto.mock.setLabels({}); Proto.toast('已恢复默认叫法。'); return
      case 'c-label-save': {
        const next = {}
        for (const key of labelKeys) { const v = (vs.labelDraft[key] || '').trim(); if (!v) { Proto.toast('请输入不超过 40 个字符的非空叫法。'); return false } if (v !== ctx.M.defaultLabels[key]) next[key] = v }
        Proto.mock.setLabels(next); Proto.toast('叫法已保存。'); return
      }
      case 'c-tab-more': vs.tabOpen = Object.assign({}, vs.tabOpen, { [id]: !(vs.tabOpen && vs.tabOpen[id]) }); return
    }
    return false
  }
  function onInput(name, el, ctx) {
    const vs = ctx.vs, f = vs.form
    switch (name) {
      case 'rename': vs.renameValue = el.value; return
      case 'f-name': case 'd-name': f.name = el.value; return
      case 'f-title': f.title = el.value; return
      case 'f-persona': f.persona = el.value; return
      case 'f-template': if (el.value !== f.template) { applyTemplate(ctx, el.value); return true } return
      case 'f-dept': f.departmentIds = setMember(f.departmentIds, el.value, el.checked); return
      case 'f-skill': f.skills = setMember(f.skills, el.value, el.checked); return
      case 'f-mcp': f.mcp = setMember(f.mcp, el.value, el.checked); return
      case 'd-duty': f.duty = el.value; return
      case 'd-persona': f.defaultPersona = el.value; return
      case 'd-skill': f.defaultSkills = setMember(f.defaultSkills, el.value, el.checked); return
      case 'd-mcp': f.defaultMcp = setMember(f.defaultMcp, el.value, el.checked); return
      case 'd-color': f.color = el.value; return
      case 'd-order': f.order = el.value; return
      case 'apply-emp': vs.apply.employees = setMember(vs.apply.employees, el.value, el.checked); return syncApply(vs)
      case 'apply-field': vs.apply.fields = setMember(vs.apply.fields, el.value, el.checked); return syncApply(vs)
      case 'conv-ws': if (vs.convPath !== el.value) { vs.convPath = el.value; return true } return
      case 'direct-ws': if (vs.directPath !== el.value) { vs.directPath = el.value; return true } return
      case 'label': {
        vs.labelDraft[el.dataset.key] = el.value
        const reset = el.parentElement.querySelector('[data-act=c-label-reset]')
        if (reset) reset.hidden = el.value === ctx.M.defaultLabels[el.dataset.key]
        const box = document.querySelector('.c-preview')
        if (box) box.innerHTML = preview(vs.labelDraft)
        return
      }
    }
  }
  function syncApply(vs) {
    const next = document.querySelector('[data-act=c-apply-next]')
    if (next) next.disabled = !(vs.apply.employees.length && vs.apply.fields.length)
  }
  function mount(root, ctx) {
    const vs = ctx.vs
    if (vs.focusNext) { const t = document.getElementById(vs.focusNext); if (t) t.focus({ preventScroll: true }); vs.focusNext = null }
    const rename = document.getElementById('c-rename-input')
    if (rename) rename.onkeydown = event => { if (event.key === 'Enter') root.querySelector('[data-act=c-rename-save]').click() }
  }
  function openRoom(ctx, id) {
    const room = ctx.room(id), vs = ctx.vs
    if (room && room.archived) vs.showArchived = true
    vs.col = room ? (room.archived ? 'archived' : ctx.phase(room)) : vs.col
    vs.panel = { kind: 'room', id, section: 'room' }; vs.room = id; vs.view = 'messages'; vs.returnFocus = 'c-card-' + id
  }

  const VIEWS = { conversation: conversations, room: board, employee: roster, department: departments, settings }
  Proto.register('C', { name: '进度看板', render, progressTab, onAction, onInput, mount, openRoom })
})()
