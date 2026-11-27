# Arasz-Öntöde Squashliga

Vite + React + TypeScript alapú squash liga prototípus.

## 15. és 16. liga

A 15. liga lezárult, eredményei és játékosai az eredeti azonosítóikkal megmaradtak.
A liga történetének új oszlopa a mellékelt `16.arasz-öntöde liga.xlsx` munkafüzet
„Liga történelem” lapjának P oszlopából származik.

A 16. liga 5 csoportja, 41 nevezése és 148 mérkőzése a
`data/seasons/season-16.json` fájlban és a Supabase-adatbázisban található.
Az A–D ligák 7 hetesek, az E liga 9 hetes, minden héten egy pihenővel.
Az új bajnokság aktív, az eredménybeküldés megnyílt.
A szervező pontosítása alapján a B liga 8. játékosa Kovács László,
a C liga 1. játékosa Varga Lorena.
A C liga 8. nevezése Bernáth Norbert, az E liga 4. nevezése Hajba Zoé;
az eredeti munkafüzetek régi neveit az importáló ezekre javítja.

A két eredeti fájl a pontosított nevekkel újraolvasható:

```bash
python3 scripts/import-season-16.py "/útvonal/16.arasz-öntöde liga.xlsx" "/útvonal/Arasz_Ontode_16_kor_heti_beosztas.xlsx" --b-player "Kovács László"
npm run season:16
npm run season:16 -- --apply --activate
```

A `--b-player` lehet `Kovács László` vagy `Varga Lorena`; a másik név a C ligába kerül.
A kiolvasó nem módosítja az Excel-fájlokat. Ellenőrzi a névsort, az összes párosítást,
a heti ütközéseket és a pihenőket. A betöltő minden írás előtt helyi biztonsági
mentést készít a Gitből kizárt `.local/backups` könyvtárba. Újrafuttatáskor nem
állítja vissza a mérkőzések eredményeit, és a régi szezon játékosait sem helyezi át.
A korábban ideiglenes névvel létrehozott két nevezést az azonosítók megtartásával pontosítja.
A `--prepare-current` az új bajnokságot aktuálissá teszi, és lezárja a régi ligákat,
de az új ligákban nem nyitja meg az eredménybeküldést.

Ellenőrzés: `npm run test` (TypeScript, production build, útvonalak, sorsolás,
liga története, pontozás, többoldalas adatlekérés és adminimport).

## Játékos-adatlapok és új bajnokság indítása

- `/jatekosok`: játékoslista (aktuális szezon ligánként, vagy mindenki keresővel).
- `/jatekos/<azonosító>`: adatlap – karrier-összesítő, díjazott helyezések (a liga
  történeti táblájából), szezononkénti bontás helyezéssel, lenyitva a mérkőzésekkel.
  A tabellákban, eredményekben és a liga történetében a nevek erre linkelnek.
- Minden játékos egyedi, szezonokon átívelő azonosítót kap (`persons` tábla,
  pl. `nagy-zoltan`, `nagy-zoltan-2`). A `players` sorok továbbra is ligabeli
  nevezések, ezért a régi tabellák nem változnak.
- Admin → **Új bajnokság indítása**: a jelenlegi tabellákból feljutás/kiesés
  javaslat (határonként állítható), játékosok átrakása, új nevezők tömeges
  bemásolása (hasonló nevek esetén választani kell a meglévő játékosok közül),
  körmérkőzéses sorsolás, majd mentés egy tranzakcióban piszkozatként vagy
  azonnali indítással.
- Admin → **Játékos-azonosítók**: név és csak az adminban látható megkülönböztető
  megjegyzés szerkesztése, személyek összevonása, nevezés leválasztása.

Ehhez egyszer le kell futtatni a Supabase SQL Editorban a
`supabase/migrations/20261127_000019_persons_and_new_season.sql` fájlt. Előtte a
nyilvános adatlapok név alapján működnek, az admin új funkciói jelzik a hiányzó
frissítést.

### Játékosképek

- Az adatlapon kamera ikonos helykitöltő van; rákattintva bárki beküldhet képet
  (a nevével és a hozzájárulás megerősítésével). A böngésző 4:5 arányra vágja,
  640×800-ra kicsinyíti és JPEG-be menti, ez a metaadatokat (pl. GPS) is eltávolítja.
