/* PROTOTYPE — 方案 B「侧栏索引」：插件内二级目录列出全部对象，主区是选中对象的记录页；编辑在记录页原位进行；项目组用横向进度条与气泡消息。 */
(function () {
  const { esc, icon } = Proto
  const labelKeys = ['coordinator', 'employee', 'department', 'room', 'direct', 'progress', 'report']
  const palette = ['#3d6fd6', '#c2611f', '#2f8f6b', '#8a6a12', '#b03a64', '#4f7a8c', '#5e7f2e', '#7a5bb5']
  const fieldNames = { persona: '人设', skills: '推荐技能', mcp: 'MCP 服务器' }
  const setMember = (list, value, on) => on ? (list.includes(value) ? list : list.concat(value)) : list.filter(x => x !== value)
  const byOrder = (a, b) => a.order - b.order
  const convTitle = (ctx, c) => c.title || c.workspace.name + ' · ' + ctx.fullTime(c.createdAt)
  const empty = (name, text, action) => `<div class='b-empty'>${icon(name, 32)}<p>${esc(text)}</p>${action || ''}</div>`
  const swatch = d => `<i class='b-dot' style='--c:${(d && d.color) || 'var(--dsw-alias-label-caption)'}'></i>`
  const stepIcon = (ctx, room) => { const s = ctx.currentStep(room); return s ? ctx.statusIcon(s.status, 13) : ctx.statusIcon('pending', 13) }

  function picks(ctx) {
    const vs = ctx.vs, d = ctx.data
    vs.pick = vs.pick || {}
    vs.collapsed = vs.collapsed || {}
    const p = vs.pick
    const valid = {
      conversation: id => id === 'new' || d.conversations.some(c => c.sessionId === id),
      room: id => d.rooms.some(r => r.id === id),
      employee: id => id === 'new' || d.employees.some(e => e.id === id),
      department: id => id === 'new' || d.departments.some(x => x.id === id)
    }
    const first = {
      conversation: () => d.conversations[0] && d.conversations[0].sessionId,
      room: () => (d.rooms.find(r => r.id === ctx.M.focusRoom) || d.rooms.find(r => !r.archived) || d.rooms[0] || {}).id,
      employee: () => d.employees[0] && d.employees[0].id,
      department: () => (d.departments.find(x => x.id === 'engineering') || d.departments.slice().sort(byOrder)[0] || {}).id
    }
    for (const key of Object.keys(valid)) if (!valid[key](p[key])) p[key] = first[key]()
    return p
  }

  function render(ctx) {
    const p = picks(ctx), section = ctx.state.section, vs = ctx.vs
    const current = p[section]
    const body = ctx.failed ? `<div class='b-alert' role='alert'>${icon('alert')}<span>${esc(ctx.T.unavailable)}</span><button type='button' class='b-btn b-btn-sm' data-act='retry'>${esc(ctx.T.retry)}</button></div>` : RECORDS[section](ctx, current)
    const where = section === 'room' && ctx.room(current) ? ctx.room(current).title : section === 'employee' && ctx.employee(current) ? ctx.employee(current).name : ''
    return `<div class='b' data-nav='${!!vs.navOpen}'>
      ${index(ctx, p)}
      <div class='b-main'>
        <div class='b-topbar'><button type='button' id='b-nav' class='b-btn b-btn-sm' data-act='b-nav' aria-expanded='${!!vs.navOpen}'>${icon('filter', 15)}目录</button><span>${esc(ctx.sectionName(section))}${where ? ' · ' + esc(where) : ''}</span></div>
        <div class='b-record b-record-${section}' ${section === 'room' ? '' : `data-scroll-key='b-rec-${section}-${current}'`}>${body}</div>
      </div>
    </div>`
  }

  // ---------- 目录 ----------
  function index(ctx, p) {
    const vs = ctx.vs, d = ctx.data, L = ctx.labels, section = ctx.state.section
    const item = (sec, id, inner, cls) => `<li><button type='button' id='b-i-${sec}-${id}' class='b-item${cls ? ' ' + cls : ''}' data-act='b-pick' data-section='${sec}' data-id='${id}' aria-current='${section === sec && p[sec] === id}'>${inner}</button></li>`
    const group = (sec, count, items, add) => {
      const open = !vs.collapsed[sec]
      return `<section class='b-group'>
        <div class='b-group-head'>
          <button type='button' class='b-icon-btn' data-act='b-collapse' data-value='${sec}' aria-expanded='${open}' aria-label='展开或收起${esc(ctx.sectionName(sec))}'>${icon(open ? 'chevron-down' : 'chevron-right', 14)}</button>
          <button type='button' class='b-group-name' data-act='b-pick' data-section='${sec}' aria-current='${section === sec}'>${esc(ctx.sectionName(sec))}<span>${count}</span></button>
          ${add ? `<button type='button' id='b-add-${sec}' class='b-icon-btn' data-act='b-pick' data-section='${sec}' data-id='new' aria-label='${esc(add)}' title='${esc(add)}'>${icon('plus', 15)}</button>` : ''}
        </div>
        ${open ? `<ul class='b-items'>${items || `<li class='b-items-empty'>暂无</li>`}</ul>` : ''}
      </section>`
    }
    const active = d.rooms.filter(r => !r.archived), archived = d.rooms.filter(r => r.archived)
    const roomItems = active.map(r => item('room', r.id, stepIcon(ctx, r) + `<span>${esc(r.title)}</span>`)).join('') +
      (archived.length ? `<li><button type='button' class='b-sub' data-act='b-archived-toggle' aria-expanded='${!!vs.archivedOpen}'>${icon(vs.archivedOpen ? 'chevron-down' : 'chevron-right', 12)}已归档<span>${archived.length}</span></button></li>` +
        (vs.archivedOpen ? archived.map(r => item('room', r.id, icon('archive', 13) + `<span>${esc(r.title)}</span>`, 'is-dim')).join('') : '') : '')
    const people = d.employees.map(e => item('employee', e.id, ctx.avatar(e, 20) + `<span>${esc(e.name)}</span>` + (e.disabled ? `<em>停用</em>` : ''), e.disabled ? 'is-dim' : '')).join('')
    const depts = d.departments.slice().sort(byOrder).map(x => item('department', x.id, swatch(x) + `<span>${esc(x.name)}</span>`)).join('')
    const convs = d.conversations.map(c => item('conversation', c.sessionId, icon('coordinator', 14) + `<span>${esc(convTitle(ctx, c))}</span>`)).join('')
    return `<aside class='b-index' aria-label='Bureau 目录'>
      <div class='b-index-head'>${icon('bureau', 20)}<h1>Bureau</h1><button type='button' class='b-icon-btn b-nav-close' data-act='b-nav' aria-label='关闭目录'>${icon('close', 15)}</button></div>
      <nav class='b-index-body'>
        ${group('conversation', d.conversations.length, convs, '新建对话')}
        ${group('room', active.length, roomItems)}
        ${group('employee', d.employees.length, people, '新建' + L.employee)}
        ${group('department', d.departments.length, depts, '新建' + L.department)}
        <section class='b-group'><div class='b-group-head'><span class='b-icon-btn' aria-hidden='true'>${icon('settings', 14)}</span><button type='button' class='b-group-name' data-act='b-pick' data-section='settings' aria-current='${section === 'settings'}'>设置</button></div></section>
      </nav>
    </aside>`
  }

  // ---------- 项目组记录 ----------
  function highlight(text, names) {
    let html = esc(text)
    for (const name of names) html = html.split('@' + esc(name)).join(`<span class='b-mention'>@${esc(name)}</span>`)
    return html
  }
  function stages(ctx, room, compact) {
    const list = room.progress ? room.progress.steps : []
    if (!list.length) return `<p class='b-stages-empty'>${esc(ctx.text('progressEmpty'))}</p>`
    const current = ctx.currentStep(room)
    return `<ol class='b-stages${compact ? ' is-compact' : ''}' aria-label='${esc(ctx.labels.progress)}'>${list.map(s => {
      const on = s === current && !compact
      return `<li class='b-stage st-${s.status}${on ? ' is-current' : ''}'><span class='b-stage-bar'></span><span class='b-stage-name'>${ctx.statusIcon(s.status, 13)}<span>${esc(s.title)}</span></span>${on ? `<span class='b-stage-note'><b>${ctx.STATUS[s.status]}</b>${s.detail ? esc(s.detail) : ''}</span>` : ''}</li>`
    }).join('')}</ol>${compact || !current ? '' : `<p class='b-stage-now'>${ctx.statusIcon(current.status, 13)}<b class='st-${current.status}'>${ctx.STATUS[current.status]}</b>${esc(current.title)}${current.detail ? `<span>${esc(current.detail)}</span>` : ''}</p>`}`
  }
  function roomRecord(ctx, id) {
    const room = ctx.room(id), vs = ctx.vs, L = ctx.labels
    if (!room) return empty('room', ctx.text('roomsEmpty'))
    const conv = ctx.conversation(room.ownerSessionId)
    const people = ctx.participants(room)
    const renaming = vs.renaming === room.id
    const title = renaming
      ? `<div class='b-rename'><input id='b-rename-input' class='b-input b-input-title' data-input='rename' value='${esc(vs.renameValue)}' maxlength='80' aria-label='标题' data-autofocus><button type='button' class='b-btn b-btn-primary' data-act='b-rename-save'>保存</button><button type='button' class='b-btn' data-act='b-rename-cancel'>取消</button></div>`
      : `<h2>${esc(room.title)}</h2>`
    const actions = room.archived
      ? `<span class='b-state'>${icon('archive', 14)}已归档</span><button type='button' class='b-btn' data-act='b-restore'>${icon('restore', 15)}恢复</button>`
      : `${renaming ? '' : `<button type='button' id='b-rename' class='b-btn b-btn-ghost' data-act='b-rename'>${icon('edit', 15)}修改标题</button>`}<span class='b-pop-wrap'><button type='button' id='b-archive' class='b-btn b-btn-ghost' data-act='b-archive' aria-expanded='${vs.archiveAsk === room.id}'>${icon('archive', 15)}归档</button>${vs.archiveAsk === room.id ? `<div class='b-pop' role='dialog' aria-label='确认归档'><p>${esc(ctx.T.archiveExplain)}</p><div><button type='button' class='b-btn b-btn-sm' data-act='b-archive-cancel' data-autofocus>取消</button><button type='button' class='b-btn b-btn-sm b-btn-danger' data-act='b-archive-yes'>确认归档</button></div></div>` : ''}</span>`
    const warnings = (room.wakeWarnings || []).map(w => `<div class='b-warn' role='alert'>${icon('alert', 15)}${esc(ctx.text(w.code, { target: (ctx.employee(w.target) || { name: L.coordinator }).name }))}</div>`).join('')
    return `<article class='b-room'>
      <header class='b-rec-head'>
        <div class='b-rec-title'>${title}
          <div class='b-facts'>
            <span title='${esc(room.workspacePath)}'>${icon('folder', 14)}${esc(ctx.workspaceName(room.workspacePath))}</span>
            <button type='button' class='b-link' data-act='open-session' data-id='${room.ownerSessionId}' title='打开所属${esc(L.coordinator)}对话'>${icon('coordinator', 14)}${esc(conv ? convTitle(ctx, conv) : '已不可用')}</button>
            <span class='b-stack' title='${esc([L.coordinator].concat(people.map(x => x.name)).join('、'))}'>${people.slice(0, 4).map(x => ctx.avatar(x, 20)).join('')}<em>${people.length} 位参与者</em></span>
          </div>
        </div>
        <div class='b-rec-actions'>${actions}</div>
      </header>
      <section class='b-progress'>${stages(ctx, room)}${room.progress ? `<span class='b-updated'>${ctx.timeTag(room.progress.updatedAt)} 更新</span>` : ''}</section>
      <div class='b-thread' data-scroll-key='b-thread-${room.id}' data-scroll-end><div class='b-thread-inner'>${bubbles(ctx, room)}</div></div>
      <div class='b-bottom'>${warnings}${room.archived ? `<div class='b-readonly'>${icon('archive', 15)}${esc(ctx.T.archiveReadOnly)}</div>` : composer(ctx, room)}</div>
    </article>`
  }
  function bubbles(ctx, room) {
    const list = ctx.messagesOf(room.id), L = ctx.labels
    if (!list.length) return `<p class='b-thread-empty'>${esc(ctx.T.messagesEmpty)}</p>`
    const names = [L.coordinator].concat(ctx.data.employees.map(e => e.name))
    let prev = null
    return list.map(m => {
      if (m.kind === 'system') { prev = null; return `<div class='b-sys'>${esc(m.content)}<span>${ctx.timeTag(m.createdAt)}</span></div>` }
      const mine = m.senderKind === 'user'
      const key = m.senderKind + (m.senderEmployeeId || '')
      const cont = !!prev && prev.key === key && m.createdAt - prev.at < 30 * 60000 && m.kind === 'text' && prev.kind === 'text'
      prev = { key, at: m.createdAt, kind: m.kind }
      const tag = m.kind === 'report' ? `<span class='b-tag is-report'>${icon('report', 12)}${esc(L.report)}</span>` : m.kind === 'error' ? `<span class='b-tag is-error'>${icon('alert', 12)}出错</span>` : ''
      const name = mine || cont ? '' : `<div class='b-bubble-name'><b>${esc(ctx.author(m))}${m.senderDeleted ? '（已删除）' : ''}</b>${m.senderTitle && !m.senderDeleted ? `<span>${esc(m.senderTitle)}</span>` : ''}${tag}</div>`
      return `<div class='b-row${mine ? ' is-mine' : ''}${cont ? ' is-cont' : ''}'>${mine ? '' : `<span class='b-row-avatar'>${cont ? '' : ctx.senderAvatar(m, 30)}</span>`}<div class='b-row-body'>${name}<div class='b-bubble is-${m.kind} from-${m.senderKind}'>${highlight(m.content, names)}</div><div class='b-time'>${ctx.timeTag(m.createdAt)}</div></div></div>`
    }).join('')
  }
  function composer(ctx, room) {
    const targets = [{ name: ctx.labels.coordinator }].concat(ctx.participants(room))
    return `<div class='b-compose'>
      <div class='b-chips-row' role='group' aria-label='提及'>${targets.map(t => `<button type='button' class='b-mchip' data-act='b-insert' data-room='${room.id}' data-name='${esc(t.name)}'>@${esc(t.name)}</button>`).join('')}</div>
      <div class='b-compose-box'>
        <div class='b-mentions' data-mention-for='${room.id}' hidden></div>
        <textarea id='b-draft-${room.id}' data-compose='${room.id}' rows='2' maxlength='32000' aria-label='消息内容' placeholder='发消息，输入 @ 提及'>${esc(ctx.draft(room.id))}</textarea>
        <button type='button' class='b-send' data-act='send' data-room='${room.id}' aria-label='发送（Ctrl+Enter）' title='发送（Ctrl+Enter）'>${icon('send', 17)}</button>
      </div>
      <div class='b-wake' data-wake-for='${room.id}'>${esc(ctx.wakeText(room.id))}</div>
    </div>`
  }

  // ---------- 员工记录 ----------
  function tags(values, all) {
    if (!values.length) return `<p class='b-muted'>未选择</p>`
    return `<div class='b-tags'>${values.map(v => all.includes(v) ? `<span class='b-tagv'>${esc(v)}</span>` : `<span class='b-tagv is-gone'>${esc(v)}<small>已不可用</small></span>`).join('')}</div>`
  }
  function confirmBox(ctx, title, text) {
    return `<div class='b-confirm' role='alertdialog' aria-labelledby='b-confirm-title'><div><b id='b-confirm-title'>${esc(title)}</b><p>${esc(text)}</p></div><button type='button' class='b-btn' data-act='b-confirm-no' data-autofocus>取消</button><button type='button' class='b-btn b-btn-danger' data-act='b-confirm-yes'>删除</button></div>`
  }
  function employeeRecord(ctx, id) {
    const vs = ctx.vs, L = ctx.labels
    if (id === 'new' || (vs.edit && vs.edit.kind === 'employee' && vs.edit.id === id)) return employeeForm(ctx, id === 'new' ? null : id)
    const e = ctx.employee(id)
    if (!e) return empty('person', ctx.text('noEmployees'), `<button type='button' class='b-btn b-btn-primary' data-act='b-pick' data-section='employee' data-id='new'>${icon('plus', 15)}新建${esc(L.employee)}</button>`)
    const caps = ctx.data.capabilities
    const rooms = ctx.roomsOfEmployee(e.id)
    const roomRows = rooms.map(r => {
      const s = ctx.M.sessions.find(x => x.role === 'employee' && x.roomId === r.id && x.name === e.name)
      const step = ctx.currentStep(r)
      return `<li><button type='button' class='b-link' data-act='open-room' data-id='${r.id}'>${r.archived ? icon('archive', 13) : stepIcon(ctx, r)}${esc(r.title)}</button><span class='b-muted'>${step ? esc(step.title) : ''}</span>${s ? `<button type='button' class='b-icon-btn' data-act='open-session' data-id='${s.id}' aria-label='打开任务会话' title='打开任务会话'>${icon('open', 14)}</button>` : ''}</li>`
    }).join('')
    const workspaces = ctx.data.workspaces
    const picker = vs.directPick === e.id ? `<div class='b-inline' role='group' aria-label='选择工作区'><span>第一次${esc(L.direct)}，选择工作区</span>${workspaces.length ? `<div class='b-ws-row'>${workspaces.map((w, i) => `<label class='b-ws-chip'><input type='radio' name='b-direct-ws' id='b-direct-ws-${i}' data-input='direct-ws' value='${esc(w.path)}' ${vs.directPath === w.path ? 'checked' : ''} ${i === 0 ? 'data-autofocus' : ''}>${icon('folder', 14)}${esc(w.name)}</label>`).join('')}</div><button type='button' class='b-btn b-btn-primary b-btn-sm' data-act='b-direct-open' ${vs.directPath ? '' : 'disabled'}>打开${esc(L.direct)}</button>` : `<span class='b-muted'>${esc(ctx.T.noWorkspaces)}</span>`}</div>` : ''
    return `<div class='b-page'>
      ${vs.confirm && vs.confirm.id === e.id ? confirmBox(ctx, '删除「' + e.name + '」？', ctx.text('deleteEmployee', { name: e.name })) : ''}
      <header class='b-profile'>
        ${ctx.avatar(e, 56)}
        <div class='b-profile-main'>
          <h2>${esc(e.name)}</h2>
          <p>${esc(e.title || '未设职位')}${ctx.departmentsOf(e).map(d => `<span class='b-dept'>${swatch(d)}${esc(d.name)}</span>`).join('')}</p>
          <span class='b-switch-row'><button type='button' id='b-toggle' class='b-switch' role='switch' aria-checked='${!e.disabled}' aria-label='启用${esc(e.name)}' data-act='b-toggle' data-id='${e.id}'><span></span></button>${e.disabled ? '已停用' : '已启用'}</span>
        </div>
        <div class='b-rec-actions'>
          <button type='button' id='b-direct' class='b-btn b-btn-primary' data-act='b-direct' data-id='${e.id}' aria-expanded='${vs.directPick === e.id}' ${e.disabled ? 'disabled' : ''}>${icon('direct', 15)}${ctx.M.directSessions[e.id] ? '打开' : '开始'}${esc(L.direct)}</button>
          <button type='button' id='b-edit' class='b-btn' data-act='b-edit' data-id='${e.id}'>${icon('edit', 15)}编辑</button>
          <button type='button' id='b-delete' class='b-btn b-btn-ghost b-danger' data-act='b-delete' data-id='${e.id}' aria-label='删除${esc(e.name)}' title='删除'>${icon('trash', 15)}</button>
        </div>
      </header>
      ${picker}
      <div class='b-grid'>
        <section class='b-block'><h3>人设</h3>${e.persona ? `<p class='b-pre'>${esc(e.persona)}</p>` : `<p class='b-muted'>未填写</p>`}</section>
        <section class='b-block'><h3>参与的${esc(L.room)}<span>${rooms.length}</span></h3>${rooms.length ? `<ul class='b-list'>${roomRows}</ul>` : `<p class='b-muted'>还没有参与${esc(L.room)}。</p>`}</section>
        <section class='b-block'><h3>推荐技能</h3>${tags(e.skills, caps.skills)}</section>
        <section class='b-block'><h3>允许的 MCP 服务器</h3>${tags(e.mcp, caps.mcp)}</section>
      </div>
    </div>`
  }
  function chips(kind, values, all, label) {
    const known = new Set(all)
    const options = [...new Set(all.concat(values))]
    if (!options.length) return `<p class='b-muted'>无可选项。</p>`
    return `<div class='b-chips'>${options.map(value => {
      const gone = !known.has(value)
      return `<label class='b-chip${gone ? ' is-gone' : ''}'><input type='checkbox' data-input='${kind}' value='${esc(value)}' ${values.includes(value) ? 'checked' : ''} ${gone && !values.includes(value) ? 'disabled' : ''}>${label ? label(value) : esc(value)}${gone ? '<small>已不可用</small>' : ''}</label>`
    }).join('')}</div>`
  }
  function startEdit(ctx, kind, id) {
    const vs = ctx.vs
    if (kind === 'employee') {
      const e = id && ctx.employee(id)
      vs.edit = { kind, id, form: e ? { name: e.name, title: e.title, persona: e.persona, departmentIds: e.departmentIds.slice(), skills: e.skills.slice(), mcp: e.mcp.slice(), template: '' } : { name: '', title: '', persona: '', departmentIds: [], skills: [], mcp: [], template: '' } }
    } else {
      const d = id && ctx.department(id)
      vs.edit = { kind, id, form: d ? { name: d.name, duty: d.duty, defaultPersona: d.defaultPersona, defaultSkills: d.defaultSkills.slice(), defaultMcp: d.defaultMcp.slice(), color: d.color || '', order: d.order } : { name: '', duty: '', defaultPersona: '', defaultSkills: [], defaultMcp: [], color: '', order: ctx.data.departments.length } }
    }
    vs.formError = ''
    vs.prior = undefined
  }
  function savebar(ctx, isNew, what) {
    return `<div class='b-savebar'><span>${isNew ? '新建' + esc(what) : '正在编辑'}</span>${ctx.vs.formError ? `<em class='b-error' role='alert'>${esc(ctx.vs.formError)}</em>` : ''}<button type='button' class='b-btn' data-act='b-cancel'>取消</button><button type='button' class='b-btn b-btn-primary' data-act='b-save'>保存</button></div>`
  }
  function employeeForm(ctx, id) {
    const vs = ctx.vs, L = ctx.labels, caps = ctx.data.capabilities
    if (!vs.edit || vs.edit.kind !== 'employee' || vs.edit.id !== id) startEdit(ctx, 'employee', id)
    const f = vs.edit.form
    const depts = ctx.data.departments.slice().sort(byOrder)
    return `<div class='b-page b-form'>
      <header class='b-profile'>
        ${ctx.avatar({ name: f.name || '新', departmentIds: f.departmentIds }, 56)}
        <div class='b-profile-main'>
          <input id='b-f-name' class='b-input b-input-title' data-input='f-name' value='${esc(f.name)}' placeholder='名称' maxlength='40' aria-label='名称' aria-invalid='${!!vs.formError}' data-autofocus>
          <input id='b-f-title' class='b-input' data-input='f-title' value='${esc(f.title)}' placeholder='职位' aria-label='职位'>
        </div>
      </header>
      ${id ? '' : `<div class='b-inline'><label for='b-f-template'>从${esc(L.department)}模板预填</label><select id='b-f-template' class='b-input b-input-inline' data-input='f-template'><option value=''>不使用模板</option>${depts.map(d => `<option value='${d.id}' ${f.template === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>`}
      <div class='b-grid'>
        <section class='b-block'><h3><label for='b-f-persona'>人设</label></h3><textarea id='b-f-persona' class='b-input' rows='6' data-input='f-persona'>${esc(f.persona)}</textarea></section>
        <fieldset class='b-block'><legend>所属${esc(L.department)}</legend>${chips('f-dept', f.departmentIds, depts.map(d => d.id), value => { const d = ctx.department(value); return d ? swatch(d) + esc(d.name) : esc(value) })}</fieldset>
        <fieldset class='b-block'><legend>推荐技能</legend>${chips('f-skill', f.skills, caps.skills)}<small>${esc(ctx.T.skillsHelp)}</small></fieldset>
        <fieldset class='b-block'><legend>允许的 MCP 服务器</legend>${chips('f-mcp', f.mcp, caps.mcp)}<small>${esc(ctx.T.mcpHelp)}</small></fieldset>
      </div>
      ${savebar(ctx, !id, L.employee)}
    </div>`
  }

  // ---------- 部门记录 ----------
  function departmentRecord(ctx, id) {
    const vs = ctx.vs, L = ctx.labels
    if (id === 'new' || (vs.edit && vs.edit.kind === 'department' && vs.edit.id === id)) return departmentForm(ctx, id === 'new' ? null : id)
    const d = ctx.department(id)
    if (!d) return empty('department', ctx.text('noDepartments'), `<button type='button' class='b-btn' data-act='b-restore-builtin'>补回内置模板</button>`)
    const caps = ctx.data.capabilities
    const members = ctx.membersOf(d.id)
    return `<div class='b-page'>
      ${vs.confirm && vs.confirm.id === d.id ? confirmBox(ctx, '删除「' + d.name + '」？', ctx.text('deleteDepartment')) : ''}
      <header class='b-profile'>
        <span class='b-mark' style='--c:${d.color || 'var(--dsw-alias-label-tertiary)'}' aria-hidden='true'>${esc(d.name.slice(0, 1))}</span>
        <div class='b-profile-main'><h2>${esc(d.name)}</h2><p>${esc(d.duty || '未填写职掌')}${d.builtin ? `<span class='b-muted'>内置模板</span>` : ''}</p></div>
        <div class='b-rec-actions'>
          <button type='button' id='b-edit' class='b-btn' data-act='b-edit-dept' data-id='${d.id}'>${icon('edit', 15)}编辑</button>
          <button type='button' class='b-btn' data-act='b-copy-dept' data-id='${d.id}'>${icon('copy', 15)}复制</button>
          <button type='button' id='b-delete' class='b-btn b-btn-ghost b-danger' data-act='b-delete' data-id='${d.id}' aria-label='删除${esc(d.name)}' title='删除'>${icon('trash', 15)}</button>
        </div>
      </header>
      <section class='b-block b-block-wide'>
        <div class='b-block-head'><h3>成员<span>${members.length}</span></h3><button type='button' id='b-apply' class='b-btn b-btn-sm' data-act='b-apply' data-id='${d.id}' aria-expanded='${!!(vs.apply && vs.apply.id === d.id)}'>应用默认值…</button></div>
        ${members.length ? `<div class='b-people'>${members.map(e => `<button type='button' class='b-person' data-act='b-pick' data-section='employee' data-id='${e.id}'>${ctx.avatar(e, 24)}${esc(e.name)}</button>`).join('')}</div>` : `<p class='b-muted'>还没有成员。</p>`}
        ${vs.apply && vs.apply.id === d.id ? applyPanel(ctx, d) : ''}
      </section>
      <div class='b-grid'>
        <section class='b-block'><h3>默认人设</h3>${d.defaultPersona ? `<p class='b-pre'>${esc(d.defaultPersona)}</p>` : `<p class='b-muted'>未填写</p>`}</section>
        <section class='b-block'><h3>默认推荐技能</h3>${tags(d.defaultSkills, caps.skills)}</section>
        <section class='b-block'><h3>默认 MCP 服务器</h3>${tags(d.defaultMcp, caps.mcp)}</section>
      </div>
      <p class='b-foot-note'><button type='button' class='b-btn b-btn-ghost b-btn-sm' data-act='b-restore-builtin'>${icon('restore', 14)}补回缺失的内置模板</button></p>
    </div>`
  }
  function applyPanel(ctx, d) {
    const a = ctx.vs.apply, L = ctx.labels
    if (a.step === 2) {
      const names = ctx.data.employees.filter(e => a.employees.includes(e.id)).map(e => e.name)
      return `<div class='b-apply' role='group' aria-label='确认替换'><p>将 ${esc(names.join('、'))} 的「${a.fields.map(k => fieldNames[k]).join('、')}」整体替换为「${esc(d.name)}」的默认值？</p><div class='b-apply-foot'><button type='button' class='b-btn b-btn-sm' data-act='b-apply-back' data-autofocus>返回</button><button type='button' class='b-btn b-btn-sm b-btn-primary' data-act='b-apply-yes'>确认替换</button></div></div>`
    }
    return `<div class='b-apply' role='group' aria-label='应用默认值'>
      <fieldset><legend>${esc(L.employee)}</legend>${chips('apply-emp', a.employees, ctx.data.employees.map(e => e.id), value => { const e = ctx.employee(value); return ctx.avatar(e, 18) + esc(e.name) })}</fieldset>
      <fieldset><legend>替换字段</legend>${chips('apply-field', a.fields, ['persona', 'skills', 'mcp'], value => fieldNames[value])}</fieldset>
      <div class='b-apply-foot'><button type='button' class='b-btn b-btn-sm' data-act='b-apply-cancel'>取消</button><button type='button' class='b-btn b-btn-sm b-btn-primary' data-act='b-apply-next' ${a.employees.length && a.fields.length ? '' : 'disabled'}>下一步</button></div>
    </div>`
  }
  function departmentForm(ctx, id) {
    const vs = ctx.vs, L = ctx.labels, caps = ctx.data.capabilities
    if (!vs.edit || vs.edit.kind !== 'department' || vs.edit.id !== id) startEdit(ctx, 'department', id)
    const f = vs.edit.form
    const colors = [''].concat(palette).map(c => `<label class='b-color' title='${c || '无颜色'}'><input type='radio' name='b-d-color' data-input='d-color' value='${c}' ${f.color === c ? 'checked' : ''}><span class='${c ? '' : 'is-none'}' style='--c:${c || 'transparent'}'></span><span class='sr-only'>${c || '无颜色'}</span></label>`).join('')
    return `<div class='b-page b-form'>
      <header class='b-profile'>
        <span class='b-mark' style='--c:${f.color || 'var(--dsw-alias-label-tertiary)'}' aria-hidden='true'>${esc((f.name || '新').slice(0, 1))}</span>
        <div class='b-profile-main'>
          <input id='b-d-name' class='b-input b-input-title' data-input='d-name' value='${esc(f.name)}' placeholder='名称' maxlength='40' aria-label='名称' aria-invalid='${!!vs.formError}' data-autofocus>
          <input id='b-d-duty' class='b-input' data-input='d-duty' value='${esc(f.duty)}' placeholder='职掌' aria-label='职掌'>
        </div>
      </header>
      <div class='b-grid'>
        <section class='b-block'><h3><label for='b-d-persona'>默认人设</label></h3><textarea id='b-d-persona' class='b-input' rows='5' data-input='d-persona'>${esc(f.defaultPersona)}</textarea></section>
        <fieldset class='b-block'><legend>颜色与排序</legend><div class='b-colors'>${colors}</div><label class='b-inline-field'>排序<input id='b-d-order' class='b-input b-input-short' type='number' step='1' data-input='d-order' value='${f.order}'></label></fieldset>
        <fieldset class='b-block'><legend>默认推荐技能</legend>${chips('d-skill', f.defaultSkills, caps.skills)}<small>${esc(ctx.T.skillsHelp)}</small></fieldset>
        <fieldset class='b-block'><legend>默认 MCP 服务器</legend>${chips('d-mcp', f.defaultMcp, caps.mcp)}</fieldset>
      </div>
      ${savebar(ctx, !id, L.department)}
    </div>`
  }

  // ---------- 对话记录 ----------
  function conversationRecord(ctx, id) {
    const L = ctx.labels, vs = ctx.vs
    if (id === 'new') {
      const list = ctx.data.workspaces
      return `<div class='b-page'>
        <header class='b-profile'>${ctx.avatar('coordinator', 56)}<div class='b-profile-main'><h2>新建对话</h2><p>与${esc(L.coordinator)}</p></div></header>
        ${list.length ? `<fieldset class='b-ws'><legend>工作区</legend>${list.map((w, i) => `<label class='b-ws-option'><input type='radio' name='b-ws' id='b-ws-${i}' data-input='conv-ws' value='${esc(w.path)}' ${vs.convPath === w.path ? 'checked' : ''} ${i === 0 ? 'data-autofocus' : ''}>${icon('folder', 18)}<span><b>${esc(w.name)}</b><small>${esc(w.path)}</small></span></label>`).join('')}</fieldset>
        <div class='b-form-foot'><button type='button' class='b-btn b-btn-primary' data-act='b-conv-create' ${vs.convPath ? '' : 'disabled'}>创建并打开</button></div>` : `<p class='b-notice'>${icon('folder', 16)}${esc(ctx.T.noWorkspaces)}</p>`}
      </div>`
    }
    const c = ctx.conversation(id)
    if (!c) return empty('coordinator', ctx.data.workspaces.length ? ctx.T.noConversations : ctx.T.noWorkspaces, `<button type='button' class='b-btn b-btn-primary' data-act='b-pick' data-section='conversation' data-id='new'>${icon('plus', 15)}新建对话</button>`)
    const rooms = ctx.roomsOf(c.sessionId)
    return `<div class='b-page'>
      <header class='b-profile'>${ctx.avatar('coordinator', 56)}
        <div class='b-profile-main'><h2>${esc(convTitle(ctx, c))}</h2><p><span class='b-mono'>${esc(c.workspace.path)}</span></p><p class='b-muted'>${ctx.fullTime(c.createdAt)} 创建</p></div>
        <div class='b-rec-actions'><button type='button' class='b-btn b-btn-primary' data-act='open-session' data-id='${c.sessionId}'>${icon('open', 15)}打开对话</button></div>
      </header>
      <section class='b-block b-block-wide'><h3>名下${esc(L.room)}<span>${rooms.length}</span></h3>
        ${rooms.length ? `<ul class='b-room-rows'>${rooms.map(r => `<li><button type='button' class='b-room-row' data-act='b-pick' data-section='room' data-id='${r.id}'><span class='b-room-row-title'>${r.archived ? icon('archive', 14) : ''}<b>${esc(r.title)}</b><span class='b-muted'>${ctx.timeTag(r.lastMessageAt || r.createdAt)}</span></span>${stages(ctx, r, true)}</button></li>`).join('')}</ul>` : `<p class='b-muted'>还没有${esc(L.room)}。</p>`}
      </section>
    </div>`
  }

  // ---------- 设置 ----------
  function settingsRecord(ctx) {
    const vs = ctx.vs, M = ctx.M
    if (!vs.labelDraft) vs.labelDraft = Object.assign({}, ctx.labels)
    const d = vs.labelDraft
    return `<div class='b-page'>
      <header class='b-profile b-profile-plain'><div class='b-profile-main'><h2>叫法</h2><p class='b-muted'>${esc(ctx.T.labelHelp)}</p></div></header>
      <div class='b-settings'>
        <div class='b-label-list'>${labelKeys.map(key => `<div class='b-label-item'><label for='b-label-${key}'>${esc(M.labelNames[key])}</label><div class='b-label-input'><input id='b-label-${key}' class='b-input' data-input='label' data-key='${key}' value='${esc(d[key])}' placeholder='${esc(M.defaultLabels[key])}' maxlength='40'><button type='button' class='b-icon-btn' data-act='b-label-reset' data-key='${key}' aria-label='恢复默认：${esc(M.defaultLabels[key])}' title='恢复默认：${esc(M.defaultLabels[key])}' ${d[key] === M.defaultLabels[key] ? 'hidden' : ''}>${icon('reset', 15)}</button></div></div>`).join('')}</div>
        <aside class='b-label-preview' aria-label='预览' aria-live='polite'>${preview(d)}</aside>
      </div>
      <div class='b-form-foot'><button type='button' class='b-btn' data-act='b-label-reset-all'>全部恢复默认</button><button type='button' class='b-btn b-btn-primary' data-act='b-label-save'>保存</button></div>
    </div>`
  }
  function preview(d) {
    const row = (text, extra) => `<span class='b-pv-group'>${icon('chevron-down', 12)}${esc(text)}${extra || ''}</span>`
    return `<span class='b-caption'>预览</span>
      <div class='b-pv-index'>${row('对话')}${row(d.room)}<span class='b-pv-item'>${Proto.statusIcon('blocked', 12)}结账流程性能排查</span>${row(d.employee)}${row(d.department)}</div>
      <div class='b-pv-samples'><span>${icon('coordinator', 13)}与${esc(d.coordinator)}对话</span><span>${icon('direct', 13)}打开${esc(d.direct)}</span><span>任务${esc(d.progress)}</span><span class='b-tag is-report'>${icon('report', 12)}${esc(d.report)}</span></div>`
  }

  // ---------- 右栏进度 ----------
  function progressTab(ctx, sessionId) {
    const note = text => `<div class='b-tab-note'>${esc(text)}</div>`
    if (ctx.failed) return `<div class='b-tab-note' role='alert'>无法从 Bureau 加载${esc(ctx.labels.progress)}。<button type='button' class='b-btn b-btn-sm' data-act='retry'>重试</button></div>`
    const p = ctx.sessionProgress(sessionId)
    if (p.kind === 'direct') return note(ctx.text('progressDirect'))
    if (p.kind === 'unrelated') return note(ctx.text('progressUnrelated'))
    if (!p.rooms.length) return note(ctx.text('progressNoRooms'))
    const open = ctx.vs.tabOpen || {}
    return `<div class='b-ptab'>${p.rooms.map(r => {
      const list = r.progress ? r.progress.steps : []
      const cur = ctx.currentStep(r)
      return `<article class='b-ptab-room'>
        <button type='button' class='b-ptab-title' data-act='open-room' data-id='${r.id}' title='在 Bureau 打开'>${esc(r.title)}${icon('chevron-right', 14)}</button>
        ${list.length ? `<div class='b-ptab-strip'>${list.map(s => `<span title='${esc(s.title)} · ${ctx.STATUS[s.status]}'>${ctx.statusIcon(s.status, 16)}</span>`).join('<i></i>')}</div>
        <div class='b-ptab-current'><b class='st-${cur.status}'>${ctx.STATUS[cur.status]}</b><span>${esc(cur.title)}</span>${cur.detail ? `<p>${esc(cur.detail)}</p>` : ''}</div>
        <button type='button' class='b-ptab-more' data-act='b-tab-more' data-id='${r.id}' aria-expanded='${!!open[r.id]}'>${open[r.id] ? '收起' : '全部 ' + list.length + ' 步'}</button>
        ${open[r.id] ? `<ol class='b-ptab-steps'>${list.map(s => `<li>${ctx.statusIcon(s.status, 13)}<span>${esc(s.title)}</span></li>`).join('')}</ol>` : ''}` : `<p class='b-muted'>${esc(ctx.text('progressEmpty'))}</p>`}
      </article>`
    }).join('')}</div>`
  }

  // ---------- 交互 ----------
  function applyTemplate(ctx, value) {
    const vs = ctx.vs, f = vs.edit.form
    const d = ctx.department(value)
    const prior = vs.prior
    const ids = f.departmentIds.filter(id => id !== f.template || (prior && prior.departmentIds.includes(id)))
    if (!d) { if (prior) Object.assign(f, { title: prior.title, persona: prior.persona, skills: prior.skills, mcp: prior.mcp, departmentIds: ids }); vs.prior = undefined; f.template = ''; return }
    if (!prior) vs.prior = JSON.parse(JSON.stringify(f))
    Object.assign(f, { template: value, title: d.duty, persona: d.defaultPersona, skills: d.defaultSkills.slice(), mcp: d.defaultMcp.slice(), departmentIds: setMember(ids, d.id, true) })
  }
  function reset(vs) {
    vs.edit = null; vs.confirm = null; vs.renaming = null; vs.archiveAsk = null; vs.directPick = null; vs.apply = null; vs.navOpen = false
  }
  function onAction(act, el, ctx) {
    const vs = ctx.vs, L = ctx.labels, id = el && el.dataset.id
    const section = ctx.state.section
    const p = picks(ctx)
    const room = ctx.room(p.room)
    switch (act) {
      case 'escape':
        if (vs.confirm) { vs.confirm = null; vs.focusNext = 'b-delete'; return }
        if (vs.archiveAsk) { vs.archiveAsk = null; vs.focusNext = 'b-archive'; return }
        if (vs.directPick) { vs.directPick = null; vs.focusNext = 'b-direct'; return }
        if (vs.apply) { vs.apply = null; vs.focusNext = 'b-apply'; return }
        if (vs.renaming) { vs.renaming = null; vs.focusNext = 'b-rename'; return }
        if (vs.navOpen) { vs.navOpen = false; vs.focusNext = 'b-nav'; return }
        return false
      case 'b-pick': {
        const sec = el.dataset.section
        const same = sec === section && (!id || id === p[sec])
        if (!same || id === 'new') reset(vs)
        vs.navOpen = false
        ctx.state.section = sec
        if (id) { vs.pick[sec] = id; if (id === 'new') vs.convPath = '' }
        if (sec === 'room' && id && ctx.room(id) && ctx.room(id).archived) vs.archivedOpen = true
        return
      }
      case 'b-collapse': vs.collapsed[el.dataset.value] = !vs.collapsed[el.dataset.value]; return
      case 'b-archived-toggle': vs.archivedOpen = !vs.archivedOpen; return
      case 'b-nav': vs.navOpen = !vs.navOpen; if (!vs.navOpen) vs.focusNext = 'b-nav'; return
      case 'b-rename': vs.renaming = room.id; vs.renameValue = room.title; return
      case 'b-rename-cancel': vs.renaming = null; vs.focusNext = 'b-rename'; return
      case 'b-rename-save': {
        const title = (vs.renameValue || '').trim()
        if (!title) { Proto.toast('标题不能为空。'); return false }
        room.title = title; vs.renaming = null; vs.focusNext = 'b-rename'; Proto.toast('标题已更新。'); return
      }
      case 'b-archive': vs.archiveAsk = vs.archiveAsk === room.id ? null : room.id; return
      case 'b-archive-cancel': vs.archiveAsk = null; vs.focusNext = 'b-archive'; return
      case 'b-archive-yes': room.archived = true; vs.archiveAsk = null; vs.archivedOpen = true; Proto.toast('已归档「' + room.title + '」。'); return
      case 'b-restore': room.archived = false; Proto.toast('已恢复「' + room.title + '」。'); return
      case 'b-insert': {
        const box = document.querySelector(`[data-compose='${el.dataset.room}']`)
        if (!box) return false
        const at = box.selectionStart == null ? box.value.length : box.selectionStart
        const before = box.value.slice(0, at)
        const value = (before && before.slice(-1).trim() !== '' ? ' ' : '') + '@' + el.dataset.name + ' '
        box.value = before + value + box.value.slice(at)
        box.focus()
        box.setSelectionRange(at + value.length, at + value.length)
        box.dispatchEvent(new Event('input', { bubbles: true }))
        return false
      }
      case 'b-toggle': { const e = ctx.employee(id); e.disabled = !e.disabled; vs.focusNext = 'b-toggle'; Proto.toast(e.name + (e.disabled ? ' 已停用。' : ' 已启用。')); return }
      case 'b-direct': {
        const existing = ctx.M.directSessions[id]
        if (existing) { Proto.openSession(existing); return }
        vs.directPick = vs.directPick === id ? null : id; vs.directPath = ''; return
      }
      case 'b-direct-open': { const sid = Proto.mock.openDirect(ctx.employee(vs.directPick), vs.directPath); vs.directPick = null; Proto.openSession(sid); return }
      case 'b-edit': reset(vs); startEdit(ctx, 'employee', id); return
      case 'b-edit-dept': reset(vs); startEdit(ctx, 'department', id); return
      case 'b-cancel': {
        const isNew = p[section] === 'new'
        vs.edit = null; vs.formError = ''
        if (isNew) vs.pick[section] = undefined
        vs.focusNext = isNew ? 'b-add-' + section : 'b-edit'; return
      }
      case 'b-save': {
        const f = vs.edit.form, kind = vs.edit.kind
        const name = (f.name || '').trim()
        if (!name) { vs.formError = '请输入非空名称，最多 40 个字符。'; vs.focusNext = kind === 'employee' ? 'b-f-name' : 'b-d-name'; return }
        let saved
        if (kind === 'employee') {
          if (ctx.data.employees.some(e => e.name === name && e.id !== vs.edit.id)) { vs.formError = '此名称已被使用，请换一个名称。'; vs.focusNext = 'b-f-name'; return }
          saved = Proto.mock.saveEmployee({ name, title: f.title, persona: f.persona, departmentIds: f.departmentIds, skills: f.skills, mcp: f.mcp }, vs.edit.id)
        } else {
          saved = Proto.mock.saveDepartment(Object.assign({}, f, { name, order: Number(f.order) || 0 }), vs.edit.id)
        }
        vs.pick[section] = saved; vs.edit = null; vs.formError = ''; vs.focusNext = 'b-edit'
        Proto.toast('修改已保存。'); return
      }
      case 'b-delete': vs.confirm = { id }; return
      case 'b-confirm-no': vs.confirm = null; vs.focusNext = 'b-delete'; return
      case 'b-confirm-yes': {
        const target = vs.confirm.id
        const name = section === 'employee' ? ctx.employee(target).name : ctx.department(target).name
        if (section === 'employee') Proto.mock.deleteEmployee(target); else Proto.mock.deleteDepartment(target)
        vs.confirm = null; vs.pick[section] = undefined
        Proto.toast('已删除「' + name + '」。'); return
      }
      case 'b-copy-dept': { const copy = Proto.mock.copyDepartment(id); reset(vs); vs.pick.department = copy; vs.focusNext = 'b-edit'; Proto.toast('已复制为「' + ctx.department(copy).name + '」。'); return }
      case 'b-apply': vs.apply = vs.apply && vs.apply.id === id ? null : { id, employees: ctx.membersOf(id).map(e => e.id), fields: [], step: 1 }; return
      case 'b-apply-cancel': vs.apply = null; vs.focusNext = 'b-apply'; return
      case 'b-apply-next': vs.apply.step = 2; return
      case 'b-apply-back': vs.apply.step = 1; return
      case 'b-apply-yes': { Proto.mock.applyDefaults(vs.apply.id, vs.apply.employees, vs.apply.fields); Proto.toast('已替换 ' + vs.apply.employees.length + ' 人的默认值。'); vs.apply = null; vs.focusNext = 'b-apply'; return }
      case 'b-restore-builtin': Proto.toast('内置模板齐全，没有需要补回的。'); return false
      case 'b-conv-create': { const sid = Proto.mock.createConversation(vs.convPath); vs.pick.conversation = sid; vs.convPath = ''; Proto.openSession(sid); Proto.toast('已创建对话。'); return }
      case 'b-label-reset': vs.labelDraft[el.dataset.key] = ctx.M.defaultLabels[el.dataset.key]; vs.focusNext = 'b-label-' + el.dataset.key; return
      case 'b-label-reset-all': vs.labelDraft = Object.assign({}, ctx.M.defaultLabels); Proto.mock.setLabels({}); Proto.toast('已恢复默认叫法。'); return
      case 'b-label-save': {
        const next = {}
        for (const key of labelKeys) { const value = (vs.labelDraft[key] || '').trim(); if (!value) { Proto.toast('请输入不超过 40 个字符的非空叫法。'); return false } if (value !== ctx.M.defaultLabels[key]) next[key] = value }
        Proto.mock.setLabels(next); Proto.toast('叫法已保存。'); return
      }
      case 'b-tab-more': vs.tabOpen = Object.assign({}, vs.tabOpen, { [id]: !(vs.tabOpen && vs.tabOpen[id]) }); return
    }
    return false
  }

  function onInput(name, el, ctx) {
    const vs = ctx.vs, f = vs.edit && vs.edit.form
    switch (name) {
      case 'rename': vs.renameValue = el.value; return
      case 'f-name': f.name = el.value; return
      case 'f-title': f.title = el.value; return
      case 'f-persona': f.persona = el.value; return
      case 'f-template': if (el.value !== f.template) { applyTemplate(ctx, el.value); return true } return
      case 'f-dept': f.departmentIds = setMember(f.departmentIds, el.value, el.checked); return
      case 'f-skill': f.skills = setMember(f.skills, el.value, el.checked); return
      case 'f-mcp': f.mcp = setMember(f.mcp, el.value, el.checked); return
      case 'd-name': f.name = el.value; return
      case 'd-duty': f.duty = el.value; return
      case 'd-persona': f.defaultPersona = el.value; return
      case 'd-color': if (f.color !== el.value) { f.color = el.value; return true } return
      case 'd-order': f.order = el.value; return
      case 'd-skill': f.defaultSkills = setMember(f.defaultSkills, el.value, el.checked); return
      case 'd-mcp': f.defaultMcp = setMember(f.defaultMcp, el.value, el.checked); return
      case 'apply-emp': vs.apply.employees = setMember(vs.apply.employees, el.value, el.checked); return syncApply(vs)
      case 'apply-field': vs.apply.fields = setMember(vs.apply.fields, el.value, el.checked); return syncApply(vs)
      case 'conv-ws': if (vs.convPath !== el.value) { vs.convPath = el.value; return true } return
      case 'direct-ws': if (vs.directPath !== el.value) { vs.directPath = el.value; return true } return
      case 'label': {
        vs.labelDraft[el.dataset.key] = el.value
        const reset = el.parentElement.querySelector('[data-act=b-label-reset]')
        if (reset) reset.hidden = el.value === ctx.M.defaultLabels[el.dataset.key]
        const box = document.querySelector('.b-label-preview')
        if (box) box.innerHTML = preview(vs.labelDraft)
        return
      }
    }
  }
  function syncApply(vs) {
    const next = document.querySelector('[data-act=b-apply-next]')
    if (next) next.disabled = !(vs.apply.employees.length && vs.apply.fields.length)
  }

  function mount(root, ctx) {
    const vs = ctx.vs
    if (vs.focusNext) { const target = document.getElementById(vs.focusNext); if (target) target.focus({ preventScroll: true }); vs.focusNext = null }
    const rename = document.getElementById('b-rename-input')
    if (rename) rename.onkeydown = event => { if (event.key === 'Enter') root.querySelector('[data-act=b-rename-save]').click() }
    const current = root.querySelector('.b-item[aria-current=true]')
    if (current && current.scrollIntoView && !vs.scrolledTo) { current.scrollIntoView({ block: 'nearest' }); vs.scrolledTo = true }
  }
  function openRoom(ctx, id) {
    picks(ctx)
    reset(ctx.vs)
    ctx.vs.pick.room = id
    const room = ctx.room(id)
    if (room && room.archived) ctx.vs.archivedOpen = true
    ctx.vs.scrolledTo = false
  }

  const RECORDS = { conversation: conversationRecord, room: roomRecord, employee: employeeRecord, department: departmentRecord, settings: settingsRecord }
  Proto.register('B', { name: '侧栏索引', render, progressTab, onAction, onInput, mount, openRoom })
})()
