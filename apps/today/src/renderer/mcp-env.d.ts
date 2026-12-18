import type { CnMcpApi } from '@cn/agent-access/types'

declare global {
  interface Window {
    /** 设置 › 对外接口（@cn/agent-access/settings，和画布笔记同一套） */
    cnMcp: CnMcpApi
  }
}
