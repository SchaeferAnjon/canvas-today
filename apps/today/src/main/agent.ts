/**
 * 画布今日给 AI Agent 用的接口（task-4wcw1，规格第 1、2、8、9 节）：听 <设置目录>/today.sock（权限 600，一行一个 JSON，协议同画布笔记的 mcp.sock），
 * 命令 canvas-today 和 MCP 小程序 canvas-notes-mcp 连上来，由这里写文件、同步、先问用户、记撤销和调用记录。
 * 认人、定权限、跑动作、记调用记录在 @cn/agent-access/today-server（命令自己读写时同一段）；这里只交画布今日自己的：库、同步、询问框、提交、状态、日历。
 *
 * 先问用户（删除，一次改超过 10 条）：
 * - 有窗口：窗口里弹询问框（renderer/agent-ask.tsx，原型 img/ask.jpg），「拒绝」「允许删除」。
 * - 没有窗口：发系统通知（上面不放「允许」）；点通知打开窗口和询问框。
 * - 120 秒没点算拒绝，询问框收起。结果只从这里回，命令没有 --yes。
 * 测试模式里通知是记录器（main/remind.ts 的 notifier），globalThis.ctAgentAsks 是问过的，测试照人一样在窗口里点按钮。
 */
import type { CalEvent } from '@cn/calendar'
import { socketPath } from '@cn/agent-access/store'
import { todayHandler, type HostBase } from '@cn/agent-access/today-server'
import type { McpCall } from '@cn/agent-access/types'
import { serveWire } from '@cn/agent-access/wire'
import type { Committer, TaskVault } from '@cn/tasks-vault'
import { AgentError, type Lang, say } from '@cn/tasks-vault/agent/errors'
import type { AskRequest, CalItem, SyncState, SyncValue } from '@cn/tasks-vault/agent/tools'
import { UndoLog } from '@cn/tasks-vault/agent/undo-log'
import type { AgentAsk, CalState, CalSyncState, RemState } from '../shared/api'
import type { OwnerState } from './sync-owner'
import { notifier } from './remind'
import { E2E } from './test-mode'

export interface AgentDeps {
  userData: string
  /** mcp.json、调用记录在哪（画布笔记的设置目录；没装画布笔记时是自己的） */
  access: () => string
  lang: () => Lang
  now: () => Date
  version: string
  device: string
  vault: () => TaskVault | null
  committer: () => Committer | null
  rem: () => RemState | null
  /** 让提醒事项现在同步一次 */
  remSync: () => Promise<void>
  cal: () => CalState | null
  /** 「同步到日历」（main/cal-sync.ts）和让它现在同步一次 */
  calSync: () => CalSyncState | null
  calSyncNow: () => Promise<void>
  /** 由哪台 Mac 同步（库里的 .canvas-tasks/同步.json，main/sync-owner.ts） */
  owner: () => OwnerState | null
  calEvents: (from: string, to: string) => Promise<CalEvent[]>
  /** 主窗口在不在 */
  hasWindow: () => boolean
  /** 打开主窗口（没有就建）：新建的窗口载好后自己来取正在等的询问（pending） */
  showMain: () => void
  /** 发给主窗口 */
  send: (channel: string, ...args: unknown[]) => void
  /** 记了一行调用记录（设置里的调用记录跟着刷新） */
  called: (c: McpCall) => void
}

export const ASK_TIMEOUT_MS = 120_000


/** 「添加到提醒事项」开着（不管由不由本机同步） */
const remOn = (s: RemState | null): boolean => !!s?.available && !!s.connected && !!s.mirror

/** 提醒事项那边现在能不能同步：关着、没授权、在跑 */
function remValue(s: RemState | null): SyncValue | 'go' {
  if (!s || !s.available || !s.connected || !s.mirror) return 'off'
  if (s.auth !== 'full') return 'no_access'
  return s.active ? 'go' : 'off'
}

/** 「同步到日历」现在能不能同步：关着（默认）、没日历权限、在跑；开着但由别的 Mac 同步时 active 是 false，回 go 交给 sync 判 other_device */
function calValue(c: CalState | null, s: CalSyncState | null): SyncValue | 'go' {
  if (!s?.on || !c?.available || s.noICloud) return 'off'
  if (c.auth !== 'full') return 'no_access'
  return 'go'
}

/** 系统日历的日程 → 动作里用的样子（起止到分钟） */
const calItem = (e: CalEvent): CalItem => ({ id: e.id, title: e.title, start: e.allDay ? e.start.slice(0, 10) : e.start.slice(0, 16), end: e.allDay ? e.end.slice(0, 10) : e.end.slice(0, 16), allDay: e.allDay, calendar: e.calendar })

export class AgentLink {
  private server: { close(): Promise<void> } | null = null
  private undo: UndoLog
  private asks = new Map<number, { q: AgentAsk; done: (yes: boolean) => void }>()
  private seq = 0

  constructor(private d: AgentDeps) {
    this.undo = new UndoLog(d.userData)
    if (E2E) (globalThis as unknown as { ctAgentAsks: AgentAsk[] }).ctAgentAsks = []
  }

