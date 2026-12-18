"use client";
/* eslint-disable @next/next/no-img-element -- supplied transparent brand asset needs natural aspect ratio */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { calculateInvoiceLines, formatMoney } from "@/lib/money";
import { OnboardingWizard } from "@/components/OnboardingWizard";
import { OverviewPage, type OverviewData } from "@/components/OverviewPage";

type PageKey =
  | "dashboard"
  | "invoices"
  | "customers"
  | "services"
  | "assistant"
  | "ksef"
  | "accounting"
  | "settings";
type SessionState = {
  setupRequired: boolean;
  authenticated: boolean;
  user: { fullName: string } | null;
};
type Customer = {
  id: string;
  name: string;
  nip: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  email: string | null;
  countryCode?: string;
};
type Service = {
  id: string;
  name: string;
  unit: string;
  netPrice: string;
  vatRate: number;
  active: boolean;
};
type InvoiceListItem = {
  id: string;
  number: string;
  customerId: string;
  customerName: string | null;
  issueDate: string;
  saleDate?: string;
  dueDate: string;
  status: string;
  paymentStatus: string;
  netTotal: string;
  vatTotal: string;
  grossTotal: string;
  ksefStatus: string;
  ksefNumber: string | null;
  createdAt?: string;
};
type InvoiceLine = {
  description: string;
  quantity: string;
  unit: string;
  unitPriceNet: string;
  vatRate: number;
  vatExempt?: boolean;
  netAmount: string;
  vatAmount: string;
  grossAmount: string;
};
type InvoiceDetail = {
  invoice: InvoiceListItem & {
    items: InvoiceLine[];
    note: string | null;
    paymentDays: number;
    ksefUpo: string | null;
  };
  customer: Customer | null;
};
type Settings = {
  companyName: string;
  nip: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  bankAccount: string | null;
  incomeTaxForm?: string | null;
  vatStatus: string;
  vatExemptionType?: string | null;
  vatExemptionBasis: string | null;
  vatExemptionDescription?: string | null;
  vatUeStatus?: string | null;
  ksefEnvironment: string;
  ksefTokenConfigured?: boolean;
  defaultPaymentDays?: number | null;
  onboardingCompleted?: boolean;
};
type DashboardData = {
  settings: Settings;
  customers: Customer[];
  services: Service[];
  invoices: InvoiceListItem[];
  stats: {
    invoiceCount: number;
    totalSales: string;
    salesThisMonth: string;
    salesThisMonthCount: number;
    unpaidTotal: string;
    unpaidCount: number;
    draftsCount: number;
  };
};
type LineDraft = {
  description: string;
  quantity: string;
  unit: string;
  unitPriceNet: string;
  vatRate: number | null;
};
type DraftPrefill = {
  customerId?: string;
  customerName?: string;
  customerCandidates?: Array<{ id: string; name: string }>;
  description?: string;
  quantity?: string;
  unit?: string;
  unitPriceNet?: string;
  vatRate?: number | null;
  paymentDays?: number;
  lines?: LineDraft[];
};
type FinancialSummaryData = {
  month: string;
  invoicesCount: number;
  sumNet: string;
  sumVat: string;
  sumGross: string;
};
type KsefStatsData = {
  accepted: number;
  submitted: number;
  rejected: number;
  notStarted: number;
};
type ReminderData = {
  invoiceNumber: string;
  customerName?: string;
  grossTotal: string;
  dueDate: string;
  text: string;
};
type ProposedAction = {
  type:
    "add_customer" | "add_service" | "mark_invoice_paid" | "approve_invoice";
  title: string;
  description: string;
  payload: Record<string, unknown>;
  requiresConfirmation: boolean;
};

type AssistantMessage = {
  role: "user" | "assistant";
  text: string;
  mode?: string;
  action?: ProposedAction;
  draft?: DraftPrefill;
  lines?: LineDraft[];
  summary?: FinancialSummaryData;
  ksefStats?: KsefStatsData;
  reminder?: ReminderData;
  results?: Array<Record<string, string | number | null>>;
  missing?: string[];
};
type Notification = { kind: "success" | "error" | "info"; text: string };

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(url, {
    ...options,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }
  if (!response.ok) {
    const body = payload as { error?: string; message?: string };
    throw new Error(
      body.error || body.message || `Błąd żądania (${response.status}).`,
    );
  }
  return payload as T;
}

function Icon({ name, size = 19 }: { name: string; size?: number }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  const shapes: Record<string, ReactNode> = {
    dashboard: (
      <>
        <rect x="3" y="3" width="8" height="8" rx="2" />
        <rect x="13" y="3" width="8" height="5" rx="2" />
        <rect x="13" y="10" width="8" height="11" rx="2" />
        <rect x="3" y="13" width="8" height="8" rx="2" />
      </>
    ),
    invoices: (
      <>
        <path d="M7 3h7l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
        <path d="M14 3v5h5M9 13h6M9 17h6" />
      </>
    ),
    customers: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2" />
        <circle cx="9.5" cy="7" r="4" />
        <path d="M20 8v6M17 11h6" />
      </>
    ),
    services: (
      <>
        <path d="m12 3 9 5-9 5-9-5 9-5Z" />
        <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
      </>
    ),
    assistant: (
      <>
        <path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z" />
        <path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" />
      </>
    ),
    ksef: (
      <>
        <path d="M4 7V5a2 2 0 0 1 2-2h2M16 3h2a2 2 0 0 1 2 2v2M20 17v2a2 2 0 0 1-2 2h-2M8 21H6a2 2 0 0 1-2-2v-2" />
        <path d="M8 12h8M12 8v8" />
      </>
    ),
    accounting: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 8h10M7 12h3M7 16h6M16 12h1M16 16h1" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path
          d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.6-1.4-2.4 1.4-1.1a8 8 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.6 1.4 2.4-1.4 1.1a8 8 0 0 1 0 1.8Z"
          transform="translate(-1 -1) scale(1.08)"
        />
      </>
    ),
    plus: (
      <>
        <path d="M12 5v14M5 12h14" />
      </>
    ),
    search: (
      <>
        <circle cx="10.8" cy="10.8" r="6.8" />
        <path d="m16 16 4.5 4.5" />
      </>
    ),
    download: (
      <>
        <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
      </>
    ),
    arrow: (
      <>
        <path d="M5 12h14M13 6l6 6-6 6" />
      </>
    ),
    chevron: <path d="m9 18 6-6-6-6" />,
    check: <path d="m5 12 4 4L19 6" />,
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    menu: (
      <>
        <path d="M4 6h16M4 12h16M4 18h16" />
      </>
    ),
    close: (
      <>
        <path d="m6 6 12 12M18 6 6 18" />
      </>
    ),
    logout: (
      <>
        <path d="M10 17l5-5-5-5M15 12H3" />
        <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
      </>
    ),
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
    moon: <path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />,
    warning: (
      <>
        <path d="M10.3 3.8 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z" />
        <path d="M12 9v4M12 17h.01" />
      </>
    ),
    bank: (
      <>
        <path d="m3 10 9-7 9 7M5 10v10M9 10v10M15 10v10M19 10v10M3 21h18" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 10h18" />
      </>
    ),
    receipt: (
      <>
        <path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Z" />
        <path d="M8 8h8M8 12h8M8 16h4" />
      </>
    ),
  };
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      {...common}
    >
      {shapes[name] ?? shapes.dashboard}
    </svg>
  );
}

const navItems: Array<{ key: PageKey; label: string; icon: string }> = [
  { key: "dashboard", label: "Przegląd", icon: "dashboard" },
  { key: "invoices", label: "Faktury", icon: "invoices" },
  { key: "customers", label: "Kontrahenci", icon: "customers" },
  { key: "services", label: "Usługi", icon: "services" },
  { key: "assistant", label: "Asystent AI", icon: "assistant" },
  { key: "ksef", label: "KSeF 2.0", icon: "ksef" },
  { key: "accounting", label: "Dla VATTAX", icon: "accounting" },
  { key: "settings", label: "Ustawienia", icon: "settings" },
];

const pageTitles: Record<PageKey, string> = {
  dashboard: "Przegląd",
  invoices: "Faktury",
  customers: "Kontrahenci",
  services: "Katalog usług",
  assistant: "Asystent AI",
  ksef: "Połączenie z KSeF",
  accounting: "Dokumenty dla VATTAX",
  settings: "Ustawienia firmy",
};

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("pl-PL", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(date);
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    draft: "Szkic",
    approved: "Zatwierdzona",
    sent: "Przyjęta w KSeF",
    rejected: "Odrzucona",
    paid: "Zapłacona",
    unpaid: "Nieopłacona",
  };
  return labels[status] ?? status;
}

function StatusBadge({
  status,
  kind = "invoice",
}: {
  status: string;
  kind?: "invoice" | "payment" | "ksef";
}) {
  const good = ["paid", "approved", "sent", "accepted", "connected"].includes(
    status,
  );
  const waiting = ["draft", "pending", "not_started", "unknown"].includes(
    status,
  );
  return (
    <span
      className={`status-badge ${good ? "status-good" : waiting ? "status-wait" : "status-neutral"}`}
    >
      <span className="status-dot" />
      {kind === "payment" ? statusLabel(status) : statusLabel(status)}
    </span>
  );
}

const authCopyVariants = [
  {
    overline: "KSIĘGOWOŚĆ DLA MÓZGU Z 47 OTWARTYMI KARTAMI",
    title: "Chaos w głowie.",
    accent: "Porządek w fakturach.",
    description:
      "Wszystkie faktury w jednym miejscu. Bo przecież miały być gdzieś zapisane...",
    footnote: "Twoje dane nie rozpraszają się. Zostają lokalnie.",
  },
  {
    overline: "FAKTUROWANIE BEZ „ZROBIĘ TO JUTRO”",
    title: "Miała być jedna faktura.",
    accent: "Minęły trzy tygodnie.",
    description:
      "Ogarnij księgowość, zanim znajdziesz sobie kolejne fascynujące hobby.",
    footnote: "Dane zapisane lokalnie. Nie musisz pamiętać gdzie.",
  },
  {
    overline: "ADHD FRIENDLY · DOPAMINA NOT INCLUDED",
    title: "Minimum klikania.",
    accent: "Maksimum ogarniania.",
    description:
      "Wystaw fakturę, zanim Twój mózg postanowi zgłębić historię starożytnego Egiptu.",
    footnote: "Twoje dane mają stałe miejsce. W przeciwieństwie do kluczy.",
  },
  {
    overline: "KSIĘGOWOŚĆ BEZ ZBĘDNEGO PIERDOLENIA",
    title: "Ty masz ADHD.",
    accent: "My mamy faktury.",
    description:
      "Nie musisz ogarniać wszystkiego. Wystarczy, że ogarniesz logowanie.",
    footnote: "Dane bezpieczne. Reszta życia to osobny temat.",
  },
  {
    overline: "OFICJALNIE JESTEŚMY DOROŚLI",
    title: "Prowadzisz firmę.",
    accent: "Kto na to pozwolił?",
    description:
      "Faktury, kontrahenci i dokumenty w jednym miejscu. Udawanie odpowiedzialnego dorosłego jeszcze nigdy nie było tak proste.",
    footnote: "Księgowa nie musi wiedzieć, jaki był wcześniej chaos.",
  },
  {
    overline: "SYSTEM OPERACYJNY DLA NIEOGARNIĘTYCH",
    title: "Faktury. Podatki.",
    accent: "O, patrz! Wiewiórka!",
    description: "Spokojnie. Aplikacja pamięta, na czym skończyliśmy.",
    footnote: "Dane lokalne. Wiewiórka nie ma dostępu.",
  },
] as const;

