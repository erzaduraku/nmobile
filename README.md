# N Mobile – Postime për Instagram

Aplikacion web (PWA) për dyqanin **N Mobile**: ngarko foton e telefonit, zgjidh Post/Story, template-in dhe temën, shkruaj çmimin dhe postoje në Instagram me caption të gatshëm – direkt nga aplikacioni, të planifikuar për një orë tjetër, ose me menynë e ndarjes së telefonit.

## Si ta nisësh (kompjuter)

Duhet Node.js 22.22.2+ ose 24.15+ (e kërkon `jsdom`, që përdoret nga testet).

```bash
npm install        # instalon paketat (vetëm herën e parë)
npm run dev        # nis aplikacionin për zhvillim → http://localhost:5173
npm run build      # krijon versionin final në folderin dist/
npm run preview    # shfaq versionin final → http://localhost:4173
npm run lint       # kontrolli i kodit (ESLint)
npm test           # testet e aplikacionit (Vitest)
```

Testet e serverit (edge functions) kërkojnë [Deno](https://deno.com) 2 dhe nuk e përdorin rrjetin real:

```bash
# në PowerShell: $env:DENO_NO_PACKAGE_JSON = 1, pastaj komanda deno
DENO_NO_PACKAGE_JSON=1 deno test --no-check --no-lock --allow-env --allow-read=supabase/functions supabase/functions/tests/
```

Të dyja grupet ekzekutohen edhe në GitHub Actions (`.github/workflows/ci.yml`).

Skripte për zhvillim (në `scripts/`, kërkojnë Google Chrome): `npm run icons` (ikonat e PWA-së), `npm run render-test` (PNG për çdo template × lloj × temë; `WHITE=1` / `NOPRICE=1` për variante), `node scripts/ui-screens.mjs` (pamje të ekraneve), `node scripts/logo-sheet.mjs` (fleta e logos).

Arkitektura: shiko `docs/ARCHITECTURE.md`. Instagrami: `docs/INSTAGRAM_SETUP.md`.

## Hyrja me llogari (Supabase)

Aplikacioni ka hyrje me email + fjalëkalim (Hyr / Regjistrohu / Harrova fjalëkalimin). Logoja dhe kontakti i dyqanit ruhen në llogari, që të jenë njësoj në çdo telefon (dhe ruhen edhe në pajisje si rezervë).

1. Krijo një projekt falas në https://supabase.com.
2. Te **SQL Editor → New query**, ngjit krejt përmbajtjen e `supabase/schema.sql` dhe shtyp **Run**. Krijohet tabela `shop_settings` me RLS (secili përdorues sheh vetëm të dhënat e veta) dhe bucket-i opsional `logos`.
3. Te **Project Settings → API** kopjo _Project URL_ dhe kodin _anon public_.
4. Kopjo `.env.example` si `.env.local` dhe plotësoji:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   ```
5. Te **Authentication → URL Configuration** vendos _Site URL_ adresën e aplikacionit (p.sh. `http://localhost:5173` ose linkun e Vercel), që linqet e emailit (konfirmimi, fjalëkalimi i ri) të kthehen te aplikacioni.
6. Rinise `npm run dev`. Në Vercel/Netlify shto të njëjtat dy variabla te _Environment Variables_.

**Migrimet e databazës:** ndryshimet e reja janë në `supabase/migrations/` (shiko `supabase/migrations/README.md`). `001_initial.sql` është kopje e `schema.sql` (tashmë i ekzekutuar) – ekzekuto me radhë vetëm skedarët e rinj, nga `002_posts.sql` deri te `017_scheduler_url.sql`. Para `017` duhet krijuar sekreti `project_url` në Vault (shpjegohet në krye të skedarit).

Pa `.env.local` aplikacioni prapë ndërtohet dhe punon: shfaq mesazhin “Hyrja nuk është konfiguruar” dhe lejon “Vazhdo pa llogari” (të dhënat ruhen vetëm në pajisje).

## Si ta instalosh në telefon

PWA instalohet vetëm përmes **HTTPS** (ose localhost).

1. **Rekomandohet:** publikoje falas në **Vercel** ose **Netlify** (lidh repon nga GitHub, ose tërhiq folderin `dist/` te app.netlify.com/drop). Merr një link `https://...`.
2. Hape linkun në telefon:
   - **Android (Chrome):** menyja ⋮ → _Shto në ekranin kryesor / Instalo aplikacionin_.
   - **iPhone (Safari):** butoni Shpërnda → _Shto në ekranin bazë_.
3. Për provë në të njëjtin rrjet Wi‑Fi: `npm run dev` dhe hap në telefon adresën `http://IP-e-kompjuterit:5173` (funksionon, por pa instalim PWA dhe pa menynë e ndarjes së telefonit, sepse këto kërkojnë HTTPS).

## Përdorimi

- **Kryefaqja** → butoni i madh **Krijo postim të ri** dhe postimet e fundit.
- Redaktori ka 5 hapa me shirit progresi dhe butonin **Vazhdo** poshtë: **Foto → Template → Tema → Detajet → Eksporto**.
- **Postimet** – historia (Edito / Fshi), postimet e planifikuara dhe statistikat e Instagramit. **Cilësime** – lidhja me Instagramin, logoja, kontakti i dyqanit, llogaria.

18 template (secili Post 1080×1350 dhe Story 1080×1920, me çdo temë): **Hero i kuq, E kuqe e plotë, Studio, Katalog i bardhë, Bento, Ofertë, Sot në stok, Diagonale, Detaj, Dy produkte, Çmimi si hero, Specifikime, Karta**, dhe grupi **Mbi foto** (fotoja mbush gjithë postimin, teksti del sipër saj): **Titull, Shirit, Minimal, Ofertë, Xham**.

Temat janë te `src/features/themes/data/themes.json` (Standard, Stinët, Festat); aplikacioni sugjeron temën sipas datës. Kontakti i dyqanit (telefon, WhatsApp, adresë, Instagram) vendoset te Cilësime.
Detajet: modeli (shkronjat rregullohen vetë, p.sh. “iphone 18 pro” → “iPhone 18 Pro”), çmimi (opsional), oferta (“20” → “-20%”), specifikat, info/garancion, teksti i butonit.

## Postimi në Instagram

Kur je i kyçur dhe e ke lidhur llogarinë profesionale të Instagramit te **Cilësime** (konfigurimi: `docs/INSTAGRAM_SETUP.md`), te hapi **Eksporto** ke:

- **Posto direkt (@llogaria)** – serveri e publikon foton menjëherë (Post ose Story). Nëse Instagrami nuk e përgatit foton brenda rreth 40 sekondave, nuk publikohet asgjë dhe del mesazh gabimi.
- **Planifiko** – zgjidh datën dhe orën, të paktën 10 minuta përpara. Serveri kontrollon çdo 5 minuta dhe i publikon postimet që u ka ardhur ora, edhe kur aplikacioni është i mbyllur. Te **Postimet → Të planifikuara** mund ta ndryshosh orën ose ta anulosh (kthehet në draft).
- Nëse një postim i planifikuar del **Dështoi**, arsyeja shkruhet poshtë tij. Kur shkruan “Postimi u ndërpre. Kontrollo Instagramin…”, shiko fillimisht në Instagram, sepse mund të ketë dalë.

## Shënime

- Pa llogari të lidhur, butoni “Posto në Instagram” hap menynë e ndarjes së telefonit me foton; zgjidh Instagram (Feed ose Story). Caption-i kopjohet automatikisht – ngjite në Instagram. Me llogari të lidhur, i njëjti buton quhet “Shpërndaj (menyja e telefonit)”.
- Nëse shfletuesi nuk e mbështet ndarjen e fotove, fotoja shkarkohet dhe caption-i kopjohet.

## Drafte dhe fushat e reja

- Te **Detajet**: Specifikat si fusha të veçanta (RAM, Memoria, Kamera, Bateria, Ekrani – zgjidh ose shkruaj; në foto dalin deri në 4 me ikonë). _Kodi i modelit_ (p.sh. A3717), _Versioni / Rajoni_ (CE me flamurin e BE-së, US, LL/A, JP, Global ose tekst tjetër) dhe _No Active_. Dalin në foto dhe në caption.
- Puna ruhet vetë si **draft** (ose me “Ruaj si draft”). Te **Postimet**: Të gjitha / Draftet / Të planifikuara (shfaqet kur ka të tilla) / Të postuara. Kur e shkarkon ose e ndan, drafti bëhet “Shkarkuar”; “Postuar” bëhet vetëm kur publikohet në Instagram nga aplikacioni.
- Ruhen deri në 5 drafte dhe 20 postime të publikuara për përdorues; kur shtohet një i ri, fshihet më i vjetri (nga aplikacioni, jo nga Instagrami).
- Pa llogari, ose kur serveri nuk arrihet, fotot ruhen në pajisje (IndexedDB) dhe lista e postimeve në localStorage.
- Në Supabase duhen ekzekutuar me radhë migrimet te `supabase/migrations/` (shiko `supabase/migrations/README.md`).
