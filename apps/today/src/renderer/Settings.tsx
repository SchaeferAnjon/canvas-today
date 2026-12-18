/**
 * 设置（2026-11-22 用户：「这里的设置你也改的和canvas note一样的结构. 可以把框架的代码直接拿来用吧我觉得.」）：
 * 用画布笔记设置的框架 @cn/design/settings（居中弹窗，左边分页，右边一页一个头、按组一张细线表、一行左边名字和说明右边 220 一列，
 * 改了马上存、底下提示条一句说会怎样、带「撤回」），只放画布今日自己的设置：
 * 一般（语言、菜单栏、版本和更新）、外观（和画布笔记一样；不跟时界面风格、跟着系统换浅深、窗口背景、主题）、日历和提醒事项、库，
 * 软件家族（task-59o3v，和画布笔记同一个 FamilyPage，family.tsx）。
 */
import { Codicon, type CodiconName } from '@cn/design'
import aurora from '@notes-assets/covers/aurora.jpg'
import cave from '@notes-assets/covers/ice-cave.jpg'
import { MC_LEADS, type McLead } from '../shared/mc'
import { AppearancePage, Group, type LookSkin, PageHead, Row, Sel, SettingsShell, Toggle, useSaid } from '@cn/design/settings'
import { FamilySettings } from './family'
import '@cn/design/settings.css'
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { KeysPage } from './settings-keys'
import { searchSettings, type SettingsItem, type SettingsPageId, PAGE_NAME } from '../shared/settings-index'
import { TABLES } from '../shared/i18n'
import { clashOf, keyDef } from '../shared/keymap'
import { activeSkin, allSkins, panelsGlass, SKINS, skinOf } from '../../../notes/src/shared/appearance'
import { themeInfo } from '../../../notes/src/shared/vscode-theme'
import type { AiSettingsView, JournalInfo, OwnerState, QuickKeyState, RemList } from '../shared/api'
import { comboOf, DEFAULT_QUICK_KEY, QUICK_KEY_SUGGEST, quickKeyOften, quickKeyProblem } from '../shared/quick'
import type { TodayAppearance, TodaySettings } from '../shared/settings'
import { INBOX_NOTE } from '../shared/brand'
import { updateError, updateLine } from '../shared/update'
import { nowMs, refreshAi, reloadState, saveSettings, setLook, useData, useLang } from './store'
import { type AiPick, type ApiId, isApi, pickLabel, SOURCE_LABEL } from '@cn/ai-engines/shared'
import { AiPicker } from '@cn/ai-chat/ai-picker'
import { EngineLogo, useT } from './ui'
import { AccessPage } from '@cn/agent-access/ui'
import { EN as NOTES_EN } from '../../../notes/src/shared/i18n/en'
import { translate } from '../../../notes/src/shared/i18n/core'
import { clockOf, dayLabel, isoOf } from '../shared/when'

export type SettingsPage = SettingsPageId

const SKIN_EN: Record<string, string> = { mint: 'Mint', sky: 'Sky', sakura: 'Sakura', lilac: 'Lilac', stone: 'Stone', pine: 'Pine', petrol: 'Deep lake', cocoa: 'Cocoa', ink: 'Ink', graphite: 'Graphite' }
/** 主题卡悬停那句的英文（中文在 SKINS 里；和画布笔记的英文表一样） */
const SKIN_NOTE_EN: Record<string, string> = {
  mint: 'Pale green layers; a green line on top of the current tab',
  sky: 'Cyan status bar; cards are outlined only',
  sakura: 'Pale pink; current tab filled with color; soft card shadows',
  lilac: 'Pale purple with plum accents',
  stone: 'Dispatch white: no dividers, only shades of background',
  pine: 'Warm dark green with beige text, after Everforest',
  petrol: 'After Solarized; dark cyan status bar; cards outlined only',
  cocoa: 'Warm brown with coral accents, after Monokai Pro',
  ink: 'Near-black blue with orange accents, after Ayu Dark',
  graphite: 'Dispatch black: no dividers, white buttons on black',
}

const PAGES: { id: SettingsPage; icon: CodiconName; name: 'sGeneral' | 'sPlan' | 'sLook' | 'sCalRem' | 'sAi' | 'sAccess' | 'sVault' | 'sFamily' | 'sKeys'; desc: 'sGeneralDesc' | 'sPlanDesc' | 'sLookDesc' | 'sCalRemDesc' | 'sAiDesc' | 'sAccessDesc' | 'sVaultDesc' | 'sFamilyDesc' | 'sKeysDesc' }[] = [
  { id: 'general', icon: 'settings-gear', name: 'sGeneral', desc: 'sGeneralDesc' },
  { id: 'look', icon: 'symbol-color', name: 'sLook', desc: 'sLookDesc' },
  { id: 'calrem', icon: 'calendar', name: 'sCalRem', desc: 'sCalRemDesc' },
  { id: 'ai', icon: 'sparkle', name: 'sAi', desc: 'sAiDesc' },
  // 对外接口（task-4wcw1）：和画布笔记同一页（@cn/agent-access/ui），同一份开关、钥匙、调用记录
  { id: 'access', icon: 'arrow-swap', name: 'sAccess', desc: 'sAccessDesc' },
  { id: 'vault', icon: 'library', name: 'sVault', desc: 'sVaultDesc' },
  { id: 'plan', icon: 'rocket', name: 'sPlan', desc: 'sPlanDesc' },
  { id: 'family', icon: 'multiple-windows', name: 'sFamily', desc: 'sFamilyDesc' },
  // 快捷键（对标清单 U5）：放在最后，同画布笔记「其他」段里快捷键在家族后面
  { id: 'keys', icon: 'record-keys', name: 'sKeys', desc: 'sKeysDesc' },
]

