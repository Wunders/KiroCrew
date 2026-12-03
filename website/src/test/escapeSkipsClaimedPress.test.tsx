import { describe, it, expect, afterEach } from 'vitest'
import { render, fireEvent, screen, cleanup } from '@testing-library/react'
import MarkdownRenderer from '../components/MarkdownRenderer'
import { ConductorModeTitleMark } from '../components/crew/CrewModeMarks'

// A page-wide Escape listener that hides on any Escape skips one another owner
// already claimed (defaultPrevented: the message box closing the chat side
// panel), so one press does one thing; the next, unclaimed press closes it.

/** An Escape that a window-capture owner claimed before the listener saw it. */
function claimedEscape(target: EventTarget) {
  const claim = (e: KeyboardEvent) => e.preventDefault()
  window.addEventListener('keydown', claim, true)
  try { fireEvent.keyDown(target, { key: 'Escape' }) } finally { window.removeEventListener('keydown', claim, true) }
}

afterEach(() => { cleanup() })

describe('Escape skips a press another owner claimed', () => {
  it('an instant tip stays on a claimed Escape and hides on the next plain one', () => {
    render(<ConductorModeTitleMark />)
    fireEvent.focus(screen.getByTestId('conductor-mode-title-mark'))
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
    claimedEscape(window)
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('a removed-credential details card stays on a claimed Escape and closes on the next plain one', () => {
    const record = { ordinal: 0, rule: 'github_token', label: '', source: null, view_command: null, profile_command: null, reveal_id: `rv_${'a'.repeat(22)}` }
    render(<MarkdownRenderer content="token: [REDACTED: credential]" redactions={[record]} slotKey="s1" />)
    fireEvent.click(screen.getByTestId('credential-tag'))
    expect(screen.getByTestId('reveal-show')).toBeInTheDocument()
    claimedEscape(document.body)
    expect(screen.getByTestId('reveal-show')).toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByTestId('reveal-show')).toBeNull()
  })
})
