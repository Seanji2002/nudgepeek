import { create } from 'zustand'

export interface PhotoFrame {
  photoId: string
  displayUrl: string
  senderName: string
  groupId: string
  groupName: string
  sentAt: string
  hidden: boolean
}

interface WidgetState {
  queue: PhotoFrame[]
  currentPhoto: PhotoFrame | null
  prevPhoto: PhotoFrame | null
  showPrev: boolean
  revealedId: string | null

  // The most recently read photo, retained in memory so "keep last photo" can
  // re-display it even after the queue has drained. Its blob URL is kept alive
  // until a newer photo replaces it.
  lastPhoto: PhotoFrame | null

  // "Keep last photo" — when on, the last read photo stays on screen (and
  // toggling it back on re-retrieves that photo). Persisted in localStorage.
  keepLast: boolean

  // Replace the queue with the canonical set from the server. Keeps the
  // currently-displayed photo's blob URL alive if it survives the new seed,
  // so the user doesn't see a flicker.
  seedQueue: (frames: PhotoFrame[]) => void

  // Append a single photo if not already in the queue.
  enqueue: (frame: PhotoFrame) => void

  // Pop the head, fire the IPC ack, animate it out via prevPhoto.
  ackCurrent: () => void

  // Existing helpers.
  clearPrev: () => void
  revealCurrent: () => void

  setKeepLast: (enabled: boolean) => void
}

const KEEP_LAST_KEY = 'nudgepeek:widget:keepLast'

function revoke(url: string | undefined) {
  if (url) URL.revokeObjectURL(url)
}

function loadKeepLast(): boolean {
  try {
    return localStorage.getItem(KEEP_LAST_KEY) === '1'
  } catch {
    return false
  }
}

// What the widget shows: the unread head, or — when keep-last is on and the
// queue is empty — the retained last read photo.
function displayed(
  queue: PhotoFrame[],
  keepLast: boolean,
  lastPhoto: PhotoFrame | null,
): PhotoFrame | null {
  return queue[0] ?? (keepLast ? lastPhoto : null)
}

export const useWidgetStore = create<WidgetState>((set, get) => ({
  queue: [],
  currentPhoto: null,
  prevPhoto: null,
  showPrev: false,
  revealedId: null,
  lastPhoto: null,
  keepLast: loadKeepLast(),

  seedQueue: (incoming) =>
    set((s) => {
      const currentId = s.queue[0]?.photoId
      const nextQueue: PhotoFrame[] = []

      for (const frame of incoming) {
        if (frame.photoId === currentId && s.queue[0]) {
          // Re-use the live frame so its <img> doesn't flicker; drop the new URL.
          revoke(frame.displayUrl)
          nextQueue.push(s.queue[0])
        } else {
          nextQueue.push(frame)
        }
      }

      // Revoke URLs of old queue entries not carried over (the retained
      // lastPhoto lives outside the queue, so it's never touched here).
      const keptIds = new Set(nextQueue.map((f) => f.photoId))
      for (const old of s.queue) {
        if (!keptIds.has(old.photoId)) revoke(old.displayUrl)
      }

      const newHeadId = nextQueue[0]?.photoId ?? null
      return {
        queue: nextQueue,
        currentPhoto: displayed(nextQueue, s.keepLast, s.lastPhoto),
        prevPhoto: null,
        showPrev: false,
        revealedId: newHeadId === currentId ? s.revealedId : null,
      }
    }),

  enqueue: (frame) =>
    set((s) => {
      if (s.queue.some((f) => f.photoId === frame.photoId)) {
        revoke(frame.displayUrl)
        return s
      }
      const nextQueue = [...s.queue, frame]
      return {
        queue: nextQueue,
        currentPhoto: displayed(nextQueue, s.keepLast, s.lastPhoto),
      }
    }),

  ackCurrent: () => {
    const head = get().queue[0]
    if (!head) return
    window.nudgeWidget?.ackPhoto(head.photoId)
    set((s) => {
      // Retain the just-read photo as lastPhoto; supersede the previous one.
      if (s.lastPhoto && s.lastPhoto !== head) revoke(s.lastPhoto.displayUrl)

      const rest = s.queue.slice(1)
      // If this was the last photo and keep-last is on, it stays put — no
      // animate-out (which would otherwise try to revoke the retained URL).
      const stayPut = rest.length === 0 && s.keepLast
      return {
        queue: rest,
        lastPhoto: head,
        currentPhoto: displayed(rest, s.keepLast, head),
        prevPhoto: stayPut ? null : head,
        showPrev: stayPut ? false : true,
        revealedId: null,
      }
    })
  },

  clearPrev: () =>
    set((s) => {
      // Don't revoke a photo we're still retaining as lastPhoto.
      if (s.prevPhoto && s.prevPhoto !== s.lastPhoto) revoke(s.prevPhoto.displayUrl)
      return { prevPhoto: null, showPrev: false }
    }),

  revealCurrent: () => set((s) => ({ revealedId: s.currentPhoto?.photoId ?? s.revealedId })),

  setKeepLast: (enabled) =>
    set((s) => {
      try {
        localStorage.setItem(KEEP_LAST_KEY, enabled ? '1' : '0')
      } catch {
        // ignore persistence failures
      }
      // Toggling re-derives what's shown: turning on re-retrieves the retained
      // last photo; turning off drops back to the empty state when caught up.
      return {
        keepLast: enabled,
        currentPhoto: displayed(s.queue, enabled, s.lastPhoto),
      }
    }),
}))
