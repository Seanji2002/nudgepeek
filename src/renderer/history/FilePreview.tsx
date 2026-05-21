import React, { useState } from 'react'
import { uploadPhoto } from '../shared/api.js'
import { useHistoryStore } from './store.js'
import styles from './FilePreview.module.css'

interface Props {
  userId: string
  groupId: string
  blob: Blob
  previewUrl: string
  onClose: () => void
  onRechoose: () => void
  onSendStart: () => void
  onSendEnd: () => void
  onSendError: (msg: string) => void
}

function EyeOffIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a19.4 19.4 0 0 1 5.17-5.94" />
      <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a19.4 19.4 0 0 1-3.17 4.18" />
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  )
}

export default function FilePreview({
  userId,
  groupId,
  blob,
  previewUrl,
  onClose,
  onRechoose,
  onSendStart,
  onSendEnd,
  onSendError,
}: Props) {
  const [hideMode, setHideMode] = useState(false)
  const [sending, setSending] = useState(false)
  const groupKey = useHistoryStore((s) => s.groupKeys.get(groupId))

  async function send() {
    if (!groupKey) {
      onSendError('Vault locked for this group — sign in again to unlock photo encryption.')
      return
    }

    setSending(true)
    onSendStart()
    try {
      await uploadPhoto(blob, userId, groupId, groupKey, hideMode)
      onClose()
    } catch (err: unknown) {
      onSendError(err instanceof Error ? err.message : 'Could not send photo')
    } finally {
      setSending(false)
      onSendEnd()
    }
  }

  function handleOverlayClick(e: React.MouseEvent) {
    if (e.target === e.currentTarget) onClose()
  }

  return (
    <div className={styles.overlay} onClick={handleOverlayClick}>
      <div className={styles.modal}>
        <button className={styles.closeBtn} onClick={onClose} title="Close" disabled={sending}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.5}
            strokeLinecap="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <div className={styles.viewport}>
          <img
            className={`${styles.preview} ${hideMode ? styles.previewHidden : ''}`}
            src={previewUrl}
            alt="Photo preview"
          />
          {hideMode && (
            <div className={styles.hiddenOverlay} aria-hidden>
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a19.4 19.4 0 0 1 5.17-5.94" />
                <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 8 11 8a19.4 19.4 0 0 1-3.17 4.18" />
                <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                <line x1="2" y1="2" x2="22" y2="22" />
              </svg>
              <span className={styles.hiddenLabel}>Hidden — recipient taps to reveal</span>
            </div>
          )}
        </div>

        <div className={styles.controls}>
          <button
            type="button"
            className={`${styles.toggleBtn} ${hideMode ? styles.toggleBtnActive : ''}`}
            onClick={() => setHideMode((v) => !v)}
            disabled={sending}
            aria-pressed={hideMode}
            title={hideMode ? 'Hidden mode on — recipient taps to reveal' : 'Hide until tapped'}
          >
            <EyeOffIcon />
          </button>
          <button className={styles.secondaryBtn} onClick={onRechoose} disabled={sending}>
            Rechoose
          </button>
          <button className={styles.primaryBtn} onClick={send} disabled={sending}>
            {sending ? <span className={styles.btnSpinner} /> : null}
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  )
}
