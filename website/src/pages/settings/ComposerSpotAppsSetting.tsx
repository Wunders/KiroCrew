/**
 * Settings -> Chat -> Composer -> Apps beside send: the order of
 * `dashboard.composer_spot_apps`, which picks the two startup apps that get a box
 * beside the docked composer's send button (`useComposerSpots`).
 *
 * The rows are the apps in the list, then the apps that asked for a box in this tab
 * and are not listed yet, in the order they asked. Moving a row writes the whole
 * order shown, so the first two rows are the two that get a box. Clear empties the
 * list, which hands the boxes out first come, first served again.
 */
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../api/client'
import { saveFailureText } from '../../api/apiError'
import {
  composerSpotCallers,
  composerSpotHolders,
  useComposerSpotsVersion,
} from '../../app-sdk/composerSpots'
import ErrorNotice from '../../components/ErrorNotice'
import { COMPOSER_SPOT_APPS_KEY, readComposerSpotApps } from '../../components/ComposerSpotNotices'
import { SettingsField } from '../../components/settings'
import { Badge, Btn } from '../../components/ui'
import { i18nT } from '../../i18n/t'

function move(order: readonly string[], index: number, by: -1 | 1): string[] {
  const next = [...order]
  const [name] = next.splice(index, 1)
  next.splice(index + by, 0, name)
  return next
}

export function ComposerSpotAppsSetting() {
  const queryClient = useQueryClient()
  const { data } = useQuery({ queryKey: ['kirocrewConfig'], queryFn: () => api.kirocrewConfig() })
  useComposerSpotsVersion()
  const listed = readComposerSpotApps(data)
  const calling = composerSpotCallers()
  const holding = new Set(composerSpotHolders().map(caller => caller.name))
  const order = [...listed, ...calling.map(caller => caller.name).filter(name => !listed.includes(name))]
  const shownName = (name: string) => calling.find(caller => caller.name === name)?.displayName || name
  const save = useMutation({
    mutationFn: (next: string[]) => api.patchConfig(COMPOSER_SPOT_APPS_KEY, next),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['kirocrewConfig'] }),
  })
  const busy = save.isPending || data === undefined
  return (
    <SettingsField
      label={i18nT('pages.settings.chatPanel.apps_beside_send')}
      hint={i18nT('pages.settings.chatPanel.apps_beside_send_desc')}
      configKey={COMPOSER_SPOT_APPS_KEY}
    >
      {order.length === 0 ? (
        <p className="m-0 text-[12px] text-muted">{i18nT('pages.settings.chatPanel.apps_beside_send_empty')}</p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-1 p-0" aria-label={i18nT('pages.settings.chatPanel.apps_beside_send')}>
          {order.map((name, index) => {
            const app = shownName(name)
            const running = calling.some(caller => caller.name === name)
            return (
              <li key={name} className="flex items-center gap-2 text-[13px] text-text" data-testid={`composer-spot-app-${name}`}>
                <span className="min-w-0 flex-1 truncate">{app}</span>
                <Badge variant={holding.has(name) ? 'ok' : 'muted'}>
                  {holding.has(name)
                    ? i18nT('pages.settings.chatPanel.apps_beside_send_shown')
                    : running
                      ? i18nT('pages.settings.chatPanel.apps_beside_send_not_shown')
                      : i18nT('pages.settings.chatPanel.apps_beside_send_not_running')}
                </Badge>
                <Btn
                  onClick={() => save.mutate(move(order, index, -1))}
                  disabled={busy || index === 0}
                  aria-label={i18nT('pages.settings.chatPanel.apps_beside_send_move_up', { app })}
                >
                  <ArrowUp size={12} className="lucide-inline" aria-hidden />
                </Btn>
                <Btn
                  onClick={() => save.mutate(move(order, index, 1))}
                  disabled={busy || index === order.length - 1}
                  aria-label={i18nT('pages.settings.chatPanel.apps_beside_send_move_down', { app })}
                >
                  <ArrowDown size={12} className="lucide-inline" aria-hidden />
                </Btn>
              </li>
            )
          })}
        </ol>
      )}
      {listed.length > 0 && (
        <div>
          <Btn onClick={() => save.mutate([])} disabled={busy}>{i18nT('pages.settings.chatPanel.apps_beside_send_clear')}</Btn>
        </div>
      )}
      {/* No hand-off: the Settings page may hold other unsaved fields. */}
      <ErrorNotice
        message={save.isError ? saveFailureText(save.error, i18nT('pages.settings.chatPanel.apps_beside_send_failed')) : undefined}
        testId="composer-spot-apps-save-error"
      />
    </SettingsField>
  )
}
