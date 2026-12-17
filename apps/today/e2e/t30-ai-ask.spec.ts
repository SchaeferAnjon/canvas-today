/**
 * 右栏 AI 停下来等用户（task-hamet，和画布笔记右栏同一套 @cn/ai-chat AskBar、ConfigChanged）。画布今日借画布笔记的 agent 跑，
 * 会照这台电脑上用户自己的 Claude Code 权限停下来问。假 Claude Code 放在临时家目录里（apps/notes/e2e/fixtures/fake-home.ts），真点一遍：
 * - 选择题：每个选项一颗按钮，点了 AI 收到的就是那几个字；两道题一起出时各一行，点哪道就带哪道的短标题；
 * - 要权限：「拒绝 · 允许」，点「允许」下一轮真做了那一步，点「拒绝」不做、再来还得再问（英文界面按钮是英文，一样认）；
 * - 对话开了以后改了用户的规矩：问框上方「配置已更改 · 新对话起生效」；
 * - 画布笔记升级后的「模型已改为跟随…」只在画布笔记出：在画布今日里问一句不能把它弄没。
 */
import { expect, type Page, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fakeHome } from '../../notes/e2e/fixtures/fake-home'
import { launch, LOOK } from './app'

const panel = (page: Page) => page.locator('[data-part="AI 对话"]')
const answers = (page: Page) => panel(page).locator('.aim-a[data-msg]')
async function openAi(page: Page) {
  await page.locator('.abar.r .ab[data-k="ai"]').click()
  await expect(panel(page)).toBeVisible()
}
/** 发一句（按钮点了也算一句）以后等它答完：答完的回答多一条 */
async function answered(page: Page, act: () => Promise<void>) {
  const n = await answers(page).count()
  await act()
  await expect(answers(page)).toHaveCount(n + 1, { timeout: 30_000 })
}
const say = (page: Page, text: string) =>
  answered(page, async () => {
    const ta = panel(page).locator('[data-testid="ai-input"] textarea')
    await ta.fill(text)
    await ta.press('Enter')
  })
/** 交给 AI 的最后一问里用户说的那一句 */
const lastSaid = (f: ReturnType<typeof fakeHome>) => /用户说：\n([\s\S]*?)\n\n/.exec(f.said().at(-1) ?? '')?.[1]

test('选择题：每个选项一颗按钮，点一个 AI 收到的就是那一句；两道题各一行，点哪道带哪道的短标题', async () => {
  test.setTimeout(120_000)
  const f = fakeHome()
  const run = await launch({ env: f.env })
  try {
    const { page } = run
    const p = panel(page)
    await openAi(page)
    await say(page, '问我选一个格数')
    await expect(answers(page).last().getByTestId('ai-step').last()).toContainText('等你回答：课件做几格？')
    const choices = p.getByTestId('ai-ask-choices')
    await expect(choices.getByTestId('ai-choice')).toHaveText(['6 格', '9 格'])
    // 等用户回答时不出「拷贝 · ⋯」那一排（和画布笔记一样换成选项）
    await expect(answers(page).last().getByTestId('ai-ans-acts')).toHaveCount(0)
    await answered(page, () => choices.getByRole('button', { name: '9 格' }).click())
    await expect(p.locator('.aim-u').last()).toHaveText('9 格')
    expect(lastSaid(f)).toBe('9 格')
    await expect(choices).toHaveCount(0)

    await say(page, '问我两道题')
    const rows = choices.locator('.ai-choice-q')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0).getByTestId('ai-choice')).toHaveText(['6 格', '9 格'])
    await expect(rows.nth(1).getByTestId('ai-choice')).toHaveText(['只讲用法', '连公式一起讲'])
    await expect(rows.locator('.ai-choice-h')).toHaveText(['格数', '深度'])
    // 重开这一段（切走再切回来）按钮还在：步骤存在对话里
    await p.getByRole('button', { name: '新对话' }).click()
    await expect(choices).toHaveCount(0)
    await p.locator('.aim-h .ttl').click()
    await p.locator('.aim-menu .it', { hasText: '问我选一个格数' }).click()
    await expect(rows).toHaveCount(2)
    await answered(page, () => rows.nth(1).getByRole('button', { name: '连公式一起讲' }).click())
    expect(lastSaid(f)).toBe('深度：连公式一起讲')
    await expect(choices).toHaveCount(0)
    // 第一道题：同样各归各
    await say(page, '问我两道题')
    await answered(page, () => rows.nth(0).getByRole('button', { name: '6 格' }).click())
    expect(lastSaid(f)).toBe('格数：6 格')
  } finally {
    await run.close()
    f.done()
  }
})

