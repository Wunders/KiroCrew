import { useCallback, useRef, useState, type ComponentPropsWithoutRef } from 'react'
import { useScrollEdgesY } from '../../hooks/useScrollEdges'
import { MORE_BELOW_MASK } from '../ModelEffortDropdown'

/** One line of the card's text, in px. Under it, nothing in the box can be read. */
const MIN_READABLE_PX = 20

/**
 * A box of a security-rule override card that gives way and scrolls when the
 * card is capped: the mirror of the tool call and the warning. It fades its
 * bottom edge while more sits below, because the scrollbar is hidden at rest
 * and a cut between two blocks would read as the end. The inner wrapper is
 * what the edge measurement watches: the content grows (a payload that mounts
 * late, an opened details row) without the box itself resizing.
 *
 * With `hideWhenCut`, a box left with less than one line of its content is
 * inert and draws nothing: the tab key and a screen reader would otherwise
 * land on controls nobody can see, and a cut sliver of text would show. It is
 * measured by its own content box, which a ResizeObserver reports whenever the
 * card's cap moves it.
 */
export function OverrideScrollBox({ children, className = '', hideWhenCut = false, ...props }: ComponentPropsWithoutRef<'div'> & { hideWhenCut?: boolean }) {
  const [attachScroller, edges, , attachContent] = useScrollEdgesY<HTMLDivElement>()
  const [hidden, setHidden] = useState(false)
  const detachRef = useRef<(() => void) | null>(null)
  // Stable, so React does not detach and re-attach on every render.
  const attach = useCallback((node: HTMLDivElement | null) => {
    attachScroller(node)
    detachRef.current?.()
    detachRef.current = null
    if (!node) setHidden(false)
    if (!node || !hideWhenCut || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(entries => {
      const entry = entries[entries.length - 1]
      if (entry) setHidden(entry.contentRect.height < MIN_READABLE_PX)
    })
    ro.observe(node)
    detachRef.current = () => ro.disconnect()
  }, [attachScroller, hideWhenCut])
  // Spread, because React 18's types do not list `inert`; the DOM reads the empty string as true.
  const inert = hidden ? { inert: '' } : {}
  return (
    <div {...props} {...inert} ref={attach} className={`${className} min-h-0 overflow-y-auto${hidden ? ' invisible' : ''}${edges.bottom ? ` ${MORE_BELOW_MASK}` : ''}`}>
      <div ref={attachContent}>{children}</div>
    </div>
  )
}

/**
 * The mirror of the tool call. It repeats the command that the warning shows in
 * full, so it is the box that goes once the card has no room for a line of it.
 */
export function OverrideMirrorBox(props: ComponentPropsWithoutRef<'div'>) {
  return <OverrideScrollBox hideWhenCut {...props} />
}
