import { app, BrowserWindow, screen } from 'electron'
import { join } from 'path'
import { getPref, setPref } from '../store.js'

let widgetWindow: BrowserWindow | null = null
let appIsQuitting = false

app.once('before-quit', () => {
  appIsQuitting = true
})

// Default size; the user can resize and we persist their choice.
const DEFAULT_W = 340
const DEFAULT_H = 380
const MIN_W = 220
const MIN_H = 240
const EDGE_PAD = 4

// Clamp the top-left so a window of size w×h stays fully on the work area.
function clampToWorkArea(x: number, y: number, w: number, h: number): { x: number; y: number } {
  const { workArea } = screen.getPrimaryDisplay()
  const maxX = workArea.x + workArea.width - w - EDGE_PAD
  const maxY = workArea.y + workArea.height - h - EDGE_PAD
  const minX = workArea.x + EDGE_PAD
  const minY = workArea.y + EDGE_PAD
  return {
    x: Math.min(Math.max(x, minX), maxX),
    y: Math.min(Math.max(y, minY), maxY),
  }
}

export function createWidgetWindow(): BrowserWindow {
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize

  const w = Math.max(MIN_W, getPref('widgetW') ?? DEFAULT_W)
  const h = Math.max(MIN_H, getPref('widgetH') ?? DEFAULT_H)
  const storedX = getPref('widgetX') ?? sw - w - 20
  const storedY = getPref('widgetY') ?? sh - h - 20
  const { x, y } = clampToWorkArea(storedX, storedY, w, h)

  widgetWindow = new BrowserWindow({
    width: w,
    height: h,
    minWidth: MIN_W,
    minHeight: MIN_H,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/widget.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  widgetWindow.setAlwaysOnTop(true, 'floating')
  widgetWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  widgetWindow.on('moved', () => {
    if (!widgetWindow) return
    const [wx, wy] = widgetWindow.getPosition()
    const [ww, wh] = widgetWindow.getSize()
    const { x: cx, y: cy } = clampToWorkArea(wx, wy, ww, wh)
    if (cx !== wx || cy !== wy) widgetWindow.setPosition(cx, cy)
    setPref('widgetX', cx)
    setPref('widgetY', cy)
  })

  widgetWindow.on('resized', () => {
    if (!widgetWindow) return
    const [ww, wh] = widgetWindow.getSize()
    setPref('widgetW', ww)
    setPref('widgetH', wh)
    // A grown window may now overflow the work area — pull it back in.
    const [wx, wy] = widgetWindow.getPosition()
    const { x: cx, y: cy } = clampToWorkArea(wx, wy, ww, wh)
    if (cx !== wx || cy !== wy) {
      widgetWindow.setPosition(cx, cy)
      setPref('widgetX', cx)
      setPref('widgetY', cy)
    }
  })

  // Hide instead of close so the app keeps running.
  // Skip when the app is actually quitting so Quit NudgePeek works correctly.
  widgetWindow.on('close', (e) => {
    if (appIsQuitting) return
    e.preventDefault()
    widgetWindow?.hide()
    setPref('widgetVisible', false)
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (rendererUrl) {
    widgetWindow.loadURL(`${rendererUrl}/widget/index.html`)
  } else {
    widgetWindow.loadFile(join(__dirname, '../renderer/widget/index.html'))
  }

  return widgetWindow
}

export function getWidgetWindow(): BrowserWindow | null {
  return widgetWindow
}

export function showWidget(): void {
  if (!widgetWindow) return
  widgetWindow.showInactive()
  widgetWindow.setAlwaysOnTop(true, 'floating')
  setPref('widgetVisible', true)
}

export function hideWidget(): void {
  widgetWindow?.hide()
  setPref('widgetVisible', false)
}

export function toggleWidget(): void {
  if (!widgetWindow) return
  if (widgetWindow.isVisible()) {
    hideWidget()
  } else {
    showWidget()
  }
}
