// iPad 补齐第三批 49 条（task-mecoc）交付页的 Mac 对照图：详情里「打开笔记，到这一行」和 ⌘ 悬停预览里「在画布笔记中打开」用画布笔记的彩色图标（装了画布笔记时）。
// 天青、深湖各一张。平时跳过：CT_SHOTS=<目录> npx playwright test e2e/shots-mecoc.spec.ts
import { test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, LOOK, row } from './app'

const dir = process.env.CT_SHOTS

for (const skin of ['sky', 'petrol'] as const) {
  test(`打开笔记的图标 · ${skin}`, async () => {
    test.skip(!dir, '只在给了 CT_SHOTS 时截')
    mkdirSync(dir!, { recursive: true })
    const file = join(mkdtempSync(join(tmpdir(), 'ct-mecoc-')), 'installed.json')
    writeFileSync(file, JSON.stringify({ 'canvas-notes': '0.5.25' }))
    const run = await launch({ settings: LOOK(skin, 'b'), env: { CT_FAMILY_INSTALLED_FILE: file }, size: { width: 1180, height: 820 } })
    const { page } = run
    try {
      await row(page, '读完三篇相关论文').click()
      await page.getByRole('button', { name: '打开笔记，到这一行' }).waitFor()
      await page.mouse.move(2, 2)
      await page.waitForTimeout(500)
      await page.screenshot({ path: join(dir!, `mac-today-detail-${skin}.png`) })
      const a = (await row(page, '读完三篇相关论文').boundingBox())!
      await page.mouse.move(a.x + 120, a.y + a.height / 2)
      await page.keyboard.down('Meta')
      await page.locator('.pk .pk-l.hit').waitFor()
      await page.keyboard.up('Meta')
      await page.waitForTimeout(500)
      await page.screenshot({ path: join(dir!, `mac-today-peek-${skin}.png`) })
    } finally {
      await run.close()
    }
  })
}
