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
- Endpoint `/api/ksef/submit` wymaga `confirm: true`, sprawdza status faktury, zapisuje audyt próby i zwraca `409 KSEF_SEND_BLOCKED`.
- Nie przypisujemy fikcyjnych numerów KSeF i nie tworzymy UPO.

## Co pozostaje BLOCKED

Nie ma zweryfikowanego procesu produkcyjnego ani testowego end-to-end dla:

- uwierzytelnienia certyfikatem/XAdES ani tokenem KSeF i wymiany JWT,
- magazynu sekretów/kluczy prywatnych, rotacji i kontroli uprawnień KSeF,
- pobrania i bezpiecznego użycia właściwego klucza publicznego MF,
- AES-256-CBC/PKCS#7 i RSA-OAEP-SHA-256 w sesji wysyłkowej,
- obliczania hashy i rozmiarów wymaganych przez API,
- otwarcia sesji online, wysłania XML, idempotentnego uzgadniania timeoutów,
- odpytywania statusu operacji, pobrania numeru KSeF oraz UPO,
- retry/backoff, zamknięcia sesji i obsługi odrzuceń.

Bez tych elementów nie wolno używać przycisku wysyłki do rzeczywistych operacji. Aplikacja blokuje je celowo.

## XML FA(3)

Generator `/api/invoices/:id/xml` składa roboczy XML z danych faktury. W nagłówku pliku umieszczany jest kod formularza `FA (3)` i wersja `1-0E`. **Generator nie jest walidatorem FA(3)**: nie ma dołączonego XSD, lokalnej walidacji schematu ani zweryfikowanych reguł semantycznych. Interfejs i nagłówek HTTP oznaczają wynik jako niezweryfikowany. Nie wysyłaj go do KSeF.

Do ukończenia konieczne jest pobranie aktualnego XSD wraz z zależnościami z repozytorium MF/CIRF, implementacja walidacji lokalnej i porównanie z oficjalnymi przykładami. Samo przejście XSD nie zastępuje walidacji KSeF.

## Kolejne kroki integracyjne

1. Uzgodnić z właścicielem sposób przechowywania certyfikatu/tokena i odpowiedzialność za ich rotację.
2. Wdrożyć uwierzytelnienie według bieżącej dokumentacji, bez logowania sekretów.
3. Dodać pełny przepływ sesji online i uzgadnianie niejednoznacznych odpowiedzi po timeoutach.
4. Dodać walidację XSD i testy negatywne.
5. Skonfigurować testowy kontekst z losowym NIP; nie używać danych Magdaleny.
6. Uruchomić odrębny zestaw E2E na KSeF TEST i zachować dowody: request/response bez sekretów, status, autentyczny numer KSeF oraz pobrane UPO.
7. Dopiero po przeglądzie prawnym/księgowym, security review i osobnej zgodzie rozważyć DEMO/PROD.

## Dowód stanu

Kod `src/app/api/ksef/status/route.ts` wykonuje challenge. Kod `src/app/api/ksef/submit/route.ts` nie wykonuje żadnego requestu wysyłającego fakturę i zwraca blokadę. W czasie implementacji nie dostarczono certyfikatu/tokena, więc autoryzacja, wysyłka, numer KSeF i UPO pozostają niezweryfikowane.
