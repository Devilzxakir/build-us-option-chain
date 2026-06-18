"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import RagChat from "@/components/RagChat";

interface OptionContract {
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

interface OptionsResponse {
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

function formatNumber(n: number): string {
  return Math.round(n).toLocaleString();
}

function formatPrice(n: number): string {
  if (n === 0) return "-";
  return n < 10 ? n.toFixed(3) : n < 1000 ? n.toFixed(2) : n.toFixed(1);
}

function formatPercent(n: number): string {
  if (n === 0) return "-";
  return (n * 100).toFixed(2) + "%";
}

const REFRESH_INTERVAL = 2000; // 2 seconds

export default function Home() {
  const [symbol, setSymbol] = useState("SPY");
  const [inputSymbol, setInputSymbol] = useState("SPY");
  const [data, setData] = useState<OptionsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedExp, setSelectedExp] = useState<number | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshCountdown, setRefreshCountdown] = useState(2);
  const [refreshing, setRefreshing] = useState(false);
  const [priceFlash, setPriceFlash] = useState<"up" | "down" | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const countdownRef = useRef<NodeJS.Timeout | null>(null);
  const loadingRef = useRef(false);
  const prevPriceRef = useRef<number | null>(null);

  const fetchData = useCallback(async (sym: string, date?: number, isBackground = false) => {
    if (!isBackground) {
      setLoading(true);
      setError(null);
    } else {
      setRefreshing(true);
    }
    try {
      const params = new URLSearchParams({ symbol: sym, _t: Date.now().toString() });
      if (date) params.set("date", String(date));
      const res = await fetch(`/api/options?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to fetch");
      }
      const json: OptionsResponse = await res.json();

      // Price flash detection
      if (prevPriceRef.current !== null && json.underlyingPrice !== prevPriceRef.current) {
        setPriceFlash(json.underlyingPrice > prevPriceRef.current ? "up" : "down");
        setTimeout(() => setPriceFlash(null), 600);
      }
      prevPriceRef.current = json.underlyingPrice;

      setData(json);
      setSymbol(sym);
      setLastUpdated(new Date());
      if (!isBackground) setError(null);
    } catch (e: any) {
      if (!isBackground) {
        setError(e.message);
        setData(null);
      }
    } finally {
      if (!isBackground) setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Countdown timer
  useEffect(() => {
    if (autoRefresh && symbol) {
      setRefreshCountdown(REFRESH_INTERVAL / 1000);
      countdownRef.current = setInterval(() => {
        setRefreshCountdown((prev) => {
          if (prev <= 1) return REFRESH_INTERVAL / 1000;
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
    };
  }, [autoRefresh, symbol]);

  // Auto-refresh every 2 seconds for real-time intraday data
  useEffect(() => {
    if (autoRefresh && symbol) {
      intervalRef.current = setInterval(() => {
        if (!loadingRef.current) {
          loadingRef.current = true;
          fetchData(symbol, selectedExp ?? undefined, true).finally(() => {
            loadingRef.current = false;
          });
        }
      }, REFRESH_INTERVAL);
    }
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [autoRefresh, symbol, selectedExp, fetchData]);

  // Initial fetch on symbol/expiration change
  useEffect(() => {
    fetchData(symbol, selectedExp ?? undefined, false);
  }, [symbol, selectedExp]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputSymbol.trim().toUpperCase();
    if (clean) {
      setSelectedExp(null);
      setSymbol(clean);
    }
  };

  // Build merged option chain: strike-centric view with calls on LEFT, puts on RIGHT
  // (like NSE). We merge by strike so each row has the call and put for that strike,
  // centered around the underlying price.

  function buildMergedChain() {
    if (!data) return [];

    const callMap = new Map<number, OptionContract>();
    const putMap = new Map<number, OptionContract>();

    data.calls.forEach((c) => callMap.set(c.strike, c));
    data.puts.forEach((p) => putMap.set(p.strike, p));

    const allStrikes = new Set([...callMap.keys(), ...putMap.keys()]);
    const sortedStrikes = [...allStrikes].sort((a, b) => a - b);

    // Find the index where strike is closest to underlying price
    let centerIdx = sortedStrikes.findIndex((s) => s >= data.underlyingPrice);
    if (centerIdx === -1) centerIdx = sortedStrikes.length - 1;

    // We want ~15 rows above and ~15 below the current price, showing the ATM region
    const rowCount = 25;
    let start = Math.max(0, centerIdx - Math.floor(rowCount / 2));
    let end = Math.min(sortedStrikes.length, start + rowCount);
    // adjust if near the end
    if (end - start < rowCount) {
      start = Math.max(0, end - rowCount);
    }

    const isAllZero = (c: OptionContract | null) =>
      !!c &&
      c.openInterest === 0 &&
      c.volume === 0 &&
      c.impliedVolatility === 0 &&
      c.lastPrice === 0 &&
      c.bid === 0 &&
      c.ask === 0 &&
      c.change === 0;

    return sortedStrikes
      .slice(start, end)
      .map((strike) => ({
        strike,
        call: callMap.get(strike) || null,
        put: putMap.get(strike) || null,
      }))
      .filter((row) => !isAllZero(row.call) || !isAllZero(row.put));
  }

  const mergedChain = buildMergedChain();

  // Determine if a strike is the highest OI
  const highestCallStrike = data?.highestCallOI?.strike;
  const highestPutStrike = data?.highestPutOI?.strike;

  const getStrikeHighlight = (strike: number): string => {
    const isHighestCall = strike === highestCallStrike;
    const isHighestPut = strike === highestPutStrike;
    if (isHighestCall && isHighestPut) return "bg-amber-100 dark:bg-amber-900/40 border-l-4 border-amber-500";
    if (isHighestCall) return "bg-green-50 dark:bg-green-900/30 border-l-4 border-green-500";
    if (isHighestPut) return "bg-red-50 dark:bg-red-900/30 border-l-4 border-red-500";
    return "";
  };

  const getCallOIClass = (strike: number, oi: number): string => {
    if (strike === highestCallStrike) return "font-bold text-green-700 dark:text-green-400 bg-green-100 dark:bg-green-900/50";
    if (!data) return "";
    // highlight if OI is significantly above average (> 1.5x avg)
    if (oi > data.avgCallOI * 1.5) return "font-semibold text-green-600 dark:text-green-300";
    return "";
  };

  const getPutOIClass = (strike: number, oi: number): string => {
    if (strike === highestPutStrike) return "font-bold text-red-700 dark:text-red-400 bg-red-100 dark:bg-red-900/50";
    if (!data) return "";
    if (oi > data.avgPutOI * 1.5) return "font-semibold text-red-600 dark:text-red-300";
    return "";
  };

  // Format expiration date from unix timestamp
  function formatExpDate(ts: number): string {
    const d = new Date(ts * 1000);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  // PCR interpretation
  function getPCRInterpretation(pcr: number): { label: string; color: string } {
    if (pcr > 1.5) return { label: "Oversold - Bullish Reversal Possible", color: "text-green-600" };
    if (pcr < 0.7) return { label: "Overbought - Bearish Reversal Possible", color: "text-red-600" };
    if (pcr >= 0.9 && pcr <= 1.1) return { label: "Neutral / Balanced", color: "text-gray-600" };
    if (pcr > 1.1) return { label: "Moderately Bullish", color: "text-green-500" };
    return { label: "Moderately Bearish", color: "text-red-500" };
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      {/* Header */}
      <header className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center gap-4 flex-wrap">
          <h1 className="text-xl font-bold tracking-tight whitespace-nowrap">
            📊 Option Chain
          </h1>

          {/* Live indicator with countdown */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-gray-100 dark:bg-gray-800 text-xs whitespace-nowrap">
            <span className={`inline-block w-2.5 h-2.5 rounded-full ${autoRefresh ? "bg-green-500 animate-pulse" : "bg-gray-400"}`}></span>
            <span className="font-semibold text-gray-700 dark:text-gray-300">
              {autoRefresh ? "🔴 LIVE" : "⏸️ PAUSED"}
            </span>
            {autoRefresh && (
              <span className="text-gray-500 dark:text-gray-400 tabular-nums">
                Next update in <span className="font-bold text-blue-600 dark:text-blue-400">{refreshCountdown}s</span>
              </span>
            )}
            {refreshing && (
              <span className="text-blue-500 animate-spin text-xs">⟳</span>
            )}
            <button
              onClick={() => setAutoRefresh(!autoRefresh)}
              className="ml-1 text-[10px] underline text-blue-600 dark:text-blue-400 hover:text-blue-800 font-medium"
            >
              {autoRefresh ? "Stop" : "Start"}
            </button>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2 flex-1 min-w-[280px]">
            <input
              type="text"
              value={inputSymbol}
              onChange={(e) => setInputSymbol(e.target.value.toUpperCase())}
              placeholder="Enter symbol (e.g., SPY, AAPL, TSLA, QQQ)"
              className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition"
            >
              {loading ? "⏳" : "🔍"} Search
            </button>
          </form>

          {/* Popular symbols quick picks */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">NYSE:</span>
            {["SPY", "IWM", "XLV", "XLF"].map((s) => (
              <button
                key={s}
                onClick={() => {
                  setInputSymbol(s);
                  setSelectedExp(null);
                  setSymbol(s);
                }}
                className={`px-2 py-1 text-xs rounded-md font-medium transition ${
                  symbol === s
                    ? "bg-blue-600 text-white"
                    : "bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700"
                }`}
              >
                {s}
              </button>
            ))}
            <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider ml-2">NASDAQ:</span>
            {["QQQ", "AAPL", "NVDA", "MSFT", "GOOGL", "AMZN", "META", "TSLA"].map((s) => (
              <button
                key={s}
                onClick={() => {
                  setInputSymbol(s);
                  setSelectedExp(null);
                  setSymbol(s);
                }}
                className={`px-2 py-1 text-xs rounded-md font-medium transition ${
                  symbol === s
                    ? "bg-blue-600 text-white"
                    : "bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-4">
        {/* Error */}
        {error && (
          <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-700 text-red-700 dark:text-red-300 rounded-lg p-4 mb-4">
            ⚠️ {error}
          </div>
        )}

        {/* Stock Price & Summary Bar */}
        {data && (
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 p-4 mb-4">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <span className="text-2xl font-bold">{data.symbol}</span>
                <span className={`ml-3 text-2xl font-mono transition-colors duration-300 rounded px-1 ${
                  priceFlash === "up" ? "bg-green-100 dark:bg-green-900/50 text-green-700 dark:text-green-400" :
                  priceFlash === "down" ? "bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-400" : ""
                }`}>
                  ${data.underlyingPrice.toFixed(2)}
                </span>
                {lastUpdated && (
                  <span className="ml-4 text-xs text-gray-400">
                    {lastUpdated.toLocaleTimeString()}
                  </span>
                )}
              </div>
              <div className="flex gap-4 text-sm">
                <div className="px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-900/30">
                  <span className="text-gray-500 dark:text-gray-400">Total Call OI: </span>
                  <span className="font-bold text-blue-700 dark:text-blue-400">{formatNumber(data.totalCallOI)}</span>
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-900/30">
                  <span className="text-gray-500 dark:text-gray-400">Total Put OI: </span>
                  <span className="font-bold text-red-700 dark:text-red-400">{formatNumber(data.totalPutOI)}</span>
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-purple-50 dark:bg-purple-900/30">
                  <span className="text-gray-500 dark:text-gray-400">PCR: </span>
                  <span className="font-bold text-purple-700 dark:text-purple-400">{data.pcr.toFixed(2)}</span>
                  <span className={`ml-1 text-xs ${getPCRInterpretation(data.pcr).color}`}>
                    ({getPCRInterpretation(data.pcr).label})
                  </span>
                </div>
              </div>
            </div>

            {/* Support/Resistance indicators */}
            <div className="flex gap-4 mt-3 text-xs">
              {data.highestCallOI && (
                <div className="flex items-center gap-1 px-2 py-1 bg-red-50 dark:bg-red-900/20 rounded border border-red-200 dark:border-red-800">
                  <span className="text-red-600 dark:text-red-400 font-semibold">🔴 Resistance:</span>
                  <span className="font-mono font-bold">${data.highestCallOI.strike}</span>
                  <span className="text-gray-500">(Call OI: {formatNumber(data.highestCallOI.oi)})</span>
                </div>
              )}
              {data.highestPutOI && (
                <div className="flex items-center gap-1 px-2 py-1 bg-green-50 dark:bg-green-900/20 rounded border border-green-200 dark:border-green-800">
                  <span className="text-green-600 dark:text-green-400 font-semibold">🟢 Support:</span>
                  <span className="font-mono font-bold">${data.highestPutOI.strike}</span>
                  <span className="text-gray-500">(Put OI: {formatNumber(data.highestPutOI.oi)})</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Expiration Date Selector */}
        {data && data.expirationDates.length > 0 && (
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 p-3 mb-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-gray-500 dark:text-gray-400 mr-2">Expiration:</span>
              {data.expirationDates.slice(0, 20).map((ts) => (
                <button
                  key={ts}
                  onClick={() => setSelectedExp(ts)}
                  className={`px-3 py-1 text-xs rounded-md font-medium transition ${
                    (selectedExp ?? data.selectedExpiration) === ts
                      ? "bg-blue-600 text-white"
                      : "bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700"
                  }`}
                >
                  {formatExpDate(ts)}
                </button>
              ))}
              {data.expirationDates.length > 20 && (
                <span className="text-xs text-gray-400">+{data.expirationDates.length - 20} more</span>
              )}
            </div>
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin text-4xl">⏳</div>
            <span className="ml-3 text-lg text-gray-500">Loading option chain...</span>
          </div>
        )}

        {/* Option Chain Table - NSE Style: Calls | Strike | Puts */}
        {data && !loading && (
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                    {/* CALLS side header */}
                    <th colSpan={7} className="py-2 text-center border-r-2 border-gray-300 dark:border-gray-600 bg-green-50/50 dark:bg-green-900/20">
                      <span className="text-green-700 dark:text-green-400 font-bold text-sm">📈 CALL OPTIONS</span>
                    </th>
                    {/* STRIKE */}
                    <th className="py-2 text-center bg-blue-50 dark:bg-blue-900/30 font-bold text-sm text-blue-700 dark:text-blue-400 px-4 min-w-[80px]">
                      STRIKE
                    </th>
                    {/* PUTS side header */}
                    <th colSpan={7} className="py-2 text-center border-l-2 border-gray-300 dark:border-gray-600 bg-red-50/50 dark:bg-red-900/20">
                      <span className="text-red-700 dark:text-red-400 font-bold text-sm">📉 PUT OPTIONS</span>
                    </th>
                  </tr>
                  <tr className="bg-gray-50 dark:bg-gray-850 text-gray-500 dark:text-gray-400 font-medium">
                    {/* Call columns */}
                    <th className="py-1.5 px-2 text-right">OI</th>
                    <th className="py-1.5 px-2 text-right">Volume</th>
                    <th className="py-1.5 px-2 text-right">IV</th>
                    <th className="py-1.5 px-2 text-right">Last</th>
                    <th className="py-1.5 px-2 text-right">Bid</th>
                    <th className="py-1.5 px-2 text-right">Ask</th>
                    <th className="py-1.5 px-2 text-right border-r-2 border-gray-200 dark:border-gray-700">Chg</th>
                    {/* Strike */}
                    <th className="py-1.5 px-2"></th>
                    {/* Put columns */}
                    <th className="py-1.5 px-2 text-left border-l-2 border-gray-200 dark:border-gray-700">Chg</th>
                    <th className="py-1.5 px-2 text-left">Bid</th>
                    <th className="py-1.5 px-2 text-left">Ask</th>
                    <th className="py-1.5 px-2 text-left">Last</th>
                    <th className="py-1.5 px-2 text-left">IV</th>
                    <th className="py-1.5 px-2 text-left">Volume</th>
                    <th className="py-1.5 px-2 text-left">OI</th>
                  </tr>
                </thead>
                <tbody>
                  {mergedChain.map((row) => {
                    const highlight = getStrikeHighlight(row.strike);
                    const isATM =
                      row.strike >= data.underlyingPrice &&
                      (mergedChain.find(
                        (r) => r.strike < data.underlyingPrice
                      )?.strike === undefined ||
                        row.strike ===
                          mergedChain.reduce((prev, curr) =>
                            Math.abs(curr.strike - data.underlyingPrice) <
                            Math.abs(prev.strike - data.underlyingPrice)
                              ? curr
                              : prev
                          ).strike);

                    return (
                      <tr
                        key={row.strike}
                        className={`border-t border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition ${
                          isATM ? "bg-blue-50/50 dark:bg-blue-900/10" : ""
                        } ${highlight}`}
                      >
                        {/* CALL SIDE */}
                        {row.call ? (
                          <>
                            <td className={`py-1.5 px-2 text-right font-mono ${getCallOIClass(row.strike, row.call.openInterest)}`}>
                              {formatNumber(row.call.openInterest)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono text-gray-600 dark:text-gray-400">
                              {formatNumber(row.call.volume)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono text-gray-500">
                              {formatPercent(row.call.impliedVolatility)}
                            </td>
                            <td className={`py-1.5 px-2 text-right font-mono font-medium ${row.call.inTheMoney ? "text-green-600 dark:text-green-400" : "text-gray-400"}`}>
                              {formatPrice(row.call.lastPrice)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono">{formatPrice(row.call.bid)}</td>
                            <td className="py-1.5 px-2 text-right font-mono">{formatPrice(row.call.ask)}</td>
                            <td className={`py-1.5 px-2 text-right font-mono border-r-2 border-gray-200 dark:border-gray-700 ${row.call.change >= 0 ? "text-green-600" : "text-red-600"}`}>
                              {row.call.change !== 0 ? (row.call.change >= 0 ? "+" : "") + formatPrice(row.call.change) : "-"}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-1.5 px-2 text-right text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-right text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-right text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-right text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-right text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-right text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-right border-r-2 border-gray-200 dark:border-gray-700 text-gray-300">-</td>
                          </>
                        )}

                        {/* STRIKE */}
                        <td
                          className={`py-1.5 px-3 text-center font-bold font-mono text-sm ${
                            isATM
                              ? "bg-blue-600 text-white rounded-md"
                              : row.strike === highestCallStrike
                              ? "text-green-700 dark:text-green-400"
                              : row.strike === highestPutStrike
                              ? "text-red-700 dark:text-red-400"
                              : "text-gray-700 dark:text-gray-300"
                          }`}
                        >
                          {row.strike.toFixed(row.strike < 10 ? 1 : 0)}
                          {isATM && (
                            <span className="block text-[9px] font-normal opacity-80">ATM</span>
                          )}
                          {row.strike === highestCallStrike && !isATM && (
                            <span className="block text-[9px] text-green-600 dark:text-green-400">RESIST</span>
                          )}
                          {row.strike === highestPutStrike && !isATM && (
                            <span className="block text-[9px] text-red-600 dark:text-red-400">SUPPORT</span>
                          )}
                        </td>

                        {/* PUT SIDE */}
                        {row.put ? (
                          <>
                            <td className={`py-1.5 px-2 text-left font-mono border-l-2 border-gray-200 dark:border-gray-700 ${row.put.change >= 0 ? "text-green-600" : "text-red-600"}`}>
                              {row.put.change !== 0 ? (row.put.change >= 0 ? "+" : "") + formatPrice(row.put.change) : "-"}
                            </td>
                            <td className="py-1.5 px-2 text-left font-mono">{formatPrice(row.put.bid)}</td>
                            <td className="py-1.5 px-2 text-left font-mono">{formatPrice(row.put.ask)}</td>
                            <td className={`py-1.5 px-2 text-left font-mono font-medium ${row.put.inTheMoney ? "text-red-600 dark:text-red-400" : "text-gray-400"}`}>
                              {formatPrice(row.put.lastPrice)}
                            </td>
                            <td className="py-1.5 px-2 text-left font-mono text-gray-500">
                              {formatPercent(row.put.impliedVolatility)}
                            </td>
                            <td className="py-1.5 px-2 text-left font-mono text-gray-600 dark:text-gray-400">
                              {formatNumber(row.put.volume)}
                            </td>
                            <td className={`py-1.5 px-2 text-left font-mono ${getPutOIClass(row.strike, row.put.openInterest)}`}>
                              {formatNumber(row.put.openInterest)}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-1.5 px-2 text-left border-l-2 border-gray-200 dark:border-gray-700 text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-left text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-left text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-left text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-left text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-left text-gray-300">-</td>
                            <td className="py-1.5 px-2 text-left text-gray-300">-</td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>

                {/* FOOTER: Totals Row (NSE Style) */}
                <tfoot>
                  <tr className="border-t-4 border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 font-bold">
                    <td className="py-2 px-2 text-right font-mono text-green-700 dark:text-green-400 text-sm">
                      {formatNumber(data.totalCallOI)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-gray-700 dark:text-gray-300">
                      {formatNumber(data.totalCallVolume)}
                    </td>
                    <td className="py-2 px-2" colSpan={5}></td>
                    <td className="py-2 px-2 text-center font-bold text-sm text-gray-700 dark:text-gray-300 border-r-2 border-gray-300 dark:border-gray-600">
                      TOTALS
                    </td>
                    <td className="py-2 px-2" colSpan={5}></td>
                    <td className="py-2 px-2 text-left font-mono text-gray-700 dark:text-gray-300">
                      {formatNumber(data.totalPutVolume)}
                    </td>
                    <td className="py-2 px-2 text-left font-mono text-red-700 dark:text-red-400 text-sm">
                      {formatNumber(data.totalPutOI)}
                    </td>
                  </tr>

                  {/* PCR Row */}
                  <tr className="border-t-2 border-gray-200 dark:border-gray-700 bg-purple-50/50 dark:bg-purple-900/20 font-bold">
                    <td className="py-2 px-2 text-right font-mono text-green-700 dark:text-green-400">
                      Avg OI: {formatNumber(data.avgCallOI)}
                    </td>
                    <td className="py-2 px-2" colSpan={6}></td>
                    <td className="py-2 px-2 text-center text-sm text-purple-700 dark:text-purple-400 bg-purple-100/50 dark:bg-purple-900/40">
                      PCR = {data.pcr.toFixed(2)} ({getPCRInterpretation(data.pcr).label})
                    </td>
                    <td className="py-2 px-2" colSpan={5}></td>
                    <td className="py-2 px-2 text-left font-mono text-red-700 dark:text-red-400">
                      Avg OI: {formatNumber(data.avgPutOI)}
                    </td>
                  </tr>

                  {/* Max OI (Support/Resistance) Row */}
                  <tr className="border-t-2 border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
                    <td className="py-2 px-2 text-right text-xs" colSpan={7}>
                      {data.highestCallOI && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 font-bold">
                          🔴 Max Call OI: ${data.highestCallOI.strike} → RESISTANCE ({formatNumber(data.highestCallOI.oi)})
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 text-center font-bold text-xs text-gray-500 border-r-2 border-gray-300 dark:border-gray-600">
                      KEY LEVELS
                    </td>
                    <td className="py-2 px-2 text-left text-xs" colSpan={7}>
                      {data.highestPutOI && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 font-bold">
                          🟢 Max Put OI: ${data.highestPutOI.strike} → SUPPORT ({formatNumber(data.highestPutOI.oi)})
                        </span>
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* Legend */}
        {data && (
          <div className="mt-4 p-3 bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 text-xs text-gray-500 dark:text-gray-400 flex flex-wrap gap-4">
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-3 bg-blue-600 rounded"></span> ATM (At The Money)
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-3 bg-green-500 rounded"></span> Highest Call OI (Resistance)
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block w-3 h-3 bg-red-500 rounded"></span> Highest Put OI (Support)
            </span>
            <span>|</span>
            <span>PCR = Put OI ÷ Call OI</span>
            <span>|</span>
            <span>🔄 Auto-refresh every {REFRESH_INTERVAL / 1000}s from Yahoo Finance</span>
            {lastUpdated && (
              <span className="text-gray-400">
                · Last: {lastUpdated.toLocaleTimeString()}
              </span>
            )}
          </div>
        )}
      </main>
      <RagChat symbol={symbol} />
    </div>
  );
}
