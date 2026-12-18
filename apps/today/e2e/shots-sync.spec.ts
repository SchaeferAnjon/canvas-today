/**
 * 同步线的交付截图（task-4wcw1）：CT_SHOTS=<目录> npx playwright test e2e/shots-sync.spec.ts（在 apps/today 下跑）。
 * 和设计稿 set-new.jpg（设置 › 日历和提醒事项）、cal-new.jpg（日历页）同尺寸、同主题（天青 B、极光背景）并排比，
 * 另截最近删除、收入提醒事项两张。都是 2 倍图；日历、提醒事项是小助手 --memory 的假的。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, LOOK, type Running } from './app'
import { VAULT } from './fixtures'

const OUT = process.env.CT_SHOTS
test.skip(!OUT, '只在出截图时跑（CT_SHOTS=<目录>）')

const W = 1440
const H = 800
const PLAN = '课程/安排.md'
const FILES = { ...VAULT, [PLAN]: '# 安排\n\n- 📅 2026-11-24 09:00–10:00 研讨会 [地点:: 3 号楼 201]\n- [ ] 准备研讨会的问题 📅 2026-11-24\n' }
const SEED = {
  calAuth: 'full',
  calendars: [
    { id: 'C-class', title: '课程表', color: '#7C6FAE', source: 'iCloud' },
    { id: 'C-work', title: '工作', color: '#4F7CAC', source: 'iCloud' },
  ],
  events: [
    { id: 'ev-2', title: '组会', calendar: 'C-work', allDay: false, start: '2026-11-23T14:00', end: '2026-11-23T15:00' },
    { id: 'ev-3', title: 'ecp 课', calendar: 'C-class', allDay: false, start: '2026-11-23T10:00', end: '2026-11-23T11:30' },
  ],
  lists: [{ id: 'L-rem', title: '提醒', icloud: true }],
}

interface Mem {
  calendars: { id: string; title: string }[]
  calItems: { eid: string; title: string }[]
}
const mem = (run: Running): Mem => JSON.parse(readFileSync(run.remFile, 'utf8')) as Mem
const external = (run: Running, p: Record<string, unknown>) =>
  run.app.evaluate((_e, p) => (globalThis as unknown as { ctRem: { external: (p: unknown) => Promise<unknown> } }).ctRem.external(p), p)

async function shot(run: Running, name: string, clip?: { x: number; y: number; width: number; height: number }) {
  await run.page.waitForTimeout(500)
  const b64 = await run.app.evaluate(async ({ BrowserWindow }, c) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(c ?? undefined)).toPNG().toString('base64'), clip ?? null)
  writeFileSync(join(OUT!, `${name}.png`), Buffer.from(b64, 'base64'))
}
const boxOf = async (page: Page, sel: string) => {
  const b = (await page.locator(sel).first().boundingBox())!
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
}

for (const lang of ['zh', 'en'] as const) {
  test(`同步线截图 · ${lang}`, async () => {
    mkdirSync(OUT!, { recursive: true })
    const run = await launch({ files: FILES, reminders: SEED, settings: { ...LOOK('sky', 'b', lang), calendar: { show: true } }, size: { width: W, height: H }, env: { CT_GONE_MS: '500' } })
    const { page } = run
    try {
      await run.app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]!.webContents.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: s, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 2, viewSize: s, scale: 1 }), { width: W, height: H })
      await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(2)

      // 设置 › 日历和提醒事项：连上提醒事项、打开同步到日历
      await page.locator('.ab[data-k="settings"]').click()
      const s = page.locator('.set')
      await s.getByRole('navigation').getByRole('button').nth(2).click()
      await s.locator('[data-row="rem"]').getByRole('button').first().click()
      await expect(s.locator('[data-row="remImport"]')).toBeVisible({ timeout: 10_000 })
      await s.locator('[data-row="calSync"]').getByRole('switch').click()
      await expect.poll(() => mem(run).calItems.length, { timeout: 10_000 }).toBe(1)
      await page.getByTestId('toast-stack').evaluate((e) => ((e as HTMLElement).style.visibility = 'hidden'))
      await shot(run, `${lang}-settings`, await boxOf(page, '.set'))
      await page.keyboard.press('Escape')

      // 日历页（设计稿是窗口左上 990 × 799 那一块）；提醒事项里别的列表有两条没收
      await external(run, { op: 'add', list: 'L-rem', fields: { title: lang === 'zh' ? '给妈妈打电话' : 'Call Mom', due: '2026-11-23 19:00' } })
      await external(run, { op: 'add', list: 'L-rem', fields: { title: lang === 'zh' ? '买牛奶' : 'Buy milk' } })
      await page.locator('.ab[data-k="calendar"]').click()
      await expect(page.locator('[data-part="新提醒事项"]')).toBeVisible({ timeout: 10_000 })
      // 鼠标挪开，不留左边图标栏的提示
      await page.mouse.move(1300, 700)
      await shot(run, `${lang}-calendar`, { x: 0, y: 0, width: 990, height: H })
      await shot(run, `${lang}-calendar-full`)

      // 收入提醒事项
      await page.locator('[data-part="新提醒事项"]').click()
      await expect(page.locator('[data-part="导入新的提醒事项"]')).toBeVisible()
      await shot(run, `${lang}-collect`)
      await page.keyboard.press('Escape')

      // 日历 App 里删掉研讨会 → 最近删除
      const eid = mem(run).calItems.find((c) => c.title === '研讨会')!.eid
      await external(run, { op: 'calDelete', eid })
      await expect.poll(() => run.read(PLAN), { timeout: 10_000 }).not.toContain('研讨会 [')
      await page.locator('.ab[data-k="lists"]').click()
      await page.locator('.nav[data-k="trash"]').click()
      await expect(page.locator('[data-part="最近删除的一行"]')).toHaveCount(1)
      await page.getByTestId('toast-stack').evaluate((e) => ((e as HTMLElement).style.visibility = 'hidden'))
      await shot(run, `${lang}-trash`)
    } finally {
      await run.close()
    }
  })
}