- A beküldött kép a privát `player-photo-submissions` tárolóba kerül, és csak az
  admin jóváhagyása után (Admin → **Játékosképek**) másolódik a nyilvános
  `player-photos` tárolóba. Ugyanitt lehet elutasítani vagy egy képet levenni.
- Visszaélés ellen: játékosonként legfeljebb 3, összesen 30 jóváhagyásra váró kép,
  képenként legfeljebb 3 MB, csak a kiadott feltöltési helyre lehet feltölteni.

Ehhez a `supabase/migrations/20261127_000020_player_photos.sql` fájlt kell lefuttatni
(a 000019 után).

### Piramis ranglista

- `/piramis`: kihívásos ranglista a táblázat szerinti piramisban (1 | 2–3 | 4–6 | …).
  Egy játékosra kattintva látszik, kit hívhat ki: a szám szerinti előzőt, vagy a
  felette lévő sorból azt, akinek a négyzete érinti (pl. 8 → 7, 4, 5).
- Bárki beküldheti a kihívásos meccs eredményét (3 nyert szettig, vagy „játék
  nélkül”, ha a kihívott 2 héten belül nem állt ki). Az admin jóváhagyja
  (Admin → **Piramis**); ha a kihívó nyert, a két játékos helyet cserél.
- Az admin ugyanott kézzel igazíthatja a sorrendet, kivehet játékost, és új
  belépőket tehet a lista aljára.
- A játékos-adatlapon külön „Piramis” blokk; a meccsek a karrier-összesítőbe
  beleszámítanak. Migráció: `supabase/migrations/20261127_000022_pyramid.sql`.

### Galéria

- Admin → **Galéria**: képek feltöltése a liga történeti oldalának galériájába
  (egyszerre többet is), ligához/szezonhoz rendelve, opcionális felirattal. A
  böngésző feltöltés előtt 2000 px-re kicsinyít és eltávolítja a helyadatokat.
  A feltöltött képek a régiek előtt jelennek meg; felirat, liga és törlés az
  adminban szerkeszthető. Migráció: `supabase/migrations/20261127_000023_gallery.sql`.

### Születési év

- Az adatlapon a „Születési év” sorban a játékos megadhatja az évét (csak az évet,
  hozzájárulással); az admin jóváhagyása után jelenik meg „1985 (idén 41 éves)”
  formában. Jóváhagyás: Admin → **Adatlap-beküldések**; közvetlen szerkesztés:
  Admin → **Játékos-azonosítók**. Migráció: `supabase/migrations/20261127_000024_birth_year.sql`.

## Biztonság és mentés

- **Admin = bejelentkezett felhasználó.** Az adatbázis minden bejelentkezett
  felhasználót adminnak tekint, ezért a Supabase-ben a regisztrációnak zárva kell
  lennie: Authentication → Sign In / Providers → „Allow new users to sign up” KI,
  és „Allow anonymous sign-ins” KI. Új admint a Supabase → Authentication → Users →
  „Add user” / „Invite” gombbal lehet felvenni.
- **Eredmény-jóváhagyás csak adminnak:** a `20261127_000021_admin_only_result_approval.sql`
  migrációt az új weboldal-kód kitétele UTÁN kell lefuttatni.
- **Biztonsági mentés:** az ingyenes Supabase csomag nem ment. A
  `.github/workflows/db-backup.yml` naponta titkosított mentést készít (90 napig
  megőrzi). Beállítás: GitHub → Settings → Secrets and variables → Actions →
  `SUPABASE_DB_URL` és `BACKUP_PASSPHRASE`; utána Actions → Adatbázis-mentés →
  „Run workflow” egy próbára. Nyilvános repóban az ütemezett futás 60 nap repó-
  inaktivitás után leáll; ilyenkor az Actions fülön újra kell engedélyezni.
- **Visszaállítás** (új vagy üres Supabase projektbe, a mentés letöltése után):

  ```bash
  gpg -d arasz-squash-db-ÉÉÉÉ-HH-NN.tar.gz.gpg | tar xz
  psql "$SUPABASE_DB_URL" -f backup/roles.sql -f backup/schema.sql -c 'SET session_replication_role = replica' -f backup/data.sql
  ```

  A játékosképek (Storage) nincsenek a mentésben; azokat a jóváhagyás előtti
  beküldőtől vagy a Storage felületről lehet pótolni.

