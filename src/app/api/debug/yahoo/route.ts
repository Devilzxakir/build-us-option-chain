import YahooFinance from "yahoo-finance2";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const symbol =
    new URL(request.url).searchParams.get("symbol")?.toUpperCase() || "AAPL";
  const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });
  const out: any = {};
  try {
    out.summaryDetail = await yf.quoteSummary(symbol, {
      modules: ["summaryDetail", "price"],
    });
    out.financialData = await yf.quoteSummary(symbol, {
      modules: ["financialData", "defaultKeyStatistics"],
    });
    out.income = await yf.quoteSummary(symbol, {
      modules: ["incomeStatementHistory"],
    });
    out.balance = await yf.quoteSummary(symbol, {
      modules: ["balanceSheetHistory"],
    });
    out.cashflow = await yf.quoteSummary(symbol, {
      modules: ["cashflowStatementHistory"],
    });
  } catch (e: any) {
    out.error = e?.message || String(e);
  }
  return NextResponse.json(out, { status: 200 });
}
