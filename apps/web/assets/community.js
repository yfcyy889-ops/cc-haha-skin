import { api, copy, fmtDate, getApi, getMe, getMeTransientError, hasTransientHealthError, IS_LOCAL, openLogin, themeName, toast } from './site.js'
import { button, c, field, moreButton, node, select } from './community-i18n.js'

export async function requireLogin(base) {
  const user = await getMe(base)
  if (!user) {
    const transient = getMeTransientError()
    if (transient) {
      toast(transient.message || c('网络或登录服务暂时不可用，请稍后重试。', 'Network or sign-in service is temporarily unavailable. Please try again.'))
      return null
    }
    await openLogin(base, c('登录后可以点赞、收藏和参与讨论。', 'Sign in to like, save and join the discussion.'))
  }
  return user
}

export function dialog(title) {
  const element = node('dialog', '', { class: 'modal', 'aria-label': title })
  const box = node('div', '', { class: 'modal-box' })
  box.append(node('h2', title))
  element.append(box)
  document.body.append(element)
  element.addEventListener('close', () => element.remove())
  box.append(button(c('关闭', 'Close'), () => element.close(), { class: 'btn ghost' }))
  element.showModal()
  return { element, box }
}

export async function mountSocial(entry, base) {
  if (!entry.id || !['official', 'community'].includes(entry.kind) || !(await getApi(base))) return
  const row = document.querySelector('#socialRow')
  const like = document.querySelector('#like'), favorite = document.querySelector('#fav')
  const stats = document.querySelector('#stats')
  let liked = false, favorited = false
  const paint = value => {
    liked = Boolean(value.liked)
    const count = value.likes || 0
    const label = c(liked ? '已点赞 · {n}' : '点赞 · {n}', liked ? 'Liked · {n}' : 'Like · {n}', { n: count })
    like.setAttribute('aria-pressed', String(liked))
    like.setAttribute('aria-label', label)
    like.title = label
    const num = like.querySelector('.ic-n')
    if (num) num.textContent = String(count)
    else like.textContent = label
    stats.textContent = c('{likes} 赞 · {downloads} 下载 · {views} 浏览', '{likes} likes · {downloads} downloads · {views} views', value)
    stats.hidden = false
  }
  const paintFavorite = on => {
    favorited = on
    const label = c(on ? '已收藏' : '收藏', on ? 'Saved' : 'Save')
    favorite.setAttribute('aria-pressed', String(on))
    favorite.setAttribute('aria-label', label)
    favorite.title = label
    if (!favorite.querySelector('svg')) favorite.textContent = label
  }
  try {
    const initial = await api(base, `api/themes/${encodeURIComponent(entry.id)}/stats`)
    paint(initial.stats); paintFavorite(initial.favorited)
    // Only a loaded detail counts as a view. Cards and rankings never call this.
    const viewed = await api(base, `api/themes/${encodeURIComponent(entry.id)}/view`, { method: 'POST' })
    paint({ ...viewed.stats, liked })
  } catch (error) { toast(error.message); return }
  row.hidden = false
  like.onclick = async () => {
    if (!(await requireLogin(base))) return
    like.disabled = true
    try { paint((await api(base, `api/themes/${encodeURIComponent(entry.id)}/like`, { method: liked ? 'DELETE' : 'PUT' })).stats) }
    catch (error) { toast(error.message) } finally { like.disabled = false }
  }
  favorite.onclick = async () => {
    if (!(await requireLogin(base))) return
    favorite.disabled = true
    try { paintFavorite((await api(base, `api/themes/${encodeURIComponent(entry.id)}/favorite`, { method: favorited ? 'DELETE' : 'PUT' })).favorited) }
    catch (error) { toast(error.message) } finally { favorite.disabled = false }
  }
  const addLabel = c('加入合集', 'Add to collection')
  const add = button('', async () => {
    const user = await requireLogin(base)
    if (user) await collectionPicker(entry.id, base, user.id)
  }, { id: 'addCollection', class: 'icon-act', 'aria-label': addLabel, title: addLabel })
  add.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 6.5a2 2 0 0 1 2-2h4.2l2 2h6.8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10Z"/><path d="M12 10.5v5M9.5 13h5"/></svg>'
  row.append(add)
  if (entry.kind === 'official') document.querySelector('#download').addEventListener('click', () => {
    // Community ZIP responses count their own downloads; never count them here.
    api(base, `api/themes/${encodeURIComponent(entry.id)}/download`, { method: 'POST' }).then(result => paint({ ...result.stats, liked })).catch(() => {})
  })
  mountComments(entry.id, base).catch(error => toast(error.message))
}

