/** 小零件：图标、勾选框、一句话的提示条 */
import { useEffect } from 'react'
import { Codicon, codiconEl, type CodiconName } from '@cn/design'
import { Toast as SharedToast } from '@cn/design/toast'
import { setAiChatHost, uiNow } from '@cn/ai-chat/context'
import claude from '@ai-chat-assets/engine-logos/claude.svg?raw'
import codex from '@ai-chat-assets/engine-logos/codex.svg?raw'
import deepseek from '@ai-chat-assets/engine-logos/deepseek.svg?raw'
import openrouter from '@ai-chat-assets/engine-logos/openrouter.svg?raw'
import gemini from '@ai-chat-assets/engine-logos/gemini.png'
import type { TaskView } from '../shared/api'
import { type Args, type Key, tr } from '../shared/i18n'
import { useLang } from './store'
import { familyIcon } from '@cn/family/icons'
import { linkOn } from '@cn/family'
import { useFamily } from '../../../notes/src/renderer/family-store'

// 共用的回答下面那排、撤回按钮（@cn/ai-chat）按名字画图标：画布今日用同一套 Codicons，字由调用的地方交进去
setAiChatHost({
  ...uiNow(),
  icon: (name, o = {}) => <Codicon name={name as CodiconName} {...(o.size ? { size: o.size } : {})} {...(o.className ? { className: o.className } : {})} />,
  iconEl: (name, size) => codiconEl(name as CodiconName, size),
})

export function Ic({ n, s = 16 }: { n: CodiconName; s?: number }) {
  return <Codicon name={n} size={s} />
}

/**
 * 「打开笔记」这几颗按钮的图标（task-a7qv9，偏好「去画布笔记用彩色图标」）：跳进画布笔记时是画布笔记的彩色 App 图标（@cn/family/icons，家族共用一份），
 * 设置 › 软件家族关了「用画布笔记打开」、没装画布笔记时照旧 go-to-file（用系统默认的 .md 应用打开）
 */
export function OpenNoteIc({ s = 16 }: { s?: number }) {
  const fam = useFamily()
  const cn = !fam || (!!fam.installed['canvas-notes'] && linkOn(fam.list, fam.links, 'cn-open'))
  return cn ? <img className="app-ic" src={familyIcon('canvas-notes', s)} width={s} height={s} alt="" draggable={false} /> : <Ic n="go-to-file" s={s} />
}

/** 画布笔记的 Claude 标志（引擎用各家自己的标志） */
export function ClaudeLogo({ s = 18 }: { s?: number }) {
  return <span className="ci claude" style={{ width: s, height: s, display: 'inline-grid' }} dangerouslySetInnerHTML={{ __html: claude.replace('<svg', `<svg width="${s}" height="${s}"`) }} />
}

/** 用的是哪一家 AI 就画哪一家的标志（偏好「AI 图标用引擎标志」，同画布笔记 engine-logo.tsx）；OpenCode 没有标志，用终端图标 */
export function EngineLogo({ id, s = 14 }: { id: string | undefined; s?: number }) {
  // Claude API 画 Claude 的，OpenAI API 画 OpenAI 的（和 Codex 同一个）；本机模型画芯片（task-587os）
  const svg = id === 'openai' ? codex : id === 'deepseek' ? deepseek : id === 'openrouter' ? openrouter : null
  if (svg) return <span className="ci eng" data-engine={id} style={{ width: s, height: s, display: 'inline-grid' }} dangerouslySetInnerHTML={{ __html: svg.replace('<svg', `<svg width="${s}" height="${s}"`) }} />
  if (id === 'ollama' || id === 'lmstudio') return <Ic n="chip" s={s} />
  if (id === 'codex') return <span className="ci eng" style={{ width: s, height: s, display: 'inline-grid' }} dangerouslySetInnerHTML={{ __html: codex.replace('<svg', `<svg width="${s}" height="${s}"`) }} />
  if (id === 'gemini') return <img className="ci eng" src={gemini} width={s} height={s} alt="" />
  if (id === 'opencode') return <Ic n="terminal" s={s} />
  return <ClaudeLogo s={s} />
}

/** 组件里取一句界面上的字：t('today')、t('lineN', 11) */
export function useT() {
  const lang = useLang()
  return <K extends Key>(k: K, ...a: Args<K>) => tr(lang, k, ...a)
}

/** 勾选框（原型 .cb）：高优先级的没勾时是黄框；[/] 进行中填一半，[-] 取消了画一道横线（点了改回没做完） */
export function Check({ t, size = 12, onToggle }: { t: Pick<TaskView, 'done' | 'prio' | 'title'> & Partial<Pick<TaskView, 'doing' | 'cancelled'>>; size?: number; onToggle: () => void }) {
  const lang = useLang()
  const open = !t.done && !t.cancelled
  return (
    <button
      className={`cb${t.done ? ' on' : ''}${t.doing && open ? ' half' : ''}${t.cancelled ? ' off' : ''}${t.prio === 3 && open ? ' hi' : ''}`}
      aria-label={t.done ? tr(lang, 'untickAria', t.title) : t.cancelled ? tr(lang, 'uncancelAria', t.title) : t.doing ? tr(lang, 'doingAria', t.title) : tr(lang, 'tickAria', t.title)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      {t.done && <Ic n="check" s={size} />}
      {t.cancelled && <Ic n="dash" s={size} />}
    </button>
  )
}

export interface ToastData {
  msg: string
  sub?: string
  undo?: string
  k: number
}

/**
 * 提示（2026-12-10 偏好「提示弹在左栏底部」，task-ga8e5）：和画布笔记、ParaRead、画布订阅同一份（@cn/design/toast），
 * 弹在左栏最下面、往上叠；左栏收起或这一页没有左栏时贴左图标栏右边、底栏上面（DESIGN.md「组件 › 弹出提示」）。
 * 计时还是 App.tsx 的 toaster 管（5.2 秒，鼠标停在上面不计时，同步那边的话排队）
 */
export function Toast({ toast, onUndo, onHover }: { toast: ToastData | null; onUndo: (id: string) => void; onHover: (on: boolean) => void }) {
  const lang = useLang()
  useEffect(() => () => onHover(false), [onHover])
  if (!toast) return null
  return (
    <SharedToast
      slot="today"
      testId="toast"
      className="toast"
      tone="ok"
      text={toast.msg}
      sub={toast.sub}
      nonce={toast.k}
      ms={0}
      onHover={onHover}
      // 撤销：和画布笔记同一颗（无边框、discard 图标）
      actions={toast.undo ? [{ label: tr(lang, 'undo'), icon: 'discard', attrs: { 'data-act': 'undo' }, run: () => onUndo(toast.undo!) }] : []}
    />
  )
}