## Futatás

1. Függőségek telepítése: `npm install`
2. Fejlesztői szerver indítása: `npm run dev`
3. Production build: `npm run build`

## Netlify megosztás

1. Futtasd le helyben az ellenőrzést: `npm run build`
2. Commitold a jelenlegi állapotot egy Git repositoryba.
3. Pushold fel GitHubra.
4. Netlifyban válaszd az `Add new site` > `Import an existing project` opciót.
5. Csatlakoztasd a GitHub repositoryt.
6. Build command: `npm run build`
7. Publish directory: `dist`
8. Deploy után küldd el a kapott Netlify URL-t a szervezőnek.

Megjegyzés: a `netlify.toml` már benne van a projektben, így a belső útvonalak, például a `/bajnoksag/...` oldalak közvetlen megnyitással is működni fognak.

## GitHub átadás

A projekt a meglévő [arasz-squash repó](https://github.com/szekeresmartin/arasz-squash)
`main` ágáról tölthető le. A korábban megadott hozzáférés továbbra is használható.
Meglévő munkapéldány frissítése és a feltölthető oldal elkészítése:

```bash
git pull --ff-only origin main
npm ci
npm run build
```

A build előtt a meglévő `.env` fájlban legyen beállítva a `VITE_SUPABASE_URL`
és a `VITE_SUPABASE_ANON_KEY`. Új munkapéldánynál az `.env.example` alapján
hozható létre a `.env`, a korábban átadott publikus konfigurációval.

A kész statikus weboldal a `dist/` mappában lesz; ez a mappa buildkor keletkezik,
és nincs verziókezelve. A tartalmát kell a meglévő webrootba másolni, hogy az
`index.html` közvetlenül az `assets/` mappa mellé kerüljön. Először az új assetek,
majd az `index.html` feltöltése javasolt. A meglévő szerverbeállítások és az
SPA-útvonalakhoz tartozó `index.html` fallback maradjon érvényben.

A 15. liga lezárása és a 16. liga aktiválása a meglévő Supabase-adatbázisban
már megtörtént. Ehhez a feltöltéshez csak a frontendet kell frissíteni;
az adatimportot és az adatbázis-inicializáló scripteket nem kell újra futtatni.
Feltöltés után a `/ligatortenet`, a `/bajnoksag/16-b-liga` és az eredménybeküldő
megnyitásával ellenőrizhető a frissítés.

### Mit kell nekik átadni

- a GitHub repository linkjét
- a `dist/` mappa tartalmát, ha nem GitHubról deployolnak
- a Supabase környezeti változókat:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
- a domainhez tartozó SPA rewrite szabályt, ha nem Netlify-t használnak

### Mit ne adj át

- `SUPABASE_SERVICE_ROLE_KEY`
- egyéb titkos kulcsokat, amelyek nem kellenek a frontend működéséhez

### Rövid átadási üzenet

```text
A projektet GitHubon át tudom adni, onnan le tudjátok húzni és a saját tárhelyetekre fel tudjátok tenni. A buildhez elég az npm install és az npm run build, a kész weboldal a dist mappában van. A működéshez még a Supabase URL és az anon kulcs szükséges. Ha nem Netlify-t használtok, akkor egy SPA rewrite szabály is kell, hogy a belső oldalak közvetlen megnyitásnál is működjenek.
```

## Supabase

A projekt már Supabase-re van kötve. Ehhez ez kell:

1. Hozd létre a `public.app_state` táblát a [supabase/schema.sql](/Users/szekeresmartin/Documents/arasz-squash/supabase/schema.sql) alapján.
2. Állítsd be a környezeti változókat:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. Netlify-on ugyanazokat az env változókat add meg a site beállításaiban.

Példa a jelenlegi projektre:

```text
VITE_SUPABASE_URL=https://fnikgmsyooyxhfvvfjeh.supabase.co
```

Megjegyzés:
- A jelenlegi implementáció közvetlenül a Supabase REST API-t használja.
- A publikus írások működéséhez RLS policy-ket is be kell kapcsolni a schema SQL-ben.
- Ha később erősebb jogosultságkezelés kell, érdemes külön admin auth réteget is tenni elé.
