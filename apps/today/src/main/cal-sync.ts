/**
 * 日程行和系统日历「画布今日」双向同步（task-4wcw1，规格第 12 节「日历」）。规矩在 @cn/tasks cal-sync.ts（planCal），这里管读写：
 * 小助手读那个日历今天前后各一年的日程（重复的一个系列一条）→ 上次记着、这次没读到的先按 eventIdentifier 补查一次（挪到很远的不当删除）
 * → planCal 算两边各改什么 → 写回笔记那一行（同一篇一次提交）、删的那一行进「最近删除」→ 日历那边建、改、删 → 记下这次同步完两边的样子
 * （userData/calendar-sync.json，每个库一份，每台设备各记各的）。
 * 设置里「同步到日历」默认关，打开时说明会新建一个日历；只写 iCloud 账户下的，没有 iCloud 日历就不建。
 * 什么时候同步：库里变了、日历在外面改了（小助手说一声）、每分钟一次、打开开关时。只有「由本机同步」的那台 Mac 同步（main/sync-owner.ts）。
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { addDays, applyEventWriteBacks, CAL_NAMES, type CalBase, calBase, type CalItem, type CalNotice, type EventSource, type EventWriteBack, planCal } from '@cn/tasks'
import { atomicWriteSync } from '@cn/atomic'
import { ReadOnlyError, type TaskVault, trashItems } from '@cn/tasks-vault'
import type { CalSyncState, Notice } from '../shared/api'
import { INBOX_NOTE, noteUrl } from '../shared/brand'
import { type Args, type Key, type Lang, tr } from '../shared/i18n'
import { now as clockNow } from './clock'
import { HelperError, type RemHelper } from './rem-helper'


interface VaultCal {
  base: Record<string, CalBase>
  /** 提示过一次的（deleted:<🆔>、conflict:<🆔>） */
  noticed: string[]
}

interface CalSyncFile {
  v: 1
  /** 写进哪个日历（这台设备上 EventKit 给的编号） */
  calId: string | null
  calTitle: string | null
  vaults: Record<string, VaultCal>
}

export interface CalSyncDeps {
  on: () => boolean
  save: (on: boolean) => void
  /** 有没有日历的完全访问权限（main/calendar.ts 问过的） */
  allowed: () => boolean
  /** 要日历的权限（第一次系统问一次）；给了返回 true */
  ask: () => Promise<boolean>
  /** 由本机同步（main/sync-owner.ts） */
  mine: () => boolean
  lang: () => Lang
  today: () => string
  device: string
  notice: (n: Notice) => void
  state: (s: CalSyncState) => void
  /** 写完日历：界面重读日程 */
  changed: () => void
  /** 日历里不见了隔多久算删了（端到端测试调短；不给是 60 秒） */
  goneAfter?: number
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e))

// ui-text-keep-start：提交说明写进库的 Git 历史
function say(w: EventWriteBack): string {
  switch (w.op) {
    case 'evAssignId':
      return `给日程「${w.title}」加编号（同步到日历）`
    case 'evSet':
      return `在日历里改了「${w.title}」`
    case 'evDetach':
      return `在日历里只改了「${w.title}」${w.date} 那一次`
    case 'evClaim':
      return `从日历加了「${w.title}」`
    case 'trash':
      return `在日历里删掉了「${w.title}」`
  }
}
// ui-text-keep-end

export class CalSync {
  private file: CalSyncFile
  private vault: TaskVault | null = null
  private running: Promise<void> | null = null
  private again = false
  private timer: NodeJS.Timeout | null = null
  private tick: NodeJS.Timeout | null = null
  private error: string | null = null
  private noICloud = false
  private count = 0

  constructor(
    private helper: RemHelper,
    private path: string,
    private d: CalSyncDeps,
  ) {
    this.file = this.load()
    helper.on('changed', () => this.soon(300))
  }

  private load(): CalSyncFile {
    try {
      const f = JSON.parse(readFileSync(this.path, 'utf8')) as CalSyncFile
      if (f && f.v === 1 && f.vaults && typeof f.vaults === 'object') return f
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e
    }
    return { v: 1, calId: null, calTitle: null, vaults: {} }
  }

  private persist() {
    mkdirSync(dirname(this.path), { recursive: true })
    atomicWriteSync(this.path, JSON.stringify(this.file, null, 1))
  }

  private vs(): VaultCal {
    const root = this.vault?.root ?? ''
    return (this.file.vaults[root] ??= { base: {}, noticed: [] })
  }

  private t<K extends Key>(k: K, ...a: Args<K>): string {
    return tr(this.d.lang(), k, ...a)
  }

  private active(): boolean {
    return this.helper.available && this.d.on() && this.d.allowed() && this.d.mine() && !!this.file.calId && !this.noICloud
  }

  state(): CalSyncState {
    return {
      on: this.d.on(),
      active: this.active(),
      calendar: this.file.calId && this.file.calTitle ? { id: this.file.calId, title: this.file.calTitle } : null,
      count: this.active() ? this.count : 0,
      noICloud: this.noICloud,
      error: this.error,
    }
  }

