/**
 * 画布今日给 AI Agent 用的接口（task-4wcw1，规格第 2、8、13 节），在真软件里、用真的命令 canvas-today（out/main/canvas-today.js，用 Electron 当 Node 跑）：
 * - 删除先问：有窗口时窗口里弹询问框，点「允许删除」删掉、进最近删除；点「拒绝」不删，命令回 USER_DECLINED、退出码 4；Esc 也算拒绝
 * - 没有窗口（--background 打开）：不建窗口；要问时发通知（上面没有「允许」），点通知才建窗口、弹询问框
 * - 设置 › 对外接口：和画布笔记同一页；命令行工具装上、选权限、移除（家目录是临时的）
 * - 设置 › 日历和提醒事项 › 登录时打开：开关记进 settings.json（测试模式不碰系统的登录项）
 * CT_SHOTS=<目录>：截询问框、设置页（和原型 img/ask.jpg、img/mcp.jpg 并排用）。
 */
import { expect, type Page, test } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'
import { launch, LOOK, nav, type Running } from './app'
import { CAL_SEED } from './fixtures'

const NOW = '2026-12-17T10:00:00'
const SHOTS = process.env.CT_SHOTS
const CLI = join(__dirname, '../out/main/canvas-today.js')

/** 原型 img/ask.jpg 里那几篇 */
const FILES: Record<string, string> = {
  '收件箱/待办.md': '# 待办\n\n- [ ] 买打印纸 🆔 a1b2c3\n- [ ] 取快递 📅 2026-12-17 🆔 d4e5f6\n',
  '课程/ecp/作业.md': '# 作业\n\n- [ ] 写实验报告 📅 2026-12-21 🆔 g7h8i9\n- [ ] 交作业 📅 2026-12-18\n',
  '科研/组会.md': '# 组会\n\n- [ ] 准备组会 📅 2026-12-18 ⏫\n- [ ] 整理三张实验图 📅 2026-12-18 14:00\n- [ ] 写汇报提纲 📅 2026-12-18 15:30\n- [ ] 对着幻灯片讲一遍 📅 2026-12-18 17:00\n',
}

function access(run: Running, f: Record<string, unknown> = { on: true, clients: {}, cli: { level: 'read_write' } }) {
  writeFileSync(join(run.root, 'notes-data', 'mcp.json'), JSON.stringify(f), { mode: 0o600 })
}

/** 跑一次命令 canvas-today：和用户装好的一样，用 Electron 当 Node 跑；家目录、设置目录都是这次的临时目录 */
function cli(run: Running, ...argv: string[]): Promise<{ out: Record<string, unknown>; code: number }> {
  return new Promise((resolve, reject) => {
    const p = spawn(electronPath as unknown as string, [CLI, ...argv], {
      env: {
        PATH: process.env.PATH ?? '',
        HOME: join(run.root, 'home'),
        LANG: 'zh_CN.UTF-8',
        ELECTRON_RUN_AS_NODE: '1',
        CT_USER_DATA: run.userData,
        CT_NOTES_DATA: join(run.root, 'notes-data'),
        CT_DEVICE: 'mac-test',
        CT_LAUNCH: 'true',
        CT_LAUNCH_WAIT_MS: '300',
      },
    })
    let text = ''
    p.stdout.on('data', (d: Buffer) => (text += d.toString('utf8')))
    p.stderr.on('data', (d: Buffer) => process.stderr.write(d))
    p.on('error', reject)
    p.on('close', (code) => {
      try {
        resolve({ out: JSON.parse(text) as Record<string, unknown>, code: code ?? -1 })
      } catch (e) {
        reject(new Error(`命令没回 JSON：${text}\n${String(e)}`))
      }
    })
  })
}

const askDlg = (page: Page) => page.getByRole('alertdialog')
const errCode = (o: Record<string, unknown>) => (o.error as { code?: string } | undefined)?.code
const trashOf = (run: Running) => {
  const dir = join(run.vault, '.canvas-tasks/最近删除')
  return existsSync(dir) ? readdirSync(dir).map((n) => readFileSync(join(dir, n), 'utf8')).join('') : ''
}

