/**
 * The host's side of `useComposerSpots` around `StartupModules`: each admitted startup
 * component is a caller, a disabled app's box goes with its component, and an app the
 * cap leaves out is told so on its page in Apps and, unless the owner's list gave both
 * boxes to other apps, in one notice per tab.
 *
 * Seams: the installed-app list (`useInstalledAppsWhen`), the bundle import (each
 * startup bundle is a probe that portals a button into its box), the owner's list
 * (`api.kirocrewConfig` / `api.patchConfig`) and the app list `AppDetailStartup` reads
 * (`api.listApps`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { renderWithProviders } from './helpers'
import type { InstalledApp } from '../components/appstore/types'

vi.mock('../app-sdk', () => ({
  AppApiProvider: (props: { children: ReactNode }) => <>{props.children}</>,
}))

const state = vi.hoisted(() => ({
  apps: [] as Partial<InstalledApp>[],
  listed: [] as string[],
}))

vi.mock('../hooks/panelTabRegistry', () => ({
  useInstalledAppsWhen: () => ({ apps: state.apps, loadError: null, retry: vi.fn() }),
}))
vi.mock('../lib/safeReload', () => ({ isSafeReload: () => false }))
vi.mock('../lib/embedded', () => ({ isEmbeddedPane: () => false }))
vi.mock('../api/client', () => ({
  api: {
    kirocrewConfig: () => Promise.resolve({ dashboard: { composer_spot_apps: state.listed } }),
    patchConfig: (_path: string, value: string[]) => {
      state.listed = value
      return Promise.resolve({ ok: true })
    },
    listApps: () => Promise.resolve(state.apps),
  },
}))
vi.mock('../components/appBundleImport', () => ({
  importAppBundle: async (path: string) => {
    const name = path.split('/')[2]
    const { useComposerSpots } = await import('../app-sdk/composerSpots')
    function Startup() {
      const spots = useComposerSpots()
      return <>{spots.map(spot => spot.box && createPortal(<button type="button">{`${name} control`}</button>, spot.box))}</>
    }
    return { default: Startup }
  },
}))

import StartupModules from '../components/StartupModules'
import AppComposerSpots from '../components/chat-input/AppComposerSpots'
import AppDetailStartup from '../pages/AppDetailStartup'
import { ComposerSpotAppsSetting } from '../pages/settings/ComposerSpotAppsSetting'

function app(name: string, extra: Partial<InstalledApp> = {}): Partial<InstalledApp> {
  return {
    name,
    version: '1.0.0',
    enabled: true,
    manifest: { ui: { entry: 'page.mjs' } },
    startup: { entry: 'startup.mjs', state: 'admitted', reason: '' },
    ...extra,
  } as Partial<InstalledApp>
}

function Page({ children }: { children?: ReactNode }) {
  return (
    <>
      <StartupModules />
      <AppComposerSpots sessionKey="chat-1" empty canSend />
      {children}
    </>
  )
}

// AppHost's lazy import of each startup bundle.
const STARTUP_READY = { timeout: 5000 }

function boxOrder(): (string | null)[] {
  return [...screen.getByTestId('composer-app-spots').querySelectorAll('[data-app-spot]')]
    .map(el => el.getAttribute('data-app-spot'))
}

async function settled() {
  await act(async () => { await Promise.resolve() })
}

beforeEach(() => {
  state.apps = []
  state.listed = []
})

describe('StartupModules and the composer spot', () => {
  it("removes a disabled app's box from the tab", async () => {
    state.apps = [app('alpha')]
    const view = renderWithProviders(<Page />)
    expect(await screen.findByRole('button', { name: 'alpha control' }, STARTUP_READY)).toBeInTheDocument()

    state.apps = [app('alpha', { enabled: false })]
    view.rerender(<Page />)

    await waitFor(() => expect(screen.queryByTestId('composer-app-spot-alpha')).toBeNull())
    expect(screen.queryByRole('button', { name: 'alpha control' })).toBeNull()
  })

  it('shows one notice for an app the cap left out, and not again in that tab', async () => {
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    const view = renderWithProviders(<Page />)

    const notice = await screen.findByTestId('composer-spot-dropped-gamma', undefined, STARTUP_READY)
    expect(notice).toHaveTextContent("gamma isn't shown beside send. Two other apps are using the spot.")
    expect(within(notice).getByRole('link', { name: 'Choose apps beside send' }))
      .toHaveAttribute('href', '/settings/chat/composer?highlight=key%3Adashboard.composer_spot_apps')
    expect(screen.queryByTestId('composer-spot-dropped-alpha')).toBeNull()

    fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss notice about gamma' }))
    view.unmount()
    renderWithProviders(<Page />)
    expect(await screen.findByRole('button', { name: 'beta control' }, STARTUP_READY)).toBeInTheDocument()
    await act(async () => { await Promise.resolve() })

    expect(screen.queryByTestId('composer-spot-dropped-gamma')).toBeNull()
  })

  it("closes the notice when its link is followed, so it does not cover the setting it opens", async () => {
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    renderWithProviders(<Page />)
    const notice = await screen.findByTestId('composer-spot-dropped-gamma', undefined, STARTUP_READY)

    fireEvent.click(within(notice).getByRole('link', { name: 'Choose apps beside send' }))

    await waitFor(() => expect(screen.queryByTestId('composer-spot-dropped-gamma')).toBeNull())
  })

  it('shows the notice again once the app is updated', async () => {
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    const view = renderWithProviders(<Page />)
    const notice = await screen.findByTestId('composer-spot-dropped-gamma', undefined, STARTUP_READY)
    fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss notice about gamma' }))

    state.apps = [app('alpha'), app('beta'), app('gamma', { version: '2.0.0' })]
    view.rerender(<Page />)

    expect(await screen.findByTestId('composer-spot-dropped-gamma', undefined, STARTUP_READY)).toBeInTheDocument()
  })

  it("says on the dropped app's page that it is not shown beside send, with a link to the setting", async () => {
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    renderWithProviders(<Page><AppDetailStartup name="gamma" /></Page>)

    const line = await screen.findByTestId('app-startup-composer-spot-dropped', undefined, STARTUP_READY)

    expect(line).toHaveTextContent('Not shown beside send. Two other apps are using the spot.')
    expect(within(line).getByRole('link', { name: 'Choose apps beside send' }))
      .toHaveAttribute('href', '/settings/chat/composer?highlight=key%3Adashboard.composer_spot_apps')
  })

  it("says nothing on the page of an app that holds a box", async () => {
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    renderWithProviders(<Page><AppDetailStartup name="alpha" /></Page>)
    await screen.findByTestId('composer-spot-dropped-gamma', undefined, STARTUP_READY)
    await screen.findByTestId('app-startup', undefined, STARTUP_READY)

    expect(screen.queryByTestId('app-startup-composer-spot-dropped')).toBeNull()
  })

  it('gives the boxes to the listed apps whatever order they mount in', async () => {
    state.listed = ['gamma', 'alpha']
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    renderWithProviders(<Page />)

    await waitFor(() => expect(boxOrder()).toEqual(['gamma', 'alpha']), STARTUP_READY)
  })

  it('shows no notice for an app the owner left off a list that fills both boxes', async () => {
    state.listed = ['gamma', 'alpha']
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    renderWithProviders(<Page><AppDetailStartup name="beta" /></Page>)

    expect(await screen.findByTestId('app-startup-composer-spot-dropped', undefined, STARTUP_READY)).toBeInTheDocument()
    await waitFor(() => expect(boxOrder()).toEqual(['gamma', 'alpha']))
    await settled()

    expect(screen.queryByTestId('composer-spot-dropped-beta')).toBeNull()
  })

  it('shows no notice for an app the owner placed after the first two', async () => {
    state.listed = ['alpha', 'beta', 'gamma']
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    renderWithProviders(<Page />)

    await waitFor(() => expect(boxOrder()).toEqual(['alpha', 'beta']), STARTUP_READY)
    await settled()

    expect(screen.queryByTestId('composer-spot-dropped-gamma')).toBeNull()
  })

  it("shows no notice when the owner's own reorder drops an app", async () => {
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    renderWithProviders(<Page><ComposerSpotAppsSetting /></Page>)
    expect(await screen.findByTestId('composer-spot-dropped-gamma', undefined, STARTUP_READY)).toBeInTheDocument()

    const moveUp = screen.getByRole('button', { name: 'Move gamma up' })
    await waitFor(() => expect(moveUp).not.toBeDisabled())
    fireEvent.click(moveUp)

    await waitFor(() => expect(boxOrder()).toEqual(['alpha', 'gamma']))
    await settled()
    expect(screen.queryByTestId('composer-spot-dropped-beta')).toBeNull()
    expect(screen.queryByTestId('composer-spot-dropped-gamma')).toBeNull()
  })

  it('still shows the notice for an app dropped from a box the list leaves to whoever asks first', async () => {
    state.listed = ['alpha', 'gone']
    state.apps = [app('alpha'), app('beta'), app('gamma')]
    renderWithProviders(<Page />)

    expect(await screen.findByTestId('composer-spot-dropped-gamma', undefined, STARTUP_READY)).toBeInTheDocument()
    expect(boxOrder()).toEqual(['alpha', 'beta'])
  })
})