/**
 * onPage：换了页告诉外面（A 里设置是中间一个标签，从弹窗换成标签、退到后面再点回来时开在同一页）；外面给的 page 变了（底栏「日历已连接」）就翻过去
 */
export function SettingsDialog({
  page: first = 'general',
  onClose,
  onImport,
  onGuide,
  asTab,
  onPage,
}: {
  page?: SettingsPage
  onClose: () => void
  onImport: () => void
  /** 打开日历和提醒事项的设置引导 */
  onGuide: () => void
  asTab?: boolean
  onPage?: (p: SettingsPage) => void
}) {
  const t = useT()
  const [page, setPageState] = useState<SettingsPage>(first)
  useEffect(() => setPageState(first), [first])
  const setPage = (p: SettingsPage) => {
    setPageState(p)
    onPage?.(p)
  }
  /** 从软件家族「去库 ›」「去外观 ›」跳过去：翻到那一行、闪一下 */
  const [focus, setFocus] = useState<{ row: string; seq: number } | null>(null)
  const goRow = (row: string) => {
    const to: SettingsPage = row === 'followNotes' ? 'look' : row.startsWith('fam-') ? 'family' : 'vault'
    setPage(to)
    setFocus({ row, seq: Date.now() })
  }
  const cur = PAGES.find((p) => p.id === page)!
  // AI 那一页的图标画正在用的那一家（偏好「AI 图标用引擎标志」，task-587os）
  const aiNow = useData().ai
  const iconOf = (p: (typeof PAGES)[number], s: number) => (p.id === 'ai' ? <EngineLogo id={aiNow?.engine} s={s} /> : <Codicon name={p.icon} size={s} />)
  const text = useMemo(() => ({ title: t('settings'), nav: t('sNav'), close: t('sCloseSet'), closeTip: t('sCloseTip'), saved: (hint: string) => t('sSaved', hint), undo: t('sUndo') }), [t])
  const sections = [{ pages: PAGES.map((p) => ({ id: p.id, name: t(p.name), icon: iconOf(p, 16) })) }]
  const followNotes = useData().state!.settings.followNotes
  const search = useSettingsSearch((it) => {
    // 外观跟着画布笔记时下面那几行不在：翻到「和画布笔记一样」那一行
    const row = it.pg === 'look' && followNotes && it.id !== 'followNotes' ? 'followNotes' : it.id
    setPage(it.pg)
    setFocus({ row, seq: Date.now() })
  })
  return (
    <SettingsShell asTab={asTab} text={text} sections={sections} page={page} onPage={(id) => setPage(id as SettingsPage)} onClose={onClose} focus={focus} navTop={search.box} navBody={search.results}>
      <PageHead icon={iconOf(cur, 18)} title={t(cur.name)} desc={t(cur.desc)} />
      {page === 'general' && <GeneralPage />}
      {page === 'plan' && <PlanPage />}
      {page === 'look' && <LookPage />}
      {page === 'calrem' && <CalRemPage onImport={onImport} onGuide={onGuide} />}
      {page === 'ai' && <AiPage />}
      {page === 'access' && <AccessSettings onGoRow={goRow} />}
      {page === 'vault' && <VaultPage />}
      {page === 'family' && <FamilySettings onGoRow={goRow} />}
      {page === 'keys' && <KeysPage />}
    </SettingsShell>
  )
}

/** 改一项：马上存，底下提示条说一句会怎样，带「撤回」（存回原来的） */
function useChange() {
  const said = useSaid()
  return (patch: Partial<TodaySettings>, back: Partial<TodaySettings>, hint: string) => {
    void saveSettings(patch)
    said.saved(hint, () => void saveSettings(back))
  }
}

function GeneralPage() {
  const t = useT()
  const change = useChange()
  const s = useData().state!.settings
  const flip = (key: 'tray' | 'autoUpdate', label: string) => change({ [key]: !s[key] }, { [key]: s[key] }, !s[key] ? t('sTurnedOn', label) : t('sTurnedOff', label))
  return (
    <>
      <Group title={t('sLang')}>
        {/* 换了语言整个界面马上换，提示条不说（说的话还是换之前那种语言）；下拉同画布笔记「界面语言」那一行 */}
        <Row id="lang" label={t('sLangRow')}>
          <Sel
            label={t('sLangRow')}
            value={s.lang}
            options={[
              ['zh', '简体中文'],
              ['en', 'English'],
            ]}
            onChange={(lang) => void saveSettings({ lang })}
          />
        </Row>
      </Group>
      <Group title={t('sTray')}>
        <Row id="tray" label={t('sTrayRow')} desc={t('sTrayDesc')}>
          <Toggle on={s.tray} label={t('sTrayRow')} onChange={() => flip('tray', t('sTrayRow'))} />
        </Row>
        <QuickKeyRow />
      </Group>
      <Group title={t('sAbout')}>
        <UpdateRow onFlip={() => flip('autoUpdate', t('uAuto'))} />
        {/* 软件家族的名单每天从总站看一次（画布笔记在「隐私和联网」里，画布今日没有那一页，放在这里） */}
        <Row id="familyFetch" label={t('sFamilyFetch')} desc={t('sFamilyFetchDesc')}>
          <Toggle
            on={s.familyFetch}
            label={t('sFamilyFetch')}
            onChange={(v) => change({ familyFetch: v }, { familyFetch: !v }, v ? t('sFamilyFetchOn') : t('sFamilyFetchOff'))}
          />
        </Row>
      </Group>
    </>
  )
}

