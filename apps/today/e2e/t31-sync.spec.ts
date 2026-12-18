/**
 * 同步线（task-4wcw1 规格第 10–12、14 节，第 15 节第 7 条）：笔记里的日程行和 iCloud「画布今日」日历两边同步，
 * 日历里删的进「最近删除」、点「恢复」放回原处；几台 Mac 由哪台同步；提醒事项里别的列表新加的能「导入」进来。
 * 日历、提醒事项都是小助手 --memory 的假的（不碰真的），「在日历 App 里改」用 globalThis.ctRem.external。
 */
import { expect, type Page, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { launch, type Running, row } from './app'
import { CAL_SEED, VAULT } from './fixtures'

interface MemCal {
  eid: string
  title: string
  start: string
  end: string
  allDay: boolean
  calendar: string
  location?: string | null
  url?: string | null
}
interface Mem {
  calendars: { id: string; title: string }[]
  calItems: MemCal[]
  items: { rid: string; title: string; list?: string }[]
  lists: { id: string; title: string }[]
}
const mem = (run: Running): Mem => JSON.parse(readFileSync(run.remFile, 'utf8')) as Mem
const ours = (run: Running) => mem(run).calendars.find((c) => c.title === '画布今日')
const calItem = (run: Running, title: string) => mem(run).calItems.find((c) => c.title === title)
const external = (run: Running, p: Record<string, unknown>) =>
  run.app.evaluate((_e, p) => (globalThis as unknown as { ctRem: { external: (p: unknown) => Promise<{ rid: string }> } }).ctRem.external(p), p)
const uncommitted = (run: Running) => execFileSync('git', ['-C', run.vault, 'status', '--porcelain'], { encoding: 'utf8' })

const PLAN = '课程/安排.md'
const FILES = { ...VAULT, [PLAN]: '# 安排\n\n- 📅 2026-11-24 09:00–10:00 研讨会 [地点:: 3 号楼 201]\n- [ ] 准备研讨会的问题 📅 2026-11-24\n' }

async function calRemPage(page: Page) {
  await page.locator('.ab[data-k="settings"]').click()
  const s = page.locator('.set')
  await s.getByRole('navigation').getByRole('button', { name: '日历和提醒事项' }).click()
  return s
}

test('日程行和「画布今日」日历两边同步：打开时建日历写进去；日历里加、改、删写回笔记；删的进最近删除、恢复放回原处；整个日历删了重建', async () => {
  const run = await launch({ files: FILES, reminders: { ...CAL_SEED, calAuth: 'full' }, settings: { calendar: { show: true } }, env: { CT_GONE_MS: '500' } })
  const { page } = run
  try {
    // 没打开同步：笔记里的日程也画在日历里（能拖，不说只读）
    await page.locator('.ab[data-k="calendar"]').click()
    const seminar = page.locator('.cal-col[data-drop="day:2026-11-24"] .cal-blk', { hasText: '研讨会' })
    await expect(seminar).toBeVisible()
    await expect(seminar.locator('svg.ci')).toHaveCount(0)

    // 设置：四组照设计稿的顺序；由本机同步开着、写着本机；同步到日历默认关
    const s = await calRemPage(page)
    await expect(s.locator('.sa-grph')).toHaveText(['同步', '到点提醒', '日历', '提醒事项'])
    await expect(s.locator('[data-row="owner"] .sa-ds')).toHaveText('本机：mac-test。其他 Mac 打开同一个库时不同步')
    await expect(s.getByRole('switch', { name: '由本机同步' })).toHaveAttribute('aria-checked', 'true')
    await expect(s.locator('[data-row="calSync"] .sa-ds')).toHaveText('打开后在 iCloud 中新建「画布今日」日历，笔记中的日程两边同步')
    await expect(s.locator('[data-row="calGuide"]')).toContainText('通过 Siri 添加')

    // 打开同步到日历：新建「画布今日」日历，研讨会写进去，笔记那一行加上 🆔，提交
    await s.getByRole('switch', { name: '同步到日历' }).click()
    await expect.poll(() => ours(run)?.id, { timeout: 10_000 }).toBeTruthy()
    await expect.poll(() => calItem(run, '研讨会'), { timeout: 10_000 }).toMatchObject({ start: '2026-11-24T09:00', end: '2026-11-24T10:00', allDay: false, location: '3 号楼 201', calendar: ours(run)!.id })
    await expect(page.getByTestId('toast-stack')).toContainText('已同步到日历「画布今日」')
    await expect(s.locator('[data-row="calSync"] .sa-ds')).toHaveText('已连接 iCloud · 「画布今日」日历中 1 个日程，两边同步')
    await expect(s.locator('[data-row="cal"] .sa-ds')).toHaveText('其他 3 个日历只读显示在日历中')
    const id = /研讨会 \[地点:: 3 号楼 201\] 🆔 ([a-z0-9]{6})/.exec(run.read(PLAN))?.[1]
    expect(id).toBeTruthy()
    expect(calItem(run, '研讨会')!.url).toBe(`canvas-today://event/${id}`)
    await expect.poll(() => uncommitted(run), { timeout: 10_000 }).toBe('')
    await page.keyboard.press('Escape')

    // 日历页：「画布今日」排第一写「两边同步」、不带锁，别的带锁；页头、左栏底下的话换成可编辑的说法；研讨会只画一个
    const panel = page.locator('[data-part="系统日历"]')
    await expect(panel.locator('.calrow .nm')).toHaveText(['画布今日', '工作', '家里', '课程表'])
    await expect(panel.locator('.calrow').first()).toContainText('两边同步')
    await expect(panel.locator('.calrow').first().locator('svg.ci')).toHaveCount(0)
    await expect(panel.locator('.calrow').nth(1).locator('svg.ci')).toHaveCount(1)
    await expect(panel.locator('.hint')).toHaveText('其他日历只读；其他列表不同步。')
    await expect(page.locator('.vhead .t2')).toHaveText('11月22日 – 11月28日 · 「画布今日」日历可编辑，其他日历只读')
    await expect(page.locator('.cal-blk', { hasText: '研讨会' })).toHaveCount(1)

    // 日历 App 里加一个：写进收件箱/待办.md，带上 🆔，日历里那个对上
    await external(run, { op: 'calAdd', calendar: ours(run)!.id, fields: { title: '牙医复诊', allDay: false, start: '2026-11-26T15:00', end: '2026-11-26T16:00' } })
    await expect.poll(() => run.read('收件箱/待办.md'), { timeout: 10_000 }).toMatch(/- 📅 2026-11-26 15:00–16:00 牙医复诊 🆔 [a-z0-9]{6}\n/)
    await expect(page.locator('.cal-col[data-drop="day:2026-11-26"] .cal-blk', { hasText: '牙医复诊' })).toHaveCount(1)

    // 日历 App 里改研讨会的时间、地点：写回那一行，只改那几个字
    await external(run, { op: 'calSet', eid: calItem(run, '研讨会')!.eid, fields: { start: '2026-11-25T14:00', end: '2026-11-25T15:30', location: '图书馆' } })
    await expect.poll(() => run.read(PLAN), { timeout: 10_000 }).toContain(`- 📅 2026-11-25 14:00–15:30 研讨会 [地点:: 图书馆] 🆔 ${id}\n`)
    expect(run.read(PLAN)).toContain('- [ ] 准备研讨会的问题 📅 2026-11-24\n')

    // 笔记里改名：日历里跟着改
    run.write(PLAN, run.read(PLAN).replace('研讨会 [地点', '研讨会（第二次） [地点'))
    await expect.poll(() => calItem(run, '研讨会（第二次）')?.start, { timeout: 10_000 }).toBe('2026-11-25T14:00')

    // 日历 App 里删掉：隔一会儿再看还不在，笔记里那一行移到最近删除，提示一次
    await external(run, { op: 'calDelete', eid: calItem(run, '研讨会（第二次）')!.eid })
    await expect.poll(() => run.read(PLAN), { timeout: 10_000 }).not.toContain('研讨会（第二次）')
    expect(run.read(PLAN)).toContain('- [ ] 准备研讨会的问题')
    await expect(page.getByTestId('toast-stack')).toContainText('已在日历中删除「研讨会（第二次）」')

    // 最近删除：左栏一项，写着在哪篇、谁删的、还剩几天；点「恢复」放回原处，日历里又有了
    await page.locator('.ab[data-k="lists"]').click()
    await page.locator('.nav[data-k="trash"]').click()
    const tr = page.locator('[data-part="最近删除的一行"]', { hasText: '研讨会（第二次）' })
    await expect(tr).toBeVisible()
    await expect(tr).toContainText('安排')
    await expect(tr).toContainText('日历中删除')
    await expect(tr).toContainText('30 天')
    await tr.getByRole('button', { name: '恢复' }).click()
    await expect(page.getByTestId('toast-stack')).toContainText('已恢复「研讨会（第二次）」')
    await expect(tr).toHaveCount(0)
    await expect.poll(() => run.read(PLAN), { timeout: 10_000 }).toBe(`# 安排\n\n- 📅 2026-11-25 14:00–15:30 研讨会（第二次） [地点:: 图书馆] 🆔 ${id}\n- [ ] 准备研讨会的问题 📅 2026-11-24\n`)
    await expect.poll(() => calItem(run, '研讨会（第二次）')?.start, { timeout: 10_000 }).toBe('2026-11-25T14:00')
    await expect(page.locator('[data-part="最近删除"] .empty')).toContainText('没有最近删除的项目')

    // 整个「画布今日」日历被删了：重建，笔记里的日程全放回去，笔记一行不动
    const before = run.read(PLAN)
    await external(run, { op: 'calDrop', calendar: ours(run)!.id })
    await expect.poll(() => mem(run).calItems.map((c) => c.title).sort(), { timeout: 10_000 }).toEqual(['牙医复诊', '研讨会（第二次）'])
    await expect(page.getByTestId('toast-stack')).toContainText('日历「画布今日」已不在，已重新创建')
    expect(run.read(PLAN)).toBe(before)

    // 关掉：日历里的留着，不再同步
    const s2 = await calRemPage(page)
    await s2.getByRole('switch', { name: '同步到日历' }).click()
    await expect(s2.locator('[data-row="calSync"] .sa-ds')).toHaveText('打开后在 iCloud 中新建「画布今日」日历，笔记中的日程两边同步')
    await external(run, { op: 'calAdd', calendar: ours(run)!.id, fields: { title: '关掉后加的', allDay: true, start: '2026-11-27', end: '2026-11-27' } })
    await page.waitForTimeout(1500)
    expect(run.read('收件箱/待办.md')).not.toContain('关掉后加的')
    expect(mem(run).calItems.length).toBe(3)
  } finally {
    await run.close()
  }
})

test('由本机同步：库里写着别的 Mac 时这台不连接、不同步；打开后改由本机，写进同步.json 并提交', async () => {
  const run = await launch({
    files: { ...FILES, '.canvas-tasks/同步.json': JSON.stringify({ device: 'Mac mini', deviceId: 'other', at: '2026-11-21 09:00' }) + '\n' },
    reminders: { ...CAL_SEED, calAuth: 'full' },
    settings: { calendar: { show: true, sync: true } },
  })
  const { page } = run
  try {
    const s = await calRemPage(page)
    await expect(s.getByRole('switch', { name: '由本机同步' })).toHaveAttribute('aria-checked', 'false')
    await expect(s.locator('[data-row="owner"] .sa-ds')).toHaveText('由 Mac mini 同步。打开后改由本机同步，Mac mini 下次拉取后停止')
    // 同步到日历虽然开着，这台不同步：没建日历
    await page.waitForTimeout(1000)
    expect(ours(run)).toBeUndefined()

    await s.getByRole('switch', { name: '由本机同步' }).click()
    await expect(s.locator('[data-row="owner"] .sa-ds')).toHaveText('本机：mac-test。其他 Mac 打开同一个库时不同步')
    expect(JSON.parse(run.read('.canvas-tasks/同步.json'))).toMatchObject({ device: 'mac-test' })
    await expect.poll(() => uncommitted(run), { timeout: 10_000 }).toBe('')
    // 改由本机以后开始同步：建日历、研讨会写进去
    await expect.poll(() => calItem(run, '研讨会')?.start, { timeout: 10_000 }).toBe('2026-11-24T09:00')
  } finally {
    await run.close()
  }
})

test('提醒事项里别的列表新加的：日历左栏写「导入 N 条新提醒事项…」，点开勾选、导入后移到「画布今日」并写进收件箱', async () => {
  // 提醒事项里另有一个「提醒」列表（iPhone 的默认列表还没改成画布今日）
  const run = await launch({ reminders: { ...CAL_SEED, calAuth: 'full', lists: [{ id: 'L-rem', title: '提醒', icloud: true }] }, settings: { calendar: { show: true } } })
  const { page } = run
  try {
    const s = await calRemPage(page)
    await s.locator('[data-row="rem"]').getByRole('button', { name: '连接提醒事项' }).click()
    await expect(s.locator('[data-row="rem"]')).toContainText(/已连接 iCloud/, { timeout: 10_000 })
    await page.keyboard.press('Escape')
    // 像在 iPhone 上对 Siri 说了、进了默认列表「提醒」（不是画布今日）
    const list = 'L-rem'
    await external(run, { op: 'add', list, fields: { title: '给妈妈打电话', due: '2026-11-23 19:00' } })
    await external(run, { op: 'add', list, fields: { title: '买牛奶' } })
    await page.locator('.ab[data-k="calendar"]').click()
    const link = page.locator('[data-part="新提醒事项"]')
    await expect(link).toHaveText('导入 2 条新提醒事项…', { timeout: 10_000 })
    await link.click()
    const dlg = page.locator('[data-part="导入新的提醒事项"]')
    await expect(dlg.locator('.impname')).toHaveText(['给妈妈打电话', '买牛奶'])
    // 只收第一条
    await dlg.getByRole('checkbox', { name: /买牛奶/ }).click()
    await dlg.getByRole('button', { name: '导入', exact: true }).click()
    await expect(page.getByTestId('toast-stack')).toContainText('已导入 1 条')
    await expect.poll(() => run.read('收件箱/待办.md'), { timeout: 10_000 }).toMatch(/- \[ \] 给妈妈打电话 📅 2026-11-23 19:00 .*🆔 [a-z0-9]{6}/)
    expect(mem(run).items.find((i) => i.title === '给妈妈打电话')?.list).toBe(mem(run).lists.find((l) => l.title === '画布今日')!.id)
    // 看过没选的不再算
    await expect(link).toHaveCount(0)
    await expect(row(page, '给妈妈打电话')).toHaveCount(0)
  } finally {
    await run.close()
  }
})
