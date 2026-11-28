"use client";

import { useMemo, useState } from "react";
import { formatMoney } from "@/lib/money";

export type OverviewData = {
  period: {
    from: string;
    to: string;
    monthName: string;
    currency: string;
  };
  metrics: {
    issuedInvoiceCount: number;
    issuedGrossTotal: string;
    issuedCountDiff: number;
    issuedGrossDiff: string;
    pendingApprovalCount: number;
    attentionRequiredCount: number;
    unpaidCount: number;
    unpaidGrossTotal: string;
  };
  salesChart: {
    last6Months: Array<{ month: string; label: string; grossTotal: number; count: number }>;
    last12Months: Array<{ month: string; label: string; grossTotal: number; count: number }>;
  };
  recentInvoices: Array<{
    id: string;
    number: string;
    customerId: string | null;
    customerName: string | null;
    issueDate: string;
    dueDate: string;
    grossTotal: string;
    netTotal: string;
    status: string;
    paymentStatus: string;
    ksefStatus: string;
    ksefNumber: string | null;
  }>;
  ksef: {
    environment: string;
    statusBadge: "TEST" | "PRODUKCJA" | "BRAK POŁĄCZENIA" | "WYMAGA UWAGI" | string;
    hasToken: boolean;
    isProduction: boolean;
  };
  systemHealth: Record<
    string,
    { status: "OK" | "Ostrzeżenie" | "Błąd" | "Niedostępny" | "Nie skonfigurowano" | string; label: string; note?: string }
  >;
  taxProfile: {
    incomeTaxForm: string;
    vatStatus: string;
    vatExemptionBasis: string | null;
    vatUeStatus: string;
    isComplete: boolean;
    companyName: string;
    nip: string | null;
  };
};

type Props = {
  data: OverviewData;
  onNavigate: (page: string) => void;
  onNewInvoice: () => void;
  onOpenInvoice: (id: string) => void;
  onSendAssistantCommand: (cmd: string) => void;
};

