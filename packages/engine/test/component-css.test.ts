import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { COMPONENT_PARTS, compileComponentCss, parseComponentCss } from '../src/component-css.ts'

describe('checked component CSS', () => {
  it('parses named components into checked declarations without changing their order', () => {
    assert.deepEqual(parseComponentCss(`
      composer { border: 1px solid var(--cc-ac); border-radius: 12px 12px 8px 8px; }
      dark message:hover { background-color: var(--cc-s1); font-weight: 600 }
    `), {
      ok: true,
      rules: [
        { part: 'composer', variant: null, state: '', declarations: [
          { property: 'border', value: '1px solid var(--cc-ac)' },
          { property: 'border-radius', value: '12px 12px 8px 8px' },
        ] },
        { part: 'message', variant: 'dark', state: ':hover', declarations: [
          { property: 'background-color', value: 'var(--cc-s1)' },
          { property: 'font-weight', value: '600' },
        ] },
      ],
    })
  })

  it('compiles all ordinary parts only through the supplied adapter mapping', () => {
    const source = 'sidebar { border-radius: 4px } header { border-radius: 5px } composer { border-radius: 6px } message { border-radius: 7px } code { border-radius: 8px } starter { border-radius: 9px } project { border-radius: 10px } nav { border-radius: 11px } button { border-radius: 12px } popover { border-radius: 13px } tab { border-radius: 14px } scrollbar { border-radius: 15px }'
    const selectors = {
      sidebar: '.side', header: '.head', composer: '.input', message: '.bubble',
      code: 'pre', starter: '.start', project: '.project', nav: '.nav',
      button: '.btn', popover: '.pop', tab: '.tab', scrollbar: '.scroll',
    }
    assert.equal(compileComponentCss(source, selectors), [
      'html[data-skin] :is(.side) { border-radius: 4px !important; }',
      'html[data-skin] :is(.head) { border-radius: 5px !important; }',
      'html[data-skin] :is(.input) { border-radius: 6px !important; }',
      'html[data-skin] :is(.bubble) { border-radius: 7px !important; }',
      'html[data-skin] :is(pre) { border-radius: 8px !important; }',
      'html[data-skin] :is(.start) { border-radius: 9px !important; }',
      'html[data-skin] :is(.project) { border-radius: 10px !important; }',
      'html[data-skin] :is(.nav) { border-radius: 11px !important; }',
      'html[data-skin] :is(.btn) { border-radius: 12px !important; }',
      'html[data-skin] :is(.pop) { border-radius: 13px !important; }',
      'html[data-skin] :is(.tab) { border-radius: 14px !important; }',
      'html[data-skin] :is(.scroll)::-webkit-scrollbar-thumb { border-radius: 15px !important; }',
    ].join('\n'))
    assert.equal(compileComponentCss('dark scrollbar:hover { background-color: var(--cc-s2) }', { scrollbar: '.scroll' }),
      'html[data-skin][data-skin-ground="dark"] :is(.scroll)::-webkit-scrollbar-thumb:hover { background-color: var(--cc-s2) !important; }')
    assert.equal(COMPONENT_PARTS.length, 12)
    assert.equal(COMPONENT_PARTS.every(part => parseComponentCss(`${part} { border-width: 1px }`).ok), true)
    assert.equal(compileComponentCss('header { border-radius: 4px } composer { border-radius: 8px }', { composer: '.input' }),
      'html[data-skin] :is(.input) { border-radius: 8px !important; }')
  })

  it('scopes light/dark states and every branch of an adapter selector list', () => {
    assert.equal(compileComponentCss(`light composer:hover { border-color: var(--cc-ac-border) }
      dark project:focus-within { border-bottom: 2px dashed #abc }`, {
      composer: '[data-testid="compose"], .home-compose', project: '.project:has(> button)',
    }, ':root[data-skin][data-skin-look]'), [
      ':root[data-skin][data-skin-look][data-skin-ground="light"] :is([data-testid="compose"], .home-compose):hover { border-color: var(--cc-ac-border) !important; }',
      ':root[data-skin][data-skin-look][data-skin-ground="dark"] :is(.project:has(> button)):focus-within { border-bottom: 2px dashed #abc !important; }',
    ].join('\n'))
  })

  it('accepts bounded decorative values and readable type sizes', () => {
    const cases = [
      'composer { background: var(--cc-bg); border: 0; border-style: solid dashed; border-width: 0 1px 2px 4px; border-color: #123456 currentcolor; border-top-left-radius: 32px; box-shadow: inset 0 1px 0 var(--cc-ac-border), 0 8px 24px 4px rgba(var(--cc-t1-rgb), 0.12) }',
      'message { background-color: var(--cc-ac-soft); font-size: 13px; line-height: 1.4; font-weight: 400; font-family: serif; font-style: italic; letter-spacing: .08em; font-variant-numeric: tabular-nums }',
      'code { background: var(--cc-s2); font-size: 11px; font-family: monospace; font-weight: 700; line-height: 2; letter-spacing: 1px; box-shadow: none }',
      'starter { font-size: 20px; border-radius: 0; border-right: 4px double transparent }',
    ]
    for (const source of cases) assert.equal(parseComponentCss(source).ok, true, source)
    assert.deepEqual(parseComponentCss(' \r\n\t '), { ok: true, rules: [] })
    assert.equal(compileComponentCss('', { composer: '.input' }), '')
  })

  it('rejects real DOM selectors, selector lists, nesting and extra states as a whole', () => {
    const selectors = [
      'body', 'html', ':root', '*', '.composer', '#composer', '[data-testid=compose]',
      'composer, sidebar', 'composer button', 'composer > button', 'composer + message',
      'composer::before', 'composer:hover:focus-within', 'composer:has(button)',
      'composer:not(.approval)', 'composer:focus', 'composer :hover', 'dark light composer',
      'dark:hover composer', 'light, composer', 'unknown', 'Composer',
    ]
    for (const selector of selectors) {
      const source = `composer { border-radius: 8px } ${selector} { border-width: 1px }`
      assert.equal(parseComponentCss(source).ok, false, selector)
      assert.equal(compileComponentCss(source, { composer: '.input' }), '', selector)
    }
    for (const source of ['composer { & { border-width: 1px } }', 'composer { border-width: 1px } trailing', 'composer { border-width: 1px']) {
      assert.equal(parseComponentCss(source).ok, false, source)
    }
  })

  it('rejects hiding, layout changes, content replacement and foreground overrides', () => {
    const declarations = [
      'display: none', 'visibility: hidden', 'opacity: 0', 'position: fixed', 'z-index: 999',
      'width: 0', 'height: 0', 'max-height: 0', 'overflow: hidden', 'clip-path: inset(100%)',
      'transform: scale(0)', 'pointer-events: none', 'user-select: none', 'content: none',
      'text-indent: -999px', 'color: var(--cc-bg)', '-webkit-text-fill-color: transparent',
      'text-shadow: 0 0 2px #fff', 'filter: opacity(0)', 'animation: blink 1s',
      '--cc-t1: #fff', 'all: unset', 'outline: none', 'font-size: 0', 'line-height: 0',
      'font-weight: 100', 'letter-spacing: -1px', 'font: 0/0 serif', 'text-transform: uppercase',
      'background: transparent', 'background-color: #000', 'background-color: var(--cc-t1)',
      'background-color: var(--cc-ac)', 'background-color: var(--cc-er-soft)',
    ]
    for (const declaration of declarations) assert.equal(parseComponentCss(`message { ${declaration} }`).ok, false, declaration)
  })

  it('rejects network, scripts, at-rules, HTML and CSS tokenization bypasses', () => {
    const sources = [
      '@import url(https://example.test/evil.css);',
      '@media screen { composer { border-width: 1px } }',
      'composer { background: url(https://example.test/pixel) }',
      'composer { background-image: image-set(url(x)) }',
      'composer { border-color: expression(alert(1)) }',
      'composer { border-color: var(--evil) }',
      'composer { border-color: var(--cc-ac, red) }',
      'composer { border-color: attr(data-color) }',
      'composer { border-radius: calc(1px + 1px) }',
      'composer { border-width: 1px !important }',
      String.raw`compo\73 er { border-width: 1px }`,
      String.raw`composer { bor\64 er: 1px solid #fff }`,
      String.raw`composer { border-color: v\61r(--cc-ac) }`,
      'composer/**/ { border-width: 1px }',
      'composer { border-/**/width: 1px }',
      'composer { border-color: var(--cc-ac)/**/ }',
      '</style><script>alert(1)</script>',
      'composer { border-width: 1px } <!-- -->',
      'compo\u200bser { border-width: 1px }',
      '\ufeffcomposer { border-width: 1px }',
      'composer { border-width:\u00001px }',
      'composer\f{ border-width: 1px }',
      'composer { border-color: "#fff" }',
    ]
    for (const source of sources) {
      const parsed = parseComponentCss(source)
      assert.equal(parsed.ok, false, source)
      if (!parsed.ok) assert.match(parsed.reason, /[\u4e00-\u9fff].*[A-Za-z]|[A-Za-z].*[\u4e00-\u9fff]/, 'actionable bilingual error')
      assert.equal(compileComponentCss(source, { composer: '.input' }), '', source)
    }
  })

  it('rejects malformed declarations, unknown functions and decorative values outside their bounds', () => {
    const declarations = [
      '', ';', 'border-width 1px', ': 1px', 'border-width: 1px;; border-color: #fff',
      'border-width: 1px; border-width: 2px', 'border-width: 5px', 'border-width: -1px',
      'border-width: 1e2px', 'border-width: Infinity', 'border-width: 1vh',
      'border-radius: 33px', 'border-radius: 999%', 'border-radius: 1px / 2px',
      'border-color: red', 'border-color: #12345', 'border-color: var( --cc-ac )',
      'border: 1px solid var(--cc-ac) red', 'border-style: hidden',
      'box-shadow: 0 0 25px var(--cc-bd)', 'box-shadow: 9px 0 0 var(--cc-bd)',
      'box-shadow: 0 0 0 5px var(--cc-bd)', 'box-shadow: 0 0 0 -1px var(--cc-bd)',
      'box-shadow: 0 0 0 rgba(var(--cc-t1-rgb), .26)',
      'box-shadow: 0 0 0 rgba(var(--cc-unknown-rgb), .1)',
      'box-shadow: 0 0 0 rgba(0, 0, 0, .1)', 'box-shadow: 0 0 0 #000',
      'font-size: 12px', 'font-size: 21px', 'font-size: .5em', 'line-height: 1.39',
      'line-height: 2.01', 'letter-spacing: 1.1px', 'letter-spacing: .09em',
      'font-family: Wingdings', 'font-family: url(font.woff)', 'font-weight: bolder',
    ]
    for (const declaration of declarations) assert.equal(parseComponentCss(`composer { ${declaration} }`).ok, false, declaration)
    assert.equal(parseComponentCss('code { font-size: 19px }').ok, false)
    assert.equal(parseComponentCss('code { font-size: 10px }').ok, false)
  })

  it('bounds source length, rules, per-rule declarations and total declarations', () => {
    const one = 'composer { border-radius: 8px }'
    assert.equal(parseComponentCss(one.padEnd(8192, ' ')).ok, true)
    assert.equal(parseComponentCss(one.padEnd(8193, ' ')).ok, false)
    assert.equal(parseComponentCss(`${one}\n`.repeat(32)).ok, true)
    assert.equal(parseComponentCss(`${one}\n`.repeat(33)).ok, false)
    const declarations = [
      'border: 1px solid #abc', 'border-top: 1px solid #abc', 'border-right: 1px solid #abc',
      'border-bottom: 1px solid #abc', 'border-left: 1px solid #abc', 'border-width: 1px',
      'border-style: solid', 'border-color: #abc', 'border-radius: 4px',
      'border-top-left-radius: 4px', 'border-top-right-radius: 4px',
      'border-bottom-left-radius: 4px', 'border-bottom-right-radius: 4px',
      'font-size: 14px', 'font-weight: 500', 'line-height: 1.5',
    ].join('; ')
    const full = `composer { ${declarations} }`
    assert.equal(parseComponentCss(full).ok, true)
    assert.equal(parseComponentCss(`composer { ${declarations}; font-style: italic }`).ok, false)
    assert.equal(parseComponentCss(`${full}\n`.repeat(8)).ok, true)
    assert.equal(parseComponentCss(`${full}\n`.repeat(8) + one).ok, false)
  })

  it('fails closed for non-text input and invalid adapter/root boundaries', () => {
    for (const raw of [undefined, null, 12, [], {}, new String('composer { border-width: 1px }')]) {
      assert.equal(parseComponentCss(raw).ok, false)
    }
    const source = 'composer { border-width: 1px }'
    for (const selector of ['.a} body { display: none', '.a), body, :is(.b)', '.a/*comment*/', '.a; body', '.a[title="unterminated]']) {
      assert.equal(compileComponentCss(source, { composer: selector }), '', selector)
    }
    for (const root of ['body', 'html', 'html[data-skin], body', 'html[data-skin] .approval', 'html[data-skin] { display: none }']) {
      assert.equal(compileComponentCss(source, { composer: '.input' }, root), '', root)
    }
  })

  it('supports the actual cc-haha slash-bearing navigation class without accepting comments', () => {
    const source = 'nav { border-width: 1px }'
    assert.match(compileComponentCss(source, { nav: '.sidebar-panel button[class~="group/nav"]' }), /border-width: 1px/)
    assert.equal(compileComponentCss(source, { nav: '.a/*comment*/' }), '')
  })
})
