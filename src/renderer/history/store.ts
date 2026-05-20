import { create } from 'zustand'
import type { GroupSummary, PhotoWithMeta } from '../shared/types.js'
import type { UserKeypair } from '../shared/vault.js'

export interface AuthUser {
  id: string
  email: string
  displayName: string
}

interface HistoryState {
  user: AuthUser | null
  // Full keypair, only set on fresh login when the password is in hand.
  // Null after a session restore — use `publicKey` for create/approve flows
  // that don't need the private key.
  keypair: UserKeypair | null
  // Always populated whenever the user is signed in: from the keypair on
  // fresh login, or fetched from `profiles.public_key` on session restore.
  publicKey: Uint8Array | null
  myGroups: GroupSummary[]
  currentGroupId: string | null
  groupKeys: Map<string, Uint8Array>
  photos: PhotoWithMeta[]
  isLoading: boolean
  isSending: boolean
  sendError: string | null

  setUser: (user: AuthUser | null) => void
  setKeypair: (keypair: UserKeypair | null) => void
  setPublicKey: (publicKey: Uint8Array | null) => void
  setMyGroups: (groups: GroupSummary[]) => void
  setCurrentGroup: (groupId: string | null) => void
  setGroupKeys: (keys: Map<string, Uint8Array>) => void
  upsertGroupKey: (groupId: string, key: Uint8Array) => void
  setPhotos: (photos: PhotoWithMeta[]) => void
  prependPhoto: (photo: PhotoWithMeta) => void
  setLoading: (v: boolean) => void
  setSending: (v: boolean) => void
  setSendError: (msg: string | null) => void
}

export const useHistoryStore = create<HistoryState>((set) => ({
  user: null,
  keypair: null,
  publicKey: null,
  myGroups: [],
  currentGroupId: null,
  groupKeys: new Map(),
  photos: [],
  isLoading: false,
  isSending: false,
  sendError: null,

  setUser: (user) => set({ user }),
  setKeypair: (keypair) => set({ keypair }),
  setPublicKey: (publicKey) => set({ publicKey }),
  setMyGroups: (myGroups) => set({ myGroups }),
  setCurrentGroup: (currentGroupId) => set({ currentGroupId }),
  setGroupKeys: (groupKeys) => set({ groupKeys }),
  upsertGroupKey: (groupId, key) =>
    set((s) => {
      const next = new Map(s.groupKeys)
      next.set(groupId, key)
      return { groupKeys: next }
    }),
  setPhotos: (photos) => set({ photos }),
  prependPhoto: (photo) => set((s) => ({ photos: [photo, ...s.photos] })),
  setLoading: (isLoading) => set({ isLoading }),
  setSending: (isSending) => set({ isSending }),
  setSendError: (sendError) => set({ sendError }),
}))
