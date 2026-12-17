# Lietaus vaikų renginiai

Renginių ir veiklų kalendoriaus programėlė, sukurta su Expo (React Native) ir Supabase. Pagrindinės funkcijos išbandytos bandomajame „Android“ APK.

## Funkcijos (dabartinis etapas)

- Prisijungimas su Google (per Supabase Auth)
- Prisijungimas prie renginio pagal pakvietimo kodą
- Dienos kalendorius su veiklų sąrašu (laikas, pavadinimas, vieta)
- Veiklos detalus peržiūros ekranas (aprašymas, nuotrauka)
- Dalyvavimo žymėjimas, suaugusiųjų ir vaikų skaičiai bei kiekvieno vaiko amžius
- Organizatoriaus sritis: renginių kūrimas ir redagavimas, veiklų tvarkymas, privačios nuotraukos ir narių sąrašas
- Asmeniniai pakvietimai el. paštu. Organizatoriai kviečia dalyvius, renginio kūrėjas gali kviesti ir organizatorius

## Struktūra

- `src/app/` — ekranai (expo-router failų maršrutai)
- `src/lib/` — Supabase klientas, tipai, formatavimas
- `src/providers/` — sesijos ir narystės renginyje būsena
- `supabase/migrations/` — duomenų bazės schema (RLS įjungtas)

## Aplinkos paruošimas

1. Sukurk nemokamą projektą https://supabase.com
2. Naujame projekte per „SQL Editor“ numerių eilės tvarka paleisk `supabase/migrations/` failus. Veikiančiame projekte taikyk tik dar nepaleistas migracijas.
3. `Authentication > Providers > Google` — įjunk Google OAuth (reikia Google Cloud OAuth client, `Authorized redirect URI`: `https://<projektas>.supabase.co/auth/v1/callback`)
4. Nukopijuok `.env.example` į `.env` ir įrašyk `EXPO_PUBLIC_SUPABASE_URL` bei `EXPO_PUBLIC_SUPABASE_ANON_KEY`
5. `Authentication > URL Configuration > Redirect URLs` — pridėk `stovykla://auth/callback` programėlės kūrimo ir diegimo versijoms.

## Prisijungimo testavimas telefone

- Vietiniame „Android“ teste su „Expo Go“ naudok USB ryšį ir `adb reverse tcp:8082 tcp:8082`, jei „Expo“ serveris veikia per 8082 prievadą. Programėlę atverk per `exp://127.0.0.1:8082`. „Supabase“ priima grįžimo adresą `exp://127.0.0.1:8082/--/auth/callback`, o grįžimą tiesiai į vietinio tinklo IP, pvz. `exp://192.168.1.25:8082`, atmeta.
- „iPhone“ ir stabiliam „Google“ testavimui naudok programėlės kūrimo versiją (development build). Ji atveria `stovykla://auth/callback` įdiegtoje programėlėje.
- Kompiuteryje testuok su `npx expo start --web --localhost --port 3000` ir naršyklėje atverk `http://127.0.0.1:3000`.
- Diegiamą „Android“ testinį APK kurk su `npx eas-cli@latest build --platform android --profile preview`. „EAS“ aplinkoje `preview` nustatyk abu `EXPO_PUBLIC_SUPABASE_*` kintamuosius iš vietinio `.env`. APK turi JS paketą ir naudoja `stovykla://auth/callback`.
- Jei saugykla naudoja SHA-256 ir „EAS“ praneša, kad `gitCommitHash` turi būti 40 simbolių, prieš kūrimo komandą projekto kataloge paleisk `$env:EAS_NO_VCS = '1'` („PowerShell“). Tuomet „EAS“ įkels projekto archyvą pagal `.gitignore`.

## Komandos

```bash
npm install
npx expo start        # dev serveris (Expo Go arba emulatorius)
npx tsc --noEmit      # typecheck
npx expo lint         # lint
npx expo-doctor       # konfigūracijos patikra
```

## Organizatoriaus sritis

