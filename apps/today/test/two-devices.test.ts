/**
 * 几台设备都在同步提醒事项（规格 task-4wcw1 第 12 节「多台设备」、第 15 节第 6 条）：MacBook 和 iPhone 上的画布笔记共用一份提醒事项（iCloud），
 * 笔记经 Git 同步（先按行合，合不上用画布笔记同步时的按段合并，再合不上才另存冲突副本）。
 * 设计页「几台设备都在同步，会不会出两份」那张表的五种情况，两台设备照同一套规矩（@cn/tasks planMirror、claimId、fixedId）各跑各的，
 * 最后都要收敛成：笔记里一行，提醒事项里一条没勾的，没有冲突副本。
 */
import { appendLines, applyWriteBacks, claimId, claimLines, claimPatch, type MirrorBase, mirrorSource, planMirror, parseTaskLine, type RemFields, type RemItem, ruleKey, scanTasks, toClaim, trashBlock } from '@cn/tasks'
import { merge3, mergeVaultText } from '@cn/format'
import { describe, expect, it } from 'vitest'

const PATH = '收件箱/待办.md'
const NOTE = (path: string, line: number) => `canvas-notes://open?file=${encodeURIComponent(path)}&line=${line}`
const T0 = 1_795_300_000_000
const TODAY = '2026-12-18'

interface Device {
  name: string
  /** 这台设备上那一篇 */
  text: string
  /** 上次和 Git 远程对齐时的那一篇 */
  synced: string
  base: Record<string, MirrorBase>
}

interface World {
  /** Git 远程上的那一篇 */
  origin: string
  /** iCloud 上的提醒事项「画布今日」列表 */
  items: RemItem[]
  seq: number
  /** 合不上、另存的冲突副本 */
  copies: string[]
}

type Op = (w: World, now: number) => void

const sources = (text: string) => {
  const ts = scanTasks(text)
  const done = new Set(ts.filter((t) => t.task.done || t.task.cancelled).map((t) => t.line))
  return ts.map((t) => mirrorSource({ ...t.task, path: PATH, line: t.line, parent: t.parent === null ? null : `${PATH}#${t.parent}`, subs: t.children.map((n) => `${PATH}#${n}`) }, (k) => done.has(Number(k.split('#')[1])), T0))
}

const patch = (id: string, p: Partial<RemFields>): Op => (w, now) => {
  w.items = w.items.map((x) => (x.rid === id ? ({ ...x, ...p, modified: now } as RemItem) : x))
}

/**
 * 一台设备同步一次（画布今日 main/mirror.ts、iPhone 的 MirrorRunner 同一套步骤）：认领在列表里新建的 → planMirror → 写回笔记 → 改提醒事项。
 * 看到的是 snapshot（iCloud 那一刻的样子）；对提醒事项的改动交回来，由调用的人放上去（两台同时跑时都照同一个旧样子算）
 */
function syncDevice(d: Device, snapshot: RemItem[], now: number): Op[] {
  const ops: Op[] = []
  let items = snapshot
  const fresh = toClaim(items)
  if (fresh.length) {
    for (const r of fresh) {
      const id = claimId(r)
      if (!d.text.includes(`🆔 ${id}`)) d.text = appendLines(d.text, claimLines(r, id)).text
    }
    const src = sources(d.text)
    for (const r of fresh) {
      const s = src.find((x) => x.id === claimId(r))
      if (!s) continue
      const c = claimPatch(r, s, NOTE, now)
      ops.push(patch(r.rid, c.patch))
      items = items.map((x) => (x.rid === r.rid ? ({ ...x, ...c.patch } as RemItem) : x))
      d.base[s.id!] = c.base
    }
  }
  const p = planMirror({ tasks: sources(d.text), items, base: d.base, now, noteUrl: NOTE, today: TODAY })
  d.text = applyWriteBacks(d.text, p.writeBack, TODAY, () => 'random').text
  for (const t of p.writeBack) {
    if (t.op !== 'trash') continue
    const at = d.text.split('\n').findIndex((l) => parseTaskLine(l)?.id === t.id && parseTaskLine(l)?.title === t.title)
    if (at >= 0) d.text = trashBlock(d.text, at, { path: PATH, at: '2026-12-18T10:00:00', by: 'reminders', device: d.name }).text
  }
  for (const u of p.update) ops.push(patch(u.rid, u.patch))
  for (const r of p.remove) ops.push((w) => (w.items = w.items.filter((x) => x.rid !== r.rid)))
  for (const [id, b] of p.base) {
    if (b) d.base[id] = b
    else delete d.base[id]
  }
  for (const c of p.create)
    ops.push((w, at) => {
      const rid = `${d.name}-${++w.seq}`
      w.items.push({ rid, ...c.fields, completedAt: null, created: at, modified: at, external: `ext-${rid}` })
      d.base[c.id] = { rid, title: c.fields.title, due: c.fields.due, done: false, priority: c.fields.priority, alarms: JSON.stringify(c.fields.alarms), notes: c.fields.notes, at, ...(c.fields.rules.length ? { rules: ruleKey(c.fields.rules) } : {}) }
    })
  return ops
}

/** 笔记经 Git 对齐一次：先按行三方合，合不上用按段合并，还合不上另存冲突副本 */
function gitSync(w: World, d: Device) {
  let text: string
  const m = merge3(d.synced, d.text, w.origin)
  if (!m.conflict) text = m.text
  else {
    const p = mergeVaultText(PATH, d.synced, d.text, w.origin, 'remote')!
    text = p.text
    if (p.copy !== null) w.copies.push(p.copy)
  }
  w.origin = d.text = d.synced = text
}

