# Meble – projekty

Strona do prowadzenia projektów meblowych: rzuty pięter z pinezkami, meble z listą zadań do odhaczania,
osoby, godziny, uwagi ze zdjęciami i raporty. Dane trzyma **Supabase** (baza, logowanie, zdjęcia),
stronę serwuje **Netlify** prosto z tego repozytorium. Każdy push do gałęzi `main` = nowa wersja strony w 1–2 minuty.

## Role

| | Administrator | Wykonawca | Klient |
|---|---|---|---|
| Widzi projekty | wszystkie | tylko swoje | tylko swoje |
| Projekty, piętra, mieszkania, meble, osoby, dostęp | ✓ | – | – |
| Przypisanie osoby do zadania | ✓ | – | – |
| Odhaczanie, n/d, data startu, godziny | ✓ | ✓ | – |
| Zgłaszanie nowych zadań do mebla | ✓ | – | ✓ (oznaczone „od klienta”) |
| Uwagi ze zdjęciem | ✓ | ✓ | ✓ |
| Zamykanie uwag („załatwione”) | ✓ | ✓ | – |
| Zdjęcia mebli | ✓ | ✓ | podgląd |
| Raporty (druk / PDF / CSV) | ✓ | ✓ | ✓ |

Uprawnienia pilnuje baza (Row Level Security + triggery w `supabase/migrations/001_schema.sql`),
więc nie da się ich obejść z przeglądarki.

## Pierwsze uruchomienie (ok. 15 minut)

### 1. Supabase
1. Załóż konto na <https://supabase.com> (najprościej „Continue with GitHub”) → **New project**, region **Central EU (Frankfurt)**. Zapisz hasło do bazy.
2. Menu **SQL Editor** → **New query** → wklej całą zawartość pliku i kliknij **Run**, po kolei:
   1. `supabase/migrations/001_schema.sql`
   2. `supabase/seed/00_admin.sql` – administrator: tomasz.radczuk@gmail.com
   3. `supabase/seed/stach48.sql` – projekt Stachiewicza 48 (31 mieszkań, w każdym aneks kuchenny i szafa ubraniowa)
3. **Authentication → Sign In / Providers → Email**: zostaw włączone. Jeśli nie chcesz, żeby nowe konta musiały potwierdzać e-mail, wyłącz **Confirm email** (wygodniej przy pracownikach i klientach – i tak nikt nic nie zobaczy, dopóki nie dodasz go do projektu).
4. **Project Settings → API** (lub **Data API / API Keys**): skopiuj **Project URL** i klucz **anon / publishable**. Wklej je do `config.js` (albo podeślij Claude – wrzuci do repo).

> Wbudowana poczta Supabase wysyła tylko kilka e-maili na godzinę. Dlatego domyślnie logujemy się **hasłem**
> („Załóż konto z hasłem”). Link na e-mail też działa, ale przy wielu osobach warto później podpiąć własny SMTP
> (Authentication → Emails → SMTP Settings, np. Resend lub skrzynka firmowa).

### 2. Netlify
1. <https://app.netlify.com> → logowanie przez GitHub → **Add new site → Import an existing project → GitHub** → wybierz to repozytorium.
2. Build command: *puste*, Publish directory: `.` (plik `netlify.toml` ustawia to sam) → **Deploy**.
3. Dostajesz adres `https://cos-tam.netlify.app`. Własna domena: **Domain management → Add a domain**.
4. Wróć do Supabase → **Authentication → URL Configuration**: wpisz ten adres w **Site URL** i dodaj go w **Redirect URLs**.

### 3. Pierwsze logowanie
Wejdź na stronę → wpisz swój e-mail i hasło → **Załóż konto z hasłem** → zaloguj się. Jako administrator widzisz wszystkie projekty.

## Codzienna praca

- **Dodanie osoby z dostępem**: projekt → **Ustawienia → Dostęp** → e-mail + rola. Przekaż jej adres strony; zakłada konto tym samym e-mailem.
- **Wykonawca w „Moje zadania”**: w **Osoby i godziny** dodaj osobę z tym samym e-mailem i przypisuj jej zadania.
- **Podwykonawca bez konta** (np. elektryk): dodaj osobę bez e-maila – możesz jej przypisywać zadania i liczyć godziny.
- **Nowy projekt**: z listy projektów („Nowy projekt”) → Ustawienia → piętra z rzutem (JPG/PNG) → w Rzutach „Edytuj pinezki” i klikaj, gdzie są mieszkania. Albo wyślij rzuty (także PDF) do Claude – doda je do repo razem z plikiem SQL.
- **Szablony zadań** (Ustawienia → Szablony zadań): domyślny dla projektu i osobne dla mebli o danej nazwie (np. „Szafa ubraniowa”).
- **Raport**: zakładka **Raport** → zakres (projekt / piętro / mieszkanie / osoba) i okres → **Utwórz raport** → **Drukuj / PDF** albo **Pobierz CSV** (otwiera się w Excelu).

## Zmiany i kolejne wersje

- Kod strony: zmiany trafiają do gałęzi `main` → Netlify publikuje automatycznie. Poprzednią wersję przywrócisz w Netlify: **Deploys → wybierz wersję → Publish deploy**.
- Zmiany w bazie: nowe pliki w `supabase/migrations/` o kolejnych numerach (`002_...sql`). Każdy uruchamia się raz w SQL Editorze, w kolejności numerów.
- Nowe projekty dodawane przez Claude: `supabase/seed/<projekt>.sql` + rzuty w `plans/<projekt>/`.

## Ślub i wesele (`/slub/`)

Osobna strona pod adresem `<adres strony>/slub/`: propozycje, kalendarz, inspiracje z Pinteresta, goście.
Korzysta z tego samego logowania, ale ma własne tabele (`wesele_*`) – edytuje je tylko administrator i osoby zaproszone linkiem.
Pozostali oglądają plan bez logowania (bez listy gości, stołów, budżetu, kontaktów i notatek); podgląd można wyłączyć w Ustawieniach.

1. Uruchom po kolei `002_slub.sql`, `003_slub_kategorie_terminow.sql`, `004_slub_claude.sql`, `005_slub_budzet.sql`, `006_slub_goscie.sql` i `007_slub_stoly.sql` z `supabase/migrations/` w Supabase → SQL Editor.
2. Wejdź na `/slub/`, zaloguj się jako administrator i utwórz plan.
3. **Ustawienia → Skopiuj link zaproszenia** i wyślij go drugiej osobie.

`netlify/functions/slub-kalendarz.mjs` podaje terminy dla kalendarza w telefonie, `slub-pin.mjs` rozwija krótkie linki pin.it.

## Struktura

```
index.html, style.css, app.js   strona (bez budowania, zwykły JavaScript)
config.js                       adres i publiczny klucz Supabase
plans/<projekt>/                rzuty pięter (obrazy JPG)
supabase/migrations/            schemat bazy i uprawnienia
supabase/seed/                  administrator i dane projektów
netlify.toml                    ustawienia hostingu
```

Klucz `anon` w `config.js` jest publiczny z założenia – dane chronią reguły w bazie. **Nigdy** nie wklejaj do repo klucza `service_role` / `secret`.