- Kalendoriuje atverk „Organizatoriaus sritis“, o veiklos ekrane rinkis „Redaguoti veiklą“. Veiklų laikas nustatomas pagal `Europe/Vilnius`.
- Veiklos „Dalyvių suvestinėje“ organizatoriai mato bendrą žmonių skaičių, suaugusiuosius ir vaikus pagal amžiaus grupes. „Registracijos“ rodo dalyvaujančių paskyrų el. paštus ir jų nurodytus skaičius. Ankstesnėse registracijose išsaugotas bendras žmonių skaičius rodomas kaip nepatikslintas.
- Kitą renginį pasirink per „Renginiai“. Organizatorius gali sukurti naują renginį ir ištrynus paskutinį organizuojamą renginį.
- Pakvietimą sukurk konkrečiam el. paštui ir išsiųsk jį per telefone atidarytą pašto programą. Pakvietimas galioja 7 dienas. Jei pašto programa neatveria nuorodos, gavėjas gali įvesti laiške pateiktą šešių simbolių kodą per „Įvesti pakvietimo kodą“ ir prisijungti su tuo pačiu el. paštu. Anksčiau išsiųstos nuorodos galioja iki jų galiojimo pabaigos.

## Slaptažodžio atkūrimo laiškas

Prijungus siunčiamųjų laiškų tiekėją per „Supabase“ nustatymus `Authentication > Emails > SMTP Settings`, nustatyk siuntėjo vardą „Lietaus vaikų renginiai“ ir naudok patvirtinto organizacijos domeno adresą. Skiltyje `Authentication > Emails > Reset password` įkelk [atkūrimo laiško šabloną](supabase/templates/recovery.html). Laiško tema „Lietaus vaikų renginiai – slaptažodžio atkūrimas“.

Tiekėjo nustatymuose naudok transakcinio pašto srautą ir išjunk atkūrimo nuorodų sekimą.

## Veiklų priminimai

„Android“ kalendoriuje pasirink „Priminimai“ → „Įjungti priminimus“ ir suteik leidimą rodyti pranešimus. Gaunami priminimai apie veiklas, pažymėtas „Dalyvausiu“. Rytojaus suvestinė siunčiama 20:00 Lietuvos laiku, o atskiras priminimas – likus 30 min.

Paleisk migraciją `0006_activity_push_reminders.sql`. Ji įjungia „Supabase Cron“ užduotį ir „Expo Push Service“ siuntimą. „Firebase“ projekto „Android“ programėlės identifikatorius turi būti `lt.stovyklalaa.app`. „Expo“ kūrimo aplinkoje naudok `GOOGLE_SERVICES_JSON` failo kintamąjį su programėlės `google-services.json`. To paties „Firebase“ projekto FCM V1 paslaugos paskyros raktas pridedamas „Expo“ projekto „Android“ skiltyje **Credentials**. Sukurk naują bandomąjį APK ir patikrink pranešimo gavimą įrenginyje.

## Žiniatinklio diegimas