test('删除先问：窗口里弹询问框，列出每条和所在笔记；点允许删掉进最近删除，点拒绝不删、命令退出码 4，Esc 也算拒绝', async () => {
  // 右栏收起，和原型 img/ask.jpg 同一个样子
  const run = await launch({ files: FILES, now: NOW, settings: { ...LOOK('sky', 'b'), right: false }, size: { width: 990, height: 640 } })
  const { page } = run
  try {
    access(run)
    await nav(page, 'tomorrow').click()
    const del = cli(run, '--as', 'claude-code', 'delete', 'a1b2c3', 'd4e5f6', 'g7h8i9')
    const dlg = askDlg(page)
    await expect(dlg).toBeVisible({ timeout: 10_000 })
    await expect(dlg.locator('b')).toHaveText('允许 Claude Code 删除 3 条待办？')
    await expect(dlg.locator('p')).toHaveText('删除后移到「最近删除」，保留 30 天；提醒事项中的同一条一并删除')
    expect(await dlg.locator('.agask-list li').allInnerTexts()).toEqual(['买打印纸\n收件箱 › 待办', '取快递\n收件箱 › 待办 · 今天', '写实验报告\n课程 › ecp › 作业 · 12月21日'])
    if (SHOTS) {
      await page.mouse.move(0, 0)
      await page.screenshot({ path: join(SHOTS, 'ask-天青.png') })
    }
    // 没点之前什么都没删
    expect(run.read('收件箱/待办.md')).toContain('买打印纸')
    await dlg.getByRole('button', { name: '允许删除' }).click()
    const r = await del
    expect(r.code).toBe(0)
    expect(r.out).toMatchObject({ ok: true, deleted: [{ id: 'a1b2c3' }, { id: 'd4e5f6' }, { id: 'g7h8i9' }] })
    await expect(dlg).toHaveCount(0)
    expect(run.read('收件箱/待办.md')).not.toContain('买打印纸')
    expect(run.read('课程/ecp/作业.md')).not.toContain('写实验报告')
    expect(trashOf(run)).toContain('写实验报告')

    // 拒绝
    const id = await cli(run, 'list', '--query', '交作业')
    const item = (id.out.items as { id: string }[])[0]!
    const deny = cli(run, '--as', 'codex', 'delete', item.id)
    await expect(dlg).toBeVisible({ timeout: 10_000 })
    await expect(dlg.locator('b')).toHaveText('允许 Codex 删除 1 条待办？')
    await dlg.getByRole('button', { name: '拒绝' }).click()
    const d = await deny
    expect(d.code).toBe(4)
    expect(errCode(d.out)).toBe('USER_DECLINED')
    expect(run.read('课程/ecp/作业.md')).toContain('交作业')

    // Esc：也是拒绝（另一家，免得「1 分钟内同样的直接拒绝」）
    const esc = cli(run, '--as', 'claude-code', 'delete', item.id)
    await expect(dlg).toBeVisible({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    expect(errCode((await esc).out)).toBe('USER_DECLINED')
    expect(run.read('课程/ecp/作业.md')).toContain('交作业')
  } finally {
    await run.close()
  }
})

test('在后台打开（--background）：不建窗口，命令照样能读写；要问时发通知，点通知才建窗口、弹询问框', async () => {
  const run = await launch({ files: FILES, now: NOW, settings: LOOK('sky', 'b'), background: true })
  const { app } = run
  try {
    access(run)
    await expect.poll(() => existsSync(join(run.userData, 'today.sock')), { timeout: 15_000 }).toBe(true)
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0)
    // 读、写都交给开着的画布今日
    const st = await cli(run, 'status')
    expect(st.out).toMatchObject({ ok: true, app: { running: true, window: false } })
    const add = await cli(run, '--as', 'claude-code', 'add', '--title', '订冰岛租车', '--date', '2026-12-20')
    expect(add.code).toBe(0)
    expect(run.read('收件箱/待办.md')).toContain('订冰岛租车')
    // 「同步到日历」默认关着：日程写进笔记，sync.calendar 是 off
    const ev = await cli(run, '--as', 'claude-code', 'event', 'add', '--title', '牙医复诊', '--date', '2026-12-19', '--time', '10:00', '--end', '11:00')
    expect(ev.out).toMatchObject({ ok: true, sync: { calendar: 'off' } })
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0)

    // 要问：发通知，没有按钮；点通知才建窗口
    const del = cli(run, '--as', 'claude-code', 'delete', 'a1b2c3')
    await expect
      .poll(() => app.evaluate(() => (globalThis as unknown as { ctNotifs: { title: string; actions: string[] }[] }).ctNotifs.map((n) => ({ title: n.title, actions: n.actions }))))
      .toEqual([{ title: 'Claude Code 想删除 1 条待办', actions: [] }])
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0)
    const win = app.waitForEvent('window')
    await app.evaluate(() => (globalThis as unknown as { ctNotifAct: (n: number, a: string) => void }).ctNotifAct(0, 'click'))
    const page = await win
    const dlg = askDlg(page)
    await expect(dlg).toBeVisible({ timeout: 15_000 })
    await expect(dlg.locator('b')).toHaveText('允许 Claude Code 删除 1 条待办？')
    await dlg.getByRole('button', { name: '允许删除' }).click()
    expect((await del).out).toMatchObject({ ok: true, deleted: [{ id: 'a1b2c3' }] })
    expect(run.read('收件箱/待办.md')).not.toContain('买打印纸')
  } finally {
    await run.close()
  }
})