/** 两台设备同时同步（照同一个提醒事项的样子算），再各自推拉笔记，来回几轮直到不再变 */
function settle(w: World, devs: Device[], now: number) {
  for (let round = 0; round < 8; round++) {
    const before = JSON.stringify([w.origin, w.items, devs.map((d) => d.text)])
    const snap = w.items.map((x) => ({ ...x }))
    const ops = devs.map((d, i) => syncDevice(d, snap, now + round * 61_000 + i))
    ops.forEach((o, i) => o.forEach((f) => f(w, now + round * 61_000 + i)))
    for (const d of devs) gitSync(w, d)
    for (const d of devs) gitSync(w, d)
    if (JSON.stringify([w.origin, w.items, devs.map((d) => d.text)]) === before) return
  }
}

const START = '# 待办\n\n- [ ] 交水电费 📅 2026-12-30\n'
const setup = (text = START): { w: World; a: Device; b: Device } => ({
  w: { origin: text, items: [], seq: 0, copies: [] },
  a: { name: 'MacBook', text, synced: text, base: {} },
  b: { name: 'iPhone', text, synced: text, base: {} },
})

/** 收敛了：每台设备的笔记和远程一样，那个标题只有一行，提醒事项里只有一条没勾的，没有冲突副本 */
function converged(s: ReturnType<typeof setup>, title: string) {
  expect(s.a.text).toBe(s.w.origin)
  expect(s.b.text).toBe(s.w.origin)
  expect(s.w.origin.split('\n').filter((l) => parseTaskLine(l)?.title === title)).toHaveLength(1)
  expect(s.w.items.filter((r) => !r.completed && r.title === title)).toHaveLength(1)
  expect(s.w.copies).toEqual([])
  const id = parseTaskLine(s.w.origin.split('\n').find((l) => parseTaskLine(l)?.title === title)!)!.id
  expect(s.w.items.find((r) => r.title === title)!.url).toContain(`canvas-today://task/${id}`)
}

const siri = (p: Partial<RemItem> = {}): RemItem => ({ rid: 'siri-1', title: '买牛奶', notes: null, url: null, due: '2026-12-18 18:00', completed: false, completedAt: null, priority: 0, alarms: [{ offset: 0 }], created: T0, modified: T0, external: 'EXT-SIRI-1', ...p })

describe('两台设备共用一份提醒事项：五种情况都收敛到一行一条', () => {
  it('1. Siri 加一条，两台同时收进笔记', () => {
    const s = setup()
    s.w.items = [siri()]
    settle(s.w, [s.a, s.b], T0 + 60_000)
    converged(s, '买牛奶')
  })

  it('2. 提醒先到、笔记后到（一台先认领写好，另一台的笔记晚一轮才拉到）', () => {
    const s = setup()
    s.w.items = [siri()]
    // MacBook 先认领、推上去；iPhone 还没拉笔记，就照提醒事项同步了一次
    const opsA = syncDevice(s.a, s.w.items.map((x) => ({ ...x })), T0 + 60_000)
    opsA.forEach((f) => f(s.w, T0 + 60_000))
    gitSync(s.w, s.a)
    const opsB = syncDevice(s.b, s.w.items.map((x) => ({ ...x })), T0 + 61_000)
    opsB.forEach((f) => f(s.w, T0 + 61_000))
    settle(s.w, [s.a, s.b], T0 + 120_000)
    converged(s, '买牛奶')
  })

  it('3. Agent 写的时候就带编号', () => {
    const text = START + '- [ ] 交作业 📅 2026-12-18 15:00 🔔 准时 🆔 6zawme\n'
    const s = setup(text)
    settle(s.w, [s.a, s.b], T0 + 60_000)
    converged(s, '交作业')
  })

  it('4. 手打的一行带提醒、还没有编号，两台同时给它编号（以前两台各编一个、出两份加一篇冲突副本）', () => {
    const text = START + '- [ ] 交作业 📅 2026-12-18 15:00 🔔 准时\n'
    const s = setup(text)
    // 第一轮两台各自补编号：补的是同一个
    const snap: RemItem[] = []
    syncDevice(s.a, snap, T0 + 1)
    syncDevice(s.b, snap, T0 + 1)
    expect(s.a.text).toBe(s.b.text)
    expect(s.a.text).toMatch(/交作业 📅 2026-12-18 15:00 🔔 准时 🆔 [a-z0-9]{6}\n$/)
    settle(s.w, [s.a, s.b], T0 + 60_000)
    converged(s, '交作业')
  })

  it('5. Siri 加完马上改了名，一台收到旧名字、一台收到新名字（以前留下两条）', () => {
    const s = setup()
    const old = siri({ title: '买奶' })
    const renamed = siri({ title: '买牛奶', modified: T0 + 5_000 })
    s.w.items = [renamed]
    // 同一刻：MacBook 读到的还是旧名字，iPhone 读到新名字
    const opsA = syncDevice(s.a, [old], T0 + 60_000)
    const opsB = syncDevice(s.b, [{ ...renamed }], T0 + 60_000)
    opsA.forEach((f) => f(s.w, T0 + 60_000))
    opsB.forEach((f) => f(s.w, T0 + 60_001))
    gitSync(s.w, s.a)
    gitSync(s.w, s.b)
    gitSync(s.w, s.a)
    // Git 合起来是两行同一个编号（这一步以前就会留下两条）
    expect(s.w.origin.split('\n').filter((l) => l.includes(`🆔 ${claimId(old)}`))).toHaveLength(2)
    settle(s.w, [s.a, s.b], T0 + 120_000)
    converged(s, '买牛奶')
    expect(s.w.origin).not.toContain('买奶 ')
  })
})