/** 排一天：打开时先排一天、菜单栏写正在做的那一块、收工写进哪里的日记（库里认出来的几种、Obsidian 日记插件的、「周记」旁边） */
function PlanPage() {
  const t = useT()
  const change = useChange()
  const s = useData().state!.settings
  const p = s.plan
  const [j, setJ] = useState<JournalInfo | null>(null)
  useEffect(() => {
    void window.ct.journal().then(setJ)
  }, [p.journal])
  const flip = (key: 'onOpen' | 'tray', label: string) => change({ plan: { ...p, [key]: !p[key] } }, { plan: p }, !p[key] ? t('sTurnedOn', label) : t('sTurnedOff', label))
  const how = (x: { how: string; count: number }) => (x.how === 'obsidian' ? t('sPlanHowObsidian') : x.how === 'found' ? t('sPlanHowFound', x.count) : x.how === 'chosen' ? t('sPlanHowChosen') : t('sPlanHowDefault'))
  const show = (pattern: string) => pattern.replace('{date}', 'YYYY-MM-DD').replace(/\{YYYY\}/g, 'YYYY').replace(/\{MM\}/g, 'MM').replace(/\{DD\}/g, 'DD')
  return (
    <>
      <Group title={t('sPlan')}>
        <Row id="planOpen" label={t('sPlanOpen')} desc={t('sPlanOpenDesc')}>
          <Toggle on={p.onOpen} label={t('sPlanOpen')} onChange={() => flip('onOpen', t('sPlanOpen'))} />
        </Row>
        <Row id="planTray" label={t('sPlanTray')} desc={t('sPlanTrayDesc')}>
          <Toggle on={p.tray} label={t('sPlanTray')} onChange={() => flip('tray', t('sPlanTray'))} />
        </Row>
        {j && (
          <Row id="planJournal" label={t('sPlanJournal')} desc={t('sPlanJournalDesc', how(j))}>
            <Sel
              label={t('sPlanJournal')}
              value={p.journal ?? ''}
              options={[['', t('sPlanJournalAuto', show(j.auto.pattern))], ...j.options.filter((o) => o !== j.auto.pattern || p.journal === o).map((o) => [o, show(o)] as [string, string])]}
              onChange={(v) => change({ plan: { ...p, journal: v || null } }, { plan: p }, t('sSetTo', t('sPlanJournal'), v ? show(v) : t('sPlanJournalAuto', show(j.auto.pattern))))}
            />
          </Row>
        )}
      </Group>
    </>
  )
}

/**
 * 全局快速加一条的键（画布今日特色第一条线）：点了按一组新的（esc 取消）；系统和两个软件自己用着的不给，常被别的软件占着的先说一声；
 * 注册不上（被别的软件占了）时说出来，给几组没人用的点一下就换（照方案页原型 A5）
 */
