// Local Supabase only: a planned post is stored without calling Instagram, and a second
// account cannot read the first account's draft.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

const url = process.env.SUPABASE_URL || 'http://127.0.0.1:54321'
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const photo = join(mkdtempSync(join(tmpdir(), 'nmobile-')), 'phone.png')
writeFileSync(
  photo,
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAGElEQVR4nGP8z8Dwn4EIwDiqEAYGBob4DAAAnQMD/8s1c0sAAAAASUVORK5CYII=',
    'base64',
  ),
)

async function userId(email) {
  const { data, error } = await service.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw error
  return data.users.find((u) => u.email === email)?.id
}

async function signUp(page, email, password) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Hyr' })).toBeVisible()
  await page.getByRole('button', { name: 'Nuk ke llogari? Regjistrohu' }).click()
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(password)
  await page.getByRole('button', { name: 'Regjistrohu', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mirë se erdhe' })).toBeVisible()
}

test('a second account cannot read the first account draft', async ({ page }) => {
  const email = `e2e-own-${Date.now()}@example.com`
  const password = 'e2e-password-123'
  const model = `Private ${Date.now()}`
  await signUp(page, email, password)
  const uid = await userId(email)

  await page.locator('input[type="file"]').first().setInputFiles(photo)
  await expect(page.getByText('Hapi 1 nga 5')).toBeVisible()
  await page.getByRole('button', { name: 'Detajet' }).click()
  await page.getByPlaceholder('p.sh. S26 Ultra').fill(model)
  await page.getByRole('button', { name: 'Ruaj si draft' }).click()
  await expect(page.getByText('U ruajt si draft')).toBeVisible()
  await expect
    .poll(
      async () =>
        (await service.from('posts').select('id').eq('user_id', uid).eq('model', model)).data
          ?.length,
    )
    .toBe(1)

  const anon = createClient(url, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const otherEmail = `e2e-other-${Date.now()}@example.com`
  const signed = await anon.auth.signUp({ email: otherEmail, password })
  expect(signed.error, signed.error?.message).toBeNull()
  const seen = await anon.from('posts').select('id, model')
  expect(seen.data ?? []).toEqual([])

  await page.getByRole('button', { name: 'Mbyll' }).click()
  await page.getByRole('button', { name: 'Cilësime' }).click()
  await page.getByRole('button', { name: 'Dil nga llogaria' }).click()
  await page.locator('input[type="email"]').fill(otherEmail)
  await page.locator('input[type="password"]').fill(password)
  await page.getByRole('button', { name: 'Hyr', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mirë se erdhe' })).toBeVisible()
  await page.getByRole('button', { name: 'Postimet' }).click()
  await expect(page.getByText(model)).toHaveCount(0)
})

test('Planifiko stores a scheduled post without calling Instagram', async ({ page }) => {
  const email = `e2e-plan-${Date.now()}@example.com`
  const password = 'e2e-password-123'
  const model = `Planned ${Date.now()}`
  await signUp(page, email, password)
  const uid = await userId(email)
  const linked = await service.from('instagram_accounts').insert({
    user_id: uid,
    ig_user_id: '17841400000000999',
    username: 'e2e_shop',
    access_token: 'not-sent-to-instagram',
    token_expires_at: new Date(Date.now() + 30 * 864e5).toISOString(),
    scopes: 'instagram_business_basic,instagram_business_content_publish',
  })
  expect(linked.error, linked.error?.message).toBeNull()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Mirë se erdhe' })).toBeVisible()

  await page.locator('input[type="file"]').first().setInputFiles(photo)
  await expect(page.getByText('Hapi 1 nga 5')).toBeVisible()
  await page.getByRole('button', { name: 'Detajet' }).click()
  await page.getByPlaceholder('p.sh. S26 Ultra').fill(model)
  await page.getByRole('button', { name: 'Vazhdo: Eksporto' }).click()
  await page.getByRole('button', { name: 'Planifiko postimin' }).click()
  await page.getByRole('button', { name: 'Planifiko', exact: true }).click()
  await expect(page.getByText(/U planifikua për/)).toBeVisible()

  await expect
    .poll(
      async () =>
        (
          await service
            .from('posts')
            .select('status')
            .eq('user_id', uid)
            .eq('model', model)
            .maybeSingle()
        ).data?.status,
    )
    .toBe('scheduled')
  const { data: planned } = await service
    .from('posts')
    .select('scheduled_at')
    .eq('user_id', uid)
    .eq('model', model)
    .maybeSingle()
  expect(planned.scheduled_at).toBeTruthy()
})
