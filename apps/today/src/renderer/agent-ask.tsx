/**
 * AI Agent 要删除、一次改超过 10 条时先问用户（task-4wcw1，规格第 8 节，原型 img/ask.jpg）：
 * 照画布今日别的确认框（.askw：440 宽、标题 15/600、说明 13 --t2），中间一块浅底列出每一条和它在哪篇笔记、哪天，
 * 「拒绝」「允许删除」（删除是红色）。主进程 main/agent.ts 发来一条弹一条，点了回给它；120 秒没点由主进程收起，算拒绝。
 * Esc、点外面都算拒绝。没有「不再询问」。
 */
import { useEffect, useState } from 'react'
import type { AgentAsk } from '../shared/api'
import { dayLabel, isoOf, mdLabel } from '../shared/when'
import { nowMs, useLang } from './store'
import { useT } from './ui'

/** 日子：今天、明天、昨天，别的写几月几日（原型「12 月 21 日」，不写星期几） */
const dayOf = (lang: 'zh' | 'en', d: string, today: string) => (Math.abs(Date.parse(d) - Date.parse(today)) <= 86_400_000 ? dayLabel(lang, d, today) : mdLabel(lang, d))

/** 「课程 › ecp › 作业」：笔记路径去掉 .md，文件夹用 › 连 */
const notePath = (p: string) => p.replace(/\.md$/i, '').split('/').join(' › ')

export function AgentAskHost() {
  const [asks, setAsks] = useState<AgentAsk[]>([])
  useEffect(() => {
    void window.ct.agentPending().then((a) => setAsks((cur) => [...cur, ...a.filter((x) => !cur.some((c) => c.id === x.id))]))
    const off1 = window.ct.onAgentAsk((a) => setAsks((cur) => (cur.some((c) => c.id === a.id) ? cur : [...cur, a])))
    const off2 = window.ct.onAgentAskGone((id) => setAsks((cur) => cur.filter((c) => c.id !== id)))
    return () => (off1(), off2())
  }, [])
  const a = asks[0]
  if (!a) return null
  const answer = (yes: boolean) => {
    setAsks((cur) => cur.filter((c) => c.id !== a.id))
    void window.ct.agentAnswer(a.id, yes)
  }
  return <AgentAskDialog key={a.id} a={a} onAnswer={answer} />
}

function AgentAskDialog({ a, onAnswer }: { a: AgentAsk; onAnswer: (yes: boolean) => void }) {
  const t = useT()
  const lang = useLang()
  const del = a.action === 'delete'
  const n = a.items.filter((i) => !i.sub).length || a.items.length
  const title = del ? t('askDel', a.who, n) : t('askChg', a.who, n)
  const today = isoOf(nowMs())
  return (
    <>
      <div className="scrim" onClick={() => onAnswer(false)} />
      <div className="askw agask" role="alertdialog" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && onAnswer(false)}>
        <b>{title}</b>
        <p>{del ? t('askDelSub') : t('askChgSub')}</p>
        <ul className="agask-list" aria-label={title}>
          {a.items.map((it, i) => (
            <li key={i} className={it.sub ? 'sub' : undefined}>
              <span className="agask-t">{it.title}</span>
              <span className="agask-w">
                {it.sub ? `${t('askSub')} · ` : ''}
                {notePath(it.note)}
                {it.date ? ` · ${dayOf(lang, it.date, today)}` : ''}
              </span>
            </li>
          ))}
        </ul>
        <div className="impfoot">
          <button className="btn" onClick={() => onAnswer(false)} autoFocus>
            {t('askDeny')}
          </button>
          <button className={'btn pri' + (del ? ' danger' : '')} onClick={() => onAnswer(true)}>
            {del ? t('askAllowDel') : t('askAllowChg')}
          </button>
        </div>
      </div>
    </>
  )
}