async function collectionPicker(workId, base, ownerId) {
  const { box } = dialog(c('加入合集', 'Add to collection'))
  const list = node('div', '', { class: 'community-list' })
  const message = node('p', '', { role: 'status', class: 'community-message' })
  let offset = 0, reqSeq = 0, loading = false
  const more = moreButton(() => load())
  box.append(list, message, more, node('a', c('创建或管理合集', 'Create or manage collections'), { href: base + 'collections/' }))
  async function load() {
    if (loading) return
    const seq = ++reqSeq
    loading = true; more.disabled = true
    try {
      const result = await api(base, `api/collections?ownerId=${encodeURIComponent(ownerId)}&limit=20&offset=${offset}`)
      if (seq !== reqSeq) return
      for (const collection of result.items) {
        let included = collection.workIds.includes(workId)
        const control = button(collection.title, async () => {
          try {
            const response = await api(base, `api/collections/${encodeURIComponent(collection.id)}/items/${encodeURIComponent(workId)}`, { method: included ? 'DELETE' : 'PUT' })
            included = response.collection.workIds.includes(workId)
            control.setAttribute('aria-pressed', String(included))
          } catch (error) { message.textContent = error.message }
        }, { 'data-collection-item': collection.id, 'aria-pressed': String(included) })
        list.append(control)
      }
      offset += result.items.length
      more.hidden = offset >= result.total
      if (!offset) message.textContent = c('还没有合集。先创建一个，再把作品放进来。', 'Create a collection before adding works.')
    } catch (error) { if (seq === reqSeq) message.textContent = error.message }
    finally { if (seq === reqSeq) { loading = false; more.disabled = false } }
  }
  await load()
}