function QuickKeyRow() {
  const t = useT()
  const lang = useLang()
  const change = useChange()
  const s = useData().state!.settings
  const [rec, setRec] = useState(false)
  const [warn, setWarn] = useState<string | null>(null)
  const [st, setSt] = useState<QuickKeyState | null>(null)
  useEffect(() => {
    void window.ct.quickState().then(setSt)
    return window.ct.onQuickState(setSt)
  }, [])
  const put = (combo: string) => {
    setRec(false)
    // 软件自己的键照现在谁用着说（设置 › 快捷键里改过的不再算）；撞了就说撞了谁，到快捷键页能对调
    const other = clashOf('quick-add', combo, s)
    const bad = quickKeyProblem(combo, lang, true) ?? (other ? t('kTakenPick', combo, t(keyDef(other).name as 'kSearch')) : null)
    if (bad) return setWarn(bad)
    const who = quickKeyOften(combo, lang)
    setWarn(who ? t('sQuickOften', combo, who) : null)
    if (combo !== s.quickKey) change({ quickKey: combo }, { quickKey: s.quickKey }, t('sQuickSet', combo))
  }
  useEffect(() => {
    if (!rec) return
    const onKey = (e: KeyboardEvent) => {
      // 录键时这个键不交给软件别处（⌘K 不开搜索、esc 不关设置）
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      if (e.key === 'Escape') return setRec(false)
      if (['Meta', 'Shift', 'Alt', 'Control', 'CapsLock'].includes(e.key)) return
      const combo = comboOf(e)
      if (combo) put(combo)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [rec, s.quickKey, lang])
  const taken = !!st && !st.registered && st.key === s.quickKey
  const more = warn ? (
    <div className="sa-kwarn" role="alert">
      <Codicon name="warning" size={12} />
      <span>{warn}</span>
    </div>
  ) : taken ? (
    <div className="sa-kwarn" role="alert">
      <Codicon name="warning" size={12} />
      <span>{t('sQuickTaken', s.quickKey)}</span>
      <span className="sa-ksug">
        {QUICK_KEY_SUGGEST.filter((k) => k !== s.quickKey).map((k) => (
          <button key={k} type="button" className="btn sm" onClick={() => put(k)}>
            {k === DEFAULT_QUICK_KEY ? t('sQuickRec', k) : k}
          </button>
        ))}
      </span>
    </div>
  ) : undefined
  return (
    <Row id="quickKey" label={t('sQuickKey')} desc={t('sQuickKeyDesc')} more={more}>
      <button
        type="button"
        className={'sa-keyb' + (rec ? ' rec' : taken ? ' bad' : '')}
        aria-label={t('sQuickKeyAria')}
        onClick={() => {
          setWarn(null)
          setRec(!rec)
        }}
      >
        {rec ? t('sQuickPress') : s.quickKey}
      </button>
    </Row>
  )
}

function LookPage() {
  const t = useT()
  const change = useChange()
  const said = useSaid()
  const { state, dark } = useData()
  const s = state!.settings
  const look = state!.look
  const own = s.appearance
  const lang = s.lang
  const user = state!.themes
  const all = allSkins(user.map(themeInfo))
  const name = (id: string) => {
    const k = all.find((x) => x.id === id)
    return !k ? id : k.imported || lang === 'zh' ? k.name : (SKIN_EN[k.id] ?? k.name)
  }
  // 自带的十套照界面语言（名字、悬停那句）；导入的用它自己的名字，悬停说从哪个文件导入的
  const skins: LookSkin[] = [
    ...SKINS.map((k) => ({ id: k.id, tab: k.tab, tone: k.tone, name: name(k.id), note: lang === 'zh' ? k.note : SKIN_NOTE_EN[k.id] })),
    ...user.map((th) => ({ id: th.id, tab: th.tab, tone: th.tone, name: th.name, note: t('sImportedFrom', th.source), imported: true })),
  ]
  const active = skinOf(activeSkin(look, dark), all)
  const frameName = (f: 'a' | 'b') => (f === 'a' ? t('frameA') : t('frameB'))
  const bgName = (b: string) => (b === 'cave' ? t('bgCave') : b === 'none' ? t('bgNone') : b === 'wall' ? t('bgWall') : t('bgAurora'))
  const now = own.followSystem ? (dark ? own.night : own.day) : own.skin
  const setLookTo = (next: TodayAppearance, hint: string) => change({ appearance: next }, { appearance: own }, hint)
  const flipFollow = (v: boolean) =>
    // 关掉「跟着系统」时留住现在看到的那套，界面不跳（同画布笔记 setFollowSystem）
    setLookTo(v ? { ...own, followSystem: true } : { ...own, followSystem: false, skin: now }, v ? t('sTurnedOn', t('sFollowSystem')) : t('sTurnedOff', t('sFollowSystem')))
  const errText = (e: unknown) => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  return (
    <>
      <Group title="" label={t('sLookWho')}>
        <Row id="followNotes" label={t('sFollowNotes')} desc={s.followNotes ? `${t('sFollowNotesSub')} · ${t('sNow', name(active.id), frameName(look.frame))}` : t('sFollowNotesSub')}>
          <Toggle on={s.followNotes} label={t('sFollowNotes')} onChange={(v) => change({ followNotes: v }, { followNotes: !v }, v ? t('sTurnedOn', t('sFollowNotes')) : t('sTurnedOff', t('sFollowNotes')))} />
        </Row>
      </Group>
      {/* 不跟画布笔记时：外观整页和画布笔记是同一份（@cn/design/settings AppearancePage），画布今日没有首页、不能从电脑选窗口背景，这两样不出 */}
      {!s.followNotes && (
        <div className="sa-keep">
          <AppearancePage
            text={{
              theme: t('sTheme'),
              themeHint: t('sThemeHint'),
              themeHintSys: t('sThemeHintSys'),
              light: t('sLight'),
              dark: t('sDark'),
              imported: t('sImported'),
              day: t('sDay'),
              night: t('sNight'),
              follow: t('sFollowSystem'),
              dayUse: t('sDayUse'),
              nightUse: t('sNightUse'),
              frame: t('sFrame'),
              frameHint: t('sFrameHint'),
              winBg: t('sWinBg'),
              winBgHintA: t('sWinBgHintA'),
              winBgHintB: t('sWinBgHintB'),
            }}
            skins={skins}
            current={now}
            followSystem={own.followSystem}
            day={own.day}
            night={own.night}
            onPick={(k) => {
              if (now === k.id) return
              const next = own.followSystem ? (k.tone === 'light' ? { ...own, day: k.id } : { ...own, night: k.id }) : { ...own, skin: k.id }
              setLookTo(next, t('sSetTo', t('sTheme'), k.name))
            }}
            onFollow={flipFollow}
            onDay={(day) => setLookTo({ ...own, day }, t('sSetTo', t('sDayUse'), name(day)))}
            onNight={(night) => setLookTo({ ...own, night }, t('sSetTo', t('sNightUse'), name(night)))}
            frame={{
              value: own.frame,
              pv: `url("${aurora}")`,
              a: { name: t('frameAName'), note: t('frameANote') },
              b: { name: t('frameBName'), note: t('frameBNote') },
              onChange: (frame) => setLookTo({ ...own, frame }, t('sSetTo', t('sFrame'), frameName(frame))),
            }}
            winBg={{
              value: own.winBg === 'custom' ? 'aurora' : own.winBg,
              options: [
                { id: 'wall', name: t('bgWall'), bg: 'var(--wall-glow), var(--wall-base)' },
                { id: 'none', name: t('bgNone'), bg: 'var(--title)' },
                { id: 'aurora', name: t('bgAurora'), bg: `url("${aurora}") center/cover` },
                { id: 'cave', name: t('bgCave'), bg: `url("${cave}") center/cover` },
              ],
              onChange: (winBg) => setLookTo({ ...own, winBg }, t('sSetTo', t('sWinBg'), bgName(winBg))),
            }}
            wall={
              own.winBg === 'wall'
                ? {
                    mix: own.wallMix,
                    move: own.wallMove,
                    speed: own.wallSpeed,
                    onMix: (wallMix) => setLookTo({ ...own, wallMix }, t('sSetTo', t('wallMix'), t(wallMix === 'soft' ? 'wallSoft' : wallMix === 'rich' ? 'wallRich' : 'wallNormal'))),
                    onMove: (wallMove) => setLookTo({ ...own, wallMove }, wallMove ? t('sTurnedOn', t('wallMove')) : t('sTurnedOff', t('wallMove'))),
                    onSpeed: (wallSpeed) => setLookTo({ ...own, wallSpeed }, t('sSetTo', t('wallSpeed'), t(wallSpeed === 'slow' ? 'wallSlow' : wallSpeed === 'fast' ? 'wallFast' : 'wallMid'))),
                    text: {
                      move: t('wallMove'),
                      speed: t('wallSpeed'),
                      slow: t('wallSlow'),
                      mid: t('wallMid'),
                      fast: t('wallFast'),
                      mix: t('wallMix'),
                      soft: t('wallSoft'),
                      normal: t('wallNormal'),
                      rich: t('wallRich'),
                      reduced: t('wallReduced'),
                      still: t('wallStill'),
                    },
                  }
                : undefined
            }
            glass={{
              text: {
                label: t('sGlass'),
                solid: t('sGlassSolid'),
                clear: t('sGlassClear'),
                value: (n) => t('sGlassValue', n),
                def: t('sGlassDef'),
                reset: t('sGlassReset'),
                on: t('sGlassOn'),
                off: t('sGlassOff'),
              },
              value: own.glassLevel,
              enabled: panelsGlass(own),
              onChange: (glassLevel) => setLookTo({ ...own, glassLevel }, t('sSetTo', t('sGlass'), t('sGlassValue', glassLevel))),
            }}
            importTheme={{
              label: t('sImportTheme'),
              note: t('sImportThemeNote'),
              run: async () => {
                try {
                  const r = await window.ct.importTheme()
                  if (!r) return
                  setLook(r.state)
                  said.say(r.added.length > 1 ? t('sImportedMany', r.added.length, r.added.map((x) => x.name).join(lang === 'zh' ? '、' : ', ')) : t('sImportedOne', r.added[0]!.name))
                } catch (e) {
                  said.say(t('sImportFail', errText(e)))
                }
              },
              removeLabel: (n) => t('sRemoveTheme', n),
              removeTip: t('sRemoveThemeTip'),
              remove: async (k) => {
                setLook(await window.ct.removeTheme(k.id))
                said.say(t('sRemovedTheme', k.name))
              },
            }}
          />
        </div>
      )}
    </>
  )
}

/** 设置 › 对外接口：页面是画布笔记那一页（@cn/agent-access/ui），字用画布笔记的表翻，日子用画布今日的写法 */
function AccessSettings({ onGoRow }: { onGoRow: (row: string) => void }) {
  const t = useT()
  const lang = useLang()
  const tr = useMemo(() => (key: string, p?: Record<string, string | number>) => translate(lang, NOTES_EN, key, p), [lang])
  const api = useMemo(() => window.cnMcp, [])
  // 调用记录的时间是命令、小程序记的真实时间：和真实的今天比（不用测试拨过的钟）
  const when = (at: number) => `${dayLabel(lang, isoOf(at), isoOf(Date.now()))} ${clockOf(at)}`
  return <AccessPage api={api} t={tr} when={when} clock={clockOf} onGoRow={onGoRow} note={t('sAccessNote')} />
}

function CalRemPage({ onImport, onGuide }: { onImport: () => void; onGuide: () => void }) {
  const t = useT()
  const change = useChange()
  const { state, mc } = useData()
  const all = state!.settings.remindAll
  const lead = state!.settings.mcLead
  const login = state!.settings.openAtLogin
  return (
    <>
      <Group title={t('sSyncGroup')}>
        <OwnerRow />
        <Row id="openAtLogin" label={t('sLogin')} desc={t('sLoginDesc')}>
          <Toggle on={login} label={t('sLogin')} onChange={() => change({ openAtLogin: !login }, { openAtLogin: login }, !login ? t('sTurnedOn', t('sLogin')) : t('sTurnedOff', t('sLogin')))} />
        </Row>
      </Group>
      <Group title={t('sRingGroup')}>
        <Row id="remindAll" label={t('sRemindAll')} desc={t('sRemindAllDesc')}>
          <Toggle on={all} label={t('sRemindAll')} onChange={() => change({ remindAll: !all }, { remindAll: all }, !all ? t('sTurnedOn', t('sRemindAll')) : t('sTurnedOff', t('sRemindAll')))} />
        </Row>
        {/* MeetCaption 联动：装了 MeetCaption、库里有它记的课表才有这一行（main/mc.ts）；下拉里 -1 是不问 */}
        {mc?.installed && (
          <Row id="mcLead" label={t('sMcLead')} desc={t('sMcLeadDesc')}>
            <Sel
              label={t('sMcLead')}
              value={lead ?? -1}
              options={MC_LEADS.map((n) => [n ?? -1, t('mcLeadOpt', n)] as const)}
              onChange={(v) => {
                const next = v === -1 ? null : (v as McLead)
                change({ mcLead: next }, { mcLead: lead }, t('sSetTo', t('sMcLead'), t('mcLeadOpt', next)))
              }}
            />
          </Row>
        )}
      </Group>
      <Group title={t('sCalGroup')}>
        <CalRow />
        <CalSyncRow />
      </Group>
      <Group title={t('sRemGroup')}>
        <RemRows onImport={onImport} onGuide={onGuide} />
      </Group>
    </>
  )
}

/**
 * 设置 › AI（task-587os，设计页第 4 节「画布今日 设置 › AI」，结构照画布笔记设置）：用哪家跟画布笔记「小活」那一行；
 * Key 借用：画布笔记有、画布今日还没有的那一家，按钮「用它」（同意后存一份到画布今日自己的钥匙串项）；已经存过写后 4 位
 */
function AiPage() {
  const t = useT()
  const said = useSaid()
  const [keys, setKeys] = useState<{ id: ApiId; tail: string | null; notes: boolean }[] | null>(null)
  const load = () => void window.ct.aiKeys().then(setKeys)
  useEffect(load, [])
  const shown = (keys ?? []).filter((k) => k.notes || k.tail)
  // 两样各用哪一家（对标清单 U4）：画布今日自己选，或者跟画布笔记 设置 › AI 的同一行（没装画布笔记是默认那家）
  const [v, setV] = useState<AiSettingsView | null>(null)
  useEffect(() => void window.ct.aiSettings().then(setV), [])
  const setOwn = (f: 'chat' | 'quick', name: string, pick: AiPick | null) => {
    const before = v?.[f].own ?? null
    void window.ct.aiSetOwn(f, pick).then((x) => {
      setV(x)
      void refreshAi()
      const now = pick ?? x[f].follow
      const label = pickLabel(now, x.engines.find((e) => e.id === now.engine)?.models ?? [])
      said.saved(t('sSetTo', name, pick ? label : t(x.notes ? 'sAiFollowNotesNow' : 'sAiDefaultNow', label)), () =>
        void window.ct.aiSetOwn(f, before).then((y) => (setV(y), void refreshAi())),
      )
    })
  }
  const picker = (f: 'chat' | 'quick', name: string) => {
    if (!v) return null
    const row = v[f]
    const cur = row.own
    const next = (p: { family?: string; model?: string; effort?: string | null }): AiPick => {
      const base = cur ?? row.follow
      if (p.family !== undefined) return { engine: p.family as AiPick['engine'] }
      if (p.model !== undefined) return { engine: base.engine, ...(p.model ? { model: p.model } : {}), ...(base.effort ? { effort: base.effort } : {}) }
      return { engine: base.engine, ...(base.model ? { model: base.model } : {}), ...(p.effort ? { effort: p.effort } : {}) }
    }
    return (
      <AiPicker
        look="box"
        ids={{ family: `ai-pick-${f}`, model: `ai-pick-${f}-model`, effort: `ai-pick-${f}-effort` }}
        familyMenu={t('sAiWhoMenu', name)}
        familyHead={t('sAiWhoMenu', name)}
        label={name}
        families={v.engines.map((e) => ({ id: e.id, label: e.label, logo: e.id, note: e.ok ? e.where || 'API Key' : isApi(e.id) ? t('sAiNoKey') : t('chatNotInstalled'), off: !e.ok, models: e.models, route: isApi(e.id) ? 'api' : 'cli' }))}
        lead={{ label: t(v.notes ? 'sAiFollowNotes' : 'sAiDefault'), sub: row.followLabel, logo: row.follow.engine }}
        value={cur ? { family: cur.engine, model: cur.model ?? '', ...(cur.effort ? { effort: cur.effort } : {}) } : { family: null }}
        unsetEffort={{ label: t('sAiEffortUnset'), note: t('sAiEffortUnsetNote') }}
        onFamily={(id) => setOwn(f, name, id === null ? null : next({ family: id }))}
        onModel={(m) => setOwn(f, name, next({ model: m }))}
        onEffort={(e) => setOwn(f, name, next({ effort: e }))}
      />
    )
  }
  const descOf = (f: 'chat' | 'quick') => (!v ? '' : v[f].own ? t(f === 'chat' ? 'sAiOwnChat' : 'sAiOwnQuick') : v.notes ? t(f === 'chat' ? 'sAiFollowChatShort' : 'sAiFollowQuickShort') : t(f === 'chat' ? 'sAiNoNotesChat' : 'sAiNoNotes'))
  return (
    <>
    {/* 右边一列放三段（家 · 模型 · 推理强度），和画布笔记「各功能用哪个」一样 300 宽 */}
    <div className="aipk-wide">
    <Group title={t('sAiWho')}>
      <Row id="aiChat" label={t('sAiChatRow')} desc={descOf('chat')}>
        {picker('chat', t('sAiChatRow'))}
      </Row>
      <Row id="aiFollow" label={t('sAiQuickRow')} desc={descOf('quick')}>
        {picker('quick', t('sAiQuickRow'))}
      </Row>
    </Group>
    </div>
    <Group title={t('sAiKeysGroup')}>
      {shown.length === 0 && keys && <Row id="aiKey" label={t('sAiKey', 'API Key')} desc={t('sAiKeyNone')} />}
      {shown.map((k) => (
        <Row key={k.id} id={`aiKey-${k.id}`} label={t('sAiKey', SOURCE_LABEL[k.id])} desc={k.tail ? t('sAiKeyHave', k.tail) : t('sAiKeyDesc')}>
          {k.tail ? (
            <button
              className="sa-btn"
              data-testid={`ai-drop-${k.id}`}
              onClick={() =>
                void window.ct.aiKeyDrop(k.id).then(() => {
                  load()
                  said.say(t('sAiKeyDropped', SOURCE_LABEL[k.id]))
                })
              }
            >
              {t('sAiKeyDrop')}
            </button>
          ) : (
            <button
              className="sa-btn"
              data-testid={`ai-borrow-${k.id}`}
              onClick={() =>
                void window.ct.aiBorrow(k.id).then((r) => {
                  if (r.ok) {
                    load()
                    void refreshAi()
                  } else said.say(t('aiBorrowFail', r.message ?? ''))
                })
              }
            >
              {t('sAiKeyUse')}
            </button>
          )}
        </Row>
      ))}
    </Group>
    </>
  )
}

function VaultPage() {
  const t = useT()
  const v = useData().state!.vault
  return (
    <Group title={t('sVaultNow')}>
      <Row
        id="vault"
        label={v?.name}
        desc={
          <>
            <span className="sa-path mono" title={v?.path}>
              {v?.path}
            </span>
          </>
        }
      >
        <button className="sa-btn" onClick={() => void window.ct.chooseVault().then(() => reloadState())}>
          {t('sVaultChange')}
        </button>
      </Row>
    </Group>
  )
}

/** 说明后面的一步（「断开」「打开系统设置」「现在查一次」）：前面一个 · */
const step = (label: string, run: () => void) => (
  <>
    {' · '}
    <button className="sa-lnk" onClick={run}>
      {label}
    </button>
  </>
)

/**
 * 提醒事项（task-b9y8i）：第一行是镜像开关和现在的样子（没连：「连接提醒事项」；没授权：说清楚、能打开系统设置；没开 iCloud：怎么打开、再试一次；
 * 连着：iCloud「画布今日」里几条、断开），连着时再有「放进哪个列表」「导入提醒事项」两行。动作照「版本和更新」那一行写成说明后面的链接
 */
function RemRows({ onImport, onGuide }: { onImport: () => void; onGuide: () => void }) {
  const t = useT()
  const lang = useLang()
  const { rem: r } = useData()
  const [lists, setLists] = useState<RemList[]>([])
  const [busy, setBusy] = useState(false)
  const ok = !!r && r.connected && r.auth === 'full'
  useEffect(() => {
    if (ok && r!.icloud) void window.ct.remLists().then(setLists)
  }, [ok, r?.icloud, r?.list?.id])
  if (!r) return null
  const own = lang === 'zh' ? '画布今日' : 'Canvas Today'
  const listName = r.list?.title ?? own
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await f()
    } finally {
      setBusy(false)
    }
  }
  const connectBtn = (label: string) => (
    <button className="sa-btn" disabled={busy || r.asking} onClick={() => void run(() => window.ct.remConnect())}>
      {label}
    </button>
  )
  let sub: ReactNode
  let right: ReactNode = null
  if (!r.available) sub = t('remUnavailable')
  else if (r.asking) {
    sub = t('remAsking')
    right = connectBtn(t('remConnect'))
  } else if (r.auth === 'denied' || r.auth === 'restricted') {
    sub = (
      <>
        {t('remDeniedSub')}
        {step(t('remOpenPrivacy'), () => void window.ct.remOpenPrivacy())}
      </>
    )
    right = connectBtn(t('remConnect'))
  } else if (!r.connected) {
    sub = t('remOffSub', listName)
    right = connectBtn(t('remConnect'))
  } else if (r.icloud === false) {
    sub = (
      <>
        {t('remNoICloudSub')}
        {step(t('remHow'), () => void window.ct.remOpenICloud())}
      </>
    )
    right = connectBtn(t('remRetry'))
  } else {
    sub = (
      <>
        {!r.mirror ? t('remPausedSub') : r.error ? t('remErrorSub', r.error) : t('remOnSub', listName, r.mirrored)}
        {step(t('remDisconnect'), () => void run(() => window.ct.remDisconnect()))}
      </>
    )
    right = <Toggle on={r.mirror} label={t('remRow')} onChange={() => !busy && void run(() => window.ct.remSetMirror(!r.mirror))} />
  }
  // 放进哪个列表：iCloud 里能写的列表；我们的「画布今日」还没建时也列出来（选了才建）
  const choices = lists.filter((l) => l.icloud && l.writable).map((l) => l.title)
  if (!choices.includes(listName)) choices.unshift(listName)
  const fresh = !choices.includes(own)
  return (
    <>
      <Row id="rem" label={t('remRow')} desc={<span className={r.error && r.mirror && r.connected ? 'uerr' : undefined}>{sub}</span>}>
        {right}
      </Row>
      {/* 同步的列表定为「画布今日」（规格第 12 节，设计稿 set-new 没有这一行）；以前选过别的列表的才出这一行，能换回来 */}
      {ok && r.icloud && r.mirror && listName !== own && (
        <Row id="remList" label={t('remListRow')} desc={t('remListSub', listName, INBOX_NOTE)}>
          <Sel
            label={t('remListRow')}
            value={listName}
            disabled={busy}
            options={[...choices.map((c) => [c, c] as const), ...(fresh ? [[own, t('remListNew', own)] as const] : [])]}
            onChange={(v) => void run(() => window.ct.remSetList(v))}
          />
        </Row>
      )}
      <Row id="calGuide" label={t('guideRow')} desc={t('guideRowSub')}>
        <button className="sa-btn" onClick={onGuide}>
          {t('guideRowBtn')}
        </button>
      </Row>
      {ok && (
        <Row id="remImport" label={t('remImportRow')} desc={t('remImportSub')}>
          <button className="sa-btn" onClick={onImport}>
            {t('remImportBtn')}
          </button>
        </Row>
      )}
    </>
  )
}

