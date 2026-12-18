/**
 * 提示弹在左栏底部（偏好「提示弹在左栏底部」，task-ga8e5）：画布今日和画布笔记同一份提示（@cn/design/toast）。
 * 真点：勾掉一条（「已完成「…」· 撤销」）、设置里换一项（「已保存 · …· 撤销」，和软件的提示一起叠在设置左栏最下面）、
 * 隐藏左栏后再勾一条（贴左图标栏右边、底栏上面）。量：框在左栏里、不压中间、往上叠；「撤销」真撤销。
 */
import { expect, type Locator, test } from '@playwright/test'
import { launch, row } from './app'

type Box = { x: number; y: number; width: number; height: number }
const box = async (l: Locator): Promise<Box> => (await l.boundingBox())!
const inside = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5
/** 进场动画（往上 6 淡入）走完：位置两帧不变 */
async function settled(l: Locator) {
  let last = ''
  await expect
    .poll(async () => {
      const b = JSON.stringify(await l.boundingBox())
      const same = b === last
      last = b
      return same
    }, { intervals: [120] })
    .toBe(true)
}

test('勾掉一条：提示在左栏最下面、不压中间，「撤销」真撤销；设置开着时和设置的提示一起叠在设置左栏最下面', async () => {
  const run = await launch()
  const { page } = run
  try {
    const before = run.read('写作/小论文计划.md')
    await row(page, '读完三篇相关论文').locator('.cb').click()
    const toast = page.locator('.toast')
    await expect(toast).toContainText('已完成「读完三篇相关论文」')
    await settled(toast)
    const left = await box(page.locator('.body > aside.left'))
    const t = await box(toast)
    expect(inside(t, left)).toBe(true)
    expect(apart(t, await box(page.locator('.body > .center')))).toBe(true)
    expect(Math.abs(t.x - (left.x + 8))).toBeLessThanOrEqual(1)
    expect(Math.abs(t.width - (left.width - 16))).toBeLessThanOrEqual(1)
    expect(Math.abs(left.y + left.height - 8 - (t.y + t.height))).toBeLessThanOrEqual(1)
    await expect(toast).toHaveAttribute('role', 'status')
    await toast.getByRole('button', { name: '撤销' }).click()
    await expect(toast).toContainText('已撤销')
    await expect.poll(() => run.read('写作/小论文计划.md')).toBe(before)
    // 像人一样等那一行在界面上回到没勾（盘上先换回去，列表晚一拍）：不等就点到还显示「已完成 · 撤回」的那一行，
    // 又撤一次同一个编号（已用掉），提示成「这几行之后已被修改」（测试机整套第一个跑、机器忙时必现）
    await expect(row(page, '读完三篇相关论文')).not.toHaveClass(/\bdone\b/)

    // 设置弹窗盖住了左栏：软件的提示和设置的提示一起叠在设置左栏最下面
    await row(page, '读完三篇相关论文').locator('.cb').click()
    await expect(toast).toContainText('已完成「读完三篇相关论文」')
    await page.locator('.ab[data-k="settings"]').click()
    const s = page.getByRole('dialog', { name: '设置' })
    await expect(s).toBeVisible()
    await s.getByRole('navigation', { name: '设置分页' }).getByRole('button', { name: '外观' }).click()
    await s.getByRole('switch', { name: '和画布笔记一样' }).click()
    const said = page.getByTestId('settings-toast')
    await expect(said).toContainText('已保存')
    await settled(said)
    const nav = await box(s.locator('.set-nav'))
    const a = await box(said)
    const b = await box(toast)
    expect(inside(a, nav)).toBe(true)
    expect(inside(b, nav)).toBe(true)
    // 后来的（设置的）在下面
    expect(a.y).toBeGreaterThanOrEqual(b.y + b.height)
    await expect(s.getByRole('switch', { name: '和画布笔记一样' })).toHaveAttribute('aria-checked', 'true')
    await said.getByRole('button', { name: '撤销' }).click()
    await expect(s.getByRole('switch', { name: '和画布笔记一样' })).toHaveAttribute('aria-checked', 'false')
  } finally {
    await run.close()
  }
})

test('隐藏左栏：提示贴左图标栏右边、底栏上面，宽和左栏一样，不压底栏', async () => {
  const run = await launch()
  const { page } = run
  try {
    const leftW = (await box(page.locator('.body > aside.left'))).width
    await page.getByRole('button', { name: '隐藏左栏' }).click()
    await expect(page.locator('.body > aside.left')).toHaveCount(0)
    await row(page, '读完三篇相关论文').locator('.cb').click()
    const toast = page.locator('.toast')
    await expect(toast).toContainText('已完成「读完三篇相关论文」')
    await settled(toast)
    const t = await box(toast)
    const rail = await box(page.locator('.body > nav.abar.l'))
    const bar = await box(page.locator('.win > .status'))
    expect(Math.abs(t.x - (rail.x + rail.width + 8))).toBeLessThanOrEqual(1)
    expect(Math.abs(bar.y - 8 - (t.y + t.height))).toBeLessThanOrEqual(1)
    expect(apart(t, bar)).toBe(true)
    expect(Math.abs(t.width - (leftW - 16))).toBeLessThanOrEqual(1)
    await toast.getByRole('button', { name: '撤销' }).click()
    await expect(toast).toContainText('已撤销')
  } finally {
    await run.close()
  }
})
