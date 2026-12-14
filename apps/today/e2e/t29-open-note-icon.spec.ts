/**
 * 「打开笔记」几颗按钮的图标（task-a7qv9，偏好「去画布笔记用彩色图标」）：跳进画布笔记时是画布笔记的彩色 App 图标（@cn/family/icons 那一份），
 * 详情「打开笔记，到这一行」、⌘ 预览「在画布笔记中打开」、清单底下「在画布笔记中打开此笔记」都是；
 * 设置 › 软件家族关了「用画布笔记打开」、没装画布笔记时照旧 go-to-file（这时打开的是系统默认的 .md 应用）。
 * CT_ICON_SHOTS=<文件夹> 时截图（交付页用），CT_SHOT_TONE=dark 深色
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, LOOK, row } from './app'

const SHOTS = process.env.CT_ICON_SHOTS
const TONE = process.env.CT_SHOT_TONE === 'dark' ? 'dark' : 'light'
/** CT_E2E_MAIN（改前那份构建，拍修前截图）：只截图，不查图标 */
const BEFORE = !!process.env.CT_E2E_MAIN
const installed = (apps: Record<string, string>) => {
  const f = join(mkdtempSync(join(tmpdir(), 'ct-icon-')), 'installed.json')
  writeFileSync(f, JSON.stringify(apps))
  return f
}
const detailBtn = (page: Page) => page.locator('[data-part="详情"]').getByRole('button', { name: '打开笔记，到这一行' })
const shot = async (page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }) => {
  if (!SHOTS) return
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(SHOTS, `${name}-${TONE}.png`), ...(clip ? { clip } : {}) })
}

test('装了画布笔记、开着「用画布笔记打开」：详情、⌘ 预览、清单底下三颗都是画布笔记的彩色 App 图标', async () => {
  const run = await launch({ env: { CT_FAMILY_INSTALLED_FILE: installed({ 'canvas-notes': '0.5.25' }) }, ...(TONE === 'dark' ? { settings: LOOK('petrol', 'b') } : {}) })
  const { page } = run
  try {
    await row(page, '交论文初稿').click()
    await expect(detailBtn(page)).toBeVisible()
    if (!BEFORE) await expect(detailBtn(page).locator('img.app-ic')).toHaveCount(1)
    if (!BEFORE) await expect(detailBtn(page).locator('.codicon, svg')).toHaveCount(0)
    await shot(page, 'today-detail')
    // ⌘ 预览
    const a = (await row(page, '读完三篇相关论文').boundingBox())!
    await page.mouse.move(a.x + 80, a.y + a.height / 2)
    await page.keyboard.down('Meta')
    const pk = page.locator('.pk')
    await expect(pk).toBeVisible()
    await page.keyboard.up('Meta')
    if (!BEFORE) await expect(pk.getByRole('button', { name: '在画布笔记中打开' }).locator('img.app-ic')).toHaveCount(1)
    await shot(page, 'today-peek')
    await page.keyboard.press('Escape')
    // 清单底下
    await page.locator('.nav[data-k="list:生活/冰岛行程.md"]').click()
    await expect(page.getByRole('button', { name: '在画布笔记中打开此笔记' })).toBeVisible()
    if (!BEFORE) await expect(page.getByRole('button', { name: '在画布笔记中打开此笔记' }).locator('img.app-ic')).toHaveCount(1)
    await shot(page, 'today-list')
  } finally {
    await run.close()
  }
})

test('关了「用画布笔记打开」、没装画布笔记：照旧 go-to-file 图标', async () => {
  const off = await launch({
    env: { CT_FAMILY_INSTALLED_FILE: installed({ 'canvas-notes': '0.5.25' }) },
    prepare: (v) => (mkdirSync(join(v, '.canvas-notes'), { recursive: true }), writeFileSync(join(v, '.canvas-notes/联动.json'), JSON.stringify({ 'cn-open': false }))),
  })
  try {
    await row(off.page, '交论文初稿').click()
    await expect(detailBtn(off.page)).toBeVisible()
    await expect(detailBtn(off.page).locator('img.app-ic')).toHaveCount(0)
  } finally {
    await off.close()
  }
  const none = await launch({ env: { CT_FAMILY_INSTALLED_FILE: installed({}) } })
  try {
    await row(none.page, '交论文初稿').click()
    await expect(detailBtn(none.page)).toBeVisible()
    await expect(detailBtn(none.page).locator('img.app-ic')).toHaveCount(0)
  } finally {
    await none.close()
  }
})