/** 版本和更新：一行。左边「自动检查更新」，说明是版本、检查更新的状态和能点的那一步（现在查一次 / 再查一次 / 重启更新、看看改了什么），右边是开关 */
function UpdateRow({ onFlip }: { onFlip: () => void }) {
  const t = useT()
  const lang = useLang()
  const { state, update: st } = useData()
  const [checking, setChecking] = useState(false)
  const s = state!.settings
  const err = st?.phase === 'error' ? updateError(st.error, st.version, lang) : null
  const check = async () => {
    setChecking(true)
    try {
      await window.ct.checkUpdate()
    } finally {
      setChecking(false)
    }
  }
  const canCheck = !checking && (st?.phase === 'idle' || st?.phase === 'latest' || st?.phase === 'error')
  const dev = st?.phase === 'off'
  return (
    <Row
      id="update"
      dim={dev}
      label={t('uAuto')}
      desc={
        <>
          <span className={err && !err.soft ? 'uerr' : undefined} data-testid="update-line">
            {t('sVersion', state!.version)}
            {st && ` · ${updateLine(st, s.autoUpdate, lang, nowMs())}`}
            {canCheck && step(err ? t('uRetry') : t('uCheckNow'), () => void check())}
            {st?.phase === 'ready' && step(t('uInstall'), () => void window.ct.installUpdate())}
            {st?.phase === 'ready' && step(t('uWhatsNew'), () => void window.ct.openRelease())}
          </span>
          {st?.phase === 'downloading' && (
            <i className="ubar" aria-hidden>
              <i style={{ width: `${st.percent}%` }} />
            </i>
          )}
        </>
      }
    >
      <Toggle on={s.autoUpdate && !dev} label={t('uAuto')} disabled={dev} onChange={onFlip} />
    </Row>
  )
}

