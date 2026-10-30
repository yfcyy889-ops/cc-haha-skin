import { REPO, renderChrome } from './site.js'

renderChrome({ base: '../', active: 'help' })
document.getElementById('patchLink').href = `${REPO}/tree/main/integrations/cc-haha`
document.getElementById('managerLink').href = `${REPO}/tree/main/apps/manager`
document.getElementById('roadmapLink').href = `${REPO}/blob/main/ROADMAP.md`

// Mark the section being read in the table of contents.
const links = new Map([...document.querySelectorAll('.toc a[href^="#"]')].map(a => [a.getAttribute('href').slice(1), a]))
const sections = [...links.keys()].map(id => document.getElementById(id)).filter(Boolean)
if ('IntersectionObserver' in window && sections.length) {
  const visible = new Set()
  const io = new IntersectionObserver(entries => {
    for (const e of entries) { if (e.isIntersecting) visible.add(e.target); else visible.delete(e.target) }
    const current = sections.find(section => visible.has(section))
    for (const [id, link] of links) {
      if (current?.id === id) link.setAttribute('aria-current', 'true')
      else link.removeAttribute('aria-current')
    }
  }, { rootMargin: '-90px 0px -55% 0px' })
  sections.forEach(section => io.observe(section))
}