async function mountComments(workId, base) {
  const box = document.querySelector('#comments')
  if (!box) return
  box.hidden = false
  box.append(node('h2', c('讨论', 'Discussion')))
  const form = node('form', '', { class: 'community-form' })
  const body = node('textarea', '', { id: 'commentBody', maxlength: 1000, required: '', rows: 3 })
  const message = node('p', '', { role: 'status', class: 'community-message' })
  const send = node('button', c('发表评论', 'Post comment'), { type: 'submit', class: 'btn', id: 'commentSend' })
  form.append(field(c('评论（纯文本，最多 1000 字）', 'Comment (plain text, up to 1,000 characters)'), body), send)
  const list = node('div', '', { class: 'community-list', 'aria-live': 'polite' })
  let offset = 0, reqSeq = 0, loading = false
  const more = moreButton(() => load(false))
  const user = await getMe(base)
  box.append(form, message, list, more)
  form.onsubmit = async event => {
    event.preventDefault()
    if (send.disabled) return
    if (!(await requireLogin(base))) return
    send.disabled = true
    try {
      await api(base, `api/themes/${encodeURIComponent(workId)}/comments`, { method: 'POST', json: { body: body.value } })
      body.value = ''; await load(true)
    } catch (error) { message.textContent = error.message } finally { send.disabled = false }
  }
  async function load(reset = false) {
    if (!reset && loading) return
    const seq = ++reqSeq
    if (reset) { offset = 0; list.replaceChildren() }
    loading = true; more.disabled = true
    try {
      const result = await api(base, `api/themes/${encodeURIComponent(workId)}/comments?limit=20&offset=${offset}`)
      if (seq !== reqSeq) return
      for (const comment of result.items) {
        const item = node('article')
        const head = node('div', '', { class: 'comment-head' })
        head.append(node('a', comment.author.nickname, { href: `${base}author/?id=${encodeURIComponent(comment.authorId)}` }), node('time', fmtDate(comment.createdAt), { datetime: comment.createdAt }))
        item.append(head, node('p', comment.body, { class: 'comment-body' }))
        const actions = node('div', '', { class: 'community-actions' })
        if (user && (user.id === comment.authorId || user.admin)) actions.append(button(c('删除', 'Delete'), async () => {
          const btns = [...actions.querySelectorAll('button')]
          btns.forEach(b => { b.disabled = true })
          try { await api(base, `api/comments/${encodeURIComponent(comment.id)}`, { method: 'DELETE' }); await load(true) }
          catch (error) { message.textContent = error.message; btns.forEach(b => { b.disabled = false }) }
        }, { class: 'btn ghost', 'data-comment-delete': comment.id }))
        actions.append(button(c('举报', 'Report'), async () => {
          if (!(await requireLogin(base))) return
          const { box: report, element } = dialog(c('举报评论', 'Report comment'))
          const reason = select([['spam', c('垃圾信息', 'Spam')], ['abuse', c('骚扰或不当内容', 'Abuse or inappropriate content')], ['privacy', c('隐私或版权', 'Privacy or copyright')], ['other', c('其他', 'Other')]])
          const detail = node('textarea', '', { maxlength: 1000, rows: 3 })
          const errorNote = node('p', '', { class: 'err', role: 'status' })
          let submitting = false
          element.addEventListener('cancel', ev => { if (submitting) ev.preventDefault() })
          report.append(field(c('原因', 'Reason'), reason), field(c('说明', 'Details'), detail), errorNote, button(c('提交举报', 'Submit report'), async () => {
            if (submitting) return
            submitting = true; reason.disabled = true; detail.disabled = true
            try { await api(base, `api/comments/${encodeURIComponent(comment.id)}/reports`, { method: 'POST', json: { reason: reason.value, detail: detail.value } }); element.close(); toast(c('举报已提交。', 'Report submitted.')) }
            catch (error) { errorNote.textContent = error.message }
            finally { submitting = false; reason.disabled = false; detail.disabled = false }
          }))
        }, { class: 'btn ghost' }))
        item.append(actions); list.append(item)
      }
      offset += result.items.length
      more.hidden = offset >= result.total
      message.textContent = offset ? '' : c('还没有评论。', 'No comments yet.')
    } catch (error) { if (seq === reqSeq) message.textContent = error.message }
    finally { if (seq === reqSeq) { loading = false; more.disabled = false } }
  }
  await load(true)
}

