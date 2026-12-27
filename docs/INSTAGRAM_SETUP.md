# Postimi direkt në Instagram – udhëzues hap pas hapi

Aplikacioni përdor API-në zyrtare **Instagram API with Instagram Login** (`graph.instagram.com`).
Çdo përdorues i aplikacionit e lidh **llogarinë e vet** të Instagramit te **Cilësime → Lidhe Instagramin**.
Tokeni ruhet vetëm në server (Supabase), shfletuesi nuk e sheh kurrë.

> Butoni i vjetër “Shpërndaj (menyja e telefonit)” mbetet gjithmonë si rezervë.

---

## 0. Çfarë të duhet

- Llogari Instagram **Profesionale** (Business ose Creator)
- Llogari Facebook (për Meta for Developers)
- Projekti Supabase (i konfiguruar sipas README-së kryesore)
- Aplikacioni i publikuar në **HTTPS** (p.sh. Vercel). **Meta nuk pranon `localhost` si adresë kthimi (redirect).**

## 1. Kthe Instagramin në llogari Profesionale

1. Instagram → Profili → ☰ → **Settings and privacy** → **Account type and tools**.
2. **Switch to professional account** → zgjidh **Business** (dyqan) ose **Creator**.
3. Zgjidh kategorinë (p.sh. _Electronics store_) dhe përfundo.

## 2. Publiko aplikacionin në Vercel (HTTPS)

1. Ngarko projektin në GitHub → https://vercel.com → **Add New Project** → zgjidh repon.
2. Te **Environment Variables** shto `VITE_SUPABASE_URL` dhe `VITE_SUPABASE_ANON_KEY` → **Deploy**.
3. Shëno adresën, p.sh. `https://nmobile.vercel.app/` – kjo është **Redirect URI** (me `/` në fund).

## 3. Krijo llogarinë e zhvilluesit dhe aplikacionin te Meta

1. Hap https://developers.facebook.com → **Get Started** → regjistrohu si zhvillues (verifiko telefonin/emailin).
2. **My Apps → Create App**.
3. Te _Use cases_ zgjidh **Manage messaging & content on Instagram** → Next.
4. Jepi emër (p.sh. “N Mobile Posts”), emailin e kontaktit → **Create app**.

## 4. Konfiguro produktin Instagram

1. Në panelin e aplikacionit: **Use cases → Customize** (te Instagram) ose **Instagram → API setup with Instagram login**.
2. Te _Permissions_ sigurohu që janë shtuar: `instagram_business_basic`, `instagram_business_content_publish` dhe `instagram_business_manage_insights` (statistikat). Aplikacioni i kërkon të treja kur lidhet llogaria.
3. Te **Set up Instagram business login → Business login settings**:
   - **OAuth redirect URIs**: `https://nmobile.vercel.app/` (saktësisht si në hapin 2) → **Save**.
4. Kopjo **Instagram App ID** dhe **Instagram App Secret** (te _App settings_ të seksionit Instagram).
   ⚠️ Përdor ID/Secret-in e **Instagramit**, jo atë të Facebook App-it.

## 5. Shto llogarinë si tester (Development mode)

Sa kohë aplikacioni është në **Development mode**, mund të lidhen **vetëm** llogaritë që kanë rol në aplikacion.

1. **App roles → Roles → Add People → Instagram Tester** → shkruaj emrin e llogarisë së Instagramit.
2. Në Instagram (web ose app): **Settings → Apps and websites → Tester invites** → **Accept**.
3. Përsërite për çdo llogari tjetër që do ta provojë (deri sa të marrësh App Review).

## 6. Instalo Supabase CLI dhe publiko funksionet

```bash
npm install -g supabase            # ose: npx supabase ...
supabase login
supabase link --project-ref XXXXXXXX   # ID-ja nga URL-ja e projektit
```

Te SQL Editor ekzekuto me radhë migrimet nga `supabase/migrations/` që nuk i ke ekzekutuar ende (lista: `supabase/migrations/README.md`). Për Instagramin duhen `003`, `006`, `010`, `011`, `012`, `014`, `015` dhe `017`.

**Para `017_scheduler_url.sql`** krijo një herë sekretin `project_url` në Vault, me adresën e projektit tënd (planifikuesi e lexon prej andej):

```sql
select vault.create_secret('https://XXXXXXXX.supabase.co', 'project_url', 'Supabase project URL for the scheduler');
```

Pa këtë sekret, `017` ndalet me gabim dhe nuk ndryshon asgjë. Sekretin `instagram_scheduler_secret` e krijon vetë `015`.

Vendos sekretet (vetëm në server):

```bash
supabase secrets set INSTAGRAM_APP_ID=123456789 INSTAGRAM_APP_SECRET=abc123... INSTAGRAM_REDIRECT_URI=https://nmobile.vercel.app/
```

