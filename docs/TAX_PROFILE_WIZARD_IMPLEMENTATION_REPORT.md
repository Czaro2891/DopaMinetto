# RAPORT Z IMPLEMENTACJI: PRZEBUDOWA KROKU „PODATKI”
## Projekt: DopaMinetto (wcześniej Magdalena KSeF AI 0.4.0)
**Data wykonania:** 2026-11-09  
**Środowisko:** TEST (Development)

---

## 1. Wstęp i Cel Zadania
Celem zadania była kompletna przebudowa kroku 2 z 5 („Podatki”) w kreatorze profilu działalności oraz w panelu ustawień, aby umożliwić użytkownikowi **w pełni niezależny wybór**:
1. Formy opodatkowania dochodu (**PIT**).
2. Statusu podatnika podatku od towarów i usług (**VAT**).

Wdrożono zasadę architektoniczną: **PIT i VAT są dwoma równorzędnymi, całkowicie rozdzielonymi polami konfiguracyjnymi. Żadne z nich nie wpływa automatycznie na drugie.**

---

## 2. Lista Zmienionych Plików

1. `src/db/schema.ts`  
   - Rozbudowano tabelę `company_settings` o niezależne kolumny: `income_tax_form`, `vat_status`, `vat_exemption_type`, `vat_exemption_basis`, `vat_exemption_description`, `vat_ue_status`.
2. `src/db/index.ts`  
   - Dodano inicjalizację `dotenv.config()` gwarantującą dostępność zmiennych środowiskowych we wszystkich modułach i skryptach testowych.
3. `src/app/api/onboarding/route.ts`  
   - Zaktualizowano endpoint kreatora startowego: walidacja i zapis pól `incomeTaxForm` (SCALE, LINEAR, LUMP_SUM) oraz `vatStatus` (ACTIVE, EXEMPT, UNKNOWN).
4. `src/app/api/settings/route.ts`  
   - Dostosowano endpoint ustawień firmy do obsługi niezależnych pól PIT, VAT, VAT-UE oraz rodzajów zwolnienia z VAT.
5. `src/app/api/invoices/[id]/route.ts`  
   - Wzmocniono reguły zatwierdzania faktury (`PATCH /api/invoices/[id] { action: "approve" }`):
     - Status VAT `UNKNOWN` lub `UNCONFIRMED` **bezwzględnie blokuje zatwierdzenie faktury**.
     - Status VAT `EXEMPT` wymaga poprawnej podstawy prawnej zwolnienia i zabrania stawek innych niż 0% (zw).
6. `src/app/api/invoices/[id]/xml/route.ts`  
   - Blokada generowania oficjalnego pliku XML FA(3) dla statusu VAT `UNKNOWN` lub `UNCONFIRMED`.
7. `src/app/api/assistant/route.ts`  
   - Dostosowano reguły asystenta AI: status VAT `UNKNOWN` zgłasza brak zatwierdzonego statusu VAT przed próbą szkicowania.
8. `src/components/OnboardingWizard.tsx`  
   - Całkowicie przebudowano Krok 2:
     - **Sekcja A — Forma opodatkowania PIT**: Skala podatkowa (domyślna dla Magdaleny), Podatek liniowy, Ryczałt.
     - **Sekcja B — Status podatnika VAT**: Czynny podatnik VAT (`ACTIVE`), Zwolniony z VAT (`EXEMPT`), Nie wiem — do potwierdzenia z biurem rachunkowym (`UNKNOWN`).
     - Pola warunkowe dla zwolnienia (art. 113, art. 43, inna podstawa prawna, opis działalności).
     - Komunikat informacyjny dla statusu `UNKNOWN`: możliwość tworzenia szkiców, lecz blokada zatwierdzania i wysyłki do KSeF.
     - Niezależne pole rejestracji **VAT-UE**.
9. `src/app/page.tsx`  
   - Zaktualizowano interfejs Ustawień (`SettingsView`) oraz modalu podglądu faktury pod kątem nowych wartości `UNKNOWN` / `ACTIVE` / `EXEMPT`.
10. `src/app/globals.css`  
    - Dodano dedykowane style dla sekcji A i B w kroku podatkowym (`.wizard-section-box`, `.section-badge`, `.wizard-ue-box`).
11. `scripts/migrate-tax-profile.ts`  
    - Skrypt migracji istniejącego profilu Magdaleny w bazie danych.
12. `tests/tax-profile.test.mjs`  
    - Zestaw 7 testów automatycznych weryfikujących niezależność PIT i VAT oraz działanie blokad bezpieczeństwa.
