/**
 * Settings -> Chat -> Composer -> Apps beside send (`ComposerSpotAppsSetting`).
 *
 * Load-bearing assertions:
 *   (1) with no app calling `useComposerSpots` and nothing saved, the row says so
 *       and offers no order to clear;
 *   (2) it lists, by name, the startup apps that call the hook in this tab;
 *   (3) the first two rows are the apps shown beside send, the rest are not;
 *   (4) the up and down buttons save the whole reordered list to
 *       `dashboard.composer_spot_apps`, and the moved app then holds a box;
 *   (5) a saved app that does not call the hook says it is not running;
 *   (6) Clear saves an empty list, and a failed save says so.
 *
 * Seams: the owner's list (`api.kirocrewConfig` / `api.patchConfig`) and the real
 * `composerSpots` store, fed by probe startup components that call the hook.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ComposerSpotCallerContext, composerSpotHolders, useComposerSpots } from '../app-sdk/composerSpots'
import { ComposerSpotPreferenceSync } from '../components/ComposerSpotNotices'

const server = vi.hoisted(() => ({ listed: undefined as string[] | undefined }))
const mocks = vi.hoisted(() => ({ patchConfig: vi.fn() }))
vi.mock('../api/client', () => ({
  api: {
    kirocrewConfig: () => Promise.resolve(
      server.listed === undefined ? {} : { dashboard: { composer_spot_apps: server.listed } },
    ),
    patchConfig: mocks.patchConfig,
  },
}))

import { ComposerSpotAppsSetting } from '../pages/settings/ComposerSpotAppsSetting'

function StartupProbe() {
  useComposerSpots()
  return null
}

function StartupApp({ name }: { name: string }) {
  return (
    <ComposerSpotCallerContext.Provider value={{ name, displayName: `${name[0].toUpperCase()}${name.slice(1)} App`, version: '1.0.0' }}>
      <StartupProbe />
    </ComposerSpotCallerContext.Provider>
  )
}

async function renderSetting(apps: readonly string[] = []) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const view = render(
    <QueryClientProvider client={qc}>
      <ComposerSpotPreferenceSync />
      {apps.map(name => <StartupApp key={name} name={name} />)}
      <ComposerSpotAppsSetting />
    </QueryClientProvider>,
  )
  await act(async () => { await Promise.resolve() })
  return view
}

function rows(): string[] {
  return screen.queryAllByTestId(/^composer-spot-app-/).map(el => el.getAttribute('data-testid')!.replace('composer-spot-app-', ''))
}

function row(name: string) {
  return within(screen.getByTestId(`composer-spot-app-${name}`))
}

async function enabledButton(name: string): Promise<HTMLElement> {
  const button = await screen.findByRole('button', { name })
  await waitFor(() => expect(button).not.toBeDisabled())
  return button
}

function holderNames(): string[] {
  return composerSpotHolders().map(caller => caller.name)
}

beforeEach(() => {
  server.listed = undefined
  mocks.patchConfig.mockReset()
  mocks.patchConfig.mockImplementation((_path: string, value: string[]) => {
    server.listed = value
    return Promise.resolve({ ok: true })
  })
})

describe('ComposerSpotAppsSetting', () => {
  it('says no app has asked for a spot when none calls the hook and nothing is saved', async () => {
    await renderSetting()

    expect(await screen.findByText('No app has asked for a spot beside send.')).toBeTruthy()
    expect(rows()).toEqual([])
    expect(screen.queryByRole('button', { name: 'Clear order' })).toBeNull()
  })

  it('lists the startup apps that call the hook, by name', async () => {
    await renderSetting(['bravo', 'alpha'])

    await waitFor(() => expect(rows()).toEqual(['alpha', 'bravo']))
    expect(row('alpha').getByText('Alpha App')).toBeTruthy()
    expect(row('bravo').getByText('Bravo App')).toBeTruthy()
  })

  it('shows the first two apps beside send and not the third', async () => {
    await renderSetting(['alpha', 'bravo', 'charlie'])

    await waitFor(() => expect(rows()).toEqual(['alpha', 'bravo', 'charlie']))
    expect(row('alpha').getByText('Shown')).toBeTruthy()
    expect(row('bravo').getByText('Shown')).toBeTruthy()
    expect(row('charlie').getByText('Not shown')).toBeTruthy()
  })

  it('lists the saved order first', async () => {
    server.listed = ['charlie']
    await renderSetting(['alpha', 'bravo', 'charlie'])

    await waitFor(() => expect(rows()).toEqual(['charlie', 'alpha', 'bravo']))
    await waitFor(() => expect(row('charlie').getByText('Shown')).toBeTruthy())
    expect(row('bravo').getByText('Not shown')).toBeTruthy()
  })

  it('moving an app up saves the whole reordered list', async () => {
    await renderSetting(['alpha', 'bravo', 'charlie'])

    fireEvent.click(await enabledButton('Move Charlie App up'))

    await waitFor(() => expect(mocks.patchConfig).toHaveBeenCalledWith('dashboard.composer_spot_apps', ['alpha', 'charlie', 'bravo']))
  })

  it('moving an app down saves the whole reordered list', async () => {
    await renderSetting(['alpha', 'bravo', 'charlie'])

    fireEvent.click(await enabledButton('Move Alpha App down'))

    await waitFor(() => expect(mocks.patchConfig).toHaveBeenCalledWith('dashboard.composer_spot_apps', ['bravo', 'alpha', 'charlie']))
  })

  it('gives the moved app a box once the order is saved', async () => {
    await renderSetting(['alpha', 'bravo', 'charlie'])
    await waitFor(() => expect(holderNames()).toEqual(['alpha', 'bravo']))

    fireEvent.click(await enabledButton('Move Charlie App up'))

    await waitFor(() => expect(holderNames()).toEqual(['alpha', 'charlie']))
    expect(rows()).toEqual(['alpha', 'charlie', 'bravo'])
    expect(row('charlie').getByText('Shown')).toBeTruthy()
    expect(row('bravo').getByText('Not shown')).toBeTruthy()
  })

  it('cannot move the first app up or the last app down', async () => {
    await renderSetting(['alpha', 'bravo'])
    await enabledButton('Move Alpha App down')

    expect(screen.getByRole('button', { name: 'Move Alpha App up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Bravo App down' })).toBeDisabled()
  })

  it('says a saved app that does not call the hook is not running', async () => {
    server.listed = ['gone']
    await renderSetting(['alpha'])

    await waitFor(() => expect(rows()).toEqual(['gone', 'alpha']))
    expect(row('gone').getByText('gone')).toBeTruthy()
    expect(row('gone').getByText('Not running')).toBeTruthy()
  })

  it('clearing the order saves an empty list', async () => {
    server.listed = ['bravo', 'alpha']
    await renderSetting(['alpha', 'bravo'])

    fireEvent.click(await enabledButton('Clear order'))

    await waitFor(() => expect(mocks.patchConfig).toHaveBeenCalledWith('dashboard.composer_spot_apps', []))
  })

  it('says so when the order could not be saved', async () => {
    mocks.patchConfig.mockImplementation(() => Promise.reject(new Error('offline')))
    await renderSetting(['alpha', 'bravo'])

    fireEvent.click(await enabledButton('Move Alpha App down'))

    expect(await screen.findByTestId('composer-spot-apps-save-error')).toBeTruthy()
  })
})