Publiko funksionet:

```bash
supabase functions deploy instagram-oauth
supabase functions deploy instagram-publish
supabase functions deploy instagram-refresh
supabase functions deploy instagram-permalink
supabase functions deploy instagram-insights
supabase functions deploy instagram-media
supabase functions deploy instagram-scheduler
```

| Funksioni | Çka bën |
| --- | --- |
| `instagram-oauth` | përfundon lidhjen dhe ruan tokenin |
| `instagram-publish` | poston menjëherë (“Posto direkt”) |
| `instagram-refresh` | rifreskon tokenat që skadojnë brenda 10 ditëve (hapi 9) |
| `instagram-permalink` | gjen linqet që mungojnë të postimeve të publikuara |
| `instagram-insights` | lexon statistikat |
| `instagram-media` | liston çka është publikuar në llogari |
| `instagram-scheduler` | publikon postimet e planifikuara |

**Planifikuesi:** `pg_cron` e thërret `instagram-scheduler` çdo 5 minuta pa header `Authorization`; funksioni mbrohet nga `x-scheduler-secret`. Prandaj `supabase/config.toml` e ka `verify_jwt = false` për të. Bëje deploy nga folderi i projektit, që CLI ta lexojë këtë skedar. Nëse kontrolli JWT mbetet i ndezur, postimet e planifikuara nuk dalin.

Dy funksionet me AI (`generate-caption`, `analyze-ad`) nuk duhen për postim. Për to vendos edhe sekretin `GROQ_API_KEY` dhe bëju deploy njësoj.

## 7. Variablat e aplikacionit (Vercel dhe `.env.local`)

```
VITE_INSTAGRAM_APP_ID=123456789
VITE_INSTAGRAM_REDIRECT_URI=https://nmobile.vercel.app/
```

Ribëj **Deploy** në Vercel. (App ID është publik; **Secret-i nuk vendoset kurrë këtu.**)

## 8. Provoje

1. Hap aplikacionin → hyr → **Cilësime → Lidhe Instagramin** → lejo qasjen.
2. Kthehesh te aplikacioni dhe sheh `@llogaria`. Te **Posto** shfaqet **“Posto direkt (@llogaria)”**.
3. Te **Planifiko** zgjidh një orë të paktën 10 minuta përpara. Postimi del në kontrollin e parë pas asaj ore (çdo 5 minuta) dhe te **Postimet** bëhet “Postuar”.
4. Nëse del mesazhi “Nuk dihet nëse postimi doli” ose “Postimi u ndërpre”, kontrolloje Instagramin para se ta postosh sërish.
5. **Shkëput** e heq lidhjen (fshin tokenin nga databaza).

## 9. Rifreskimi i tokenit

Tokeni zgjat ~60 ditë dhe rifreskohet automatikisht kur aplikacioni ose planifikuesi e përdor dhe i kanë mbetur më pak se 10 ditë. Për siguri, planifiko `instagram-refresh` një herë në ditë:
Supabase → **Integrations → Cron** → job i ri → _HTTP request_ `POST https://XXXX.supabase.co/functions/v1/instagram-refresh` me header `Authorization: Bearer <SERVICE_ROLE_KEY>`.

## 10. Që çdo përdorues (jo vetëm testerët) të lidhet: App Review

1. **App settings → Basic**: plotëso Privacy Policy URL, Terms URL, ikonën, kategorinë, emailin.
2. **Business verification**: _Meta Business Suite → Settings → Security Center → Start verification_ (dokumente të biznesit: certifikata e regjistrimit, adresa, telefoni).
3. **App Review → Permissions and features**: kërko **Advanced Access** për `instagram_business_basic`, `instagram_business_content_publish` dhe `instagram_business_manage_insights`.
   - Shpjego përdorimin: “Pronari i dyqanit krijon postime nga fotot e produkteve dhe i publikon në llogarinë e vet. Statistikat e postimeve i shfaqen vetëm atij.”
   - Ngarko video (screencast) që tregon: hyrjen, Lidhe Instagramin, ekranin e lejeve, krijimin e postimit, publikimin dhe statistikat te **Postimet**.
4. Pas aprovimit: kalo aplikacionin në **Live mode** (çelësi lart në panel).

## Kufizime të Instagramit

- Maksimumi **25 postime në 24 orë** për llogari (përmes API-së).
- Vetëm **JPEG** (aplikacioni e konverton vetë); imazhi duhet të jetë në URL publike (bucket `ig-temp`, fshihet pas postimit).
- Raporti i fotos për Feed: nga 4:5 deri 1.91:1 → Post 1080×1350 (4:5) është në rregull.
- **Stories** mbështeten (1080×1920); caption-i nuk shfaqet te Story.
- Llogaritë personale (jo profesionale) nuk mund të lidhen.
