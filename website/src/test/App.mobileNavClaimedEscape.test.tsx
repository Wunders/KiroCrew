/**
 * Phone shell: the nav drawer's Escape skips a press another owner already
 * claimed (defaultPrevented: the message box closing the chat side panel), so
 * one press does one thing; the next, unclaimed Escape closes the drawer.
 * The App harness is the one App.mobileSingleTopbar.test.tsx uses.
 */
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithProviders } from './helpers'
import { LAZY_ROUTE_CHUNK } from './lazyRouteChunk'
import App from '../App'

vi.mock('../pages/ChatPage', () => ({ default: () => <div data-testid="chat-page" /> }))
vi.mock('../pages/SettingsPage', () => ({ default: () => <div data-testid="settings-page">SettingsPage</div> }))
vi.mock('../hooks/useWebSocket', () => ({ useWebSocket: () => ({ subscribeLogs: () => {} }) }))
vi.mock('../hooks/useAgents', () => ({ useAgents: vi.fn(() => ({ agents: [{ name: 'kirocrew' }], defaultAgent: 'kirocrew' })) }))
vi.mock('../providers/context', () => ({ useProvider: () => ({ id: 'acp' }) }))
vi.mock('../components/MarkdownRenderer', () => ({ default: ({ content }: { content: string }) => <span>{content}</span>, Lightbox: () => null }))
vi.mock('../api/client', () => ({
  api: {
    chatSlots: vi.fn().mockResolvedValue([]),
    notifications: vi.fn().mockResolvedValue({ notifications: [] }),
    status: vi.fn().mockResolvedValue({ uptime: '1h', sessions: 0, messages: 0, cron_jobs: 0, subagents: 0, lessons: 0 }),
    sessionsUsage: vi.fn().mockResolvedValue({ usage: null }),
    // The owner's tab: with no answer here the owner check fails, and the nav avatar drops the account's initials.
    viewerOwnerOk: vi.fn().mockResolvedValue(true),
    listApps: vi.fn().mockResolvedValue([]),
    // Command Bar off, so the Search labels and the dialog below are the palette's;
    // the launcher's own labels are pinned in QuickSearchSurface.test.tsx.
    kirocrewConfig: vi.fn().mockResolvedValue({ agent: { acp_backend: 'claude' }, dashboard: { command_bar_enabled: false } }),
    system: vi.fn().mockResolvedValue({ mem_used_gb: 4.0, mem_total_gb: 16.0, cpu_pct: 25.0, disk_total_gb: 100.0, disk_free_gb: 60.0 }),
    chatSlotAgent: vi.fn().mockResolvedValue({}),
    chatSlotReasoningEffort: vi.fn().mockResolvedValue({}),
    chatSlotModel: vi.fn().mockResolvedValue({}),
    chatMode: vi.fn().mockResolvedValue({}),
    listInstances: vi.fn().mockResolvedValue({ instances: [], warm_set_cap: 5 }),
    themes: vi.fn().mockResolvedValue({ themes: [] }),
    themeDetail: vi.fn().mockResolvedValue({}),
    themeBoot: vi.fn().mockResolvedValue({ mode: '', color: '', onboarded: true, import_onboarded: true }),
    updateThemeConfig: vi.fn().mockResolvedValue({}),
    onboardingImportScan: vi.fn().mockResolvedValue({ sources: [], skipped: [], merge_only: true }),
    onboardingImportState: vi.fn().mockResolvedValue({}),
    beaconStatus: vi.fn().mockResolvedValue({ enabled: true, would_send: true, reason: 'ready', endpoint_configured: true, env_override: false, env_var: 'KIROCREW_TELEMETRY_DISABLED' }),
    patchConfig: vi.fn().mockResolvedValue({}),
    createChatSlot: vi.fn().mockResolvedValue({ key: 's', title: 's', messages: 0, running: false }),
    chatSlotContext: vi.fn().mockResolvedValue({ ok: true }),
    sendChat: vi.fn().mockResolvedValue({ ok: true }),
  },
  isAuthBannerShown: vi.fn(() => false),
  ApiError: class ApiError extends Error {
    status: number
    constructor(status: number, message: string) { super(message); this.status = status }
  },
}))

// Phone: the mobile media query matches. useIsMobile subscribes to exactly this
// query, so every consumer in the shell sees the narrow layout.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: query === '(max-width: 767px)',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })),
})
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as typeof ResizeObserver


/** An Escape that a window-capture owner claimed before the shell saw it. */
function claimedEscape(target: EventTarget) {
  const claim = (e: KeyboardEvent) => e.preventDefault()
  window.addEventListener('keydown', claim, true)
  try { fireEvent.keyDown(target, { key: 'Escape' }) } finally { window.removeEventListener('keydown', claim, true) }
}

describe('phone nav drawer: a claimed Escape is not its own', () => {
  it('stays open on a claimed Escape and closes on the next plain one', async () => {
    localStorage.setItem('mc-onboarded', '1')
    renderWithProviders(<App />, { route: '/settings' })
    await screen.findByTestId('settings-page', undefined, LAZY_ROUTE_CHUNK)
    const header = document.querySelector('header.topbar') as HTMLElement
    // Only an open drawer marks itself as covering the page.
    const drawerOpen = () => document.querySelector('nav[role="navigation"][data-covers-pane]') !== null
    fireEvent.click(within(header).getByRole('button', { name: 'Open menu' }))
    await waitFor(() => expect(drawerOpen()).toBe(true))
    claimedEscape(document.body)
    expect(drawerOpen()).toBe(true)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await waitFor(() => expect(drawerOpen()).toBe(false))
  })
})
