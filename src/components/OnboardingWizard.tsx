"use client";

import { useState, type FormEvent } from "react";
import { isValidPolishNip } from "@/lib/money";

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

type InitialService = {
  name: string;
  unit: string;
  netPrice: string;
  vatRate: number;
};

interface OnboardingWizardProps {
  currentSettings: Settings;
  onClose: () => void;
  onCompleted: () => Promise<unknown>;
  notify: (notification: { kind: "success" | "error" | "info"; text: string }) => void;
}

export function OnboardingWizard({ currentSettings, onClose, onCompleted, notify }: OnboardingWizardProps) {
  const [step, setStep] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Krok 1: Dane firmy
  const [companyName, setCompanyName] = useState(currentSettings.companyName || "");
  const [nip, setNip] = useState(currentSettings.nip || "");
  const [street, setStreet] = useState(currentSettings.street || "");
  const [postalCode, setPostalCode] = useState(currentSettings.postalCode || "");
  const [city, setCity] = useState(currentSettings.city || "");

  // Krok 2 SEKCJA A: PIT (Domyślnie SCALE dla profilu Magdaleny)
  const initialPit = (currentSettings.incomeTaxForm || "SCALE").toUpperCase();
  const [incomeTaxForm, setIncomeTaxForm] = useState<"SCALE" | "LINEAR" | "LUMP_SUM">(
    initialPit === "LINEAR" ? "LINEAR" : initialPit === "LUMP_SUM" ? "LUMP_SUM" : "SCALE"
  );

  // Krok 2 SEKCJA B: VAT (Niezależne pole; domyślnie UNKNOWN dopóki nie zostanie potwierdzone)
  const initialVat = (currentSettings.vatStatus || "UNKNOWN").toUpperCase();
  const [vatStatus, setVatStatus] = useState<"ACTIVE" | "EXEMPT" | "UNKNOWN">(
    initialVat === "ACTIVE" ? "ACTIVE" : initialVat === "EXEMPT" ? "EXEMPT" : "UNKNOWN"
  );

  const [vatExemptionType, setVatExemptionType] = useState<"article_113" | "article_43" | "custom">(
    currentSettings.vatExemptionType === "article_43" ? "article_43" : currentSettings.vatExemptionType === "custom" ? "custom" : "article_113"
  );
  const [vatExemptionBasis, setVatExemptionBasis] = useState(
    currentSettings.vatExemptionBasis || "Zwolnienie podmiotowe na podstawie art. 113 ust. 1 i 9 ustawy o VAT (obroty do 200 000 zł)."
  );
  const [vatExemptionDescription, setVatExemptionDescription] = useState(
    currentSettings.vatExemptionDescription || ""
  );

  // VAT-UE (Niezależne pole)
  const [vatUeStatus, setVatUeStatus] = useState<"ACTIVE" | "INACTIVE">(
    (currentSettings.vatUeStatus || "INACTIVE").toUpperCase() === "ACTIVE" ? "ACTIVE" : "INACTIVE"
  );

  // Krok 3: Płatności i konto
  const [bankAccount, setBankAccount] = useState(currentSettings.bankAccount || "");
  const [defaultPaymentDays, setDefaultPaymentDays] = useState(String(currentSettings.defaultPaymentDays ?? 14));

  // Krok 4: Wstępne usługi
  const [initialServices, setInitialServices] = useState<InitialService[]>([
    { name: "Kompleksowa usługa sprzątania", unit: "usł.", netPrice: "1500,00", vatRate: 23 },
  ]);

  // Krok 5: KSeF
  const [ksefEnvironment, setKsefEnvironment] = useState(currentSettings.ksefEnvironment || "TEST");
  const [ksefToken, setKsefToken] = useState("");

  // Zmiana rodzaju zwolnienia w KROKU 2 (Sekcja B)
  const handleVatExemptionTypeChange = (type: "article_113" | "article_43" | "custom") => {
    setVatExemptionType(type);
    if (type === "article_113") {
      setVatExemptionBasis("Zwolnienie podmiotowe na podstawie art. 113 ust. 1 i 9 ustawy o VAT (obroty do 200 000 zł).");
    } else if (type === "article_43") {
      setVatExemptionBasis("Zwolnienie przedmiotowe na podstawie art. 43 ust. 1 ustawy o VAT (usługi zwolnione).");
    } else {
      setVatExemptionBasis("");
    }
  };

  const cleanNip = nip.replace(/[\s-]/g, "");

  const validateStep = (currentStep: number): boolean => {
    setError("");
    if (currentStep === 1) {
      if (!companyName.trim()) {
        setError("Podaj pełną nazwę swojej firmy.");
        return false;
      }
      if (!cleanNip || !isValidPolishNip(cleanNip)) {
        setError("Wpisz poprawny 10-cyfrowy NIP z poprawną sumą kontrolną.");
        return false;
      }
      if (!street.trim() || !postalCode.trim() || !city.trim()) {
        setError("Adres firmy jest wymagany przez KSeF FA(3) — uzupełnij ulicę, kod i miasto.");
        return false;
      }
    } else if (currentStep === 2) {
      if (vatStatus === "EXEMPT" && (!vatExemptionBasis || vatExemptionBasis.trim().length < 5)) {
        setError("Wskaż lub wpisz podstawę prawną zwolnienia z VAT.");
        return false;
      }
    } else if (currentStep === 3) {
      const cleanAcc = bankAccount.replace(/[\s-]/g, "");
      if (cleanAcc && !/^(?:PL)?\d{26}$/.test(cleanAcc)) {
        setError("Numer konta musi mieć 26 cyfr (opcjonalnie z prefiksem PL).");
        return false;
      }
    }
    return true;
  };

  const nextStep = () => {
    if (validateStep(step)) {
      setStep((s) => Math.min(5, s + 1));
    }
  };

  const prevStep = () => {
    setError("");
    setStep((s) => Math.max(1, s - 1));
  };

  const addServiceRow = () => {
    setInitialServices((current) => [
      ...current,
      { name: "", unit: "usł.", netPrice: "", vatRate: vatStatus === "EXEMPT" ? 0 : 23 },
    ]);
  };

  const updateServiceRow = (index: number, patch: Partial<InitialService>) => {
    setInitialServices((current) =>
      current.map((item, i) => (i === index ? { ...item, ...patch } : item))
    );
  };

  const removeServiceRow = (index: number) => {
    if (initialServices.length <= 1) return;
    setInitialServices((current) => current.filter((_, i) => i !== index));
  };

  async function submitAll(e: FormEvent) {
    e.preventDefault();
    if (!validateStep(step)) return;

    setBusy(true);
    setError("");

    try {
      const payload = {
        companyName: companyName.trim(),
        nip: cleanNip,
        street: street.trim(),
        postalCode: postalCode.trim(),
        city: city.trim(),
        // PIT i VAT to dwa niezależne pola
        incomeTaxForm,
        vatStatus,
        vatExemptionType: vatStatus === "EXEMPT" ? vatExemptionType : null,
        vatExemptionBasis: vatStatus === "EXEMPT" ? vatExemptionBasis.trim() : null,
        vatExemptionDescription: vatStatus === "EXEMPT" ? vatExemptionDescription.trim() || null : null,
        vatUeStatus,
        bankAccount: bankAccount.replace(/[\s-]/g, ""),
        defaultPaymentDays: Number(defaultPaymentDays),
        initialServices: initialServices.filter((s) => s.name.trim() && s.netPrice.trim()),
        ksefEnvironment,
        ...(ksefToken.trim() ? { ksefToken: ksefToken.trim() } : {}),
        onboardingCompleted: true,
      };

      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Wystąpił błąd podczas zapisywania profilu.");
      }

      await onCompleted();
      notify({ kind: "success", text: "Profil firmy został pomyślnie zaktualizowany!" });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się zapisać konfiguracji.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="modal-card modal-large" role="dialog" aria-modal="true" aria-label="Kreator konfiguracji firmy">
        <div className="modal-header">
          <div>
            <span className="eyebrow">MAGDALENA KSEF AI · KREATOR STARTOWY</span>
            <h2>Konfiguracja profilu działalności</h2>
            <p>5 prostych kroków, aby przygotować Twój system do bezpiecznego fakturowania i KSeF.</p>
          </div>
          <button aria-label="Zamknij kreator" className="icon-button" onClick={onClose}>✕</button>
        </div>

        {/* Pasek postępu */}
        <div className="wizard-progress-bar">
          <div className="wizard-steps-indicator">
            <div className={`step-dot ${step >= 1 ? "active" : ""}`}><span>1</span><small>Firma</small></div>
            <div className="step-line" />
            <div className={`step-dot ${step >= 2 ? "active" : ""}`}><span>2</span><small>Podatki</small></div>
            <div className="step-line" />
            <div className={`step-dot ${step >= 3 ? "active" : ""}`}><span>3</span><small>Płatności</small></div>
            <div className="step-line" />
            <div className={`step-dot ${step >= 4 ? "active" : ""}`}><span>4</span><small>Usługi</small></div>
            <div className="step-line" />
            <div className={`step-dot ${step >= 5 ? "active" : ""}`}><span>5</span><small>KSeF</small></div>
          </div>
        </div>

        <div className="modal-content">
          <form onSubmit={submitAll} className="wizard-form-stack">
            {/* KROK 1 */}
            {step === 1 && (
              <div className="wizard-step-content">
                <div className="wizard-step-header">
                  <h3>Krok 1 z 5: Dane rejestrowe firmy</h3>
                  <p>Te dane trafią na fakturę oraz do oficjalnego węzła &lt;Podmiot1&gt; schematu KSeF FA(3).</p>
                </div>
                <div className="form-grid">
                  <label className="field-label span-two">
                    NIP firmy *
                    <input
                      autoFocus
                      inputMode="numeric"
                      value={nip}
                      onChange={(e) => setNip(e.target.value)}
                      placeholder="10 cyfr bez kresek (np. 1111111111)"
                      maxLength={13}
                      required
                    />
                    <small className="field-help">NIP jest sprawdzany algorytmem sumy kontrolnej MF.</small>
                  </label>
                  <label className="field-label span-two">
                    Nazwa firmy *
                    <input
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="np. Magdalena Kowalska Usługi Czystości"
                      maxLength={180}
                      required
                    />
                  </label>
                  <label className="field-label span-two">
                    Ulica i numer lokalu *
                    <input
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      placeholder="np. ul. Marszałkowska 10/4"
                      maxLength={180}
                      required
                    />
                  </label>
                  <label className="field-label">
                    Kod pocztowy *
                    <input
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                      placeholder="00-000"
                      maxLength={12}
                      required
                    />
                  </label>
                  <label className="field-label">
                    Miejscowość *
                    <input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="np. Warszawa"
                      maxLength={100}
                      required
                    />
                  </label>
                </div>
              </div>
            )}

            {/* KROK 2: NOWY PRZEBUDOWANY KROK PODATKI (PIT + VAT) */}
            {step === 2 && (
              <div className="wizard-step-content">
                <div className="wizard-step-header">
                  <h3>Krok 2 z 5: Forma opodatkowania i podatki</h3>
                  <p>Forma opodatkowania dochodu PIT oraz status podatnika VAT to dwa niezależne ustawienia działalności.</p>
                </div>

                {/* SEKCJA A: PIT */}
                <div className="wizard-section-box">
                  <div className="wizard-section-title">
                    <span className="section-badge">Sekcja A</span>
                    <h4>Forma opodatkowania dochodu (PIT)</h4>
                    <p>Wybierz sposób rozliczania dochodu z działalności gospodarczej. To ustawienie dotyczy podatku dochodowego i nie wpływa na stawki VAT.</p>
                  </div>

                  <div className="wizard-cards-select">
                    <div
                      className={`wizard-card-option ${incomeTaxForm === "SCALE" ? "selected" : ""}`}
                      onClick={() => setIncomeTaxForm("SCALE")}
                    >
                      <div className="card-badge">Profil Magdaleny (Domyślne)</div>
                      <b>Skala podatkowa (zasady ogólne)</b>
                      <p>Stawki 12% i 32%, kwota wolna 30 000 zł, pełne prawo do ulg.</p>
                    </div>

                    <div
                      className={`wizard-card-option ${incomeTaxForm === "LINEAR" ? "selected" : ""}`}
                      onClick={() => setIncomeTaxForm("LINEAR")}
                    >
                      <div className="card-badge">Podatek liniowy</div>
                      <b>Podatek liniowy (19%)</b>
                      <p>Stała stawka podatku niezależnie od wielkości dochodu.</p>
                    </div>

                    <div
                      className={`wizard-card-option ${incomeTaxForm === "LUMP_SUM" ? "selected" : ""}`}
                      onClick={() => setIncomeTaxForm("LUMP_SUM")}
                    >
                      <div className="card-badge">Ryczałt</div>
                      <b>Ryczałt od przychodów ewidencjonowanych</b>
                      <p>Podatek od przychodu bez pomniejszania o koszty (stawki 17%, 15%, 8.5% itp.).</p>
                    </div>
                  </div>
                </div>

                {/* SEKCJA B: VAT */}
                <div className="wizard-section-box" style={{ marginTop: 24 }}>
                  <div className="wizard-section-title">
                    <span className="section-badge">Sekcja B</span>
                    <h4>Status podatnika VAT</h4>
                    <p>Wybierz status VAT swojej działalności. To ustawienie jest niezależne od formy opodatkowania PIT.</p>
                  </div>

                  <div className="wizard-cards-select">
                    <div
                      className={`wizard-card-option ${vatStatus === "ACTIVE" ? "selected" : ""}`}
                      onClick={() => setVatStatus("ACTIVE")}
                    >
                      <div className="card-badge">Rejestracja VAT</div>
                      <b>Czynny podatnik VAT</b>
                      <p>Wystawiasz faktury z doliczonym podatkiem VAT wg stawek właściwych dla usług.</p>
                    </div>

                    <div
                      className={`wizard-card-option ${vatStatus === "EXEMPT" ? "selected" : ""}`}
                      onClick={() => setVatStatus("EXEMPT")}
                    >
                      <div className="card-badge">Zwolnienie</div>
                      <b>Zwolniony z podatku VAT</b>
                      <p>Faktury bez doliczanego VAT z podaniem podstawy prawnej zwolnienia.</p>
                    </div>

                    <div
                      className={`wizard-card-option ${vatStatus === "UNKNOWN" ? "selected" : ""}`}
                      onClick={() => setVatStatus("UNKNOWN")}
                    >
                      <div className="card-badge">Niepotwierdzony</div>
                      <b>Nie wiem — do potwierdzenia z biurem rachunkowym</b>
                      <p>Status pozostaje nieustalony do czasu konsultacji z księgowością VATTAX.</p>
                    </div>
                  </div>

                  {/* Informacja przy statusie UNKNOWN */}
                  {vatStatus === "UNKNOWN" && (
                    <div className="inline-info" style={{ marginTop: 14 }}>
                      ℹ️ <b>Ważne:</b> Możesz kontynuować konfigurację i tworzyć szkice faktur. Zatwierdzanie i wysyłanie faktur do KSeF pozostanie zablokowane do czasu potwierdzenia statusu VAT.
                    </div>
                  )}

                  {/* Szczegóły dla zwolnienia z VAT */}
                  {vatStatus === "EXEMPT" && (
                    <div className="wizard-exemption-box" style={{ marginTop: 14 }}>
                      <label className="field-label"><b>Rodzaj zwolnienia z VAT:</b></label>
                      <div className="radio-group">
                        <label className="radio-row">
                          <input
                            type="radio"
                            name="exemptionType"
                            checked={vatExemptionType === "article_113"}
                            onChange={() => handleVatExemptionTypeChange("article_113")}
                          />
                          <span><b>Zwolnienie podmiotowe</b> — art. 113 ust. 1 i 9 ustawy o VAT (limit sprzedaży do 200 000 zł rocznie).</span>
                        </label>

                        <label className="radio-row">
                          <input
                            type="radio"
                            name="exemptionType"
                            checked={vatExemptionType === "article_43"}
                            onChange={() => handleVatExemptionTypeChange("article_43")}
                          />
                          <span><b>Zwolnienie przedmiotowe</b> — art. 43 ust. 1 ustawy o VAT (specyficzne rodzaje usług, np. medyczne, edukacyjne).</span>
                        </label>

                        <label className="radio-row">
                          <input
                            type="radio"
                            name="exemptionType"
                            checked={vatExemptionType === "custom"}
                            onChange={() => handleVatExemptionTypeChange("custom")}
                          />
                          <span><b>Inna podstawa prawna</b> — do określenia po konsultacji z doradcą.</span>
                        </label>
                      </div>

                      <label className="field-label" style={{ marginTop: 14 }}>
                        Wpisz dokładną podstawę prawną (wymagana na fakturze i w KSeF): *
                        <textarea
                          rows={2}
                          value={vatExemptionBasis}
                          onChange={(e) => setVatExemptionBasis(e.target.value)}
                          placeholder="np. Zwolnienie na podstawie art. 113 ust. 1 ustawy o VAT"
                          required
                        />
                      </label>

                      <label className="field-label" style={{ marginTop: 10 }}>
                        Opcjonalny opis rodzaju działalności / usług objętych zwolnieniem:
                        <input
                          value={vatExemptionDescription}
                          onChange={(e) => setVatExemptionDescription(e.target.value)}
                          placeholder="np. Usługi porządkowe dla wspólnot mieszkaniowych"
                          maxLength={500}
                        />
                      </label>
                    </div>
                  )}

                  {/* Informacja o VAT-UE */}
                  <div className="wizard-ue-box" style={{ marginTop: 18 }}>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={vatUeStatus === "ACTIVE"}
                        onChange={(e) => setVatUeStatus(e.target.checked ? "ACTIVE" : "INACTIVE")}
                      />
                      <span>
                        <b>Rejestracja do transakcji unijnych (VAT-UE)</b>
                        <small style={{ display: "block", color: "var(--muted)", marginTop: 2 }}>
                          To niezależne ustawienie dla transakcji wewnątrzwspólnotowych. Brak VAT-UE nie blokuje krajowego fakturowania.
                        </small>
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* KROK 3 */}
            {step === 3 && (
              <div className="wizard-step-content">
                <div className="wizard-step-header">
                  <h3>Krok 3 z 5: Rachunek bankowy i warunki płatności</h3>
                  <p>Numer konta pojawi się na dokumencie do zapłaty dla Twojego kontrahenta.</p>
                </div>
                <div className="form-grid">
                  <label className="field-label span-two">
                    Firmowy numer konta bankowego (IBAN)
                    <input
                      autoFocus
                      inputMode="numeric"
                      value={bankAccount}
                      onChange={(e) => setBankAccount(e.target.value)}
                      placeholder="26 cyfr (np. 12 1020 0000 ...)"
                      maxLength={34}
                    />
                    <small className="field-help">Możesz wpisać spacje dla czytelności — system sformatuje numer automatycznie.</small>
                  </label>
                  <label className="field-label span-two">
                    Domyślny termin płatności dla wystawianych faktur
                    <select
                      value={defaultPaymentDays}
                      onChange={(e) => setDefaultPaymentDays(e.target.value)}
                    >
                      <option value="0">Płatność natychmiastowa (gotówka / przelew natychmiastowy)</option>
                      <option value="7">7 dni</option>
                      <option value="14">14 dni (standard rynkowy w relacjach B2B)</option>
                      <option value="30">30 dni</option>
                      <option value="60">60 dni</option>
                    </select>
                  </label>
                </div>
              </div>
            )}

            {/* KROK 4 */}
            {step === 4 && (
              <div className="wizard-step-content">
                <div className="wizard-step-header">
                  <h3>Krok 4 z 5: Główny cennik usług</h3>
                  <p>Każda usługa ma własną stawkę VAT zależną od jej specyfiki. Stawka VAT usługi nie wynika z formy PIT.</p>
                </div>

                <div className="invoice-line-table">
                  <div className="invoice-line-head">
                    <span>Nazwa usługi / opis</span>
                    <span>Jedn.</span>
                    <span>Cena netto (PLN)</span>
                    <span>Stawka VAT</span>
                    <span />
                  </div>
                  {initialServices.map((row, index) => (
                    <div className="invoice-line-row" key={index}>
                      <input
                        value={row.name}
                        onChange={(e) => updateServiceRow(index, { name: e.target.value })}
                        placeholder="np. Sprzątanie poremontowe"
                        required
                      />
                      <input
                        style={{ maxWidth: 80 }}
                        value={row.unit}
                        onChange={(e) => updateServiceRow(index, { unit: e.target.value })}
                        placeholder="usł."
                      />
                      <input
                        style={{ maxWidth: 120 }}
                        inputMode="decimal"
                        value={row.netPrice}
                        onChange={(e) => updateServiceRow(index, { netPrice: e.target.value })}
                        placeholder="1500,00"
                        required
                      />
                      <select
                        style={{ maxWidth: 100 }}
                        value={row.vatRate}
                        disabled={vatStatus === "EXEMPT"}
                        onChange={(e) => updateServiceRow(index, { vatRate: Number(e.target.value) })}
                      >
                        {vatStatus === "EXEMPT" ? (
                          <option value="0">0% (zw)</option>
                        ) : (
                          <>
                            <option value="23">23%</option>
                            <option value="8">8%</option>
                            <option value="5">5%</option>
                            <option value="0">0%</option>
                          </>
                        )}
                      </select>
                      <button
                        type="button"
                        className="icon-button icon-danger"
                        disabled={initialServices.length <= 1}
                        onClick={() => removeServiceRow(index)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  className="button button-ghost button-small"
                  style={{ marginTop: 12 }}
                  onClick={addServiceRow}
                >
                  + Dodaj kolejną usługę
                </button>
              </div>
            )}

            {/* KROK 5 */}
            {step === 5 && (
              <div className="wizard-step-content">
                <div className="wizard-step-header">
                  <h3>Krok 5 z 5: Integracja KSeF 2.0</h3>
                  <p>Połącz się ze środowiskiem testowym Ministerstwa Finansów lub uzupełnij token później.</p>
                </div>
                <div className="form-grid">
                  <label className="field-label span-two">
                    Środowisko KSeF
                    <select
                      value={ksefEnvironment}
                      onChange={(e) => setKsefEnvironment(e.target.value)}
                    >
                      <option value="TEST">TEST — środowisko testowe MF (zalecane do nauki)</option>
                      <option value="DEMO">DEMO — środowisko przedprodukcyjne</option>
                      <option value="PROD">PROD — oficjalna produkcja KSeF</option>
                    </select>
                  </label>
                  <label className="field-label span-two">
                    Token autoryzacyjny KSeF (opcjonalnie)
                    <input
                      type="password"
                      value={ksefToken}
                      onChange={(e) => setKsefToken(e.target.value)}
                      placeholder="Wklej token (możesz też wpisać go później w Ustawieniach)"
                    />
                    <small className="field-help">
                      Token jest szyfrowany algorytmem RSA-OAEP SHA-256 i nigdy nie trafia do przeglądarek osób trzecich.
                    </small>
                  </label>
                </div>
              </div>
            )}

            {error && (
              <div className="inline-error" style={{ marginTop: 16 }}>
                ⚠️ {error}
              </div>
            )}

            <div className="wizard-navigation-actions">
              {step > 1 ? (
                <button type="button" className="button button-ghost" onClick={prevStep} disabled={busy}>
                  ← Wstecz
                </button>
              ) : (
                <button type="button" className="button button-ghost" onClick={onClose} disabled={busy}>
                  Pomiń na razie
                </button>
              )}

              {step < 5 ? (
                <button type="button" className="button button-primary" onClick={nextStep} disabled={busy}>
                  Dalej →
                </button>
              ) : (
                <button type="submit" className="button button-primary" disabled={busy}>
                  {busy ? "Zapisywanie profilu…" : "Zakończ konfigurację i przejdź do panelu ✓"}
                </button>
              )}
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