/**
 * 由本机同步（task-4wcw1）：库里 .canvas-tasks/同步.json 写着由哪台 Mac 同步提醒事项和日历；
 * 开着写「本机：MacBook」，别的 Mac 在同步时写「由 X 同步」，打开就改由本机同步
 */
function OwnerRow() {
  const t = useT()
  const [o, setO] = useState<OwnerState | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void window.ct.ownerState().then(setO)
    return window.ct.onOwner(setO)
  }, [])
  if (!o) return null
  const flip = async () => {
    if (busy) return
    setBusy(true)
    try {
      setO(await window.ct.setOwner(!o.mine))
    } finally {
      setBusy(false)
    }
  }
  const sub = o.mine ? t('ownerOnSub', o.me) : o.device ? t('ownerOtherSub', o.device) : t('ownerOffSub')
  return (
    <Row id="owner" label={t('ownerRow')} desc={sub}>
      <Toggle on={o.mine} label={t('ownerRow')} onChange={() => void flip()} />
    </Row>
  )
}

/** 同步到日历（task-4wcw1）：默认关；打开时说明会在 iCloud 里新建「画布今日」日历，第一次要日历权限 */
function CalSyncRow() {
  const t = useT()
  const { cal: c } = useData()
  const [busy, setBusy] = useState(false)
  if (!c || !c.available) return null
  const s = c.sync
  const flip = async () => {
    if (busy) return
    setBusy(true)
    try {
      await window.ct.calSync(!s.on)
    } finally {
      setBusy(false)
    }
  }
  const sub = !s.on
    ? t('calSyncOffSub')
    : s.noICloud
      ? t('calSyncNoICloudRowSub')
      : s.error
        ? <span className="uerr">{s.error}</span>
        : s.active && s.calendar
          ? t('calSyncOnRowSub', s.calendar.title, s.count)
          : t('calSyncOffSub')
  return (
    <Row id="calSync" label={t('calSyncRow')} desc={sub}>
      <Toggle on={s.on} label={t('calSyncRow')} onChange={() => void flip()} />
    </Row>
  )
}

