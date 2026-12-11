// 提示弹在左栏底部（task-ga8e5）交付页的截图：B 风格，浅色天青、深色深湖，1420 × 799，样本库（虚构的待办）。
// 真点：勾掉一条（「已完成「…」· 撤销」）；隐藏左栏再勾一条。改之前、改之后同一份脚本截（改之前用 CT_E2E_MAIN 指到旧的构建）：
// CT_SHOTS=<文件夹> CT_SHOT_TAG=before|after npx playwright test e2e/ga8e5-toast-shots.spec.ts
import { expect, test } from '@playwright/test'
import { join } from 'node:path'
import { launch, LOOK, row } from './app'

const SHOTS = process.env.CT_SHOTS
test.skip(!SHOTS, '只在截交付页的图时跑（给 CT_SHOTS）')
const TAG = process.env.CT_SHOT_TAG ?? 'after'

for (const tone of ['light', 'dark'] as const) {
  test(`提示的位置：${tone}`, async () => {
    const run = await launch({ settings: LOOK(tone === 'light' ? 'sky' : 'petrol', 'b') })
    const { page } = run
    try {
      await row(page, '读完三篇相关论文').locator('.cb').click()
      await expect(page.locator('.toast')).toContainText('已完成「读完三篇相关论文」')
      await page.waitForTimeout(600)
      await page.screenshot({ path: join(SHOTS!, `today-${tone}-展开-${TAG}.png`) })
      await page.getByRole('button', { name: '隐藏左栏' }).click()
      await row(page, '整理这周的读书笔记').locator('.cb').click()
      await expect(page.locator('.toast')).toContainText('下一次')
      await page.waitForTimeout(600)
      await page.screenshot({ path: join(SHOTS!, `today-${tone}-收起-${TAG}.png`) })
    } finally {
      await run.close()
    }
  })
}
