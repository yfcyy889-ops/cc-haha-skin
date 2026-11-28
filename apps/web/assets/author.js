import { api, gate, renderChrome, themeCard, toast } from './site.js'
import { button, c, moreButton, node } from './community-i18n.js'
import { requireLogin } from './community.js'
import { mountFollows } from './community-profile.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'author' })
const $ = s => document.querySelector(s)
const params = new URLSearchParams(location.search)

const ctx = await gate(BASE)
if (ctx) {
  try {
    let id = params.get('id')
    if (!id) id = (await api(BASE, `api/users/${encodeURIComponent(params.get('login') || '')}`)).user.id
    const { profile } = await api(BASE, `api/profiles/${encodeURIComponent(id)}`)
    document.title = `${profile.nickname} · cc-haha-skin`
    const prof = $('#prof'), text = node('div')
    if (profile.avatarUrl) prof.append(node('img', '', { src: profile.avatarUrl, alt: '', width: 64, height: 64 }))
    else prof.append(node('span', profile.nickname.slice(0, 1).toUpperCase(), { class: 'avatar', 'aria-hidden': 'true' }))
    text.append(node('h1', profile.nickname), node('p', '@' + profile.login), node('p', profile.bio, { class: 'profile-bio' }))
    prof.append(text); prof.hidden = false
    const actions = node('div', '', { class: 'community-actions profile-actions' }), counts = node('p')
    const paint = value => { counts.textContent = c('{followers} 位粉丝 · 关注 {following} 人', '{followers} followers · Following {following}', value) }
    paint(profile); actions.append(counts)
    if (ctx.user?.id !== profile.id) {
      let followed = profile.followed
      let followBusy = false
      const follow = button('', async () => {
        if (followBusy) return
        if (!(await requireLogin(BASE))) return
        followBusy = true
        try {
          const result = await api(BASE, `api/profiles/${encodeURIComponent(profile.id)}/follow`, { method: followed ? 'DELETE' : 'PUT' })
          followed = result.profile.followed; paint(result.profile); paintFollow()
        } catch (error) { toast(error.message) }
        finally { followBusy = false }
      }, { id: 'followAuthor', 'aria-pressed': String(followed) })
      const paintFollow = () => { follow.textContent = c(followed ? '已关注' : '关注作者', followed ? 'Following' : 'Follow author'); follow.setAttribute('aria-pressed', String(followed)) }
      paintFollow(); actions.append(follow)
    } else actions.append(node('a', c('编辑资料', 'Edit profile'), { class: 'btn', href: BASE + 'me/#profile' }))
    actions.append(node('a', c('作者的公开合集', 'Public collections'), { href: `${BASE}collections/?ownerId=${encodeURIComponent(profile.id)}` }))
    prof.after(actions)
    let offset = 0, worksSeq = 0, worksLoading = false
    const more = moreButton(loadWorks), message = node('p', '', { role: 'status' })
    $('#themes').after(message, more)
    async function loadWorks() {
      if (worksLoading) return
      const seq = ++worksSeq
      worksLoading = true; more.disabled = true
      try {
        const result = await api(BASE, `api/themes?ownerId=${encodeURIComponent(profile.id)}&limit=24&offset=${offset}`)
        if (seq !== worksSeq) return
        const themes = result.themes.filter(entry => entry.ownerId === profile.id || (!entry.ownerId && entry.author === profile.login))
        $('#themes').append(...themes.map(entry => themeCard(entry, { base: BASE, order: Object.keys(entry.tokens.light) })))
        offset += result.themes.length; more.hidden = offset >= result.total
        $('#none').hidden = $('#themes').childElementCount > 0
        message.textContent = ''
      } catch (error) { if (seq === worksSeq) message.textContent = error.message }
      finally { if (seq === worksSeq) { worksLoading = false; more.disabled = false } }
    }
    await loadWorks()
    const follows = node('section', '', { class: 'community-section' })
    follows.append(node('h2', c('关注与粉丝', 'Following and followers')))
    $('#main').append(follows)
    await mountFollows(follows, profile.id, BASE)
  } catch (e) {
    $('#none').textContent = e.status === 404 ? c('没有这位作者。', 'Author not found.') : e.message
    $('#none').hidden = false
  }
}
