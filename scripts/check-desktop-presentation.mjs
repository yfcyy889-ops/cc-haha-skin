// Production engine/renderer on a disposable semantic DOM fixture. No real app/data.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildSkinCss, buildCompositionCss, parseSkinTheme, applySkinTweaks, DEFAULT_TWEAKS, presentationForProfile, presentationParts, UI_PROFILES } from '../packages/engine/src/index.ts'
import { rendererSource } from '../apps/manager/src/manager.ts'

const root = resolve(import.meta.dirname, '..')
const out = resolve(process.env.DESKTOP_CHECK_OUT || join(root, '.data/desktop-preview'))
const { chromium } = createRequire(join(root, 'package.json'))(process.env.PLAYWRIGHT_MODULE || 'playwright')
const baseStyle = `*{box-sizing:border-box}html,body{margin:0;height:100%;font:14px/1.65 system-ui;color:var(--cc-t1);background:var(--cc-bg)}button,textarea{font:inherit;color:inherit}button{cursor:pointer}button:focus-visible,textarea:focus-visible{outline:2px solid var(--cc-ac);outline-offset:3px}.app-shell{height:100vh;display:flex}.sidebar-panel{width:250px;flex-shrink:0;height:100%;padding:24px 16px;display:flex;flex-direction:column;gap:24px;position:relative}.brand{font-size:21px;letter-spacing:-1px;font-weight:700}.navigation{display:grid;gap:5px}.navigation button,[data-testid^=sidebar-project-group-] button{width:100%;text-align:left;background:transparent;border:0;padding:8px 12px;border-radius:8px}.projects{flex:1;min-height:0;overflow:auto}.projects section{margin:20px 0}.projects h3{font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:var(--cc-t3)}.projects [data-testid^=sidebar-project-group-]>div>button{font-weight:600}.projects [data-sidebar-session-id]>button{padding-left:28px;font-size:13px;min-height:34px}.sidebar-session-row--active{background:var(--cc-ac-soft)!important;color:var(--cc-ac-ink);box-shadow:inset 2px 0 var(--cc-ac)}[data-testid=sidebar-settings-dock]{display:flex;align-items:center;gap:12px;height:44px;font-size:12px}.main{flex:1;min-width:0;display:flex;flex-direction:column}[data-testid=tab-bar]{height:42px;padding:10px 26px;border-bottom:1px solid var(--cc-bd);font-size:12px;color:var(--cc-t3)}[data-testid=session-header]{padding:14px 32px;border-bottom:1px solid var(--cc-bd)}[data-testid=session-header] strong{font-size:16px}.muted{color:var(--cc-t3);font-size:12px}.home{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:30px;padding:40px}h1{font-size:30px;letter-spacing:-1px;margin:0;font-weight:600}h1+p{margin:8px 0;text-align:center;color:var(--cc-t2)}[data-testid=empty-session-composer-shell]{width:min(800px,100%)}[data-testid=empty-session-composer-panel],[data-testid=chat-input-panel]{border:1px solid var(--cc-bd2);border-radius:16px;padding:22px 24px;position:relative;background:var(--cc-bg)}textarea{display:block;resize:none;width:100%;height:60px;background:transparent;border:0;outline:none}.tools{display:flex;justify-content:space-between;align-items:center;color:var(--cc-t3);font-size:12px}.send{border:0;border-radius:50%;width:32px;height:32px;background:var(--cc-ac);color:var(--cc-on-ac,#fff)}[data-testid=new-session-starter]{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}[data-testid=new-session-starter] button{background:var(--cc-bg);border:1px solid var(--cc-bd);border-radius:8px;padding:8px 12px;font-size:12px}.recent{width:min(700px,100%);font-size:13px}.recent p{padding:8px 0;border-bottom:1px solid var(--cc-bd);margin:0;color:var(--cc-t2)}[data-testid=active-session-chat-column]{flex:1;min-height:0;display:flex;flex-direction:column}[data-testid=session-chat-surface]{flex:1;min-height:0;display:flex;flex-direction:column}[data-testid=message-list]{flex:1;min-height:0}.chat-scroll-area{height:100%;overflow:auto;padding:28px 36px}.mx-auto{max-width:760px;margin:auto}.chat-reading-markdown{line-height:1.75}.chat-reading-markdown h2{font-size:20px;margin:24px 0 12px}.chat-reading-markdown p{margin:14px 0}[data-message-body=user]{max-width:80%;margin-left:auto;margin-bottom:26px;padding:12px 18px;border-radius:14px;background:var(--cc-s1)}pre{font:13px/1.7 Consolas,monospace;white-space:pre-wrap;overflow:auto;background:var(--cc-code,var(--cc-s0));border:1px solid var(--cc-bd);padding:18px;border-radius:8px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:10px;border-bottom:1px solid var(--cc-bd)}[data-testid=chat-input-shell]{padding:16px 34px 28px}.approval{background:var(--cc-bg);padding:14px;border:1px solid var(--cc-bd);border-radius:8px;font:14px/1.5 system-ui}.approval button{padding:5px 15px;border:1px solid var(--cc-bd);border-radius:5px;background:var(--cc-s1)}@media(max-width:700px){.sidebar-panel{width:190px;padding:16px 12px}.home{padding:20px}h1{font-size:23px}.chat-scroll-area{padding:22px 20px}[data-testid=chat-input-shell]{padding:12px 20px}.muted{font-size:11px}}`
const composer = (home = false) => `<div data-testid="${home ? 'empty-session-composer-panel' : 'chat-input-panel'}"><textarea aria-label="消息" placeholder="写点什么…"></textarea><div class="tools"><span>＋　　访问权限　⌄　　▱ cc-haha-skin</span><button class="send" aria-label="发送">↑</button></div></div>`
const sidebar = `<aside class="sidebar-panel"><div class="brand">cc-haha</div><nav class="navigation"><button class="group/nav">＋　新建会话</button><button class="group/nav">◷　定时任务</button><button class="group/nav">⊞　技能连接器</button></nav><div class="projects"><h3>项目</h3><section data-testid="sidebar-project-group-themes"><div><button aria-expanded="true">▱　主题设计</button></div><div><div data-sidebar-session-id="one"><button>整理配色与字体</button></div><div data-sidebar-session-id="two"><button class="sidebar-session-row--active">新的部件装饰</button></div><div data-sidebar-session-id="three"><button>检查小窗口效果</button></div></div></section><section data-testid="sidebar-project-group-notes"><div><button aria-expanded="true">▱　日常笔记</button></div><div><div data-sidebar-session-id="four"><button>本周计划</button></div><div data-sidebar-session-id="five"><button>读书摘记</button></div></div></section></div><div data-testid="sidebar-settings-dock"><span>⚙ 设置</span><span style="margin-left:auto" data-testid="sidebar-app-version">v0.7.5</span></div></aside>`
const protectedContent = id => `<h2 id="${id}-title">操作确认</h2><p id="${id}-body">此操作需要确认，保留原有文字和操作反馈。</p><blockquote id="${id}-quote">请先检查命令</blockquote><pre id="${id}-code"><code>npm test</code></pre><button id="${id}-button">允许一次</button>`
const stressMarkup = `<h2 id="long-heading">完整界面与长标题：Reading a long conversation without losing the structure of its content</h2><p>正文中的 <code id="inline-probe">src/theme.ts</code> 保持行内排版。</p><blockquote id="ordinary-quote">引用应与正文区分，也要在窄窗口和较大字号下完整显示。</blockquote><ul><li>第一项：检查中英文断行与列表标记。</li><li>Second item: readable text, clear hierarchy, and ordinary inline controls.</li></ul><div class="approval" data-testid="nested-tool-approval" id="nested-approval">${protectedContent('approval')}</div><div class="approval" role="dialog" aria-label="隔离对话框" id="nested-dialog">${protectedContent('dialog')}</div><div class="approval" role="alert" data-testid="operation-risk" id="nested-risk">${protectedContent('risk')}</div>`
function fixture(scene) {
 const home = `<div class="home"><div><div style="font-size:40px;text-align:center;margin-bottom:18px;color:var(--cc-ac)">◈</div><div><h1>今天想做点什么？</h1><p>阅读、写作，或继续手上的项目。</p></div></div><div data-testid="empty-session-composer-shell">${composer(true)}</div><div data-testid="new-session-starter"><button>解释这个仓库的结构</button><button>修复失败的测试</button><button>写一个新功能</button></div><section class="recent"><div class="muted">最近会话</div><p>整理配色与字体　<span style="float:right">刚刚</span></p><p>新的部件装饰　<span style="float:right">昨天</span></p></section></div>`
 const review = scene === 'review'
 const chat = `<div data-testid="session-header" style="display:flex;align-items:center;justify-content:space-between;gap:12px"><div><strong>${review ? '审阅主题包' : '新的部件装饰'}</strong><div class="muted">主题设计　·　本地示例　·　未连接真实会话</div></div><button id="header-menu-btn" type="button" style="padding:4px 10px;border:1px solid var(--cc-bd);border-radius:6px;background:var(--cc-s0)">更多</button><div role="menu" id="ordinary-popover" style="position:fixed;right:24px;top:148px;padding:8px 12px;border:1px solid var(--cc-bd);border-radius:8px;background:var(--cc-bg);z-index:20"><button role="menuitem" id="popover-item" type="button" style="border:0;background:transparent;padding:4px 8px">导出记录</button></div></div><div data-testid="active-session-chat-column"><div data-testid="session-chat-surface"><div data-testid="message-list"><div class="chat-scroll-area"><div class="mx-auto"><div data-message-body="user">${review ? '帮我检查这份主题配置。' : '保留清楚的阅读面，也让界面多一点细节。'}</div><div class="chat-reading-markdown"><p>可以先从字体和材质开始。装饰放在边缘，正文、代码和操作按钮保留足够的空间。</p><h2>${review ? '配置检查' : '一套完整的界面'}</h2><p>项目标题、消息、输入框沿用同一套配色。选择不同风格时，排版、材质和装饰会一起改变。</p><pre><code>const theme = {\n  style: 'classic',\n  presentation: { frame: 'filigree', font: 'serif' }\n}</code></pre>${scene === 'stress' ? stressMarkup : ''}${review ? '<table><tr><th>检查</th><th>结果</th></tr><tr><td>部件 CSS</td><td>通过</td></tr><tr><td>主题完整性</td><td>通过</td></tr></table>' : ''}</div><div data-testid="tool-approval" class="approval"><strong>运行命令需要确认</strong><p>npm test</p><button id="approve">允许一次</button> <button>拒绝</button></div></div></div></div></div><div data-testid="chat-input-shell">${composer()}</div></div>`
 return `<!doctype html><html lang="zh-CN" data-palette="dark"><head><meta charset="utf-8"><title>桌面皮肤隔离预览</title><style>${baseStyle}</style></head><body><div class="app-shell">${sidebar}<main class="main"><div data-testid="tab-bar" role="tablist"><button role="tab" id="ordinary-tab" aria-selected="true" style="border:1px solid var(--cc-bd);border-radius:6px;padding:3px 10px;background:var(--cc-s0)">主题设计 / ${scene === 'home' ? '新会话' : '新的部件装饰'}</button></div>${scene === 'home' ? home : chat}</main></div></body></html>`
}
const upstreamConstraints = `<style>.markdown-prose.chat-reading-markdown :is(p,li,blockquote){font-size:1em;line-height:1.7}.markdown-prose.chat-reading-markdown :is(h1,h2,h3){font-family:var(--chat-font-family,system-ui)}.chat-reading-markdown pre code{font-size:var(--code-viewer-font-size,13px);line-height:1.7;font-family:var(--font-mono,monospace)}.chat-reading-markdown pre{background-color:transparent!important;box-shadow:none!important}</style>`
const server = createServer((req,res) => {
 res.setHeader('Content-Type','text/html; charset=utf-8')
 res.end(fixture(new URL(req.url,'http://local').searchParams.get('scene') || 'home')
   .replace('</head>',`${upstreamConstraints}</head>`)
   .replace('class="chat-reading-markdown"','class="markdown-prose chat-reading-markdown"')
   .replace('<pre>','<pre data-code-viewer-content style="font-size:var(--code-viewer-font-size,13px);font-family:var(--font-mono,monospace);line-height:1.6">'))
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
let browser
try {
 mkdirSync(out,{recursive:true})
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})})
 const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'})
 const errors=[];page.on('pageerror',e=>errors.push(e.message))
 const names={quiet:'ink',line:'ink',glass:'aurora',soft:'dawn',paper:'ink',retro:'harbor',natural:'moss',textile:'dawn',vivid:'stardust',pop:'sunset',terminal:'harbor',neon:'aurora'}
 let checks=0, lastTheme
 const common=process.env.DESKTOP_COMMON_BACKGROUND==='1'
 for(const profile of (common?['quiet','paper','retro','textile','neon','natural']:UI_PROFILES)) for(const ground of (common?['dark']:['light','dark'])) for(const scene of (common?['chat']:['home','chat','review'])) {
   const folder=common?'harbor':names[profile], raw=JSON.parse(readFileSync(join(root,'themes',folder,'theme.json'),'utf8'))
   const parsed=parseSkinTheme(raw);assert.ok(parsed.ok)
   const theme=applySkinTweaks(parsed.theme,{...DEFAULT_TWEAKS,profile})
   theme.effects={particles:null,motion:null};theme.stickers=[]
   lastTheme=theme
   const css=buildSkinCss(theme)
   await page.goto(`http://127.0.0.1:${server.address().port}/?scene=${scene}`)
   await page.evaluate(g=>{document.documentElement.dataset.theme=g==='dark'?'dark':'white';globalThis.__ccHahaSkinSend=()=>{}},ground)
   await page.addScriptTag({content:rendererSource({id:'fixture',css,picture:null})})
   if(theme.look) {
     const data=readFileSync(join(root,'themes',folder,theme.look.picture.file)).toString('base64')
     await page.evaluate(({data,mime})=>{
       const sha='a'.repeat(64); globalThis.__ccHahaSkin.receive({t:'picture',sha256:sha,mimeType:mime,data})
     },{data,mime:theme.look.picture.mimeType})
   }
   await page.evaluate(({css,look,presentation})=>globalThis.__ccHahaSkin.receive({t:'theme',id:'fixture',css,hero:null,effects:null,stickers:[],presentation,picture:look?{sha256:'a'.repeat(64),mimeType:look.picture.mimeType}:null}),{css,look:theme.look,presentation:theme.presentation??presentationForProfile(profile)})
   await page.waitForTimeout(35)
   const result=await page.evaluate(()=>{
     const composer=document.querySelector('[data-testid="chat-input-panel"], [data-testid="empty-session-composer-panel"]')
     const button=composer.querySelector('button');const b=button.getBoundingClientRect()
     const approval=document.querySelector('.approval')
     const paragraph=document.querySelector('.chat-reading-markdown p'),code=document.querySelector('pre code')
     return {ground:document.documentElement.dataset.skinGround,overflow:document.documentElement.scrollWidth>innerWidth,mask:getComputedStyle(composer,'::after').maskImage,pointer:getComputedStyle(composer,'::after').pointerEvents,hit:document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===button,approval:approval&&{font:getComputedStyle(approval).fontSize,display:getComputedStyle(approval).display},code:document.querySelector('pre')&&getComputedStyle(document.querySelector('pre')).fontSize,codeText:code&&getComputedStyle(code).fontSize,lineHeight:paragraph&&parseFloat(getComputedStyle(paragraph).lineHeight)/parseFloat(getComputedStyle(paragraph).fontSize)}
   })
   assert.equal(result.overflow,false,`${profile}/${ground}/${scene}: overflow`)
   assert.equal(result.ground,ground,`${profile}: the real light/dark branch is active`)
   assert.equal(result.hit,true,`${profile}/${ground}/${scene}: send remains clickable`)
   if(theme.presentation.frame!=='none'){assert.match(result.mask,/data:image\/svg/);assert.equal(result.pointer,'none')}
   if(scene!=='home'){assert.equal(result.approval.font,'14px');assert.notEqual(result.approval.display,'none');assert.equal(result.code,`${theme.presentation.codeSize}px`);assert.equal(result.codeText,`${theme.presentation.codeSize}px`);assert.ok(Math.abs(result.lineHeight-theme.presentation.lineHeight)<0.01,`${profile}: paragraph line height really responds`)}
   if(scene==='chat' && (common || ['retro','paper','glass','textile','neon','natural'].includes(profile))) await page.screenshot({path:join(out,`style-${profile}-${ground}.png`)})
   checks++
 }
 const artworkCases=[]
 if(!common) for(const folder of ['astral','sakura']) for(const width of [1440,960]) for(const scene of ['home','chat']) {
   const raw=JSON.parse(readFileSync(join(root,'themes',folder,'theme.json'),'utf8'))
   const parsed=parseSkinTheme(raw);assert.ok(parsed.ok)
   const theme=parsed.theme,css=buildSkinCss(theme)
   await page.setViewportSize({width,height:960})
   await page.goto(`http://127.0.0.1:${server.address().port}/?scene=${scene}`)
   await page.evaluate(ground=>{document.documentElement.dataset.theme=ground==='dark'?'dark':'white';globalThis.__ccHahaSkinSend=()=>{}},raw.defaultVariant)
   const panelSelector = '[data-testid="empty-session-composer-panel"], [data-testid="chat-input-panel"]'
   const nativePanel = await page.locator(panelSelector).boundingBox()
   assert.ok(nativePanel, `${folder}/${scene}: fixture has a visible native composer`)
   await page.addScriptTag({content:rendererSource({id:'artwork',css,picture:null})})
   const data=readFileSync(join(root,'themes',folder,theme.look.picture.file)).toString('base64')
   await page.evaluate(({data,mime,css,presentation})=>{
     const sha='b'.repeat(64)
     globalThis.__ccHahaSkin.receive({t:'picture',sha256:sha,mimeType:mime,data})
     globalThis.__ccHahaSkin.receive({t:'theme',id:'artwork',css,hero:null,effects:null,stickers:[],presentation,picture:{sha256:sha,mimeType:mime}})
   },{data,mime:theme.look.picture.mimeType,css,presentation:theme.presentation})
   await page.waitForTimeout(35)
   const bounds=await page.evaluate(()=>{
     const panel=document.querySelector('[data-testid="empty-session-composer-panel"], [data-testid="chat-input-panel"]')
     const rect=panel.getBoundingClientRect(),parent=panel.parentElement.getBoundingClientRect(),button=panel.querySelector('button'),b=button.getBoundingClientRect()
     return {width:rect.width,parentWidth:parent.width,centerOffset:Math.abs((rect.left+rect.right-parent.left-parent.right)/2),maxWidth:getComputedStyle(panel).maxWidth,overflow:document.documentElement.scrollWidth>innerWidth,hit:document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===button}
   })
   assert.equal(bounds.overflow,false,`${folder}/${width}/${scene}: no page overflow`)
   assert.equal(bounds.hit,true,`${folder}/${width}/${scene}: send remains clickable`)
   const themedPanel = await page.locator(panelSelector).boundingBox()
   assert.ok(themedPanel)
   assert.equal(themedPanel.x, nativePanel.x, `${folder}/${width}/${scene}: composer keeps its native horizontal position`)
   assert.equal(themedPanel.width, nativePanel.width, `${folder}/${width}/${scene}: composer keeps its native width`)
   if(width===1440) await page.screenshot({path:join(out,`theme-${folder}-${scene}.png`)})
   artworkCases.push({folder,viewportWidth:width,scene,...bounds})
 }
 await page.setViewportSize({width:1440,height:960})
 const custom={...lastTheme,presentation:{...lastTheme.presentation,css:'composer { background-color: var(--cc-s1); } code { font-size: 17px; line-height: 1.9; background-color: var(--cc-s1); box-shadow: inset 0 1px 0 var(--cc-ac-border); } button { border: 2px solid var(--cc-ac); border-radius: 12px; } popover { border: 2px solid var(--cc-ac-border); border-radius: 14px; background-color: var(--cc-s1); } tab { border: 2px solid var(--cc-ac); border-radius: 10px; font-size: 13px; } scrollbar { background-color: var(--cc-s2); border-radius: 8px; }'}}
 await page.evaluate(css=>globalThis.__ccHahaSkin.receive({t:'theme',id:'custom-priority',css,presentation:null,picture:{sha256:'a'.repeat(64),mimeType:'image/webp'},effects:null,stickers:[]}),buildSkinCss(custom))
 const priority=await page.evaluate(()=>{
   const pre=document.querySelector('pre'), code=pre.querySelector('code'), comp=document.querySelector('[data-testid="chat-input-panel"]')
   const headerBtn=document.querySelector('#header-menu-btn'), pop=document.querySelector('#ordinary-popover'), popItem=document.querySelector('#popover-item'), tab=document.querySelector('#ordinary-tab'), approveBtn=document.querySelector('#approve')
   const hitOf=el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el}
   const sample=document.createElement('div');sample.style.backgroundColor='var(--cc-s1)';document.body.append(sample)
   const expected=getComputedStyle(sample).backgroundColor;sample.remove()
   const scrollRule=[...document.querySelector('#cc-haha-skin-style').sheet.cssRules].some(r=>r.selectorText?.includes('::-webkit-scrollbar-thumb'))
   return {
     pre:getComputedStyle(pre).fontSize,code:getComputedStyle(code).fontSize,line:parseFloat(getComputedStyle(code).lineHeight)/parseFloat(getComputedStyle(code).fontSize),
     background:getComputedStyle(pre).backgroundColor,composer:getComputedStyle(comp).backgroundColor,shadow:getComputedStyle(pre).boxShadow,expected,
     btnRadius:getComputedStyle(headerBtn).borderRadius,btnHit:hitOf(headerBtn),btnFont:parseFloat(getComputedStyle(headerBtn).fontSize),
     popRadius:getComputedStyle(pop).borderRadius,popBg:getComputedStyle(pop).backgroundColor,popHit:hitOf(popItem),
     tabRadius:getComputedStyle(tab).borderRadius,tabFont:getComputedStyle(tab).fontSize,tabHit:hitOf(tab),
     approveRadius:getComputedStyle(approveBtn).borderRadius,scrollRule,
   }
 })
 assert.equal(priority.pre,'17px');assert.equal(priority.code,'17px');assert.ok(Math.abs(priority.line-1.9)<.01)
 assert.equal(priority.background,priority.expected,'checked CSS beats native important code background')
 assert.equal(priority.composer,priority.expected,'checked CSS beats the engine LOOK surface specificity')
 assert.notEqual(priority.shadow,'none','checked CSS beats native important code shadow')
 assert.equal(priority.btnRadius,'12px','button part receives checked component CSS')
 assert.equal(priority.btnHit,true,'styled button remains clickable')
 assert.ok(priority.btnFont>=12,'styled button stays readable')
 assert.equal(priority.popRadius,'14px','popover part receives checked component CSS')
 assert.equal(priority.popBg,priority.expected,'popover surface follows checked token')
 assert.equal(priority.popHit,true,'popover menuitem remains clickable')
 assert.equal(priority.tabRadius,'10px','tab part receives checked component CSS')
 assert.equal(priority.tabFont,'13px','tab part typography applies within readable bounds')
 assert.equal(priority.tabHit,true,'styled tab remains clickable')
 assert.equal(priority.scrollRule,true,'scrollbar part compiles to valid ::-webkit-scrollbar-thumb CSS')
 assert.equal(priority.approveRadius,'5px','approval button stays strictly excluded from button component CSS')

 // Compare the production sheet with and without only the composition layer.
 // This catches changes to native permission UI even when the surrounding
 // theme legitimately changes palette or typography. No simulated app data.
 const protectedAppearance = () => {
   const properties=['fontSize','fontFamily','fontWeight','lineHeight','color','backgroundColor','backgroundImage','borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','borderRadius','padding','boxShadow','display','visibility']
   const ids=['inline-probe',...['approval','dialog','risk'].flatMap(kind=>['title','body','quote','code','button'].map(part=>`${kind}-${part}`))]
   return Object.fromEntries(ids.map(id=>{
     const el=document.getElementById(id), s=getComputedStyle(el)
     return [id,{...Object.fromEntries(properties.map(p=>[p,s[p]])),before:getComputedStyle(el,'::before').content,after:getComputedStyle(el,'::after').content}]
   }))
 }
 const receive = async (theme,css=buildSkinCss(theme)) => page.evaluate(({css,presentation})=>globalThis.__ccHahaSkin.receive({t:'theme',id:'composition-check',css,presentation,hero:null,picture:null,effects:null,stickers:[]}),{css,presentation:theme.presentation??null})
 const stressResults=[]
 if (!common) {
   await page.setViewportSize({width:820,height:620})
   for (const profile of UI_PROFILES) for (const ground of ['light','dark']) {
     const parsed=parseSkinTheme(JSON.parse(readFileSync(join(root,'themes',names[profile],'theme.json'),'utf8')));assert.ok(parsed.ok)
     const theme=applySkinTweaks(parsed.theme,{...DEFAULT_TWEAKS,profile})
     theme.look=null;theme.effects={particles:null,motion:null};theme.stickers=[]
     theme.presentation={...theme.presentation,textSize:20,codeSize:18,lineHeight:2}
     const css=buildSkinCss(theme), composition=buildCompositionCss(profile,theme.presentation,presentationParts(),':root[data-skin]')
     assert.ok(composition && css.includes(composition),'the native engine includes the shared composition layer')
     await page.goto(`http://127.0.0.1:${server.address().port}/?scene=stress`)
     await page.evaluate(g=>{document.documentElement.dataset.theme=g==='dark'?'dark':'white';globalThis.__ccHahaSkinSend=()=>{}},ground)
     await page.addScriptTag({content:rendererSource({id:'stress',css:css.replace(composition,''),picture:null})})
     await receive(theme,css.replace(composition,''))
     const before=await page.evaluate(protectedAppearance)
     await receive(theme,css)
     const after=await page.evaluate(protectedAppearance)
     assert.deepEqual(after,before,`${profile}/${ground}: composition leaves nested approval/dialog/risk and inline code unchanged`)
     const read=await page.evaluate(()=>{
       const heading=document.querySelector('#long-heading'), quote=document.querySelector('#ordinary-quote'), scroll=document.querySelector('.chat-scroll-area')
       const sidebar=document.querySelector('.sidebar-panel')
       return {pageOverflow:document.documentElement.scrollWidth>innerWidth+1,readingOverflow:scroll.scrollWidth>scroll.clientWidth+1,headingClipped:heading.scrollWidth>heading.clientWidth+1||heading.scrollHeight>heading.clientHeight+1,quoteClipped:quote.scrollWidth>quote.clientWidth+1||quote.scrollHeight>quote.clientHeight+1,inlineDisplay:getComputedStyle(document.querySelector('#inline-probe')).display,mask:getComputedStyle(sidebar,'::before').maskImage,pointer:getComputedStyle(sidebar,'::before').pointerEvents,edgeMask:getComputedStyle(sidebar,'::after').maskImage,edgePointer:getComputedStyle(sidebar,'::after').pointerEvents}
     })
     assert.equal(read.pageOverflow,false,`${profile}/${ground}: no horizontal page overflow at large type`)
     assert.equal(read.readingOverflow,false,`${profile}/${ground}: long heading/list stays inside reading scroller`)
     assert.equal(read.headingClipped,false,`${profile}/${ground}: long mixed-language heading remains complete`)
     assert.equal(read.quoteClipped,false,`${profile}/${ground}: quote remains complete`)
     assert.equal(read.inlineDisplay,'inline',`${profile}: inline code is not turned into a block`)
     if(theme.presentation.frame!=='none'&&theme.presentation.ornamentStrength>0){
       assert.match(read.edgeMask,/data:image\/svg/);assert.equal(read.edgePointer,'none')
       if(profile==='line') assert.equal(read.mask,'none','linear design has a small edge accent, no large watermark')
       else {assert.match(read.mask,/data:image\/svg/);assert.equal(read.pointer,'none')}
     }
     for(const kind of ['approval','dialog','risk']) {
       const button=page.locator(`#${kind}-button`)
       await button.scrollIntoViewIfNeeded()
       await button.click()
       await button.focus()
       assert.equal(await button.evaluate(el=>el===document.activeElement),true,`${kind}: native button keeps keyboard focus`)
       assert.ok(await button.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth)>0),`${kind}: native focus indicator remains visible`)
     }
     for(const off of [{frame:'none'},{ornamentStrength:0}]) {
       await receive({...theme,presentation:{...theme.presentation,...off}})
       const disabled=await page.evaluate(()=>({side:getComputedStyle(document.querySelector('.sidebar-panel'),'::before').maskImage,edge:getComputedStyle(document.querySelector('.sidebar-panel'),'::after').maskImage,composer:getComputedStyle(document.querySelector('[data-testid="chat-input-panel"]'),'::after').maskImage}))
       assert.deepEqual(disabled,{side:'none',edge:'none',composer:'none'},`${profile}/${ground}: both ornament switches remove previous masks`)
     }
     // Replacing a profile with a legacy theme must not leave old pseudo ink.
     const legacy={...theme,style:{...theme.style},presentation:undefined}
     delete legacy.style.profile
     await receive(legacy)
     assert.equal(await page.locator('.sidebar-panel').evaluate(el=>getComputedStyle(el,'::before').maskImage),'none',`${profile}: no watermark leaks into a legacy theme`)
     stressResults.push({profile,ground,protectedUi:true,largeType:true,ornamentOff:true,legacyIsolation:true})
   }
 }
 assert.deepEqual(errors,[])
 writeFileSync(join(out,'desktop-compositions-report.json'),JSON.stringify({checkedAt:new Date().toISOString(),fixture:'isolated semantic v0.7.5 constraints; no real cc-haha',combinations:checks,artwork:artworkCases,stress:stressResults,errors},null,2)+'\n')
 console.log(`Desktop production engine/renderer: ${checks} profile/ground/scene combinations; code size, paragraph line height, checked CSS priority, approval appearance, clickability and overflow passed.${stressResults.length ? ` Additional ${stressResults.length} large-type/nested-permission cases passed, including ornament-off and legacy isolation.` : ''} Screenshots: ${out}`)
} finally { await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r)) }
