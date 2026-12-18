/**
 * 系统日历（只读，task-ykkoz，v2 原型「连接系统日历」）：小助手（native/reminders，和提醒事项同一个进程）读某几天的日程，
 * 画在日历的周、月里（颜色用它自己日历的），AI 排空档时避开；拖不动，不写。设置里「显示系统日历的日程」开着才读，
 * 第一次打开时系统问一次（「允许完全访问」）。测试模式里小助手是 --memory 的假日历，不碰用户真的日历。
 * 日历 App 里改了（EKEventStoreChanged）小助手发一行 changed：告诉界面重读。
 * 左栏每个日历能「不在这里显示」（task-ov5bb）：记在和画布笔记共用的 calendars.json（main/cal-hidden.ts），藏起的日历的日程 events() 就不给。
 */
import type { CalEvent } from '@cn/calendar'
import { idFromEvent } from '@cn/tasks'
import type { CalState, CalSyncState, RemAuth } from '../shared/api'
import type { Lang } from '../shared/i18n'
import { tr } from '../shared/i18n'
import type { CalSettings, TodaySettings } from '../shared/settings'
import { HiddenCals, isHidden } from './cal-hidden'
import { HelperError, type RemHelper } from './rem-helper'

interface HelperCal {
  id: string
  title: string
  color: string | null
  source: string
}

interface HelperEvent {
  id: string
  title: string
  calendar: string
  allDay: boolean
  start: string
  end: string
  url?: string | null
  attendees?: boolean
}

export interface CalDeps {
  settings: () => TodaySettings
  save: (p: CalSettings) => void
  lang: () => Lang
  /** 状态变了（设置、左栏、底栏要知道） */
  state: (s: CalState) => void
  /** 日历 App 里改了：界面重读这几天的 */
  changed: () => void
  notice: (n: { msg: string; sub?: string }) => void
  openExternal: (url: string) => Promise<void>
  /** 哪几个日历「不在这里显示」：和画布笔记共用的那份文件（main/cal-hidden.ts） */
  hiddenFile: string
  /** 顺手连提醒事项（左栏那一颗「连接系统日历和提醒事项」）：不另说话，交回连上了几条、哪个列表；没连上是 null */
  connectReminders: () => Promise<{ mirrored: number; list: string } | null>
  /** 「同步到日历」的样子（main/cal-sync.ts） */
  sync: () => CalSyncState
  /** 库里的日程行在这几天的每一次（画在日历里，颜色用「画布今日」日历的） */
  noteEvents: (from: string, to: string, color: string) => CalEvent[]
}

/** 日历没给的颜色：灰 */
const GREY = '#8A949B'

const why = (e: unknown) => (e instanceof HelperError ? e.message : String((e as Error)?.message ?? e))

export class CalendarLink {
  private auth: RemAuth | 'unknown' = 'unknown'
  private asking = false
  private cals: HelperCal[] = []
  private error: string | null = null
  /** 不在这里显示的日历（画布笔记那边藏的也算：同一份文件） */
  readonly hidden: HiddenCals

  constructor(
    private helper: RemHelper,
    private d: CalDeps,
  ) {
    this.hidden = new HiddenCals(d.hiddenFile, () => {
      if (!this.active()) return
      this.emit()
      this.d.changed()
    })
    helper.on('changed', () => {
      if (!this.active()) return
      void this.loadCalendars().then(() => this.d.changed())
    })
  }

  private show() {
    return this.d.settings().calendar.show
  }

  private active() {
    return this.helper.available && this.show() && this.auth === 'full'
  }

  state(): CalState {
    return {
      available: this.helper.available,
      auth: this.auth,
      asking: this.asking,
      show: this.show(),
      active: this.active(),
      calendars: this.active() ? this.cals.map((c) => ({ id: c.id, title: c.title, color: c.color ?? GREY, source: c.source, hidden: isHidden(c, this.hidden.get(), this.cals) })) : [],
      error: this.error,
      sync: this.d.sync(),
    }
  }

  /** 权限给了没有（「同步到日历」要它） */
  allowed(): boolean {
    return this.auth === 'full'
  }

  /** 「同步到日历」打开时还没给过权限：系统问一次，不顺手打开「显示系统日历的日程」 */
  async ask(): Promise<boolean> {
    if (!this.helper.available) return false
    this.asking = true
    this.emit()
    try {
      this.auth = (await this.helper.request<{ auth: RemAuth }>('calRequest', {}, 10 * 60_000)).auth
    } catch (e) {
      this.error = why(e)
    } finally {
      this.asking = false
    }
    if (this.auth !== 'full') this.d.notice({ msg: tr(this.d.lang(), 'calDenied'), sub: tr(this.d.lang(), 'calDeniedSub') })
    else await this.loadCalendars()
    this.emit()
    return this.auth === 'full'
  }

  /** 状态变了（「同步到日历」那边变了也走这里）：同步刚建了（或重建了）「画布今日」日历，日历的列表重读一次 */
  async refreshState() {
    const id = this.d.sync().calendar?.id
    if (id && this.active() && !this.cals.some((c) => c.id === id)) await this.loadCalendars()
    this.emit()
  }

