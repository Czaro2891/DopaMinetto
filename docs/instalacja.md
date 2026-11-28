# Instalacja i obsługa

## Lokalnie na Ubuntu

1. Zainstaluj Node.js 22+, npm, PostgreSQL 16+ i opcjonalnie Docker.
2. Skopiuj `.env.example` do `.env`. Ustaw bezpieczne wartości `DATABASE_URL`, `POSTGRES_PASSWORD`, a klucz OpenAI pozostaw pusty, jeśli go nie używasz.
3. Uruchom PostgreSQL (lokalnie albo `docker compose up -d db`).
4. W katalogu projektu uruchom `npm install` i `npx drizzle-kit push`.
5. `npm run dev`; pierwsza wizyta w panelu prowadzi do utworzenia konta administratora.

## Docker Compose

Plik Compose wystawia aplikację wyłącznie na `127.0.0.1:3000`. Przed pierwszym startem:

```bash
cp .env.example .env
# ustaw POSTGRES_PASSWORD (długie, losowe, URL-safe)
docker compose up -d db
docker compose run --rm app npx drizzle-kit push
docker compose up -d --build app
```

Reverse proxy, certyfikat TLS, firewall i domenę konfiguruje administrator serwera. Nie publikuj aplikacji bez zgody właściciela.

## Ustawienia i pierwsza faktura

1. Utwórz konto z hasłem co najmniej 12 znaków.
2. Dodaj firmę-kontrahenta i sprawdź NIP/adres.
3. Dodaj katalog usług albo wpisz pozycję ręcznie.
4. Uzupełnij nazwę/NIP/adres firmy w **Ustawieniach**.
5. Uzgodnij status VAT i podstawy z VATTAX. Pozostawienie statusu „Niepotwierdzony” blokuje zatwierdzenie.
6. Utwórz szkic, sprawdź kwoty i dane, a następnie świadomie zatwierdź.

Zatwierdzenie jest lokalne. Nie oznacza wysłania do KSeF. Obecna aplikacja nie wysyła żadnych faktur.

## AI

OpenAI jest opcjonalne. Ustaw `OPENAI_API_KEY` na serwerze (nigdy `NEXT_PUBLIC_OPENAI_API_KEY`), restartuj proces i sprawdź tryb w asystencie. Gdy klucza brak, stosowane są ograniczone reguły lokalne. Każdą propozycję należy sprawdzić.

## Backup

W środowisku hosta po załadowaniu `.env`:

```bash
set -a; source .env; set +a
bash scripts/backup.sh
```

Plik custom dump i hash trafiają do `backups/`, z ograniczonymi prawami dostępu. Skonfiguruj zewnętrzne szyfrowane przechowywanie i retencję.

## Restore

1. Zrób kopię bieżącej bazy.
2. Zweryfikuj plik backupu, jego hash i docelowe `DATABASE_URL`.
3. Przywróć w odseparowanym środowisku, jeśli to możliwe.
4. `pg_restore` skryptu usuwa istniejące obiekty docelowej bazy — wymaga jawnego `RESTORE_CONFIRM=YES`.
5. Po restore sprawdź liczbę faktur, logowanie, healthcheck i działanie aplikacji.

```bash
RESTORE_CONFIRM=YES bash scripts/restore.sh backups/nazwa.dump
```

Restore nie jest automatycznie wykonywany na produkcji.
