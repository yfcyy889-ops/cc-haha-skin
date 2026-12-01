import { api, copy, getApi, getMe, hasTransientHealthError, initAccount, loadCatalog, renderChrome, themeCard, toast } from './site.js'
import { button, c, field, moreButton, node, select } from './community-i18n.js'
import { dialog, requireLogin } from './community.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'collections' })
document.querySelector('.skip').textContent = c('跳到正文', 'Skip to content')
const header = document.querySelector('#collectionHeader'), content = document.querySelector('#collectionContent'), message = document.querySelector('#collectionMessage')
const params = new URLSearchParams(location.search)
let user, catalog
let viewSeq = 0
let hadTransientHealthError = false
async function boot() {
  message.className = 'loading'
  message.textContent = c('正在读取合集…', 'Loading collections…')
  try {
    if (!(await getApi(BASE))) {
      message.className = ''
      if (hasTransientHealthError()) {
        hadTransientHealthError = true
        message.replaceChildren(
          node('span', c('网络或后端服务暂时不可用，请稍后重试。', 'Network or backend service is temporarily unavailable. Please retry shortly.')),
          ' ',
          button(c('重试', 'Retry'), () => boot(), { class: 'btn ghost' }),
        )
      } else {
        message.textContent = c('连接网站后可用。', 'Available with the website backend.')
      }
    } else {
      if (hadTransientHealthError) {
        hadTransientHealthError = false
        initAccount(BASE, 'collections')
      }
      user = await getMe(BASE)
      catalog = await loadCatalog(BASE, { community: false })
      if (params.get('id')) await showCollection(params.get('id'))
      else await showList()
    }
  } catch (error) { message.className = ''; message.textContent = error.message }
}
await boot()

async function showList() {
  const myView = ++viewSeq
  const ownerId = params.get('ownerId') || user?.id
  document.title = c('合集 · cc-haha-skin', 'Collections · cc-haha-skin')
  header.replaceChildren(node('h1', c(ownerId && Number(ownerId) === user?.id ? '我的合集' : '公开合集', ownerId && Number(ownerId) === user?.id ? 'My collections' : 'Public collections')))
  header.append(button(c('新建合集', 'New collection'), async () => {
    if (await requireLogin(BASE)) editCollection(null, () => showList())
  }, { id: 'collectionNew' }))
  const list = node('div', '', { class: 'community-list' })
  let offset = 0, reqSeq = 0, loading = false
  const more = moreButton(() => load())
  content.replaceChildren(list, more)
  async function load() {
    if (loading) return
    const seq = ++reqSeq
    loading = true; more.disabled = true
    try {
      const query = new URLSearchParams({ limit: '20', offset: String(offset) })
      if (ownerId) query.set('ownerId', ownerId)
      const result = await api(BASE, 'api/collections?' + query)
      if (seq !== reqSeq || myView !== viewSeq) return
      for (const collection of result.items) {
        const item = node('article')
        item.append(node('a', collection.title, { class: 'collection-link', href: `?id=${encodeURIComponent(collection.id)}` }), node('p', collection.description, { class: 'collection-description' }), node('p', c('{visibility} · {n} 件作品', '{visibility} · {n} works', { visibility: collection.visibility === 'private' ? c('私有', 'Private') : c('公开', 'Public'), n: collection.workIds.length }), { class: 'hint' }))
        if (collection.ownerId === user?.id) item.append(button(c('编辑', 'Edit'), () => editCollection(collection, () => showList()), { class: 'btn ghost' }))
        list.append(item)
      }
      offset += result.items.length; more.hidden = offset >= result.total
      message.className = ''
      message.textContent = offset ? '' : c('还没有合集。', 'No collections yet.')
    } catch (error) { if (seq === reqSeq && myView === viewSeq) { message.className = ''; message.textContent = error.message } }
    finally { if (seq === reqSeq && myView === viewSeq) { loading = false; more.disabled = false } }
  }
  await load()
}

