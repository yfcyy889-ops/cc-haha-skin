import { api, fmtDate } from './site.js'
import { c, field, node, select } from './community-i18n.js'

/** Mounted only after the review page has verified the current administrator. */
export function createUserAdminPanel(box, base) {
  let page = null, loading = false, mutating = false, request = 0, timer = null, pending = null, opener = null
  const search = node('input', '', { id: 'user-admin-search', type: 'search', maxlength: 200, placeholder: c('昵称、用户名或用户编号', 'Display name, handle or user ID'), autocomplete: 'off' })
  const status = select([['all', c('全部用户', 'All users')], ['active', c('正常', 'Active')], ['banned', c('已封禁', 'Banned')]], { id: 'user-admin-status' })
  const submit = node('button', c('搜索', 'Search'), { type: 'submit', class: 'btn' })
  const controls = node('form', '', { class: 'user-admin-controls', role: 'search' })
  controls.append(field(c('搜索用户', 'Search users'), search), field(c('账号状态', 'Account status'), status), submit)
  const message = node('p', '', { id: 'user-admin-message', class: 'community-message', role: 'status', 'aria-live': 'polite' })
  const list = node('div', '', { id: 'user-admin-list', class: 'community-list user-admin-list' })
  const previous = node('button', c('上一页', 'Previous'), { id: 'user-admin-prev', type: 'button', class: 'btn' })
  const next = node('button', c('下一页', 'Next'), { id: 'user-admin-next', type: 'button', class: 'btn' })
  const range = node('span', '', { class: 'hint', 'aria-live': 'polite' })
  const paging = node('div', '', { class: 'community-actions' })
  paging.append(previous, range, next)
  box.append(node('h2', c('用户管理', 'User management')), node('p', c('封禁会结束现有登录，并阻止再次登录。解封后，用户需要重新登录；账号和作品会保留。', 'Banning ends existing sessions and blocks further sign-ins. After being unbanned, the user must sign in again. Accounts and works are retained.'), { class: 'hint' }), controls, message, list, paging)

  const dialog = node('dialog', '', { id: 'user-admin-dialog', class: 'modal', 'aria-labelledby': 'user-admin-dialog-title', 'aria-describedby': 'user-admin-dialog-description' })
  const form = node('form', '', { class: 'modal-box', method: 'dialog' })
  const title = node('h2', '', { id: 'user-admin-dialog-title' })
  const description = node('p', '', { id: 'user-admin-dialog-description', class: 'hint user-admin-detail' })
  const reason = node('textarea', '', { id: 'user-admin-reason', rows: 3, minlength: 2, maxlength: 500 })
  const reasonField = field(c('操作原因（2–500 字）', 'Reason (2–500 characters)'), reason)
  const confirmedReason = node('p', '', { class: 'user-admin-detail', hidden: '' })
  const confirmId = node('input', '', { id: 'user-admin-confirm-id', type: 'text', inputmode: 'numeric', maxlength: 16, autocomplete: 'off' })
  const idField = field(c('输入完整的用户编号确认删除', 'Enter the full user ID to confirm deletion'), confirmId)
  const error = node('p', '', { class: 'err', role: 'alert', hidden: '' })
  const cancel = node('button', c('取消', 'Cancel'), { type: 'button', class: 'btn ghost' })
  const confirm = node('button', '', { id: 'user-admin-confirm', type: 'submit', class: 'btn primary' })
  const actions = node('div', '', { class: 'row' })
  actions.append(cancel, confirm)
  form.append(title, description, reasonField, confirmedReason, idField, error, actions)
  dialog.append(form)
  box.append(dialog)

  const displayName = user => user.name?.trim() || user.nickname?.trim() || user.login
  const labels = {
    ban: c('封禁', 'Ban'),
    unban: c('解封', 'Unban'),
    'revoke-sessions': c('退出所有设备', 'Sign out all devices'),
    delete: c('删除账号', 'Delete account'),
  }
  const descriptions = {
    ban: c('结束该用户在所有设备上的登录，并阻止再次登录。', 'Signs the user out on all devices and blocks further sign-ins.'),
    unban: c('允许该用户重新登录。已结束的登录不会恢复。', 'Allows the user to sign in again. Ended sessions will not be restored.'),
    'revoke-sessions': c('退出该用户在所有设备上的本站登录。用户仍可重新登录，账号和作品会保留。', 'Signs the user out of this site on all devices. They can sign in again, and keep their account and works.'),
    delete: c('永久删除该站内账号及其作品，并退出所有设备。用户仍可使用原登录方式重新注册。', 'Permanently deletes the site account and its works and signs the user out on all devices. They can register again with the same sign-in method.'),
  }
  const results = {
    ban: c('用户已封禁。', 'User banned.'),
    unban: c('用户已解封，需要重新登录。', 'User unbanned. They must sign in again.'),
    'revoke-sessions': c('该用户已退出所有设备。', 'The user was signed out on all devices.'),
    delete: c('账号已删除。', 'Account deleted.'),
  }
  function syncBusy() {
    const busy = loading || mutating
    box.setAttribute('aria-busy', String(busy))
    for (const control of [search, status, submit]) control.disabled = mutating
    previous.disabled = busy || !page || page.offset === 0
    next.disabled = busy || !page || page.offset + page.items.length >= page.total
    list.querySelectorAll('[data-user-action]').forEach(control => { control.disabled = busy || control.dataset.protected === 'true' })
    for (const control of [confirm, cancel, reason, confirmId]) control.disabled = mutating
    dialog.setAttribute('aria-busy', String(mutating))
  }
  function renderUser(user) {
    const article = node('article', '', { 'data-user-id': user.id })
    const heading = node('div', '', { class: 'user-admin-heading' })
    heading.append(node('h3', displayName(user)), node('span', user.banned ? c('已封禁', 'Banned') : c('正常', 'Active'), { class: 'badge' }))
    if (user.admin) heading.append(node('span', c('管理员', 'Administrator'), { class: 'badge' }))
    if (user.protected) heading.append(node('span', c('受保护账号', 'Protected account'), { class: 'badge' }))
    article.append(heading, node('p', c('用户编号 {id} · 用户名 @{login}', 'User ID {id} · Handle @{login}', { id: user.id, login: user.login }), { class: 'hint user-admin-detail' }))
    if (user.nickname && user.nickname !== displayName(user)) article.append(node('p', c('站内昵称：{nickname}', 'Site nickname: {nickname}', { nickname: user.nickname }), { class: 'hint user-admin-detail' }))
    const providerNames = { google: 'Google', github: 'GitHub', x: 'X', firebase: c('邮箱', 'Email') }
    article.append(node('p', c('登录方式：{providers} · 有效会话：{count}', 'Sign-in methods: {providers} · Active sessions: {count}', { providers: user.providers.map(provider => providerNames[provider] || provider).join(' / ') || c('未记录', 'Not recorded'), count: user.activeSessionCount }), { class: 'hint' }), node('p', c('注册：{created} · 最近登录：{last}', 'Registered: {created} · Last sign-in: {last}', { created: fmtDate(user.createdAt), last: user.lastLoginAt ? fmtDate(user.lastLoginAt) : c('暂无记录', 'Not recorded') }), { class: 'hint' }))
    if (user.banned) article.append(node('p', c('封禁原因：{reason}', 'Ban reason: {reason}', { reason: user.banReason || c('未说明', 'Not specified') }), { class: 'user-admin-detail' }), node('p', c('封禁时间：{date}', 'Banned on: {date}', { date: user.bannedAt ? fmtDate(user.bannedAt) : c('未记录', 'Not recorded') }), { class: 'hint' }))
    const rowActions = node('div', '', { class: 'community-actions' })
    for (const action of [user.banned ? 'unban' : 'ban', 'revoke-sessions', 'delete']) {
      const label = labels[action]
      const control = node('button', label, { type: 'button', class: 'btn', 'data-user-action': action, 'data-protected': String(user.protected), 'aria-label': c('{action}：{name}', '{action}: {name}', { action: label, name: displayName(user) }) })
      control.disabled = user.protected
      if (user.protected) control.title = c('不能对自己或其他管理员执行此操作。', 'This action is unavailable for yourself or other administrators.')
      control.onclick = () => openDialog(user, action, control)
      rowActions.append(control)
    }
    article.append(rowActions)
    return article
  }
  function openDialog(user, action, control) {
    if (loading || mutating || user.protected) return
    const needsReason = action === 'ban' || action === 'delete'
    pending = { user, action, needsReason, confirmed: false, note: '' }
    opener = control
    title.textContent = c('{action}：{name}', '{action}: {name}', { action: labels[action], name: displayName(user) })
    description.textContent = c('用户编号 {id}（@{login}）。{description}', 'User ID {id} (@{login}). {description}', { id: user.id, login: user.login, description: descriptions[action] })
    reasonField.hidden = !needsReason
    reason.required = needsReason
    reason.value = ''
    confirmedReason.hidden = true
    confirmedReason.textContent = ''
    idField.hidden = true
    confirmId.required = false
    confirmId.value = ''
    error.hidden = true
    error.textContent = ''
    confirm.textContent = c('继续确认', 'Continue to confirmation')
    dialog.showModal()
    if (needsReason) reason.focus()
    else cancel.focus()
  }
  cancel.onclick = () => { if (!mutating) dialog.close() }
  dialog.addEventListener('cancel', event => { if (mutating) event.preventDefault() })
  dialog.addEventListener('close', () => { pending = null; if (opener?.isConnected) opener.focus() })
  form.onsubmit = async event => {
    event.preventDefault()
    if (!pending || mutating) return
    const { user, action, needsReason, confirmed } = pending
    error.hidden = true
    if (!confirmed) {
      const note = reason.value.trim()
      if (needsReason && (note.length < 2 || note.length > 500)) {
        error.textContent = c('请填写 2 至 500 字的原因。', 'Enter a reason between 2 and 500 characters.')
        error.hidden = false
        reason.focus()
        return
      }
      pending.confirmed = true
      pending.note = note
      title.textContent = c('确认{action}：{name}', 'Confirm: {action} for {name}', { action: labels[action], name: displayName(user) })
      reason.required = false
      reasonField.hidden = true
      confirmedReason.textContent = c('操作原因：{reason}', 'Reason: {reason}', { reason: note })
      confirmedReason.hidden = !needsReason
      idField.hidden = action !== 'delete'
      confirmId.required = action === 'delete'
      confirm.textContent = c('确认{action}', 'Confirm {action}', { action: labels[action] })
      if (action === 'delete') confirmId.focus()
      else cancel.focus()
      return
    }
    if (action === 'delete' && confirmId.value !== String(user.id)) {
      error.textContent = c('请输入完整的用户编号确认删除。', 'Enter the full user ID to confirm deletion.')
      error.hidden = false
      confirmId.focus()
      return
    }
    const payload = needsReason ? { reason: pending.note } : {}
    if (action === 'delete') payload.confirm = confirmId.value
    mutating = true
    syncBusy()
    try {
      await api(base, `api/admin/users/${encodeURIComponent(user.id)}/${action}`, { method: 'POST', json: payload })
      dialog.close()
      await load(page?.offset || 0, results[action])
    } catch (failure) { error.textContent = failure.message; error.hidden = false }
    finally { mutating = false; syncBusy() }
  }
  controls.onsubmit = event => { event.preventDefault(); if (!mutating) { clearTimeout(timer); load(0) } }
  search.oninput = () => {
    if (mutating) return
    clearTimeout(timer); ++request; loading = true; syncBusy()
    message.textContent = c('正在读取用户…', 'Loading users…')
    timer = setTimeout(() => load(0), 250)
  }
  status.onchange = () => { if (!mutating) { clearTimeout(timer); load(0) } }
  previous.onclick = () => { if (!loading && !mutating && page) load(Math.max(0, page.offset - page.limit)) }
  next.onclick = () => { if (!loading && !mutating && page) load(page.offset + page.limit) }

  async function load(offset = page?.offset || 0, success = '') {
    clearTimeout(timer)
    const current = ++request, query = search.value.trim(), filter = status.value
    if (query.length > 200) { loading = false; message.textContent = c('搜索内容最多 200 字。', 'Search text must not exceed 200 characters.'); syncBusy(); return }
    loading = true; message.textContent = c('正在读取用户…', 'Loading users…'); syncBusy()
    try {
      const params = new URLSearchParams({ q: query, status: filter, limit: '20', offset: String(offset) })
      const result = await api(base, `api/admin/users?${params}`)
      if (current !== request) return
      if (!result.items.length && result.offset > 0) { await load(result.total ? Math.floor((result.total - 1) / result.limit) * result.limit : 0, success); return }
      page = result
      list.replaceChildren(...result.items.map(renderUser))
      range.textContent = result.total ? c('{start}–{end} / {total}', '{start}–{end} of {total}', { start: result.offset + 1, end: result.offset + result.items.length, total: result.total }) : ''
      message.textContent = [success, result.items.length ? c('共 {count} 位用户。', '{count} users in total.', { count: result.total }) : c('没有符合条件的用户。', 'No users match these filters.')].filter(Boolean).join(' ')
    } catch (failure) {
      if (current !== request) return
      page = null; list.replaceChildren(); range.textContent = ''
      message.textContent = [success, failure.message].filter(Boolean).join(' ')
    } finally { if (current === request) { loading = false; syncBusy() } }
  }
  syncBusy()
  return { load }
}