test('要权限：点「拒绝」不做、再来还得再问；点「允许」下一轮真做了那一步', async () => {
  test.setTimeout(120_000)
  const f = fakeHome()
  const run = await launch({ env: f.env })
  try {
    const { page } = run
    const bar = panel(page).getByTestId('ai-ask-bar')
    await openAi(page)
    await say(page, '课件做好以后推送到课程仓库')
    const step = answers(page).last().getByTestId('ai-step').last()
    await expect(step).toContainText('等你点头：')
    await expect(step).toContainText('git push origin main')
    await expect(bar.locator('button')).toHaveText(['拒绝', '允许'])
    expect(f.did()).toEqual([])
    await answered(page, () => bar.getByRole('button', { name: '拒绝' }).click())
    expect(lastSaid(f)).toBe('拒绝')
    await expect(bar).toHaveCount(0)
    expect(f.did()).toEqual([])
    // 拒绝过的不算点过头：同一步再来照样先问
    await say(page, '推送到课程仓库')
    await expect(bar.locator('button')).toHaveText(['拒绝', '允许'])
    expect(f.did()).toEqual([])
    await answered(page, () => bar.getByRole('button', { name: '允许' }).click())
    expect(lastSaid(f)).toBe('允许')
    await expect(answers(page).last().locator('.txt')).toContainText('推送好了。')
    expect(f.did()).toEqual(['git push origin main'])
    await expect(bar).toHaveCount(0)
  } finally {
    await run.close()
    f.done()
  }
})

test('英文界面：按钮是 No / Allow，点 No 一样认成拒绝，同一步再来照样先问', async () => {
  test.setTimeout(120_000)
  const f = fakeHome()
  const run = await launch({ env: f.env, settings: LOOK('sky', 'b', 'en') })
  try {
    const { page } = run
    const bar = panel(page).getByTestId('ai-ask-bar')
    await openAi(page)
    await say(page, '推送到课程仓库')
    await expect(bar.locator('button')).toHaveText(['No', 'Allow'])
    await answered(page, () => bar.getByRole('button', { name: 'No' }).click())
    await say(page, '推送到课程仓库')
    await expect(bar).toBeVisible()
    expect(f.did()).toEqual([])
  } finally {
    await run.close()
    f.done()
  }
})

test('对话开了以后改了用户的规矩：「配置已更改 · 新对话起生效」，点「新对话」开一段、那一行没了；关掉的同一次改动不再出，又改了别的再出', async () => {
  test.setTimeout(120_000)
  const f = fakeHome()
  const run = await launch({ env: f.env })
  try {
    const { page } = run
    const p = panel(page)
    const note = p.getByTestId('ai-cfg-changed')
    await openAi(page)
    await say(page, '你好')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForTimeout(500)
    await expect(note).toHaveCount(0)
    f.edit(join(f.home, '.agents/rules/GLOBAL.md'), '规矩：真用一遍再交 v2\n')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(note).toBeVisible()
    await expect(note).toContainText('配置已更改·新对话起生效')
    await expect(note).toHaveAttribute('title', /~\/\.agents\/rules\/GLOBAL\.md/)
    await note.getByTestId('ai-cfg-close').click()
    await expect(note).toHaveCount(0)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForTimeout(500)
    await expect(note).toHaveCount(0)
    // 又改了别的（加一个技能）：再出
    mkdirSync(join(f.home, '.claude/skills/feynman-check'), { recursive: true })
    writeFileSync(join(f.home, '.claude/skills/feynman-check/SKILL.md'), '---\nname: feynman-check\n---\n')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(note).toBeVisible()
    await note.getByTestId('ai-cfg-new').click()
    await expect(p.locator('.aim-empty')).toBeVisible()
    await expect(note).toHaveCount(0)
    await say(page, '你能用哪些技能？')
    await expect(answers(page).last().locator('.txt')).toContainText('规矩：真用一遍再交 v2')
    await expect(answers(page).last().locator('.txt')).toContainText('feynman-check')
    await expect(note).toHaveCount(0)
  } finally {
    await run.close()
    f.done()
  }
})

test('画布笔记升级后的「模型已改为跟随 Claude Code 设置」：画布今日照旧明写 Opus 5.5 · High、不出这条；在这里问一句，画布笔记那条还留着', async () => {
  const f = fakeHome()
  const run = await launch({ env: f.env })
  const file = join(run.root, 'notes-data', 'ai', 'settings.json')
  try {
    mkdirSync(join(file, '..'), { recursive: true })
    // 画布笔记迁移过、提示还没关的样子（apps/notes/src/main/agent/store.ts migrateModelDefault）
    const migrated = { engine: 'claude', prefs: { default: { engine: 'claude' }, features: {} }, modelDefault: { at: 1, before: { engine: 'claude', model: 'claude-opus-5-5', effort: 'high' }, notice: true } }
    writeFileSync(file, JSON.stringify(migrated))
    const { page } = run
    await openAi(page)
    await say(page, '你好')
    const a = f.asks().at(-1)!
    expect(a[a.indexOf('--model') + 1]).toBe('claude-opus-5-5')
    expect(a[a.indexOf('--effort') + 1]).toBe('high')
    await expect(answers(page).last().locator('.who')).toContainText('Claude Code · Opus 5.5 · High')
    expect((JSON.parse(readFileSync(file, 'utf8')) as typeof migrated).modelDefault.notice).toBe(true)
  } finally {
    await run.close()
    f.done()
  }
})