/** 日历（task-ykkoz）：「显示系统日历的日程」开关和现在的样子；第一次打开时系统问一次，没给就说清楚、能打开系统设置 */
function CalRow() {
  const t = useT()
  const { cal: c } = useData()
  const [busy, setBusy] = useState(false)
  if (!c) return null
  const flip = async () => {
    if (busy) return
    setBusy(true)
    try {
      await window.ct.calShow(!c.show || c.auth !== 'full')
    } finally {
      setBusy(false)
    }
  }
  let sub: ReactNode
  if (!c.available) sub = t('calUnavailable')
  else if (c.asking) sub = t('calAsking')
  else if (c.auth === 'denied' || c.auth === 'restricted')
    sub = (
      <>
        {t('calDeniedRowSub')}
        {step(t('remOpenPrivacy'), () => void window.ct.calOpenPrivacy())}
      </>
    )
  // 同步到日历开着：「画布今日」那个日历两边同步，数的是其他只读的（设计稿 set-new）
  else sub = !c.active ? t('calOffSub') : c.sync.active ? t('calOnSubSync', c.calendars.filter((x) => !x.hidden && x.id !== c.sync.calendar?.id).length) : t('calOnSub', c.calendars.filter((x) => !x.hidden).length)
  return (
    <Row id="cal" label={t('calRow')} desc={sub}>
      <Toggle on={c.active} label={t('calRow')} onChange={() => c.available && void flip()} />
    </Row>
  )
}

