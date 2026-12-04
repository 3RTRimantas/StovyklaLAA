# StovyklaLAA

Stovyklos veiklų kalendoriaus programėlė (iOS + Android), sukurta su Expo (React Native) ir Supabase.

## Funkcijos (dabartinis etapas)

- Prisijungimas su Google (per Supabase Auth)
- Prisijungimas prie stovyklos pagal pakvietimo kodą
- Dienos kalendorius su veiklų sąrašu (laikas, pavadinimas, vieta)
- Veiklos detalus peržiūros ekranas (aprašymas, nuotrauka)
- Dalyvavimo žymėjimas: Dalyvausiu / Nedalyvausiu + asmenų skaičius
- Vaidmenys: `participant` ir `organizer` (organizatoriaus režimas — kitame etape)

## Struktūra

- `src/app/` — ekranai (expo-router failų maršrutai)
- `src/lib/` — Supabase klientas, tipai, formatavimas
- `src/providers/` — sesijos ir stovyklos narystės būsena
- `supabase/migrations/` — duomenų bazės schema (RLS įjungtas)

## Aplinkos paruošimas

1. Sukurk nemokamą projektą https://supabase.com
2. Naujame projekte per „SQL Editor“ paleisk `supabase/migrations/0001_init.sql`, tada `supabase/migrations/0002_grant_camper_data_api_access.sql`. Veikiančiame projekte taikyk tik dar nepaleistas migracijas.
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

## Kitas etapai

- Organizatoriaus režimas: veiklų kūrimas / redagavimas, stovyklos nustatymai
- Pakvietimų siuntimas el. paštu
- Push primenimai (vakare apie rytojaus veiklas + 30 min prieš veiklą)
- Žinutės stovyklautojas ↔ organizatoriai
