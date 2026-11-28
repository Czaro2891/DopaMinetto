# Bezpieczeństwo — MAGDALENA KSEF AI

## Wdrożone środki

- Pierwszy administrator tworzony tylko raz; identyfikator użytkownika jest ograniczony do pojedynczego konta.
- Hasło haszowane `scrypt` z losową solą; próby logowania ograniczone prostym limiterem w procesie aplikacji.
- Losowy, nieprzezroczysty identyfikator sesji. W bazie przechowywany jest SHA-256 tokenu; cookie `HttpOnly`, `SameSite=Strict`, `Secure` w produkcji, czas życia 7 dni.
- Trasy danych wymagają sesji. Mutacje kontrolują nagłówek `Origin` i `Sec-Fetch-Site`.
- Brak tokenów sesji w `localStorage`; `localStorage` przechowuje wyłącznie wybór motywu.
- Walidacja wejścia, ograniczenia długości, checksum NIP, dozwolone stawki, allowlista hostów KSeF.
- Kwoty w obliczeniach są liczbami całkowitymi groszy (`BigInt`), a dane finansowe w PostgreSQL są typu `numeric`.
- Idempotency key faktury ogranicza skutki wielokrotnego kliknięcia. Numeracja używa atomowego UPSERT per rok.
- Dziennik audytowy dla konta, klientów, usług, ustawień, faktur i prób wysyłki.
- Nagłówki CSP, `X-Frame-Options`, `nosniff`, Referrer-Policy, ograniczone Permissions Policy.
- Klucz OpenAI czytany tylko z serwera; tekst polecenia trafia do API tylko przy jawnej konfiguracji klucza.
- Wysyłka jest domyślnie zablokowana; po włączeniu ograniczona do TEST/DEMO. API ustawień przyjmuje token i szyfruje go po stronie serwera kluczem z konfiguracji.
- CSV zabezpiecza pola przed typowymi formułami arkusza.

## Ograniczenia i ryzyka wymagające przeglądu

- Limiter logowania jest in-memory i nie jest odporny na wiele instancji/restarty; dla wdrożenia publicznego należy użyć wspólnej, trwałej kontroli limitów.
- Sesje nie mają osobnego endpointu unieważniania wszystkich urządzeń, rotacji ID po zmianie hasła ani panelu wielu użytkowników.
- Nie ma certyfikowanego magazynu sekretów ani szyfrowania danych wrażliwych na poziomie aplikacji. Nie wprowadzaj poświadczeń KSeF.
- CSP dopuszcza `unsafe-inline` dla zgodności z Next.js; przed publicznym wdrożeniem należy wdrożyć nonce/hash i audyt CSP.
- Nie wykonano zewnętrznego testu penetracyjnego, audytu zależności ani analizy prawnej faktur/FA(3).
- Brak RODO/DPA i oceny transferu danych dla OpenAI. Nie wpisuj do polecenia zbędnych danych osobowych.
- Backup/restore opisano i dodano skrypty, ale nie wykonano odtwarzania z kopii w oddzielnym środowisku podczas tego wdrożenia.
- Funkcjonalność księgowa, statusy VAT, stawki, zwolnienia i XML wymagają weryfikacji z VATTAX oraz aktualnym prawem.
- Nie ma testów E2E przeglądarki ani realnego KSeF TEST. Testy jednostkowe nie dowodzą poprawności pełnej aplikacji podatkowej.

## Przed wdrożeniem

1. Wymuś TLS przed reverse proxy i uruchom cookie Secure.
2. Ustaw silny, losowy `POSTGRES_PASSWORD`, ogranicz dostęp do portu DB, skonfiguruj firewall.
3. Zabezpiecz `.env`, klucze i backupy (`chmod 600/700`); nie commituj tych plików.
4. Ustaw retencję backupów, kopię off-site i przeprowadź test restore.
5. Skonfiguruj wspólny rate limiting, monitoring, alerty i bezpieczne logowanie bez treści faktur/sekretów.
6. Wykonaj audyt zależności, test penetracyjny, testy autoryzacji i review księgowe.
7. Nie aktywuj wysyłki produkcyjnej bez osobnej autoryzacji właściciela.

## Ocena

**CODE COMPLETE** dla prywatnego panelu szkiców i podstawowych danych. **TEST VERIFIED** dotyczy wyłącznie testów wykonanych w danym środowisku (patrz raport końcowy). **PRODUCTION READY: NO. PRODUCTION ACTIVATED: NO.**
