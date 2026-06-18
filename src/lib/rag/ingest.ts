import YahooFinance from "yahoo-finance2";
import { chunkText } from "./chunker";

let yfInstance: InstanceType<typeof YahooFinance> | null = null;

function getYF(): InstanceType<typeof YahooFinance> {
  if (!yfInstance) {
    yfInstance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });
  }
  return yfInstance;
}

function n(v: any): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const x = Number(v.replace(/[,%]/g, ""));
    return Number.isFinite(x) ? x : 0;
  }
  if (typeof v === "object") {
    if (typeof v.raw === "number") return v.raw;
    if (typeof v.raw === "string") {
      const x = Number(v.raw.replace(/[,%]/g, ""));
      return Number.isFinite(x) ? x : 0;
    }
    if (typeof v.fmt === "string") {
      const x = Number(v.fmt.replace(/[,%]/g, ""));
      return Number.isFinite(x) ? x : 0;
    }
  }
  return 0;
}

function s(v: any): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    return v.longFmt || v.fmt || (v.raw != null ? String(v.raw) : "");
  }
  return "";
}

function fmtMoney(v: number): string {
  if (!v) return "-";
  if (Math.abs(v) >= 1e12) return (v / 1e12).toFixed(2) + "T";
  if (Math.abs(v) >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (Math.abs(v) >= 1e3) return (v / 1e3).toFixed(2) + "K";
  return v.toFixed(2);
}

function pct(prev: number, curr: number): string {
  if (!prev) return "N/A";
  const change = ((curr - prev) / Math.abs(prev)) * 100;
  return `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`;
}

function quarterLabel(d: any): string {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  if (isNaN(date.getTime())) return String(d);
  const m = date.getMonth();
  const y = date.getFullYear();
  return `Q${Math.floor(m / 3) + 1} ${y}`;
}

function extractYear(d: any): number {
  if (!d) return 0;
  if (typeof d === "number") return d;
  if (d instanceof Date) return d.getFullYear();
  const date = new Date(d);
  return isNaN(date.getTime()) ? 0 : date.getFullYear();
}

function getRaw(obj: any, key: string): any {
  if (!obj) return undefined;
  if (obj[key] !== undefined && obj[key] !== null) return obj[key];
  const snake = key.replace(/[A-Z]/g, (m) => "_" + m.toLowerCase());
  if (obj[snake] !== undefined && obj[snake] !== null) return obj[snake];
  return undefined;
}

export interface IngestResult {
  symbol: string;
  name: string;
  chunkTexts: string[];
  baseMeta: Record<string, string | number | boolean>;
}

export async function buildCompanyDocuments(
  symbol: string
): Promise<IngestResult> {
  const upper = symbol.toUpperCase();
  const yf = getYF();

  async function safe(modules: any[]): Promise<any> {
    try {
      return await yf.quoteSummary(upper, { modules });
    } catch (e: any) {
      console.warn(`quoteSummary(${modules.join(",")}) failed:`, e?.message);
      return null;
    }
  }

  const now = new Date().toISOString().split("T")[0];

  const [profile, statsAndEarnings, finStatements] = await Promise.all([
    safe(["assetProfile", "summaryDetail", "price"]),
    safe([
      "defaultKeyStatistics",
      "financialData",
      "earnings",
      "earningsTrend",
    ]),
    safe([
      "incomeStatementHistory",
      "balanceSheetHistory",
      "cashflowStatementHistory",
    ]),
  ]);

  const summary: any = { value: profile || null };
  const financials: any = { value: null };
  const stats: any = { value: statsAndEarnings || null };

  // Annual financials via fundamentalsTimeSeries
  try {
    const fundamentals = await yf.fundamentalsTimeSeries(upper, {
      period1: "2020-01-01",
      period2: now,
      type: "annual",
      module: "financials",
    });
    if (fundamentals?.length) {
      financials.value = {
        financials: {
          totalRevenue: fundamentals
            .map((f: any) => f.annualTotalRevenue)
            .filter(Boolean),
          netIncome: fundamentals
            .map((f: any) => f.annualNetIncome)
            .filter(Boolean),
          operatingCashFlow: fundamentals
            .map((f: any) => f.annualOperatingCashFlow)
            .filter(Boolean),
          freeCashFlow: fundamentals
            .map((f: any) => f.annualFreeCashFlow)
            .filter(Boolean),
          totalDebt: fundamentals
            .map((f: any) => f.annualTotalDebt)
            .filter(Boolean),
          totalCash: fundamentals
            .map((f: any) => f.annualTotalCash)
            .filter(Boolean),
          revenueGrowth: fundamentals
            .map((f: any) => f.annualRevenueGrowth)
            .filter(Boolean),
          profitMargins: fundamentals
            .map((f: any) => f.annualProfitMargins)
            .filter(Boolean),
          operatingMargins: fundamentals
            .map((f: any) => f.annualOperatingMargins)
            .filter(Boolean),
          debtToEquity: fundamentals
            .map((f: any) => f.annualDebtToEquity)
            .filter(Boolean),
          earningsGrowth: fundamentals
            .map((f: any) => f.annualEarningsGrowth)
            .filter(Boolean),
        },
        annualRaw: fundamentals,
      };
    }
  } catch (e) {
    console.warn("Failed to fetch annual fundamentals:", e);
  }

  // Quarterly financials via fundamentalsTimeSeries
  try {
    const quarterly = await yf.fundamentalsTimeSeries(upper, {
      period1: "2020-01-01",
      period2: now,
      type: "quarterly",
      module: "financials",
    });
    if (quarterly?.length) {
      financials.value = {
        ...financials.value,
        quarterlyRaw: quarterly,
        quarterlyRevenue: quarterly
          .map((q: any) => q.quarterlyTotalRevenue)
          .filter(Boolean),
        quarterlyNetIncome: quarterly
          .map((q: any) => q.quarterlyNetIncome)
          .filter(Boolean),
        quarterlyOperatingCashFlow: quarterly
          .map((q: any) => q.quarterlyOperatingCashFlow)
          .filter(Boolean),
        quarterlyFreeCashFlow: quarterly
          .map((q: any) => q.quarterlyFreeCashFlow)
          .filter(Boolean),
      };
    }
  } catch (e) {
    console.warn("Failed to fetch quarterly fundamentals:", e);
  }

  // Annual balance sheet via fundamentalsTimeSeries (for borrowings, banking metrics)
  let annualBS: any[] = [];
  try {
    const bs = await yf.fundamentalsTimeSeries(upper, {
      period1: "2020-01-01",
      period2: now,
      type: "annual",
      module: "balanceSheet",
    });
    if (bs?.length) annualBS = bs;
  } catch (e) {
    console.warn("Failed to fetch annual balance sheet:", e);
  }

  // Annual cash flow via fundamentalsTimeSeries
  let annualCF: any[] = [];
  try {
    const cf = await yf.fundamentalsTimeSeries(upper, {
      period1: "2020-01-01",
      period2: now,
      type: "annual",
      module: "cashFlow",
    });
    if (cf?.length) annualCF = cf;
  } catch (e) {
    console.warn("Failed to fetch annual cash flow:", e);
  }

  const name =
    (summary.value &&
      (summary.value?.price?.longName ||
        summary.value?.price?.shortName)) ||
    upper;

  const sections: { title: string; text: string }[] = [];

  // ── 1. Profile ──────────────────────────────────────────────
  if (profile) {
    const p: any = profile.assetProfile || {};
    const parts: string[] = [];
    parts.push(`Company: ${s(getRaw(p, "longName")) || upper}`);
    if (s(getRaw(p, "sector"))) parts.push(`Sector: ${s(getRaw(p, "sector"))}`);
    if (s(getRaw(p, "industry")))
      parts.push(`Industry: ${s(getRaw(p, "industry"))}`);
    if (s(getRaw(p, "country")))
      parts.push(`Country: ${s(getRaw(p, "country"))}`);
    if (s(getRaw(p, "website")))
      parts.push(`Website: ${s(getRaw(p, "website"))}`);
    if (getRaw(p, "fullTimeEmployees") !== undefined) {
      const emp = n(getRaw(p, "fullTimeEmployees"));
      if (emp) parts.push(`Employees: ${emp.toLocaleString()}`);
    }
    if (Array.isArray(p.companyOfficers) && p.companyOfficers.length) {
      parts.push(
        "Officers: " +
          p.companyOfficers
            .slice(0, 5)
            .map(
              (o: any) =>
                `${s(getRaw(o, "name"))} (${s(getRaw(o, "title"))})`
            )
            .filter((x: string) => x && x !== " ()")
            .join(", ")
      );
    }
    if (s(getRaw(p, "longBusinessSummary"))) {
      parts.push("Business: " + s(getRaw(p, "longBusinessSummary")));
    }
    sections.push({ title: "Profile", text: parts.join("\n") });
  }

  // ── 2. Quote & Valuation ────────────────────────────────────
  if (summary.value) {
    const sd: any = summary.value.summaryDetail || {};
    const price: any = summary.value.price || {};
    const lines: string[] = [];
    const mktPrice = n(getRaw(price, "regularMarketPrice"));
    if (mktPrice)
      lines.push(
        `Current price: ${mktPrice.toFixed(2)} ${s(getRaw(price, "currency")) || "USD"}`
      );
    const mcap = n(getRaw(price, "marketCap"));
    if (mcap) lines.push(`Market cap: ${fmtMoney(mcap)}`);
    const vol = n(getRaw(price, "regularMarketVolume"));
    if (vol) lines.push(`Volume: ${vol.toLocaleString()}`);
    const hi = n(getRaw(price, "fiftyTwoWeekHigh"));
    if (hi) lines.push(`52-week high: ${hi.toFixed(2)}`);
    const lo = n(getRaw(price, "fiftyTwoWeekLow"));
    if (lo) lines.push(`52-week low: ${lo.toFixed(2)}`);
    const tpe = n(getRaw(sd, "trailingPE"));
    if (tpe) lines.push(`Trailing P/E: ${tpe.toFixed(2)}`);
    const fpe = n(getRaw(sd, "forwardPE"));
    if (fpe) lines.push(`Forward P/E: ${fpe.toFixed(2)}`);
    const dy = n(getRaw(sd, "dividendYield"));
    if (dy) lines.push(`Dividend yield: ${(dy * 100).toFixed(2)}%`);
    const beta = n(getRaw(sd, "beta"));
    if (beta) lines.push(`Beta: ${beta.toFixed(2)}`);
    if (lines.length)
      sections.push({ title: "Quote & Valuation", text: lines.join("\n") });
  }

  // ── 3. Revenue Analysis (YoY) ──────────────────────────────
  const annualRev: { year: number; value: number }[] = [];
  const annRaw = financials.value?.annualRaw;
  if (annRaw?.length) {
    for (const item of annRaw) {
      const rev = n(item.annualTotalRevenue);
      const yr = extractYear(item.date);
      if (rev && yr) annualRev.push({ year: yr, value: rev });
    }
  }
  if (annualRev.length) {
    annualRev.sort((a, b) => b.year - a.year);
    const lines: string[] = [];
    for (let i = 0; i < Math.min(annualRev.length, 5); i++) {
      const cur = annualRev[i];
      const prev = annualRev[i + 1];
      const growth = prev ? pct(prev.value, cur.value) : "";
      lines.push(
        `FY${cur.year}: ${fmtMoney(cur.value)}${growth ? `  (YoY: ${growth})` : ""}`
      );
    }
    sections.push({ title: "Revenue Analysis", text: lines.join("\n") });
  }

  // ── 4. Net Profit Analysis (YoY) ───────────────────────────
  const annualNP: { year: number; value: number }[] = [];
  if (annRaw?.length) {
    for (const item of annRaw) {
      const ni = n(item.annualNetIncome);
      const yr = extractYear(item.date);
      if (ni && yr) annualNP.push({ year: yr, value: ni });
    }
  }
  if (annualNP.length) {
    annualNP.sort((a, b) => b.year - a.year);
    const lines: string[] = [];
    for (let i = 0; i < Math.min(annualNP.length, 5); i++) {
      const cur = annualNP[i];
      const prev = annualNP[i + 1];
      const growth = prev ? pct(prev.value, cur.value) : "";
      lines.push(
        `FY${cur.year}: ${fmtMoney(cur.value)}${growth ? `  (YoY: ${growth})` : ""}`
      );
    }
    sections.push({ title: "Net Profit Analysis", text: lines.join("\n") });
  }

  // ── 5. Financial Data (key margins / ratios) ───────────────
  if (stats.value) {
    const fd: any = stats.value.financialData || {};
    const ks: any = stats.value.defaultKeyStatistics || {};
    const lines: string[] = [];

    const fundamentals = (financials.value as any)?.financials || {};

    const totalRevenue =
      fundamentals.totalRevenue?.[0] || n(getRaw(fd, "totalRevenue"));
    if (totalRevenue) lines.push(`Total revenue: ${fmtMoney(totalRevenue)}`);

    const revenueGrowth =
      fundamentals.revenueGrowth?.[0] || n(getRaw(fd, "revenueGrowth"));
    if (revenueGrowth)
      lines.push(`Revenue growth YoY: ${(revenueGrowth * 100).toFixed(2)}%`);

    const grossMargins =
      fundamentals.grossMargins?.[0] || n(getRaw(fd, "grossMargins"));
    if (grossMargins)
      lines.push(`Gross margin: ${(grossMargins * 100).toFixed(2)}%`);

    const operatingMargins =
      fundamentals.operatingMargins?.[0] || n(getRaw(fd, "operatingMargins"));
    if (operatingMargins)
      lines.push(`Operating margin: ${(operatingMargins * 100).toFixed(2)}%`);

    const profitMargins =
      fundamentals.profitMargins?.[0] || n(getRaw(fd, "profitMargins"));
    if (profitMargins)
      lines.push(`Profit margin: ${(profitMargins * 100).toFixed(2)}%`);

    const freeCashFlow =
      fundamentals.freeCashFlow?.[0] || n(getRaw(fd, "freeCashflow"));
    if (freeCashFlow) lines.push(`Free cash flow: ${fmtMoney(freeCashFlow)}`);

    const operatingCashFlow =
      fundamentals.operatingCashFlow?.[0] ||
      n(getRaw(fd, "operatingCashflow"));
    if (operatingCashFlow)
      lines.push(`Operating cash flow: ${fmtMoney(operatingCashFlow)}`);

    const totalDebt =
      fundamentals.totalDebt?.[0] || n(getRaw(fd, "totalDebt"));
    if (totalDebt) lines.push(`Total debt: ${fmtMoney(totalDebt)}`);

    const totalCash =
      fundamentals.totalCash?.[0] || n(getRaw(fd, "totalCash"));
    if (totalCash) lines.push(`Total cash: ${fmtMoney(totalCash)}`);

    const debtToEquity =
      fundamentals.debtToEquity?.[0] || n(getRaw(fd, "debtToEquity"));
    if (debtToEquity) lines.push(`Debt/Equity: ${debtToEquity.toFixed(2)}`);

    const ev = n(getRaw(ks, "enterpriseValue"));
    if (ev) lines.push(`Enterprise value: ${fmtMoney(ev)}`);

    const earningsGrowth =
      fundamentals.earningsGrowth?.[0] ||
      n(getRaw(ks, "earningsQuarterlyGrowth"));
    if (earningsGrowth)
      lines.push(`Earnings growth QoQ: ${(earningsGrowth * 100).toFixed(2)}%`);

    const pb = n(getRaw(ks, "priceToBook"));
    if (pb) lines.push(`P/B: ${pb.toFixed(2)}`);

    if (lines.length)
      sections.push({
        title: "Financial Data",
        text: lines.join("\n"),
      });
  }

  // ── 6. Quarterly Revenue (QoQ) ─────────────────────────────
  const qRev: { label: string; date: Date; value: number }[] = [];
  const qRaw = financials.value?.quarterlyRaw;
  if (qRaw?.length) {
    for (const item of qRaw) {
      const rev = n(item.quarterlyTotalRevenue);
      const d = item.date ? new Date(item.date) : null;
      if (rev && d && !isNaN(d.getTime()))
        qRev.push({ label: quarterLabel(d), date: d, value: rev });
    }
  }
  if (qRev.length) {
    qRev.sort((a, b) => b.date.getTime() - a.date.getTime());
    const lines: string[] = [];
    for (let i = 0; i < Math.min(qRev.length, 8); i++) {
      const cur = qRev[i];
      const prev = qRev[i + 1];
      const qoq = prev ? pct(prev.value, cur.value) : "";
      lines.push(
        `${cur.label}: ${fmtMoney(cur.value)}${qoq ? `  (QoQ: ${qoq})` : ""}`
      );
    }
    sections.push({ title: "Quarterly Revenue", text: lines.join("\n") });
  }

  // ── 7. Quarterly Net Profit (QoQ) ──────────────────────────
  const qNP: { label: string; date: Date; value: number }[] = [];
  if (qRaw?.length) {
    for (const item of qRaw) {
      const ni = n(item.quarterlyNetIncome);
      const d = item.date ? new Date(item.date) : null;
      if (ni && d && !isNaN(d.getTime()))
        qNP.push({ label: quarterLabel(d), date: d, value: ni });
    }
  }
  if (qNP.length) {
    qNP.sort((a, b) => b.date.getTime() - a.date.getTime());
    const lines: string[] = [];
    for (let i = 0; i < Math.min(qNP.length, 8); i++) {
      const cur = qNP[i];
      const prev = qNP[i + 1];
      const qoq = prev ? pct(prev.value, cur.value) : "";
      lines.push(
        `${cur.label}: ${fmtMoney(cur.value)}${qoq ? `  (QoQ: ${qoq})` : ""}`
      );
    }
    sections.push({ title: "Quarterly Net Profit", text: lines.join("\n") });
  }

  // ── 8. Borrowings & Debt ───────────────────────────────────
  const allDebt: { year: number; total: number; longTerm: number; shortTerm: number }[] = [];
  if (annualBS.length) {
    for (const item of annualBS) {
      const td = n(item.annualTotalDebt);
      const ltd = n(item.annualLongTermDebt);
      const std = n(item.annualCurrentDebt || item.annualShortTermDebt);
      const yr = extractYear(item.date);
      if (td && yr) allDebt.push({ year: yr, total: td, longTerm: ltd, shortTerm: std });
    }
  }
  if (allDebt.length) {
    allDebt.sort((a, b) => b.year - a.year);
    const lines: string[] = [];
    for (const d of allDebt.slice(0, 4)) {
      let line = `FY${d.year}: Total debt ${fmtMoney(d.total)}`;
      if (d.longTerm) line += `, Long-term ${fmtMoney(d.longTerm)}`;
      if (d.shortTerm) line += `, Short-term ${fmtMoney(d.shortTerm)}`;
      lines.push(line);
    }
    // Also get D/E from financialData
    const de = n((stats.value?.financialData || {}).debtToEquity);
    if (de) lines.push(`\nDebt/Equity ratio: ${de.toFixed(2)}`);
    sections.push({ title: "Borrowings & Debt", text: lines.join("\n") });
  }

  // ── 9. Cash Flow ───────────────────────────────────────────
  const cfLines: string[] = [];
  if (annualCF.length) {
    const sorted = [...annualCF].sort((a, b) => {
      const ya = extractYear(a.date);
      const yb = extractYear(b.date);
      return yb - ya;
    });
    for (const item of sorted.slice(0, 4)) {
      const yr = extractYear(item.date);
      const ocf = n(item.annualOperatingCashFlow);
      const fcf = n(item.annualFreeCashFlow);
      const capex = n(item.annualCapitalExpenditure);
      const dda = n(item.annualDepreciationAndAmortization);
      if (yr && ocf) {
        let line = `FY${yr}: Operating CF ${fmtMoney(ocf)}`;
        if (fcf) line += `, Free CF ${fmtMoney(fcf)}`;
        if (capex) line += `, CapEx ${fmtMoney(capex)}`;
        if (dda) line += `, D&A ${fmtMoney(dda)}`;
        cfLines.push(line);
      }
    }
  }
  if (cfLines.length) {
    sections.push({ title: "Cash Flow", text: cfLines.join("\n") });
  }

  // ── 10. Banking & Balance Sheet Metrics ─────────────────────
  if (annualBS.length) {
    const sorted = [...annualBS].sort((a, b) => {
      const ya = extractYear(a.date);
      const yb = extractYear(b.date);
      return yb - ya;
    });
    const latest = sorted[0];
    const metrics: { label: string; value: number }[] = [];
    const deposits = n(latest.annualTotalDeposits);
    if (deposits) metrics.push({ label: "Total deposits", value: deposits });
    const recv = n(latest.annualAccountsReceivable || latest.annualReceivables);
    if (recv) metrics.push({ label: "Receivables", value: recv });
    const ppe = n(latest.annualNetPPE || latest.annualProperties);
    if (ppe) metrics.push({ label: "Fixed assets (PP&E)", value: ppe });
    const ta = n(latest.annualTotalAssets);
    if (ta) metrics.push({ label: "Total assets", value: ta });
    const cash = n(latest.annualCashAndCashEquivalents);
    if (cash) metrics.push({ label: "Cash & equivalents", value: cash });
    const inv = n(latest.annualInventory);
    if (inv) metrics.push({ label: "Inventory", value: inv });
    const ar = n(latest.annualAccountsReceivable);
    if (ar && !recv) metrics.push({ label: "Accounts receivable", value: ar });

    if (metrics.length) {
      const lines = metrics.map(
        (m) => `${m.label}: ${fmtMoney(m.value)}`
      );
      sections.push({
        title: "Balance Sheet Key Metrics",
        text: lines.join("\n"),
      });
    }
  }

  // ── 11. Income Statement history ────────────────────────────
  if (finStatements) {
    const hist: any = finStatements.incomeStatementHistory;
    if (hist?.incomeStatementHistory?.length) {
      const arr: any[] = hist.incomeStatementHistory;
      const lines: string[] = ["Annual income statement (most recent first):"];
      for (const yr of arr.slice(0, 4)) {
        const ed = yr.endDate
          ? new Date(yr.endDate).getFullYear()
          : "unknown";
        lines.push(`\nFiscal year ${ed}:`);
        const v = n(yr.totalRevenue);
        if (v) lines.push(`  Revenue: ${fmtMoney(v)}`);
        const gp = n(yr.grossProfit);
        if (gp) lines.push(`  Gross profit: ${fmtMoney(gp)}`);
        const oi = n(yr.operatingIncome);
        if (oi) lines.push(`  Operating income: ${fmtMoney(oi)}`);
        const ni = n(yr.netIncome);
        if (ni) lines.push(`  Net income: ${fmtMoney(ni)}`);
        const eb = n(yr.ebit);
        if (eb) lines.push(`  EBIT: ${fmtMoney(eb)}`);
        const eps = n(yr.dilutedEPS);
        if (eps) lines.push(`  Diluted EPS: ${eps.toFixed(2)}`);
        const cogs = n(yr.costOfRevenue);
        if (cogs) lines.push(`  Cost of revenue: ${fmtMoney(cogs)}`);
        const ie = n(yr.interestExpense);
        if (ie) lines.push(`  Interest expense: ${fmtMoney(ie)}`);
        const tax = n(yr.incomeTaxExpense);
        if (tax) lines.push(`  Income tax: ${fmtMoney(tax)}`);
      }
      sections.push({ title: "Income Statement", text: lines.join("\n") });
    }
  }

  // ── 12. Balance Sheet history ──────────────────────────────
  if (finStatements) {
    const hist: any = finStatements.balanceSheetHistory;
    if (hist?.balanceSheetStatements?.length) {
      const arr: any[] = hist.balanceSheetStatements;
      const lines: string[] = ["Annual balance sheet (most recent first):"];
      for (const yr of arr.slice(0, 4)) {
        const ed = yr.endDate
          ? new Date(yr.endDate).getFullYear()
          : "unknown";
        lines.push(`\nFiscal year ${ed}:`);
        const ta = n(yr.totalAssets);
        if (ta) lines.push(`  Total assets: ${fmtMoney(ta)}`);
        const tl = n(yr.totalLiab);
        if (tl) lines.push(`  Total liabilities: ${fmtMoney(tl)}`);
        const te = n(yr.totalStockholderEquity);
        if (te) lines.push(`  Stockholders equity: ${fmtMoney(te)}`);
        const ca = n(yr.totalCurrentAssets);
        if (ca) lines.push(`  Current assets: ${fmtMoney(ca)}`);
        const cl = n(yr.totalCurrentLiabilities);
        if (cl) lines.push(`  Current liabilities: ${fmtMoney(cl)}`);
        const ca2 = n(yr.cash);
        if (ca2) lines.push(`  Cash: ${fmtMoney(ca2)}`);
        const sti = n(yr.shortTermInvestments);
        if (sti) lines.push(`  Short-term investments: ${fmtMoney(sti)}`);
        const ltd = n(yr.longTermDebt);
        if (ltd) lines.push(`  Long-term debt: ${fmtMoney(ltd)}`);
        const std = n(yr.shortTermDebt);
        if (std) lines.push(`  Short-term debt: ${fmtMoney(std)}`);
        const inv = n(yr.inventory);
        if (inv) lines.push(`  Inventory: ${fmtMoney(inv)}`);
        const ar = n(yr.accountsReceivable);
        if (ar) lines.push(`  Accounts receivable: ${fmtMoney(ar)}`);
        const ap = n(yr.accountsPayable);
        if (ap) lines.push(`  Accounts payable: ${fmtMoney(ap)}`);
        const gd = n(yr.goodWill);
        if (gd) lines.push(`  Goodwill: ${fmtMoney(gd)}`);
      }
      sections.push({ title: "Balance Sheet", text: lines.join("\n") });
    }
  }

  // ── 13. Cash Flow history (from quoteSummary) ──────────────
  if (finStatements) {
    const hist: any = finStatements.cashflowStatementHistory;
    if (hist?.cashflowStatements?.length) {
      const arr: any[] = hist.cashflowStatements;
      const lines: string[] = ["Annual cash flow (most recent first):"];
      for (const yr of arr.slice(0, 4)) {
        const ed = yr.endDate
          ? new Date(yr.endDate).getFullYear()
          : "unknown";
        lines.push(`\nFiscal year ${ed}:`);
        const ocf = n(yr.operatingCashFlow);
        if (ocf) lines.push(`  Operating cash flow: ${fmtMoney(ocf)}`);
        const cap = n(yr.capitalExpenditures);
        if (cap) lines.push(`  CapEx: ${fmtMoney(cap)}`);
        const fcf = n(yr.freeCashFlow);
        if (fcf) lines.push(`  Free cash flow: ${fmtMoney(fcf)}`);
        const div = n(yr.dividendsPaid);
        if (div) lines.push(`  Dividends paid: ${fmtMoney(div)}`);
        const icf = n(yr.totalCashFromInvestingActivities);
        if (icf) lines.push(`  Investing cash flow: ${fmtMoney(icf)}`);
        const fcf2 = n(yr.totalCashFromFinancingActivities);
        if (fcf2) lines.push(`  Financing cash flow: ${fmtMoney(fcf2)}`);
        const dda = n(yr.depreciationAndAmortization);
        if (dda) lines.push(`  D&A: ${fmtMoney(dda)}`);
        const sbc = n(yr.stockBasedCompensation);
        if (sbc) lines.push(`  Stock-based comp: ${fmtMoney(sbc)}`);
      }
      sections.push({ title: "Cash Flow History", text: lines.join("\n") });
    }
  }

  // ── 14. Earnings & Estimates ──────────────────────────────
  if (stats.value) {
    const earnings: any = (stats.value as any).earnings || {};
    const trend: any = (stats.value as any).earningsTrend || {};
    const lines: string[] = [];

    if (
      Array.isArray(earnings.earningsChart?.quarterly) &&
      earnings.earningsChart.quarterly.length
    ) {
      lines.push("Recent quarterly EPS (actual):");
      for (const q of earnings.earningsChart.quarterly.slice(-8)) {
        const act = n(getRaw(q, "actual"));
        const est = n(getRaw(q, "estimate"));
        lines.push(
          `  Q ended ${s(getRaw(q, "date"))}: actual=${act.toFixed(2)} estimate=${est.toFixed(2)}`
        );
      }
    }

    if (
      Array.isArray(earnings.financialsChart?.quarterly) &&
      earnings.financialsChart.quarterly.length
    ) {
      lines.push("Recent quarterly Revenue (actual):");
      for (const q of earnings.financialsChart.quarterly.slice(-8)) {
        const act = n(getRaw(q, "revenue"));
        const est = n(getRaw(q, "earnings"));
        lines.push(
          `  Q ended ${s(getRaw(q, "date"))}: revenue=${fmtMoney(act)} earnings=${fmtMoney(est)}`
        );
      }
    }

    if (Array.isArray(trend.trend) && trend.trend.length) {
      const cur = trend.trend[0];
      if (cur) {
        lines.push(
          `Current quarter guidance: revenue low=${fmtMoney(n(getRaw(cur, "revenueEstimateLow")))} avg=${fmtMoney(n(getRaw(cur, "revenueEstimate")))} high=${fmtMoney(n(getRaw(cur, "revenueEstimateHigh")))}`
        );
        lines.push(
          `Current quarter EPS guidance: low=${n(getRaw(cur, "epsEstimateLow")).toFixed(2)} avg=${n(getRaw(cur, "epsEstimate")).toFixed(2)} high=${n(getRaw(cur, "epsEstimateHigh")).toFixed(2)}`
        );
        lines.push(
          `Growth estimates: revenue=${(n(getRaw(cur, "revenueGrowthEstimate")) * 100).toFixed(2)}% EPS=${(n(getRaw(cur, "epsGrowthEstimate")) * 100).toFixed(2)}%`
        );
      }
    }

    if (lines.length)
      sections.push({
        title: "Earnings & Estimates",
        text: lines.join("\n"),
      });
  }

  // Chunk each section
  const allChunks: string[] = [];
  for (const s of sections) {
    const pieces = chunkText(`${s.title.toUpperCase()}\n${s.text}`, 800, 100);
    for (const p of pieces) allChunks.push(p);
  }

  if (allChunks.length === 0) {
    throw new Error(`No data returned from Yahoo Finance for ${upper}`);
  }

  return {
    symbol: upper,
    name: String(name || upper),
    chunkTexts: allChunks,
    baseMeta: { source: "yahoo-finance", ingestedAt: Date.now() },
  };
}
