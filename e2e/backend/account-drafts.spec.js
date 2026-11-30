// Full-stack flow against a local Supabase: sign up -> sign out -> sign in -> create a draft ->
// see it in the history -> delete it. The database and Storage are checked directly after each step.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

const db = createClient(
  process.env.SUPABASE_URL || 'http://127.0.0.1:54321',
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const photo = join(mkdtempSync(join(tmpdir(), 'nmobile-')), 'phone.png')
writeFileSync(
  photo,
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAGElEQVR4nGP8z8Dwn4EIwDiqEAYGBob4DAAAnQMD/8s1c0sAAAAASUVORK5CYII=',
    'base64',
  ),
)

const email = `e2e-${Date.now()}@example.com`
const password = 'e2e-password-123'
const model = `E2E Phone ${Date.now()}`

async function userId() {
  const { data, error } = await db.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw error
  return data.users.find((u) => u.email === email)?.id
}

test('sign up, sign in, save a draft on the server, view it and delete it', async ({ page }) => {
  // sign up
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Hyr' })).toBeVisible()
  await page.getByRole('button', { name: 'Nuk ke llogari? Regjistrohu' }).click()
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(password)
  await page.getByRole('button', { name: 'Regjistrohu', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mirë se erdhe' })).toBeVisible()
  const uid = await userId()
  expect(uid, 'the account exists in Supabase Auth').toBeTruthy()

  // sign out and sign in again
  await page.getByRole('button', { name: 'Cilësime' }).click()
  await page.getByRole('button', { name: 'Dil nga llogaria' }).click()
  await expect(page.getByRole('heading', { name: 'Hyr' })).toBeVisible()
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill('wrong-password')
  await page.getByRole('button', { name: 'Hyr', exact: true }).click()
  await expect(page.getByText('Email ose fjalëkalim i gabuar.')).toBeVisible()
  await page.locator('input[type="password"]').fill(password)
  await page.getByRole('button', { name: 'Hyr', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mirë se erdhe' })).toBeVisible()

  // create and save a draft
  await page.locator('input[type="file"]').first().setInputFiles(photo)
  await expect(page.getByText('Hapi 1 nga 5')).toBeVisible()
  await page.getByRole('button', { name: 'Detajet' }).click()
  await page.getByPlaceholder('p.sh. S26 Ultra').fill(model)
  await page.getByRole('button', { name: 'Ruaj si draft' }).click()
  await expect(page.getByText('U ruajt si draft')).toBeVisible()

  // the row and its files are on the server, owned by this user
  await expect
    .poll(
      async () =>
        (await db.from('posts').select('status').eq('user_id', uid).eq('model', model)).data?.[0]
          ?.status,
    )
    .toBe('draft')
  const {
    data: [row],
  } = await db
    .from('posts')
    .select('id, image_path, photo_path')
    .eq('user_id', uid)
    .eq('model', model)
  expect(row.image_path.startsWith(`${uid}/`)).toBe(true)
  const { data: files } = await db.storage.from('posts').list(uid)
  expect(files.map((f) => `${uid}/${f.name}`)).toContain(row.image_path)

  // view it in the history (loaded from Supabase)
  await page.getByRole('button', { name: 'Mbyll' }).click()
  await page.getByRole('button', { name: 'Postimet' }).click()
  await expect(page.getByText(model)).toBeVisible()
  await expect(page.getByText('Draft', { exact: true })).toBeVisible()

  // delete it: row and files are removed on the server
  await page.getByRole('button', { name: 'Fshi' }).first().click()
  await expect(page.getByText('Fshi draftin?')).toBeVisible()
  await page.getByRole('button', { name: 'Fshi', exact: true }).last().click()
  await expect(page.getByText(model)).toHaveCount(0)
  await expect
    .poll(async () => (await db.from('posts').select('id').eq('id', row.id)).data?.length)
    .toBe(0)
  await expect
    .poll(async () => (await db.storage.from('posts').list(uid)).data?.length ?? 0)
    .toBe(0)
})
