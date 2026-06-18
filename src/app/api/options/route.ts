import { NextRequest, NextResponse } from "next/server";
import YahooFinance from "yahoo-finance2";

export interface OptionContract {
  contractSymbol: string;
  strike: number;
  lastPrice: number;
  bid: number;
  ask: number;
  change: number;
  percentChange: number;
  volume: number;
  openInterest: number;
  impliedVolatility: number;
  inTheMoney: boolean;
}

export interface OptionsResponse {
  symbol: string;
  underlyingPrice: number;
  expirationDates: number[];
  selectedExpiration: number;
  calls: OptionContract[];
  puts: OptionContract[];
  totalCallOI: number;
  totalPutOI: number;
  totalCallVolume: number;
  totalPutVolume: number;
  pcr: number;
  highestCallOI: { strike: number; oi: number } | null;
  highestPutOI: { strike: number; oi: number } | null;
  avgCallOI: number;
  avgPutOI: number;
}

let yfInstance: InstanceType<typeof YahooFinance> | null = null;

function getYF(): InstanceType<typeof YahooFinance> {
  if (!yfInstance) {
    yfInstance = new YahooFinance({
      suppressNotices: ["yahooSurvey"],
    });
  }
  return yfInstance;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const symbol = searchParams.get("symbol")?.toUpperCase() || "SPY";
  const dateParam = searchParams.get("date") || undefined;

  try {
    const yf = getYF();

    const optionsData = await yf.options(symbol, {
      ...(dateParam
        ? { date: new Date(parseInt(dateParam) * 1000) }
        : {}),
    });

    if (!optionsData.options || optionsData.options.length === 0) {
      return NextResponse.json(
        { error: "No options data found for this symbol" },
        { status: 404 }
      );
    }

    const quote = optionsData.quote;
    const underlyingPrice = quote?.regularMarketPrice ?? 0;

    // Use the first (nearest) expiration by default
    const firstExpiration = optionsData.options[0];

    // Process calls
    const calls: OptionContract[] = (firstExpiration.calls || []).map(
      (c: any) => ({
        contractSymbol: c.contractSymbol || "",
        strike: c.strike || 0,
        lastPrice: c.lastPrice || 0,
        bid: c.bid || 0,
        ask: c.ask || 0,
        change: c.change || 0,
        percentChange: c.percentChange || 0,
        volume: c.volume ?? 0,
        openInterest: c.openInterest ?? 0,
        impliedVolatility: c.impliedVolatility ?? 0,
        inTheMoney: c.inTheMoney || false,
      })
    );

    // Process puts
    const puts: OptionContract[] = (firstExpiration.puts || []).map(
      (p: any) => ({
        contractSymbol: p.contractSymbol || "",
        strike: p.strike || 0,
        lastPrice: p.lastPrice || 0,
        bid: p.bid || 0,
        ask: p.ask || 0,
        change: p.change || 0,
        percentChange: p.percentChange || 0,
        volume: p.volume ?? 0,
        openInterest: p.openInterest ?? 0,
        impliedVolatility: p.impliedVolatility ?? 0,
        inTheMoney: p.inTheMoney || false,
      })
    );

    // Sort by strike ascending
    calls.sort((a, b) => a.strike - b.strike);
    puts.sort((a, b) => a.strike - b.strike);

    // Calculate totals
    const totalCallOI = calls.reduce(
      (sum, c) => sum + (c.openInterest || 0),
      0
    );
    const totalPutOI = puts.reduce(
      (sum, p) => sum + (p.openInterest || 0),
      0
    );
    const totalCallVolume = calls.reduce(
      (sum, c) => sum + (c.volume || 0),
      0
    );
    const totalPutVolume = puts.reduce(
      (sum, p) => sum + (p.volume || 0),
      0
    );

    // PCR = Put OI / Call OI
    const pcr = totalCallOI > 0 ? totalPutOI / totalCallOI : 0;

    // Highest OI strikes
    let highestCallOI: { strike: number; oi: number } | null = null;
    let highestPutOI: { strike: number; oi: number } | null = null;
    let maxCallOI = 0;
    let maxPutOI = 0;

    for (const c of calls) {
      if ((c.openInterest || 0) > maxCallOI) {
        maxCallOI = c.openInterest || 0;
        highestCallOI = { strike: c.strike, oi: maxCallOI };
      }
    }
    for (const p of puts) {
      if ((p.openInterest || 0) > maxPutOI) {
        maxPutOI = p.openInterest || 0;
        highestPutOI = { strike: p.strike, oi: maxPutOI };
      }
    }

    // Average OI
    const avgCallOI =
      calls.length > 0 ? Math.round(totalCallOI / calls.length) : 0;
    const avgPutOI =
      puts.length > 0 ? Math.round(totalPutOI / puts.length) : 0;

    const expirationTimestamps: number[] = (optionsData.expirationDates || []).map(
      (d) => Math.floor(new Date(d).getTime() / 1000)
    );

    const selectedExpTimestamp = firstExpiration.expirationDate
      ? Math.floor(new Date(firstExpiration.expirationDate).getTime() / 1000)
      : 0;

    const response: OptionsResponse = {
      symbol,
      underlyingPrice,
      expirationDates: expirationTimestamps,
      selectedExpiration: selectedExpTimestamp,
      calls,
      puts,
      totalCallOI,
      totalPutOI,
      totalCallVolume,
      totalPutVolume,
      pcr: Math.round(pcr * 100) / 100,
      highestCallOI,
      highestPutOI,
      avgCallOI,
      avgPutOI,
    };

    // No cache — always fetch fresh real-time data from Yahoo Finance
    const headers = new Headers();
    headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0"
    );
    headers.set("Pragma", "no-cache");
    headers.set("Expires", "0");

    return NextResponse.json(response, { headers });
  } catch (err: any) {
    console.error("Options fetch error:", err);
    return NextResponse.json(
      {
        error:
          err.message ||
          "Failed to fetch options data. Try a different symbol.",
      },
      { status: 500 }
    );
  }
}