test('改完以后的同步状态：「同步到日历」开着时日程同步进假的「画布今日」日历（calendar: done）；库里写着由别的 Mac 同步时回 other_device', async () => {
  const mem = (run: Running) => JSON.parse(readFileSync(run.remFile, 'utf8')) as { calendars: { id: string; title: string }[]; calItems: { title: string; start: string; calendar: string }[] }
  // 由本机同步
  let run = await launch({ files: FILES, now: NOW, reminders: { ...CAL_SEED, calAuth: 'full' }, settings: { calendar: { show: true, sync: true } }, background: true })
  try {
    access(run)
    await expect.poll(() => mem(run).calendars.some((c) => c.title === '画布今日'), { timeout: 15_000 }).toBe(true)
    const ev = await cli(run, '--as', 'claude-code', 'event', 'add', '--title', '组会', '--date', '2026-12-18', '--time', '14:00', '--end', '15:00')
    expect(ev.out).toMatchObject({ ok: true, sync: { calendar: 'done' } })
    expect(mem(run).calItems.find((c) => c.title === '组会')?.start).toBe('2026-12-18T14:00')
    const st = await cli(run, 'status')
    expect(st.out).toMatchObject({ calendar: { state: 'on', calendar: '画布今日', count: 1 }, sync_owner: { device: 'mac-test', is_this_mac: true } })
  } finally {
    await run.close()
  }
  // 库里写着由 Mac mini 同步
  run = await launch({
    files: { ...FILES, '.canvas-tasks/同步.json': JSON.stringify({ device: 'Mac mini', deviceId: 'other', at: '2026-12-17 09:00' }) + '\n' },
    now: NOW,
    reminders: { ...CAL_SEED, calAuth: 'full' },
    settings: { calendar: { show: true, sync: true } },
    background: true,
  })
  try {
    access(run)
    await expect.poll(() => existsSync(join(run.userData, 'today.sock')), { timeout: 15_000 }).toBe(true)
    const ev = await cli(run, '--as', 'claude-code', 'event', 'add', '--title', '组会', '--date', '2026-12-18', '--time', '14:00', '--end', '15:00')
    expect(ev.out).toMatchObject({ ok: true, sync: { calendar: 'other_device' } })
    expect(mem(run).calendars.some((c) => c.title === '画布今日')).toBe(false)
    const st = await cli(run, 'status')
    expect(st.out).toMatchObject({ calendar: { state: 'other_device' }, sync_owner: { device: 'Mac mini', is_this_mac: false } })
  } finally {
    await run.close()
  }
})