  /** 我们写的那个日历的编号（日历里画笔记里的日程行时用它的颜色、读系统日历时跳过它里面我们写的） */
  calendarId(): string | null {
    return this.file.calId
  }

  private emit() {
    this.d.state(this.state())
  }

  setVault(v: TaskVault) {
    this.vault = v
    if (!this.tick) this.tick = setInterval(() => this.soon(0), 60_000)
    this.count = Object.keys(this.vs().base).length
    if (this.d.on() && this.d.allowed()) void this.start()
    else this.emit()
  }

  stop() {
    if (this.timer) clearTimeout(this.timer)
    if (this.tick) clearInterval(this.tick)
    this.timer = this.tick = null
  }

  /** 找到或建好「画布今日」日历（iCloud 下，两种名字都认），记下编号 */
  private async ensure(): Promise<boolean> {
    const title = this.file.calTitle ?? (this.d.lang() === 'zh' ? CAL_NAMES[0] : CAL_NAMES[1])
    const { calendars } = await this.helper.request<{ calendars: { id: string; title: string; icloud: boolean }[] }>('calendars')
    let hit = calendars.find((c) => c.id === this.file.calId) ?? calendars.find((c) => c.icloud && (CAL_NAMES as readonly string[]).includes(c.title))
    if (!hit) hit = (await this.helper.request<{ calendar: { id: string; title: string; icloud: boolean } | null }>('calEnsure', { title })).calendar ?? undefined
    if (!hit) {
      this.noICloud = true
      return false
    }
    this.noICloud = false
    if (hit.id !== this.file.calId) {
      this.file.calId = hit.id
      this.file.calTitle = hit.title
      this.persist()
    }
    return true
  }

  private async start() {
    if (!this.d.mine()) return this.emit()
    try {
      if (await this.ensure()) await this.sync()
    } catch (e) {
      this.error = why(e)
    }
    this.emit()
  }

  /** 设置里的开关：打开时先要日历权限、建日历、同步一遍；关掉时日历里那些不删（日历是用户的，关掉只是不再同步） */
  async setOn(on: boolean): Promise<CalSyncState> {
    if (on && !this.d.allowed() && !(await this.d.ask())) return this.state()
    this.d.save(on)
    if (!on) {
      this.vs().base = {}
      this.persist()
      this.emit()
      return this.state()
    }
    await this.start()
    if (this.active()) this.d.notice({ msg: this.t('calSyncOn', this.file.calTitle ?? CAL_NAMES[0]), sub: this.t('calSyncOnSub', this.count) })
    else if (this.noICloud) this.d.notice({ msg: this.t('calSyncNoICloud'), sub: this.t('calSyncNoICloudSub') })
    this.emit()
    return this.state()
  }

