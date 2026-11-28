# MAGDALENA KSEF AI 1.0

Prywatny panel do obsługi kontrahentów, przygotowywania szkiców faktur, rozliczeń i przekazywania zestawień do biura VATTAX. Aplikacja działa na Next.js, TypeScript, PostgreSQL i Drizzle ORM.

> **Ważne — status produktu:** aplikacja ma działające uwierzytelnianie, PostgreSQL, CRUD kontrahentów/usług, szkice faktur, obliczenia, akceptację użytkownika, eksport CSV i techniczną integrację KSeF. **KSeF PROD jest domyślnie zablokowany**; aktywacja wymaga zmiennej serwerowej `ALLOW_KSEF_PROD=true`, jawnej aktywacji i drugiego potwierdzenia wysyłki. Przed użyciem produkcyjnym wymagany jest niezależny audyt bezpieczeństwa oraz testy integracyjne na własnej infrastrukturze.

## Status

| Obszar | Status | Dowód / uwagi |
|---|---|---|
| Interfejs PL, responsywność, jasny/ciemny motyw | CODE COMPLETE | Panel Next.js w `src/app/page.tsx`, style w `src/app/globals.css`. |
| Logowanie i sesje | CODE COMPLETE | Pierwsze konto administratora, scrypt, sesje serwerowe w PostgreSQL, HttpOnly/SameSite. |
| Kontrahenci i usługi | CODE COMPLETE | Chronione endpointy CRUD w `src/app/api/customers` i `src/app/api/services`. |
| Szkice, numeracja, VAT | CODE COMPLETE | Drizzle/PostgreSQL, atomowa sekwencja rokowa, idempotency key i obliczenia `BigInt`. Status VAT domyślnie niepotwierdzony. |
| Asystent poleceń | CODE COMPLETE | OpenAI Structured Outputs po skonfigurowaniu klucza; bez klucza jawny tryb lokalnych reguł. Asystent nie wysyła dokumentów. |
| XML FA(3) | CODE COMPLETE / XSD VERIFIED | Generator tworzy XML FA(3) w wariancie 3 (1-0E), który przechodzi oficjalną walidację schematem XSD MF (`src/lib/ksef-validator.ts`, test w `tests/fa3.test.mjs`). |
| KSeF TEST — łączność | CHECK IMPLEMENTED | `POST /api/ksef/status` wykonuje `POST /auth/challenge`. Wynik testu w interfejsie dotyczy tylko łączności. |
| KSeF — uwierzytelnienie, sesja i wysyłka | TEST-ONLY / wymaga weryfikacji właściciela | Integracja techniczna z oficjalnym API KSeF 2.0 istnieje, lecz nie jest dowodem gotowości produkcyjnej. Każde użycie TEST, DEMO i PROD wymaga własnych poświadczeń oraz walidacji na kontrolowanej infrastrukturze. |
| VATTAX | PARTIAL | Eksport miesięcznego CSV; XML/UPO dostępne przy fakturze tylko jeśli istnieją. Brak niepotwierdzonego API VATTAX. |
| Testy | TEST VERIFIED po uruchomieniu opisanych komend | Testy kwot/NIP w `tests/money.test.mjs`; CI w `.github/workflows/ci.yml`. Test rzeczywistego KSeF TEST nie jest wykonany. |
| Gotowość produkcyjna | NOT PRODUCTION READY | Wymaga ukończenia integracji KSeF, XSD, audytu bezpieczeństwa i testu na KSeF TEST. |
| Aktywacja produkcyjna | NOT ACTIVATED | Brak wysyłki do PROD i brak zgody na operacje produkcyjne. |

## Wymagania

- Node.js 22+
- PostgreSQL 16+
- npm
- Opcjonalnie klucz OpenAI (wyłącznie na serwerze)
- Docker i Docker Compose — jeśli wybierzesz uruchomienie kontenerowe

## Instalacja lokalna (Ubuntu)

1. Skopiuj `.env.example` do `.env` i ustaw długie, losowe hasło PostgreSQL:

   ```bash
   cp .env.example .env
   ```

2. Uruchom PostgreSQL lokalnie. Przykład z Compose (startuje bazę, aplikację uruchomisz osobno):

   ```bash
   docker compose up -d db
   ```

3. Zainstaluj pakiety i zastosuj schemat:

   ```bash
   npm install
   npx drizzle-kit push
   ```

4. Uruchom panel:

   ```bash
   npm run dev
   ```

5. Otwórz `http://localhost:3000`. Przy pierwszym uruchomieniu utwórz konto administratora — wymagane jest hasło co najmniej 12 znaków.

Aplikacja nie tworzy przykładowych dokumentów i nie udaje rzeczywistych danych firmy. Uzupełnij kontrahentów, usługi i profil firmy samodzielnie.

## Docker Compose — aplikacja i baza

Ustaw zmienne w `.env` (w szczególności `POSTGRES_PASSWORD`; użyj hasła URL-safe), a następnie:

```bash
cp .env.example .env
# edytuj .env i ustaw losowe POSTGRES_PASSWORD
# przy pierwszym starcie:
docker compose up -d db
docker compose run --rm app npx drizzle-kit push
docker compose up -d --build app
```

Panel nasłuchuje domyślnie tylko na `127.0.0.1:3000`. Nie wystawiaj go bezpośrednio do Internetu. Publiczny serwer wymaga TLS, reverse proxy, aktualizacji systemu, ograniczeń sieciowych i osobnej zgody właściciela.

## Ustawienia AI

