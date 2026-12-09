/**
 * The host's side of the composer spot cap (`useComposerSpots`): the owner's
 * `dashboard.composer_spot_apps`, read into this tab's allocation, and the two places
 * the host says an app was left out — the app's page in Apps (`useComposerSpotDropped`)
 * and one notice per app per tab (`ComposerSpotDroppedNotices`).
 *
 * The notice is for a drop the owner did not choose: none shows while both boxes go to
 * apps the owner's list names, since every app left out then is one the list placed
 * after them or left off. It is shown once for an app at a version under one setting
 * value: the tab remembers it in `sessionStorage`, so a reload does not repeat it, and
 * a changed setting or an updated app shows it again.
 */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { api } from '../api/client'
import {
  MAX_COMPOSER_SPOTS,
  composerSpotHolders,
  composerSpotPreference,
  composerSpotPreferenceRead,
  droppedComposerSpotCallers,
  setPreferredComposerSpotApps,
  useComposerSpotsVersion,
  type ComposerSpotCaller,
} from '../app-sdk/composerSpots'
import { i18nT } from '../i18n/t'
import { SettingsLink } from './SettingsLink'
import { Btn } from './ui'

export const COMPOSER_SPOT_APPS_KEY = 'dashboard.composer_spot_apps'

/** Settings -> Chat -> Composer -> Apps beside send. */
export const COMPOSER_SPOT_SETTING = { tab: 'chat', sub: 'composer', highlight: `key:${COMPOSER_SPOT_APPS_KEY}` } as const

const SEEN_KEY = 'kirocrew.composerSpot.droppedNoticesSeen'

/** The setting's app names from a `['kirocrewConfig']` body, in order. */
export function readComposerSpotApps(body: unknown): string[] {
  const raw = (body as { dashboard?: { composer_spot_apps?: unknown } } | undefined)?.dashboard?.composer_spot_apps
  return Array.isArray(raw) ? raw.filter((name): name is string => typeof name === 'string') : []
}

/** Keeps this tab's allocation on the owner's list. Renders nothing. */
export function ComposerSpotPreferenceSync() {
  const { data } = useQuery({
    queryKey: ['kirocrewConfig'],
    queryFn: () => typeof api?.kirocrewConfig === 'function' ? api.kirocrewConfig() : Promise.resolve({}),
  })
  const read = data !== undefined
  const listed = readComposerSpotApps(data).join('\n')
  useEffect(() => {
    if (read) setPreferredComposerSpotApps(listed ? listed.split('\n') : [])
  }, [read, listed])
  return null
}

/** Whether the cap left this app without a box in this tab. */
export function useComposerSpotDropped(name: string): boolean {
  useComposerSpotsVersion()
  return composerSpotPreferenceRead() && droppedComposerSpotCallers().some(caller => caller.name === name)
}

/** Whether both boxes are held by apps the owner's list names. */
function ownerListFillsBoxes(listed: readonly string[]): boolean {
  const holding = composerSpotHolders()
  return holding.length >= MAX_COMPOSER_SPOTS && holding.every(caller => listed.includes(caller.name))
}

function noticeKey(caller: ComposerSpotCaller, listed: readonly string[]): string {
  return `${caller.name}@${caller.version}#${listed.join(',')}`
}

function readSeen(): Set<string> {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]')
    return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeSeen(seen: Set<string>): void {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen]))
  } catch {
    // Storage refused: the notice may show again after a reload, nothing worse.
  }
}

/** The dropped apps whose notice this tab has not shown yet, plus their dismissal. */
export function useComposerSpotDroppedNotices(): { shown: readonly ComposerSpotCaller[]; dismiss: (name: string) => void } {
  const current = useComposerSpotsVersion()
  const [shown, setShown] = useState<readonly ComposerSpotCaller[]>([])
  useEffect(() => {
    if (!composerSpotPreferenceRead()) return
    const listed = composerSpotPreference()
    if (ownerListFillsBoxes(listed)) {
      setShown(previous => (previous.length ? [] : previous))
      return
    }
    const seen = readSeen()
    const fresh = droppedComposerSpotCallers().filter(caller => !seen.has(noticeKey(caller, listed)))
    if (!fresh.length) return
    for (const caller of fresh) seen.add(noticeKey(caller, listed))
    writeSeen(seen)
    setShown(previous => [...previous.filter(p => !fresh.some(f => f.name === p.name)), ...fresh])
  }, [current])
  const dropped = droppedComposerSpotCallers()
  const ownerChose = composerSpotPreferenceRead() && ownerListFillsBoxes(composerSpotPreference())
  return {
    shown: ownerChose ? [] : shown.filter(caller => dropped.some(d => d.name === caller.name)),
    dismiss: name => setShown(previous => previous.filter(caller => caller.name !== name)),
  }
}

export function ComposerSpotDroppedNotice({ app, onDismiss }: { app: ComposerSpotCaller; onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-md border border-border bg-bg-elevated p-2 text-[13px] text-text"
      data-testid={`composer-spot-dropped-${app.name}`}
    >
      <p className="m-0 min-w-0 flex-1">
        {i18nT('components.startupModules.composer_spot_dropped', { name: app.displayName })}{' '}
        <SettingsLink {...COMPOSER_SPOT_SETTING} onPlainClick={onDismiss}>{i18nT('components.startupModules.composer_spot_setting')}</SettingsLink>
      </p>
      <Btn onClick={onDismiss} aria-label={i18nT('components.startupModules.composer_spot_dismiss', { name: app.displayName })}>
        <X size={12} className="lucide-inline" aria-hidden />
      </Btn>
    </div>
  )
}
