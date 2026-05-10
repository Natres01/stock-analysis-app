const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const PORT = Number(process.env.PORT || 4173);
const PUBLIC_DIR = path.join(__dirname, "public");
const YAHOO_BASE = "https://query1.finance.yahoo.com";
const YAHOO_SEARCH = "https://query2.finance.yahoo.com/v1/finance/search";
const WIKI_SEARCH = "https://cs.wikipedia.org/w/api.php";
const WIKI_SUMMARY = "https://cs.wikipedia.org/api/rest_v1/page/summary";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

const yahooHeaders = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
  Accept: "application/json,text/plain,*/*"
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

function cleanSymbol(symbol) {
  return String(symbol || "")
    .trim()
    .replace(/[^A-Za-z0-9.^=-]/g, "")
    .slice(0, 32);
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: yahooHeaders });
  const text = await response.text();
  let data = null;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Provider vratil necitelna data (${response.status}).`);
  }

  if (!response.ok) {
    const message =
      data?.finance?.error?.description ||
      data?.chart?.error?.description ||
      data?.quoteSummary?.error?.description ||
      `Provider vratil chybu ${response.status}.`;
    throw new Error(message);
  }

  return data;
}

function raw(value) {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value.raw === "number") return value.raw;
  return null;
}

function longFmt(value) {
  if (value == null) return null;
  if (typeof value === "string") return value;
  if (value.longFmt) return value.longFmt;
  if (value.fmt) return value.fmt;
  if (typeof value.raw === "number") return String(value.raw);
  return null;
}

function dateFromUnix(value) {
  const number = raw(value);
  if (!number) return null;
  return new Date(number * 1000).toISOString().slice(0, 10);
}

function buildDividendStats(events) {
  const dividends = Object.values(events?.dividends || {})
    .map((item) => ({
      date: new Date(item.date * 1000).toISOString().slice(0, 10),
      amount: item.amount
    }))
    .filter((item) => Number.isFinite(item.amount))
    .sort((a, b) => (a.date < b.date ? -1 : 1));

  const byYear = new Map();
  for (const div of dividends) {
    const year = div.date.slice(0, 4);
    byYear.set(year, (byYear.get(year) || 0) + div.amount);
  }

  const yearly = [...byYear.entries()]
    .map(([year, amount]) => ({ year, amount }))
    .sort((a, b) => Number(a.year) - Number(b.year));

  let increasingYears = 0;
  for (let i = yearly.length - 1; i > 0; i -= 1) {
    if (yearly[i].amount >= yearly[i - 1].amount) increasingYears += 1;
    else break;
  }

  return {
    dividends,
    yearly,
    yearsPaid: yearly.length,
    firstPaidYear: yearly[0]?.year || null,
    latestPaidYear: yearly.at(-1)?.year || null,
    increasingYears
  };
}

function simplifyChart(chart) {
  const result = chart?.chart?.result?.[0];
  if (!result) return { prices: [], events: {}, meta: {} };

  const timestamps = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const adjClose = result.indicators?.adjclose?.[0]?.adjclose || [];

  const prices = timestamps
    .map((time, index) => ({
      date: new Date(time * 1000).toISOString().slice(0, 10),
      close: quote.close?.[index] ?? null,
      adjustedClose: adjClose[index] ?? quote.close?.[index] ?? null,
      volume: quote.volume?.[index] ?? null
    }))
    .filter((item) => Number.isFinite(item.adjustedClose));

  return {
    prices,
    events: result.events || {},
    meta: {
      currency: result.meta?.currency || null,
      exchangeName: result.meta?.exchangeName || null,
      fullExchangeName: result.meta?.fullExchangeName || null,
      longName: result.meta?.longName || null,
      shortName: result.meta?.shortName || null,
      instrumentType: result.meta?.instrumentType || null,
      firstTradeDate: result.meta?.firstTradeDate
        ? new Date(result.meta.firstTradeDate * 1000).toISOString().slice(0, 10)
        : prices[0]?.date || null,
      regularMarketPrice: result.meta?.regularMarketPrice || null,
      chartPreviousClose: result.meta?.chartPreviousClose || null,
      regularMarketTime: result.meta?.regularMarketTime
        ? new Date(result.meta.regularMarketTime * 1000).toISOString()
        : null,
      fiftyTwoWeekHigh: result.meta?.fiftyTwoWeekHigh || null,
      fiftyTwoWeekLow: result.meta?.fiftyTwoWeekLow || null
    }
  };
}

function latestSeriesValue(timeseries, type) {
  const rows = timeseries?.timeseries?.result || [];
  const row = rows.find((item) => item.meta?.type?.includes(type));
  const values = row?.[type] || [];
  const latest = values
    .filter((item) => item.asOfDate && item.reportedValue)
    .sort((a, b) => (a.asOfDate < b.asOfDate ? 1 : -1))[0];
  return {
    date: latest?.asOfDate || null,
    value: raw(latest?.reportedValue)
  };
}

function buildAnnual(timeseries) {
  const revenue = latestSeriesValue(timeseries, "annualTotalRevenue");
  const ebit = latestSeriesValue(timeseries, "annualEBIT");
  const netIncome = latestSeriesValue(timeseries, "annualNetIncome");
  const eps = latestSeriesValue(timeseries, "annualDilutedEPS");
  const freeCashFlow = latestSeriesValue(timeseries, "annualFreeCashFlow");
  const operatingCashFlow = latestSeriesValue(timeseries, "annualOperatingCashFlow");
  const capitalExpenditures = latestSeriesValue(timeseries, "annualCapitalExpenditure");

  return {
    latestAnnual: {
      endDate: revenue.date || ebit.date || netIncome.date || null,
      totalRevenue: revenue.value,
      ebit: ebit.value,
      netIncome: netIncome.value,
      eps: eps.value
    },
    latestCashflow: {
      endDate: freeCashFlow.date || operatingCashFlow.date || null,
      freeCashFlow: freeCashFlow.value,
      operatingCashFlow: operatingCashFlow.value,
      capitalExpenditures: capitalExpenditures.value
    }
  };
}

function buildMetrics(timeseries, chartMeta, beta) {
  const annual = buildAnnual(timeseries);
  const currentAssets = latestSeriesValue(timeseries, "quarterlyCurrentAssets");
  const currentLiabilities = latestSeriesValue(timeseries, "quarterlyCurrentLiabilities");
  const totalDebt = latestSeriesValue(timeseries, "quarterlyTotalDebt");
  const equity = latestSeriesValue(timeseries, "quarterlyStockholdersEquity");
  const annualRevenue = latestSeriesValue(timeseries, "annualTotalRevenue");
  const priorRevenueRows = timeseries?.timeseries?.result
    ?.find((item) => item.meta?.type?.includes("annualTotalRevenue"))
    ?.annualTotalRevenue?.filter((item) => item.reportedValue)
    ?.sort((a, b) => (a.asOfDate < b.asOfDate ? 1 : -1));
  const priorRevenue = raw(priorRevenueRows?.[1]?.reportedValue);
  const revenueGrowth =
    Number.isFinite(annualRevenue.value) && Number.isFinite(priorRevenue) && priorRevenue !== 0
      ? annualRevenue.value / priorRevenue - 1
      : null;
  const pe = latestSeriesValue(timeseries, "trailingPeRatio");
  const pb = latestSeriesValue(timeseries, "trailingPbRatio");
  const marketCap = latestSeriesValue(timeseries, "trailingMarketCap");

  return {
    financialCurrency: chartMeta.currency || null,
    quoteCurrency: chartMeta.currency || null,
    marketCap: marketCap.value,
    beta,
    trailingPE: pe.value,
    forwardPE: null,
    priceToBook: pb.value,
    trailingEps: annual.latestAnnual.eps,
    currentRatio:
      Number.isFinite(currentAssets.value) &&
      Number.isFinite(currentLiabilities.value) &&
      currentLiabilities.value !== 0
        ? currentAssets.value / currentLiabilities.value
        : null,
    debtToEquity:
      Number.isFinite(totalDebt.value) && Number.isFinite(equity.value) && equity.value !== 0
        ? totalDebt.value / equity.value
        : null,
    revenueGrowth,
    earningsGrowth: null,
    totalRevenueTtm: annual.latestAnnual.totalRevenue,
    ebitda: null,
    freeCashflowTtm: annual.latestCashflow.freeCashFlow,
    dividendRate: null,
    dividendYield: null,
    payoutRatio: null,
    exDividendDate: null,
    fiveYearAvgDividendYield: null,
    latestAnnual: annual.latestAnnual,
    latestCashflow: annual.latestCashflow,
    latestBalanceDate: currentAssets.date || totalDebt.date || null
  };
}

function annualizeDividend(dividendStats, price) {
  const latestYear = dividendStats.yearly.at(-1);
  const previousYear = dividendStats.yearly.at(-2);
  const dividendRate = latestYear?.amount ?? null;
  const payoutRatio = null;
  const dividendYield =
    Number.isFinite(dividendRate) && Number.isFinite(price) && price !== 0 ? dividendRate / price : null;
  return {
    dividendRate,
    dividendYield,
    payoutRatio,
    latestDividendYear: latestYear?.year || null,
    previousDividendYear: previousYear?.year || null
  };
}

function benchmarkSymbol(exchangeName) {
  if (exchangeName === "CPH") return "^OMXC25";
  if (["NYQ", "NMS", "ASE", "PCX"].includes(exchangeName)) return "^GSPC";
  return "^GSPC";
}

function monthlyReturns(prices) {
  const returns = [];
  for (let i = 1; i < prices.length; i += 1) {
    const prev = prices[i - 1].adjustedClose;
    const current = prices[i].adjustedClose;
    if (Number.isFinite(prev) && Number.isFinite(current) && prev !== 0) {
      returns.push({
        date: prices[i].date.slice(0, 7),
        value: current / prev - 1
      });
    }
  }
  return returns;
}

function calculateBeta(stockPrices, benchmarkPrices) {
  const stock = monthlyReturns(stockPrices).slice(-60);
  const benchmark = new Map(monthlyReturns(benchmarkPrices).slice(-60).map((item) => [item.date, item.value]));
  const paired = stock
    .map((item) => ({ stock: item.value, benchmark: benchmark.get(item.date) }))
    .filter((item) => Number.isFinite(item.stock) && Number.isFinite(item.benchmark));

  if (paired.length < 12) return null;

  const avgStock = paired.reduce((sum, item) => sum + item.stock, 0) / paired.length;
  const avgBenchmark = paired.reduce((sum, item) => sum + item.benchmark, 0) / paired.length;
  const covariance = paired.reduce(
    (sum, item) => sum + (item.stock - avgStock) * (item.benchmark - avgBenchmark),
    0
  );
  const variance = paired.reduce((sum, item) => sum + (item.benchmark - avgBenchmark) ** 2, 0);
  return variance === 0 ? null : covariance / variance;
}

async function companyProfileFromSearch(symbol, fallbackName) {
  const data = await fetchJson(
    `${YAHOO_SEARCH}?q=${encodeURIComponent(symbol)}&quotesCount=8&newsCount=0&enableFuzzyQuery=true`
  ).catch(() => ({ quotes: [] }));
  const exact =
    data.quotes?.find((item) => item.symbol?.toUpperCase() === symbol.toUpperCase()) || data.quotes?.[0] || {};

  return {
    name: exact.longname || exact.shortname || fallbackName || symbol,
    sector: exact.sector || null,
    industry: exact.industry || null,
    country: null,
    website: null,
    employees: null,
    summary: null
  };
}

function cleanCompanyName(name) {
  return String(name || "")
    .replace(/\b(A\/S|ADR|PLC|Inc\.?|Corporation|Corp\.?|Ltd\.?|Limited|N\.V\.|S\.A\.)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function czechIndustry(industry, sector) {
  const text = `${industry || ""} ${sector || ""}`.toLowerCase();
  if (text.includes("drug") || text.includes("pharma") || text.includes("healthcare")) {
    return "výroby léčiv, zdravotnictví a farmaceutického průmyslu";
  }
  if (text.includes("software") || text.includes("technology") || text.includes("semiconductor")) {
    return "technologií, softwaru a digitálních služeb";
  }
  if (text.includes("bank") || text.includes("financial")) {
    return "finančních služeb";
  }
  if (text.includes("energy") || text.includes("oil") || text.includes("gas")) {
    return "energetiky";
  }
  if (text.includes("retail") || text.includes("consumer")) {
    return "spotřebitelského trhu";
  }
  return industry || sector || "svého oboru";
}

async function wikipediaSummary(name) {
  const query = cleanCompanyName(name);
  if (!query) return null;

  const search = await fetchJson(
    `${WIKI_SEARCH}?action=query&list=search&srsearch=${encodeURIComponent(
      query
    )}&format=json&utf8=1&origin=*`
  ).catch(() => null);
  const title = search?.query?.search?.[0]?.title || query;
  const summary = await fetchJson(`${WIKI_SUMMARY}/${encodeURIComponent(title)}`).catch(() => null);
  if (/cyklistick|sportovní|tým|proteam/i.test(`${summary?.title || ""} ${summary?.extract || ""}`)) {
    return null;
  }
  return summary?.extract || null;
}

function czechProfileFallback(profile) {
  const name = profile.name || "Společnost";
  const industry = czechIndustry(profile.industry, profile.sector);
  return `${name} je veřejně obchodovaná společnost působící v oblasti ${industry}. Pro investiční posouzení je vhodné sledovat hlavně růst tržeb, marže, hotovostní tok, zadlužení, ocenění a stabilitu dividend.`;
}

async function search(req, res, url) {
  const q = url.searchParams.get("q") || "";
  if (q.trim().length < 2) {
    sendJson(res, 400, { error: "Zadejte alespon 2 znaky." });
    return;
  }

  const data = await fetchJson(
    `${YAHOO_SEARCH}?q=${encodeURIComponent(q)}&quotesCount=12&newsCount=0&enableFuzzyQuery=true`
  );

  const quotes = (data.quotes || [])
    .filter((item) => item.quoteType === "EQUITY" || item.typeDisp === "Equity")
    .map((item) => ({
      symbol: item.symbol,
      name: item.shortname || item.longname || item.symbol,
      exchange: item.exchDisp || item.exchange || "",
      type: item.typeDisp || item.quoteType || ""
    }));

  sendJson(res, 200, { quotes });
}

async function analyze(req, res, url) {
  const symbol = cleanSymbol(url.searchParams.get("symbol"));
  if (!symbol) {
    sendJson(res, 400, { error: "Chybi ticker akcie." });
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  const period1 = 0;
  const fundamentals = [
    "trailingMarketCap",
    "trailingPbRatio",
    "trailingPeRatio",
    "annualTotalRevenue",
    "annualEBIT",
    "annualOperatingIncome",
    "annualNetIncome",
    "annualDilutedEPS",
    "annualFreeCashFlow",
    "annualOperatingCashFlow",
    "annualCapitalExpenditure",
    "quarterlyCurrentAssets",
    "quarterlyCurrentLiabilities",
    "quarterlyTotalDebt",
    "quarterlyStockholdersEquity"
  ].join(",");
  const fundamentalsUrl = `${YAHOO_BASE}/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(
    symbol
  )}?symbol=${encodeURIComponent(symbol)}&type=${fundamentals}&period1=${period1}&period2=${now}`;
  const chartUrl = `${YAHOO_BASE}/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?period1=0&period2=${now}&interval=1mo&events=div%2Csplits&includeAdjustedClose=true`;

  const [chartData, fundamentalsData] = await Promise.all([
    fetchJson(chartUrl),
    fetchJson(fundamentalsUrl).catch((error) => ({ fundamentalsError: error.message }))
  ]);
  const chart = simplifyChart(chartData);
  if (!chart.prices.length) {
    sendJson(res, 404, { error: "Ticker nebyl nalezen nebo nema cenovou historii." });
    return;
  }

  const dividendStats = buildDividendStats(chart.events);
  const benchmarkUrl = `${YAHOO_BASE}/v8/finance/chart/${encodeURIComponent(
    benchmarkSymbol(chart.meta.exchangeName)
  )}?period1=${Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 365 * 6}&period2=${now}&interval=1mo&includeAdjustedClose=true`;
  const benchmarkData = await fetchJson(benchmarkUrl).catch(() => null);
  const benchmarkChart = benchmarkData ? simplifyChart(benchmarkData) : { prices: [] };
  const beta = calculateBeta(chart.prices, benchmarkChart.prices);
  const metrics = fundamentalsData.fundamentalsError
    ? { financialCurrency: chart.meta.currency, quoteCurrency: chart.meta.currency, beta }
    : buildMetrics(fundamentalsData, chart.meta, beta);
  const dividend = annualizeDividend(dividendStats, chart.meta.regularMarketPrice);
  metrics.dividendRate = dividend.dividendRate;
  metrics.dividendYield = dividend.dividendYield;

  const profile = await companyProfileFromSearch(symbol, chart.meta.longName || chart.meta.shortName);
  profile.summary =
    (await wikipediaSummary(profile.name)) ||
    czechProfileFallback(profile);

  sendJson(res, 200, {
    symbol,
    fetchedAt: new Date().toISOString(),
    quote: {
      symbol,
      name: profile.name || chart.meta.longName || chart.meta.shortName || symbol,
      exchange: chart.meta.fullExchangeName || chart.meta.exchangeName || null,
      currency: chart.meta.currency || null,
      price: chart.meta.regularMarketPrice ?? chart.prices.at(-1)?.adjustedClose ?? null,
      dayChangePercent: null,
      marketCap: metrics.marketCap ?? null,
      fiftyTwoWeekHigh: chart.meta.fiftyTwoWeekHigh ?? null,
      fiftyTwoWeekLow: chart.meta.fiftyTwoWeekLow ?? null,
      regularMarketTime: chart.meta.regularMarketTime
    },
    profile,
    metrics,
    chart,
    dividends: dividendStats,
    warnings: [fundamentalsData.fundamentalsError].filter(Boolean)
  });
}

async function serveStatic(req, res, url) {
  const requested = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const filePath = path.normalize(path.join(PUBLIC_DIR, requested));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendText(res, 403, "Forbidden");
    return;
  }

  try {
    const buffer = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, {
      "Content-Type": mimeTypes[ext] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(buffer);
  } catch {
    sendText(res, 404, "Not found");
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (url.pathname === "/api/search") {
      await search(req, res, url);
      return;
    }

    if (url.pathname === "/api/analyze") {
      await analyze(req, res, url);
      return;
    }

    await serveStatic(req, res, url);
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Neocekavana chyba serveru."
    });
  }
});

server.listen(PORT, () => {
  console.log(`Investicni analyzator bezi na http://localhost:${PORT}`);
});
