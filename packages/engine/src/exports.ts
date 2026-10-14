import { hex, lch } from './color.ts'
import type { ThemeInputs, ThemeTokens, Variant } from './generate.ts'

/**
 * The same palette for other tools on the desk: VS Code, Windows Terminal
 * and Ghostty. The 16 ANSI colours follow the theme's status colours so a
 * red in the terminal reads as the same red as an error in cc-haha.
 */

type Ansi = Record<
  | 'black' | 'red' | 'green' | 'yellow' | 'blue' | 'purple' | 'cyan' | 'white'
  | 'brightBlack' | 'brightRed' | 'brightGreen' | 'brightYellow' | 'brightBlue' | 'brightPurple' | 'brightCyan' | 'brightWhite',
  string
>

function ansi(t: ThemeTokens, inp: Pick<ThemeInputs, 'nh' | 'nc'>, variant: Variant): Ansi {
  const dark = variant === 'dark'
  const L = dark ? 0.72 : 0.5
  const Lb = dark ? 0.8 : 0.42
  const c = (l: number, chroma: number, h: number) => hex(lch(l, chroma, h))
  return {
    black: dark ? c(0.3, inp.nc, inp.nh) : t.t1, red: t['er-ink'], green: t['ok-ink'], yellow: t['wn-ink'],
    blue: t['info-ink'], purple: c(L, 0.12, 310), cyan: t.teal, white: dark ? t.t2 : c(0.86, inp.nc, inp.nh),
    brightBlack: t.t3, brightRed: c(Lb, 0.16, 25), brightGreen: c(Lb, 0.11, 152), brightYellow: c(Lb, 0.12, 80),
    brightBlue: c(Lb, 0.12, 258), brightPurple: c(Lb, 0.12, 310), brightCyan: c(Lb, 0.08, 190), brightWhite: dark ? t.t1 : c(0.95, inp.nc, inp.nh),
  }
}

const ANSI_ORDER: ReadonlyArray<keyof Ansi> = [
  'black', 'red', 'green', 'yellow', 'blue', 'purple', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightPurple', 'brightCyan', 'brightWhite',
]

/** A Windows Terminal colour scheme (paste into `schemes` in settings.json). */
export function exportWindowsTerminal(t: ThemeTokens, inp: Pick<ThemeInputs, 'nh' | 'nc'>, variant: Variant, name: string): string {
  return JSON.stringify({ name, background: t.bg, foreground: t.t1, cursorColor: t.ac, selectionBackground: t['ac-soft-hover'], ...ansi(t, inp, variant) }, null, 2)
}

/** A Ghostty config fragment. */
export function exportGhostty(t: ThemeTokens, inp: Pick<ThemeInputs, 'nh' | 'nc'>, variant: Variant): string {
  const a = ansi(t, inp, variant)
  return [
    `background = ${t.bg}`, `foreground = ${t.t1}`, `cursor-color = ${t.ac}`, `selection-background = ${t['ac-soft-hover']}`,
    ...ANSI_ORDER.map((k, i) => `palette = ${i}=${a[k]}`),
  ].join('\n')
}

/** VS Code `workbench.colorCustomizations` (paste into settings.json). */
export function exportVSCode(t: ThemeTokens, inp: Pick<ThemeInputs, 'nh' | 'nc'>, variant: Variant): string {
  const a = ansi(t, inp, variant)
  const terminal: Record<string, string> = {}
  for (const k of ANSI_ORDER) {
    const name = k.replace('purple', 'magenta').replace('Purple', 'Magenta')
    terminal[`terminal.ansi${name[0].toUpperCase()}${name.slice(1)}`] = a[k]
  }
  return JSON.stringify({
    'workbench.colorCustomizations': {
      'editor.background': t.bg, 'editor.foreground': t.t1, 'editorLineNumber.foreground': t.t3,
      'editor.selectionBackground': t['ac-soft-hover'], 'editorCursor.foreground': t.ac,
      'sideBar.background': t.s0, 'sideBar.foreground': t.t2, 'activityBar.background': t.s0, 'activityBar.foreground': t.t1,
      'titleBar.activeBackground': t.s0, 'statusBar.background': t.s0, 'statusBar.foreground': t.t2,
      'tab.activeBackground': t.bg, 'tab.inactiveBackground': t.s0, 'panel.background': t.s0, 'panel.border': t.bd,
      'focusBorder': t.ac, 'button.background': t.ac2, 'button.foreground': t['on-ac'], 'textLink.foreground': t.info,
      'list.activeSelectionBackground': t.s1, 'list.hoverBackground': t.s1, 'input.background': t.s2, 'input.border': t.bd2,
      'diffEditor.insertedLineBackground': t['diff-add'], 'diffEditor.removedLineBackground': t['diff-del'],
      'terminal.background': t.bg, 'terminal.foreground': t.t1, ...terminal,
    },
  }, null, 2)
}
