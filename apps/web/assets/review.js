import { api, checklist, esc, fmtBytes, fmtDate, gate, miniPreview, renderChrome, t, toast } from './site.js'

const BASE = '../'
renderChrome({ base: BASE, active: 'review' })
const $ = s => document.querySelector(s)
const ACTIONS = Object.fromEntries(Object.entries({ submit: '投稿', withdraw: '撤回', approve: '通过', reject: '驳回', report: '举报', 'report-dismiss': '驳回举报', remove: '下架', restore: '恢复', 'account-delete': '删除账号' }).map(([k, v]) => [k, t(v)]))

const ctx = await gate(BASE, { needLogin: true, why: t('审核需要用审核员账号登录。') })
if (ctx && !ctx.user.admin) $('#notAdmin').hidden = false
else if (ctx) init()

function tabs() {
  const all = document.querySelectorAll('.tabs button')
  all.forEach(b => {
    b.onclick = () => {
      all.forEach(x => x.setAttribute('aria-selected', String(x === b)))
      document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== b.dataset.tab })
      if (b.dataset.tab === 'audit') audit()
    }
  })
}

async function init() {
  $('#view').hidden = false
  tabs()
  await Promise.all([queue(), reports()])
}

async function queue() {
  const box = $('#queue')
  const items = (await api(BASE, 'api/admin/queue')).queue
  $('#nQueue').textContent = items.length || ''
  if (!items.length) { box.innerHTML = `<p class="empty-note">${t('没有待审核的投稿。')}</p>`; return }
  box.innerHTML = ''
  for (const it of items) {
    const e = it.entry
    const el = document.createElement('article')
    el.className = 'panel-box item'
    el.innerHTML = `<div>
        <div class="bar"><div class="seg" role="group" aria-label="${t('明暗')}"><button type="button" data-v="light">${t('浅色')}</button><button type="button" data-v="dark">${t('深色')}</button></div>
          <a class="btn" href="${BASE}${e.pack.url}" download>${t('下载主题包')} · ${fmtBytes(e.pack.bytes)}</a></div>
        <div class="mini-shot big"></div>
        ${it.previous ? `<div class="compare"><figure><div class="mini-shot prev"></div><figcaption>${t('现在公开的 {version}', { version: esc(it.previous.version) })}</figcaption></figure><figure><div class="mini-shot next"></div><figcaption>${t('这次投稿的 {version}', { version: esc(e.version) })}</figcaption></figure></div>` : ''}
      </div>
      <div>
        <h3>${esc(e.name)} <span class="hint">${esc(e.version)}</span></h3>
        <p class="hint">${esc(e.author)}${e.authorDev ? t('（开发模式账号）') : ''} · ${t('投稿于 {date}', { date: fmtDate(it.submittedAt) })}${it.previous ? ' · ' + t('这是新版本') : ' · ' + t('新主题')}</p>
        <dl>
          <dt>${t('素材来源')}</dt><dd>${esc(it.sourceNote)}</dd>
          <dt>${t('真人')}</dt><dd>${it.hasPeople ? t('有。作者说明：') + esc(it.peopleNote) : t('作者说没有')}</dd>
          <dt>${t('许可')}</dt><dd>${esc(t(e.license.label))}</dd>
          ${e.remixOf ? `<dt>${t('改自')}</dt><dd>${t('「{name}」', { name: esc(e.remixOf.name) })}（${esc(e.remixOf.id)}）</dd>` : ''}
          ${e.description ? `<dt>${t('介绍')}</dt><dd>${esc(e.description)}</dd>` : ''}
          ${e.tags?.length ? `<dt>${t('标签')}</dt><dd>${e.tags.map(esc).join(t('、'))}</dd>` : ''}
        </dl>
        <ul class="checklist">${checklist(it.checks)}</ul>
        <div class="decide">
          <label class="field"><span>${t('留言（驳回时必填，作者会看到）')}</span><textarea maxlength="500" data-reason></textarea></label>
          <div class="row"><button class="btn primary" type="button" data-decide="approve">${t('通过')}</button><button class="btn" type="button" data-decide="reject">${t('驳回')}</button></div>
        </div>
      </div>`
    box.appendChild(el)
    let variant = e.defaultVariant
    const paint = () => {
      miniPreview(el.querySelector('.big'), e, variant, BASE, Object.keys(e.tokens.light))
      if (it.previous) { miniPreview(el.querySelector('.prev'), it.previous, variant, BASE, Object.keys(e.tokens.light)); miniPreview(el.querySelector('.next'), e, variant, BASE, Object.keys(e.tokens.light)) }
      el.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === variant)))
    }
    el.querySelector('.seg').onclick = ev => { const b = ev.target.closest('button'); if (b) { variant = b.dataset.v; paint() } }
    paint()
    el.querySelectorAll('[data-decide]').forEach(b => {
      b.onclick = async () => {
        try {
          await api(BASE, `api/admin/versions/${it.versionId}/decision`, { method: 'POST', json: { decision: b.dataset.decide, reason: el.querySelector('[data-reason]').value } })
          toast(t(b.dataset.decide === 'approve' ? '已通过「{name}」，它现在出现在主题库里了。' : '已驳回「{name}」。', { name: e.name }))
          queue()
        } catch (err) { toast(err.message) }
      }
    })
  }
}

async function reports() {
  const box = $('#reports')
  const list = (await api(BASE, 'api/admin/reports')).reports
  $('#nReports').textContent = list.length || ''
  if (!list.length) { box.innerHTML = `<p class="empty-note">${t('没有待处理的举报。')}</p>`; return }
  box.innerHTML = list.map(r => `<div class="panel-box rep" data-id="${r.id}">
      <div class="row"><b>${r.themeName ? `<a href="${BASE}theme/?id=${encodeURIComponent(r.themeId)}">${esc(r.themeName)}</a>` : esc(r.themeId)}</b><span class="status ${esc(r.themeStatus || '')}">${esc(t(r.reasonLabel))}</span><span class="hint">${esc(r.reporter)} · ${fmtDate(r.createdAt)}</span></div>
      ${r.detail ? `<p style="margin:0">${esc(r.detail)}</p>` : ''}
      <label class="field"><span>${t('处理说明（下架时必填，会显示在主题页上）')}</span><input type="text" maxlength="500" data-note></label>
      <div class="row"><button class="btn" type="button" data-act="remove">${t('下架主题')}</button><button class="btn ghost" type="button" data-act="dismiss">${t('驳回举报')}</button></div>
    </div>`).join('')
  box.querySelectorAll('.rep').forEach(el => el.querySelectorAll('[data-act]').forEach(b => {
    b.onclick = async () => {
      try {
        await api(BASE, `api/admin/reports/${el.dataset.id}/resolve`, { method: 'POST', json: { action: b.dataset.act, note: el.querySelector('[data-note]').value } })
        toast(b.dataset.act === 'remove' ? t('已下架。') : t('已驳回这条举报。')); reports()
      } catch (e) { toast(e.message) }
    }
  }))
}

async function audit() {
  const rows = (await api(BASE, 'api/admin/audit')).audit
  $('#audit').innerHTML = rows.map(r => `<tr><td class="mono">${esc(r.at.replace('T', ' ').slice(0, 16))}</td><td>${esc(r.actor_login || '—')}</td><td>${esc(ACTIONS[r.action] || r.action)}</td><td class="mono">${esc(r.target)}</td><td>${esc(r.detail)}</td></tr>`).join('') || `<tr><td colspan="5" class="hint">${t('还没有记录。')}</td></tr>`
}

