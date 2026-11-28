# KSeF 2.0 — status integracji

## Źródła oficjalne sprawdzone podczas implementacji

- Dokumentacja API: <https://api.ksef.mf.gov.pl/docs/v2>
- OpenAPI środowiska TEST: <https://api-test.ksef.mf.gov.pl/docs/v2/openapi.json>
- Repozytorium MF/CIRF: <https://github.com/CIRFMF/ksef-api>
- Środowiska i różnice: <https://github.com/CIRFMF/ksef-api/blob/main/srodowiska.md>
- Sesja interaktywna: <https://github.com/CIRFMF/ksef-api/blob/main/sesja-interaktywna.md>
- Uwierzytelnianie: <https://github.com/CIRFMF/ksef-api/blob/main/uwierzytelnianie.md>
- XSD FA(3): <https://github.com/CIRFMF/ksef-api/tree/main/faktury/schemy/FA>

W odpowiedzi OpenAPI środowiska TEST dostępnej przy implementacji metadane wskazywały API v2 i schemat FA(3) w wariancie `1-0E`. Changelog/serwer może zmienić się niezależnie od aplikacji; przed wdrożeniem należy ponownie pobrać aktualny spec i XSD.

## Aktualne środowiska

| Środowisko | API base URL |
|---|---|
| TEST | `https://api-test.ksef.mf.gov.pl/v2` |
| DEMO | `https://api-demo.ksef.mf.gov.pl/v2` |
| PROD | `https://api.ksef.mf.gov.pl/v2` |

W aplikacji można wykonać `POST /auth/challenge` na wybranym środowisku. Sukces oznacza **tylko**, że serwer zwrócił odpowiedź HTTP 2xx. Nie dowodzi ważności tokenu/certyfikatu, uprawnień, poprawności XML, przyjęcia faktury ani pobrania UPO.

## Co jest zaimplementowane

- Wybór TEST/DEMO/PROD w ustawieniach i walidacja allowlisty adresów.
- Serwerowy, ograniczony czasem test łączności przez oficjalny challenge.
- UI jawnie pokazuje, że uwierzytelnienie jest niepotwierdzone.
- Endpoint `/api/ksef/submit` wymaga `confirm: true` i `ALLOW_KSEF_SEND=true`. Wysyłka jest możliwa wyłącznie w TEST/DEMO, dla zatwierdzonej faktury i czynnego VAT.
- Migracja `0001_ksef_attempts.sql` tworzy trwałą blokadę jednej próby na fakturę. Przed wysyłką zapisywane są środowisko, NIP, hash XML i numer sesji. Wynik niepewny pozostaje zablokowany.
- Status jest uzgadniany z paginowaną listą sesji na podstawie skrótu XML i, jeżeli znany, numeru referencyjnego. Brak lub wiele dopasowań nie uprawnia do ponowienia. Odrzucenie i duplikat również nie odblokowują faktury.
- Nie przypisujemy fikcyjnych numerów KSeF i nie tworzymy UPO.

## Co pozostaje BLOCKED

Nie ma zweryfikowanego procesu produkcyjnego ani testowego end-to-end dla:

- uwierzytelnienia certyfikatem/XAdES ani tokenem KSeF i wymiany JWT,
- magazynu sekretów/kluczy prywatnych, rotacji i kontroli uprawnień KSeF,
- pobrania i bezpiecznego użycia właściwego klucza publicznego MF,
- AES-256-CBC/PKCS#7 i RSA-OAEP-SHA-256 w sesji wysyłkowej,
- obliczania hashy i rozmiarów wymaganych przez API,
- zweryfikowania otwarcia sesji online i wysłania XML na rzeczywistym KSeF TEST,
- odpytywania statusu operacji, pobrania numeru KSeF oraz UPO,
- retry/backoff, zamknięcia sesji i obsługi odrzuceń.

Bez tych elementów nie wolno używać aplikacji do rzeczywistych operacji. PROD jest zablokowany w kodzie.

## XML FA(3)

Generator `/api/invoices/:id/xml` składa roboczy XML FA(3). Repozytorium zawiera XSD i walidator; test sprawdza przykładowy dokument. Nie dowodzi to poprawności wszystkich dokumentów ani reguł semantycznych.

Przed wdrożeniem należy sprawdzić aktualność XSD i porównać różne przypadki z oficjalnymi przykładami. Samo przejście XSD nie zastępuje walidacji KSeF.

## Kolejne kroki integracyjne

1. Uzgodnić z właścicielem sposób przechowywania certyfikatu/tokena i odpowiedzialność za ich rotację.
2. Wdrożyć uwierzytelnienie według bieżącej dokumentacji, bez logowania sekretów.
3. Zweryfikować przepływ sesji online i uzgadnianie niejednoznacznych odpowiedzi na KSeF TEST.
4. Dodać walidację XSD i testy negatywne.
5. Skonfigurować testowy kontekst z losowym NIP; nie używać danych Magdaleny.
6. Uruchomić odrębny zestaw E2E na KSeF TEST i zachować dowody: request/response bez sekretów, status, autentyczny numer KSeF oraz pobrane UPO.
7. Dopiero po przeglądzie prawnym/księgowym, security review i osobnej zgodzie rozważyć DEMO/PROD.

## Dowód stanu

Kod `src/app/api/ksef/status/route.ts` wykonuje challenge. Wysyłka TEST/DEMO jest domyślnie wyłączona i wymaga migracji oraz `ALLOW_KSEF_SEND=true`. Testy automatyczne korzystają z izolowanej bazy i symulowanego transportu.

28.11.2026 wykonano jedną osobno autoryzowaną wysyłkę syntetycznej faktury przez API aplikacji do KSeF TEST. Dokument `TEST-2026-11-28-765b6995` otrzymał status 200, numer KSeF i UPO. W UPO potwierdzono zgodność numeru KSeF i skrótu XML; dokument jest poprawnym składniowo XML i zawiera podpis, ale podpis nie został niezależnie zweryfikowany kryptograficznie. Test przeprowadzono na osobnej bazie. Dowodzi on tego konkretnego przepływu TEST, nie gotowości produkcyjnej.

Uruchomienie migracji i testów:

```sh
npx drizzle-kit migrate
# Wyłącznie po przygotowaniu odseparowanej bazy bez danych użytkownika:
DATABASE_URL=postgresql://testuser@127.0.0.1:55439/dopaminetto_int_example KSEF_ISOLATED_TEST=yes npm run test:ksef
```

Pozostałe testy integracyjne wymagają osobnej lokalnej bazy o nazwie `dopaminetto_int_*`, ustawienia `KSEF_ISOLATED_TEST=yes`, danych testowych oraz działającego serwera pod portem `PORT`. Nigdy nie uruchamiaj ich na bazie użytkownika.

Jeśli próba utknie przed zapisem numeru sesji, nie ma automatycznego odblokowania: wymagana jest ręczna analiza. Nie resetuj stanu ani nie wysyłaj ponownie na podstawie samego braku wyniku na liście.