export function OverviewPage({ data, onNavigate, onNewInvoice, onOpenInvoice, onSendAssistantCommand }: Props) {
  const [chartRange, setChartRange] = useState<"6" | "12">("6");
  const [aiPrompt, setAiPrompt] = useState("");

  const chartData = chartRange === "6" ? data.salesChart.last6Months : data.salesChart.last12Months;

  const maxVal = useMemo(() => {
    const vals = chartData.map((d) => d.grossTotal);
    const m = Math.max(...vals, 100);
    return m * 1.15;
  }, [chartData]);

  const handleAiSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim()) return;
    onSendAssistantCommand(aiPrompt.trim());
    setAiPrompt("");
  };

  return (
    <div className="overview-container">
      {/* 1. Nagłówek Overview */}
      <header className="overview-header">
        <div className="overview-header-left">
          <span className="overview-eyebrow">DASHBOARD OPERACYJNY</span>
          <h1>Overview</h1>
          <p className="overview-subtitle">
            Twoja firma w jednym miejscu · <b>{data.taxProfile.companyName || "FaktuPilot"}</b>
            {data.taxProfile.nip ? ` (NIP: ${data.taxProfile.nip})` : ""}
          </p>
        </div>
        <div className="overview-header-right">
          <div className="overview-period-badge">
            <span className="dot dot-period" />
            <span>Okres: <b>{data.period.monthName}</b></span>
          </div>
          <KsefEnvironmentBadge
            environment={data.ksef.environment}
            statusBadge={data.ksef.statusBadge}
            onClick={() => onNavigate("ksef")}
          />
        </div>
      </header>

      {/* 2. Banner ostrzegawczy jeśli status VAT jest UNKNOWN lub profil niekompletny */}
      {data.taxProfile.vatStatus === "UNKNOWN" && (
        <div className="overview-alert-banner warning" onClick={() => onNavigate("settings")}>
          <div className="alert-icon">⚠️</div>
          <div className="alert-text">
            <b>Status VAT wymaga weryfikacji</b>
            <p>Forma PIT została ustalona, ale status podatnika VAT pozostaje niepotwierdzony. Przed zatwierdzeniem faktur potwierdź status w konfiguracji firmy.</p>
          </div>
          <button className="button button-small button-ghost">Przejdź do profilu →</button>
        </div>
      )}

      {/* 3. Główne wskaźniki KPI (4 Karty) */}
      <section className="overview-kpi-grid">
        {/* KPI 1: Wystawione faktury */}
        <div className="kpi-card" onClick={() => onNavigate("invoices")}>
          <div className="kpi-top">
            <span className="kpi-label">Wystawione faktury</span>
            <span className="kpi-icon-pill green">📋</span>
          </div>
          <div className="kpi-value">{data.metrics.issuedInvoiceCount} <small>szt.</small></div>
          <div className="kpi-footer">
            <span className={data.metrics.issuedCountDiff >= 0 ? "trend positive" : "trend negative"}>
              {data.metrics.issuedCountDiff >= 0 ? `+${data.metrics.issuedCountDiff}` : data.metrics.issuedCountDiff} m/m
            </span>
            <span className="kpi-note">w bieżącym miesiącu</span>
          </div>
        </div>

        {/* KPI 2: Wartość wystawionych faktur */}
        <div className="kpi-card" onClick={() => onNavigate("invoices")}>
          <div className="kpi-top">
            <span className="kpi-label">Wartość wystawionych faktur</span>
            <span className="kpi-icon-pill blue">💰</span>
          </div>
          <div className="kpi-value">{formatMoney(data.metrics.issuedGrossTotal)}</div>
          <div className="kpi-footer">
            <span className={Number(data.metrics.issuedGrossDiff) >= 0 ? "trend positive" : "trend negative"}>
              {Number(data.metrics.issuedGrossDiff) >= 0 ? `+${formatMoney(data.metrics.issuedGrossDiff)}` : formatMoney(data.metrics.issuedGrossDiff)}
            </span>
            <span className="kpi-note">brutto m/m</span>
          </div>
        </div>

        {/* KPI 3: Oczekujące na akceptację */}
        <div className="kpi-card" onClick={() => onNavigate("invoices")}>
          <div className="kpi-top">
            <span className="kpi-label">Oczekujące na akceptację</span>
            <span className="kpi-icon-pill purple">⏳</span>
          </div>
          <div className="kpi-value">{data.metrics.pendingApprovalCount} <small>szkiców</small></div>
          <div className="kpi-footer">
            <span className="kpi-action-link">Wymaga weryfikacji i podpisu →</span>
          </div>
        </div>

        {/* KPI 4: Dokumenty wymagające uwagi */}
        <div className={`kpi-card ${data.metrics.attentionRequiredCount > 0 ? "kpi-card-alert" : ""}`} onClick={() => onNavigate("ksef")}>
          <div className="kpi-top">
            <span className="kpi-label">Wymagające uwagi</span>
            <span className="kpi-icon-pill red">⚠️</span>
          </div>
          <div className="kpi-value">{data.metrics.attentionRequiredCount} <small>błędów</small></div>
          <div className="kpi-footer">
            {data.metrics.attentionRequiredCount > 0 ? (
              <span className="trend negative">Odrzucone przez KSeF lub błędne</span>
            ) : (
              <span className="trend positive">Brak odrzuconych dokumentów</span>
            )}
          </div>
        </div>
      </section>

      {/* 4. Szybkie akcje (4 kafelki) */}
      <section className="overview-quick-actions">
        <button className="quick-action-tile primary" onClick={onNewInvoice}>
          <span className="quick-action-icon">➕</span>
          <div>
            <b>Wystaw fakturę</b>
            <small>Otwórz kreator nowego dokumentu</small>
          </div>
        </button>
        <button className="quick-action-tile" onClick={() => onNavigate("invoices")}>
          <span className="quick-action-icon">📂</span>
          <div>
            <b>Zarządzaj fakturami</b>
            <small>Przeglądaj, zatwierdzaj i filtruj</small>
          </div>
        </button>
        <button className="quick-action-tile" onClick={() => onNavigate("customers")}>
          <span className="quick-action-icon">👥</span>
          <div>
            <b>Dodaj klienta</b>
            <small>Nowy kontrahent w bazie</small>
          </div>
        </button>
        <button className="quick-action-tile" onClick={() => onNavigate("accounting")}>
          <span className="quick-action-icon">📦</span>
          <div>
            <b>Pobierz raport</b>
            <small>Paczka ZIP dla biura VATTAX</small>
          </div>
        </button>
      </section>

      {/* 5. Środkowa siatka: Wykres sprzedaży + Asystent AI */}
      <div className="overview-middle-grid">
        {/* Lewa kolumna: Wykres sprzedaży */}
        <section className="overview-card sales-chart-card">
          <div className="card-header">
            <div>
              <h3>Wartość wystawionych faktur</h3>
              <p className="card-desc">Suma brutto dokumentów w czasie (PLN)</p>
            </div>
            <div className="chart-range-toggle">
              <button
                className={chartRange === "6" ? "range-btn active" : "range-btn"}
                onClick={() => setChartRange("6")}
              >
                6 mies.
              </button>
              <button
                className={chartRange === "12" ? "range-btn active" : "range-btn"}
                onClick={() => setChartRange("12")}
              >
                12 mies.
              </button>
            </div>
          </div>

          {chartData.every((d) => d.grossTotal === 0) ? (
            <div className="empty-chart-state">
              <div className="empty-icon">📊</div>
              <b>Brak danych dla wybranego okresu</b>
              <p>Wystaw i zatwierdź pierwszą fakturę, aby zobaczyć dynamikę sprzedaży.</p>
            </div>
          ) : (
            <div className="custom-bar-chart">
              {chartData.map((d) => {
                const heightPct = Math.min(100, Math.max(8, (d.grossTotal / maxVal) * 100));
                return (
                  <div className="chart-col" key={d.month} title={`${d.label}: ${formatMoney(d.grossTotal.toString())} (${d.count} faktur)`}>
                    <div className="bar-wrapper">
                      <div className="bar-fill" style={{ height: `${heightPct}%` }}>
                        {d.grossTotal > 0 && <span className="bar-val-tooltip">{formatMoney(d.grossTotal.toString())}</span>}
                      </div>
                    </div>
                    <span className="bar-month-label">{d.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Prawa kolumna: Asystent AI i Panel profilu */}
        <div className="overview-side-col">
          {/* Asystent FaktuPilot AI */}
          <section className="overview-card ai-assistant-widget">
            <div className="card-header">
              <div className="ai-head-brand">
                <span className="ai-badge-sparkle">✦</span>
                <div>
                  <h3>Asystent FaktuPilot AI</h3>
                  <small>Wydawaj polecenia w języku naturalnym</small>
                </div>
              </div>
            </div>
            <form onSubmit={handleAiSubmit} className="ai-quick-form">
              <label className="ai-input-wrap">
                <input
                  type="text"
                  placeholder="np. Przygotuj fakturę dla ABC Sp. z o.o. na 2500 zł"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                />
                <button type="submit" disabled={!aiPrompt.trim()} className="ai-send-btn">
                  Wyślij →
                </button>
              </label>
            </form>
            <div className="ai-chips">
              <button type="button" onClick={() => onSendAssistantCommand("Dodaj nowego kontrahenta")}>
                + Dodaj klienta
              </button>
              <button type="button" onClick={() => onSendAssistantCommand("Sprawdź status w KSeF")}>
                Audyt KSeF
              </button>
              <button type="button" onClick={() => onSendAssistantCommand("Pokaż nieopłacone faktury")}>
                Nieopłacone
              </button>
            </div>
            <p className="ai-disclaimer">
              Asystent może przygotować szkic i wyszukać dane. Nigdy nie zatwierdza ani nie wysyła dokumentów bez Twojej zgody.
            </p>
          </section>

          {/* Profil podatkowy firmy */}
          <section className="overview-card tax-profile-card">
            <div className="card-header">
              <div>
                <h3>Konfiguracja firmy</h3>
                <small>Profil podatkowy i gotowość KSeF</small>
              </div>
              <span className={`status-pill ${data.taxProfile.isComplete ? "green" : "amber"}`}>
                {data.taxProfile.isComplete ? "Skonfigurowano" : "Wymaga potwierdzenia"}
              </span>
            </div>
            <div className="tax-spec-list">
              <div className="spec-item">
                <span>Forma PIT:</span>
                <b>{data.taxProfile.incomeTaxForm === "SCALE" ? "Skala podatkowa (Zasady ogólne)" : data.taxProfile.incomeTaxForm}</b>
              </div>
              <div className="spec-item">
                <span>Status VAT:</span>
                <b className={data.taxProfile.vatStatus === "UNKNOWN" ? "text-amber" : ""}>
                  {data.taxProfile.vatStatus === "ACTIVE"
                    ? "Czynny podatnik VAT"
                    : data.taxProfile.vatStatus === "EXEMPT"
                    ? "Zwolniony z VAT"
                    : "Nieustalony (Wymaga potwierdzenia)"}
                </b>
              </div>
              {data.taxProfile.vatStatus === "EXEMPT" && data.taxProfile.vatExemptionBasis && (
                <div className="spec-item">
                  <span>Podstawa zwolnienia:</span>
                  <b>{data.taxProfile.vatExemptionBasis}</b>
                </div>
              )}
              <div className="spec-item">
                <span>Status VAT-UE:</span>
                <b>{data.taxProfile.vatUeStatus === "ACTIVE" ? "Aktywny w VAT-UE" : "Nie zarejestrowano"}</b>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* 6. Dolna siatka: Ostatnie faktury + Status systemu */}
      <div className="overview-bottom-grid">
        {/* Tabela ostatnich faktur */}
        <section className="overview-card recent-invoices-card">
          <div className="card-header">
            <div>
              <h3>Ostatnie faktury</h3>
              <p className="card-desc">Bieżący rejestr dokumentów (ostatnie 10 pozycji)</p>
            </div>
            <button className="text-button" onClick={() => onNavigate("invoices")}>
              Zobacz wszystkie ({data.recentInvoices.length}) →
            </button>
          </div>

          {data.recentInvoices.length === 0 ? (
            <div className="empty-state">
              <p>Brak wystawionych dokumentów.</p>
              <button className="button button-small button-primary" onClick={onNewInvoice}>
                Wystaw pierwszą fakturę
              </button>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="overview-table">
                <thead>
                  <tr>
                    <th>Numer faktury</th>
                    <th>Klient</th>
                    <th>Data wystawienia</th>
                    <th>Kwota brutto</th>
                    <th>Status dokumentu</th>
                    <th>KSeF</th>
                    <th>Akcja</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentInvoices.map((inv) => (
                    <tr key={inv.id} onClick={() => onOpenInvoice(inv.id)} className="clickable-row">
                      <td className="font-bold">{inv.number}</td>
                      <td>{inv.customerName || "—"}</td>
                      <td>{inv.issueDate}</td>
                      <td className="font-mono">{formatMoney(inv.grossTotal)}</td>
                      <td>
                        <InvoiceStatusBadge status={inv.status} />
                      </td>
                      <td>
                        <KsefDocumentBadge status={inv.ksefStatus} number={inv.ksefNumber} />
                      </td>
                      <td>
                        <button
                          className="button button-ghost button-small"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenInvoice(inv.id);
                          }}
                        >
                          Podgląd
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Karta Status systemu */}
        <section className="overview-card system-health-card">
          <div className="card-header">
            <div>
              <h3>Status systemu</h3>
              <p className="card-desc">Monitoring usług i integracji FaktuPilot</p>
            </div>
          </div>
          <div className="health-items-list">
            {Object.entries(data.systemHealth).map(([key, item]) => (
              <div className="health-row" key={key}>
                <div className="health-left">
                  <span className={`health-dot ${getHealthDotClass(item.status)}`} />
                  <div>
                    <b>{item.label}</b>
                    {item.note && <small>{item.note}</small>}
                  </div>
                </div>
                <span className={`health-tag ${getHealthDotClass(item.status)}`}>
                  {item.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

// Pomocniczy komponent odznaki środowiska KSeF
function KsefEnvironmentBadge({
  environment,
  statusBadge,
  onClick,
}: {
  environment: string;
  statusBadge: string;
  onClick: () => void;
}) {
  const isProd = environment === "PROD";
  return (
    <button className={`ksef-env-badge ${isProd ? "prod" : "test"}`} onClick={onClick} title="Sprawdź szczegóły bramki KSeF">
      <span className="ksef-env-circle" />
      <span>Środowisko: <b>{isProd ? "PRODUKCJA" : "TEST"}</b></span>
      <small className="ksef-status-subtag">({statusBadge})</small>
    </button>
  );
}

function InvoiceStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    draft: { label: "Szkic", cls: "gray" },
    approved: { label: "Zatwierdzona", cls: "blue" },
    sent: { label: "Wysłana", cls: "purple" },
    accepted: { label: "Przyjęta", cls: "green" },
    rejected: { label: "Odrzucona", cls: "red" },
  };
  const c = map[status] || { label: status, cls: "gray" };
  return <span className={`badge-pill badge-${c.cls}`}>{c.label}</span>;
}

function KsefDocumentBadge({ status, number }: { status: string; number: string | null }) {
  if (status === "accepted" && number) {
    return <span className="badge-pill badge-green" title={`KSeF ID: ${number}`}>✓ W KSeF</span>;
  }
  if (status === "rejected") {
    return <span className="badge-pill badge-red">✕ Odrzucona</span>;
  }
  if (status === "submitted") {
    return <span className="badge-pill badge-amber">⏳ Przetwarzanie</span>;
  }
  return <span className="badge-pill badge-gray">Lokalny szkic</span>;
}

function getHealthDotClass(status: string) {
  if (status === "OK") return "green";
  if (status === "Ostrzeżenie") return "amber";
  if (status === "Błąd") return "red";
  return "gray";
}

