// Playwright for the optional browser checks, wherever it is installed. The
// repository has no runtime dependencies, so it is never a package.json entry:
// install it once (`npm i -g playwright && npx playwright install chromium`)
// or point PLAYWRIGHT_MODULE at an existing copy, and CHROMIUM_EXECUTABLE at a
// particular browser if Playwright's own one is not wanted.
import { execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { join } from 'node:path'

export function loadPlaywright(root) {
  const tries = [process.env.PLAYWRIGHT_MODULE, 'playwright']
  try { tries.push(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')) } catch { /* no npm */ }
  const load = createRequire(join(root, 'package.json'))
  for (const name of tries.filter(Boolean)) {
    try { return load(name) } catch { /* next */ }
  }
  console.error('Playwright not found. Install it with: npm i -g playwright && npx playwright install chromium (or set PLAYWRIGHT_MODULE)')
  process.exit(2)
}

/** Launch options: headless, and CHROMIUM_EXECUTABLE when it is set. */
export const launchOptions = (extra = {}) => ({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
  ...extra,
})
