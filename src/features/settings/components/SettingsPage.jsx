import { useInstagramStore } from '@/features/instagram/store/instagramStore.js'
import { useSettingsStore } from '@/features/settings/store/settingsStore.js'
import { useAuthStore } from '@/features/auth/store/authStore.js'
import { useState } from 'react'
import { LogOut, Upload, RotateCcw, Zap, Unlink, CheckCircle2, CircleAlert, Loader2 } from 'lucide-react'
import Logo from '@/components/ui/Logo.jsx'
import BusyOverlay from '@/components/ui/BusyOverlay.jsx'
import { igReady, startInstagramLogin, disconnectInstagram } from '@/features/instagram/api/instagram.js'
import { supabase, supabaseReady } from '@/lib/supabase/client.js'
import { readFile, shrink } from '@/lib/image/imageUtils.js'

// Settings page: Instagram connection card, logo, account.
export default function SettingsPage() {
  const ig = useInstagramStore((s) => s.ig),
    setIg = useInstagramStore((s) => s.setIg),
    igLoading = useInstagramStore((s) => s.igLoading),
    igConnecting = useInstagramStore((s) => s.igConnecting)
  const logoUrl = useSettingsStore((s) => s.logoUrl),
    setLogoUrl = useSettingsStore((s) => s.setLogoUrl),
    contact = useSettingsStore((s) => s.contact),
    setContact = useSettingsStore((s) => s.setContact)
  const user = useAuthStore((s) => s.user)
  const [logoBusy, setLogoBusy] = useState(false)
  const [discBusy, setDiscBusy] = useState(false)
  const [outBusy, setOutBusy] = useState(false)
  return (
    <div className="space-y-5">
      {igConnecting && <BusyOverlay text="Po lidhet Instagrami…" />}
      <h1 className="text-2xl font-extrabold">Cilësime</h1>

      <section className={`rounded-3xl p-5 border-2 ${ig ? 'border-green-200 bg-green-50' : 'border-brand/30 bg-brand-soft'}`}>
        <div className="flex items-center gap-3">
          <div className={`w-12 h-12 rounded-2xl grid place-items-center ${ig ? 'bg-green-600' : 'bg-brand'} text-white`}>
            <Zap />
          </div>
          <div className="flex-1">
            <div className="font-extrabold text-lg">Instagram</div>
            <div className="text-sm flex items-center gap-1">
              {igLoading && !ig ? (
                <Loader2 size={15} className="animate-spin text-brand" aria-label="Duke u ngarkuar" />
              ) : ig ? (
                <>
                  <CheckCircle2 size={15} className="text-green-700" /> I lidhur si <b>@{ig.username}</b>
                </>
              ) : (
                <>
                  <CircleAlert size={15} className="text-brand" /> Jo i lidhur
                </>
              )}
            </div>
          </div>
        </div>
        <p className="text-sm text-neutral-600 mt-3">
          {ig ? 'Postimet publikohen direkt në këtë llogari me butonin “Posto direkt”.' : 'Lidhe llogarinë profesionale të Instagramit për të postuar direkt nga aplikacioni.'}
        </p>
        <div className="mt-4">
          {!user ? (
            <p className="text-sm text-neutral-500">Hyr në llogari për të lidhur Instagramin.</p>
          ) : ig ? (
            <button
              className="btn-light flex items-center justify-center gap-2"
              disabled={discBusy}
              onClick={async () => {
                setDiscBusy(true)
                try {
                  await disconnectInstagram(user.id)
                  setIg(null)
                } finally {
                  setDiscBusy(false)
                }
              }}
            >
              {discBusy ? <Loader2 size={18} className="animate-spin" /> : <Unlink size={18} />} Shkëput
            </button>
          ) : (
            <button className="btn-red flex items-center justify-center gap-2" disabled={!igReady || igLoading} onClick={startInstagramLogin}>
              <Zap size={20} /> Lidhe Instagramin
            </button>
          )}
          {user && !ig && !igReady && <p className="text-xs text-neutral-500 mt-2">Mungon VITE_INSTAGRAM_APP_ID – shiko docs/INSTAGRAM_SETUP.md.</p>}
        </div>
      </section>

      <section>
        <div className="label">Logoja</div>
        <div className="flex items-center gap-4 p-4 rounded-2xl bg-neutral-50">
          <Logo size={40} custom={logoUrl} />
        </div>
        <div className="grid grid-cols-2 gap-3 mt-3">
          <label className={`btn-light text-base cursor-pointer flex items-center justify-center gap-2 ${logoBusy ? 'opacity-50 pointer-events-none' : ''}`}>
            {logoBusy ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />} Ngarko logon
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={logoBusy}
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                setLogoBusy(true)
                try {
                  setLogoUrl(await shrink(await readFile(f)))
                } finally {
                  setLogoBusy(false)
                }
              }}
            />
          </label>
          <button className="btn-light text-base flex items-center justify-center gap-2" disabled={!logoUrl} onClick={() => setLogoUrl('')}>
            <RotateCcw size={18} /> Standarde
          </button>
        </div>
        <p className="text-xs text-neutral-500 mt-2">Këshillë: përdor PNG me sfond transparent. Ruhet automatikisht.</p>
      </section>

      <section>
        <div className="label">Kontakti i dyqanit (opsional)</div>
        <p className="text-xs text-neutral-500 mb-2">Shfaqet poshtë në template-t e reja dhe në fund të caption-it. Bosh = nuk shfaqet.</p>
        <div className="space-y-2">
          {[
            ['phone', 'Telefoni', 'p.sh. 044 123 456', 'tel'],
            ['whatsapp', 'WhatsApp', 'p.sh. 044 123 456', 'tel'],
            ['address', 'Adresa', 'p.sh. Rr. Nëna Terezë, Prishtinë', 'text'],
            ['instagram', 'Instagram', 'p.sh. nmobile', 'text'],
          ].map(([k, l, ph, t]) => (
            <div key={k}>
              <label className="label">{l}</label>
              <input className="field" type={t} value={contact[k]} onChange={(e) => setContact(k, k === 'instagram' ? e.target.value.replace(/^@/, '') : e.target.value)} placeholder={ph} />
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="label">Llogaria</div>
        {user ? (
          <>
            <p className="text-sm text-neutral-600 mb-3">
              I kyçur si <b>{user.email}</b>
            </p>
            <button
              className="btn-light flex items-center justify-center gap-2 text-brand"
              disabled={outBusy}
              onClick={async () => {
                setOutBusy(true)
                try {
                  await supabase.auth.signOut()
                } finally {
                  setOutBusy(false)
                }
              }}
            >
              {outBusy ? <Loader2 size={20} className="animate-spin" /> : <LogOut size={20} />} Dil nga llogaria
            </button>
          </>
        ) : (
          <p className="text-sm text-neutral-500">{supabaseReady ? '' : 'Je në modalitetin pa llogari. Të dhënat ruhen vetëm në këtë pajisje.'}</p>
        )}
      </section>
    </div>
  )
}
