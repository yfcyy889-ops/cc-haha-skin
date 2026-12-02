import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { DEFAULT_PRESENTATION, PACK_LIMITS, buildThemePack, petFolderName, readThemePack, readZip, writeZip, type ThemeDesign } from '../../../packages/engine/src/index.ts'
import { png } from '../../../packages/engine/test/fixtures/png.ts'
import {
  LIVE_COMMAND_MAX_QUEUE,
  LIVE_COMMAND_TTL_MS,
  isPidAlive,
  liveCommandsDir,
  liveReceiptsDir,
  liveStatusFile,
  readLiveStatus,
  sendLiveCommand,
  type LiveCommandPayload,
  type LiveCommandReceipt,
} from '../src/cchaha-bridge.ts'
import { assertSafeLocalPath, detectPillowPython, prepareBackgroundImage, prepareDecorImage } from '../src/image-ops.ts'
import { loadOfficialNames } from '../src/cli.ts'
import { MAX_MESSAGE_BYTES, McpServer, attachStdio, formatFramed, type JsonRpcResponse } from '../src/server.ts'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const OFFICIAL_DIR = join(REPO_ROOT, 'themes')

function makeTempDir(prefix = 'cc-haha-mcp-test-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function makeServer(dataDir: string, officialDir = OFFICIAL_DIR) {
  return new McpServer({
    repoRoot: REPO_ROOT,
    dataDir,
    officialDir,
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
      const initRes = init?.result as { protocolVersion: string; serverInfo: { name: string }; instructions?: string }
      assert.equal(initRes.protocolVersion, '2025-03-26')
      assert.equal(initRes.serverInfo.name, 'cc-haha-skin')
      assert.match(String(initRes.instructions), /get_cchaha_status/)
      assert.match(String(initRes.instructions), /apply_live_theme/)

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
        'get_cchaha_status',
        'apply_live_theme',
        'tweak_cchaha_theme',
        'install_theme_pet',
      ])

      const resources = (await server.handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' }))?.result as {
        resources: Array<{ uri: string }>
      }
      assert.equal(resources.resources.length, 5)
      assert.ok(resources.resources.some(r => r.uri === 'cchaha://runtime/status'))
      const ornRes = (
        await server.handleMessage({ jsonrpc: '2.0', id: 5, method: 'resources/read', params: { uri: 'cchaha://catalog/ornaments' } })
      )?.result as { contents: Array<{ text: string }> }
      assert.ok(JSON.parse(ornRes.contents[0].text).builtIn.includes('origami'))

      const runtimeRes = (
        await server.handleMessage({ jsonrpc: '2.0', id: 51, method: 'resources/read', params: { uri: 'cchaha://runtime/status' } })
      )?.result as { contents: Array<{ text: string }> }
      const runtimeJson = JSON.parse(runtimeRes.contents[0].text)
      assert.equal(runtimeJson.liveRunning, false)
      assert.equal(runtimeJson.library.officialCount, 35)

      const prompts = (await server.handleMessage({ jsonrpc: '2.0', id: 6, method: 'prompts/list' }))?.result as {
        prompts: Array<{ name: string }>
      }
      assert.equal(prompts.prompts.length, 3)
      assert.ok(prompts.prompts.some(p => p.name === 'cchaha-instant-makeover'))
      const promptMsg = (
        await server.handleMessage({
          jsonrpc: '2.0',
          id: 7,
          method: 'prompts/get',
          params: { name: 'create-theme-workflow', arguments: { idea: '秋日红枫书房', mood: 'light' } },
        })
      )?.result as { messages: Array<{ content: { text: string } }> }
      assert.match(promptMsg.messages[0].content.text, /秋日红枫书房/)

      const makeoverPrompt = (
        await server.handleMessage({
          jsonrpc: '2.0',
          id: 71,
          method: 'prompts/get',
          params: { name: 'cchaha-instant-makeover', arguments: { idea: '雨夜赛博书房', mood: 'dark' } },
        })
      )?.result as { messages: Array<{ content: { text: string } }> }
      const makeoverText = makeoverPrompt.messages[0].content.text
      assert.match(makeoverText, /雨夜赛博书房/)
      assert.match(makeoverText, /get_cchaha_status/)
      assert.match(makeoverText, /install_theme_pack/)
      assert.match(makeoverText, /tweak_cchaha_theme/)
      assert.match(makeoverText, /install_theme_pet/)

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
        bubble: 'glass',
        glow: 0.35,
        radius: 1.25,
        overrides: { dark: { '--cc-ac': '#E59A4B' } },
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
      assert.equal(((fullData.palette as { darkSwatches: { accent: string } }).darkSwatches.accent), '#E59A4B')
      if (framePath) {
        const cutouts = (fullData.imageProcessing as { cutouts: Record<string, boolean> }).cutouts
        assert.equal(cutouts.frame, true, 'expected 9-slice white frame center cutout to trigger')
      }

      const badOverride = await callTool(server, 'build_theme_pack', {
        name: '非法覆盖检查',
        id: 'mcp-bad-ov',
        overrides: { light: { bg: 'not-a-hex' } },
      })
      assert.equal(badOverride.isError, true)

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
      assert.equal(listData.officialCount, 35)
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

      // 2. Oversized Content-Length rejected cleanly with -32600, discarding the exact body bytes without desyncing the next frame.
      const oversizedBody = Buffer.alloc(MAX_MESSAGE_BYTES + 1, 0x78)
      const bAfterOversized = JSON.stringify({ jsonrpc: '2.0', id: 220, method: 'ping' })
      input.write(`Content-Length: ${oversizedBody.length}\r\n\r\n`)
      input.write(oversizedBody)
      input.write(`Content-Length: ${Buffer.byteLength(bAfterOversized, 'utf8')}\r\n\r\n${bAfterOversized}`)

      // 3. Oversized line rejected cleanly, followed by a valid message that still works.
      const huge = Buffer.alloc(MAX_MESSAGE_BYTES + 16, 0x61)
      input.write(huge)
      input.write('\n')
      input.write(JSON.stringify({ jsonrpc: '2.0', id: 23, method: 'ping' }) + '\n')

      await new Promise(r => setTimeout(r, 150))
      transport.close()

      assert.match(rawOut, /"id":21,"result":\{\}/)
      assert.match(rawOut, /"id":22,"result":\{\}/)
      assert.match(rawOut, /"id":220,"result":\{\}/)
      assert.match(rawOut, /"id":23,"result":\{\}/)
      assert.match(rawOut, /"code":-32600/)
      assert.ok(errors.some(e => /Content-Length out of range/.test(e)))
      assert.ok(errors.some(e => /exceeds maximum size/.test(e)))
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  function writeLiveStatus(
    dataDir: string,
    overrides: Partial<{
      pid: number
      running: boolean
      ccHahaVersion: string | null
      managerVersion: string | null
      currentThemeId: string | null
      pages: number
      verified: boolean
      updatedAt: number
      lastCommand: LiveCommandReceipt | null
    }> = {},
  ) {
    const status = {
      v: 1,
      pid: process.pid,
      running: true,
      ccHahaVersion: '0.9.0',
      managerVersion: '0.1.12',
      currentThemeId: 'official-vermilion',
      pages: 2,
      verified: true,
      updatedAt: Date.now(),
      lastCommand: null,
      ...overrides,
    }
    writeFileSync(liveStatusFile(dataDir), JSON.stringify(status, null, 2) + '\n', 'utf8')
    return status
  }

  /** Simulated Manager file-bridge consumer for live MCP command tests. */
  function startMockBridgeWorker(
    dataDir: string,
    handler: (cmd: LiveCommandPayload) => Omit<LiveCommandReceipt, 'id' | 'action' | 'at'>,
  ) {
    const cmdDir = liveCommandsDir(dataDir)
    const recDir = liveReceiptsDir(dataDir)
    mkdirSync(cmdDir, { recursive: true })
    mkdirSync(recDir, { recursive: true })
    const seen: LiveCommandPayload[] = []
    const processed = new Set<string>()
    const timer = setInterval(() => {
      let names: string[] = []
      try {
        names = readdirSync(cmdDir).filter(n => n.endsWith('.json')).sort()
      } catch {
        return
      }
      for (const name of names) {
        if (processed.has(name)) continue
        const p = join(cmdDir, name)
        let cmd: LiveCommandPayload
        try {
          cmd = JSON.parse(readFileSync(p, 'utf8')) as LiveCommandPayload
        } catch {
          continue
        }
        processed.add(name)
        seen.push(cmd)
        const reply = handler(cmd)
        const receipt: LiveCommandReceipt = {
          id: cmd.id,
          action: cmd.action,
          at: Date.now(),
          ...reply,
        }
        writeFileSync(join(recDir, `${cmd.id}.json`), JSON.stringify(receipt) + '\n', 'utf8')
        try {
          rmSync(p, { force: true })
        } catch {
          /* ignore */
        }
      }
    }, 15)
    return {
      seen,
      stop: () => clearInterval(timer),
    }
  }

  it('reports offline and simulated live cc-haha status cleanly via get_cchaha_status and cchaha://runtime/status', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // 1. Offline baseline with launcher & path file + custom pet present
      const fakeExe = join(tmp, 'Claude Code Haha.exe')
      writeFileSync(fakeExe, 'stub-exe')
      writeFileSync(join(tmp, 'cc-haha-path.txt'), `${fakeExe}\n`)
      writeFileSync(join(tmp, process.platform === 'win32' ? 'cc-haha-skin-mcp.cmd' : 'cc-haha-skin-mcp'), '@echo off\n')
      writeFileSync(join(tmp, process.platform === 'win32' ? 'cc-haha-skin.exe' : 'cc-haha-skin'), 'launcher')
      writeFileSync(join(tmp, 'register-cchaha-mcp.ps1'), '# connector\n')
      const manualPetDir = join(tmp, 'pets', 'manual-cat')
      mkdirSync(manualPetDir, { recursive: true })
      writeFileSync(join(manualPetDir, 'pet.json'), JSON.stringify({ name: '手动小猫', secretField: 'SHOULD_NOT_LEAK' }))

      const offline = await callTool(server, 'get_cchaha_status')
      assert.notEqual(offline.isError, true, offline.content[0].text)
      const offData = offline.structuredContent!
      assert.equal(offData.liveRunning, false)
      assert.equal(offData.pages, 0)
      assert.equal((offData.library as { officialCount: number }).officialCount, 35)
      assert.equal((offData.launcher as { mcpLauncherReady: boolean; guiLauncherReady: boolean; connectorScriptReady: boolean }).mcpLauncherReady, true)
      assert.equal((offData.launcher as { guiLauncherReady: boolean }).guiLauncherReady, true)
      assert.equal((offData.launcher as { connectorScriptReady: boolean }).connectorScriptReady, true)
      assert.equal((offData.ccHahaInstallation as { pathRecorded: boolean; executableFound: boolean }).pathRecorded, true)
      assert.equal((offData.ccHahaInstallation as { executableFound: boolean }).executableFound, true)
      assert.doesNotMatch(offline.content[0].text, /SHOULD_NOT_LEAK/)
      assert.equal((offData.pets as { count: number }).count, 1)
      assert.equal((offData.pets as { installed: Array<{ name: string; managedBySkin: boolean }> }).installed[0].name, '手动小猫')
      assert.equal((offData.pets as { installed: Array<{ managedBySkin: boolean }> }).installed[0].managedBySkin, false)

      // 2. Simulated live status with lastCommand receipt
      const lastReceipt: LiveCommandReceipt = {
        id: '0123456789abcdef',
        action: 'apply-theme',
        themeId: 'official-vermilion',
        ok: true,
        renderVerified: true,
        rollback: null,
        code: null,
        message: 'rendered ok',
        at: Date.now(),
      }
      writeLiveStatus(tmp, { currentThemeId: 'official-vermilion', pages: 3, lastCommand: lastReceipt })
      const live = await callTool(server, 'get_cchaha_status')
      assert.notEqual(live.isError, true)
      const liveData = live.structuredContent!
      assert.equal(liveData.liveRunning, true)
      assert.equal(liveData.ccHahaVersion, '0.9.0')
      assert.equal(liveData.managerVersion, '0.1.12')
      assert.equal(liveData.currentThemeId, 'official-vermilion')
      assert.equal(liveData.pages, 3)
      assert.equal((liveData.lastCommand as LiveCommandReceipt).renderVerified, true)

      // Verify cchaha://runtime/status resource matches live snapshot
      const runtimeRes = (
        await server.handleMessage({ jsonrpc: '2.0', id: 88, method: 'resources/read', params: { uri: 'cchaha://runtime/status' } })
      )?.result as { contents: Array<{ text: string }> }
      const runtimeObj = JSON.parse(runtimeRes.contents[0].text)
      assert.equal(runtimeObj.liveRunning, true)
      assert.equal(runtimeObj.currentThemeId, 'official-vermilion')

      // 3. Live requires BOTH alive PID and fresh heartbeat (prevents 30s dead-PID ghost window and PID-reuse DoS)
      assert.equal(isPidAlive(process.pid), true)
      assert.equal(isPidAlive(0), false)
      writeLiveStatus(tmp, { pid: 99999999, running: true, updatedAt: Date.now() })
      const freshDead = readLiveStatus(tmp, { pidAlive: () => false })
      assert.equal(freshDead.liveRunning, false)

      writeLiveStatus(tmp, { pid: 99999999, running: true, updatedAt: Date.now() - 120_000 })
      const stale = readLiveStatus(tmp, { pidAlive: () => false })
      assert.equal(stale.liveRunning, false)

      writeLiveStatus(tmp, { pid: process.pid, running: true, updatedAt: Date.now() - 120_000 })
      const aliveOld = readLiveStatus(tmp)
      assert.equal(aliveOld.liveRunning, false)

      writeLiveStatus(tmp, { pid: process.pid, running: false, updatedAt: Date.now() })
      const stopped = readLiveStatus(tmp)
      assert.equal(stopped.liveRunning, false)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('supports apply_live_theme across offline fallback, live verified, live rollback, previewOnly, timeout, and queue caps', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // 1. Offline: unknown theme rejected
      const missing = await callTool(server, 'apply_live_theme', { themeId: 'does-not-exist' })
      assert.equal(missing.isError, true)
      assert.match(missing.content[0].text, /not found/)

      // 2. Offline: previewOnly refused with clear guidance
      const offPreview = await callTool(server, 'apply_live_theme', { themeId: 'official-vermilion', previewOnly: true })
      assert.notEqual(offPreview.isError, true)
      assert.equal(offPreview.structuredContent!.ok, false)
      assert.equal(offPreview.structuredContent!.mode, 'offline')
      assert.match(String(offPreview.structuredContent!.message), /未在运行/)

      // 3. Offline: apply saves default theme and null restores original
      const offApply = await callTool(server, 'apply_live_theme', { themeId: 'official-vermilion' })
      assert.notEqual(offApply.isError, true)
      assert.equal(offApply.structuredContent!.ok, true)
      assert.equal(offApply.structuredContent!.mode, 'offline-saved')
      assert.equal(offApply.structuredContent!.renderVerified, false)

      const offReset = await callTool(server, 'apply_live_theme', { themeId: null })
      assert.notEqual(offReset.isError, true)
      assert.equal(offReset.structuredContent!.ok, true)
      assert.equal(offReset.structuredContent!.themeId, null)

      // 4. Live mode: verified apply, previewOnly, rollback receipt, and timeout
      writeLiveStatus(tmp)
      let mode: 'verified' | 'rollback' = 'verified'
      const worker = startMockBridgeWorker(tmp, cmd => {
        if (mode === 'rollback') {
          return {
            themeId: 'themeId' in cmd ? cmd.themeId : null,
            ok: false,
            renderVerified: false,
            rollback: 'verified',
            code: 'render-check-failed',
            message: '渲染验收失败，已回滚到上一个主题。',
          }
        }
        return {
          themeId: 'themeId' in cmd ? cmd.themeId : null,
          ok: true,
          renderVerified: true,
          rollback: null,
          code: null,
          message: cmd.action === 'preview-theme' ? '临时预览已渲染。' : '主题已实时生效并通过验收。',
        }
      })

      try {
        const liveApply = await callTool(server, 'apply_live_theme', { themeId: 'official-vermilion', waitMs: 2000 })
        assert.notEqual(liveApply.isError, true, liveApply.content[0].text)
        assert.equal(liveApply.structuredContent!.ok, true)
        assert.equal(liveApply.structuredContent!.mode, 'live')
        assert.equal(liveApply.structuredContent!.renderVerified, true)
        assert.equal(liveApply.structuredContent!.rollback, null)
        assert.equal(worker.seen[0].v, 1)
        assert.equal(worker.seen[0].action, 'apply-theme')
        assert.equal((worker.seen[0] as { themeId: string | null }).themeId, 'official-vermilion')

        const livePreview = await callTool(server, 'apply_live_theme', { themeId: 'official-dawn', previewOnly: true, waitMs: 2000 })
        assert.notEqual(livePreview.isError, true)
        assert.equal(livePreview.structuredContent!.ok, true)
        assert.equal(livePreview.structuredContent!.previewOnly, true)
        assert.equal(worker.seen[1].action, 'preview-theme')

        mode = 'rollback'
        const liveRollback = await callTool(server, 'apply_live_theme', { themeId: 'official-vermilion', waitMs: 2000 })
        assert.notEqual(liveRollback.isError, true)
        assert.equal(liveRollback.structuredContent!.ok, false)
        assert.equal(liveRollback.structuredContent!.renderVerified, false)
        assert.equal(liveRollback.structuredContent!.rollback, 'verified')
      } finally {
        worker.stop()
      }

      // Timeout when no worker responds
      const timedOut = await callTool(server, 'apply_live_theme', { themeId: 'official-vermilion', waitMs: 120 })
      assert.notEqual(timedOut.isError, true)
      assert.equal(timedOut.structuredContent!.ok, false)
      assert.equal(timedOut.structuredContent!.timedOut, true)
      assert.equal(timedOut.structuredContent!.receipt, null)

      // Queue pruning (>60s expired removed) and max 5 pending commands cap
      const cmdDir = liveCommandsDir(tmp)
      for (const f of readdirSync(cmdDir)) rmSync(join(cmdDir, f), { force: true })
      const now = Date.now()
      // Write 1 expired command (>60s) + 5 fresh valid commands
      writeFileSync(
        join(cmdDir, `${String(now - LIVE_COMMAND_TTL_MS - 5000).padStart(14, '0')}-aaaaaaaaaaaaaaaa.json`),
        JSON.stringify({ v: 1, id: 'aaaaaaaaaaaaaaaa', action: 'apply-theme', themeId: null, createdAt: now - LIVE_COMMAND_TTL_MS - 5000 }),
      )
      for (let i = 0; i < LIVE_COMMAND_MAX_QUEUE; i++) {
        const id = `000000000000000${i}`
        writeFileSync(
          join(cmdDir, `${String(now).padStart(14, '0')}-${id}.json`),
          JSON.stringify({ v: 1, id, action: 'apply-theme', themeId: null, createdAt: now }),
        )
      }
      await assert.rejects(
        () => sendLiveCommand(tmp, { action: 'apply-theme', themeId: null }, { waitMs: 60 }),
        /queue is full/,
      )
      // Expired file should have been pruned
      assert.equal(readdirSync(cmdDir).filter(f => f.includes('aaaaaaaaaaaaaaaa')).length, 0)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('supports tweak_cchaha_theme with strict validation, persistence, schedule, and live notifications', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // Activate a default theme offline first
      await callTool(server, 'apply_live_theme', { themeId: 'official-vermilion' })

      // 1. Strict validation rejects unknown/invalid inputs
      const badUnknown = await callTool(server, 'tweak_cchaha_theme', { unknownFlag: true })
      assert.equal(badUnknown.isError, true)
      assert.match(badUnknown.content[0].text, /Unknown field/)

      const badSurface = await callTool(server, 'tweak_cchaha_theme', { surface: 1.5 })
      assert.equal(badSurface.isError, true)
      assert.match(badSurface.content[0].text, /surface/)

      const badAccent = await callTool(server, 'tweak_cchaha_theme', { accent: 'red' })
      assert.equal(badAccent.isError, true)
      assert.match(badAccent.content[0].text, /#RRGGBB/)

      const badProfile = await callTool(server, 'tweak_cchaha_theme', { profile: 'not-a-profile' })
      assert.equal(badProfile.isError, true)
      assert.match(badProfile.content[0].text, /Invalid profile/)

      const badSchedTime = await callTool(server, 'tweak_cchaha_theme', { schedule: { dayAt: '25:99' } })
      assert.equal(badSchedTime.isError, true)
      assert.match(badSchedTime.content[0].text, /HH:MM/)

      const badSchedUnknown = await callTool(server, 'tweak_cchaha_theme', { schedule: { bogus: 1 } })
      assert.equal(badSchedUnknown.isError, true)
      assert.match(badSchedUnknown.content[0].text, /Unknown field/)

      // 2. Offline tweaks + schedule persist cleanly
      const offTweak = await callTool(server, 'tweak_cchaha_theme', {
        surface: 0.25,
        glass: false,
        effects: 0.4,
        smoothMotion: true,
        motion: false,
        stickers: false,
        accent: '#c84b31',
        profile: 'neon',
        schedule: { on: true, day: 'official-dawn', night: 'official-vermilion', dayAt: '07:30', nightAt: '19:30' },
      })
      assert.notEqual(offTweak.isError, true, offTweak.content[0].text)
      const offData = offTweak.structuredContent!
      assert.equal(offData.ok, true)
      assert.equal(offData.mode, 'offline-saved')
      const tw = offData.tweaks as Record<string, unknown>
      assert.equal(tw.surface, -0.1)
      assert.equal(tw.glass, 0)
      assert.equal(tw.effects, 0.4)
      assert.equal(tw.smooth, true)
      assert.equal(tw.motion, false)
      assert.equal(tw.stickers, false)
      assert.equal(tw.accent, '#C84B31')
      assert.equal(tw.profile, 'neon')
      const sched = offData.schedule as Record<string, unknown>
      assert.equal(sched.on, true)
      assert.equal(sched.day, 'official-dawn')
      assert.equal(sched.night, 'official-vermilion')
      assert.equal(sched.dayAt, '07:30')
      assert.equal(sched.nightAt, '19:30')

      // 3. Live notifications push both set-tweaks and set-schedule
      writeLiveStatus(tmp, { currentThemeId: 'official-vermilion' })
      const worker = startMockBridgeWorker(tmp, cmd => ({
        themeId: 'themeId' in cmd ? cmd.themeId : null,
        ok: true,
        renderVerified: true,
        rollback: null,
        code: null,
        message: `${cmd.action} ok`,
      }))
      try {
        const liveTweak = await callTool(server, 'tweak_cchaha_theme', {
          glass: true,
          accent: null,
          schedule: { on: false },
          waitMs: 2000,
        })
        assert.notEqual(liveTweak.isError, true, liveTweak.content[0].text)
        const liveData = liveTweak.structuredContent!
        assert.equal(liveData.ok, true)
        assert.equal(liveData.mode, 'live')
        assert.equal(liveData.liveNotified, true)
        assert.equal((liveData.tweaks as Record<string, unknown>).glass, 16)
        assert.equal((liveData.tweaks as Record<string, unknown>).accent, undefined)
        assert.equal(worker.seen.some(c => c.action === 'set-tweaks'), true)
        assert.equal(worker.seen.some(c => c.action === 'set-schedule'), true)

        // Reset tweaks sends empty plain tweaks object
        const resetRes = await callTool(server, 'tweak_cchaha_theme', { reset: true, waitMs: 2000 })
        assert.notEqual(resetRes.isError, true, resetRes.content[0].text)
        assert.equal((resetRes.structuredContent!.tweaks as Record<string, unknown>).surface, 0)
        assert.equal((resetRes.structuredContent!.tweaks as Record<string, unknown>).glass, null)
        const lastTweakCmd = worker.seen.filter(c => c.action === 'set-tweaks').at(-1) as { tweaks: Record<string, unknown> }
        assert.deepEqual(lastTweakCmd.tweaks, {})
      } finally {
        worker.stop()
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('supports install_theme_pet and live install_theme_pack activation with render verification', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // 1. Build a small pack WITH a pet and a pure pack WITHOUT a pet
      const petPng = join(tmp, 'pet-mascot.png')
      writeFileSync(petPng, png(64, 64))
      const withPet = await callTool(server, 'build_theme_pack', {
        name: '桌宠联测皮肤',
        id: 'mcp-pet-demo',
        petImagePath: petPng,
        petName: '小纸鹤',
        autoCutout: false,
      })
      assert.notEqual(withPet.isError, true, withPet.content[0].text)
      const petZipPath = String(withPet.structuredContent!.outputPath)

      const noPet = await callTool(server, 'build_theme_pack', {
        name: '无桌宠皮肤',
        id: 'mcp-nopet-demo',
      })
      assert.notEqual(noPet.isError, true)
      await callTool(server, 'install_theme_pack', { packPath: String(noPet.structuredContent!.outputPath), activate: false })

      // 2. Live install_theme_pack with activate=true sends apply-theme command & reports renderVerified
      writeLiveStatus(tmp, { currentThemeId: 'official-vermilion' })
      const worker = startMockBridgeWorker(tmp, cmd => {
        if (cmd.action === 'install-pet') {
          // Simulate Manager acting as the single writer to petsRoot and settings.json.
          const folder = petFolderName(cmd.themeId)
          const pDir = join(tmp, 'pets', folder)
          mkdirSync(pDir, { recursive: true })
          writeFileSync(join(pDir, 'pet.json'), JSON.stringify({ name: '小纸鹤', image: 'pet.png' }))
          const settingsPath = join(tmp, 'settings.json')
          let settingsObj: Record<string, unknown> = { version: 3, current: null, favorites: [], recent: [], tweaks: {}, schedule: { on: false, day: null, night: null, dayAt: '07:00', nightAt: '19:00' }, pets: {} }
          try { settingsObj = JSON.parse(readFileSync(settingsPath, 'utf8')) as Record<string, unknown> } catch { /* fresh */ }
          const petsMap = (settingsObj.pets && typeof settingsObj.pets === 'object' ? settingsObj.pets : {}) as Record<string, string>
          petsMap[cmd.themeId] = folder
          settingsObj.pets = petsMap
          writeFileSync(settingsPath, JSON.stringify(settingsObj, null, 2) + '\n')
        }
        return {
          themeId: 'themeId' in cmd ? cmd.themeId : null,
          ok: true,
          renderVerified: true,
          rollback: null,
          code: null,
          message: `${cmd.action} verified`,
        }
      })

      try {
        const liveInstall = await callTool(server, 'install_theme_pack', {
          packPath: petZipPath,
          activate: true,
          waitMs: 2000,
        })
        assert.notEqual(liveInstall.isError, true, liveInstall.content[0].text)
        const instData = liveInstall.structuredContent!
        assert.equal(instData.ok, true)
        assert.equal(instData.mode, 'live')
        assert.equal(instData.activated, true)
        assert.equal(instData.renderVerified, true)
        assert.equal(instData.currentThemeId, 'mcp-pet-demo')
        assert.equal(worker.seen[0].action, 'apply-theme')
        assert.equal((worker.seen[0] as { themeId: string | null }).themeId, 'mcp-pet-demo')

        // 3. install_theme_pet installs mascot files to petsRoot and notifies running cc-haha
        const petRes = await callTool(server, 'install_theme_pet', { themeId: 'mcp-pet-demo', waitMs: 2000 })
        assert.notEqual(petRes.isError, true, petRes.content[0].text)
        const petData = petRes.structuredContent!
        assert.equal(petData.ok, true)
        assert.equal(petData.petName, '小纸鹤')
        assert.equal(petData.liveNotified, true)
        assert.ok(existsSync(join(String(petData.petDir), 'pet.json')))
        assert.equal(worker.seen.some(c => c.action === 'install-pet'), true)

        // Confirm get_cchaha_status sees the managed pet
        const statusAfterPet = await callTool(server, 'get_cchaha_status')
        const petsList = (statusAfterPet.structuredContent!.pets as { installed: Array<{ name: string; managedBySkin: boolean }> }).installed
        assert.ok(petsList.some(p => p.name === '小纸鹤' && p.managedBySkin === true))

        // Theme without a pet returns ok: false, code: 'no-pet'
        const missingPet = await callTool(server, 'install_theme_pet', { themeId: 'mcp-nopet-demo' })
        assert.notEqual(missingPet.isError, true)
        assert.equal(missingPet.structuredContent!.ok, false)
        assert.equal(missingPet.structuredContent!.code, 'no-pet')
      } finally {
        worker.stop()
      }

      // 4. Live install_theme_pack rollback receipt reports ok: false and rollback: 'verified' honestly
      const rollbackWorker = startMockBridgeWorker(tmp, cmd => ({
        themeId: 'themeId' in cmd ? cmd.themeId : null,
        ok: false,
        renderVerified: false,
        rollback: 'verified',
        code: 'render-failed',
        message: '实时渲染异常，已自动回滚。',
      }))
      try {
        const rbInstall = await callTool(server, 'install_theme_pack', {
          packPath: petZipPath,
          activate: true,
          waitMs: 2000,
        })
        assert.notEqual(rbInstall.isError, true)
        assert.equal(rbInstall.structuredContent!.ok, false)
        assert.equal(rbInstall.structuredContent!.activated, false)
        assert.equal(rbInstall.structuredContent!.renderVerified, false)
        assert.equal(rbInstall.structuredContent!.rollback, 'verified')
      } finally {
        rollbackWorker.stop()
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('supports incremental build_theme_pack via remixFrom while enforcing remix licenses', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)

      // 1. Remix a CC0 official wallpaper theme, changing only frame, particles, bubble & overrides
      const remixed = await callTool(server, 'build_theme_pack', {
        name: '雨窗霓虹改版',
        id: 'mcp-rainydesk-remix',
        remixFrom: 'official-rainydesk',
        frame: 'circuit',
        particles: 'stars',
        bubble: 'glass',
        glow: 0.45,
        overrides: { dark: { ac: '#64D2FF' } },
      })
      assert.notEqual(remixed.isError, true, remixed.content[0].text)
      const data = remixed.structuredContent!
      assert.equal(data.remixedFrom, 'official-rainydesk')
      const imgProc = data.imageProcessing as { background?: { reusedFrom?: string } }
      assert.equal(imgProc.background?.reusedFrom, 'official-rainydesk')
      const files = await readZip(readFileSync(String(data.outputPath)))
      const pack = await readThemePack(files)
      assert.ok(pack.picture, 'base wallpaper should carry over automatically')
      assert.equal(pack.design.presentation?.frame, 'circuit')
      assert.equal(pack.design.effects?.particles?.kind, 'stars')
      assert.equal(pack.design.style?.bubble, 'glass')
      assert.equal(pack.design.overrides.dark.ac, '#64D2FF')
      assert.equal(pack.design.remixOf?.id, 'official-rainydesk')

      // 2. clearBackground drops wallpaper for a pure-palette remix
      const pureRemix = await callTool(server, 'build_theme_pack', {
        name: '雨窗纯色版',
        id: 'mcp-rainydesk-pure',
        remixFrom: 'official-rainydesk',
        clearBackground: true,
        particles: 'none',
      })
      assert.notEqual(pureRemix.isError, true, pureRemix.content[0].text)
      const purePack = await readThemePack(await readZip(readFileSync(String(pureRemix.structuredContent!.outputPath))))
      assert.equal(purePack.picture, null)
      assert.equal(purePack.design.effects?.particles ?? null, null)

      // 3. Rejects a non-remixable official theme
      const blocked = await callTool(server, 'build_theme_pack', {
        name: '试图改自用包',
        id: 'mcp-blocked-remix',
        remixFrom: 'official-hakimi',
      })
      assert.equal(blocked.isError, true)
      assert.match(blocked.content[0].text, /non-remixable license/i)

      // 4. Owner editing own personal pack with allowPersonalEdit=true succeeds
      const ownPersonal = await callTool(server, 'build_theme_pack', {
        name: '我的私人主题',
        id: 'mcp-own-personal',
        license: 'personal',
        mode: 'dark',
        frame: 'deco',
      })
      assert.notEqual(ownPersonal.isError, true, ownPersonal.content[0].text)
      const ownEdit = await callTool(server, 'build_theme_pack', {
        name: '我的私人主题 v2',
        id: 'mcp-own-personal-v2',
        remixFrom: String(ownPersonal.structuredContent!.outputPath),
        allowPersonalEdit: true,
        frame: 'celestial',
      })
      assert.notEqual(ownEdit.isError, true, ownEdit.content[0].text)
      const editedPack = await readThemePack(await readZip(readFileSync(String(ownEdit.structuredContent!.outputPath))))
      assert.equal(editedPack.design.presentation?.frame, 'celestial')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('refuses personal-edit overrides for licensed official IDs, folders and copied official packs', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)
      for (const slug of ['claudette', 'whitedragon', 'whale', 'hakimi', 'deskcats']) {
        for (const remixFrom of [`official-${slug}`, join(OFFICIAL_DIR, slug)]) {
          const result = await callTool(server, 'build_theme_pack', { name: 'Official edit', remixFrom, allowPersonalEdit: true })
          assert.equal(result.isError, true)
          assert.match(result.content[0].text, /Official themes do not allow a personal-edit override/)
        }
      }
      const copied = join(tmp, 'copied.zip')
      writeFileSync(copied, writeZip(readdirSync(join(OFFICIAL_DIR, 'hakimi')).map(path => ({
        path, data: readFileSync(join(OFFICIAL_DIR, 'hakimi', path)),
      }))))
      const repair = await callTool(server, 'repair_theme_pack', { packPath: copied, allowPersonalEdit: true })
      assert.equal(repair.isError, true)
      assert.match(repair.content[0].text, /Official themes/)

      const custom = await callTool(server, 'build_theme_pack', { name: 'Owner pack', license: 'personal' })
      assert.notEqual(custom.isError, true, custom.content[0].text)
      const path = String(custom.structuredContent!.outputPath)
      const officialPathServer = makeServer(tmp, dirname(path))
      const byLocation = await callTool(officialPathServer, 'build_theme_pack', { name: 'Located in officialDir', remixFrom: path, allowPersonalEdit: true })
      assert.equal(byLocation.isError, true)
      assert.match(byLocation.content[0].text, /Official themes/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('allows a broader license only after every restricted image has been removed or replaced', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)
      const asset = { data: png(240, 128), ext: 'png' as const }
      const sourceFile = join(tmp, 'old.png')
      const replacement = join(tmp, 'new.png')
      writeFileSync(sourceFile, asset.data)
      writeFileSync(replacement, png(256, 128))
      const particle = { kind: 'custom', sprite: 'particle-2.png', habit: 'fall', density: 0.2, speed: 0.2, size: 0.2, opacity: 0.8, where: 'home', color: null } as const
      const cases: Array<{ slot: string; design: Partial<ThemeDesign>; replace: Record<string, unknown> }> = [
        { slot: 'wallpaper', design: { background: { fx: 0.5, fy: 0.5, zoom: 1, blur: 0, read: { light: 0.8, dark: 0.8 } } }, replace: { clearBackground: true } },
        { slot: 'frame', design: { presentation: { ...DEFAULT_PRESENTATION, frame: 'custom', frameImage: 'frame.png' } }, replace: { frame: 'none' } },
        { slot: 'particle', design: { effects: { particles: particle, motion: null } }, replace: { preset: 'minimal' } },
        { slot: 'second', design: { effects: { particles: { ...particle, kind: 'stars' }, second: particle, motion: null } }, replace: { secondParticles: 'none' } },
        { slot: 'sticker', design: { stickers: [{ ext: 'png', anchor: 'corner', layer: 'front', size: 60, x: 0, y: 0, where: 'home', opacity: 1, flip: false }] }, replace: { stickerPaths: [] } },
        { slot: 'pet', design: { pet: { name: 'Pet', description: null, ext: 'png' } }, replace: { petImagePath: replacement } },
      ]
      for (const [index, { slot, design, replace }] of cases.entries()) {
        const base: ThemeDesign = {
          mode: 'light', nh: 40, nc: 0.01, ah: 45, acc: 0.1, radius: 1,
          name: slot, author: 'test', license: index % 2 ? 'reserved' : 'personal', version: '1.0.0',
          overrides: { light: {}, dark: {} }, background: null, remixOf: null, ...design,
        }
        const pack = await buildThemePack(base, asset, {
          id: `user-${slot}`, createdAt: '2026-01-01T00:00:00Z', frameImage: asset, pet: asset, stickers: [asset], particleSprites: { 'particle-2.png': asset },
        })
        const path = join(tmp, `${slot}.zip`)
        writeFileSync(path, writeZip(pack))
        const outputPath = join(tmp, `${slot}-new.zip`)
        const args = { name: 'Owner remix', remixFrom: path, allowPersonalEdit: true, outputPath }
        for (const license of ['cc0', 'remix']) {
          const refused = await callTool(server, 'build_theme_pack', { ...args, license })
          assert.equal(refused.isError, true, slot)
          assert.match(refused.content[0].text, /retaining assets/, slot)
          assert.equal(existsSync(outputPath), false, slot)
        }
        if (slot === 'wallpaper') {
          const same = await callTool(server, 'build_theme_pack', { ...args, license: 'cc0', backgroundPath: sourceFile })
          assert.equal(same.isError, true)
          assert.match(same.content[0].text, /retaining assets/)
        }
        const permitted = await callTool(server, 'build_theme_pack', { ...args, license: 'cc0', ...replace })
        assert.notEqual(permitted.isError, true, permitted.content[0].text)
        assert.equal((await readThemePack(await readZip(readFileSync(outputPath)))).info?.license, 'cc0')
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('preserves a remix layout and inherits token overrides only while the palette is unchanged', async () => {
    const tmp = makeTempDir()
    try {
      const server = makeServer(tmp)
      const path = join(tmp, 'base.zip')
      const source: ThemeDesign = {
        mode: 'light', nh: 40, nc: 0.01, ah: 30, acc: 0.1, radius: 1, name: 'Source', author: 'test', license: 'cc0',
        version: '1.0.0', remixOf: null, overrides: { light: { ac: '#123456' }, dark: { ac: '#ABCDEF' } },
        background: { fx: 0.5, fy: 0.5, zoom: 1, blur: 0, read: { light: 0.8, dark: 0.8 }, lift: { dark: { side: 0.96 } } },
        style: { profile: 'quiet', bubble: 'plain', glow: 0, customize: { radius: true }, details: false, accentActive: false, syntax: false, terminal: false },
        effects: { particles: { kind: 'stars', where: 'home', density: 0.2, speed: 0.2, size: 0.2, opacity: 0.8, color: null }, wind: { strength: 0.25, direction: 0.5 }, motion: null },
      }
      writeFileSync(path, writeZip(await buildThemePack(source, { data: png(240, 128), ext: 'png' }, { id: 'user-base', createdAt: '2026-01-01T00:00:00Z' })))
      const reloaded = await readThemePack(await readZip(readFileSync(path)))
      async function remix(args: Record<string, unknown>) {
        const result = await callTool(server, 'build_theme_pack', { name: 'Remix', remixFrom: path, overwrite: true, ...args })
        assert.notEqual(result.isError, true, result.content[0].text)
        return (await readThemePack(await readZip(readFileSync(String(result.structuredContent!.outputPath))))).design
      }
      const kept = await remix({})
      assert.deepEqual(kept.style, reloaded.design.style)
      assert.deepEqual(kept.effects, reloaded.design.effects)
      assert.deepEqual(kept.background?.lift, source.background?.lift)
      assert.deepEqual(kept.overrides, source.overrides)
      const wallpaper = join(tmp, 'wall.png')
      writeFileSync(wallpaper, png(320, 180))
      for (const change of [{ nh: 0 }, { nc: 0 }, { ah: 0 }, { acc: 0.16 }, { candidate: 'vivid' }, { backgroundPath: wallpaper }]) {
        const changed = await remix({ ...change, overrides: { dark: { ac: '#A1B2C3' } } })
        assert.equal(changed.overrides.light.ac, undefined)
        assert.equal(changed.overrides.dark.ac, '#A1B2C3')
      }
      for (const [input, expected] of [[0, 0.4], [2, 1.6]]) {
        const result = await callTool(server, 'build_theme_pack', { name: 'Radius', radius: input, overwrite: true, bubble: 'plain' })
        assert.notEqual(result.isError, true, result.content[0].text)
        const files = await readZip(readFileSync(String(result.structuredContent!.outputPath)))
        const json = JSON.parse(new TextDecoder().decode(files.get('theme.json')))
        assert.equal(json.shape.radiusScale, expected)
        assert.equal(json.style.customize.radius, true)
      }
      const typo = await callTool(server, 'build_theme_pack', { name: 'Misspelled', remix_from: path })
      assert.equal(typo.isError, true)
      assert.match(typo.content[0].text, /Unknown field.*remix_from/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

})
