#!/usr/bin/env node
'use strict'

// Provisions a NudgePeek backend against your own Supabase project in one shot:
// applies the SQL schema (tables, RLS, storage, cron) and sets the two Auth
// settings the app needs. See SUPABASE_SETUP.md.
//
// Usage:
//   npm run db:setup        # apply supabase/schema.sql (idempotent — safe to re-run)
//   npm run db:reset        # nuke everything, then rebuild the schema
//   npm run db:nuke         # nuke everything and stop (no rebuild)
//
// Required env (from .env or the environment):
//   SUPABASE_DB_URL       Postgres connection string, SESSION mode (port 5432),
//                         NOT the transaction pooler (6543). From the dashboard:
//                         Settings → Database → Connection string → URI.
// Optional env:
//   SUPABASE_ACCESS_TOKEN     Personal token (https://supabase.com/dashboard/account/tokens).
//                             Needed only to auto-apply the Auth settings via the
//                             Management API; without it they're left as a reminder.
//   SUPABASE_SERVICE_ROLE_KEY service_role secret (Settings → API). REQUIRED for
//                             db:reset and db:nuke (used to delete the photo files
//                             from storage). Not used by db:setup.
//   SUPABASE_PROJECT_REF      Project ref for the Management API call. Auto-derived
//                             from VITE_SUPABASE_URL / SUPABASE_DB_URL if omitted.
//   VITE_SUPABASE_URL         Used to derive the project ref / Storage URL when unset.

const fs = require('fs')
const path = require('path')
require('dotenv').config()
const { Client } = require('pg')

const supabaseDir = path.resolve(__dirname, '..', 'supabase')
const args = process.argv.slice(2)
const nuke = args.includes('--nuke')
// --reset and --nuke both tear down first; only --reset rebuilds afterwards.
const teardown = nuke || args.includes('--reset')

function fail(message) {
  console.error(`\n✗ ${message}\n`)
  process.exit(1)
}

function deriveProjectRef(dbUrl) {
  if (process.env.SUPABASE_PROJECT_REF) return process.env.SUPABASE_PROJECT_REF
  // VITE_SUPABASE_URL → https://<ref>.supabase.co
  const apiUrl = process.env.VITE_SUPABASE_URL
  if (apiUrl) {
    const m = apiUrl.match(/https?:\/\/([a-z0-9]+)\.supabase\.(co|in|net)/i)
    if (m) return m[1]
  }
  // SUPABASE_DB_URL host → db.<ref>.supabase.co  (or <ref>.pooler.supabase.com)
  try {
    const host = new URL(dbUrl).hostname
    const direct = host.match(/^db\.([a-z0-9]+)\.supabase\./i)
    if (direct) return direct[1]
    const pooler = host.match(/^([a-z0-9]+)\./i)
    if (pooler && !/^(aws|db)$/i.test(pooler[1])) return pooler[1]
  } catch {
    // fall through
  }
  return null
}

function projectUrl(ref) {
  return process.env.VITE_SUPABASE_URL || (ref ? `https://${ref}.supabase.co` : null)
}

// Delete every object in the `photos` bucket (the encrypted photo files). The
// DB teardown only drops the metadata rows; this clears the actual storage.
// db:reset / db:nuke require SUPABASE_SERVICE_ROLE_KEY (checked up front), so the
// key is guaranteed here.
async function emptyPhotoBucket(ref) {
  const url = projectUrl(ref)
  if (!url) {
    fail(
      'Could not determine the project URL to empty the photos bucket.\n' +
        '  Set VITE_SUPABASE_URL (or SUPABASE_PROJECT_REF) and re-run.',
    )
  }
  const { createClient } = require('@supabase/supabase-js')
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  })
  const { error } = await admin.storage.emptyBucket('photos')
  if (error) {
    // A missing bucket (fresh project) is fine; anything else is worth showing.
    console.log(`⚠ Could not empty the photos bucket: ${error.message}`)
    return
  }
  console.log('✓ Emptied the photos storage bucket')
}

async function runSqlFile(client, file) {
  const sql = fs.readFileSync(path.join(supabaseDir, file), 'utf-8')
  // One query: the simple-query protocol runs all ;-separated statements in an
  // implicit transaction and handles $$-quoted function bodies.
  await client.query(sql)
}

async function applyAuthSettings(ref) {
  const token = process.env.SUPABASE_ACCESS_TOKEN
  if (!token) {
    console.log(
      '\n⚠ Auth settings not applied (no SUPABASE_ACCESS_TOKEN).\n' +
        '  Set them manually in the dashboard → Authentication → Sign In / Providers → Email:\n' +
        '    • Allow new users to sign up: ON\n' +
        '    • Confirm email: OFF',
    )
    return
  }
  if (!ref) {
    console.log(
      '\n⚠ Auth settings not applied: could not determine the project ref.\n' +
        '  Set SUPABASE_PROJECT_REF (or VITE_SUPABASE_URL) and re-run, or toggle\n' +
        '  signups-on / confirm-email-off manually in the dashboard.',
    )
    return
  }

  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    // disable_signup:false → signups allowed; mailer_autoconfirm:true → no email confirmation.
    body: JSON.stringify({ disable_signup: false, mailer_autoconfirm: true }),
  })
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    fail(`Management API auth update failed (${res.status}): ${detail}`)
  }
  console.log('✓ Auth settings applied (signups on, email confirmation off)')
}

async function main() {
  const dbUrl = process.env.SUPABASE_DB_URL
  if (!dbUrl) {
    fail(
      'SUPABASE_DB_URL is not set.\n' +
        '  Copy .env.example to .env and paste your Postgres connection string from\n' +
        '  Supabase → Settings → Database → Connection string → URI.\n' +
        '  Use the SESSION connection (port 5432), not the transaction pooler (6543).',
    )
  }
  if (/:6543\b/.test(dbUrl)) {
    fail(
      'SUPABASE_DB_URL points at the transaction pooler (port 6543), which cannot run\n' +
        '  the schema. Use the session connection (port 5432) instead.',
    )
  }
  if (teardown && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    fail(
      'db:reset / db:nuke require SUPABASE_SERVICE_ROLE_KEY so they can delete the\n' +
        '  photo files from storage (not just the database rows). Add it to .env from\n' +
        '  Supabase → Settings → API → service_role secret, then re-run.\n' +
        '  (db:setup does not need this key.)',
    )
  }

  const client = new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } })
  await client.connect()
  try {
    if (teardown) {
      console.log('• Tearing down (dropping all NudgePeek objects)…')
      await runSqlFile(client, 'reset.sql')
      console.log('✓ Teardown complete')
    }
    if (!nuke) {
      console.log('• Applying schema…')
      await runSqlFile(client, 'schema.sql')
      console.log('✓ Schema applied (tables, RLS, storage bucket, cron, pg_cron)')
    }
  } finally {
    await client.end()
  }

  const ref = deriveProjectRef(dbUrl)
  if (teardown) await emptyPhotoBucket(ref)
  if (!nuke) await applyAuthSettings(ref)

  if (nuke) {
    console.log('\n✓ Nuked. Database objects, auth users, and photo files are gone.')
    console.log('  Run `npm run db:setup` to provision a fresh backend.')
  } else {
    console.log('\n✓ Done. Share your Project URL + anon key with anyone running the app.')
  }
}

main().catch((err) => fail(err.message || String(err)))