/**
 * 设置侧栏顶上的搜索（对标清单 U6，照画布笔记 Settings.tsx）：打字时侧栏换成搜到的几项（名字、「页 › 组」），回车去第一项；
 * esc 先清空，再按一次才关设置。名字、说明中英文两种都认（shared/settings-index.ts）
 */
function useSettingsSearch(go: (it: SettingsItem) => void) {
  const t = useT()
  const lang = useLang()
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const hits = useMemo(() => searchSettings(q), [q])
  const box = (
    <label className="sa-srch">
      <Codicon name="search" size={14} />
      <input
        ref={input}
        value={q}
        placeholder={t('sSearchPh')}
        aria-label={t('sSearchAria')}
        onChange={(e) => setQ(e.currentTarget.value)}
        onKeyDown={(e) => {
          // 输入法组字时的回车是选字，不算
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && hits[0]) {
            e.preventDefault()
            go(hits[0])
          }
          if (e.key === 'Escape' && q) {
            e.preventDefault()
            e.stopPropagation()
            e.nativeEvent.stopImmediatePropagation()
            setQ('')
          }
        }}
      />
      {q && (
        <button type="button" className="clr" aria-label={t('sSearchClear')} onClick={() => (setQ(''), input.current?.focus())}>
          <Codicon name="close" size={14} />
        </button>
      )}
    </label>
  )
  const results = q.trim() ? (
    <div className="sa-res" role="list" aria-label={t('sHitsAria')}>
      {hits.length ? (
        <>
          <div className="sa-rhead">{t('sHits', hits.length)}</div>
          {hits.slice(0, 30).map((it, i) => (
            <button key={it.id} type="button" role="listitem" className={'sa-rrow' + (i === 0 ? ' sel' : '')} data-go={it.id} onClick={() => go(it)}>
              <b>
                <Mark text={t(it.label as 'sKeys')} q={q} />
              </b>
              <small>{t('sHitPath', t(PAGE_NAME[it.pg] as 'sKeys'), it.grp ? t(it.grp as 'sKeys') : '')}</small>
            </button>
          ))}
        </>
      ) : (
        <div className="sa-rempty">
          {t('sNoHit', q.trim())}
          <br />
          {t('sTry')}{' '}
          {TABLES[lang].sTryWords.map((w, i) => (
            <Fragment key={w}>
              {i > 0 && (lang === 'zh' ? '、' : ', ')}
              <button type="button" className="sa-lnk" onClick={() => setQ(w)}>
                {w}
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  ) : undefined
  return { box, results }
}

/** 搜到的字染色（同画布笔记设置的 Mark） */
function Mark({ text, q }: { text: string; q: string }) {
  const k = q.trim().toLowerCase()
  const i = k ? text.toLowerCase().indexOf(k) : -1
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="sa-mark">{text.slice(i, i + k.length)}</mark>
      {text.slice(i + k.length)}
    </>
  )
}