- [Renginių portalas](https://event.abuklik.lt) iš tų pačių „Expo“ maršrutų naudoja tą patį „Supabase“ URL ir viešą `anon` arba `publishable` raktą kaip Android. Naudok `.env.example` kintamuosius kūrimo aplinkoje. Paslapčių nedėk į `EXPO_PUBLIC_*` kintamuosius.
- `npm run build:web` paruošia `dist/` su „Hostinger“ perrašymo taisykle tiesioginėms `/auth/callback`, `/invite` ir veiklų nuorodoms. Į `event.abuklik.lt` įkelk tik `dist/` turinį.
- Renginio ir kiekvienos veiklos vietų limitą organizatorius nustato jų redagavimo formose. Tuščias laukas reiškia neribotą vietų skaičių. Pakvietimo priėmimas rezervacijos nesukuria. Dalyvis pirmiausia registruoja visą grupę į renginį, vėliau veiklose pasirenka žmones iš tos registracijos.
- Naujiems renginio ir veiklos registracijos ekranams reikia migracijos `0014_event_and_activity_capacity.sql`. Ankstesnės veiklų registracijos išlieka veiklų suvestinėse. Renginio suvestinėje skaičiuojamos atskirai pateiktos renginio registracijos.
- „Supabase“ skiltyje **Authentication → URL Configuration** nustatyk `https://event.abuklik.lt` kaip **Site URL** ir pridėk `https://event.abuklik.lt/auth/callback` į **Redirect URLs**. Sąraše palik Android adresą `stovykla://auth/callback` arba jau naudojamą `stovykla://**`. Vietiniam naršyklės testui atskirai pridėk tikslų vietinį grįžimo adresą.
- Veikiančiame „Supabase“ projekte pritaikyk tik dar netaikytas `supabase/migrations/` migracijas. Migracijos `0007` ir `0008` prideda grupes, privačius pokalbius ir pakvietimų siuntimo būseną. `supabase/tests/event_portal.sql` testinėje duomenų bazėje patikrina dalyvio ir organizatoriaus prieigą, registracijos suvestinę, grupės keitimą, žinučių privatumą ir pakvietimų kodus. Testo įrašai atšaukiami su `ROLLBACK`.

### Pakvietimai

- Kvietimui įrašyk gavėjo vardą, pavardę ir el. paštą. Naršyklėje rinkis **Siųsti pakvietimą** arba **Paruošti rankiniam siuntimui**. Keliems gavėjams importuok UTF-8 CSV su stulpeliais `Vardas`, `Pavardė` ir `El. paštas` arba įklijuok adresus ir įrašyk trūkstamus vardus peržiūroje.
- Automatiniam siuntimui tame pačiame „Supabase“ projekte įdiek `send-event-invites` iš `supabase/functions/`. Jei diegi CLI, naudok `supabase functions deploy send-event-invites --project-ref <projekto-id> --no-verify-jwt`. Funkcija pati patikrina sesiją per „Supabase Auth“ ir organizatoriaus vaidmenį konkrečiame renginyje, todėl ji veikia ir su asimetriniais JWT raktais.
- Pritaikyk `0009_claim_invite_smtp_delivery.sql`. Ji apsaugo nuo pakartotinio laiško siuntimo, kol ankstesnio SMTP bandymo baigtis nežinoma.
- Pritaikius `0013_named_invitations_and_member_removal.sql`, kartu atnaujink `send-event-invites` ir klientus. Vardiniai pakvietimai įrašo gavėjo vardą ir pavardę į konkretaus renginio narystę. Ankstesnius pakvietimus galima priimti. Pašalinus narį jo ankstesni kvietimai atšaukiami, o narystę gali atkurti naujas asmeninis pakvietimas.
- Registracijos bei slaptažodžio atkūrimo laiškams „Supabase Auth“ prijunk `smtp.hostinger.com` per 465 prievadą. Naudotojas ir siuntėjo adresas yra `renginiai@abuklik.lt`. Automatiniai pakvietimai naudoja tą pačią dėžutę su slaptažodžiu iš „Supabase“ **Edge Function Secrets** kintamojo `HOSTINGER_SMTP_PASSWORD`. `EVENT_WEB_URL` pagal nutylėjimą yra `https://event.abuklik.lt`. Paskelbus Android programėlę, nustatyk `ANDROID_DOWNLOAD_URL` funkcijai ir `EXPO_PUBLIC_ANDROID_DOWNLOAD_URL` abiejų klientų kūrimui.

### Dalyvių grupės ir „Salesforce“

- Organizatoriai mato renginio dalyvius ir gali juos skirstyti į grupes. Vienas dalyvis turi vieną grupę tame renginyje. Dalyvis ir organizatorius mato to paties renginio privatų pokalbį abiejose versijose.
- „Salesforce“ importui numatytas pasirašytos sutarties įvykis su sutarties ir renginio identifikatoriais, kontaktiniu el. paštu, suaugusiųjų ir vaikų skaičiais bei vaikų amžiais. Renginio ir sutarties identifikatorių pora bus atnaujinimo raktas. Importuota sutartis nekeis organizatoriaus rankiniu būdu paskirtos grupės ir automatiškai neregistruos šeimos į atskiras veiklas.

### Renginio trynimas

- Pritaikyk `0010_delete_event.sql` ir įdiek funkciją `delete-event` su `--no-verify-jwt`. Funkcija pati patikrina prisijungusį naudotoją, o duomenų bazė – jo organizatoriaus vaidmenį renginyje ir tikslų pavadinimą. Nuotraukoms naudojama „Storage“ API. Jei šalinimas nutrūksta, `laa-event-photo-cleanup` pakartoja darbą iš privačios eilės.
- Migracija `0011_keep_event_creation_rights.sql` išsaugo organizatorių teisę kurti naujus renginius ištrynus renginį. Paskyrai, kuri dar iki šios migracijos prarado teisę, ją galima atkurti pridėjus patvirtintą buvusio organizatoriaus naudotojo ID į `camp_private.event_creators`.

### Vėlesni darbai

- Savaitės kalendorius, veiklų kopijavimas ir kelių veiklų redagavimas.
- Suvestinių eksportas į CSV ir slaptažodžio atkūrimas kitame įrenginyje.

### Leidimas

- Pirmajam leidimui ruošiama „Android“ programėlė, skirta „Google Play“.
- „iOS“ leidimą svarstyti, jei pasitvirtins poreikis ir bus galimybė išbandyti programėlę „iPhone“.
