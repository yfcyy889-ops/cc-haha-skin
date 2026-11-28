import { api, fmtDate } from './site.js'
import { button, c, field, moreButton, node } from './community-i18n.js'

export async function mountProfileEditor(box, user, base) {
  const message = node('p', '', { id: 'profileMessage', class: 'community-message', role: 'status' })
  try {
    const { profile } = await api(base, `api/profiles/${user.id}`)
    const form = node('form', '', { class: 'community-form' })
    const nickname = node('input', '', { id: 'nickname', type: 'text', maxlength: 300, required: '', value: profile.nickname })
    const bio = node('textarea', profile.bio, { id: 'bio', maxlength: 300, rows: 3 })
    const save = node('button', c('保存资料', 'Save profile'), { id: 'profileSave', type: 'submit', class: 'btn' })
    form.append(field(c('昵称', 'Display name'), nickname), field(c('简介', 'Bio'), bio), save)
    box.append(form, message, node('a', c('查看我的作者页', 'View my profile'), { href: `${base}author/?id=${user.id}` }))
    form.onsubmit = async event => {
      event.preventDefault(); save.disabled = true
      try { await api(base, 'api/me/profile', { method: 'PATCH', json: { nickname: nickname.value, bio: bio.value } }); message.textContent = c('资料已保存。', 'Profile saved.') }
      catch (error) { message.textContent = error.message } finally { save.disabled = false }
    }
  } catch (error) { message.textContent = error.message; box.append(message) }
}

export function mountNotifications(box, base) {
  const list = node('div', '', { class: 'community-list' }), message = node('p', '', { role: 'status' })
  let offset = 0, reqSeq = 0, loading = false
  const more = moreButton(() => load(false))
  box.append(list, message, more)
  async function load(reset = false) {
    if (!reset && loading) return
    const seq = ++reqSeq
    if (reset) { offset = 0; list.replaceChildren() }
    loading = true; more.disabled = true
    try {
      const result = await api(base, `api/me/notifications?limit=20&offset=${offset}`)
      if (seq !== reqSeq) return
      for (const notification of result.items) {
        const article = node('article')
        article.append(node('a', c('作品收到新评论', 'New comment on your work'), { href: `${base}theme/?id=${encodeURIComponent(notification.workId)}#comments` }), node('p', notification.body, { class: 'comment-body' }), node('time', fmtDate(notification.createdAt), { datetime: notification.createdAt, class: 'hint' }))
        if (!notification.readAt) article.append(button(c('标为已读', 'Mark as read'), async control => {
          try { await api(base, `api/me/notifications/${encodeURIComponent(notification.id)}/read`, { method: 'PUT' }); control.remove() }
          catch (error) { message.textContent = error.message }
        }))
        list.append(article)
      }
      offset += result.items.length; more.hidden = offset >= result.total
      message.textContent = offset ? '' : c('暂无通知。', 'No notifications yet.')
    } catch (error) { if (seq === reqSeq) message.textContent = error.message }
    finally { if (seq === reqSeq) { loading = false; more.disabled = false } }
  }
  return load(true)
}

export function mountFollows(box, userId, base) {
  const controls = node('div', '', { class: 'community-actions' })
  const list = node('div', '', { class: 'community-list' }), message = node('p', '', { role: 'status' })
  let direction = 'followers', offset = 0, request = 0, loading = false
  const more = moreButton(() => load(false))
  const choices = [['followers', c('粉丝', 'Followers')], ['following', c('关注', 'Following')]].map(([value, label]) => button(label, () => { direction = value; return load(true) }, { 'aria-pressed': String(value === direction), 'data-direction': value }))
  controls.append(...choices); box.append(controls, list, message, more)
  async function load(reset) {
    if (!reset && loading) return
    const version = ++request
    if (reset) { offset = 0; list.replaceChildren() }
    loading = true; more.disabled = true
    choices.forEach(choice => choice.setAttribute('aria-pressed', String(choice.dataset.direction === direction)))
    try {
      const result = await api(base, `api/profiles/${encodeURIComponent(userId)}/${direction}?limit=20&offset=${offset}`)
      if (version !== request) return
      list.append(...result.items.map(profile => node('a', profile.nickname, { href: `${base}author/?id=${encodeURIComponent(profile.id)}` })))
      offset += result.items.length; more.hidden = offset >= result.total
      message.textContent = offset ? '' : c('暂无记录。', 'No records yet.')
    } catch (error) { if (version === request) message.textContent = error.message }
    finally { if (version === request) { loading = false; more.disabled = false } }
  }
  return load(true)
}