- `OPENAI_API_KEY` — opcjonalna zmienna środowiskowa serwera. Nie dodawaj prefiksu `NEXT_PUBLIC_` i nie umieszczaj klucza w kodzie.
- `OPENAI_MODEL` — domyślnie `gpt-4o-mini`.
- Przy aktywnym kluczu aplikacja używa `POST https://api.openai.com/v1/chat/completions` i `response_format: json_schema` z `strict: true`; przy konfiguracji OpenRouter może użyć jego API jako fallbacku.
- Do dostawcy AI trafia tylko treść konkretnego polecenia. Baza kontrahentów, dane firmy i dane faktur nie są dołączane do promptu; dopasowanie odbywa się potem po stronie serwera.
- Bez klucza asystent jawnie działa w prostym trybie lokalnym. Wynik parsera nie jest „AI” ani poradą podatkową.
- Odpowiedź modelu jest walidowana i nie może wykonać produkcyjnej wysyłki. Użytkownik musi przejrzeć szkic i zatwierdzić go osobno.

## Użytkowanie

1. Dodaj kontrahenta w **Kontrahenci** i sprawdź NIP.
2. Zapisz często używane pozycje w **Katalog usług**. Cena i stawka katalogowa są propozycją.
3. W **Ustawieniach firmy** uzupełnij sprzedawcę, rachunek i potwierdź status VAT po konsultacji z VATTAX. Bez potwierdzenia nie można zatwierdzić szkicu.
4. Wybierz **Nowa faktura**, uzupełnij klienta, pozycje, termin i daty. Podgląd kwot używa całkowitoliczbowych groszy.
5. Zapisz szkic. To nie jest wysyłka. Otwórz go, zweryfikuj treść i świadomie zatwierdź.
6. XML roboczy jest dostępny po uzupełnieniu firmy i statusu VAT, ale nie przechodzi obecnie walidacji XSD. Wysyłka KSeF pokaże blokadę, nie pozoruje pozytywnej odpowiedzi.
7. W **Dla VATTAX** wybierz miesiąc i pobierz CSV. XML pobieraj indywidualnie; UPO jest niedostępne, dopóki nie ma rzeczywistego potwierdzenia KSeF.

## API aplikacji

| Metoda i ścieżka | Działanie |
|---|---|
| `GET/POST/DELETE /api/auth` | status konta, pierwsze konto/logowanie, wylogowanie |
| `GET /api/data` | pulpit, statystyki, klienci/usługi/faktury |
| `GET/POST /api/customers` | kontrahenci |
| `PATCH/DELETE /api/customers/:id` | edycja/usunięcie (historia faktur blokuje usunięcie) |
| `GET/POST /api/services` | katalog usług |
| `PATCH/DELETE /api/services/:id` | edycja/archiwizacja |
| `GET/PUT /api/settings` | profil firmy, jawny status VAT i środowisko KSeF |
| `GET/POST /api/invoices` | lista i utworzenie szkicu z atomową numeracją |
| `GET/PATCH/DELETE /api/invoices/:id` | szczegóły, zatwierdzenie/płatność, usunięcie szkicu |
| `GET /api/invoices/:id/xml` | pobranie roboczego XML (bez walidacji XSD) |
| `GET /api/invoices/:id/upo` | UPO, wyłącznie jeśli zapisano rzeczywiste UPO |
| `POST /api/assistant` | interpretacja polecenia i kontrolowane wyszukiwanie |
| `POST /api/ksef/status` | faktyczny test łączności przez oficjalny challenge |
| `POST /api/ksef/submit` | celowo zwraca blokadę, nie wysyła dokumentu |
| `GET /api/export?month=RRRR-MM` | zestawienie CSV dla VATTAX |
| `GET /api/health` | healthcheck bazy PostgreSQL |

Wszystkie trasy z danymi wymagają sesji. Mutujące trasy sprawdzają origin/fetch metadata; dane uwierzytelniające KSeF nie są zwracane do klienta.

## Walidacja i testy

```bash
npx next typegen
npm exec tsc -- --noEmit --pretty false
node --experimental-strip-types --test tests/*.test.mjs
npm run build
```

Testy obejmują kalkulację netto/VAT/brutto, zaokrąglenia, walidację NIP, błędne stawki/kwoty i formatowanie PLN. Nie są to testy E2E ani dowód integracji KSeF.

## Backup i odtworzenie

Host z PostgreSQL CLI:

```bash
set -a; source .env; set +a
bash scripts/backup.sh
# odtworzenie jest destrukcyjne; używaj świadomie:
RESTORE_CONFIRM=YES bash scripts/restore.sh backups/nazwa.dump
```

Skrypt tworzy backup PostgreSQL w formacie custom, ogranicza prawa dostępu do pliku (`umask 077`) i obok zapisuje SHA-256. Restore **nadpisuje** wskazaną bazę; najpierw wykonaj osobną kopię i sprawdź `DATABASE_URL`. Politykę retencji oraz przechowywanie kopii poza serwerem skonfiguruj samodzielnie.

## Dokumentacja dodatkowa

- [Status integracji KSeF](docs/ksef-integracja.md)
- [Bezpieczeństwo i znane ograniczenia](docs/bezpieczenstwo.md)
- [Instalacja, backup i restore](docs/instalacja.md)

## Nie publikuj bez zgody

To wdrożenie nie jest aktywowane produkcyjnie. Nie używaj produkcyjnych tokenów, certyfikatów ani rzeczywistych faktur do testów. Najpierw dokończ i zweryfikuj brakujące kontrole KSeF oraz bezpieczeństwa.