  /** 开始听 today.sock（一直听；总开关关着时每条都回 ACCESS_OFF，命令那头连之前就先看过） */
  async start(): Promise<string> {
    const path = socketPath(this.d.userData, 'today')
    this.server = await serveWire(
      path,
      todayHandler({
        access: this.d.access,
        lang: this.d.lang,
        host: () => this.host(),
        ask: (q) => this.ask(q),
        called: this.d.called,
      }),
    )
    return path
  }

  async stop(): Promise<void> {
    for (const a of this.asks.values()) a.done(false)
    await this.server?.close()
    this.server = null
  }

  /** 正在等用户点的（窗口刚建好、重新载入时补弹） */
  pending(): AgentAsk[] {
    return [...this.asks.values()].map((a) => a.q)
  }

  /** 窗口里点了「允许」「拒绝」 */
  answer(id: number, yes: boolean): void {
    this.asks.get(id)?.done(yes)
  }

  private host(): HostBase {
    const v = this.d.vault()
    if (!v) throw new AgentError('NEEDS_APP', say(this.d.lang(), '画布今日尚未打开笔记库', 'Canvas Today has no vault open'), say(this.d.lang(), '请用户在画布今日里选好笔记库', 'Ask the user to choose the notes folder in Canvas Today'))
    return {
      vault: v,
      now: this.d.now,
      version: this.d.version,
      device: this.d.device,
      app: { running: true, window: this.d.hasWindow() },
      undo: this.undo,
      sync: (need) => this.sync(need),
      flush: async () => {
        const c = this.d.committer()
        if (!c) return 'pending'
        await c.flush()
        return c.pending() ? 'pending' : 'done'
      },
      status: async () => {
        const r = this.d.rem()
        const rv = remValue(r)
        const cv = calValue(this.d.cal(), this.d.calSync())
        const cs = this.d.calSync()
        const o = this.d.owner()
        const mine = o?.mine ?? true
        return {
          reminders: { state: remOn(r) && !mine ? 'other_device' : rv === 'go' ? 'on' : rv, ...(r?.list ? { list: r.list.title } : {}), ...(rv === 'go' ? { count: r!.mirrored } : {}) },
          calendar: { state: cv !== 'off' && !mine ? 'other_device' : cv === 'go' ? 'on' : cv, ...(cs?.calendar ? { calendar: cs.calendar.title } : {}), ...(cv === 'go' ? { count: cs!.count } : {}) },
          sync_owner: { device: mine ? this.d.device : (o?.device ?? null), is_this_mac: mine },
        }
      },
      calendar: async (from, to) => (await this.d.calEvents(from, to)).map(calItem),
    }
  }

  /** 改完以后同步：提醒事项、日历（main/cal-sync.ts）现在就各同步一次；由别的 Mac 同步时不同步，回 other_device */
  private async sync(need: { reminders: boolean; calendar: boolean }): Promise<SyncState> {
    const mine = this.d.owner()?.mine ?? true
    const once = async (on: boolean, v: SyncValue | 'go', run: () => Promise<void>, failed: () => boolean): Promise<SyncValue> => {
      if (!mine && on) return 'other_device'
      if (v !== 'go') return v
      try {
        await run()
      } catch (e) {
        console.error('Agent 改完以后同步没成', e)
        return 'pending'
      }
      return failed() ? 'pending' : 'done'
    }
    return {
      reminders: need.reminders ? await once(remOn(this.d.rem()), remValue(this.d.rem()), this.d.remSync, () => !!this.d.rem()?.error) : 'not_needed',
      calendar: need.calendar ? await once(calValue(this.d.cal(), this.d.calSync()) !== 'off', calValue(this.d.cal(), this.d.calSync()), this.d.calSyncNow, () => !!this.d.calSync()?.error || !this.d.calSync()?.active) : 'not_needed',
    }
  }

  /** 先问用户：有窗口弹询问框，没窗口发通知、点了再弹；120 秒没点算拒绝 */
  private ask(q: AskRequest): Promise<boolean> {
    const a: AgentAsk = { ...q, id: ++this.seq }
    if (E2E) (globalThis as unknown as { ctAgentAsks: AgentAsk[] }).ctAgentAsks.push(a)
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => done(false), ASK_TIMEOUT_MS)
      const done = (yes: boolean) => {
        if (!this.asks.has(a.id)) return
        clearTimeout(timer)
        this.asks.delete(a.id)
        this.d.send('ct:agentAskGone', a.id)
        resolve(yes)
      }
      this.asks.set(a.id, { q: a, done })
      if (this.d.hasWindow()) return this.d.send('ct:agentAsk', a)
      const lang = this.d.lang()
      const n = q.items.length
      notifier().show(
        {
          title: q.action === 'delete' ? say(lang, `${q.who} 想删除 ${n} 条待办`, `${q.who} wants to delete ${n} to-do${n === 1 ? '' : 's'}`) : say(lang, `${q.who} 想更改 ${n} 条待办`, `${q.who} wants to change ${n} to-dos`),
          body: say(lang, '点按以在画布今日中查看', 'Click to review in Canvas Today'),
          actions: [],
          key: `agent-ask-${a.id}`,
          due: '',
          at: '',
        },
        () => this.asks.has(a.id) && this.d.showMain(),
      )
    })
  }
}
