import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { PACK_LIMITS, buildThemePack, readThemePack, readZip, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { png } from '../../../packages/engine/test/fixtures/png.ts'
import { assertSafeLocalPath, detectPillowPython, prepareBackgroundImage, prepareDecorImage } from '../src/image-ops.ts'
import { loadOfficialNames } from '../src/cli.ts'
import { MAX_MESSAGE_BYTES, McpServer, attachStdio, formatFramed, type JsonRpcResponse } from '../src/server.ts'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const OFFICIAL_DIR = join(REPO_ROOT, 'themes')

function makeTempDir(prefix = 'cc-haha-mcp-test-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function makeServer(dataDir: string) {
  return new McpServer({
    repoRoot: REPO_ROOT,
    dataDir,
    officialDir: OFFICIAL_DIR,
    officialNames: { 'official-vermilion': 'Vermilion Pavilion · Warm Atelier' },
    version: '0.1.8',
    petsRoot: join(dataDir, 'pets'),
  })
}

async function callTool(server: McpServer, name: string, args: Record<string, unknown> = {}) {
  const res = await server.handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  })
  assert.ok(res && 'result' in res)
  return res.result as { isError?: boolean; structuredContent?: Record<string, unknown>; content: Array<{ type: string; text: string }> }
}

describe('cc-haha-skin local MCP server', () => {
  it('completes JSON-RPC handshake, lists tools/resources/prompts, and ignores notifications', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)
      const init = await server.handleMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', clientInfo: { name: 'test', version: '1.0' } },
      })
      assert.equal(init?.error, undefined)
      const initRes = init?.result as { protocolVersion: string; serverInfo: { name: string } }
      assert.equal(initRes.protocolVersion, '2025-03-26')
      assert.equal(initRes.serverInfo.name, 'cc-haha-skin')

      const notif = await server.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' })
      assert.equal(notif, null)

      const ping = await server.handleMessage({ jsonrpc: '2.0', id: 2, method: 'ping' })
      assert.deepEqual(ping?.result, {})

      const tools = (await server.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' }))?.result as {
        tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>
      }
      const toolNames = tools.tools.map(t => t.name)
      assert.deepEqual(toolNames, [
        'get_asset_prompt',
        'list_design_options',
        'build_theme_pack',
        'audit_theme_pack',
        'repair_theme_pack',
        'list_local_themes',
        'install_theme_pack',
      ])

      const resources = (await server.handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' }))?.result as {
        resources: Array<{ uri: string }>
      }
      assert.equal(resources.resources.length, 4)
      const ornRes = (
        await server.handleMessage({ jsonrpc: '2.0', id: 5, method: 'resources/read', params: { uri: 'cchaha://catalog/ornaments' } })
      )?.result as { contents: Array<{ text: string }> }
      assert.ok(JSON.parse(ornRes.contents[0].text).builtIn.includes('origami'))

      const prompts = (await server.handleMessage({ jsonrpc: '2.0', id: 6, method: 'prompts/list' }))?.result as {
        prompts: Array<{ name: string }>
      }
      assert.equal(prompts.prompts.length, 2)
      const promptMsg = (
        await server.handleMessage({
          jsonrpc: '2.0',
          id: 7,
          method: 'prompts/get',
          params: { name: 'create-theme-workflow', arguments: { idea: '秋日红枫书房', mood: 'light' } },
        })
      )?.result as { messages: Array<{ content: { text: string } }> }
      assert.match(promptMsg.messages[0].content.text, /秋日红枫书房/)

      const badMethod = await server.handleMessage({ jsonrpc: '2.0', id: 8, method: 'nope/method' })
      assert.equal(badMethod?.error?.code, -32601)

      const badTool = await server.handleMessage({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'missing_tool' } })
      assert.equal(badTool?.error?.code, -32602)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('supports both newline-delimited JSON and Content-Length stdio framing', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)
      const input = new PassThrough()
      const output = new PassThrough()
      let rawOut = ''
      output.on('data', chunk => {
        rawOut += chunk.toString('utf8')
      })
      const transport = attachStdio(server, input, output)

      // 1. Line-delimited JSON + parse error recovery
      input.write(JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'ping' }) + '\n')
      input.write('{not valid json\n')
      // 2. Content-Length framed JSON
      const body = JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'ping' })
      input.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`)

      await new Promise(r => setTimeout(r, 80))
      transport.close()

      assert.match(rawOut, /"id":10,"result":\{\}/)
      assert.match(rawOut, /"code":-32700/)
      assert.match(rawOut, /Content-Length:\s*\d+\r\n\r\n\{"jsonrpc":"2\.0","id":11,"result":\{\}\}/)

      // Verify formatFramed helper directly
      const framed = formatFramed({ jsonrpc: '2.0', id: 1, result: {} } as JsonRpcResponse, 'content-length')
      assert.ok(framed.startsWith('Content-Length: '))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('generates prompts for all 5 asset types in zh and en and rejects unknown types', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)
      for (const assetType of ['background', 'frame', 'particle', 'sticker', 'pet']) {
        const resZh = await callTool(server, 'get_asset_prompt', { assetType, subject: '朱砂折鹤', style: 'watercolor', mood: 'light', lang: 'zh' })
        assert.notEqual(resZh.isError, true)
        const dataZh = resZh.structuredContent!
        assert.equal(dataZh.assetType, assetType)
        assert.ok(typeof dataZh.prompt === 'string' && dataZh.prompt.length > 40)
        assert.match(String(dataZh.recommendedSize), assetType === 'background' ? /16:10/ : /1:1/)

        const resEn = await callTool(server, 'get_asset_prompt', { assetType, subject: 'vermilion crane', style: 'watercolor', mood: 'dark', lang: 'en' })
        assert.notEqual(resEn.isError, true)
        assert.ok(String(resEn.structuredContent!.prompt).length > 40)
      }

      const bad = await callTool(server, 'get_asset_prompt', { assetType: 'video' })
      assert.equal(bad.isError, true)
      assert.match(bad.content[0].text, /Unsupported assetType/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('lists all design options including origami frame and vermilion preset', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)
      const res = await callTool(server, 'list_design_options')
      assert.notEqual(res.isError, true)
      const data = res.structuredContent!
      assert.ok((data.frames as string[]).includes('origami'))
      assert.ok((data.frames as string[]).includes('custom'))
      assert.ok((data.presets as Array<{ id: string }>).some(p => p.id === 'vermilion'))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('builds, audits, and installs pure-palette and full-asset themes into isolated library', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // 1. Pure-palette theme (works without any picture)
      const pure = await callTool(server, 'build_theme_pack', {
        name: '极简测试',
        author: 'tester',
        license: 'cc0',
        preset: 'minimal',
        mode: 'light',
        nh: 42,
        ah: 24,
      })
      assert.notEqual(pure.isError, true, pure.content[0].text)
      const pureData = pure.structuredContent!
      assert.equal((pureData.readability as { allPassed: boolean }).allPassed, true)

      // Refuses reserved official-* prefix
      const badId = await callTool(server, 'build_theme_pack', { name: '非法', id: 'official-hack' })
      assert.equal(badId.isError, true)
      assert.match(badId.content[0].text, /official-/)

      // 2. Full flagship theme using real vermilion assets + optional synthetic 9-slice frame cutout
      const py = detectPillowPython()
      let framePath: string | undefined
      if (py) {
        framePath = join(tmp, 'raw-frame.png')
        execFileSync(py, [
          '-c',
          `from PIL import Image, ImageDraw; im = Image.new("RGB", (256, 256), (255, 255, 255)); d = ImageDraw.Draw(im); d.rectangle([0, 0, 255, 255], outline=(180, 60, 40), width=22); im.save(r"${framePath}", "PNG")`,
        ])
      }

      const full = await callTool(server, 'build_theme_pack', {
        name: '工坊联测主题',
        id: 'mcp-atelier-qa',
        author: 'tester',
        license: 'cc0',
        preset: 'vermilion',
        backgroundPath: join(OFFICIAL_DIR, 'vermilion', 'background.webp'),
        particleImagePath: join(OFFICIAL_DIR, 'vermilion', 'particle.png'),
        particleHabit: 'fall',
        stickerPaths: [{ path: join(OFFICIAL_DIR, 'vermilion', 'sticker-1.png'), anchor: 'composer', size: 84 }],
        petImagePath: join(OFFICIAL_DIR, 'vermilion', 'pet.png'),
        petName: '测试折鹤',
        ...(framePath ? { frameImagePath: framePath, frameSlice: [24, 24, 24, 24] } : { frame: 'origami' }),
      })
      assert.notEqual(full.isError, true, full.content[0].text)
      const fullData = full.structuredContent!
      assert.equal(fullData.id, 'mcp-atelier-qa')
      assert.equal((fullData.readability as { allPassed: boolean }).allPassed, true)
      if (framePath) {
        const cutouts = (fullData.imageProcessing as { cutouts: Record<string, boolean> }).cutouts
        assert.equal(cutouts.frame, true, 'expected 9-slice white frame center cutout to trigger')
      }

      // 3. Audit both the generated .zip AND unpacked official folder themes/vermilion
      const auditZip = await callTool(server, 'audit_theme_pack', { packPath: String(fullData.outputPath) })
      assert.notEqual(auditZip.isError, true)
      assert.equal(auditZip.structuredContent!.ok, true)

      const auditOfficial = await callTool(server, 'audit_theme_pack', { packPath: join(OFFICIAL_DIR, 'vermilion') })
      assert.notEqual(auditOfficial.isError, true)
      assert.equal(auditOfficial.structuredContent!.ok, true)
      assert.equal(auditOfficial.structuredContent!.id, 'official-vermilion')

      // 4. Install into isolated local library (import-only first, then activate)
      const imp1 = await callTool(server, 'install_theme_pack', { packPath: String(fullData.outputPath), activate: false })
      assert.notEqual(imp1.isError, true, imp1.content[0].text)
      assert.equal(imp1.structuredContent!.activated, false)
      assert.equal(imp1.structuredContent!.currentThemeId, null)

      const imp2 = await callTool(server, 'install_theme_pack', { packPath: String(fullData.outputPath), activate: true })
      assert.notEqual(imp2.isError, true)
      assert.equal(imp2.structuredContent!.replaced, true)
      assert.equal(imp2.structuredContent!.currentThemeId, 'mcp-atelier-qa')

      const list = await callTool(server, 'list_local_themes', { source: 'all' })
      assert.notEqual(list.isError, true)
      const listData = list.structuredContent!
      assert.equal(listData.officialCount, 23)
      assert.equal(listData.importedCount, 1)
      assert.equal(listData.currentThemeId, 'mcp-atelier-qa')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('repairs failing readability contrast tokens while respecting remix license protection', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)
      const makeBrokenZip = async (license: 'personal' | 'cc0', fileName: string) => {
        const design: ThemeDesign = {
          mode: 'light',
          nh: 40,
          nc: 0.01,
          ah: 24,
          acc: 0.12,
          radius: 1,
          overrides: { light: { t2: '#ECEBE8', t3: '#ECEBE8' }, dark: {} },
          background: null,
          name: '低对比测试',
          author: 'tester',
          license,
          version: '1.0.0',
          remixOf: null,
        }
        const files = await buildThemePack(design, null, { id: `mcp-broken-${license}`, createdAt: '2026-11-27T00:00:00Z' })
        const p = join(tmp, fileName)
        writeFileSync(p, writeZip(files))
        return p
      }

      // Personal license pack refused without allowPersonalEdit=true
      const personalPath = await makeBrokenZip('personal', 'broken-personal.zip')
      const refused = await callTool(server, 'repair_theme_pack', { packPath: personalPath })
      assert.equal(refused.isError, true)
      assert.match(refused.content[0].text, /non-remixable license/)

      // CC0 broken pack fails audit then repairs cleanly to 100% pass and bumps version
      const cc0Path = await makeBrokenZip('cc0', 'broken-cc0.zip')
      const before = await callTool(server, 'audit_theme_pack', { packPath: cc0Path })
      assert.equal(before.structuredContent!.ok, false)

      const fixed = await callTool(server, 'repair_theme_pack', { packPath: cc0Path })
      assert.notEqual(fixed.isError, true, fixed.content[0].text)
      assert.equal(fixed.structuredContent!.ok, true)
      assert.equal(fixed.structuredContent!.version, '1.0.1')
      assert.equal((fixed.structuredContent!.after as { allPassed: boolean }).allPassed, true)

      const afterAudit = await callTool(server, 'audit_theme_pack', { packPath: String(fixed.structuredContent!.outputPath) })
      assert.equal(afterAudit.structuredContent!.ok, true)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('spawns cli.ts as a real stdio MCP child process and completes initialize -> tools/call', async () => {
    const tmp = makeTempDir()
    try {
      const cli = join(REPO_ROOT, 'apps', 'mcp', 'src', 'cli.ts')
      const child = spawn(process.execPath, [cli, '--data-dir', tmp], { stdio: ['pipe', 'pipe', 'pipe'] })
      const lines: JsonRpcResponse[] = []
      let buf = ''
      child.stdout.on('data', chunk => {
        buf += chunk.toString('utf8')
        let idx = buf.indexOf('\n')
        while (idx >= 0) {
          const line = buf.slice(0, idx).trim()
          buf = buf.slice(idx + 1)
          if (line) lines.push(JSON.parse(line) as JsonRpcResponse)
          idx = buf.indexOf('\n')
        }
      })

      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) + '\n')
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
      child.stdin.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'get_asset_prompt', arguments: { assetType: 'particle', subject: '秋红枫叶', lang: 'zh' } },
        }) + '\n',
      )
      child.stdin.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'list_local_themes', arguments: { source: 'official' } },
        }) + '\n',
      )

      for (let i = 0; i < 60 && lines.length < 3; i++) await new Promise(r => setTimeout(r, 50))
      child.stdin.end()
      await new Promise<void>(resolveClose => child.once('close', () => resolveClose()))

      assert.equal(lines.length, 3)
      assert.equal(lines[0].id, 1)
      assert.equal((lines[0].result as { serverInfo: { name: string } }).serverInfo.name, 'cc-haha-skin')
      assert.equal(lines[1].id, 2)
      const callRes = lines[1].result as { structuredContent?: { assetType?: string; prompt?: string } }
      assert.equal(callRes.structuredContent?.assetType, 'particle')
      assert.match(String(callRes.structuredContent?.prompt), /枫叶/)
      assert.equal(lines[2].id, 3)
      const listRes = lines[2].result as { structuredContent?: { themes?: Array<{ id: string; nameEn?: string | null }> } }
      const vermilion = listRes.structuredContent?.themes?.find(t => t.id === 'official-vermilion')
      assert.equal(vermilion?.nameEn, 'Vermilion Pavilion · Warm Atelier')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('loads official English theme names from keyed official.json object and tolerates array format', () => {
    const names = loadOfficialNames(REPO_ROOT)
    assert.equal(names['official-vermilion'], 'Vermilion Pavilion · Warm Atelier')
    assert.equal(names['official-dawn'], 'Dawn Hills')
    assert.equal(names['$comment'], undefined)

    const tmp = makeTempDir('cc-haha-official-names-')
    try {
      mkdirSync(join(tmp, 'apps', 'web', 'data'), { recursive: true })
      writeFileSync(
        join(tmp, 'apps', 'web', 'data', 'official.json'),
        JSON.stringify([
          { id: 'official-array-a', nameEn: 'Array Legacy A' },
          { id: 'official-array-b', en: { name: 'Array Nested B' } },
        ]),
      )
      const arrNames = loadOfficialNames(tmp)
      assert.equal(arrNames['official-array-a'], 'Array Legacy A')
      assert.equal(arrNames['official-array-b'], 'Array Nested B')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('enforces safe local paths, outputPath confinement/overwrite rules, folder limits, petName truncation, and passthrough image bounds (E4)', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // 1. assertSafeLocalPath rejects NUL, UNC, extended/device paths, reserved device names, and symlink/junction ancestors.
      assert.throws(() => assertSafeLocalPath('bad\0path.zip'), /NUL/)
      assert.throws(() => assertSafeLocalPath('\\\\server\\share\\theme.zip'), /UNC|device/)
      assert.throws(() => assertSafeLocalPath('//server/share/theme.zip'), /UNC|device/)
      assert.throws(() => assertSafeLocalPath('\\\\?\\C:\\theme.zip'), /UNC|device/)
      assert.throws(() => assertSafeLocalPath('\\\\.\\pipe\\test'), /UNC|device/)
      for (const reserved of ['CON', 'con.zip', 'NUL', 'aux.png', 'COM1', 'LPT9.zip', join(tmp, 'PRN', 'x.zip')]) {
        assert.throws(() => assertSafeLocalPath(reserved), /reserved device/, reserved)
      }

      const realDir = join(tmp, 'real-dir')
      mkdirSync(realDir, { recursive: true })
      writeFileSync(join(realDir, 'sample.txt'), 'ok')
      // Deterministic symlink/ancestor check via lstat hook (works even in sandboxes that disallow creating symlinks).
      const fakeTarget = join(realDir, 'symlink-file.zip')
      assert.throws(
        () =>
          assertSafeLocalPath(fakeTarget, ((p: string) => ({
            isSymbolicLink: () => p === fakeTarget,
            isDirectory: () => p !== fakeTarget,
          })) as unknown as typeof import('node:fs').lstatSync),
        /symbolic link/,
      )
      assert.throws(
        () =>
          assertSafeLocalPath(fakeTarget, ((p: string) => ({
            isSymbolicLink: () => p === realDir,
            isDirectory: () => p !== fakeTarget,
          })) as unknown as typeof import('node:fs').lstatSync),
        /symbolic link/,
      )
      const linkDir = join(tmp, 'link-dir')
      let createdRealSymlink = false
      try {
        symlinkSync(realDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir')
        createdRealSymlink = true
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'EPERM') throw err
      }
      if (createdRealSymlink) {
        assert.throws(() => assertSafeLocalPath(join(linkDir, 'sample.txt')), /symbolic link/)
      }

      // 2. outputPath requires .zip, confines relative paths to <dataDir>/mcp-builds, and blocks overwrites unless overwrite=true.
      const nonZip = await callTool(server, 'build_theme_pack', { name: '扩展名检查', id: 'mcp-ext-check', outputPath: 'not-a-zip.exe' })
      assert.equal(nonZip.isError, true)
      assert.match(nonZip.content[0].text, /\.zip/)

      const relEscape = await callTool(server, 'build_theme_pack', { name: '相对逃逸', id: 'mcp-rel-escape', outputPath: '../../escape.zip' })
      assert.equal(relEscape.isError, true)
      assert.match(relEscape.content[0].text, /Relative outputPath/)

      const relOk = await callTool(server, 'build_theme_pack', { name: '相对输出', id: 'mcp-rel-ok', outputPath: 'sub/custom.zip' })
      assert.notEqual(relOk.isError, true, relOk.content[0].text)
      const relPath = String(relOk.structuredContent!.outputPath)
      assert.ok(relPath.startsWith(join(tmp, 'mcp-builds')), `expected relative output under mcp-builds, got ${relPath}`)
      assert.equal(existsSync(relPath), true)

      const noOverwrite = await callTool(server, 'build_theme_pack', { name: '禁止覆盖', id: 'mcp-rel-ok', outputPath: 'sub/custom.zip' })
      assert.equal(noOverwrite.isError, true)
      assert.match(noOverwrite.content[0].text, /already exists/)

      const withOverwrite = await callTool(server, 'build_theme_pack', { name: '允许覆盖', id: 'mcp-rel-ok', outputPath: 'sub/custom.zip', overwrite: true })
      assert.notEqual(withOverwrite.isError, true, withOverwrite.content[0].text)

      // 3. Long theme name (>40 chars) without petName truncates pet.name cleanly to <=40 chars so read-back keeps pet.
      const longName = '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥一二三四五六七八九十长名字测试主题'
      assert.ok(longName.length > 40 && longName.length <= 60)
      const petFile = join(tmp, 'pet-64.png')
      writeFileSync(petFile, png(64, 64))
      const longPetBuild = await callTool(server, 'build_theme_pack', {
        name: longName,
        id: 'mcp-long-pet-name',
        petImagePath: petFile,
        autoCutout: false,
      })
      assert.notEqual(longPetBuild.isError, true, longPetBuild.content[0].text)
      const builtBytes = await readZip(new Uint8Array(await import('node:fs').then(m => m.readFileSync(String(longPetBuild.structuredContent!.outputPath)))))
      const builtPack = await readThemePack(builtBytes)
      assert.ok(builtPack.design.pet && builtPack.design.pet.name.length <= 40 && builtPack.design.pet.name.length > 0)

      // 4. readPackOrFolder rejects symlinked folders (when OS permits creating one) and folders exceeding PACK_LIMITS.maxEntries.
      if (createdRealSymlink) {
        const symAudit = await callTool(server, 'audit_theme_pack', { packPath: linkDir })
        assert.equal(symAudit.isError, true)
        assert.match(symAudit.content[0].text, /symbolic link/)
      }

      const crowdedDir = join(tmp, 'too-many-files')
      mkdirSync(crowdedDir, { recursive: true })
      for (let i = 0; i <= PACK_LIMITS.maxEntries; i++) {
        writeFileSync(join(crowdedDir, `f-${i}.txt`), 'x')
      }
      const crowdedAudit = await callTool(server, 'audit_theme_pack', { packPath: crowdedDir })
      assert.equal(crowdedAudit.isError, true)
      assert.match(crowdedAudit.content[0].text, /maximum file count/)

      // 5. image-ops passthrough enforces background dimension bounds (200x120..8192x8192) and rejects animated images.
      const tinyPng = join(tmp, 'tiny-bg.png')
      writeFileSync(tinyPng, png(64, 64))
      assert.throws(() => prepareBackgroundImage(tinyPng, { usePillow: false }), /200x120/)

      const okPng = join(tmp, 'ok-bg.png')
      writeFileSync(okPng, png(240, 160))
      const okBg = prepareBackgroundImage(okPng, { usePillow: false })
      assert.equal(okBg.processedBy, 'passthrough')
      assert.equal(okBg.width, 240)
      assert.equal(okBg.height, 160)

      // If Pillow is available, verify oversized decor downscale before flood_cut works cleanly.
      const py = detectPillowPython()
      if (py) {
        const bigDecor = join(tmp, 'big-particle.png')
        execFileSync(py, [
          '-c',
          `from PIL import Image, ImageDraw; im = Image.new("RGB", (900, 900), (255, 255, 255)); d = ImageDraw.Draw(im); d.ellipse([260, 260, 640, 640], fill=(200, 70, 50)); im.save(r"${bigDecor}", "PNG")`,
        ])
        const prep = prepareDecorImage(bigDecor, 'particle', { autoCutout: true })
        assert.equal(prep.didCutout, true)
        assert.ok(prep.width <= 256 && prep.height <= 256)
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('hardens stdio framing for arbitrary leading MIME headers, earlier LF/CRLF header ends, and MAX_MESSAGE_BYTES limits', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)
      const input = new PassThrough()
      const output = new PassThrough()
      let rawOut = ''
      output.on('data', chunk => {
        rawOut += chunk.toString('utf8')
      })
      const errors: string[] = []
      const transport = attachStdio(server, input, output, err => errors.push(err.message))

      // 1. Content-Type header preceding Content-Length + LF-only frame immediately followed by CRLF frame in the same chunk!
      const b1 = JSON.stringify({ jsonrpc: '2.0', id: 21, method: 'ping' })
      const b2 = JSON.stringify({ jsonrpc: '2.0', id: 22, method: 'ping' })
      input.write(
        `Content-Type: application/vscode-jsonrpc; charset=utf-8\nContent-Length: ${Buffer.byteLength(b1, 'utf8')}\n\n${b1}`
        + `Content-Length: ${Buffer.byteLength(b2, 'utf8')}\r\n\r\n${b2}`,
      )

      // 2. Oversized Content-Length rejected cleanly with -32600.
      input.write(`Content-Length: ${MAX_MESSAGE_BYTES + 1}\r\n\r\n{}`)

      // 3. Oversized line rejected cleanly, followed by a valid message that still works.
      const huge = Buffer.alloc(MAX_MESSAGE_BYTES + 16, 0x61)
      input.write(huge)
      input.write('\n')
      input.write(JSON.stringify({ jsonrpc: '2.0', id: 23, method: 'ping' }) + '\n')

      await new Promise(r => setTimeout(r, 120))
      transport.close()

      assert.match(rawOut, /"id":21,"result":\{\}/)
      assert.match(rawOut, /"id":22,"result":\{\}/)
      assert.match(rawOut, /"id":23,"result":\{\}/)
      assert.match(rawOut, /"code":-32600/)
      assert.ok(errors.some(e => /Content-Length out of range/.test(e)))
      assert.ok(errors.some(e => /exceeds maximum size/.test(e)))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
