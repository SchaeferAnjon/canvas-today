/**
 * 几台 Mac 打开同一个库时谁来同步提醒事项和日历（task-4wcw1，规格第 12 节「多台设备」）：库里 `.canvas-tasks/同步.json`
 * 写着 {"device": "MacBook", "deviceId": "…", "at": "…"}，跟着 Git 到每台设备。只管 Mac；iPhone、iPad 的画布笔记不看它。
 * - 没有这个文件：第一台开始同步的 Mac 写上自己。
 * - 写的是别的 Mac：这台「由本机同步」是关的，不连接、不请求授权；在这台上打开，就改成由它同步，那台下次拉取后自己停。
 * - device 是 null：有人关掉了，谁都不同步，等有人再打开。
 */
import type { TaskVault } from '@cn/tasks-vault'
import { localStamp } from '@cn/tasks-vault'

export const OWNER_PATH = '.canvas-tasks/同步.json'

export interface Owner {
  device: string | null
  deviceId: string | null
  at: string
}

/** 设置「由本机同步」那一行要知道的 */
export interface OwnerState {
  /** 由本机同步 */
  mine: boolean
  /** 这台叫什么 */
  me: string
  /** 写着由哪台同步（null：谁都不同步，或还没写过） */
  device: string | null
}

export function parseOwner(text: string | null): Owner | null {
  if (text === null) return null
  try {
    const o = JSON.parse(text) as Partial<Owner>
    return { device: typeof o.device === 'string' ? o.device : null, deviceId: typeof o.deviceId === 'string' ? o.deviceId : null, at: typeof o.at === 'string' ? o.at : '' }
  } catch (e) {
    if (e instanceof SyntaxError) return null
    throw e
  }
}

export class SyncOwner {
  private owner: Owner | null = null
  private vault: TaskVault | null = null

  constructor(private me: { device: string; deviceId: string }) {}

  /** 打开了库、拉下来了：重读那个文件；返回由不由本机同步变了没有 */
  async load(v: TaskVault): Promise<boolean> {
    const was = this.vault === v ? this.mine() : null
    this.vault = v
    this.owner = parseOwner((await v.current(OWNER_PATH))?.text ?? null)
    return was !== null && was !== this.mine()
  }

  mine(): boolean {
    return !this.owner || this.owner.deviceId === this.me.deviceId
  }

  state(): OwnerState {
    return { mine: this.mine(), me: this.me.device, device: this.owner?.device ?? null }
  }

  /** 第一次同步时还没有文件：写上本机（让别的 Mac 知道由这台同步） */
  async claimIfFree(): Promise<void> {
    if (!this.owner && this.vault) await this.write(this.me.device, this.me.deviceId)
  }

  /** 设置里打开、关掉「由本机同步」 */
  async set(on: boolean): Promise<OwnerState> {
    if (this.vault) await (on ? this.write(this.me.device, this.me.deviceId) : this.write(null, null))
    return this.state()
  }

  private async write(device: string | null, deviceId: string | null) {
    const v = this.vault!
    const next: Owner = { device, deviceId, at: localStamp(Date.now()) }
    // ui-text-keep：提交说明（Git 历史）
    const msg = device ? `画布今日：提醒事项和日历改由 ${device} 同步` : '画布今日：提醒事项和日历暂停同步'
    await v.change([OWNER_PATH], msg, () => ({ out: new Map([[OWNER_PATH, JSON.stringify(next, null, 2) + '\n']]), result: true }))
    this.owner = next
  }
}
