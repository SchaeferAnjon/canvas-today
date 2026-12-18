/**
 * 起画布今日（测试模式：窗口不上屏、不抢焦点、通知 / 打开外部 / 系统菜单换成记录器）：建一个临时库（Git 仓库，文件都提交好），
 * 临时设置目录，画布笔记的设置目录也换成临时的（不读用户真的设置、不碰用户真的库），钟拨到 2026-11-22 10:20。
 * 提醒事项：小助手（scripts/build-helper.mjs 编好的）一律带 --memory，用临时目录里的假提醒事项（reminders 给种子），不碰真的提醒事项。
 */
import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import electronPath from 'electron'
import { NOW, VAULT } from './fixtures'

/** 编好的提醒事项小助手（node scripts/build-helper.mjs） */
export const HELPER = process.env.CT_REMINDERS_HELPER ?? join(__dirname, '../native/reminders/.build/apple/Products/Release/canvas-today-reminders')

export interface Running {
  app: ElectronApplication
  page: Page
  vault: string
  userData: string
  root: string
  /** 假提醒事项存在哪（小助手 --memory 的那个文件） */
  remFile: string
  /** 库里一篇的字（原样，不去 \r） */
  read(path: string): string
  write(path: string, text: string): void
  close(): Promise<void>
}

export interface LaunchOpts {
  files?: Record<string, string>
  /** 画布今日自己的设置（外观不跟画布笔记，测试里定死主题和风格） */
  settings?: Record<string, unknown>
  env?: Record<string, string>
  now?: string
  size?: { width: number; height: number }
  /** 提交好以后、起软件之前再动一下库（改修改时间） */
  prepare?: (vault: string) => void
  /** 假提醒事项的种子（MemState：auth、icloud、denyRequest、lists、items）；不给就是没问过、开着 iCloud、一个列表都没有 */
  reminders?: Record<string, unknown>
  /** 接着用上一次的目录（重开软件）：库、设置、假提醒事项都留着 */
  root?: string
  /** 录屏放进这个目录（Playwright recordVideo，交付页的录屏用） */
  video?: string
  /** 在后台打开（--background，task-4wcw1 规格第 13 节）：不建窗口，page 是 null，等第一次建窗口时用 app.waitForEvent('window') 拿 */
  background?: boolean
}

/** 测试里的设置：外观定死；排一天（打开时先排一天）关着，老测试照旧从「今天」开始 */
export const LOOK = (skin: string, frame: 'a' | 'b', lang: 'zh' | 'en' = 'zh') => ({ lang, followNotes: false, appearance: { followSystem: false, skin, day: 'sky', night: 'petrol', frame, winBg: 'aurora' }, plan: { onOpen: false, tray: true, journal: null } })