  soon(ms = 600) {
    if (!this.active()) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.sync()
    }, ms)
  }

  sync(): Promise<void> {
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      do {
        this.again = false
        try {
          await this.syncOnce()
        } catch (e) {
          this.error = why(e)
          console.error('和日历同步没成', e)
        }
      } while (this.again)
    })().finally(() => {
      this.running = null
      this.emit()
      // 有不见了的：到点再看一次（第二次还不在才算删了），不等每分钟那一次
      if (this.vault && Object.values(this.vs().base).some((b) => b?.missing !== undefined)) this.soon((this.d.goneAfter ?? 60_000) + 500)
    })
    return this.running
  }

  private async syncOnce() {
    const v = this.vault
    if (!v || !this.active()) return
    const vs = this.vs()
    const today = this.d.today()
    const from = addDays(today, -366)
    const to = addDays(today, 366)
    let items: CalItem[]
    try {
      items = (await this.helper.request<{ items: CalItem[] }>('calItems', { calendar: this.file.calId, from, to })).items
    } catch (e) {
      if (!(e instanceof HelperError && e.code === 'calendarGone')) throw e
      // 整个日历没了：重建、清掉记录，笔记里的全部放回去（不当成一个个删的）
      this.file.calId = null
      if (!(await this.ensure())) return
      vs.base = {}
      this.persist()
      this.d.notice({ msg: this.t('calSyncGone', this.file.calTitle ?? CAL_NAMES[0]), sub: this.t('calSyncGoneSub'), bg: true })
      items = []
    }
    // 上次记着、这次没读到的：按 eventIdentifier 补查（挪到一年以外的是改期，不是删）
    const have = new Set(items.map((r) => r.eid))
    const lost = [...new Set(Object.values(vs.base).filter((b) => !b.occurrence && !have.has(b.eid)).map((b) => b.eid))]
    if (lost.length) items = items.concat((await this.helper.request<{ items: CalItem[] }>('calGet', { eids: lost })).items.filter((r) => r.calendar === this.file.calId))
    const events: EventSource[] = v.events().filter((e) => !e.readOnly).map((e) => ({ id: e.ev.id, ev: e.ev, path: e.path, line: e.line, modified: e.mtimeMs }))
    const now = Date.now()
    const plan = planCal({ events, items, base: vs.base, now, noteUrl, inbox: INBOX_NOTE, goneAfter: this.d.goneAfter })

    // 1. 写回笔记
    const { failed, undos, assigned } = await this.writeBack(v, plan.writeBack)
    if (assigned) this.again = true

    // 2. 日历那边
    const blocked = new Set(failed)
    let created: Record<string, string> = {}
    const update = [
      ...plan.update.map((u) => ({ eid: u.eid, ...(u.occurrence ? { occurrence: u.occurrence } : {}), span: u.span, fields: u.patch, id: u.id })),
      ...plan.detach.map((x) => ({ eid: x.eid, occurrence: x.date, span: 'this' as const, fields: x.fields, id: x.id })),
    ]
    if (plan.create.length || update.length) {
      try {
        const r = await this.helper.request<{ created: Record<string, string>; missing: string[] }>('calSave', {
          calendar: this.file.calId,
          create: plan.create.map((c) => ({ key: c.id, fields: c.fields })),
          update: update.map(({ id: _id, ...u }) => u),
        })
        created = r.created
        for (const eid of r.missing) for (const u of update) if (u.eid === eid) blocked.add(u.id)
      } catch (e) {
        for (const c of plan.create) blocked.add(c.id)
        for (const u of update) blocked.add(u.id)
        this.error = why(e)
      }
    }
    if (plan.remove.length) {
      try {
        await this.helper.request('calRemove', { items: plan.remove.map((r) => ({ eid: r.eid, ...(r.occurrence ? { occurrence: r.occurrence } : {}), span: r.span })) })
      } catch (e) {
        for (const r of plan.remove) blocked.add(r.id)
        this.error = why(e)
      }
    }

    // 3. 记下
    for (const [id, b] of plan.base) {
      if (blocked.has(id)) continue
      if (b) vs.base[id] = b
      else delete vs.base[id]
    }
    for (const c of plan.create) if (created[c.id]) vs.base[c.id] = calBase(c.fields, created[c.id]!, null, now)
    for (const x of plan.detach) if (!blocked.has(x.id)) vs.base[x.id] = calBase(x.fields, x.eid, null, now, x.date)
    if (!blocked.size) this.error = null
    this.count = Object.keys(vs.base).length
    this.persist()
    for (const n of plan.notices) this.notify(n, undos)
    if (plan.create.length || update.length || plan.remove.length) this.d.changed()
  }

  private notify(n: CalNotice, undos: Map<string, string>) {
    const vs = this.vs()
    if (n.kind === 'massGone') return this.d.notice({ msg: this.t('calSyncMassGone', n.n), sub: this.t('calSyncMassGoneSub'), bg: true })
    const key = `${n.kind}:${n.id}`
    if (vs.noticed.includes(key)) return
    vs.noticed.push(key)
    this.persist()
    if (n.kind === 'deleted') this.d.notice({ msg: this.t('calSyncDeleted', n.title), sub: this.t('trashMovedSub'), undo: undos.get(n.id), bg: true })
    else this.d.notice({ msg: this.t('calSyncConflict', n.title), sub: this.t('calSyncConflictSub'), bg: true })
  }

  /** 写回库里：同一篇的一起改、一次提交；日历里删的每条单独一次进「最近删除」（提示条上的撤销只撤这一条） */
  private async writeBack(v: TaskVault, wbs: EventWriteBack[]): Promise<{ failed: Set<string>; undos: Map<string, string>; assigned: boolean }> {
    const failed = new Set<string>()
    const undos = new Map<string, string>()
    let assigned = false
    const groups = new Map<string, EventWriteBack[]>()
    for (const w of wbs) {
      if (w.op === 'trash') {
        try {
          const raw = v.events().find((e) => e.path === w.path && e.ev.id === w.id)?.raw
          if (!raw) {
            failed.add(w.id)
            continue
          }
          const r = await trashItems(v, [{ path: w.path, line: w.line, raw }], { device: this.d.device, by: 'calendar', now: clockNow() }, '画布今日：' + say(w))
          if (r.undo) undos.set(w.id, r.undo)
          if (r.missing.length) failed.add(w.id)
        } catch (e) {
          failed.add(w.id)
          if (!(e instanceof ReadOnlyError)) console.error('写回库里没成', e)
        }
        continue
      }
      const g = groups.get(w.path)
      if (g) g.push(w)
      else groups.set(w.path, [w])
    }
    for (const [path, list] of groups) {
      const ids = list.map((w) => w.id)
      try {
        const r = await v.change([path], '画布今日：' + list.map(say).join('；'), (now) => {
          const text = now.get(path) ?? (list.every((w) => w.op === 'evClaim') ? `# ${path.replace(/^.*\//, '').replace(/\.md$/i, '')}\n\n` : null)
          if (text === null) {
            ids.forEach((id) => failed.add(id))
            return null
          }
          const out = applyEventWriteBacks(text, list)
          for (const w of out.missing) failed.add(w.id)
          return out.text === text ? null : { out: new Map([[path, out.text]]), result: true }
        })
        if (r?.undo && list.some((w) => w.op === 'evAssignId')) assigned = true
      } catch (e) {
        ids.forEach((id) => failed.add(id))
        if (!(e instanceof ReadOnlyError)) console.error('写回库里没成', e)
      }
    }
    return { failed, undos, assigned }
  }
}
