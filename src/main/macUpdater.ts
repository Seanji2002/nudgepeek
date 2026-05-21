// macOS assisted-update helper.
//
// The app is ad-hoc signed (`identity: '-'`), so Squirrel.Mac can't swap the
// running bundle and `autoUpdater.quitAndInstall()` fails. Instead of falling
// back to a manual GitHub re-download, we fetch the arch-correct .dmg here —
// once, with progress — then open it so the user finishes with the standard
// drag-to-Applications gesture. `electron-updater` still handles *detection*;
// only the download + install steps live here.

import { app, net, shell } from 'electron'
import { createWriteStream } from 'node:fs'
import { join } from 'node:path'

const GITHUB_OWNER = 'Seanji2002' // matches electron-builder.yml + RELEASES_URL
const GITHUB_REPO = 'nudgepeek'

export interface DmgProgress {
  percent: number
  bytesPerSecond: number
  transferred: number
  total: number
}

let downloadedDmgPath: string | null = null
let inFlight = false

function dmgArch(): 'arm64' | 'x64' {
  return process.arch === 'arm64' ? 'arm64' : 'x64'
}

interface GithubAsset {
  name: string
  browser_download_url: string
}

// Resolve the .dmg download URL for `version`, matched to the running arch.
// Primary path inspects the real release assets via the GitHub API (robust to
// whatever electron-builder named them); the constructed URL is a best-effort
// fallback for when the API is unreachable (e.g. behind a restrictive proxy).
async function resolveDmgUrl(version: string): Promise<string> {
  const arch = dmgArch()
  const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tags/v${version}`

  try {
    const resp = await fetch(apiUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `${GITHUB_REPO}-updater`,
      },
    })
    if (resp.ok) {
      const release = (await resp.json()) as { assets?: GithubAsset[] }
      const dmgs = (release.assets ?? []).filter((a) => a.name.toLowerCase().endsWith('.dmg'))
      const match =
        arch === 'arm64'
          ? dmgs.find((a) => a.name.toLowerCase().includes('arm64'))
          : dmgs.find((a) => !a.name.toLowerCase().includes('arm64'))
      if (match) return match.browser_download_url
    } else {
      console.error('[macUpdater] GitHub API returned', resp.status, 'for', apiUrl)
    }
  } catch (err) {
    console.error('[macUpdater] GitHub API lookup failed, using constructed URL:', err)
  }

  // Fallback: electron-builder's default multi-arch DMG name.
  const fileName = `NudgePeek-${version}-${arch}.dmg`
  return `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/v${version}/${encodeURIComponent(fileName)}`
}

// Download the DMG to a temp file, reporting progress. Resolves with the local
// path. Uses electron `net` so GitHub's redirect to objects.githubusercontent
// and any system proxy are handled for us.
export async function downloadDmg(
  version: string,
  onProgress: (p: DmgProgress) => void,
): Promise<string> {
  if (inFlight) throw new Error('A download is already in progress')
  inFlight = true
  try {
    const url = await resolveDmgUrl(version)
    const destPath = join(app.getPath('temp'), `NudgePeek-${version}-${dmgArch()}.dmg`)

    await new Promise<void>((resolve, reject) => {
      const request = net.request(url) // redirect: 'follow' is the default

      request.on('response', (response) => {
        const status = response.statusCode
        if (status < 200 || status >= 300) {
          reject(new Error(`Download failed (HTTP ${status})`))
          return
        }

        const lenHeader = response.headers['content-length']
        const total = Number(Array.isArray(lenHeader) ? lenHeader[0] : (lenHeader ?? 0))

        const file = createWriteStream(destPath)
        let transferred = 0
        const startedAt = Date.now()

        response.on('data', (chunk: Buffer) => {
          file.write(chunk)
          transferred += chunk.length
          const elapsed = (Date.now() - startedAt) / 1000
          onProgress({
            transferred,
            total,
            percent: total > 0 ? (transferred / total) * 100 : 0,
            bytesPerSecond: elapsed > 0 ? transferred / elapsed : 0,
          })
        })
        response.on('end', () => file.end(() => resolve()))

        file.on('error', (err) => reject(err))
        response.on('error', (err: Error) => {
          file.destroy()
          reject(err)
        })
      })

      request.on('error', (err) => reject(err))
      request.end()
    })

    downloadedDmgPath = destPath
    return destPath
  } finally {
    inFlight = false
  }
}

// Mount the downloaded DMG and reveal its "drag NudgePeek → Applications"
// window. `shell.openPath` resolves to '' on success or an error string.
export async function openDmgInstaller(): Promise<void> {
  if (!downloadedDmgPath) throw new Error('No downloaded installer to open')
  const result = await shell.openPath(downloadedDmgPath)
  if (result) throw new Error(result)
}