13. `package.json`  
    - Dołączono `tests/tax-profile.test.mjs` do głównego skryptu `npm run test`.

---

## 3. Zmiany w Bazie Danych (Migracja)

Tabela `company_settings` w bazie PostgreSQL (port `5435`) została zsynchronizowana za pomocą `drizzle-kit push`:
- `income_tax_form varchar(30) default 'SCALE' not null`
- `vat_status varchar(20) default 'UNKNOWN' not null`
- `vat_exemption_type varchar(50)`
- `vat_exemption_basis varchar(500)`
- `vat_exemption_description varchar(500)`
- `vat_ue_status varchar(20) default 'INACTIVE' not null`

### Stan profilu Magdaleny po migracji:
```json
{
  "id": 1,
  "company_name": "Madzia-mind",
  "nip": "1111111111",
  "income_tax_form": "SCALE",
  "vat_status": "UNKNOWN",
  "vat_ue_status": "INACTIVE"
}
```
*Forma PIT została ustalona na **Skala podatkowa (SCALE)**, natomiast status VAT pozostał **Niepotwierdzony (UNKNOWN)** zgodnie z wytycznymi.*

---

## 4. Wyniki Testów Obowiązkowych

Uruchomiono pełen zestaw testów: `npm run test` (14 testów, 100% PASS):

| Test / Scenariusz | Wynik | Opis |
|---|:---:|---|
| PIT i VAT jako niezależne pola w bazie | **PASS** | Kolumny są odrębnymi atrybutami, zmiana jednego nie modyfikuje drugiego |
| Profil Magdaleny: PIT=SCALE, VAT=UNKNOWN | **PASS** | Domyślne wartości profilu są ściśle zgodne z wytycznymi |
| Skala PIT + Czynny VAT | **PASS** | Poprawny zapis i odczyt pary konfiguracyjnej |
| Skala PIT + Zwolnienie VAT | **PASS** | Poprawny zapis i odczyt z podstawą art. 113 |
| Skala PIT + Nieustalony VAT | **PASS** | Poprawny zapis i odczyt |
| Podatek liniowy + Czynny VAT | **PASS** | Zmiana PIT na LINEAR nie narusza statusu VAT |
| Ryczałt + Zwolnienie VAT | **PASS** | Zmiana PIT na LUMP_SUM nie narusza statusu VAT |
| Blokada zatwierdzania faktury przy VAT UNKNOWN | **PASS** | Backend zwraca HTTP 409 i błąd o braku potwierdzonego VAT |
| Blokada zatwierdzania przy braku podstawy zwolnienia | **PASS** | Backend zwraca HTTP 409 gdy podstawa zwolnienia < 5 znaków |
| Blokada wysyłki KSeF dla niezatwierdzonych faktur | **PASS** | Tylko faktura ze statusem `approved` może przejść do KSeF |
| Przywrócenie profilu do SCALE + UNKNOWN | **PASS** | Integralność danych zachowana po cyklu testowym |
| Walidacja TypeScript (`npm run typecheck`) | **PASS** | Brak błędów typowania (`tsc --noEmit`) |

---

## 5. Potwierdzenie Ograniczeń Bezpieczeństwa (Scope Enforcement)

1. **Brak wysyłek KSeF:** Podczas realizacji zadania **nie wysłano żadnej faktury do KSeF** ani nie otworzono sesji wysyłkowej.
2. **Środowisko produkcyjne:** Środowisko produkcyjne KSeF **pozostaje całkowicie wyłączone** (aktywne jest wyłącznie środowisko TEST).
3. **Poświadczenia i tokeny:** Poświadczenia, klucze i tokeny KSeF nie zostały zmodyfikowane.
4. **Zabezpieczenia wielopoziomowe:** Zabezpieczenia zostały zaimplementowane na poziomie bazy danych, endpointów backendu (API) oraz warstwy UI.

---

## 6. Znane Ograniczenia i Zalecenia
- Użytkownik ze statusem VAT `UNKNOWN` może swobodnie tworzyć i edytować szkice faktur, jednak przycisk „Zatwierdź fakturę” oraz generowanie oficjalnego XML FA(3) i wysyłka KSeF pozostają zablokowane do czasu, aż użytkownik (lub jego księgowość VATTAX) potwierdzi status VAT w profilu.
- Status VAT-UE pozostaje opcjonalny i nie wpływa na możliwość fakturowania transakcji krajowych.