test('设置 › 对外接口（和画布笔记同一页）：开关、命令行工具装上和移除、权限；设置 › 日历和提醒事项 › 登录时打开', async () => {
  // 家目录、各家配置目录都是临时的；命令行工具「软件里那一份」开发时没有，CT_CLI_SOURCE 指一个假的
  const home = mkdtempSync(join(tmpdir(), 'ct-home-'))
  const src = join(home, 'Canvas Today.app/Contents/Resources/bin/canvas-today')
  mkdirSync(join(src, '..'), { recursive: true })
  writeFileSync(src, '#!/bin/sh\n', { mode: 0o755 })
  writeFileSync(join(home, '.zprofile'), 'export PATH="$HOME/.local/bin:$PATH"\n')
  const run = await launch({ files: FILES, now: NOW, settings: LOOK('sky', 'b'), size: { width: 1440, height: 887 }, env: { HOME: home, CLAUDE_CONFIG_DIR: '', CODEX_HOME: '', CN_CLI_HOME_ONLY: '1', CT_CLI_SOURCE: src } })
  const { page } = run
  const dlg = page.getByRole('dialog', { name: '设置' })
  const row = (id: string) => dlg.locator(`[data-row="${id}"]`)
  const shot = async (name: string) => {
    if (!SHOTS) return
    await page.mouse.move(0, 0)
    await page.waitForTimeout(300)
    await dlg.screenshot({ path: join(SHOTS, `${name}-天青.png`) })
  }
  try {
    await page.locator('.ab[data-k="settings"]').click()
    const navs = dlg.getByRole('navigation', { name: '设置分页' })
    await expect(navs.getByRole('button')).toHaveText(['一般', '外观', '日历和提醒事项', 'AI', '对外接口', '库', '排一天', '软件家族', '快捷键'])

    // 登录时打开：日历和提醒事项第一组「同步」（原型 img/set-new.jpg）
    await navs.getByRole('button', { name: '日历和提醒事项' }).click()
    await expect(row('openAtLogin')).toContainText('在后台运行，不显示窗口；关闭窗口后仍保持同步')
    await row('openAtLogin').getByRole('switch').click()
    await expect.poll(() => JSON.parse(readFileSync(join(run.userData, 'settings.json'), 'utf8')).openAtLogin).toBe(true)
    // 测试模式不碰这台 Mac 的登录项
    expect(await run.app.evaluate(({ app }) => app.getLoginItemSettings().openAtLogin)).toBe(false)
    await shot('today-calrem')

    await navs.getByRole('button', { name: '对外接口' }).click()
    await expect(dlg.locator('.sa-head')).toContainText('允许本机其他 AI 读取笔记、管理待办和日程')
    await expect(row('mcpOn').getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    await row('mcpOn').getByRole('switch').click()
    await expect.poll(() => JSON.parse(readFileSync(join(run.root, 'notes-data', 'mcp.json'), 'utf8')).on).toBe(true)
    // 命令行工具：先选读和写，再装上
    await row('mcpCli').getByRole('combobox').selectOption('read_write')
    await row('mcpCli').getByRole('button', { name: '安装' }).click()
    await expect(row('mcpCli').getByRole('button', { name: '移除' })).toBeVisible()
    await expect(row('mcpCli')).toContainText('canvas-today · 已安装')
    expect(lstatSync(join(home, '.local/bin/canvas-today')).isSymbolicLink()).toBe(true)
    expect(readFileSync(join(home, '.claude/skills/canvas-today/SKILL.md'), 'utf8')).toContain('--as claude-code')
    expect(readFileSync(join(home, '.agents/skills/canvas-today/SKILL.md'), 'utf8')).toContain('--as codex')
    expect(JSON.parse(readFileSync(join(run.root, 'notes-data', 'mcp.json'), 'utf8')).cli).toEqual({ level: 'read_write' })
    // 命令真用一次：调用记录那一行跟着变
    await cli(run, 'status')
    await navs.getByRole('button', { name: '库' }).click()
    await navs.getByRole('button', { name: '对外接口' }).click()
    await expect(row('mcpLog')).toContainText('最近 7 天 1 次')
    await shot('today-mcp')
    await row('mcpLog').getByRole('button', { name: '查看记录' }).click()
    const list = dlg.getByRole('list', { name: '今天的调用' })
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expect(list.getByRole('listitem')).toContainText('命令行')
    await expect(list.getByRole('listitem')).toContainText('查看画布今日的状态')
    await shot('today-mcp-log')
    await dlg.locator('.mcp-back').click()
    await row('mcpCli').getByRole('button', { name: '移除' }).click()
    await expect(row('mcpCli').getByRole('button', { name: '安装' })).toBeVisible()
    expect(existsSync(join(home, '.local/bin/canvas-today'))).toBe(false)
    expect(existsSync(join(home, '.claude/skills/canvas-today'))).toBe(false)
  } finally {
    await run.close()
    rmSync(home, { recursive: true, force: true })
  }
})
