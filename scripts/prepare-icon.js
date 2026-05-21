#!/usr/bin/env node
'use strict'

// Normalizes any source image into the square, high-res PNG that
// electron-builder (mac .icns / win .ico / linux) and the tray icon require.
//
// Usage:
//   node scripts/prepare-icon.js [path/to/source]   # explicit source
//   node scripts/prepare-icon.js                     # auto-find resources/icon-source.*
//   node scripts/prepare-icon.js --cover             # crop-to-fill instead of pad
//
// Default fit is "pad" (contain): the whole icon is scaled to fit and centered
// on a transparent square — nothing is cropped or distorted. `--cover` instead
// scales to fill and center-crops the overflow.

const fs = require('fs')
const path = require('path')
const Jimp = require('jimp')

const SIZE = 1024
const resourcesDir = path.resolve(__dirname, '..', 'resources')

function resolveSource(args) {
  const explicit = args.find((a) => !a.startsWith('--'))
  if (explicit) return path.resolve(explicit)

  // Auto-detect a dropped-in source, else fall back to the existing icon.
  const candidates = [
    'icon-source.png',
    'icon-source.jpg',
    'icon-source.jpeg',
    'icon-source.webp',
    'icon-source.bmp',
    // A raw icon.jpg/.jpeg drop-in takes priority over the generated icon.png
    // so re-running keeps the original art as the source of truth.
    'icon.jpg',
    'icon.jpeg',
    'icon.png',
  ].map((f) => path.join(resourcesDir, f))
  return candidates.find((p) => fs.existsSync(p))
}

async function main() {
  const args = process.argv.slice(2)
  const cover = args.includes('--cover')
  const src = resolveSource(args)

  if (!src || !fs.existsSync(src)) {
    console.error(
      'No source image found. Pass a path (node scripts/prepare-icon.js my-icon.png) ' +
        'or drop one at resources/icon-source.png',
    )
    process.exit(1)
  }

  const img = await Jimp.read(src)
  const { width, height } = img.bitmap
  if (Math.max(width, height) < 512) {
    console.warn(
      `⚠ Source is only ${width}x${height}. Upscaling to ${SIZE}x${SIZE}; ` +
        'it may look soft. A 1024x1024 (or larger) source is recommended.',
    )
  }

  const out = path.join(resourcesDir, 'icon.png')

  if (cover) {
    // Fill the square and crop the overflow (centered).
    img.cover(SIZE, SIZE)
    await img.writeAsync(out)
  } else {
    // Pad: fit the whole icon, centered, on a transparent square.
    img.scaleToFit(SIZE, SIZE)
    const canvas = new Jimp(SIZE, SIZE, 0x00000000) // transparent RGBA
    const x = Math.round((SIZE - img.bitmap.width) / 2)
    const y = Math.round((SIZE - img.bitmap.height) / 2)
    canvas.composite(img, x, y)
    await canvas.writeAsync(out)
  }

  console.log(
    `✓ Wrote ${path.relative(process.cwd(), out)} — ${SIZE}x${SIZE} square ` +
      `(${cover ? 'cropped to fill' : 'padded'}, from ${width}x${height} ${path.basename(src)}).`,
  )
}

main().catch((err) => {
  console.error('Failed to prepare icon:', err)
  process.exit(1)
})
