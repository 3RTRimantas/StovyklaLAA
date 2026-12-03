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
2. SQL Editor'e paleisk `supabase/migrations/0001_init.sql` turinį
3. `Authentication > Providers > Google` — įjunk Google OAuth (reikia Google Cloud OAuth client, `Authorized redirect URI`: `https://<projektas>.supabase.co/auth/v1/callback`)
4. Nukopijuok `.env.example` į `.env` ir įrašyk `EXPO_PUBLIC_SUPABASE_URL` bei `EXPO_PUBLIC_SUPABASE_ANON_KEY`
5. `Authentication > URL Configuration > Redirect URLs` — pridėk `stovykla://auth/callback` programėlės kūrimo ir diegimo versijoms.

## Prisijungimo testavimas telefone

- „Expo Go“ testuok su el. paštu ir slaptažodžiu. Jei reikia patvirtinti el. paštą, prie „Supabase“ `Redirect URLs` pridėk tikslų „Expo Go“ adresą su `/--/auth/callback` gale, pvz. `exp://192.168.1.25:8081/--/auth/callback`. Adresą iki `/--/` rodo `npx expo start`. Pridėjęs adresą, išsiųsk naują patvirtinimo laišką programėlėje.
- „Google“ prisijungimą telefone testuok su programėlės kūrimo versija (development build). Ji atveria `stovykla://auth/callback` įdiegtoje programėlėje.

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