function editCollection(collection, done) {
  const { box, element } = dialog(c(collection ? '编辑合集' : '新建合集', collection ? 'Edit collection' : 'New collection'))
  const form = node('form', '', { class: 'community-form' })
  const title = node('input', '', { type: 'text', id: 'collectionTitle', maxlength: 80, required: '', value: collection?.title || '' })
  const description = node('textarea', collection?.description || '', { rows: 3, maxlength: 500 })
  const visibility = select([['private', c('私有（仅自己）', 'Private (only you)')], ['public', c('公开（任何人可查看）', 'Public (anyone can view)')]], { id: 'collectionVisibility' })
  visibility.value = collection?.visibility || 'private'
  const errorNote = node('p', '', { role: 'status', class: 'err' })
  const save = node('button', c('保存合集', 'Save collection'), { type: 'submit', class: 'btn primary', id: 'collectionSave' })
  form.append(field(c('名称', 'Title'), title), field(c('说明', 'Description'), description), field(c('可见范围', 'Visibility'), visibility), errorNote, save)
  form.onsubmit = async event => {
    event.preventDefault(); save.disabled = true
    try {
      await api(BASE, 'api/collections' + (collection ? '/' + encodeURIComponent(collection.id) : ''), { method: collection ? 'PATCH' : 'POST', json: { title: title.value, description: description.value, visibility: visibility.value } })
      element.close(); await done()
    } catch (error) { errorNote.textContent = error.message } finally { save.disabled = false }
  }
  box.append(form)
  title.focus()
}

async function showCollection(id) {
  const myView = ++viewSeq
  const { collection } = await api(BASE, `api/collections/${encodeURIComponent(id)}`)
  if (myView !== viewSeq) return
  message.className = ''; message.textContent = ''
  const mine = collection.ownerId === user?.id
  document.title = collection.title + ' · cc-haha-skin'
  const heading = node('div')
  heading.append(node('h1', collection.title), node('p', collection.description, { class: 'collection-description' }), node('p', collection.visibility === 'private' ? c('私有合集，仅自己可见。', 'Private collection, visible only to you.') : c('公开合集。', 'Public collection.')))
  header.replaceChildren(heading)
  const actions = node('div', '', { class: 'community-actions' })
  actions.append(node('a', c('返回合集', 'All collections'), { href: './' }), node('a', c('作者', 'Author'), { href: `${BASE}author/?id=${encodeURIComponent(collection.ownerId)}` }))
  if (collection.visibility === 'public') actions.append(button(c('复制分享链接', 'Copy share link'), () => copy(location.href, c('链接已复制。', 'Link copied.'))))
  if (mine) {
    actions.append(button(c('编辑合集', 'Edit collection'), () => editCollection(collection, () => showCollection(id))))
    actions.append(button(c('删除合集', 'Delete collection'), () => {
      const { box, element } = dialog(c('删除合集', 'Delete collection'))
      let deleting = false
      element.addEventListener('cancel', ev => { if (deleting) ev.preventDefault() })
      box.append(node('p', c('删除「{title}」及其中的条目？作品本身会保留。', 'Delete “{title}” and its entries? The works themselves will remain.', { title: collection.title })), button(c('确认删除', 'Confirm deletion'), async () => {
        if (deleting) return
        deleting = true
        try { await api(BASE, `api/collections/${encodeURIComponent(id)}`, { method: 'DELETE' }); element.close(); location.href = './' }
        catch (error) { toast(error.message); deleting = false }
      }, { class: 'btn danger' }))
    }))
  }
  const list = node('div', '', { class: 'cards' })
  content.replaceChildren(actions, list)
  const known = new Map(catalog.themes.map(entry => [entry.id, entry]))
  let failed = 0, lastError = ''
  for (const workId of collection.workIds) {
    try {
      const entry = known.get(workId) || (await api(BASE, `api/themes/${encodeURIComponent(workId)}`)).theme
      if (myView !== viewSeq) return
      const item = node('article')
      item.append(themeCard(entry, { base: BASE, order: catalog.tokenOrder }))
      if (mine) item.append(button(c('从合集中移除', 'Remove from collection'), async () => {
        try { await api(BASE, `api/collections/${encodeURIComponent(id)}/items/${encodeURIComponent(workId)}`, { method: 'DELETE' }); await showCollection(id) }
        catch (error) { message.textContent = error.message }
      }, { class: 'btn ghost' }))
      list.append(item)
    } catch (error) {
      if (myView !== viewSeq) return
      failed++
      lastError = error.message
    }
  }
  if (myView !== viewSeq) return
  if (!collection.workIds.length) message.textContent = c('合集还是空的。在作品详情页选择“加入合集”。', 'This collection is empty. Use “Add to collection” on a work’s detail page.')
  else if (failed) message.textContent = c('有 {n} 件作品未能加载：{error}', '{n} work(s) could not be loaded: {error}', { n: failed, error: lastError })
  else message.textContent = ''
}
