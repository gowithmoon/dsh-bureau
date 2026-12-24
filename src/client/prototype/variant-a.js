/* PROTOTYPE — 方案 A「标签工作台」：顶部标签切换五个栏目；项目组为 列表 / 消息 / 详情 三栏；员工与部门为分组表格，编辑在右侧抽屉，删除与归档走二次确认。 */
(function () {
  const { esc, icon } = Proto
  const order = ['conversation', 'room', 'employee', 'department', 'settings']
  const labelKeys = ['coordinator', 'employee', 'department', 'room', 'direct', 'progress', 'report']
  const palette = ['#3d6fd6', '#c2611f', '#2f8f6b', '#8a6a12', '#b03a64', '#4f7a8c', '#5e7f2e', '#7a5bb5']
  const setMember = (list, value, on) => on ? (list.includes(value) ? list : list.concat(value)) : list.filter(x => x !== value)
  const empty = (name, text, action) => `<div class='a-empty'>${icon(name, 28)}<p>${esc(text)}</p>${action || ''}</div>`
  const stepIcon = (ctx, room) => { const s = ctx.currentStep(room); return s ? ctx.statusIcon(s.status, 12) : '' }
  const convTitle = (ctx, c) => c.title || c.workspace.name + ' · ' + ctx.fullTime(c.createdAt)
  const byOrder = (a, b) => a.order - b.order

  function render(ctx) {
    const section = ctx.state.section
    return `<div class='a'>
      <header class='a-head'>
        <h1 class='a-title'>${icon('bureau', 20)}<span class='a-title-text'>Bureau</span></h1>
        <nav class='a-tabs' aria-label='Bureau 栏目'>${order.map(key => `<button type='button' class='a-tab' data-act='section' data-value='${key}' aria-current='${section === key}'>${esc(ctx.sectionName(key))}</button>`).join('')}</nav>
      </header>
      <div class='a-body a-body-${section}'>${ctx.failed ? failed(ctx) : VIEWS[section](ctx)}</div>
      ${ctx.failed ? '' : overlay(ctx)}
    </div>`
  }
  function failed(ctx) {
    return `<div class='a-alert' role='alert'>${icon('alert')}<span>${esc(ctx.T.unavailable)}</span><button type='button' class='a-btn' data-act='retry'>${esc(ctx.T.retry)}</button></div>`
  }

  // ---------- 项目组 ----------
  function rooms(ctx) {
    const vs = ctx.vs, L = ctx.labels
    const all = ctx.data.rooms
    if (!all.length) return empty('room', ctx.text('roomsEmpty'))
    const list = all.filter(r => !!vs.archived === r.archived).sort((a, b) => (b.lastMessageAt || b.createdAt) - (a.lastMessageAt || a.createdAt))
    if (vs.room === undefined) vs.room = ctx.M.focusRoom
    if (!list.some(r => r.id === vs.room)) vs.room = list[0] && list[0].id
    const room = ctx.room(vs.room)
    const active = all.filter(r => !r.archived).length
    return `<div class='a-rooms' data-open='${!!vs.open}'>
      <div class='a-list'>
        <div class='a-seg' role='group' aria-label='筛选${esc(L.room)}'>
          <button type='button' data-act='a-archived' data-value='0' aria-pressed='${!vs.archived}'>进行中<span>${active}</span></button>
          <button type='button' data-act='a-archived' data-value='1' aria-pressed='${!!vs.archived}'>已归档<span>${all.length - active}</span></button>
        </div>
        <ul class='a-room-list' aria-label='${esc(L.room)}'>${list.map(r => roomItem(ctx, r)).join('') || `<li class='a-pad a-muted'>${vs.archived ? '没有已归档的' + esc(L.room) + '。' : esc(ctx.text('roomsActiveEmpty'))}</li>`}</ul>
      </div>
      ${room ? thread(ctx, room) + inspector(ctx, room) : `<div class='a-thread a-center a-muted'>选择一个${esc(L.room)}</div>`}
    </div>`
  }
  function roomItem(ctx, r) {
    const step = ctx.currentStep(r)
    return `<li><button type='button' id='a-room-${r.id}' class='a-room' data-act='a-room' data-id='${r.id}' aria-current='${ctx.vs.room === r.id}'>
      <span class='a-room-top'><b>${esc(r.title)}</b>${ctx.timeTag(r.lastMessageAt || r.createdAt)}</span>
      <span class='a-room-sub'>${step ? ctx.statusIcon(step.status, 12) + `<span>${esc(step.title)}</span>` : `<span>${esc(ctx.text('progressEmpty'))}</span>`}</span>
    </button></li>`
  }
  function highlight(text, names) {
    let html = esc(text)
    for (const name of names) html = html.split('@' + esc(name)).join(`<span class='a-mention'>@${esc(name)}</span>`)
    return html
  }
  function thread(ctx, room) {
    const vs = ctx.vs, L = ctx.labels
    const conv = ctx.conversation(room.ownerSessionId)
    const names = [L.coordinator].concat(ctx.data.employees.map(e => e.name))
    const title = vs.renaming
      ? `<div class='a-rename'><label class='sr-only' for='a-rename-input'>标题</label><input id='a-rename-input' class='a-input' data-input='rename' value='${esc(vs.renameValue)}' maxlength='80' data-autofocus><button type='button' class='a-btn a-btn-primary a-btn-sm' data-act='a-rename-save'>保存</button><button type='button' class='a-btn a-btn-sm' data-act='a-rename-cancel'>取消</button></div>`
      : `<h2>${esc(room.title)}</h2>${room.archived ? '' : `<button type='button' id='a-rename' class='a-icon-btn' data-act='a-rename' aria-label='修改标题'>${icon('edit', 15)}</button>`}`
    const warnings = (room.wakeWarnings || []).map(w => `<div class='a-warn' role='alert'>${icon('alert', 15)}<span>${esc(ctx.text(w.code, { target: (ctx.employee(w.target) || { name: L.coordinator }).name }))}</span></div>`).join('')
    return `<section class='a-thread' aria-label='${esc(room.title)}'>
      <header class='a-thread-head'>
        <button type='button' class='a-icon-btn a-back' data-act='a-back' aria-label='返回${esc(L.room)}列表'>${icon('chevron-left')}</button>
        ${title}
        <button type='button' id='a-info' class='a-btn a-btn-sm a-info-toggle' data-act='a-info' aria-expanded='${!!vs.info}'>详情</button>
      </header>
      <div class='a-thread-meta'>${icon('folder', 14)}<span title='${esc(room.workspacePath)}'>${esc(ctx.workspaceName(room.workspacePath))}</span><span aria-hidden='true'>·</span><button type='button' class='a-link' data-act='open-session' data-id='${room.ownerSessionId}'>${esc(L.coordinator)}对话：${esc(conv ? convTitle(ctx, conv) : '已不可用')}${icon('open', 13)}</button></div>
      ${room.archived ? `<div class='a-note'>${icon('archive', 15)}<span>${esc(ctx.T.archiveReadOnly)}</span><button type='button' class='a-btn a-btn-sm' data-act='a-restore'>${icon('restore', 14)}恢复</button></div>` : ''}
      <ol class='a-messages' data-scroll-key='a-thread-${room.id}' data-scroll-end aria-label='消息'>${messages(ctx, room, names)}</ol>
      ${warnings}
      ${room.archived ? '' : composer(ctx, room)}
    </section>`
  }
  function messages(ctx, room, names) {
    const list = ctx.messagesOf(room.id)
    if (!list.length) return `<li class='a-thread-empty'>${esc(ctx.T.messagesEmpty)}</li>`
    const today = ctx.fullTime(ctx.M.now).split(' ')[0]
    const yesterday = ctx.fullTime(ctx.M.now - 86400000).split(' ')[0]
    let day = ''
    return list.map(m => {
      const d = ctx.fullTime(m.createdAt).split(' ')[0]
      const sep = d === day ? '' : `<li class='a-day'>${d === today ? '今天' : d === yesterday ? '昨天' : d}</li>`
      day = d
      if (m.kind === 'system') return sep + `<li class='a-msg-system'>${esc(m.content)}${ctx.timeTag(m.createdAt)}</li>`
      const who = m.senderDeleted ? `<span class='a-muted'>（已删除）</span>` : m.senderTitle ? `<span class='a-muted'>${esc(m.senderTitle)}</span>` : ''
      const kind = m.kind === 'report' ? `<span class='a-kind a-kind-report'>${icon('report', 13)}${esc(ctx.labels.report)}</span>` : m.kind === 'error' ? `<span class='a-kind a-kind-error'>${icon('alert', 13)}出错</span>` : ''
      return sep + `<li class='a-msg a-msg-${m.kind}'>${ctx.senderAvatar(m)}<div class='a-msg-main'><div class='a-msg-head'><b>${esc(ctx.author(m))}</b>${who}${kind}${ctx.timeTag(m.createdAt)}</div><div class='a-msg-text'>${highlight(m.content, names)}</div></div></li>`
    }).join('')
  }
  function composer(ctx, room) {
    return `<div class='a-compose'>
      <div class='a-mentions' data-mention-for='${room.id}' hidden></div>
      <label class='sr-only' for='a-draft-${room.id}'>消息内容</label>
      <textarea id='a-draft-${room.id}' data-compose='${room.id}' rows='3' maxlength='32000' placeholder='输入消息，@ 提及参与者'>${esc(ctx.draft(room.id))}</textarea>
      <div class='a-compose-bar'><span class='a-wake' data-wake-for='${room.id}'>${esc(ctx.wakeText(room.id))}</span><kbd>Ctrl ↵</kbd><button type='button' class='a-btn a-btn-primary a-btn-sm' data-act='send' data-room='${room.id}'>${icon('send', 14)}发送</button></div>
    </div>`
  }
  function steps(ctx, room, compact) {
    const list = room.progress ? room.progress.steps : []
    if (!list.length) return `<p class='a-muted a-small'>${esc(ctx.text('progressEmpty'))}</p>`
    const current = ctx.currentStep(room)
    return `<ol class='a-steps'>${list.map(s => {
      const status = s.status === 'running' || s.status === 'blocked' || s.status === 'failed' ? `<span class='a-step-status st-${s.status}'>${ctx.STATUS[s.status]}</span>` : ''
      const detail = s.detail && (!compact || s === current) ? `<p>${esc(s.detail)}</p>` : ''
      return `<li class='a-step a-step-${s.status}'>${ctx.statusIcon(s.status)}<div><span class='a-step-title'>${esc(s.title)}</span>${status}${detail}</div></li>`
    }).join('')}</ol>`
  }
  function inspector(ctx, room) {
    const vs = ctx.vs, L = ctx.labels
    const people = ctx.participants(room)
    const c = ctx.stepCounts(room)
    const archive = room.archived ? `<button type='button' class='a-btn' data-act='a-restore'>${icon('restore', 15)}恢复${esc(L.room)}</button>`
      : vs.confirmArchive ? `<div class='a-confirm' role='group' aria-label='确认归档'><p>${esc(ctx.T.archiveExplain)}</p><div><button type='button' class='a-btn a-btn-sm' data-act='a-archive-cancel' data-autofocus>取消</button><button type='button' class='a-btn a-btn-sm a-btn-solid-danger' data-act='a-archive-yes'>确认归档</button></div></div>`
      : `<button type='button' id='a-archive' class='a-btn a-btn-ghost' data-act='a-archive'>${icon('archive', 15)}归档${esc(L.room)}</button>`
    return `<aside class='a-inspector' data-shown='${!!vs.info}' aria-label='详情'>
      <section class='a-panel'>
        <button type='button' class='a-panel-head' data-act='a-fold' aria-expanded='${!vs.folded}'><span>${esc(L.progress)}</span>${c.total ? `<span class='a-muted'>${c.done}/${c.total}</span>` : ''}${icon(vs.folded ? 'chevron-right' : 'chevron-down', 14)}</button>
        ${vs.folded ? '' : steps(ctx, room) + (room.progress ? `<p class='a-caption'>${ctx.timeTag(room.progress.updatedAt)} 更新</p>` : '')}
      </section>
      <section class='a-panel'>
        <h3>参与者<span class='a-muted'>${people.length}</span></h3>
        <ul class='a-people'><li>${ctx.avatar('coordinator', 24)}<b>${esc(L.coordinator)}</b></li>${people.map(p => `<li>${ctx.avatar(p, 24)}<b>${esc(p.name)}</b><span class='a-muted'>${esc(p.title)}</span></li>`).join('')}</ul>
        ${people.length ? '' : `<p class='a-muted a-small'>${esc(ctx.T.noParticipants)}</p>`}
      </section>
      <section class='a-panel'>
        <h3>信息</h3>
        <dl class='a-facts'><dt>工作区</dt><dd class='a-mono'>${esc(room.workspacePath)}</dd><dt>创建于</dt><dd>${ctx.fullTime(room.createdAt)}</dd></dl>
      </section>
      <div class='a-panel a-panel-end'>${archive}</div>
    </aside>`
  }

  // ---------- 员工 ----------
  function employees(ctx) {
    const data = ctx.data, L = ctx.labels, vs = ctx.vs
    const groups = data.departments.slice().sort(byOrder).map(d => ({ d, people: ctx.membersOf(d.id) })).filter(g => g.people.length)
    const unassigned = data.employees.filter(e => !ctx.departmentsOf(e).length)
    if (unassigned.length) groups.push({ d: null, people: unassigned })
    const off = data.employees.filter(e => e.disabled).length
    const row = (e, group) => {
      const key = group + '-' + e.id
      const menuId = 'emp-' + key
      return `<tr class='${e.disabled ? 'is-off' : ''}'>
        <td><button type='button' id='a-emp-${key}' class='a-person' data-act='a-edit-employee' data-id='${e.id}'>${ctx.avatar(e)}<span><b>${esc(e.name)}</b><span class='a-muted'>${esc(e.title || '未设职位')}</span></span></button></td>
        <td class='a-muted'>${esc(ctx.departmentsOf(e).map(d => d.name).join('、') || '未分配')}</td>
        <td class='a-num'>${e.skills.length}<span class='a-muted'> · </span>${e.mcp.length}</td>
        <td><button type='button' id='a-toggle-${key}' class='a-switch' role='switch' aria-checked='${!e.disabled}' aria-label='启用${esc(e.name)}' data-act='a-toggle-employee' data-id='${e.id}'><span></span></button><span class='a-switch-text'>${e.disabled ? '已停用' : '已启用'}</span></td>
        <td class='a-row-actions'><button type='button' id='a-direct-${key}' class='a-btn a-btn-sm' data-act='a-direct' data-id='${e.id}' ${e.disabled ? 'disabled' : ''}>${icon('direct', 14)}${esc(L.direct)}</button>${menu(ctx, menuId, [['a-edit-employee', 'edit', '编辑'], ['a-edit-employee', 'open', '任务会话'], ['a-delete-employee', 'trash', '删除', true]], e.id)}</td>
      </tr>`
    }
    return `<div class='a-page'>
      <div class='a-toolbar'><p class='a-muted'>${data.employees.length} 人${off ? ' · ' + off + ' 人已停用' : ''}</p><button type='button' id='a-new-employee' class='a-btn a-btn-primary' data-act='a-new-employee'>${icon('plus', 15)}新建${esc(L.employee)}</button></div>
      ${groups.length ? `<table class='a-table'><thead><tr><th>名称</th><th>所属${esc(L.department)}</th><th>技能 · MCP</th><th>状态</th><th><span class='sr-only'>操作</span></th></tr></thead>${groups.map(g => `<tbody><tr class='a-group-row'><th colspan='5'><span class='a-swatch' style='--c:${(g.d && g.d.color) || 'var(--dsw-alias-label-caption)'}'></span>${esc(g.d ? g.d.name : '未分配')}<span class='a-muted'>${g.people.length}</span></th></tr>${g.people.map(e => row(e, g.d ? g.d.id : 'none')).join('')}</tbody>`).join('')}</table>` : empty('person', ctx.text('noEmployees'))}
    </div>`
  }
  function menu(ctx, id, items, target) {
    const open = ctx.vs.menu === id
    return `<span class='a-menu-wrap'><button type='button' id='a-menu-${id}' class='a-icon-btn' data-act='a-menu' data-id='${id}' aria-label='更多操作' aria-expanded='${open}'>${icon('more')}</button>${open ? `<button type='button' class='a-menu-scrim' data-act='a-close-menu' tabindex='-1' aria-label='关闭菜单'></button><div class='a-menu' role='menu'>${items.map(([act, ic, label, danger]) => `<button type='button' role='menuitem' class='${danger ? 'is-danger' : ''}' data-act='${act}' data-id='${target}' ${act === items[0][0] && ic === items[0][1] ? 'data-autofocus' : ''}>${icon(ic, 15)}${label}</button>`).join('')}</div>` : ''}</span>`
  }

  // ---------- 部门 ----------
  function departments(ctx) {
    const data = ctx.data, L = ctx.labels
    const row = d => `<tr>
      <td><button type='button' id='a-dept-${d.id}' class='a-person' data-act='a-edit-dept' data-id='${d.id}'><span class='a-swatch a-swatch-lg' style='--c:${d.color || 'var(--dsw-alias-label-caption)'}'></span><span><b>${esc(d.name)}</b><span class='a-muted'>${esc(d.duty || '未填写职掌')}</span></span></button></td>
      <td class='a-num'>${ctx.membersOf(d.id).length} 人</td>
      <td class='a-num'>${d.defaultSkills.length}<span class='a-muted'> · </span>${d.defaultMcp.length}</td>
      <td class='a-muted'>${d.builtin ? '内置' : '自建'}</td>
      <td class='a-row-actions'><button type='button' class='a-btn a-btn-sm' data-act='a-edit-dept' data-id='${d.id}'>编辑</button>${menu(ctx, 'dept-' + d.id, [['a-copy-dept', 'copy', '复制'], ['a-apply-dept', 'person', '应用默认值…'], ['a-delete-dept', 'trash', '删除', true]], d.id)}</td>
    </tr>`
    return `<div class='a-page'>
      <div class='a-toolbar'><p class='a-muted'>${data.departments.length} 个${esc(L.department)}</p><div class='a-toolbar-actions'><button type='button' class='a-btn' data-act='a-restore-builtin'>${icon('restore', 15)}补回内置模板</button><button type='button' id='a-new-dept' class='a-btn a-btn-primary' data-act='a-new-dept'>${icon('plus', 15)}新建${esc(L.department)}</button></div></div>
      ${data.departments.length ? `<table class='a-table'><thead><tr><th>名称 · 职掌</th><th>成员</th><th>默认技能 · MCP</th><th>来源</th><th><span class='sr-only'>操作</span></th></tr></thead><tbody>${data.departments.slice().sort(byOrder).map(row).join('')}</tbody></table>` : empty('department', ctx.text('noDepartments'), `<button type='button' class='a-btn' data-act='a-restore-builtin'>补回内置模板</button>`)}
    </div>`
  }

  // ---------- 对话 ----------
  function conversations(ctx) {
    const data = ctx.data, L = ctx.labels, vs = ctx.vs
    const pop = vs.newConv ? `<button type='button' class='a-menu-scrim' data-act='a-new-conv' tabindex='-1' aria-label='关闭'></button><div class='a-pop' role='dialog' aria-label='新建对话'>
      <h3>选择工作区</h3>
      ${ctx.data.workspaces.length ? `<div class='a-options'>${ctx.data.workspaces.map((w, i) => `<label class='a-option'><input type='radio' name='a-conv-ws' id='a-conv-ws-${i}' data-input='conv-ws' value='${esc(w.path)}' ${vs.convPath === w.path ? 'checked' : ''} ${i === 0 ? 'data-autofocus' : ''}><b>${esc(w.name)}</b><small>${esc(w.path)}</small></label>`).join('')}</div>
      <div class='a-pop-foot'><button type='button' class='a-btn a-btn-primary' data-act='a-conv-create' ${vs.convPath ? '' : 'disabled'}>创建并打开</button></div>` : `<p class='a-muted a-small'>${esc(ctx.T.noWorkspaces)}</p>`}
    </div>` : ''
    const item = c => {
      const rooms = ctx.roomsOf(c.sessionId)
      return `<li class='a-conv'>
        <button type='button' class='a-conv-main' data-act='open-session' data-id='${c.sessionId}'>${ctx.avatar('coordinator', 30)}<span><b>${esc(convTitle(ctx, c))}</b><span class='a-muted a-mono a-ellipsis'>${esc(c.workspace.path)}</span></span><span class='a-muted a-small'>${ctx.fullTime(c.createdAt)}</span>${icon('open', 15)}</button>
        ${rooms.length ? `<div class='a-conv-rooms'>${rooms.map(r => `<button type='button' class='a-room-link' data-act='open-room' data-id='${r.id}'>${r.archived ? icon('archive', 12) : stepIcon(ctx, r)}${esc(r.title)}</button>`).join('')}</div>` : ''}
      </li>`
    }
    return `<div class='a-page'>
      <div class='a-toolbar'><p class='a-muted'>与${esc(L.coordinator)}的对话</p><span class='a-menu-wrap'><button type='button' id='a-new-conv' class='a-btn a-btn-primary' data-act='a-new-conv' aria-expanded='${!!vs.newConv}'>${icon('plus', 15)}新建对话</button>${pop}</span></div>
      ${data.conversations.length ? `<ul class='a-conv-list'>${data.conversations.map(item).join('')}</ul>` : empty('coordinator', data.workspaces.length ? ctx.T.noConversations : ctx.T.noWorkspaces)}
    </div>`
  }

  // ---------- 设置 ----------
  function settings(ctx) {
    const vs = ctx.vs, M = ctx.M
    if (!vs.labelDraft) vs.labelDraft = Object.assign({}, ctx.labels)
    const draft = vs.labelDraft
    return `<div class='a-page'>
      <div class='a-toolbar'><p class='a-muted'>${esc(ctx.T.labelHelp)}</p></div>
      <div class='a-label-grid'>${labelKeys.map(key => `<div class='a-label-row'>
        <label class='a-label-name' for='a-label-${key}'>${esc(M.labelNames[key])}</label>
        <input id='a-label-${key}' class='a-input' data-input='label' data-key='${key}' value='${esc(draft[key])}' maxlength='40' aria-describedby='a-label-default-${key}'>
        <span id='a-label-default-${key}' class='a-label-default'>默认：${esc(M.defaultLabels[key])}</span>
        <button type='button' class='a-icon-btn' data-act='a-label-reset' data-key='${key}' aria-label='恢复${esc(M.labelNames[key])}默认叫法' ${draft[key] === M.defaultLabels[key] ? 'hidden' : ''}>${icon('reset', 15)}</button>
      </div>`).join('')}</div>
      <div class='a-preview' aria-live='polite'>${preview(draft)}</div>
      <div class='a-form-foot'><button type='button' class='a-btn' data-act='a-label-reset-all'>全部恢复默认</button><button type='button' class='a-btn a-btn-primary' data-act='a-label-save'>保存</button></div>
    </div>`
  }
  function preview(d) {
    const tabs = ['对话', d.room, d.employee, d.department, '设置'].map((name, i) => `<span class='${i === 1 ? 'is-on' : ''}'>${esc(name)}</span>`).join('')
    const samples = ['与' + d.coordinator + '对话', '打开' + d.direct, '任务' + d.progress, d.report].map(x => `<span>${esc(x)}</span>`).join('')
    return `<span class='a-caption-label'>预览</span><div class='a-preview-tabs'>${tabs}</div><div class='a-preview-samples'>${samples}</div>`
  }

  // ---------- 抽屉、对话框 ----------
  function overlay(ctx) {
    const vs = ctx.vs
    let html = ''
    const d = vs.drawer
    if (d && d.section === ctx.state.section) html += d.kind === 'employee' ? employeeDrawer(ctx, d.id) : d.kind === 'department' ? departmentDrawer(ctx, d.id) : applyDrawer(ctx)
    if (vs.dialog && vs.dialog.section === ctx.state.section) html += vs.dialog.kind === 'direct' ? directDialog(ctx) : confirmDialog(ctx)
    return html
  }
  function drawer(title, body, foot) {
    return `<button type='button' class='a-scrim' data-act='a-close' aria-label='关闭' tabindex='-1'></button>
      <aside class='a-drawer' role='dialog' aria-modal='true' aria-labelledby='a-drawer-title'>
        <header class='a-drawer-head'><h2 id='a-drawer-title'>${esc(title)}</h2><button type='button' class='a-icon-btn' data-act='a-close' aria-label='关闭'>${icon('close')}</button></header>
        <div class='a-drawer-body'>${body}</div>
        <footer class='a-drawer-foot'>${foot}</footer>
      </aside>`
  }
  function chips(kind, values, all, render) {
    const known = new Set(all)
    const options = [...new Set(all.concat(values))]
    if (!options.length) return `<small>无可选项。</small>`
    return `<div class='a-chips'>${options.map(value => {
      const gone = !known.has(value)
      return `<label class='a-chip${gone ? ' is-gone' : ''}'><input type='checkbox' data-input='${kind}' value='${esc(value)}' ${values.includes(value) ? 'checked' : ''} ${gone && !values.includes(value) ? 'disabled' : ''}>${render ? render(value) : esc(value)}${gone ? '<small>已不可用</small>' : ''}</label>`
    }).join('')}</div>`
  }
  function capabilityFields(ctx, prefix, skills, mcp, defaults) {
    const caps = ctx.data.capabilities
    return `<fieldset class='a-field a-fieldset'><legend>${defaults ? '默认' : ''}推荐技能</legend><small>${esc(ctx.T.skillsHelp)}</small>${chips(prefix + '-skill', skills, caps.skills)}</fieldset>
      <fieldset class='a-field a-fieldset'><legend>${defaults ? '默认' : ''}允许的 MCP 服务器</legend><small>${esc(ctx.T.mcpHelp)}</small>${chips(prefix + '-mcp', mcp, caps.mcp)}</fieldset>`
  }
  function employeeDrawer(ctx, id) {
    const vs = ctx.vs, f = vs.form, L = ctx.labels
    const e = id && ctx.employee(id)
    const swatch = d => `<span class='a-swatch' style='--c:${d.color || 'var(--dsw-alias-label-caption)'}'></span>${esc(d.name)}`
    const rooms = e ? ctx.roomsOfEmployee(e.id) : []
    const sessions = rooms.map(r => {
      const s = ctx.M.sessions.find(x => x.role === 'employee' && x.roomId === r.id && x.name === e.name)
      return `<li><span>${stepIcon(ctx, r)}${esc(r.title)}</span>${s ? `<button type='button' class='a-link' data-act='open-session' data-id='${s.id}'>打开${icon('open', 13)}</button>` : `<span class='a-muted'>尚未唤醒</span>`}</li>`
    }).join('')
    const body = `
      <label class='a-field'><span>名称</span><input id='a-f-name' class='a-input' data-input='f-name' value='${esc(f.name)}' maxlength='40' aria-invalid='${!!vs.formError}' data-autofocus>${vs.formError ? `<em class='a-error'>${esc(vs.formError)}</em>` : ''}</label>
      ${e ? '' : `<label class='a-field'><span>从${esc(L.department)}模板预填</span><select id='a-f-template' class='a-input' data-input='f-template'><option value=''>不使用模板</option>${ctx.data.departments.slice().sort(byOrder).map(d => `<option value='${d.id}' ${f.template === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>`}
      <label class='a-field'><span>职位</span><input id='a-f-title' class='a-input' data-input='f-title' value='${esc(f.title)}'></label>
      <label class='a-field'><span>人设</span><textarea id='a-f-persona' class='a-input' rows='5' data-input='f-persona'>${esc(f.persona)}</textarea></label>
      <fieldset class='a-field a-fieldset'><legend>所属${esc(L.department)}</legend>${chips('f-dept', f.departmentIds, ctx.data.departments.slice().sort(byOrder).map(d => d.id), value => { const d = ctx.department(value); return d ? swatch(d) : esc(value) })}</fieldset>
      ${capabilityFields(ctx, 'f', f.skills, f.mcp)}
      ${e ? `<section class='a-field'><span>任务会话</span>${sessions ? `<ul class='a-session-list'>${sessions}</ul>` : `<small>还没有参与${esc(L.room)}。</small>`}</section>` : ''}`
    const foot = (e ? `<button type='button' class='a-btn a-btn-ghost a-btn-danger' data-act='a-delete-employee' data-id='${e.id}'>${icon('trash', 15)}删除</button>` : '') +
      `<button type='button' class='a-btn' data-act='a-close'>取消</button><button type='button' class='a-btn a-btn-primary' data-act='a-save-employee'>保存</button>`
    return drawer(e ? `编辑${L.employee}：${e.name}` : `新建${L.employee}`, body, foot)
  }
  function departmentDrawer(ctx, id) {
    const vs = ctx.vs, f = vs.form, L = ctx.labels
    const d = id && ctx.department(id)
    const colors = ['', ...palette].map((c, i) => `<label class='a-color' title='${c || '无颜色'}'><input type='radio' name='a-d-color' data-input='d-color' value='${c}' ${f.color === c ? 'checked' : ''}><span style='--c:${c || 'transparent'}' class='${c ? '' : 'is-none'}'></span><span class='sr-only'>${c || '无颜色'}</span></label>`).join('')
    const body = `
      <label class='a-field'><span>名称</span><input id='a-d-name' class='a-input' data-input='d-name' value='${esc(f.name)}' maxlength='40' aria-invalid='${!!vs.formError}' data-autofocus>${vs.formError ? `<em class='a-error'>${esc(vs.formError)}</em>` : ''}</label>
      <label class='a-field'><span>职掌</span><input id='a-d-duty' class='a-input' data-input='d-duty' value='${esc(f.duty)}'></label>
      <label class='a-field'><span>默认人设</span><textarea id='a-d-persona' class='a-input' rows='4' data-input='d-persona'>${esc(f.defaultPersona)}</textarea></label>
      ${capabilityFields(ctx, 'd', f.defaultSkills, f.defaultMcp, true)}
      <fieldset class='a-field a-fieldset'><legend>颜色</legend><div class='a-colors'>${colors}</div></fieldset>
      <label class='a-field a-field-short'><span>排序</span><input id='a-d-order' class='a-input' type='number' step='1' data-input='d-order' value='${f.order}'></label>`
    const foot = (d ? `<button type='button' class='a-btn a-btn-ghost a-btn-danger' data-act='a-delete-dept' data-id='${d.id}'>${icon('trash', 15)}删除</button>` : '') +
      `<button type='button' class='a-btn' data-act='a-close'>取消</button><button type='button' class='a-btn a-btn-primary' data-act='a-save-dept'>保存</button>`
    return drawer(d ? `编辑${L.department}：${d.name}` : `新建${L.department}`, body, foot)
  }
  function applyDrawer(ctx) {
    const vs = ctx.vs, a = vs.apply, L = ctx.labels
    const d = ctx.department(a.id)
    const fieldNames = { persona: '人设', skills: '推荐技能', mcp: 'MCP 服务器' }
    if (a.step === 2) {
      const names = ctx.data.employees.filter(e => a.employees.includes(e.id))
      const body = `<p class='a-lead'>将下列 ${names.length} 人的「${a.fields.map(k => fieldNames[k]).join('、')}」整体替换为「${esc(d.name)}」的默认值？</p><ul class='a-people'>${names.map(e => `<li>${ctx.avatar(e, 24)}<b>${esc(e.name)}</b><span class='a-muted'>${esc(e.title)}</span></li>`).join('')}</ul>`
      return drawer(`应用「${d.name}」的默认值`, body, `<button type='button' class='a-btn' data-act='a-apply-back' data-autofocus>返回</button><button type='button' class='a-btn a-btn-primary' data-act='a-apply-yes'>确认替换</button>`)
    }
    const people = ctx.data.employees.map(e => e.id)
    const body = `<fieldset class='a-field a-fieldset'><legend>选择${esc(L.employee)}</legend>${chips('apply-emp', a.employees, people, value => { const e = ctx.employee(value); return ctx.avatar(e, 18) + esc(e.name) })}</fieldset>
      <fieldset class='a-field a-fieldset'><legend>替换的字段</legend>${chips('apply-field', a.fields, ['persona', 'skills', 'mcp'], value => fieldNames[value])}<small>只替换勾选字段，不改动归属与职位。</small></fieldset>`
    return drawer(`应用「${d.name}」的默认值`, body, `<button type='button' class='a-btn' data-act='a-close'>取消</button><button type='button' class='a-btn a-btn-primary' data-act='a-apply-next' ${a.employees.length && a.fields.length ? '' : 'disabled'}>下一步</button>`)
  }
  function dialog(title, body, foot) {
    return `<button type='button' class='a-scrim' data-act='a-close-dialog' aria-label='关闭' tabindex='-1'></button>
      <div class='a-dialog' role='dialog' aria-modal='true' aria-labelledby='a-dialog-title'><h2 id='a-dialog-title'>${esc(title)}</h2>${body}<div class='a-dialog-foot'>${foot}</div></div>`
  }
  function confirmDialog(ctx) {
    const c = ctx.vs.dialog, L = ctx.labels
    const target = c.kind === 'employee' ? ctx.employee(c.id) : ctx.department(c.id)
    const text = c.kind === 'employee' ? ctx.text('deleteEmployee', { name: target.name }) : ctx.text('deleteDepartment')
    return dialog(`删除「${target.name}」？`, `<p>${esc(text)}</p>`, `<button type='button' class='a-btn' data-act='a-close-dialog' data-autofocus>取消</button><button type='button' class='a-btn a-btn-solid-danger' data-act='a-confirm-delete'>删除</button>`)
  }
  function directDialog(ctx) {
    const vs = ctx.vs, e = ctx.employee(vs.dialog.id), L = ctx.labels
    const list = ctx.data.workspaces
    const body = list.length ? `<p>第一次${esc(L.direct)}，请选择工作区。</p><div class='a-options'>${list.map((w, i) => `<label class='a-option'><input type='radio' name='a-direct-ws' id='a-direct-ws-${i}' data-input='direct-ws' value='${esc(w.path)}' ${vs.directPath === w.path ? 'checked' : ''} ${i === 0 ? 'data-autofocus' : ''}><b>${esc(w.name)}</b><small>${esc(w.path)}</small></label>`).join('')}</div>` : `<p>${esc(ctx.T.noWorkspaces)}</p>`
    return dialog(`与${e.name}${L.direct}`, body, `<button type='button' class='a-btn' data-act='a-close-dialog'>取消</button><button type='button' class='a-btn a-btn-primary' data-act='a-direct-open' ${vs.directPath ? '' : 'disabled'}>打开${esc(L.direct)}</button>`)
  }

  // ---------- 右栏进度 ----------
  function progressTab(ctx, sessionId) {
    const note = text => `<div class='a-tab-empty'>${icon('room', 24)}<p>${esc(text)}</p></div>`
    if (ctx.failed) return `<div class='a-tab-empty' role='alert'>${icon('alert', 24)}<p>无法从 Bureau 加载${esc(ctx.labels.progress)}。</p><button type='button' class='a-btn a-btn-sm' data-act='retry'>重试</button></div>`
    const p = ctx.sessionProgress(sessionId)
    if (p.kind === 'direct') return note(ctx.text('progressDirect'))
    if (p.kind === 'unrelated') return note(ctx.text('progressUnrelated'))
    if (!p.rooms.length) return note(ctx.text('progressNoRooms'))
    const fold = ctx.vs.tabFold || {}
    return `<div class='a-ptab'>${p.rooms.map(r => {
      const c = ctx.stepCounts(r)
      const list = r.progress ? r.progress.steps : []
      return `<article class='a-ptab-room'>
        <div class='a-ptab-head'><button type='button' class='a-ptab-title' data-act='open-room' data-id='${r.id}' title='在 Bureau 打开'>${esc(r.title)}</button><span class='a-muted a-small'>${c.total ? c.done + '/' + c.total : ''}</span><button type='button' class='a-icon-btn' data-act='a-tab-fold' data-id='${r.id}' aria-expanded='${!fold[r.id]}' aria-label='展开或折叠「${esc(r.title)}」的${esc(ctx.labels.progress)}'>${icon(fold[r.id] ? 'chevron-right' : 'chevron-down', 14)}</button></div>
        ${list.length ? `<div class='a-meter' aria-hidden='true'>${list.map(s => `<i class='st-${s.status}'></i>`).join('')}</div>` : ''}
        ${fold[r.id] ? '' : steps(ctx, r, true)}
      </article>`
    }).join('')}</div>`
  }

  // ---------- 交互 ----------
  function openEmployee(ctx, id, opener) {
    const e = id && ctx.employee(id)
    ctx.vs.form = e ? { name: e.name, title: e.title, persona: e.persona, departmentIds: e.departmentIds.slice(), skills: e.skills.slice(), mcp: e.mcp.slice(), template: '' }
      : { name: '', title: '', persona: '', departmentIds: [], skills: [], mcp: [], template: '' }
    ctx.vs.prior = undefined
    open(ctx, { kind: 'employee', id }, opener)
  }
  function openDepartment(ctx, id, opener) {
    const d = id && ctx.department(id)
    ctx.vs.form = d ? { name: d.name, duty: d.duty, defaultPersona: d.defaultPersona, defaultSkills: d.defaultSkills.slice(), defaultMcp: d.defaultMcp.slice(), color: d.color || '', order: d.order }
      : { name: '', duty: '', defaultPersona: '', defaultSkills: [], defaultMcp: [], color: '', order: ctx.data.departments.length }
    open(ctx, { kind: 'department', id }, opener)
  }
  function open(ctx, drawerState, opener) {
    ctx.vs.formError = ''
    ctx.vs.menu = null
    ctx.vs.drawer = Object.assign({ section: ctx.state.section }, drawerState)
    ctx.vs.returnFocus = opener
  }
  function close(ctx) {
    const vs = ctx.vs
    if (vs.dialog) { vs.dialog = null; vs.focusNext = vs.dialogReturn; return }
    vs.drawer = null
    vs.focusNext = vs.returnFocus
  }
  function applyTemplate(ctx, value) {
    const f = ctx.vs.form
    const d = ctx.department(value)
    const prior = ctx.vs.prior
    const ids = f.departmentIds.filter(id => id !== f.template || (prior && prior.departmentIds.includes(id)))
    if (!d) { if (prior) Object.assign(f, { title: prior.title, persona: prior.persona, skills: prior.skills, mcp: prior.mcp, departmentIds: ids }); ctx.vs.prior = undefined; f.template = ''; return }
    if (!prior) ctx.vs.prior = JSON.parse(JSON.stringify(f))
    Object.assign(f, { template: value, title: d.duty, persona: d.defaultPersona, skills: d.defaultSkills.slice(), mcp: d.defaultMcp.slice(), departmentIds: setMember(ids, d.id, true) })
  }

  function onAction(act, el, ctx) {
    const vs = ctx.vs, L = ctx.labels, id = el && el.dataset.id
    const room = ctx.room(vs.room)
    switch (act) {
      case 'escape':
        if (vs.menu) { vs.focusNext = 'a-menu-' + vs.menu; vs.menu = null; return }
        if (vs.newConv) { vs.newConv = false; vs.focusNext = 'a-new-conv'; return }
        if (vs.dialog || vs.drawer) { close(ctx); return }
        if (vs.renaming) { vs.renaming = false; vs.focusNext = 'a-rename'; return }
        if (vs.confirmArchive) { vs.confirmArchive = false; vs.focusNext = 'a-archive'; return }
        if (vs.info) { vs.info = false; vs.focusNext = 'a-info'; return }
        return false
      case 'a-room': vs.room = id; vs.open = true; vs.renaming = false; vs.confirmArchive = false; vs.info = false; return
      case 'a-back': vs.open = false; vs.focusNext = 'a-room-' + vs.room; return
      case 'a-archived': vs.archived = el.dataset.value === '1'; vs.room = null; vs.confirmArchive = false; return
      case 'a-info': vs.info = !vs.info; return
      case 'a-fold': vs.folded = !vs.folded; return
      case 'a-rename': vs.renaming = true; vs.renameValue = room.title; return
      case 'a-rename-cancel': vs.renaming = false; vs.focusNext = 'a-rename'; return
      case 'a-rename-save': {
        const title = (vs.renameValue || '').trim()
        if (!title) { Proto.toast('标题不能为空。'); return false }
        room.title = title; vs.renaming = false; vs.focusNext = 'a-rename'; Proto.toast('标题已更新。'); return
      }
      case 'a-archive': vs.confirmArchive = true; return
      case 'a-archive-cancel': vs.confirmArchive = false; vs.focusNext = 'a-archive'; return
      case 'a-archive-yes': room.archived = true; vs.confirmArchive = false; Proto.toast('已归档「' + room.title + '」。'); return
      case 'a-restore': room.archived = false; Proto.toast('已恢复「' + room.title + '」。'); vs.archived = false; return
      case 'a-menu': vs.menu = vs.menu === id ? null : id; if (!vs.menu) vs.focusNext = el.id; return
      case 'a-close-menu': vs.focusNext = 'a-menu-' + vs.menu; vs.menu = null; return
      case 'a-new-employee': openEmployee(ctx, null, 'a-new-employee'); return
      case 'a-edit-employee': openEmployee(ctx, id, el.id || 'a-menu-' + vs.menu); return
      case 'a-toggle-employee': { const e = ctx.employee(id); e.disabled = !e.disabled; Proto.toast(e.name + (e.disabled ? ' 已停用。' : ' 已启用。')); return }
      case 'a-delete-employee': vs.dialogReturn = el.id || 'a-menu-' + vs.menu; vs.menu = null; vs.dialog = { kind: 'employee', id, section: 'employee' }; return
      case 'a-delete-dept': vs.menu = null; vs.dialog = { kind: 'department', id, section: 'department' }; vs.dialogReturn = 'a-dept-' + id; return
      case 'a-confirm-delete': {
        const c = vs.dialog
        const name = (c.kind === 'employee' ? ctx.employee(c.id) : ctx.department(c.id)).name
        if (c.kind === 'employee') Proto.mock.deleteEmployee(c.id); else Proto.mock.deleteDepartment(c.id)
        vs.dialog = null; vs.drawer = null; vs.focusNext = c.kind === 'employee' ? 'a-new-employee' : 'a-new-dept'
        Proto.toast('已删除「' + name + '」。'); return
      }
      case 'a-close': close(ctx); return
      case 'a-close-dialog': vs.dialog = null; vs.focusNext = vs.dialogReturn; return
      case 'a-save-employee': {
        const f = vs.form
        if (!f.name.trim()) { vs.formError = '请输入非空名称，最多 40 个字符。'; return }
        if (ctx.data.employees.some(e => e.name === f.name.trim() && e.id !== vs.drawer.id)) { vs.formError = '此名称已被使用，请换一个名称。'; return }
        const saved = Proto.mock.saveEmployee({ name: f.name.trim(), title: f.title, persona: f.persona, departmentIds: f.departmentIds, skills: f.skills, mcp: f.mcp }, vs.drawer.id)
        vs.drawer = null; vs.focusNext = vs.returnFocus; Proto.toast('修改已保存。'); return
      }
      case 'a-direct': {
        const existing = ctx.M.directSessions[id]
        if (existing) { Proto.openSession(existing); return }
        vs.dialog = { kind: 'direct', id, section: 'employee' }; vs.dialogReturn = el.id; vs.directPath = ''; return
      }
      case 'a-direct-open': { const sid = Proto.mock.openDirect(ctx.employee(vs.dialog.id), vs.directPath); vs.dialog = null; Proto.openSession(sid); return }
      case 'a-new-dept': openDepartment(ctx, null, 'a-new-dept'); return
      case 'a-edit-dept': openDepartment(ctx, id, 'a-dept-' + id); return
      case 'a-copy-dept': { vs.menu = null; const copy = Proto.mock.copyDepartment(id); vs.focusNext = 'a-dept-' + copy; Proto.toast('已复制为「' + ctx.department(copy).name + '」。'); return }
      case 'a-apply-dept': vs.apply = { id, employees: ctx.membersOf(id).map(e => e.id), fields: [], step: 1 }; open(ctx, { kind: 'apply' }, 'a-dept-' + id); return
      case 'a-apply-next': vs.apply.step = 2; return
      case 'a-apply-back': vs.apply.step = 1; return
      case 'a-apply-yes': Proto.mock.applyDefaults(vs.apply.id, vs.apply.employees, vs.apply.fields); close(ctx); Proto.toast('已替换 ' + vs.apply.employees.length + ' 人的默认值。'); return
      case 'a-save-dept': {
        const f = vs.form
        if (!f.name.trim()) { vs.formError = '请输入非空名称，最多 40 个字符。'; return }
        const saved = Proto.mock.saveDepartment(Object.assign({}, f, { name: f.name.trim(), order: Number(f.order) || 0 }), vs.drawer.id)
        vs.drawer = null; vs.focusNext = 'a-dept-' + saved; Proto.toast('修改已保存。'); return
      }
      case 'a-restore-builtin': Proto.toast('内置模板齐全，没有需要补回的。'); return false
      case 'a-new-conv': vs.newConv = !vs.newConv; if (!vs.newConv) vs.focusNext = 'a-new-conv'; return
      case 'a-conv-create': { const sid = Proto.mock.createConversation(vs.convPath); vs.newConv = false; vs.convPath = ''; Proto.openSession(sid); Proto.toast('已创建对话。'); return }
      case 'a-label-reset': vs.labelDraft[el.dataset.key] = ctx.M.defaultLabels[el.dataset.key]; vs.focusNext = 'a-label-' + el.dataset.key; return
      case 'a-label-reset-all': vs.labelDraft = Object.assign({}, ctx.M.defaultLabels); Proto.mock.setLabels({}); Proto.toast('已恢复默认叫法。'); return
      case 'a-label-save': {
        const next = {}
        for (const key of labelKeys) { const value = (vs.labelDraft[key] || '').trim(); if (!value) { Proto.toast('请输入不超过 40 个字符的非空叫法。'); return false } if (value !== ctx.M.defaultLabels[key]) next[key] = value }
        Proto.mock.setLabels(next); Proto.toast('叫法已保存。'); return
      }
      case 'a-tab-fold': vs.tabFold = Object.assign({}, vs.tabFold, { [id]: !(vs.tabFold && vs.tabFold[id]) }); return
    }
    return false
  }

  function onInput(name, el, ctx) {
    const vs = ctx.vs, f = vs.form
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
      case 'd-skill': f.defaultSkills = setMember(f.defaultSkills, el.value, el.checked); return
      case 'd-mcp': f.defaultMcp = setMember(f.defaultMcp, el.value, el.checked); return
      case 'd-color': f.color = el.value; return
      case 'd-order': f.order = el.value; return
      case 'apply-emp': { const before = vs.apply.employees.length > 0; vs.apply.employees = setMember(vs.apply.employees, el.value, el.checked); return syncApply(vs, before) }
      case 'apply-field': { const before = vs.apply.fields.length > 0; vs.apply.fields = setMember(vs.apply.fields, el.value, el.checked); return syncApply(vs, before) }
      case 'conv-ws': if (vs.convPath !== el.value) { vs.convPath = el.value; return true } return
      case 'direct-ws': if (vs.directPath !== el.value) { vs.directPath = el.value; return true } return
      case 'label': {
        vs.labelDraft[el.dataset.key] = el.value
        const reset = el.parentElement.querySelector('[data-act=a-label-reset]')
        if (reset) reset.hidden = el.value === ctx.M.defaultLabels[el.dataset.key]
        const box = document.querySelector('.a-preview')
        if (box) box.innerHTML = preview(vs.labelDraft)
        return
      }
    }
  }
  function syncApply(vs) {
    const next = document.querySelector('[data-act=a-apply-next]')
    if (next) next.disabled = !(vs.apply.employees.length && vs.apply.fields.length)
  }

  function mount(root, ctx) {
    const vs = ctx.vs
    if (vs.focusNext) { const target = document.getElementById(vs.focusNext); if (target) target.focus({ preventScroll: true }); vs.focusNext = null }
    const rename = document.getElementById('a-rename-input')
    if (rename) rename.onkeydown = event => { if (event.key === 'Enter') root.querySelector('[data-act=a-rename-save]').click() }
  }
  function openRoom(ctx, id) {
    const room = ctx.room(id)
    ctx.vs.room = id
    ctx.vs.archived = !!(room && room.archived)
    ctx.vs.open = true
  }

  const VIEWS = { conversation: conversations, room: rooms, employee: employees, department: departments, settings }
  Proto.register('A', { name: '标签工作台', render, progressTab, onAction, onInput, mount, openRoom })
})()