  private emit() {
    this.d.state(this.state())
  }

  private async loadCalendars() {
    try {
      this.cals = (await this.helper.request<{ calendars: HelperCal[] }>('calendars')).calendars
      this.error = null
    } catch (e) {
      this.error = why(e)
    }
  }

  /** 打开软件：开着「显示系统日历的日程」才问一下授权（不弹窗）、读日历的列表；没开过的不为这个起小助手 */
  async refresh(): Promise<CalState> {
    if (!this.helper.available || (!this.show() && !this.d.settings().calendar.sync)) return this.emit(), this.state()
    try {
      this.auth = (await this.helper.request<{ auth: RemAuth }>('calStatus')).auth
    } catch (e) {
      this.error = why(e)
    }
    if (this.active()) await this.loadCalendars()
    this.emit()
    return this.state()
  }

  /** 连接：第一次系统问一次；给了就打开「显示系统日历的日程」。andReminders：提醒事项没连的顺手也连上（系统再问一次） */
  async connect(andReminders = false): Promise<CalState> {
    if (!this.helper.available) return this.state()
    const l = this.d.lang()
    this.asking = true
    this.emit()
    try {
      this.auth = (await this.helper.request<{ auth: RemAuth }>('calRequest', {}, 10 * 60_000)).auth
    } catch (e) {
      this.error = why(e)
    } finally {
      this.asking = false
    }
    if (this.auth !== 'full') {
      this.d.notice({ msg: tr(l, 'calDenied'), sub: tr(l, 'calDeniedSub') })
      this.emit()
      return this.state()
    }
    this.d.save({ show: true })
    await this.loadCalendars()
    this.emit()
    const rem = andReminders ? await this.d.connectReminders() : null
    if (rem) this.d.notice({ msg: tr(l, 'calRemConnected'), sub: tr(l, 'calRemConnectedSub', rem.mirrored, rem.list) })
    else this.d.notice({ msg: tr(l, 'calConnected'), sub: tr(l, 'calConnectedSub', this.cals.length) })
    this.d.changed()
    return this.state()
  }

  /** 设置里的开关：开的时候还没给过权限就去问 */
  async setShow(on: boolean): Promise<CalState> {
    if (on && this.auth !== 'full') return this.connect()
    this.d.save({ show: on })
    if (on) await this.loadCalendars()
    this.emit()
    this.d.changed()
    return this.state()
  }

  /**
   * 藏起 / 显示一个日历（左栏右键「不在这里显示」、点色块）。藏起的：周、月、全天、小月历的点都不画，
   * 「帮我排进空着的时间」也不当它占着时间（看不见的不占；「提醒事项」那个日历本来就和待办重复）
   */
  setHidden(id: string, hide: boolean): CalState {
    const c = this.cals.find((x) => x.id === id)
    if (!c || !this.active()) return this.state()
    this.hidden.set(c, hide, this.cals)
    this.emit()
    this.d.changed()
    return this.state()
  }

  /** 全部显示 */
  showAll(): CalState {
    this.hidden.clear()
    this.emit()
    this.d.changed()
    return this.state()
  }

  /** 窗口回到前面：那份文件被画布笔记改过就跟上（平时看着文件夹，这是兜底） */
  recheck() {
    this.hidden.check()
  }

  /**
   * 这几天（本地日子，都含）的日程，交给 @cn/calendar 画：库里的日程行（不看开关，能改）加上系统日历的（开着、给了权限才有，只读）。
   * 系统日历里我们写出去、带编号的那些跳过（画的是笔记里那一行）；不在这里显示的日历不给
   */
  async events(from: string, to: string): Promise<CalEvent[]> {
    const own = this.d.sync().calendar?.id ?? null
    const ownCal = own ? this.cals.find((c) => c.id === own) : undefined
    const mine = this.d.noteEvents(from, to, ownCal?.color ?? '#0A7EA4')
    if (!this.active()) return mine
    try {
      const { events } = await this.helper.request<{ events: HelperEvent[] }>('events', { from, to })
      const byId = new Map(this.cals.map((c) => [c.id, c]))
      const hidden = this.hidden.get()
      const off = new Set(this.cals.filter((c) => isHidden(c, hidden, this.cals)).map((c) => c.id))
      const sys = events
        .filter((e) => !off.has(e.calendar) && !(idFromEvent(e.url ?? null, null) && !e.attendees))
        .map((e) => {
          const c = byId.get(e.calendar)
          return { id: e.id, title: e.title, calendar: c?.title ?? '', color: c?.color ?? GREY, allDay: e.allDay, start: e.start, end: e.end }
        })
      return [...mine, ...sys]
    } catch (e) {
      this.error = why(e)
      this.emit()
      return mine
    }
  }

  /** 系统设置 › 隐私与安全性 › 日历 */
  openPrivacy() {
    return this.d.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars')
  }
}