export async function mountRankings(base, catalog, health) {
  const box = document.querySelector('#rankings')
  box.hidden = false
  box.append(node('h2', c('排行榜', 'Rankings')))
  const params = new URLSearchParams(location.search)
  const periods = [['day', c('日榜', 'Today')], ['week', c('周榜', 'This week')], ['month', c('月榜', 'This month')], ['all', c('总榜', 'All time')]]
  const metrics = [['combined', c('综合', 'Combined')], ['likes', c('点赞', 'Likes')], ['downloads', c('下载', 'Downloads')], ['views', c('浏览', 'Views')]]
  const period = select(periods, { id: 'rankPeriod' }), metric = select(metrics, { id: 'rankMetric' })
  period.value = periods.some(([value]) => value === params.get('period')) ? params.get('period') : 'day'
  metric.value = metrics.some(([value]) => value === params.get('metric')) ? params.get('metric') : 'combined'
  const controls = node('div', '', { class: 'community-controls' })
  controls.append(field(c('时间', 'Period'), period), field(c('指标', 'Metric'), metric))
  controls.append(button(c('复制榜单链接', 'Copy ranking link'), () => copy(new URL('#rankings', location.href).href, c('榜单链接已复制。', 'Ranking link copied.'))))
  const table = node('table', '', { class: 'rank-table' })
  const head = node('tr')
  ;['#', c('作品', 'Work'), c('赞', 'Likes'), c('下载', 'Downloads'), c('浏览', 'Views'), c('得分', 'Score')].forEach((label, index) => head.append(node('th', label, { scope: 'col', class: index === 5 ? 'rank-score' : null })))
  const thead = node('thead'); thead.append(head)
  const body = node('tbody'); table.append(thead, body)
  const scroll = node('div', '', { class: 'rank-scroll' }); scroll.append(table)
  const note = node('p', '', { class: 'rank-notes' }), message = node('p', '', { role: 'status' })
  const more = moreButton(() => load(false))
  const retry = button(c('重试', 'Retry'), () => load(offset === 0), { hidden: '' })
  scroll.hidden = true
  box.append(controls, scroll, message, retry, more, note)
  const known = new Map(catalog.themes.map(entry => [entry.id, entry]))
  let offset = 0, request = 0
  period.onchange = metric.onchange = () => load(true)
  async function load(reset) {
    const version = ++request
    if (reset) {
      offset = 0
      body.replaceChildren()
      scroll.hidden = true
      note.textContent = ''
      delete box.dataset.period
      delete box.dataset.metric
    }
    retry.hidden = more.hidden = true
    message.textContent = c('正在读取榜单…', 'Loading rankings…')
    const p = period.value, m = metric.value
    try {
      const result = await api(base, `api/rankings?period=${p}&metric=${m}&limit=20&offset=${offset}`)
      if (version !== request) return
      const rows = document.createDocumentFragment()
      for (const rank of result.items) {
        let entry = known.get(rank.workId)
        if (!entry && rank.workId.startsWith('t-')) {
          try { entry = (await api(base, `api/themes/${encodeURIComponent(rank.workId)}`)).theme; known.set(rank.workId, entry) } catch { /* stable ID remains a useful link */ }
        }
        if (version !== request) return
        const row = node('tr'), work = node('td')
        work.append(node('a', entry ? themeName(entry) : rank.workId, { href: `${base}theme/?id=${encodeURIComponent(rank.workId)}` }))
        row.append(node('td', String(rank.rank)), work, ...['likes', 'downloads', 'views'].map(key => node('td', String(rank[key]))), node('td', Number(rank.score).toFixed(2), { class: 'rank-score' }))
        rows.append(row)
      }
      body.append(rows)
      offset += result.items.length
      scroll.hidden = offset === 0
      controls.hidden = false
      more.hidden = offset >= result.total
      message.textContent = offset ? '' : c('这个时间范围还没有记录。', 'No records in this period yet.')
      const date = value => new Date(value).toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short', hour12: false })
      const range = result.start ? `${date(result.start)} – ${result.end ? date(result.end) : c('现在', 'now')}` : c('全部累计', 'All recorded activity')
      note.textContent = c('北京时间；周一开始的自然周、自然月。范围：{range}。统计始于 {since}；此前缺失的浏览、点赞及周期记录未补算。综合分 = 5×ln(1+赞) + 3×ln(1+下载) + ln(1+浏览)。上表保留原始次数。', 'Beijing time; calendar weeks start Monday. Range: {range}. Tracking since {since}; missing earlier views, likes and period activity are not reconstructed. Combined score = 5×ln(1+likes) + 3×ln(1+downloads) + ln(1+views). Raw counts appear above.', { range, since: date(result.trackingSince) })
      box.dataset.period = p; box.dataset.metric = m
      const url = new URL(location.href); url.searchParams.set('period', p); url.searchParams.set('metric', m); history.replaceState(null, '', url)
    } catch {
      if (version !== request) return
      message.textContent = c('暂时无法读取榜单，请重试。', 'Rankings could not be loaded. Please try again.')
      retry.hidden = false
    }
  }
  if (health) {
    await load(true)
  } else {
    controls.hidden = true
    const localPreview = IS_LOCAL && !hasTransientHealthError()
    message.textContent = localPreview
      ? c('本机预览未连接社区统计，无法显示排行榜。', 'This local preview is not connected to community statistics.')
      : c('暂时无法读取榜单，请重试。', 'Rankings could not be loaded. Please try again.')
    retry.hidden = localPreview
  }
}