function AuthScreen({
  setupRequired,
  onSuccess,
}: {
  setupRequired: boolean;
  onSuccess: (session: SessionState) => void;
}) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [variantIndex, setVariantIndex] = useState(() =>
    Math.floor(Math.random() * authCopyVariants.length),
  );
  const variant = authCopyVariants[variantIndex];

  function switchThoughtTrack() {
    setVariantIndex(
      (current) =>
        (current +
          1 +
          Math.floor(Math.random() * (authCopyVariants.length - 1))) %
        authCopyVariants.length,
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await requestJson<{
        authenticated: boolean;
        user: { fullName: string };
      }>("/api/auth", {
        method: "POST",
        body: JSON.stringify(
          setupRequired
            ? { action: "setup", firstName, lastName, password }
            : { action: "login", password },
        ),
      });
      onSuccess({
        setupRequired: false,
        authenticated: true,
        user: result.user,
      });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Nie udało się zalogować.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-art">
        <div className="auth-brand">
          <img
            src="/dopaminetto-logo.png"
            className="brand-logo"
            alt="DopamiNETTO"
          />
        </div>
        <div className="auth-art-copy">
          <span className="eyebrow eyebrow-light">{variant.overline}</span>
          <h1>
            {variant.title}
            <br />
            <em>{variant.accent}</em>
          </h1>
          <p>{variant.description}</p>
          <div className="auth-art-foot">
            <span className="secure-dot" /> {variant.footnote}
          </div>
          <button
            type="button"
            className="auth-thought-switch"
            onClick={switchThoughtTrack}
          >
            <span aria-hidden="true">↻</span> Zmień tor myślowy{" "}
            <small>{String(variantIndex + 1).padStart(2, "0")} / 06</small>
          </button>
        </div>
        <div className="auth-shape shape-one" />
        <div className="auth-shape shape-two" />
      </div>
      <div className="auth-side">
        <form className="auth-card" onSubmit={submit}>
          <div className="auth-mobile-brand">
            <img
              src="/dopaminetto-logo.png"
              className="brand-logo"
              alt="DopamiNETTO"
            />
          </div>
          <div className="auth-overline">
            {setupRequired ? "NOWE KONTO" : "BEZPIECZNA STREFA"}
          </div>
          <h2>
            {setupRequired
              ? "Nowe konto, mniej chaosu."
              : "O, cześć! Wracamy do faktur."}
          </h2>
          <p className="auth-subtitle">
            {setupRequired
              ? "Dodaj dane konta, potem zajmiemy się resztą."
              : "Zaloguj się, żeby wrócić do swoich faktur."}
          </p>
          {setupRequired && (
            <div className="auth-name-fields">
              <label className="field-label">
                Imię
                <input
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  placeholder="Wpisz imię"
                  minLength={2}
                  maxLength={60}
                  required
                />
              </label>
              <label className="field-label">
                Nazwisko
                <input
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  placeholder="Wpisz nazwisko"
                  minLength={2}
                  maxLength={60}
                  required
                />
              </label>
            </div>
          )}
          <label className="field-label">
            Hasło
            <input
              type="password"
              autoComplete={setupRequired ? "new-password" : "current-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={setupRequired ? "Minimum 12 znaków" : "Wpisz hasło"}
              minLength={setupRequired ? 12 : 1}
              maxLength={200}
              required
            />
          </label>
          {error && (
            <div className="inline-error">
              <Icon name="warning" size={16} />
              {error}
            </div>
          )}
          <button className="button button-primary button-wide" disabled={busy}>
            {busy
              ? "Chwileczkę…"
              : setupRequired
                ? "Utwórz konto"
                : "Zaloguj się"}
            <Icon name="arrow" size={17} />
          </button>
          {setupRequired && (
            <p className="auth-security-note">
              <Icon name="ksef" size={15} /> Hasło jest haszowane scrypt i nie
              jest przechowywane w przeglądarce.
            </p>
          )}
          <p className="auth-local-note">
            {setupRequired
              ? "Jedno konto · Mniej chaosu · Więcej ogarniania"
              : "Prywatny panel · Jedna firma · Dostęp tylko po zalogowaniu"}
          </p>
        </form>
      </div>
    </main>
  );
}

function DashboardView({
  data,
  onNavigate,
  onNewInvoice,
  onOpenInvoice,
}: {
  data: DashboardData;
  onNavigate: (page: PageKey) => void;
  onNewInvoice: () => void;
  onOpenInvoice: (id: string) => void;
}) {
  const recent = data.invoices.slice(0, 5);
  const missingProfile =
    data.settings.vatStatus === "unconfirmed" ||
    !data.settings.companyName ||
    !data.settings.nip;
  return (
    <div className="page-stack">
      <section className="welcome-panel">
        <div className="welcome-copy">
          <span className="eyebrow">DOPAMINETTO</span>
          <h2>
            Dzień dobry,{" "}
            {data.settings.companyName
              ? data.settings.companyName.split(" ")[0]
              : ""}
            <span className="welcome-period">.</span>
          </h2>
          <p>
            Tu masz wszystko pod kontrolą. Zacznij od szkicu albo sprawdź
            bieżące dokumenty.
          </p>
          <button className="button button-light" onClick={onNewInvoice}>
            <Icon name="plus" size={17} /> Nowa faktura
          </button>
        </div>
        <div className="welcome-illustration">
          <div className="hero-orbit orbit-a" />
          <div className="hero-orbit orbit-b" />
          <div className="hero-doc">
            <div className="hero-doc-top">
              <span>FAKTURA</span>
              <span className="hero-doc-mark">✦</span>
            </div>
            <div className="hero-doc-line wide" />
            <div className="hero-doc-line" />
            <div className="hero-doc-line short" />
            <div className="hero-doc-total">
              <span>RAZEM</span>
              <b>— PLN</b>
            </div>
          </div>
          <span className="hero-sparkle sparkle-a">✦</span>
          <span className="hero-sparkle sparkle-b">✦</span>
        </div>
      </section>
      {missingProfile && (
        <button
          className="notice-banner"
          onClick={() => onNavigate("settings")}
        >
          <span className="notice-icon">
            <Icon name="warning" size={19} />
          </span>
          <span className="notice-copy">
            <b>Potwierdź status VAT w ustawieniach firmy.</b>
            <small>
              Możesz zapisać szkic. Zatwierdzenie i wysyłka do KSeF wymagają
              potwierdzenia statusu VAT.
            </small>
          </span>
          <span className="notice-action">
            Przejdź do ustawień <Icon name="chevron" size={15} />
          </span>
        </button>
      )}
      <section className="stat-grid">
        <StatCard
          label="Sprzedaż w tym miesiącu"
          value={formatMoney(data.stats.salesThisMonth)}
          note={`${data.stats.salesThisMonthCount} ${data.stats.salesThisMonthCount === 1 ? "faktura" : "faktur"}`}
          icon="bank"
          tone="green"
        />
        <StatCard
          label="Nieopłacone"
          value={formatMoney(data.stats.unpaidTotal)}
          note={`${data.stats.unpaidCount} ${data.stats.unpaidCount === 1 ? "dokument" : "dokumenty"}`}
          icon="clock"
          tone="amber"
        />
        <StatCard
          label="Wszystkie faktury"
          value={String(data.stats.invoiceCount)}
          note="w archiwum"
          icon="invoices"
          tone="blue"
        />
        <StatCard
          label="Czekają na decyzję"
          value={String(data.stats.draftsCount)}
          note="szkice do sprawdzenia"
          icon="receipt"
          tone="purple"
        />
      </section>
      <div className="dashboard-lower-grid">
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">OSTATNIE DOKUMENTY</span>
              <h3>Twoje faktury</h3>
            </div>
            <button
              className="text-button"
              onClick={() => onNavigate("invoices")}
            >
              Wszystkie <Icon name="arrow" size={15} />
            </button>
          </div>
          {recent.length ? (
            <div className="recent-list">
              {recent.map((invoice) => (
                <button
                  className="recent-row"
                  key={invoice.id}
                  onClick={() => onOpenInvoice(invoice.id)}
                >
                  <span className="invoice-icon-box">
                    <Icon name="receipt" size={18} />
                  </span>
                  <span className="recent-main">
                    <b>{invoice.number}</b>
                    <small>
                      {invoice.customerName || "Kontrahent"} ·{" "}
                      {formatDate(invoice.issueDate)}
                    </small>
                  </span>
                  <span className="recent-amount">
                    <b>{formatMoney(invoice.grossTotal)}</b>
                    <StatusBadge status={invoice.status} />
                  </span>
                  <Icon name="chevron" size={17} />
                </button>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon">
                <Icon name="invoices" size={24} />
              </div>
              <b>Na razie nic do zatwierdzenia.</b>
              <p>Jedna otwarta zakładka mniej.</p>
              <button
                className="text-button"
                onClick={() => onNavigate("customers")}
              >
                Dodaj kontrahenta <Icon name="arrow" size={15} />
              </button>
            </div>
          )}
        </section>
        <section className="panel side-panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">SZYBKI DOSTĘP</span>
              <h3>Twoje narzędzia</h3>
            </div>
          </div>
          <div className="quick-links">
            <QuickLink
              icon="assistant"
              title="Poproś asystenta"
              text="Opisz fakturę własnymi słowami"
              onClick={() => onNavigate("assistant")}
            />
            <QuickLink
              icon="customers"
              title="Baza kontrahentów"
              text={`${data.customers.length} zapisanych kontrahentów`}
              onClick={() => onNavigate("customers")}
            />
            <QuickLink
              icon="ksef"
              title="Status KSeF"
              text="Sprawdź dostępność środowiska"
              onClick={() => onNavigate("ksef")}
            />
          </div>
          <div className="side-ksef-note">
            <span className="status-dot status-dot-amber" />
            <span>
              <b>Środowisko {data.settings.ksefEnvironment}</b>
              <small>Wysyłka wymaga aktywnej konfiguracji i weryfikacji.</small>
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  note,
  icon,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  icon: string;
  tone: string;
}) {
  return (
    <article className="stat-card">
      <div className={`stat-icon stat-${tone}`}>
        <Icon name={icon} size={19} />
      </div>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-note">{note}</div>
      <span className={`stat-decoration stat-decoration-${tone}`} />
    </article>
  );
}

function QuickLink({
  icon,
  title,
  text,
  onClick,
}: {
  icon: string;
  title: string;
  text: string;
  onClick: () => void;
}) {
  return (
    <button className="quick-link" onClick={onClick}>
      <span className="quick-icon">
        <Icon name={icon} size={18} />
      </span>
      <span>
        <b>{title}</b>
        <small>{text}</small>
      </span>
      <Icon name="chevron" size={16} />
    </button>
  );
}

function InvoiceListView({
  invoices,
  onNew,
  onOpen,
}: {
  invoices: InvoiceListItem[];
  onNew: () => void;
  onOpen: (id: string) => void;
}) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const filtered = invoices.filter(
    (invoice) =>
      (filter === "all" ||
        invoice.status === filter ||
        (filter === "unpaid" && invoice.paymentStatus === "unpaid")) &&
      `${invoice.number} ${invoice.customerName ?? ""}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <span className="eyebrow">DOKUMENTY SPRZEDAŻOWE</span>
          <h2>Faktury</h2>
          <p>
            Tu sprawdzisz, co jest szkicem, co czeka na płatność i co trafiło do
            KSeF.
          </p>
        </div>
        <button className="button button-primary" onClick={onNew}>
          <Icon name="plus" size={17} /> Nowa faktura
        </button>
      </div>
      <section className="panel table-panel">
        <div className="table-toolbar">
          <div className="filter-pills">
            <button
              className={
                filter === "all" ? "filter-pill active" : "filter-pill"
              }
              onClick={() => setFilter("all")}
            >
              Wszystkie <span>{invoices.length}</span>
            </button>
            <button
              className={
                filter === "draft" ? "filter-pill active" : "filter-pill"
              }
              onClick={() => setFilter("draft")}
            >
              Szkice
            </button>
            <button
              className={
                filter === "approved" ? "filter-pill active" : "filter-pill"
              }
              onClick={() => setFilter("approved")}
            >
              Zatwierdzone
            </button>
            <button
              className={
                filter === "unpaid" ? "filter-pill active" : "filter-pill"
              }
              onClick={() => setFilter("unpaid")}
            >
              Nieopłacone
            </button>
          </div>
          <label className="search-input">
            <Icon name="search" size={17} />
            <input
              aria-label="Szukaj faktury"
              placeholder="Szukaj faktury…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
        {filtered.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Numer dokumentu</th>
                  <th>Kontrahent</th>
                  <th>Data wystawienia</th>
                  <th>Kwota brutto</th>
                  <th>Status</th>
                  <th>Płatność</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((invoice) => (
                  <tr key={invoice.id} onClick={() => onOpen(invoice.id)}>
                    <td>
                      <b>{invoice.number}</b>
                      <small className="table-subtext">FAKTURA VAT</small>
                    </td>
                    <td>{invoice.customerName || "—"}</td>
                    <td>{formatDate(invoice.issueDate)}</td>
                    <td className="money-cell">
                      {formatMoney(invoice.grossTotal)}
                    </td>
                    <td>
                      <StatusBadge status={invoice.status} />
                    </td>
                    <td>
                      <StatusBadge
                        status={invoice.paymentStatus}
                        kind="payment"
                      />
                    </td>
                    <td>
                      <button
                        aria-label={`Otwórz fakturę ${invoice.number}`}
                        className="icon-button"
                      >
                        <Icon name="chevron" size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon">
              <Icon name="invoices" size={24} />
            </div>
            <b>
              {search || filter !== "all"
                ? "Brak faktur dla tych filtrów"
                : "Nie ma tu jeszcze faktur"}
            </b>
            <p>
              {search || filter !== "all"
                ? "Brak faktur dla tych filtrów. Zmień filtr lub wyczyść wyszukiwanie."
                : "Nowa faktura zaczyna się od prostego szkicu."}
            </p>
            {!search && filter === "all" && (
              <button
                className="button button-primary button-small"
                onClick={onNew}
              >
                <Icon name="plus" size={16} /> Utwórz pierwszy szkic
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function CustomerModal({
  customer,
  onClose,
  onSaved,
}: {
  customer: Customer | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState({
    name: customer?.name ?? "",
    nip: customer?.nip ?? "",
    street: customer?.street ?? "",
    postalCode: customer?.postalCode ?? "",
    city: customer?.city ?? "",
    email: customer?.email ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = (key: keyof typeof form, value: string) =>
    setForm((cur) => ({ ...cur, [key]: value }));

  // ── submit (unchanged) ────────────────────────────────────────────
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await requestJson(
        customer ? `/api/customers/${customer.id}` : "/api/customers",
        { method: customer ? "PATCH" : "POST", body: JSON.stringify(form) },
      );
      await onSaved();
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Nie udało się zapisać kontrahenta.",
      );
    } finally {
      setBusy(false);
    }
  }

  // ── NIP‑lookup handler ──────────────────────────────────────────────
  async function lookupNip() {
    const nip = form.nip.replace(/\s+/g, "");
    if (!/^\d{10}$/.test(nip)) {
      setError("NIP musi mieć dokładnie 10 cyfr.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const resp = await fetch(
        `/api/customers/lookup?nip=${encodeURIComponent(nip)}`,
        { credentials: "same-origin" },
      );
      if (!resp.ok) {
        const txt = await resp.text();
        throw new Error(`Błąd API (${resp.status}): ${txt}`);
      }
      const data = await resp.json(); // { name, street, postalCode, city }
      set("name", data.name ?? "");
      set("street", data.street ?? "");
      set("postalCode", data.postalCode ?? "");
      set("city", data.city ?? "");
    } catch (e: any) {
      setError(e.message ?? "Nie udało się pobrać danych NIP.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalFrame
      title={customer ? "Edytuj kontrahenta" : "Dodaj kontrahenta"}
      subtitle="Dane kontrahenta są przechowywane w Twojej bazie."
      onClose={onClose}
    >
      <form onSubmit={submit} className="form-stack">
        <div className="form-grid">
          <label className="field-label span-two">
            Nazwa firmy *
            <input
              autoFocus
              value={form.name}
              onChange={(event) => set("name", event.target.value)}
              required
              maxLength={180}
              placeholder="ABC Sp. z o.o."
            />
          </label>
          <label className="field-label">
            NIP
            <input
              inputMode="numeric"
              value={form.nip}
              onChange={(event) => set("nip", event.target.value)}
              maxLength={20}
              placeholder="10 cyfr"
            />
            <button
              type="button"
              className="button button-small button-secondary"
              onClick={lookupNip}
              disabled={busy}
            >
              Pobierz z bazy NIP
            </button>
          </label>
          <label className="field-label">
            E‑mail
            <input
              type="email"
              value={form.email}
              onChange={(event) => set("email", event.target.value)}
              maxLength={254}
              placeholder="biuro@firma.pl"
            />
          </label>
          <label className="field-label span-two">
            Ulica i numer
            <input
              value={form.street}
              onChange={(event) => set("street", event.target.value)}
              maxLength={180}
              placeholder="ul. Przykładowa 12"
            />
          </label>
          <label className="field-label">
            Kod pocztowy
            <input
              value={form.postalCode}
              onChange={(event) => set("postalCode", event.target.value)}
              maxLength={12}
              placeholder="00-000"
            />
          </label>
          <label className="field-label">
            Miasto
            <input
              value={form.city}
              onChange={(event) => set("city", event.target.value)}
              maxLength={100}
              placeholder="Warszawa"
            />
          </label>
        </div>

        {error && (
          <div className="inline-error">
            <Icon name="warning" size={16} />
            {error}
          </div>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="button button-ghost"
            onClick={onClose}
          >
            Anuluj
          </button>
          <button className="button button-primary" disabled={busy}>
            {busy ? "Zapisywanie…" : "Zapisz kontrahenta"}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

function CustomersView({
  customers,
  invoices,
  onAdd,
  onEdit,
  onDelete,
}: {
  customers: Customer[];
  invoices: InvoiceListItem[];
  onAdd: () => void;
  onEdit: (customer: Customer) => void;
  onDelete: (customer: Customer) => void;
}) {
  const [search, setSearch] = useState("");
  const rows = customers.filter((customer) =>
    `${customer.name} ${customer.nip ?? ""} ${customer.city ?? ""}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <span className="eyebrow">BAZA FIRM</span>
          <h2>Kontrahenci</h2>
          <p>Zapisz dane raz. NIP nie musi być w głowie.</p>
        </div>
        <button className="button button-primary" onClick={onAdd}>
          <Icon name="plus" size={17} /> Dodaj kontrahenta
        </button>
      </div>
      <section className="panel table-panel">
        <div className="table-toolbar">
          <div className="table-count">
            {customers.length}{" "}
            {customers.length === 1 ? "kontrahent" : "kontrahentów"}
          </div>
          <label className="search-input">
            <Icon name="search" size={17} />
            <input
              aria-label="Szukaj kontrahenta"
              placeholder="Nazwa, NIP lub miasto…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
        {rows.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Firma</th>
                  <th>NIP</th>
                  <th>Miasto</th>
                  <th>Faktury</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <b>{customer.name}</b>
                      <small className="table-subtext">
                        {customer.email || "Dane kontaktowe nieuzupełnione"}
                      </small>
                    </td>
                    <td>
                      {customer.nip || <span className="muted">Brak NIP</span>}
                    </td>
                    <td>{customer.city || "—"}</td>
                    <td>
                      {
                        invoices.filter(
                          (invoice) => invoice.customerId === customer.id,
                        ).length
                      }
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          className="text-button"
                          onClick={() => onEdit(customer)}
                        >
                          Edytuj
                        </button>
                        <button
                          className="icon-button icon-danger"
                          aria-label={`Usuń ${customer.name}`}
                          onClick={() => onDelete(customer)}
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <div className="empty-icon">
              <Icon name="customers" size={24} />
            </div>
            <b>{search ? "Brak wyników" : "Dodaj pierwszego kontrahenta"}</b>
            <p>
              {search
                ? "Nie znaleziono firmy o podanej frazie."
                : "Dodaj pierwszego kontrahenta, żeby użyć jego danych przy wystawianiu faktury."}
            </p>
            {!search && (
              <button
                className="button button-primary button-small"
                onClick={onAdd}
              >
                <Icon name="plus" size={16} /> Dodaj kontrahenta
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function ServiceModal({
  service,
  onClose,
  onSaved,
}: {
  service: Service | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(service?.name ?? "");
  const [unit, setUnit] = useState(service?.unit ?? "usł.");
  const [netPrice, setNetPrice] = useState(service?.netPrice ?? "");
  const [vatRate, setVatRate] = useState(String(service?.vatRate ?? "23"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await requestJson(
        service ? `/api/services/${service.id}` : "/api/services",
        {
          method: service ? "PATCH" : "POST",
          body: JSON.stringify({
            name,
            unit,
            netPrice,
            vatRate: Number(vatRate),
          }),
        },
      );
      await onSaved();
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Nie udało się zapisać usługi.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalFrame
      title={service ? "Edytuj usługę" : "Dodaj usługę"}
      subtitle="Cena i stawka są propozycją — sprawdź je przed każdą fakturą."
      onClose={onClose}
    >
      <form onSubmit={submit} className="form-stack">
        <div className="form-grid">
          <label className="field-label span-two">
            Nazwa usługi *
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={180}
              required
              placeholder="np. Sprzątanie biura"
            />
          </label>
          <label className="field-label">
            Cena netto (PLN) *
            <input
              inputMode="decimal"
              value={netPrice}
              onChange={(event) => setNetPrice(event.target.value)}
              required
              placeholder="1500,00"
            />
          </label>
          <label className="field-label">
            Jednostka
            <input
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
              maxLength={32}
              placeholder="usł."
            />
          </label>
          <label className="field-label span-two">
            Stawka VAT *
            <select
              value={vatRate}
              onChange={(event) => setVatRate(event.target.value)}
            >
              <option value="23">23%</option>
              <option value="8">8%</option>
              <option value="5">5%</option>
              <option value="0">0% — wymaga weryfikacji podstawy</option>
            </select>
          </label>
        </div>
        <div className="inline-info">
          <Icon name="warning" size={16} /> Stawka jest propozycją katalogową,
          nie poradą podatkową.
        </div>
        {error && <div className="inline-error">{error}</div>}
        <div className="modal-actions">
          <button
            type="button"
            className="button button-ghost"
            onClick={onClose}
          >
            Anuluj
          </button>
          <button className="button button-primary" disabled={busy}>
            {busy ? "Zapisywanie…" : "Zapisz usługę"}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

function ServicesView({
  services,
  onAdd,
  onEdit,
  onArchive,
}: {
  services: Service[];
  onAdd: () => void;
  onEdit: (service: Service) => void;
  onArchive: (service: Service) => void;
}) {
  const active = services.filter((service) => service.active);
  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <span className="eyebrow">CENNIK I POZYCJE</span>
          <h2>Katalog usług</h2>
          <p>Zapisz usługę raz. Przepisywanie to słabe hobby.</p>
        </div>
        <button className="button button-primary" onClick={onAdd}>
          <Icon name="plus" size={17} /> Dodaj usługę
        </button>
      </div>
      <section className="service-grid">
        {active.map((service) => (
          <article className="service-card" key={service.id}>
            <div className="service-card-top">
              <span className="service-icon">
                <Icon name="services" size={19} />
              </span>
              <button className="text-button" onClick={() => onEdit(service)}>
                Edytuj
              </button>
            </div>
            <h3>{service.name}</h3>
            <div className="service-unit">
              Cena domyślna · za {service.unit}
            </div>
            <div className="service-price">
              {formatMoney(service.netPrice)} <small>netto</small>
            </div>
            <div className="service-card-footer">
              <span className="vat-tag">VAT {service.vatRate}%</span>
              <button
                className="text-button muted-action"
                onClick={() => onArchive(service)}
              >
                Archiwizuj
              </button>
            </div>
          </article>
        ))}
        <button className="service-add-card" onClick={onAdd}>
          <span className="add-circle">
            <Icon name="plus" size={20} />
          </span>
          <b>Dodaj nową usługę</b>
          <small>Uzupełnij cenę i stawkę VAT</small>
        </button>
      </section>
      {!active.length && (
        <section className="panel empty-state">
          <div className="empty-icon">
            <Icon name="services" size={24} />
          </div>
          <b>Katalog jest pusty</b>
          <p>Dodaj usługę, którą najczęściej fakturujesz.</p>
        </section>
      )}
    </div>
  );
}

function SettingsView({
  settings,
  onSaved,
  notify,
  onOpenWizard,
}: {
  settings: Settings;
  onSaved: () => Promise<unknown>;
  notify: (notification: Notification) => void;
  onOpenWizard: () => void;
}) {
  const [form, setForm] = useState({
    companyName: settings.companyName ?? "",
    nip: settings.nip ?? "",
    street: settings.street ?? "",
    postalCode: settings.postalCode ?? "",
    city: settings.city ?? "",
    bankAccount: settings.bankAccount ?? "",
    incomeTaxForm: settings.incomeTaxForm ?? "SCALE",
    vatStatus: (settings.vatStatus ?? "UNKNOWN").toUpperCase(),
    vatExemptionType: settings.vatExemptionType ?? "article_113",
    vatExemptionBasis: settings.vatExemptionBasis ?? "",
    vatExemptionDescription: settings.vatExemptionDescription ?? "",
    vatUeStatus: settings.vatUeStatus ?? "INACTIVE",
    ksefEnvironment: settings.ksefEnvironment ?? "TEST",
    ksefToken: "",
    defaultPaymentDays: settings.defaultPaymentDays ?? 14,
  });
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form, value: string | number) =>
    setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = {
        ...form,
        ...(form.ksefToken ? { ksefToken: form.ksefToken } : {}),
      };
      await requestJson<Settings>("/api/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      await onSaved();
      notify({ kind: "success", text: "Ustawienia firmy zostały zapisane." });
    } catch (cause) {
      notify({
        kind: "error",
        text:
          cause instanceof Error
            ? cause.message
            : "Nie udało się zapisać ustawień.",
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <span className="eyebrow">KONFIGURACJA</span>
          <h2>Ustawienia firmy</h2>
          <p>Dane sprzedawcy oraz konfiguracja KSeF API 2.0.</p>
        </div>
        <button
          type="button"
          className="button button-ghost"
          onClick={onOpenWizard}
        >
          <Icon name="assistant" size={17} /> Uruchom kreator konfiguracji
        </button>
      </div>
      <form className="settings-layout" onSubmit={submit}>
        <div className="settings-main">
          <section className="panel settings-panel">
            <div className="settings-section-head">
              <div className="settings-icon">
                <Icon name="customers" size={19} />
              </div>
              <div>
                <h3>Dane sprzedawcy</h3>
                <p>Te dane są potrzebne na fakturze i w XML.</p>
              </div>
            </div>
            <div className="form-grid">
              <label className="field-label span-two">
                Nazwa firmy
                <input
                  value={form.companyName}
                  onChange={(event) => set("companyName", event.target.value)}
                  maxLength={180}
                  placeholder="Pełna nazwa zgodna z rejestrem"
                />
              </label>
              <label className="field-label">
                NIP
                <input
                  inputMode="numeric"
                  value={form.nip}
                  onChange={(event) => set("nip", event.target.value)}
                  maxLength={20}
                  placeholder="10 cyfr"
                />
              </label>
              <label className="field-label">
                Numer rachunku
                <input
                  inputMode="text"
                  value={form.bankAccount}
                  onChange={(event) => set("bankAccount", event.target.value)}
                  maxLength={34}
                  placeholder="26 cyfr (opcjonalnie)"
                />
              </label>
              <label className="field-label span-two">
                Ulica i numer
                <input
                  value={form.street}
                  onChange={(event) => set("street", event.target.value)}
                  maxLength={180}
                  placeholder="ul. Przykładowa 12"
                />
              </label>
              <label className="field-label">
                Kod pocztowy
                <input
                  value={form.postalCode}
                  onChange={(event) => set("postalCode", event.target.value)}
                  maxLength={12}
                  placeholder="00-000"
                />
              </label>
              <label className="field-label">
                Miasto
                <input
                  value={form.city}
                  onChange={(event) => set("city", event.target.value)}
                  maxLength={100}
                  placeholder="Warszawa"
                />
              </label>
            </div>
          </section>
          <section className="panel settings-panel">
            <div className="settings-section-head">
              <div className="settings-icon settings-icon-gold">
                <Icon name="receipt" size={19} />
              </div>
              <div>
                <h3>Podatki i rozliczenia (PIT & VAT)</h3>
                <p>
                  Ustaw formę opodatkowania PIT i status VAT. To dwie osobne
                  decyzje.
                </p>
              </div>
            </div>
            <label className="field-label">
              Forma opodatkowania dochodu (PIT) — Sekcja A
              <select
                value={form.incomeTaxForm}
                onChange={(event) => set("incomeTaxForm", event.target.value)}
              >
                <option value="SCALE">
                  Skala podatkowa (zasady ogólne 12% / 32%)
                </option>
                <option value="LINEAR">Podatek liniowy (19%)</option>
                <option value="LUMP_SUM">
                  Ryczałt od przychodów ewidencjonowanych
                </option>
              </select>
              <small className="field-help">
                Wybór PIT nie zmienia stawek VAT na fakturach.
              </small>
            </label>
            <label className="field-label" style={{ marginTop: 12 }}>
              Status podatnika VAT — Sekcja B
              <select
                value={form.vatStatus}
                onChange={(event) => set("vatStatus", event.target.value)}
              >
                <option value="UNKNOWN">
                  Niepotwierdzony (UNKNOWN) — zatwierdzanie zablokowane
                </option>
                <option value="ACTIVE">Czynny podatnik VAT (ACTIVE)</option>
                <option value="EXEMPT">Zwolniony z VAT (EXEMPT)</option>
              </select>
            </label>
            {form.vatStatus === "EXEMPT" && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  marginTop: 10,
                }}
              >
                <label className="field-label">
                  Rodzaj zwolnienia z VAT
                  <select
                    value={form.vatExemptionType}
                    onChange={(event) =>
                      set("vatExemptionType", event.target.value)
                    }
                  >
                    <option value="article_113">
                      Zwolnienie podmiotowe (art. 113 ust. 1 i 9 — obrót do 200
                      tys. zł)
                    </option>
                    <option value="article_43">
                      Zwolnienie przedmiotowe (art. 43 ust. 1 — rodzaj usług)
                    </option>
                    <option value="custom">Inna podstawa prawna</option>
                  </select>
                </label>
                <label className="field-label">
                  Potwierdzona podstawa prawna zwolnienia
                  <textarea
                    rows={2}
                    value={form.vatExemptionBasis}
                    onChange={(event) =>
                      set("vatExemptionBasis", event.target.value)
                    }
                    maxLength={500}
                    placeholder="Wpisz podstawę potwierdzoną z biurem rachunkowym VATTAX"
                  />
                </label>
              </div>
            )}
            <div className="inline-info">
              <Icon name="warning" size={16} /> Status VAT UNKNOWN pozwala
              tworzyć szkice, ale blokuje zatwierdzanie i wysyłkę do KSeF.
            </div>
          </section>
          <section className="panel settings-panel">
            <div className="settings-section-head">
              <div className="settings-icon settings-icon-blue">
                <Icon name="ksef" size={19} />
              </div>
              <div>
                <h3>Integracja KSeF 2.0</h3>
                <p>Konfiguracja środowiska i tokena autoryzacyjnego KSeF.</p>
              </div>
            </div>
            <label className="field-label">
              Środowisko
              <select
                value={form.ksefEnvironment}
                onChange={(event) => set("ksefEnvironment", event.target.value)}
              >
                <option value="TEST">
                  TEST — środowisko testowe MF (api-test.ksef.mf.gov.pl)
                </option>
                <option value="DEMO">DEMO — środowisko przedprodukcyjne</option>
                <option value="PROD">PROD — produkcja KSeF</option>
              </select>
            </label>
            <label className="field-label span-two">
              Token autoryzacyjny KSeF
              <input
                type="password"
                value={form.ksefToken}
                onChange={(event) => set("ksefToken", event.target.value)}
                placeholder="Wklej token wygenerowany w Aplikacji Podatnika KSeF"
              />
              <small className="field-help">
                Token jest bezpiecznie przechowywany po stronie serwera i
                używany do szyfrowanego logowania do sesji online.
              </small>
            </label>
          </section>
        </div>
        <aside className="settings-side">
          <section className="panel settings-status-card">
            <span
              className={`settings-status-icon ${form.vatStatus === "UNKNOWN" ? "warning" : "success"}`}
            >
              <Icon
                name={form.vatStatus === "UNKNOWN" ? "warning" : "check"}
                size={20}
              />
            </span>
            <h3>
              {form.vatStatus === "UNKNOWN"
                ? "Status VAT wymaga uwagi"
                : "Dane podatkowe potwierdzone"}
            </h3>
            <p>
              {form.vatStatus === "UNKNOWN"
                ? "Zapis szkicu jest możliwy. Zatwierdzenie i wysyłka do KSeF wymagają potwierdzenia statusu VAT."
                : "Zatwierdzanie szkiców i wysyłka do KSeF są aktywne."}
            </p>
            <button
              className="button button-primary button-wide"
              disabled={busy}
            >
              {busy ? "Zapisywanie…" : "Zapisz ustawienia"}
            </button>
            <small className="settings-footnote">
              Zmiany rejestrowane są w dzienniku audytowym.
            </small>
          </section>
          <section className="panel settings-help">
            <b>Potrzebujesz pomocy?</b>
            <p>
              Poproś biuro rachunkowe VATTAX o potwierdzenie statusu VAT i
              podstaw zwolnienia.
            </p>
            <span>Operacje finansowe wymagają Twojej akceptacji.</span>
          </section>
        </aside>
      </form>
    </div>
  );
}

function KsefView({
  settings,
  notify,
}: {
  settings: Settings;
  notify: (notification: Notification) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    reachable: boolean;
    message: string;
    environment: string;
  } | null>(null);
  const tokenConfigured = Boolean(settings.ksefTokenConfigured);

  async function check() {
    setBusy(true);
    setResult(null);
    try {
      const status = await requestJson<{
        reachable: boolean;
        message: string;
        environment: string;
      }>("/api/ksef/status", { method: "POST", body: "{}" });
      setResult(status);
    } catch (cause) {
      notify({
        kind: "error",
        text:
          cause instanceof Error
            ? cause.message
            : "Nie udało się sprawdzić KSeF.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <span className="eyebrow">KSEF API 2.0</span>
          <h2>Połączenie z KSeF</h2>
          <p>
            Środowisko: <b>{settings.ksefEnvironment}</b> · Token KSeF:{" "}
            <b>
              {tokenConfigured ? "Skonfigurowany i aktywny" : "Brak tokena"}
            </b>
          </p>
        </div>
        <button
          className="button button-primary"
          onClick={check}
          disabled={busy}
        >
          <Icon name="ksef" size={17} />{" "}
          {busy ? "Sprawdzanie…" : "Sprawdź łączność"}
        </button>
      </div>
      <div className="ksef-layout">
        <section className="panel ksef-main-card">
          <div className="ksef-header">
            <div className="ksef-big-icon">
              <Icon name="ksef" size={27} />
            </div>
            <div>
              <span className="eyebrow">OFICJALNE API MF</span>
              <h3>Środowisko {settings.ksefEnvironment}</h3>
              <p>
                {settings.ksefEnvironment === "TEST"
                  ? "api-test.ksef.mf.gov.pl/v2"
                  : settings.ksefEnvironment === "DEMO"
                    ? "api-demo.ksef.mf.gov.pl/v2"
                    : "api.ksef.mf.gov.pl/v2"}
              </p>
            </div>
            <span
              className={`connection-pill ${result?.reachable ? "connection-ok" : "connection-off"}`}
            >
              <span className="status-dot" />
              {result?.reachable ? "Odpowiedź challenge" : "Niepołączono"}
            </span>
          </div>
          {result && (
            <div
              className={
                result.reachable
                  ? "ksef-result success-result"
                  : "ksef-result warning-result"
              }
            >
              <Icon name={result.reachable ? "check" : "warning"} size={17} />
              <span>{result.message}</span>
            </div>
          )}
          <div className="ksef-checklist">
            <KsefStep
              number="01"
              title="Dostęp do API"
              text="Dostęp do oficjalnego endpointu challenge w wybranym środowisku."
              state={result?.reachable ? "done" : "waiting"}
            />
            <KsefStep
              number="02"
              title="Kryptografia i Token"
              text={
                tokenConfigured
                  ? "Token skonfigurowany. Szyfrowanie RSA-OAEP SHA-256 i wymiana na JWT aktywne."
                  : "Uzupełnij token KSeF w Ustawieniach."
              }
              state={tokenConfigured ? "done" : "waiting"}
            />
            <KsefStep
              number="03"
              title="Walidacja XSD FA(3)"
              text="Lokalna walidacja przed wysyłką oficjalnym schematem FA(3) Ministerstwa Finansów."
              state="done"
            />
            <KsefStep
              number="04"
              title="Wysyłka sesyjna i UPO"
              text="Szyfrowana sesja interaktywna AES-256-CBC, pobieranie numeru KSeF i odbiór oficjalnego UPO."
              state={tokenConfigured ? "done" : "waiting"}
            />
          </div>
        </section>
        <aside className="panel ksef-side-card">
          <span className="security-shield">
            <Icon name="ksef" size={23} />
          </span>
          <h3>Bezpieczeństwo i standardy</h3>
          <ul>
            <li>Środowiska TEST, DEMO i PROD są w pełni rozdzielone.</li>
            <li>Tokeny ani klucze prywatne nie trafiają do przeglądarki.</li>
            <li>Każda wysyłka wymaga jawnego potwierdzenia użytkownika.</li>
            <li>Obliczenia w groszach (BigInt) eliminują błędy zaokrągleń.</li>
          </ul>
          <a
            className="documentation-link"
            href="https://api.ksef.mf.gov.pl/docs/v2"
            target="_blank"
            rel="noreferrer"
          >
            Dokumentacja API MF <Icon name="arrow" size={15} />
          </a>
        </aside>
      </div>
      <div className="ksef-blocked-note">
        <Icon name="check" size={18} />
        <span>
          <b>Integracja KSeF 2.0 jest gotowa</b>
          <small>
            Generowanie faktur XML w schemacie FA(3), szyfrowanie sesji kluczem
            publicznym MF, wymiana tokenów oraz pobieranie Urzędowych
            Poświadczeń Odbioru (UPO) są w pełni operacyjne.
          </small>
        </span>
      </div>
    </div>
  );
}

function KsefStep({
  number,
  title,
  text,
  state,
}: {
  number: string;
  title: string;
  text: string;
  state: "done" | "waiting" | "blocked";
}) {
  return (
    <div className={`ksef-step ksef-step-${state}`}>
      <span className="ksef-step-number">
        {state === "done" ? <Icon name="check" size={16} /> : number}
      </span>
      <span className="ksef-step-copy">
        <b>{title}</b>
        <small>{text}</small>
      </span>
      <span className="ksef-step-state">
        {state === "done"
          ? "Sprawdzone"
          : state === "blocked"
            ? "Zablokowane"
            : "Niezweryfikowane"}
      </span>
    </div>
  );
}

function AccountingView({
  invoices,
  settings,
}: {
  invoices: InvoiceListItem[];
  settings: Settings;
}) {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const monthInvoices = invoices.filter((invoice) =>
    invoice.issueDate.startsWith(month),
  );
  const countThisMonth = monthInvoices.length;

  const totalNet = monthInvoices.reduce(
    (acc, inv) => acc + (Number(inv.netTotal) || 0),
    0,
  );
  const totalVat = monthInvoices.reduce(
    (acc, inv) => acc + (Number(inv.vatTotal) || 0),
    0,
  );
  const totalGross = monthInvoices.reduce(
    (acc, inv) => acc + (Number(inv.grossTotal) || 0),
    0,
  );
  const ksefCount = monthInvoices.filter(
    (inv) => inv.ksefStatus === "accepted" && inv.ksefNumber,
  ).length;

  return (
    <div className="page-stack">
      <div className="page-intro-row">
        <div>
          <span className="eyebrow">VATTAX · OBIEG DOKUMENTÓW</span>
          <h2>Dokumenty dla księgowości</h2>
          <p>Jeden miesiąc, jedna paczka. Bez polowania na załączniki.</p>
        </div>
      </div>

      {/* Podsumowanie podatkowe miesiąca */}
      <div className="accounting-metrics-grid">
        <div className="panel metric-card">
          <small>SPRZEDAŻ NETTO ({month})</small>
          <b>{totalNet.toFixed(2)} zł</b>
          <span>Wartość podstawy opodatkowania</span>
        </div>
        <div className="panel metric-card">
          <small>NALEŻNY PODATEK VAT</small>
          <b>{totalVat.toFixed(2)} zł</b>
          <span>Podatek wykazany na fakturach</span>
        </div>
        <div className="panel metric-card">
          <small>ŁĄCZNIE BRUTTO</small>
          <b>{totalGross.toFixed(2)} zł</b>
          <span>Należności ogółem</span>
        </div>
        <div className="panel metric-card">
          <small>WYSŁANE DO KSEF</small>
          <b>
            {ksefCount} / {countThisMonth}
          </b>
          <span>Faktury z oficjalnym UPO</span>
        </div>
      </div>

      <div className="accounting-grid">
        <section className="panel export-card">
          <div className="export-visual">
            <Icon name="accounting" size={28} />
          </div>
          <span className="eyebrow">KOMPLET DOKUMENTÓW DLA KSIĘGOWEJ</span>
          <h3>Paczka ZIP dla VATTAX</h3>
          <p>
            Archiwum zawiera rozszerzony rejestr sprzedaży VAT (CSV), oficjalne
            pliki XML FA(3), pobrane z KSeF urzędowe poświadczenia UPO oraz
            raport kontrolny.
          </p>

          <label className="field-label" style={{ marginBottom: 14 }}>
            Wybierz okres rozliczeniowy
            <input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
          </label>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <a
              className="button button-primary button-wide"
              href={`/api/export/zip?month=${encodeURIComponent(month)}`}
            >
              <Icon name="download" size={17} /> Pobierz pełną paczkę ZIP (CSV +
              XML + UPO)
            </a>
            <a
              className="button button-ghost button-wide"
              href={`/api/export?month=${encodeURIComponent(month)}`}
            >
              <Icon name="download" size={17} /> Pobierz tylko rejestr
              tabelaryczny (CSV)
            </a>
          </div>
          <small className="export-count" style={{ marginTop: 12 }}>
            {countThisMonth} {countThisMonth === 1 ? "dokument" : "dokumentów"}{" "}
            za wybrany okres ·{" "}
            {settings.companyName || "Dane firmy nieuzupełnione"}
          </small>
        </section>

        <section className="panel export-info">
          <span className="settings-icon settings-icon-green">
            <Icon name="bank" size={19} />
          </span>
          <h3>Standard przekazania VATTAX</h3>
          <p>
            Paczka jest w pełni przystosowana do importu w systemach księgowych.
            Zawiera kompletne dowody sprzedaży niezbędne do deklaracji JPK_V7M.
          </p>
          <div className="export-info-list">
            <span>
              <Icon name="check" size={15} /> Kompletne archiwum ZIP
              (01_rejestr, 02_xml, 03_upo, 04_raport)
            </span>
            <span>
              <Icon name="check" size={15} /> Oficjalny schemat XML FA(3)
              zwalidowany XSD
            </span>
            <span>
              <Icon name="check" size={15} /> Autentyczne pliki UPO z
              Ministerstwa Finansów
            </span>
            <span>
              <Icon name="check" size={15} /> Raport kontrolny z sumami
              kontrolnymi
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}

function AssistantView({
  messages,
  onSend,
  onConfirmAction,
  onOpenDraft,
  busy,
}: {
  messages: AssistantMessage[];
  onSend: (message: string) => Promise<void>;
  onConfirmAction: (action: ProposedAction) => Promise<void>;
  onOpenDraft: (draft: DraftPrefill) => void;
  busy: boolean;
}) {
  const [text, setText] = useState("");
  const bottomRef = useMemo(
    () => ({ current: null as HTMLDivElement | null }),
    [],
  );
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, bottomRef]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    const value = text.trim();
    setText("");
    await onSend(value);
  }
  const suggestions = [
    "Dodaj kontrahenta Pol-Bud Sp. z o.o., NIP: 5250005834",
    "Dodaj nową usługę Konsultacje IT, 250 zł netto, VAT 23%",
    "Oznacz fakturę 003/2026 jako opłaconą",
    "Przygotuj fakturę dla ABC za usługę sprzątania, 1500 zł netto",
    "Pokaż podsumowanie faktur z tego miesiąca",
  ];
  const modeLabel = (m?: string) => {
    if (m === "action_executed") return "Akcja wykonana w systemie";
    if (m === "openai_structured") return "OpenAI (GPT-4o)";
    if (m === "openrouter_structured") return "OpenRouter (Fallback)";
    return "Tryb lokalny · reguły";
  };
  return (
    <div className="assistant-layout">
      <section className="panel assistant-panel">
        <div className="assistant-title">
          <div className="assistant-avatar">
            <Icon name="assistant" size={22} />
          </div>
          <div>
            <h3>Asystent DopamiNETTO</h3>
            <span>
              <span className="online-dot" /> Asystent biznesowy & KSeF
            </span>
          </div>
          <span className="assistant-safe">
            <Icon name="ksef" size={14} /> Asystent aktywny
          </span>
        </div>
        <div className="chat-scroll">
          <div className="assistant-welcome">
            <div className="assistant-welcome-icon">
              <Icon name="assistant" size={26} />
            </div>
            <h3>Co dziś ogarniamy?</h3>
            <p>
              Mogę przygotować szkic faktury albo znaleźć dokument. Napisz, co
              dziś ogarniamy.
            </p>
          </div>
          <div className="chat-suggestions">
            {suggestions.map((suggestion) => (
              <button key={suggestion} onClick={() => setText(suggestion)}>
                {suggestion} <Icon name="arrow" size={14} />
              </button>
            ))}
          </div>
          {messages.map((message, index) => (
            <div
              className={`chat-message message-${message.role}`}
              key={`${index}-${message.text.slice(0, 10)}`}
            >
              <div className="chat-avatar">
                {message.role === "assistant" ? (
                  <Icon name="assistant" size={15} />
                ) : (
                  "M"
                )}
              </div>
              <div className="chat-bubble">
                <p style={{ whiteSpace: "pre-line" }}>{message.text}</p>
                {message.mode && (
                  <small className="assistant-mode">
                    {modeLabel(message.mode)}
                  </small>
                )}
                {message.action && (
                  <div className="assistant-action-card">
                    <div className="assistant-action-head">
                      <Icon name="check" size={17} />
                      <b>{message.action.title}</b>
                    </div>
                    <p className="assistant-action-desc">
                      {message.action.description}
                    </p>
                    <div className="assistant-action-buttons">
                      <button
                        className="button button-primary button-small"
                        disabled={busy}
                        onClick={() => onConfirmAction(message.action!)}
                      >
                        <Icon name="check" size={14} /> Zatwierdź i wykonaj
                      </button>
                    </div>
                  </div>
                )}
                {message.summary && (
                  <div className="assistant-summary-card">
                    <div className="assistant-summary-head">
                      <Icon name="receipt" size={16} />
                      <b>Podsumowanie miesiąca: {message.summary.month}</b>
                    </div>
                    <div className="assistant-summary-grid">
                      <div>
                        <span>Faktury</span>
                        <b>{message.summary.invoicesCount} szt.</b>
                      </div>
                      <div>
                        <span>Suma netto</span>
                        <b>{formatMoney(message.summary.sumNet)}</b>
                      </div>
                      <div>
                        <span>Należny VAT</span>
                        <b>{formatMoney(message.summary.sumVat)}</b>
                      </div>
                      <div className="gross">
                        <span>Do zapłaty (brutto)</span>
                        <b>{formatMoney(message.summary.sumGross)}</b>
                      </div>
                    </div>
                  </div>
                )}
                {message.ksefStats && (
                  <div className="assistant-ksef-stats">
                    <div className="ksef-stat-badge accepted">
                      ✓ Zaakceptowane: <b>{message.ksefStats.accepted}</b>
                    </div>
                    <div className="ksef-stat-badge submitted">
                      ⏳ W toku: <b>{message.ksefStats.submitted}</b>
                    </div>
                    <div className="ksef-stat-badge rejected">
                      ⚠️ Błędy: <b>{message.ksefStats.rejected}</b>
                    </div>
                    <div className="ksef-stat-badge draft">
                      📋 Szkice: <b>{message.ksefStats.notStarted}</b>
                    </div>
                  </div>
                )}
                {message.reminder && (
                  <div className="assistant-reminder-card">
                    <div className="reminder-header">
                      <div>
                        <b>
                          Przypomnienie dla:{" "}
                          {message.reminder.customerName || "Kontrahenta"}
                        </b>
                        <small>
                          Faktura {message.reminder.invoiceNumber} ·{" "}
                          {message.reminder.grossTotal} zł
                        </small>
                      </div>
                      <button
                        className="button button-ghost button-small"
                        onClick={() => {
                          navigator.clipboard.writeText(message.reminder!.text);
                          window.dispatchEvent(
                            new CustomEvent("magdalena-notice", {
                              detail: {
                                kind: "success",
                                text: "Treść przypomnienia skopiowana do schowka!",
                              },
                            }),
                          );
                        }}
                      >
                        Kopiuj treść
                      </button>
                    </div>
                    <pre className="reminder-body">{message.reminder.text}</pre>
                  </div>
                )}
                {message.draft && (
                  <div className="draft-proposal">
                    <div className="draft-proposal-head">
                      <Icon name="receipt" size={17} />
                      <b>Propozycja szkicu faktury</b>
                    </div>
                    <div className="draft-proposal-grid">
                      <span>Kontrahent</span>
                      <b>
                        {message.draft.customerName ||
                          (message.draft.customerCandidates?.length
                            ? "Wybierz kontrahenta"
                            : "Nie znaleziono")}
                      </b>
                      <span>Usługa</span>
                      <b>
                        {message.draft.description ||
                          (message.draft.lines?.length
                            ? `${message.draft.lines.length} pozycji`
                            : "Do uzupełnienia")}
                      </b>
                      <span>Kwota netto</span>
                      <b>
                        {message.draft.unitPriceNet
                          ? `${message.draft.unitPriceNet} zł`
                          : "Do uzupełnienia"}
                      </b>
                      <span>Stawka VAT</span>
                      <b>
                        {message.draft.vatRate === null ||
                        message.draft.vatRate === undefined
                          ? "Do potwierdzenia"
                          : `${message.draft.vatRate}%`}
                      </b>
                    </div>
                    {message.missing?.length ? (
                      <div className="missing-fields">
                        Do sprawdzenia: {message.missing.join(" · ")}
                      </div>
                    ) : null}
                    <button
                      className="button button-primary button-small"
                      onClick={() => onOpenDraft(message.draft!)}
                    >
                      Otwórz formularz i sprawdź <Icon name="arrow" size={15} />
                    </button>
                  </div>
                )}
                {message.results?.length ? (
                  <div className="assistant-results">
                    {message.results.map((result, resultIndex) => (
                      <div key={resultIndex}>
                        <b>
                          {String(result.number ?? result.name ?? "Dokument")}
                        </b>
                        <span>
                          {String(result.customerName ?? result.nip ?? "")}
                        </span>
                        <strong>
                          {result.grossTotal || result.gross
                            ? formatMoney(
                                String(result.grossTotal ?? result.gross),
                              )
                            : ""}
                        </strong>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
          {busy && (
            <div className="typing-indicator">
              <span />
              <span />
              <span />
            </div>
          )}
          <div ref={bottomRef} />
        </div>
        <form className="chat-compose" onSubmit={submit}>
          <textarea
            aria-label="Wpisz polecenie dla asystenta"
            rows={1}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submit(event);
              }
            }}
            placeholder="Napisz, co chcesz przygotować…"
            maxLength={2000}
          />
          <button
            aria-label="Wyślij polecenie"
            className="send-button"
            disabled={!text.trim() || busy}
          >
            <Icon name="arrow" size={18} />
          </button>
          <small>Enter, aby wysłać · Shift+Enter, nowa linia</small>
        </form>
      </section>
      <aside className="assistant-aside">
        <div className="assistant-capability">
          <span className="assistant-cap-icon">
            <Icon name="ksef" size={18} />
          </span>
          <b>Ty decydujesz</b>
          <p>
            Asystent nie zatwierdza faktur, nie zmienia ustawień i nie wysyła
            dokumentów do KSeF.
          </p>
        </div>
        <div className="assistant-capability">
          <span className="assistant-cap-icon assistant-cap-purple">
            <Icon name="assistant" size={18} />
          </span>
          <b>Minimalny dostęp do danych</b>
          <p>
            Do dostawcy AI wysyłany jest wyłącznie tekst Twojego polecenia. Dane
            firm i bazy nie są dołączane do promptu.
          </p>
        </div>
        <div className="assistant-mode-card">
          <span className="eyebrow">KONFIGURACJA AI</span>
          <b>
            {messages.some((message) => message.mode === "openai_structured")
              ? "OpenAI aktywne"
              : messages.some(
                    (message) => message.mode === "openrouter_structured",
                  )
                ? "OpenRouter (Fallback)"
                : "OpenRouter / Lokalny"}
          </b>
          <small>
            Aktywny fallback OpenRouter / OpenAI. Asystent automatycznie
            przełącza się na działającego dostawcę bez przerywania pracy.
          </small>
        </div>
      </aside>
    </div>
  );
}

function InvoiceModal({
  customers,
  services,
  prefill,
  editing,
  onClose,
  onCreated,
}: {
  customers: Customer[];
  services: Service[];
  prefill: DraftPrefill | null;
  editing?: InvoiceDetail | null;
  onClose: () => void;
  onCreated: () => Promise<unknown>;
}) {
  type LineForm = {
    description: string;
    quantity: string;
    unit: string;
    unitPriceNet: string;
    vatRate: string;
    vatExempt: boolean;
    serviceId: string;
  };
  const [customerId, setCustomerId] = useState(
    editing?.invoice.customerId ?? prefill?.customerId ?? "",
  );
  const [issueDate, setIssueDate] = useState(
    editing?.invoice.issueDate ?? new Date().toISOString().slice(0, 10),
  );
  const [saleDate, setSaleDate] = useState(
    editing?.invoice.saleDate ?? new Date().toISOString().slice(0, 10),
  );
  const [paymentDays, setPaymentDays] = useState(
    String(editing?.invoice.paymentDays ?? prefill?.paymentDays ?? 14),
  );
  const [note, setNote] = useState(editing?.invoice.note ?? "");
  const [recoveryNumber, setRecoveryNumber] = useState("");
  const initialLines: LineForm[] = editing?.invoice.items?.length
    ? editing.invoice.items.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unit: l.unit,
        unitPriceNet: l.unitPriceNet,
        vatRate: l.vatExempt ? "zw" : String(l.vatRate),
        vatExempt: l.vatExempt === true,
        serviceId: "",
      }))
    : prefill?.lines && prefill.lines.length > 0
      ? prefill.lines.map((l) => ({
          description: l.description,
          quantity: l.quantity,
          unit: l.unit,
          unitPriceNet: l.unitPriceNet,
          vatRate:
            l.vatRate === null || l.vatRate === undefined
              ? ""
              : String(l.vatRate),
          vatExempt: false,
          serviceId: "",
        }))
      : [
          {
            description: prefill?.description ?? "",
            quantity: prefill?.quantity ?? "1",
            unit: prefill?.unit ?? "usł.",
            unitPriceNet: prefill?.unitPriceNet ?? "",
            vatRate:
              prefill?.vatRate === null || prefill?.vatRate === undefined
                ? ""
                : String(prefill.vatRate),
            vatExempt: false,
            serviceId: "",
          },
        ];
  const [lines, setLines] = useState<LineForm[]>(initialLines);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const idempotencyKey = useRef("");
  const calculated = useMemo(() => {
    if (
      lines.some(
        (line) => !line.vatRate || !line.unitPriceNet || !line.description,
      )
    )
      return null;
    try {
      return calculateInvoiceLines(
        lines.map((line) => ({
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitPriceNet: line.unitPriceNet,
          vatRate: line.vatRate === "zw" ? 0 : Number(line.vatRate),
          vatExempt: line.vatRate === "zw",
        })),
      );
    } catch {
      return null;
    }
  }, [lines]);
  const updateLine = (index: number, patch: Partial<LineForm>) =>
    setLines((current) =>
      current.map((line, itemIndex) =>
        itemIndex === index ? { ...line, ...patch } : line,
      ),
    );
  function selectService(index: number, serviceId: string) {
    const service = services.find((item) => item.id === serviceId);
    if (!service) {
      updateLine(index, { serviceId: "" });
      return;
    }
    updateLine(index, {
      serviceId,
      description: service.name,
      unit: service.unit,
      unitPriceNet: service.netPrice,
      vatRate: String(service.vatRate),
      vatExempt: false,
    });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!idempotencyKey.current) idempotencyKey.current = crypto.randomUUID();
      const payload = {
        customerId,
        issueDate,
        saleDate,
        paymentDays: Number(paymentDays),
        note,
        recoveryNumber: recoveryNumber.trim(),
        items: lines.map((line) => ({
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitPriceNet: line.unitPriceNet,
          vatRate: line.vatRate === "zw" ? 0 : Number(line.vatRate),
          vatExempt: line.vatRate === "zw",
        })),
      };
      await requestJson<InvoiceListItem>(
        editing ? `/api/invoices/${editing.invoice.id}` : "/api/invoices",
        {
          method: editing ? "PATCH" : "POST",
          body: JSON.stringify(
            editing
              ? { ...payload, action: "update_draft" }
              : { ...payload, idempotencyKey: idempotencyKey.current },
          ),
        },
      );
      await onCreated();
      onClose();
      window.setTimeout(
        () =>
          window.dispatchEvent(
            new CustomEvent("magdalena-notice", {
              detail: {
                kind: "success",
                text: editing
                  ? "Szkic został zaktualizowany."
                  : "Szkic zapisany. Możesz do niego wrócić.",
              },
            }),
          ),
        0,
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Nie udało się zapisać szkicu.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <ModalFrame
      title={editing ? `Edytuj szkic ${editing.invoice.number}` : "Nowa faktura"}
      subtitle={editing ? "Zmiany dotyczą tylko lokalnego szkicu i nie wysyłają dokumentu." : "Utwórz szkic do sprawdzenia. Zapis nie wysyła dokumentu."}
      onClose={onClose}
      large
    >
      <form onSubmit={submit} className="invoice-form">
        <div className="invoice-form-top">
          <label className="field-label">
            Kontrahent *
            <select
              value={customerId}
              onChange={(event) => setCustomerId(event.target.value)}
              required
            >
              <option value="">Wybierz firmę…</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                  {customer.nip ? ` · NIP ${customer.nip}` : ""}
                </option>
              ))}
            </select>
            {customers.length === 0 && (
              <small className="field-help">
                Najpierw dodaj kontrahenta w zakładce Kontrahenci.
              </small>
            )}
          </label>
          <label className="field-label">
            Termin płatności
            <select
              value={paymentDays}
              onChange={(event) => setPaymentDays(event.target.value)}
            >
              <option value="0">Płatność natychmiastowa</option>
              <option value="7">7 dni</option>
              <option value="14">14 dni</option>
              <option value="30">30 dni</option>
              <option value="60">60 dni</option>
            </select>
          </label>
          <label className="field-label">
            Data wystawienia
            <input
              type="date"
              value={issueDate}
              onChange={(event) => setIssueDate(event.target.value)}
              required
            />
          </label>
          <label className="field-label">
            Data sprzedaży/usługi
            <input
              type="date"
              value={saleDate}
              onChange={(event) => setSaleDate(event.target.value)}
              required
            />
          </label>
          {!editing && (
            <label className="field-label">
              Przywróć usunięty numer (opcjonalnie)
              <input
                value={recoveryNumber}
                onChange={(event) => setRecoveryNumber(event.target.value)}
                placeholder="np. 002/2026"
                pattern="\d{3,4}/20\d{2}"
              />
              <small className="field-help">Dostępne tylko dla numeru usuniętego wcześniej szkicu.</small>
            </label>
          )}
        </div>
        <div className="invoice-line-heading">
          <div>
            <span className="eyebrow">POZYCJE FAKTURY</span>
            <h3>Za co wystawiamy?</h3>
          </div>
          <button
            className="button button-ghost button-small"
            type="button"
            onClick={() =>
              setLines((current) => [
                ...current,
                {
                  description: "",
                  quantity: "1",
                  unit: "usł.",
                  unitPriceNet: "",
                  vatRate: "",
                  vatExempt: false,
                  serviceId: "",
                },
              ])
            }
          >
            <Icon name="plus" size={15} /> Dodaj pozycję
          </button>
        </div>
        <div className="invoice-line-table">
          <div className="invoice-line-head">
            <span>Usługa / opis</span>
            <span>Ilość</span>
            <span>Cena netto</span>
            <span>VAT</span>
            <span>Netto</span>
            <span />
          </div>
          {lines.map((line, index) => (
            <div className="invoice-line-row" key={index}>
              <div className="line-description">
                <select
                  aria-label="Wybierz usługę z katalogu"
                  value={line.serviceId}
                  onChange={(event) => selectService(index, event.target.value)}
                >
                  <option value="">Usługa z katalogu (opcjonalnie)</option>
                  {services
                    .filter((service) => service.active)
                    .map((service) => (
                      <option value={service.id} key={service.id}>
                        {service.name}
                      </option>
                    ))}
                </select>
                <input
                  aria-label="Opis usługi"
                  value={line.description}
                  onChange={(event) =>
                    updateLine(index, { description: event.target.value })
                  }
                  required
                  maxLength={256}
                  placeholder="Opis usługi"
                />
              </div>
              <input
                aria-label="Ilość"
                inputMode="decimal"
                value={line.quantity}
                onChange={(event) =>
                  updateLine(index, { quantity: event.target.value })
                }
                required
                placeholder="1"
              />
              <input
                aria-label="Cena jednostkowa netto"
                inputMode="decimal"
                value={line.unitPriceNet}
                onChange={(event) =>
                  updateLine(index, { unitPriceNet: event.target.value })
                }
                required
                placeholder="0,00"
              />
              <select
                aria-label="Stawka VAT"
                value={line.vatRate}
                onChange={(event) =>
                  updateLine(index, {
                    vatRate: event.target.value,
                    vatExempt: event.target.value === "zw",
                  })
                }
                required
              >
                <option value="">Wybierz</option>
                <option value="23">23%</option>
                <option value="8">8%</option>
                <option value="5">5%</option>
                <option value="0">0%</option>
                <option value="zw">zw.</option>
              </select>
              <strong>
                {(() => {
                  try {
                    const amount = calculateInvoiceLines([
                      {
                        description: line.description || "x",
                        quantity: line.quantity,
                        unitPriceNet: line.unitPriceNet || "0",
                        vatRate: line.vatRate === "zw" ? 0 : Number(line.vatRate || 0),
                        vatExempt: line.vatRate === "zw",
                      },
                    ]);
                    return formatMoney(amount.netTotal);
                  } catch {
                    return "—";
                  }
                })()}
              </strong>
              <button
                type="button"
                className="icon-button icon-danger"
                aria-label="Usuń pozycję"
                disabled={lines.length === 1}
                onClick={() =>
                  setLines((current) =>
                    current.filter((_, lineIndex) => lineIndex !== index),
                  )
                }
              >
                <Icon name="close" size={15} />
              </button>
            </div>
          ))}
        </div>
        <label className="field-label">
          Uwagi (opcjonalnie)
          <textarea
            rows={2}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
            placeholder="Dodatkowe informacje na fakturze"
          />
        </label>
        <div className="invoice-total-box">
          <div>
            <span>Razem netto</span>
            <b>{calculated ? formatMoney(calculated.netTotal) : "—"}</b>
          </div>
          <div>
            <span>VAT</span>
            <b>{calculated ? formatMoney(calculated.vatTotal) : "—"}</b>
          </div>
          <div className="invoice-total-gross">
            <span>Do zapłaty</span>
            <b>{calculated ? formatMoney(calculated.grossTotal) : "—"}</b>
          </div>
        </div>
        <div className="inline-info">
          <Icon name="warning" size={16} /> Stawka VAT nie została automatycznie
          dobrana. Zweryfikuj ją z VATTAX; faktura pozostanie szkicem.
        </div>
        {error && (
          <div className="inline-error">
            <Icon name="warning" size={16} />
            {error}
          </div>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button button-ghost"
            onClick={onClose}
          >
            Anuluj
          </button>
          <button
            className="button button-primary"
            disabled={busy || !customers.length}
          >
            {busy ? "Zapisywanie szkicu…" : "Zapisz szkic"}
            <Icon name="arrow" size={16} />
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

function InvoiceDetailModal({
  id,
  settings,
  onClose,
  onChanged,
  onEdit,
  notify,
}: {
  id: string;
  settings: Settings;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
  onEdit: (detail: InvoiceDetail) => void;
  notify: (notification: Notification) => void;
}) {
  const [detail, setDetail] = useState<InvoiceDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [sendBlocked, setSendBlocked] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setDetail(await requestJson<InvoiceDetail>(`/api/invoices/${id}`));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Nie udało się wczytać faktury.",
      );
    }
  }, [id]);
  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);
  const xmlAvailable =
    settings.vatStatus?.toUpperCase() !== "UNKNOWN" &&
    settings.vatStatus?.toUpperCase() !== "UNCONFIRMED" &&
    Boolean(
      settings.companyName &&
      settings.nip &&
      settings.street &&
      settings.postalCode &&
      settings.city,
    );
  async function approve() {
    setBusy(true);
    setError("");
    try {
      await requestJson(`/api/invoices/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "approve" }),
      });
      setConfirmApprove(false);
      await load();
      await onChanged();
      notify({
        kind: "success",
        text: "Faktura została zatwierdzona lokalnie. Gotowa do wysyłki do KSeF.",
      });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Nie udało się zatwierdzić faktury.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function markPaid() {
    setBusy(true);
    try {
      await requestJson(`/api/invoices/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "mark_paid" }),
      });
      await load();
      await onChanged();
      notify({
        kind: "success",
        text: "Status płatności został zaktualizowany.",
      });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Nie udało się zmienić statusu płatności.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function deleteDraft() {
    if (!window.confirm("Usunąć ten szkic? Tej operacji nie można cofnąć."))
      return;
    setBusy(true);
    setError("");
    try {
      await requestJson(`/api/invoices/${id}`, { method: "DELETE" });
      await onChanged();
      onClose();
      notify({ kind: "success", text: "Szkic faktury został usunięty." });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Nie udało się usunąć szkicu.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function sendToKsef() {
    if (!detail) return;
    if (
      !window.confirm(
        "Potwierdzasz wysyłkę tej faktury do wybranego środowiska KSeF? Po rozpoczęciu próby ponowna wysyłka zostanie zablokowana.",
      )
    )
      return;
    setBusy(true);
    setSendBlocked("");
    try {
      const result = await requestJson<{
        message: string;
        state?: string;
        code?: string;
      }>("/api/ksef/submit", {
        method: "POST",
        body: JSON.stringify({ invoiceId: id, confirm: true }),
      });
      await load();
      await onChanged();
      notify({
        kind: result.state === "submitted" ? "success" : "info",
        text: result.message,
      });
    } catch (cause) {
      setSendBlocked(
        cause instanceof Error ? cause.message : "Wysyłka nie powiodła się.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function checkKsefStatus() {
    if (!detail) return;
    setBusy(true);
    setSendBlocked("");
    try {
      const result = await requestJson<{
        status: string;
        message: string;
        ksefNumber?: string;
        hasUpo?: boolean;
      }>(`/api/invoices/${id}/ksef-status`, { method: "POST", body: "{}" });
      await load();
      await onChanged();
      notify({
        kind: result.status === "accepted" ? "success" : "info",
        text: result.message,
      });
    } catch (cause) {
      setSendBlocked(
        cause instanceof Error ? cause.message : "Błąd sprawdzania statusu.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!detail)
    return (
      <ModalFrame
        title="Podgląd faktury"
        subtitle="Wczytuję dokument…"
        onClose={onClose}
      >
        <div className="loading-inline">{error || "Pobieranie faktury…"}</div>
      </ModalFrame>
    );
  const invoice = detail.invoice;
  const buyer = detail.customer;
  return (
    <ModalFrame
      title={`Faktura ${invoice.number}`}
      subtitle={`${buyer?.name ?? "Kontrahent"} · ${formatDate(invoice.issueDate)}`}
      onClose={onClose}
      large
    >
      <div className="invoice-detail-tools">
        <StatusBadge status={invoice.status} />
        <span className="detail-tool-spacer" />
        <button
          className="button button-ghost button-small"
          onClick={() => window.print()}
        >
          <Icon name="download" size={15} /> Zapisz / drukuj PDF
        </button>
        <a
          className={`button button-ghost button-small ${xmlAvailable ? "" : "disabled-link"}`}
          href={xmlAvailable ? `/api/invoices/${id}/xml` : undefined}
          aria-disabled={!xmlAvailable}
          title={
            xmlAvailable
              ? "Pobierz oficjalny XML FA(3)"
              : "Uzupełnij dane firmy i potwierdź VAT"
          }
        >
          <Icon name="download" size={15} /> Pobierz XML FA(3)
        </a>
        {invoice.ksefUpo && invoice.ksefNumber && (
          <a
            className="button button-ghost button-small"
            href={`/api/invoices/${id}/upo`}
          >
            <Icon name="download" size={15} /> Pobierz UPO
          </a>
        )}
      </div>
      <div className="print-document">
        <div className="print-invoice-header">
          <div>
            <span className="eyebrow">FAKTURA VAT</span>
            <h2>{invoice.number}</h2>
          </div>
          <div className="invoice-stamp">
            {invoice.status === "draft"
              ? "SZKIC"
              : statusLabel(invoice.status).toUpperCase()}
          </div>
        </div>
        <div className="invoice-parties">
          <div>
            <small>SPRZEDAWCA</small>
            <b>{settings.companyName || "Uzupełnij dane firmy"}</b>
            <span>
              {settings.nip ? `NIP: ${settings.nip}` : "NIP do uzupełnienia"}
            </span>
            <span>{settings.street || "—"}</span>
            <span>
              {[settings.postalCode, settings.city].filter(Boolean).join(" ")}
            </span>
          </div>
          <div>
            <small>NABYWCA</small>
            <b>{buyer?.name ?? "—"}</b>
            <span>{buyer?.nip ? `NIP: ${buyer.nip}` : "NIP niepodany"}</span>
            <span>{buyer?.street || "—"}</span>
            <span>
              {[buyer?.postalCode, buyer?.city].filter(Boolean).join(" ")}
            </span>
          </div>
        </div>
        <div className="invoice-dates">
          <span>
            Data wystawienia <b>{formatDate(invoice.issueDate)}</b>
          </span>
          <span>
            Data sprzedaży{" "}
            <b>{formatDate(invoice.saleDate || invoice.issueDate)}</b>
          </span>
          <span>
            Termin płatności <b>{formatDate(invoice.dueDate)}</b>
          </span>
        </div>
        <div className="table-wrap invoice-items-wrap">
          <table className="data-table invoice-items-table">
            <thead>
              <tr>
                <th>Lp.</th>
                <th>Nazwa usługi</th>
                <th>Ilość</th>
                <th>Cena netto</th>
                <th>VAT</th>
                <th>Netto</th>
                <th>Brutto</th>
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((line, index) => (
                <tr key={index}>
                  <td>{index + 1}</td>
                  <td>{line.description}</td>
                  <td>
                    {line.quantity} {line.unit}
                  </td>
                  <td>{formatMoney(line.unitPriceNet)}</td>
                  <td>{line.vatExempt ? "zw." : `${line.vatRate}%`}</td>
                  <td>{formatMoney(line.netAmount)}</td>
                  <td>{formatMoney(line.grossAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="invoice-summary">
          <div>
            <span>Netto</span>
            <b>{formatMoney(invoice.netTotal)}</b>
          </div>
          <div>
            <span>VAT</span>
            <b>{formatMoney(invoice.vatTotal)}</b>
          </div>
          <div className="grand-total">
            <span>Do zapłaty</span>
            <b>{formatMoney(invoice.grossTotal)}</b>
          </div>
        </div>
        {invoice.note && (
          <div className="invoice-note">
            <small>UWAGI</small>
            <p>{invoice.note}</p>
          </div>
        )}
        <div className="invoice-payment-info">
          <span>
            <Icon name="bank" size={16} /> Płatność przelewem
          </span>
          {settings.bankAccount && (
            <span className="invoice-payment-account">
              <small>Rachunek do płatności</small>
              <b>{settings.bankAccount}</b>
            </span>
          )}
          <span>Status: {statusLabel(invoice.paymentStatus)}</span>
        </div>
        {invoice.ksefNumber && (
          <div className="invoice-ksef-number">
            <small>OFICJALNY NUMER KSEF</small>
            <b>{invoice.ksefNumber}</b>
          </div>
        )}
      </div>
      {error && (
        <div className="inline-error">
          <Icon name="warning" size={16} />
          {error}
        </div>
      )}
      {sendBlocked && (
        <div className="ksef-result warning-result">
          <Icon name="warning" size={17} />
          <span>{sendBlocked}</span>
        </div>
      )}
      {confirmApprove && (
        <div className="approval-confirm">
          <div>
            <b>Potwierdzasz poprawność danych faktury?</b>
            <small>
              Po zatwierdzeniu możesz pobrać oficjalny XML FA(3) i przesłać
              dokument do KSeF.
            </small>
          </div>
          <button
            className="button button-ghost button-small"
            onClick={() => setConfirmApprove(false)}
          >
            Wróć
          </button>
          <button
            className="button button-primary button-small"
            onClick={approve}
            disabled={busy}
          >
            {busy ? "Zatwierdzanie…" : "Potwierdzam dane"}
          </button>
        </div>
      )}
      <div className="modal-actions detail-actions">
        {invoice.status === "draft" && invoice.ksefStatus === "not_started" && !confirmApprove && (
          <>
            <button className="button button-ghost" onClick={() => onEdit(detail)} disabled={busy}>
              Edytuj szkic
            </button>
            <button className="button button-ghost icon-danger" onClick={deleteDraft} disabled={busy}>
              Usuń szkic
            </button>
          </>
        )}
        {invoice.status === "draft" && !confirmApprove && (
          <button
            className="button button-primary"
            onClick={() => setConfirmApprove(true)}
          >
            <Icon name="check" size={16} /> Zatwierdź fakturę
          </button>
        )}
        {invoice.status === "approved" &&
          invoice.ksefStatus === "not_started" && (
            <button
              className="button button-dark"
              onClick={sendToKsef}
              disabled={busy}
            >
              Wyślij do KSeF <Icon name="arrow" size={16} />
            </button>
          )}
        {["submitted", "unknown", "claimed", "accepted"].includes(
          invoice.ksefStatus,
        ) && (
          <button
            className="button button-primary"
            onClick={checkKsefStatus}
            disabled={busy}
          >
            <Icon name="ksef" size={16} />{" "}
            {busy ? "Sprawdzanie w KSeF…" : "Sprawdź status KSeF / Pobierz UPO"}
          </button>
        )}
        {invoice.status === "approved" &&
          invoice.paymentStatus === "unpaid" && (
            <button
              className="button button-ghost"
              onClick={markPaid}
              disabled={busy}
            >
              Oznacz jako zapłaconą
            </button>
          )}
        <button className="button button-ghost" onClick={onClose}>
          Zamknij
        </button>
      </div>
      <p className="xml-disclaimer">
        Plik XML jest walidowany oficjalnym schematem XSD FA(3). Numer KSeF oraz
        UPO są pobierane i prezentowane po potwierdzeniu przez API Ministerstwa
        Finansów.
      </p>
    </ModalFrame>
  );
}

function ModalFrame({
  title,
  subtitle,
  onClose,
  children,
  large = false,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: ReactNode;
  large?: boolean;
}) {
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={`modal-card ${large ? "modal-large" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow">DopamiNETTO</span>
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
          <button
            aria-label="Zamknij okno"
            className="icon-button"
            onClick={onClose}
          >
            <Icon name="close" size={19} />
          </button>
        </div>
        <div className="modal-content">{children}</div>
      </section>
    </div>
  );
}

export default function HomePage() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<PageKey>("dashboard");
  const [mobileNav, setMobileNav] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [notice, setNotice] = useState<Notification | null>(null);
  const [invoiceModal, setInvoiceModal] = useState(false);
  const [invoicePrefill, setInvoicePrefill] = useState<DraftPrefill | null>(
    null,
  );
  const [invoiceDetail, setInvoiceDetail] = useState<string | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<InvoiceDetail | null>(null);
  const [customerModal, setCustomerModal] = useState<Customer | "new" | null>(
    null,
  );
  const [serviceModal, setServiceModal] = useState<Service | "new" | null>(
    null,
  );
  const [wizardModal, setWizardModal] = useState(false);
  const [overviewData, setOverviewData] = useState<OverviewData | null>(null);
  const [chatMessages, setChatMessages] = useState<AssistantMessage[]>([
    {
      role: "assistant",
      text: "Cześć! Mogę pomóc przygotować propozycję faktury, znaleźć kontrahenta albo pokazać nieopłacone dokumenty. Co mam zrobić?",
    },
  ]);
  const [assistantBusy, setAssistantBusy] = useState(false);

  const refreshData = useCallback(async () => {
    try {
      const [result, ovResult] = await Promise.all([
        requestJson<DashboardData>("/api/data"),
        requestJson<OverviewData>("/api/overview").catch(() => null),
      ]);
      setData(result);
      if (ovResult) setOverviewData(ovResult);
      return result;
    } catch (cause) {
      if (cause instanceof Error && cause.message.includes("zalogowanie"))
        setSession({ setupRequired: false, authenticated: false, user: null });
      throw cause;
    }
  }, []);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("magdalena-theme");
    if (savedTheme === "dark" || savedTheme === "light") setTheme(savedTheme);
    requestJson<SessionState>("/api/auth")
      .then((state) => {
        setSession(state);
        if (state.authenticated) return refreshData().catch(() => undefined);
      })
      .catch(() =>
        setSession({ setupRequired: true, authenticated: false, user: null }),
      )
      .finally(() => setLoading(false));
  }, [refreshData]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("magdalena-theme", theme);
  }, [theme]);

  useEffect(() => {
    const onNotice = (event: Event) => {
      const custom = event as CustomEvent<Notification>;
      setNotice(custom.detail);
      window.setTimeout(() => setNotice(null), 4500);
    };
    window.addEventListener("magdalena-notice", onNotice);
    return () => window.removeEventListener("magdalena-notice", onNotice);
  }, []);

  const notify = useCallback((notification: Notification) => {
    setNotice(notification);
    window.setTimeout(() => setNotice(null), 4500);
  }, []);

  async function logout() {
    await fetch("/api/auth", { method: "DELETE", credentials: "same-origin" });
    setData(null);
    setSession({ setupRequired: false, authenticated: false, user: null });
  }
  function openNewInvoice(prefill: DraftPrefill | null = null) {
    setEditingInvoice(null);
    setInvoicePrefill(prefill);
    setInvoiceModal(true);
  }
  async function handleConfirmAction(action: ProposedAction) {
    setAssistantBusy(true);
    try {
      const result = await requestJson<{
        reply: string;
        mode: string;
        executed: boolean;
      }>("/api/assistant", {
        method: "POST",
        body: JSON.stringify({ confirmAction: action }),
      });

      await refreshData();
      notify({ kind: "success", text: result.reply });
      setChatMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: `✓ ${result.reply}`,
          mode: result.mode,
        },
      ]);
    } catch (cause) {
      notify({
        kind: "error",
        text:
          cause instanceof Error
            ? cause.message
            : "Nie udało się wykonać akcji.",
      });
      setChatMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: `⚠️ Błąd: ${cause instanceof Error ? cause.message : "Nie udało się wykonać akcji."}`,
        },
      ]);
    } finally {
      setAssistantBusy(false);
    }
  }

  async function sendAssistant(message: string) {
    setChatMessages((current) => [...current, { role: "user", text: message }]);
    setAssistantBusy(true);
    try {
      const result = await requestJson<{
        reply: string;
        mode: string;
        action?: ProposedAction;
        draft?: DraftPrefill;
        missing?: string[];
        results?: Array<Record<string, string | number | null>>;
        summary?: FinancialSummaryData;
        ksefStats?: KsefStatsData;
        reminder?: ReminderData;
      }>("/api/assistant", {
        method: "POST",
        body: JSON.stringify({ message }),
      });
      setChatMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: result.reply,
          mode: result.mode,
          action: result.action,
          draft: result.draft,
          missing: result.missing,
          results: result.results,
          summary: result.summary,
          ksefStats: result.ksefStats,
          reminder: result.reminder,
        },
      ]);
    } catch (cause) {
      setChatMessages((current) => [
        ...current,
        {
          role: "assistant",
          text:
            cause instanceof Error
              ? cause.message
              : "Nie udało się przetworzyć polecenia.",
        },
      ]);
    } finally {
      setAssistantBusy(false);
    }
  }

  if (loading || session === null)
    return (
      <main className="app-loading">
        <div className="loading-logo">m</div>
        <span>Przygotowuję Twój panel…</span>
      </main>
    );
  if (!session.authenticated)
    return (
      <AuthScreen
        setupRequired={session.setupRequired}
        onSuccess={(next) => {
          setSession(next);
          void refreshData().catch(() => undefined);
        }}
      />
    );
  if (!data)
    return (
      <main className="app-loading">
        <div className="loading-logo">m</div>
        <span>Łączę się z bazą danych…</span>
      </main>
    );

  const handleCustomerDelete = async (customer: Customer) => {
    if (!window.confirm(`Usunąć kontrahenta „${customer.name}”?`)) return;
    try {
      await requestJson(`/api/customers/${customer.id}`, { method: "DELETE" });
      await refreshData();
      notify({ kind: "success", text: "Kontrahent został usunięty." });
    } catch (cause) {
      notify({
        kind: "error",
        text:
          cause instanceof Error
            ? cause.message
            : "Nie udało się usunąć kontrahenta.",
      });
    }
  };
  const handleServiceArchive = async (service: Service) => {
    if (!window.confirm(`Zarchiwizować usługę „${service.name}”?`)) return;
    try {
      await requestJson(`/api/services/${service.id}`, { method: "DELETE" });
      await refreshData();
      notify({ kind: "success", text: "Usługa została zarchiwizowana." });
    } catch (cause) {
      notify({
        kind: "error",
        text:
          cause instanceof Error
            ? cause.message
            : "Nie udało się zarchiwizować usługi.",
      });
    }
  };
  const navigate = (next: PageKey) => {
    setPage(next);
    setMobileNav(false);
  };

  return (
    <div className="app-frame">
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <img
            src="/dopaminetto-logo.png"
            className="brand-logo"
            alt="DopamiNETTO"
          />
          <span className="sidebar-brand-text">DopamiNETTO</span>
          <button
            className="mobile-close icon-button"
            aria-label="Zamknij nawigację"
            onClick={() => setMobileNav(false)}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="workspace-switch">
          <span className="workspace-avatar">
            {(data.settings.companyName || session.user?.fullName || "M")
              .slice(0, 1)
              .toUpperCase()}
          </span>
          <span>
            <b>{data.settings.companyName || "Moja firma"}</b>
            <small>
              {data.settings.companyName
                ? "Plan jednoosobowy"
                : "Uzupełnij profil firmy"}
            </small>
          </span>
          <span className="workspace-chevron">⌄</span>
        </div>
        <div className="nav-caption">MENU GŁÓWNE</div>
        <nav className="side-nav" aria-label="Nawigacja główna">
          {navItems.map((item) => (
            <button
              key={item.key}
              className={`nav-item ${page === item.key ? "nav-active" : ""}`}
              onClick={() => navigate(item.key)}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.key === "invoices" && data.stats.draftsCount > 0 && (
                <small className="nav-count">{data.stats.draftsCount}</small>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-card-icon">
              <Icon name="assistant" size={17} />
            </div>
            <b>Potrzebujesz pomocy?</b>
            <small>Asystent pomoże przygotować szkic.</small>
            <button onClick={() => navigate("assistant")}>
              Zapytaj asystenta <Icon name="arrow" size={13} />
            </button>
          </div>
          <div className="user-row">
            <div className="user-avatar">
              {(session.user?.fullName || "M").slice(0, 1).toUpperCase()}
            </div>
            <span>
              <b>{session.user?.fullName || "Magdalena"}</b>
              <small>Administrator</small>
            </span>
            <button
              aria-label="Wyloguj"
              className="icon-button logout-button"
              onClick={logout}
            >
              <Icon name="logout" size={17} />
            </button>
          </div>
        </div>
      </aside>
      {mobileNav && (
        <button
          className="nav-backdrop"
          aria-label="Zamknij menu"
          onClick={() => setMobileNav(false)}
        />
      )}
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-title">
            <button
              className="mobile-menu icon-button"
              aria-label="Otwórz menu"
              onClick={() => setMobileNav(true)}
            >
              <Icon name="menu" size={21} />
            </button>
            <div className="breadcrumb">
              <span>Panel</span>
              <Icon name="chevron" size={14} />
              <b>{pageTitles[page]}</b>
            </div>
          </div>
          <div className="topbar-actions">
            <span className="topbar-date">
              <Icon name="calendar" size={15} />
              {new Intl.DateTimeFormat("pl-PL", {
                day: "numeric",
                month: "long",
                year: "numeric",
              }).format(new Date())}
            </span>
            <button
              className="icon-button theme-button"
              aria-label={
                theme === "light" ? "Włącz ciemny motyw" : "Włącz jasny motyw"
              }
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            >
              <Icon name={theme === "light" ? "moon" : "sun"} size={18} />
            </button>
            <button className="topbar-cta" onClick={() => openNewInvoice()}>
              <Icon name="plus" size={16} /> Nowa faktura
            </button>
          </div>
        </header>
        <main className="page-content" key={page}>
          {page === "dashboard" &&
            (overviewData ? (
              <OverviewPage
                data={overviewData}
                onNavigate={(p) => navigate(p as PageKey)}
                onNewInvoice={() => openNewInvoice()}
                onOpenInvoice={setInvoiceDetail}
                onSendAssistantCommand={(cmd) => {
                  navigate("assistant");
                  void sendAssistant(cmd);
                }}
              />
            ) : (
              <DashboardView
                data={data}
                onNavigate={navigate}
                onNewInvoice={() => openNewInvoice()}
                onOpenInvoice={setInvoiceDetail}
              />
            ))}
          {page === "invoices" && (
            <InvoiceListView
              invoices={data.invoices}
              onNew={() => openNewInvoice()}
              onOpen={setInvoiceDetail}
            />
          )}
          {page === "customers" && (
            <CustomersView
              customers={data.customers}
              invoices={data.invoices}
              onAdd={() => setCustomerModal("new")}
              onEdit={(customer) => setCustomerModal(customer)}
              onDelete={handleCustomerDelete}
            />
          )}
          {page === "services" && (
            <ServicesView
              services={data.services}
              onAdd={() => setServiceModal("new")}
              onEdit={(service) => setServiceModal(service)}
              onArchive={handleServiceArchive}
            />
          )}
          {page === "assistant" && (
            <AssistantView
              messages={chatMessages}
              onSend={sendAssistant}
              onConfirmAction={handleConfirmAction}
              busy={assistantBusy}
              onOpenDraft={openNewInvoice}
            />
          )}
          {page === "ksef" && (
            <KsefView settings={data.settings} notify={notify} />
          )}
          {page === "accounting" && (
            <AccountingView invoices={data.invoices} settings={data.settings} />
          )}
          {page === "settings" && (
            <SettingsView
              settings={data.settings}
              onSaved={refreshData}
              notify={notify}
              onOpenWizard={() => setWizardModal(true)}
            />
          )}
        </main>
      </div>
      {wizardModal && (
        <OnboardingWizard
          currentSettings={data.settings}
          onClose={() => setWizardModal(false)}
          onCompleted={refreshData}
          notify={notify}
        />
      )}
      {invoiceModal && (
        <InvoiceModal
          customers={data.customers}
          services={data.services}
          prefill={invoicePrefill}
          editing={editingInvoice}
          onClose={() => { setInvoiceModal(false); setEditingInvoice(null); }}
          onCreated={refreshData}
        />
      )}
      {invoiceDetail && (
        <InvoiceDetailModal
          id={invoiceDetail}
          settings={data.settings}
          onClose={() => setInvoiceDetail(null)}
          onChanged={refreshData}
          onEdit={(detail) => { setInvoiceDetail(null); setInvoicePrefill(null); setEditingInvoice(detail); setInvoiceModal(true); }}
          notify={notify}
        />
      )}
      {customerModal && (
        <CustomerModal
          customer={customerModal === "new" ? null : customerModal}
          onClose={() => setCustomerModal(null)}
          onSaved={async () => {
            await refreshData();
            notify({
              kind: "success",
              text:
                customerModal === "new"
                  ? "Kontrahent został dodany."
                  : "Dane kontrahenta zostały zaktualizowane.",
            });
          }}
        />
      )}
      {serviceModal && (
        <ServiceModal
          service={serviceModal === "new" ? null : serviceModal}
          onClose={() => setServiceModal(null)}
          onSaved={async () => {
            await refreshData();
            notify({
              kind: "success",
              text:
                serviceModal === "new"
                  ? "Usługa została dodana."
                  : "Usługa została zaktualizowana.",
            });
          }}
        />
      )}
      {notice && (
        <div className={`toast toast-${notice.kind}`} role="status">
          <span className="toast-icon">
            <Icon
              name={notice.kind === "error" ? "warning" : "check"}
              size={17}
            />
          </span>
          {notice.text}
          <button
            aria-label="Zamknij powiadomienie"
            className="icon-button"
            onClick={() => setNotice(null)}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
