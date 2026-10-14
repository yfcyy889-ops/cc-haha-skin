import { REPO, renderChrome } from './site.js'

renderChrome({ base: '../', active: 'help' })
document.getElementById('patchLink').href = `${REPO}/tree/main/integrations/cc-haha`
document.getElementById('roadmapLink').href = `${REPO}/blob/main/ROADMAP.md`
