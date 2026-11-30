import { useEffect, type RefObject } from 'react'

type ShortcutHandlers = {
  searchInputRef: RefObject<HTMLInputElement | null>
  onOpenSearch: () => void
  onToggleLabels: () => void
  onTogglePlay: () => void
}

/** Global keyboard shortcuts: `/` opens search, `L` toggles labels, `Space` toggles play/pause. */
export function useKeyboardShortcuts({
  searchInputRef,
  onOpenSearch,
  onToggleLabels,
  onTogglePlay,
}: ShortcutHandlers) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable
      if (event.key === '/' && !isEditable && !event.metaKey && !event.ctrlKey) {
        event.preventDefault()
        onOpenSearch()
        requestAnimationFrame(() => searchInputRef.current?.focus())
      } else if ((event.key === 'l' || event.key === 'L') && !isEditable && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        onToggleLabels()
      } else if (event.code === 'Space' && !isEditable && tag !== 'BUTTON') {
        event.preventDefault()
        onTogglePlay()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [searchInputRef, onOpenSearch, onToggleLabels, onTogglePlay])
}
