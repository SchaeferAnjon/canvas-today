/**
 * 界面文字施工（task-7p6yu，家族术语）的修前修后截图：只在给了 CT_SHOTS 时截（目录）。
 * 天青、深湖各一组：今天、收件箱、日历、设置每一页（按左栏顺序，修前修后页名变了也对得上）。
 * 修前那份构建用 CT_E2E_MAIN 指过去，文件名带 CT_SHOT_TAG（before / after）。
 */
import { test } from '@playwright/test'
import { join } from 'node:path'
import { launch, LOOK, nav } from './app'
import { CAL_SEED } from './fixtures'

const dir = process.env.CT_SHOTS
const tag = process.env.CT_SHOT_TAG ?? 'after'

for (const skin of ['sky', 'petrol'] as const) {
  test(`界面文字截图 · ${skin}`, async () => {
    test.skip(!dir, '只在给了 CT_SHOTS 时截')
    test.setTimeout(180_000)
    const run = await launch({ settings: LOOK(skin, 'b'), reminders: { auth: 'full', ...CAL_SEED } })
    const { page } = run
    const shot = async (name: string) => {
      await page.mouse.move(0, 0)
      await page.waitForTimeout(400)
      await page.screenshot({ path: join(dir!, `today-${skin}-${name}-${tag}.png`) })
    }
    try {
      await shot('01-今天')
      await nav(page, 'inbox').click()
      await shot('02-收件箱')
      await page.locator('.ab[data-k="calendar"]').click()
      await shot('03-日历')
      await page.locator('.ab[data-k="settings"]').click()
      const set = page.getByRole('dialog').first()
      const tabs = set.getByRole('navigation').first().getByRole('button')
      const n = await tabs.count()
      for (let i = 0; i < n; i++) {
        await tabs.nth(i).click()
        await page.waitForTimeout(300)
        await shot(`set-${String(i + 1).padStart(2, '0')}`)
      }
    } finally {
      await run.close()
    }
  })
}
