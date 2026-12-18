/**
 * task-4wcw1 同步线的界面：左栏「最近删除」那一页（点「恢复」放回原来那篇的原处）、「导入 N 条新提醒事项…」点开的导入窗口。
 * 最近删除的样子照「已完成」（按天分组的一行行），窗口的样子照「导入提醒事项」（setw impw，一组一块）。
 */
import { Fragment, useEffect, useState } from 'react'
import type { RemUnclaimed, TrashView } from '../shared/api'
import { INBOX_NOTE } from '../shared/brand'
import { dayLabel, mdLabel, whenLabel } from '../shared/when'
import { useActions } from './actions'
import { useData, useLang } from './store'
import { Ic, useT } from './ui'
import { noteLabel } from './views'

const DAYS = 30
const dayMs = 86_400_000

/** 最近删除：几台设备删的合在一起，最近删的在前，按删的那天分组；每行写在哪篇、谁删的、还剩几天，「恢复」放回原处 */
export function TrashPage({ today }: { today: string }) {
  const t = useT()
  const lang = useLang()
  const a = useActions()
  const { snap } = useData()
  const [list, setList] = useState<TrashView[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // 库里变了（恢复了、别的设备删了、撤销了）就重读
  useEffect(() => {
    let live = true
    void window.ct.trashList().then((l) => live && setList(l))
    return () => {
      live = false
    }
  }, [snap.version])
  const restore = async (e: TrashView) => {
    setBusy(e.key)
    try {
      const r = await window.ct.trashRestore(e.key)
      if (!r.ok) return a.say(t('trashRestoreFailed'))
      a.say(t('trashRestored', e.title), t('trashRestoredSub', noteLabel(e.path)), r.undo)
      setList((l) => l?.filter((x) => x.key !== e.key) ?? l)
    } finally {
      setBusy(null)
    }
  }
  // 只写在别处删的（画布今日里删的不写）
  const by = (e: TrashView) =>
    e.by === 'agent' ? t('trashByAgent', e.who ?? 'Agent') : e.by === 'reminders' ? t('trashByReminders') : e.by === 'calendar' ? t('trashByCalendar') : e.by === 'notes' ? t('trashByNotes') : null
  const left = (e: TrashView) => Math.max(1, DAYS - Math.floor((Date.parse(today + 'T00:00:00') - Date.parse(e.at.slice(0, 10) + 'T00:00:00')) / dayMs))
  const groups: { day: string; items: TrashView[] }[] = []
  for (const e of list ?? []) {
    const d = e.at.slice(0, 10)
    const g = groups[groups.length - 1]
    if (g && g.day === d) g.items.push(e)
    else groups.push({ day: d, items: [e] })
  }
  return (
    <>
      <div className="vhead" data-part={t('navTrash')}>
        <h1>{t('navTrash')}</h1>
        <span className="t2">{t('trashSub')}</span>
      </div>
      <div className="mbody" data-part="最近删除">
        {groups.map((g) => (
          <Fragment key={g.day}>
            <div className="grp">
              {Math.abs((Date.parse(today) - Date.parse(g.day)) / dayMs) < 7 ? `${dayLabel(lang, g.day, today)} · ${mdLabel(lang, g.day)}` : mdLabel(lang, g.day)}
              <span className="n">{g.items.length}</span>
            </div>
            {g.items.map((e) => (
              <div className="row trow" key={e.key} data-part="最近删除的一行" data-key={e.key}>
                <span className="tic">
                  <Ic n={e.kind === 'event' ? 'calendar' : 'circle-large'} s={14} />
                </span>
                <span className="rt">{e.title}</span>
                <span className="accs">
                  {e.lines > 1 && <span className="acc">{`+${e.lines - 1}`}</span>}
                  <span className="acc note">
                    <Ic n="file" s={12} />
                    {noteLabel(e.path)}
                  </span>
                  {by(e) && <span className="acc">{by(e)}</span>}
                  <span className="acc" title={t('trashSub')}>
                    {t('trashDaysLeft', left(e))}
                  </span>
                  <button className="btn sm" disabled={busy === e.key} onClick={() => void restore(e)}>
                    {t('trashRestore')}
                  </button>
                </span>
              </div>
            ))}
          </Fragment>
        ))}
        {list && list.length === 0 && (
          <div className="empty">
            <Ic n="trash" s={32} />
            <b>{t('trashEmpty')}</b>
            <p>{t('trashSub')}</p>
          </div>
        )}
      </div>
    </>
  )
}

/** 导入别的列表里新加的：勾选几条（默认全选），「导入」移到同步的列表、写进收件箱；看过没选的以后不再算 */
export function CollectDialog({ onClose, today }: { onClose: () => void; today: string }) {
  const t = useT()
  const lang = useLang()
  const a = useActions()
  const { rem } = useData()
  const [items, setItems] = useState<RemUnclaimed[] | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const list = rem?.list?.title ?? (lang === 'zh' ? '画布今日' : 'Canvas Today')
  useEffect(() => {
    void window.ct.remUnclaimed().then((l) => {
      setItems(l)
      setSel(new Set(l.map((x) => x.rid)))
    })
  }, [])
  const toggle = (rid: string) =>
    setSel((s) => {
      const n = new Set(s)
      if (n.has(rid)) n.delete(rid)
      else n.add(rid)
      return n
    })
  const go = async () => {
    setBusy(true)
    try {
      const r = await window.ct.remCollect([...sel], (items ?? []).map((x) => x.rid))
      onClose()
      if (r.ok && r.n) a.say(t('remCollected', r.n))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="setw impw" role="dialog" aria-label={t('remCollectTitle')} data-part="导入新的提醒事项" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="sh">
          <b>{t('remCollectTitle')}</b>
          <button className="ib" aria-label={t('close')} onClick={onClose} autoFocus>
            <Ic n="close" s={14} />
          </button>
        </div>
        <p className="impsub">{t('remCollectSub', list, INBOX_NOTE.replace(/\.md$/i, '').split('/').join(' › '))}</p>
        <div className="sgroup">
          {items === null ? (
            <div className="srow">
              <div className="sl t3">…</div>
            </div>
          ) : (
            items.map((x) => (
              <div className="srow implist" key={x.rid}>
                <button className="impcheck" role="checkbox" aria-checked={sel.has(x.rid)} onClick={() => toggle(x.rid)}>
                  <span className={`cb${sel.has(x.rid) ? ' on' : ''}`}>{sel.has(x.rid) && <Ic n="check" s={10} />}</span>
                  <span className="impname">{x.title}</span>
                  <span className="impn">
                    <i className="impdot" style={{ '--c': x.color ?? 'var(--acc)' } as React.CSSProperties} aria-hidden />
                    {x.list}
                    {x.due && ` · ${whenLabel(lang, { date: x.due.slice(0, 10), time: x.due.length > 10 ? x.due.slice(11, 16) : null }, today)}`}
                  </span>
                </button>
              </div>
            ))
          )}
        </div>
        <div className="impfoot">
          <button className="btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button className="btn pri" disabled={busy || !sel.size} onClick={() => void go()}>
            {t('remCollectBtn')}
          </button>
        </div>
      </div>
    </>
  )
}
