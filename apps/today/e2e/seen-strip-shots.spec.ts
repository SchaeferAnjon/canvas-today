/**
 * 交付对照图（看得到区精简，task-a5oyc）：右栏 AI 头上那一块，改前（开发版）、改后各跑一遍。
 * 只在截交付图时跑：CT_SHOTS_SEEN=目录，CT_SHOT_SKIN=sky|petrol，CT_SHOT_TAG=before|after。平时跳过。
 * 开 AI、问一句（假 AI）→ 那一块；右栏拉到最窄 300；改后再截悬停、点开、放不下时的「+N」。每张另存右栏头上那一截（-strip）。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, LOOK, type Running } from './app'
import { CAL_SEED } from './fixtures'

const OUT = process.env.CT_SHOTS_SEEN ?? ''
const SKIN = process.env.CT_SHOT_SKIN ?? 'sky'
const TAG = process.env.CT_SHOT_TAG ?? 'after'
test.skip(!OUT, '只在出对照图时跑（CT_SHOTS_SEEN=<目录>）')

const panel = (page: Page) => page.locator('[data-part="AI 对话"]')

async function shot(run: Running, name: string, h = 260) {
  await run.page.waitForTimeout(600)
  const full = await run.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
  writeFileSync(join(OUT, `${TAG}-today-${name}-${SKIN}.png`), Buffer.from(full, 'base64'))
  const b = (await panel(run.page).boundingBox())!
  const rect = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.min(h, Math.round(b.height)) }
  const part = await run.app.evaluate(async ({ BrowserWindow }, r) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(r)).toPNG().toString('base64'), rect)
  writeFileSync(join(OUT, `${TAG}-today-${name}-${SKIN}-strip.png`), Buffer.from(part, 'base64'))
  const hs = await run.page.evaluate(() => [...document.querySelectorAll('.aim-see, .aim [data-testid="ai-sees"]')].map((e) => Math.round(e.getBoundingClientRect().height)).filter((x) => x > 0))
  writeFileSync(join(OUT, `${TAG}-today-${name}-${SKIN}.json`), JSON.stringify({ seesHeight: hs[0] ?? 0, panelWidth: rect.width }))
}

test('改前改后：开 AI 问一句、拉到最窄', async () => {
  test.setTimeout(240_000)
  mkdirSync(OUT, { recursive: true })
  const run = await launch({ env: { CT_AI_FAKE: '1', CT_AI_FAKE_MS: '200' }, settings: { ...LOOK(SKIN, 'b'), calendar: { show: true } }, reminders: { ...CAL_SEED, calAuth: 'full' }, size: { width: 1440, height: 900 } })
  const { page } = run
  try {
    await page.locator('.abar.r .ab[data-k="ai"]').click()
    await expect(panel(page)).toBeVisible()
    const ta = panel(page).locator('.aim-in textarea')
    await ta.fill('把这周的作业排进空着的时间')
    await ta.press('Enter')
    await panel(page).locator('[data-part="改动卡"]').last().waitFor({ timeout: 30_000 })
    await page.mouse.move(700, 880)
    await shot(run, '1-ask')
    // 右栏拉到最窄（拖右栏左边那条分隔）
    const sash = (await page.locator('[data-sash="right"]').boundingBox())!
    await page.mouse.move(sash.x + sash.width / 2, sash.y + 300)
    await page.mouse.down()
    await page.mouse.move(sash.x + 400, sash.y + 300, { steps: 8 })
    await page.mouse.up()
    await page.mouse.move(700, 880)
    await shot(run, '2-narrow')
    if (TAG === 'after') {
      const strip = panel(page).getByTestId('ai-sees')
      const more = strip.getByTestId('seen-more')
      if (await more.count()) {
        await more.hover()
        await page.waitForTimeout(900)
        await shot(run, '3-more-hover')
        await more.click()
      } else {
        await strip.locator('.seen-row [data-seen="events"]').hover()
        await page.waitForTimeout(900)
        await shot(run, '3-hover')
        await strip.locator('.seen-eye').click()
      }
      await page.mouse.move(700, 880)
      await shot(run, '4-open', 380)
    }
  } finally {
    await run.close()
  }
})