export async function launch(o: LaunchOpts = {}): Promise<Running> {
  const again = !!o.root
  const root = o.root ?? mkdtempSync(join(tmpdir(), 'ct-e2e-'))
  const vault = join(root, '测试库')
  const userData = join(root, 'user-data')
  const notesData = join(root, 'notes-data')
  const remFile = join(root, 'reminders-mem.json')
  if (!existsSync(HELPER)) throw new Error(`没有编好的提醒事项小助手 ${HELPER}：先在 apps/today 下跑 node scripts/build-helper.mjs`)
  if (!again) {
    mkdirSync(userData, { recursive: true })
    mkdirSync(notesData, { recursive: true })
    mkdirSync(join(root, 'home'), { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main', vault])
    execFileSync('git', ['-C', vault, 'config', 'user.name', 'Test'])
    execFileSync('git', ['-C', vault, 'config', 'user.email', 'test@example.com'])
    execFileSync('git', ['-C', vault, 'config', 'core.autocrlf', 'false'])
    for (const [name, content] of Object.entries(o.files ?? VAULT)) {
      mkdirSync(dirname(join(vault, name)), { recursive: true })
      writeFileSync(join(vault, name), content)
    }
    execFileSync('git', ['-C', vault, 'add', '-A'])
    execFileSync('git', ['-C', vault, 'commit', '-q', '-m', '样本'])
    o.prepare?.(vault)
    // 日历和提醒事项的设置引导默认算看过了（连上时不弹出来挡住别的测试）；测引导的那一条给 calGuideSeen: false
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ ...LOOK('sky', 'b'), calGuideSeen: true, ...(o.settings ?? {}) }))
    if (o.reminders) writeFileSync(remFile, JSON.stringify(o.reminders))
  }

  const app = await electron.launch({
    // CT_PKG=<打好的 Canvas Today.app>：起包里的那一份（发版时拿真包跑某条流程）
    ...(o.video ? { recordVideo: { dir: o.video, size: o.size ?? { width: 1420, height: 799 } } } : {}),
    executablePath: process.env.CT_PKG ? join(process.env.CT_PKG, 'Contents/MacOS/Canvas Today') : (electronPath as unknown as string),
    // CT_E2E_MAIN=<别的构建的 out/main/index.js>：起另一份构建（交付时截修前、修后的并排图）
    args: [...(process.env.CT_PKG ? [] : [process.env.CT_E2E_MAIN ?? join(__dirname, '../out/main/index.js')]), ...(o.background ? ['--background'] : [])],
    env: {
      ...process.env,
      CT_E2E: '1',
      CT_VAULT: vault,
      CT_USER_DATA: userData,
      CT_NOTES_DATA: notesData,
      CT_NOW: o.now ?? NOW,
      CT_DEVICE: 'mac-test',
      CT_COMMIT_MS: '200',
      CT_REMINDERS_HELPER: HELPER,
      CT_REMINDERS_MEMORY: remFile,
      // 用画布笔记的假引擎问时，问一句要看用户的 Claude Code、Codex 配置改没改（只 stat）：家目录换成空的，不碰真的那份
      ...(o.env?.CN_AI_FAKE === '1' ? { HOME: join(root, 'home'), CLAUDE_CONFIG_DIR: join(root, 'home', '.claude') } : {}),
      ...(o.env ?? {}),
    },
  })
  const page = o.background ? (null as unknown as Page) : await app.firstWindow()
  if (!o.background) {
    await page.setViewportSize(o.size ?? { width: 1420, height: 799 })
    await expect(page.locator('.win')).toBeVisible()
    // 等界面把事件都挂上（第一个快捷键不丢）
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))
  }
  return {
    app,
    page,
    vault,
    userData,
    root,
    remFile,
    read: (p) => readFileSync(join(vault, p), 'utf8'),
    write: (p, t) => {
      mkdirSync(dirname(join(vault, p)), { recursive: true })
      writeFileSync(join(vault, p), t)
    },
    async close() {
      await app.close()
      rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

/** 关掉软件，目录留着（之后用 launch({ root }) 重开） */
export async function quit(run: Running) {
  await run.app.close()
}

/** 库里的提交说明（新的在前） */
export const commits = (vault: string) => execFileSync('git', ['-C', vault, 'log', '--format=%s'], { encoding: 'utf8' }).trim().split('\n')

/**
 * 第一次问 AI 动手时软件先建库规则、单独提交一次（task-yt3kj）：这次提交在 AI 那一次的前面，里面只有那一个文件
 */
export function expectRulesCommit(vault: string, at: number) {
  expect(commits(vault)[at]).toBe('库规则：新建')
  const files = execFileSync('git', ['-C', vault, '-c', 'core.quotePath=false', 'show', '--name-status', '--format=', `HEAD~${at}`], { encoding: 'utf8' })
  expect(files.trim()).toBe('A\t.claude/rules/canvas-notes.md')
}

/** 中间的一行待办 */
export const row = (page: Page, title: string) => page.locator('.center .row', { hasText: title }).first()

/** 左栏的一项 */
export const nav = (page: Page, k: string) => page.locator(`.nav[data-k="${k}"]`)

/** 真拖：按下、挪过 5、指到目标、松开（照原型 click.js 的 dragTo） */
export async function dragTo(page: Page, src: import('@playwright/test').Locator, dst: import('@playwright/test').Locator, dy?: number) {
  await src.scrollIntoViewIfNeeded()
  const a = (await src.boundingBox())!
  const b = (await dst.boundingBox())!
  await page.mouse.move(a.x + 40, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + 60, a.y + a.height / 2 + 10, { steps: 4 })
  await page.mouse.move(b.x + b.width / 2, b.y + (dy ?? b.height / 2), { steps: 10 })
  await page.mouse.up()
}
