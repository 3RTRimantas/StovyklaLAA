# Lietaus vaikų renginiai

Stovyklos veiklų kalendoriaus programėlė, sukurta su Expo (React Native) ir Supabase. Pagrindinės funkcijos išbandytos bandomajame „Android“ APK.

## Funkcijos (dabartinis etapas)

- Prisijungimas su Google (per Supabase Auth)
- Prisijungimas prie stovyklos pagal pakvietimo kodą
- Dienos kalendorius su veiklų sąrašu (laikas, pavadinimas, vieta)
- Veiklos detalus peržiūros ekranas (aprašymas, nuotrauka)
- Dalyvavimo žymėjimas, suaugusiųjų ir vaikų skaičiai bei kiekvieno vaiko amžius
- Organizatoriaus sritis: stovyklų kūrimas ir redagavimas, veiklų tvarkymas, privačios nuotraukos ir narių sąrašas
- Asmeniniai pakvietimai el. paštu. Organizatoriai kviečia dalyvius, stovyklos kūrėjas gali kviesti ir organizatorius

## Struktūra

- `src/app/` — ekranai (expo-router failų maršrutai)
- `src/lib/` — Supabase klientas, tipai, formatavimas
- `src/providers/` — sesijos ir stovyklos narystės būsena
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
- Kitą stovyklą pasirink per „Renginiai“. Naują stovyklą gali sukurti paskyra, kuri jau turi organizatoriaus vaidmenį.
- Pakvietimą sukurk konkrečiam el. paštui ir išsiųsk jį per telefone atidarytą pašto programą. Pakvietimas galioja 7 dienas. Jei pašto programa neatveria nuorodos, gavėjas gali įvesti laiške pateiktą šešių simbolių kodą per „Įvesti pakvietimo kodą“ ir prisijungti su tuo pačiu el. paštu. Anksčiau išsiųstos nuorodos galioja iki jų galiojimo pabaigos.

## Slaptažodžio atkūrimo laiškas

Prijungus siunčiamųjų laiškų tiekėją per „Supabase“ nustatymus `Authentication > Emails > SMTP Settings`, nustatyk siuntėjo vardą „Lietaus vaikų renginiai“ ir naudok patvirtinto organizacijos domeno adresą. Skiltyje `Authentication > Emails > Reset password` įkelk [atkūrimo laiško šabloną](supabase/templates/recovery.html). Laiško tema „Lietaus vaikų renginiai – slaptažodžio atkūrimas“.

Tiekėjo nustatymuose naudok transakcinio pašto srautą ir išjunk atkūrimo nuorodų sekimą.

## Veiklų priminimai

„Android“ kalendoriuje pasirink „Priminimai“ → „Įjungti priminimus“ ir suteik leidimą rodyti pranešimus. Gaunami priminimai apie veiklas, pažymėtas „Dalyvausiu“. Rytojaus suvestinė siunčiama 20:00 Lietuvos laiku, o atskiras priminimas – likus 30 min.

Paleisk migraciją `0006_activity_push_reminders.sql`. Ji įjungia „Supabase Cron“ užduotį ir „Expo Push Service“ siuntimą. „Firebase“ projekto „Android“ programėlės identifikatorius turi būti `lt.stovyklalaa.app`. „Expo“ kūrimo aplinkoje naudok `GOOGLE_SERVICES_JSON` failo kintamąjį su programėlės `google-services.json`. To paties „Firebase“ projekto FCM V1 paslaugos paskyros raktas pridedamas „Expo“ projekto „Android“ skiltyje **Credentials**. Sukurk naują bandomąjį APK ir patikrink pranešimo gavimą įrenginyje.

## Vėlesni darbai
- Žinutės tarp stovyklautojo ir organizatorių.
- Smulkius išvaizdos pakeitimus atlikti užbaigus funkcionalumą.

### Žiniatinklio versija

- Ta pati paskyra ir „Supabase“ duomenys telefone bei naršyklėje. Dalyviai naršyklėje gali priimti pakvietimą, peržiūrėti kalendorių, registruotis į veiklas, matyti savo veiklas, gauti priminimus ir susirašinėti su organizatoriais.
- Organizatoriai naršyklėje gali valdyti stovyklas, veiklas, dalyvius, pakvietimus ir žinutes. Papildomi įrankiai kompiuteriui apima savaitės kalendorių, veiklų kopijavimą į kitas dienas, kelių veiklų redagavimą ir pakvietimų būsenų peržiūrą.
- Organizatorius gali įklijuoti el. pašto adresų sąrašą arba jį importuoti iš CSV. Pasirinktai stovyklai sukuriami asmeniniai pakvietimai. Prieš kuriant pakvietimus parodomi negaliojantys ir pasikartojantys adresai.
- Pakvietimo laiške aiškiai nurodoma, kas ir į kurią stovyklą kviečia, pateikiama prisijungimo nuoroda ir išskirtas pakvietimo kodas. Atsisiuntimo nuoroda į laišką įtraukiama, kai programėlės kūrimo aplinkoje nustatytas `EXPO_PUBLIC_ANDROID_DOWNLOAD_URL` su „Google Play“ arba bandomosios „Android“ versijos HTTPS adresu.
- Dalyvių suvestinių filtravimas pagal stovyklą, datą ir veiklą. Bendrų skaičių bei vaikų amžiaus grupių suvestinių eksportas į CSV.
- Slaptažodžio atkūrimo laišką nukreipti į HTTPS slaptažodžio keitimo puslapį. Atkūrimui kitame įrenginyje numatyti vienkartinio kodo patvirtinimą tame puslapyje.
- Pradžioje pritaikyti dalyvio ekranus naršyklei ir prijungti prisijungimą bei pakvietimus prie HTTPS adreso. Tada plėsti organizatoriaus įrankius. Abiejose versijose taikomos tos pačios stovyklos vaidmenų ir prieigos taisyklės.

### Dalyvių grupės ir „Salesforce“

- Organizatoriai žiniatinklyje mato į renginį užsiregistravusias šeimas ir gali jas paskirstyti į grupes.
- Vėliau prijungti pasirašytos sutarties įvykį iš esamo „Salesforce“ proceso. Perduoti sutarties ir renginio identifikatorius, kontaktinį el. paštą, suaugusiųjų ir vaikų skaičius bei vaikų amžių. Pakartotinis to paties sutarties įvykio perdavimas atnaujina registraciją.

### Leidimas

- Pirmajam leidimui ruošiama „Android“ programėlė, skirta „Google Play“.
- „iOS“ leidimą svarstyti, jei pasitvirtins poreikis ir bus galimybė išbandyti programėlę „iPhone“.
