const form = document.querySelector("#searchForm");
const input = document.querySelector("#searchInput");
const suggestions = document.querySelector("#suggestions");
const statusBox = document.querySelector("#status");
const summaryBand = document.querySelector("#summaryBand");
const workspace = document.querySelector("#workspace");
const chart = document.querySelector("#priceChart");
const ctx = chart.getContext("2d");

const state = {
  data: null,
  range: "all"
};

const cz = new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 2 });
const czCompact = new Intl.NumberFormat("cs-CZ", {
  notation: "compact",
  maximumFractionDigits: 2
});
const czPercent = new Intl.NumberFormat("cs-CZ", {
  style: "percent",
  maximumFractionDigits: 2
});

function setStatus(message, tone = "neutral") {
  statusBox.textContent = message;
  statusBox.style.borderColor =
    tone === "error" ? "#f2b8b5" : tone === "success" ? "#b7e4c7" : "";
  statusBox.style.color =
    tone === "error" ? "#b42318" : tone === "success" ? "#15803d" : "";
}

function money(value, currency = "") {
  if (!Number.isFinite(value)) return "N/A";
  return `${czCompact.format(value)}${currency ? ` ${currency}` : ""}`;
}

function number(value, digits = 2) {
  if (!Number.isFinite(value)) return "N/A";
  return new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: digits }).format(value);
}

function percent(value) {
  if (!Number.isFinite(value)) return "N/A";
  return czPercent.format(value);
}

function plainDate(value) {
  if (!value) return "N/A";
  return new Intl.DateTimeFormat("cs-CZ").format(new Date(value));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function debounce(fn, delay) {
  let timeout = null;
  return (...args) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => fn(...args), delay);
  };
}

async function getJson(url) {
  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Nepodarilo se nacist data.");
  return data;
}

async function search(query) {
  if (query.trim().length < 2) {
    suggestions.hidden = true;
    return;
  }

  try {
    const data = await getJson(`/api/search?q=${encodeURIComponent(query)}`);
    if (!data.quotes?.length) {
      suggestions.hidden = true;
      return;
    }

    suggestions.innerHTML = data.quotes
      .map(
        (item) => `
          <button type="button" data-symbol="${escapeHtml(item.symbol)}">
            <strong>${escapeHtml(item.symbol)}</strong>
            <span>${escapeHtml(item.name)}</span>
            <small>${escapeHtml(item.exchange)}</small>
          </button>
        `
      )
      .join("");
    suggestions.hidden = false;
  } catch {
    suggestions.hidden = true;
  }
}

function filteredPrices() {
  const prices = state.data?.chart?.prices || [];
  if (state.range === "all" || prices.length === 0) return prices;
  const years = state.range === "10y" ? 10 : state.range === "5y" ? 5 : 1;
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - years);
  return prices.filter((item) => new Date(item.date) >= cutoff);
}

function drawChart() {
  const dpr = window.devicePixelRatio || 1;
  const rect = chart.getBoundingClientRect();
  chart.width = Math.max(600, Math.floor(rect.width * dpr));
  chart.height = Math.max(280, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const width = rect.width;
  const height = rect.height;
  ctx.clearRect(0, 0, width, height);

  const prices = filteredPrices();
  if (prices.length < 2) {
    ctx.fillStyle = "#66736c";
    ctx.font = "16px sans-serif";
    ctx.fillText("Pro tuto akcii neni dost historickych cen.", 24, 42);
    return;
  }

  const values = prices.map((item) => item.adjustedClose).filter(Number.isFinite);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = { top: 24, right: 54, bottom: 42, left: 64 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const spread = max - min || 1;

  const x = (index) => pad.left + (index / (prices.length - 1)) * plotW;
  const y = (value) => pad.top + (1 - (value - min) / spread) * plotH;

  ctx.strokeStyle = "#dce3dd";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#66736c";
  ctx.font = "12px sans-serif";

  for (let i = 0; i <= 4; i += 1) {
    const value = min + (spread * i) / 4;
    const lineY = y(value);
    ctx.beginPath();
    ctx.moveTo(pad.left, lineY);
    ctx.lineTo(width - pad.right, lineY);
    ctx.stroke();
    ctx.fillText(number(value), width - pad.right + 8, lineY + 4);
  }

  const gradient = ctx.createLinearGradient(0, pad.top, 0, height - pad.bottom);
  gradient.addColorStop(0, "rgba(15, 118, 110, 0.28)");
  gradient.addColorStop(1, "rgba(15, 118, 110, 0.02)");

  ctx.beginPath();
  prices.forEach((item, index) => {
    const pointX = x(index);
    const pointY = y(item.adjustedClose);
    if (index === 0) ctx.moveTo(pointX, pointY);
    else ctx.lineTo(pointX, pointY);
  });
  ctx.lineTo(x(prices.length - 1), height - pad.bottom);
  ctx.lineTo(x(0), height - pad.bottom);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.beginPath();
  prices.forEach((item, index) => {
    const pointX = x(index);
    const pointY = y(item.adjustedClose);
    if (index === 0) ctx.moveTo(pointX, pointY);
    else ctx.lineTo(pointX, pointY);
  });
  ctx.strokeStyle = "#0f766e";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const first = prices[0];
  const last = prices.at(-1);
  ctx.fillStyle = "#18211d";
  ctx.font = "700 12px sans-serif";
  ctx.fillText(first.date.slice(0, 4), pad.left, height - 14);
  ctx.fillText(last.date.slice(0, 4), width - pad.right - 30, height - 14);
}

function metricCard(name, value, note = "") {
  return `
    <article class="metric">
      <p class="name">${escapeHtml(name)}</p>
      <p class="value">${escapeHtml(value)}</p>
      <p class="note">${escapeHtml(note)}</p>
    </article>
  `;
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function average(values) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return null;
  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}

function movingAverage(prices, months) {
  if (prices.length < months) return null;
  return average(prices.slice(-months).map((item) => item.adjustedClose));
}

function latestClose(data) {
  return data.quote?.price ?? data.chart?.prices?.at(-1)?.adjustedClose ?? null;
}

function isProfitable(data) {
  const latestNetIncome = data.metrics?.latestAnnual?.netIncome;
  return Number.isFinite(latestNetIncome) ? latestNetIncome > 0 : null;
}

function dividendPays(data) {
  return Boolean(
    (data.metrics?.dividendRate && data.metrics.dividendRate > 0) ||
      (data.dividends?.dividends?.length && data.dividends.dividends.length > 0)
  );
}

function buildScreening(data) {
  const m = data.metrics || {};
  const pe = m.trailingPE ?? m.forwardPE;
  const pb = m.priceToBook;
  const profitable = isProfitable(data);
  const cr = m.currentRatio;
  const de = m.debtToEquity;
  const paysDividend = dividendPays(data);

  const items = [
    {
      title: "PE ratio nižší než 15?",
      ok: Number.isFinite(pe) ? pe < 15 : null,
      detail: `Aktuální PE: ${number(pe)}`
    },
    {
      title: "PB ratio nižší než 1,5?",
      ok: Number.isFinite(pb) ? pb < 1.5 : null,
      detail: `Aktuální PB: ${number(pb)}. U farmaceutických a technologických firem může být vyšší PB běžnější.`
    },
    {
      title: "Zisková společnost?",
      ok: profitable,
      detail: profitable === null ? "Chybí čistý zisk z poslední roční závěrky." : "Podle poslední roční závěrky vykazuje zisk."
    },
    {
      title: "Ukazatel CR vyšší než 2?",
      ok: Number.isFinite(cr) ? cr > 2 : null,
      detail: `Current ratio: ${number(cr)}. Nižší hodnota může ukazovat napjatější likviditu.`
    },
    {
      title: "Zadluženost D/E nižší než 0,6?",
      ok: Number.isFinite(de) ? de < 0.6 : null,
      detail: `Debt/Equity: ${number(de)}. Vyšší hodnota znamená větší využití dluhu.`
    },
    {
      title: "Vyplácí společnost dividendu?",
      ok: paysDividend,
      detail: paysDividend ? "Firma má dividendovou výplatu nebo historii dividend." : "Dividendová výplata nebyla v datech nalezena."
    }
  ];

  const scored = items.filter((item) => item.ok !== null);
  const passed = scored.filter((item) => item.ok).length;
  return { items, passed, total: scored.length };
}

function renderScreening(data) {
  const { items, passed, total } = buildScreening(data);
  document.querySelector("#score").textContent = `${passed}/${total}`;
  document.querySelector("#screeningList").innerHTML = items
    .map((item) => {
      const status = item.ok === null ? "warn" : item.ok ? "good" : "bad";
      const label = item.ok === null ? "?" : item.ok ? "ANO" : "NE";
      return `
        <article class="screening-item">
          <span class="badge ${status}">${label}</span>
          <div>
            <strong>${escapeHtml(item.title)}</strong>
            <p>${escapeHtml(item.detail)}</p>
          </div>
        </article>
      `;
    })
    .join("");
}

function buildSwot(data) {
  const m = data.metrics || {};
  const pe = m.trailingPE ?? m.forwardPE;
  const de = m.debtToEquity;
  const strengths = [];
  const weaknesses = [];
  const opportunities = [];
  const threats = [];

  if ((m.operatingMargins ?? 0) > 0.2) strengths.push("Vysoké provozní marže ukazují silnou cenovou sílu a efektivitu.");
  if ((m.profitMargins ?? 0) > 0.15) strengths.push("Firma si drží nadprůměrné čisté marže.");
  if ((m.revenueGrowth ?? 0) > 0.08) strengths.push("Tržby rostou solidním tempem.");
  if (dividendPays(data)) strengths.push("Společnost se dělí o zisk formou dividend.");
  if ((m.beta ?? 1) < 0.7) strengths.push("Nízká beta znamená menší volatilitu proti trhu.");

  if (Number.isFinite(m.currentRatio) && m.currentRatio < 1) weaknesses.push("Current ratio pod 1 může signalizovat napjatější krátkodobou likviditu.");
  if (Number.isFinite(de) && de > 0.6) weaknesses.push("D/E je nad konzervativni hranici 0,6.");
  if (Number.isFinite(m.priceToBook) && m.priceToBook > 3) weaknesses.push("Vyšší PB může znamenat, že trh už započítává silná očekávání.");
  if (Number.isFinite(pe) && pe > 25) weaknesses.push("PE je vysoko a akcie může být citlivá na zpomalení růstu.");

  if (Number.isFinite(pe) && pe < 15) opportunities.push("Nižší PE může dávat prostor pro přehodnocení valuace.");
  if ((m.earningsGrowth ?? 0) > 0.08) opportunities.push("Rostoucí zisky mohou podpořit další růst hodnoty firmy.");
  if ((m.freeCashflowTtm ?? 0) > 0) opportunities.push("Pozitivní free cash flow dává prostor pro dividendy, buybacky nebo investice.");
  opportunities.push("Další analýza by měla porovnat firmu s přímými konkurenty v oboru.");

  if (Number.isFinite(de) && de > 1) threats.push("Vyšší zadlužení zvyšuje citlivost na úroky a refinancování.");
  if ((m.revenueGrowth ?? 0) < 0) threats.push("Pokles tržeb je riziko pro ocenění i marže.");
  if (Number.isFinite(pe) && pe > 20) threats.push("Dražší valuace zvyšuje riziko zklamání při horších výsledcích.");
  threats.push("Regulace, měnové kurzy a konkurenční tlak mohou změnit investiční tezi.");

  return {
    "Silné stránky": strengths.length ? strengths : ["Firma má dohledatelný veřejný trh a pravidelné finanční reporty."],
    "Slabé stránky": weaknesses.length ? weaknesses : ["Z dostupných metrik nevystupuje výrazná vnitřní slabina, je ale nutné prověřit kvalitu účetnictví."],
    Příležitosti: opportunities,
    Hrozby: threats
  };
}

function renderSwot(data) {
  const swot = buildSwot(data);
  document.querySelector("#swotGrid").innerHTML = Object.entries(swot)
    .map(
      ([title, items]) => `
        <article class="swot-box">
          <h3>${escapeHtml(title)}</h3>
          <ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </article>
      `
    )
    .join("");
}

function renderMetrics(data) {
  const m = data.metrics || {};
  const q = data.quote || {};
  const financialCurrency = m.financialCurrency || q.currency || "";
  const quoteCurrency = q.currency || "";
  const latestAnnual = m.latestAnnual || {};
  const latestCashflow = m.latestCashflow || {};
  const highDiscount =
    Number.isFinite(q.price) && Number.isFinite(q.fiftyTwoWeekHigh) && q.fiftyTwoWeekHigh !== 0
      ? q.price / q.fiftyTwoWeekHigh - 1
      : null;

  document.querySelector("#metricCurrency").textContent = `Hlavní finanční ukazatele ${
    financialCurrency ? `(${financialCurrency})` : ""
  }`;

  const cards = [
    metricCard("Tržní kapitalizace", money(q.marketCap ?? m.marketCap, quoteCurrency), "Hodnota firmy podle trhu."),
    metricCard(
      "Cena akcie",
      money(q.price, quoteCurrency),
      Number.isFinite(highDiscount)
        ? `${percent(highDiscount)} proti 52týdennímu maximu.`
        : "Aktuální cena z trhu."
    ),
    metricCard("Beta", number(m.beta), "Nižší beta znamená menší volatilitu proti trhu."),
    metricCard(
      `Tržby ${latestAnnual.endDate ? latestAnnual.endDate.slice(0, 4) : "poslední rok"}`,
      money(latestAnnual.totalRevenue ?? m.totalRevenueTtm, financialCurrency),
      Number.isFinite(m.revenueGrowth) ? `Růst tržeb: ${percent(m.revenueGrowth)}.` : "Roční nebo TTM tržby."
    ),
    metricCard("EBIT", money(latestAnnual.ebit ?? m.ebitda, financialCurrency), "Provozní výkonnost před financováním a daněmi."),
    metricCard("Free cash flow", money(latestCashflow.freeCashFlow ?? m.freeCashflowTtm, financialCurrency), "Hotovost po investicích do provozu."),
    metricCard("EPS", money(m.trailingEps, financialCurrency), Number.isFinite(m.earningsGrowth) ? `Růst zisku: ${percent(m.earningsGrowth)}.` : "Zisk na akcii."),
    metricCard("PB", number(m.priceToBook), "Cena proti účetní hodnotě vlastního kapitálu."),
    metricCard("PE", number(m.trailingPE ?? m.forwardPE), "Cena proti zisku na akcii."),
    metricCard("Current ratio", number(m.currentRatio), "Likvidita krátkodobých aktiv proti závazkům."),
    metricCard("Debt / Equity", number(m.debtToEquity), "Zadlužení proti vlastnímu kapitálu."),
    metricCard("Provozní marže", percent(m.operatingMargins), "Schopnost měnit tržby v provozní zisk.")
  ];

  document.querySelector("#metricsGrid").innerHTML = cards.join("");
}

function calculateValuation(data) {
  const m = data.metrics || {};
  const q = data.quote || {};
  const price = latestClose(data);
  const marketCap = q.marketCap ?? m.marketCap;
  const fcf = m.latestCashflow?.freeCashFlow ?? m.freeCashflowTtm;
  const eps = m.trailingEps ?? m.latestAnnual?.eps;
  const revenueGrowth = clamp(m.revenueGrowth ?? 0.03, -0.02, 0.08);
  const discountRate = 0.1;
  const terminalGrowth = 0.025;
  const shares = Number.isFinite(marketCap) && Number.isFinite(price) && price > 0 ? marketCap / price : null;
  const fcfPerShare = Number.isFinite(fcf) && Number.isFinite(shares) && shares > 0 ? fcf / shares : null;

  let dcfValue = null;
  if (Number.isFinite(fcfPerShare) && fcfPerShare > 0) {
    let value = 0;
    for (let year = 1; year <= 10; year += 1) {
      const cashFlow = fcfPerShare * (1 + revenueGrowth) ** year;
      value += cashFlow / (1 + discountRate) ** year;
    }
    const terminalCashFlow = fcfPerShare * (1 + revenueGrowth) ** 10 * (1 + terminalGrowth);
    const terminalValue = terminalCashFlow / (discountRate - terminalGrowth);
    dcfValue = value + terminalValue / (1 + discountRate) ** 10;
  }

  const targetPe = Number.isFinite(revenueGrowth) ? clamp(12 + revenueGrowth * 100, 10, 22) : 15;
  const peValue = Number.isFinite(eps) && eps > 0 ? eps * targetPe : null;
  const fairValue = average([dcfValue, peValue]);
  const margin = Number.isFinite(fairValue) && Number.isFinite(price) && price > 0 ? fairValue / price - 1 : null;

  return {
    price,
    currency: q.currency || m.quoteCurrency || "",
    fcfPerShare,
    dcfValue,
    peValue,
    fairValue,
    margin,
    revenueGrowth,
    targetPe,
    discountRate
  };
}

function renderValuation(data) {
  const valuation = calculateValuation(data);
  const grid = document.querySelector("#valuationGrid");
  const signal = document.querySelector("#valuationSignal");
  const text = document.querySelector("#valuationText");
  const currency = valuation.currency;

  const status =
    valuation.margin === null
      ? "N/A"
      : valuation.margin > 0.2
        ? "Podhodnoceno"
        : valuation.margin < -0.2
          ? "Nad férovou cenou"
          : "Blízko férové ceny";

  signal.textContent = status;
  grid.innerHTML = [
    metricCard("Férová cena", money(valuation.fairValue, currency), "Průměr DCF odhadu a PE/EPS kontrolního odhadu."),
    metricCard("Bezpečnostní marže", percent(valuation.margin), "Rozdíl mezi férovou cenou a aktuální tržní cenou."),
    metricCard("DCF odhad", money(valuation.dcfValue, currency), `Diskont ${percent(valuation.discountRate)}, růst FCF ${percent(valuation.revenueGrowth)}.`),
    metricCard("PE/EPS odhad", money(valuation.peValue, currency), `Použitý férový násobek PE: ${number(valuation.targetPe)}.`)
  ].join("");

  if (!Number.isFinite(valuation.fairValue)) {
    text.textContent =
      "Pro výpočet vnitřní hodnoty zatím chybí dostatek dat o free cash flow, tržní kapitalizaci nebo zisku na akcii.";
    return;
  }

  text.textContent = `Orientační vnitřní hodnota vychází na ${money(
    valuation.fairValue,
    currency
  )} na akcii. Při aktuální ceně ${money(valuation.price, currency)} to znamená bezpečnostní marži ${percent(
    valuation.margin
  )}. Výpočet je konzervativní model, ne cílová cena analytika; slouží hlavně k rychlému porovnání valuace mezi firmami.`;
}

function volumePoc(prices, years = 5) {
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - years);
  const recent = prices.filter(
    (item) => new Date(item.date) >= cutoff && Number.isFinite(item.adjustedClose) && Number.isFinite(item.volume)
  );
  if (recent.length < 8) return null;

  const min = Math.min(...recent.map((item) => item.adjustedClose));
  const max = Math.max(...recent.map((item) => item.adjustedClose));
  const spread = max - min;
  if (spread <= 0) return null;

  const bins = Array.from({ length: 16 }, (_, index) => ({
    low: min + (spread * index) / 16,
    high: min + (spread * (index + 1)) / 16,
    volume: 0
  }));

  for (const item of recent) {
    const index = Math.min(15, Math.max(0, Math.floor(((item.adjustedClose - min) / spread) * 16)));
    bins[index].volume += item.volume;
  }

  const poc = bins.sort((a, b) => b.volume - a.volume)[0];
  return {
    low: poc.low,
    high: poc.high,
    mid: (poc.low + poc.high) / 2
  };
}

function calculateTechnical(data) {
  const prices = data.chart?.prices || [];
  const currency = data.quote?.currency || "";
  const price = latestClose(data);
  const closes = prices.map((item) => item.adjustedClose).filter(Number.isFinite);
  const ath = closes.length ? Math.max(...closes) : null;
  const drawdown = Number.isFinite(ath) && Number.isFinite(price) && ath > 0 ? price / ath - 1 : null;
  const recent = prices.slice(-24).map((item) => item.adjustedClose).filter(Number.isFinite);
  const support = recent.length ? Math.min(...recent) : null;
  const distanceToSupport =
    Number.isFinite(price) && Number.isFinite(support) && support > 0 ? price / support - 1 : null;
  const ma10 = movingAverage(prices, 10);
  const ma40 = movingAverage(prices, 40);
  const poc = volumePoc(prices);
  const pocDistance =
    Number.isFinite(price) && poc && Number.isFinite(poc.mid) && poc.mid > 0 ? price / poc.mid - 1 : null;
  const oneYear = prices.slice(-12);
  const oneYearLow = oneYear.length ? Math.min(...oneYear.map((item) => item.adjustedClose)) : null;
  const oneYearHigh = oneYear.length ? Math.max(...oneYear.map((item) => item.adjustedClose)) : null;
  const trend =
    Number.isFinite(ma10) && Number.isFinite(ma40)
      ? price > ma10 && ma10 > ma40
        ? "rostoucí"
        : price < ma10 && ma10 < ma40
          ? "klesající"
          : "neutrální"
      : "neutrální";
  const nearSupport = Number.isFinite(distanceToSupport) && distanceToSupport <= 0.12;
  const nearPoc = Number.isFinite(pocDistance) && Math.abs(pocDistance) <= 0.12;
  const signal =
    trend === "rostoucí" && !nearPoc
      ? "Silný trend"
      : nearSupport || nearPoc
        ? "Zajímavá zóna"
        : trend === "klesající"
          ? "Slabší trend"
          : "Neutrální";

  return {
    currency,
    price,
    ath,
    drawdown,
    support,
    distanceToSupport,
    ma10,
    ma40,
    poc,
    pocDistance,
    oneYearLow,
    oneYearHigh,
    trend,
    nearSupport,
    nearPoc,
    signal
  };
}

function renderTechnical(data) {
  const ta = calculateTechnical(data);
  const symbol = data.quote?.symbol || data.symbol || "akcie";
  document.querySelector("#technicalSignal").textContent = ta.signal;
  document.querySelector("#technicalGrid").innerHTML = [
    metricCard("ATH", money(ta.ath, ta.currency), `Aktuální drawdown: ${percent(ta.drawdown)}.`),
    metricCard("Support", money(ta.support, ta.currency), `Vzdálenost od supportu: ${percent(ta.distanceToSupport)}.`),
    metricCard("POC objemu", ta.poc ? `${money(ta.poc.low, ta.currency)} - ${money(ta.poc.high, ta.currency)}` : "N/A", "Nejvíce obchodované cenové pásmo za posledních 5 let."),
    metricCard("Trend", ta.trend, `MA10: ${money(ta.ma10, ta.currency)}, MA40: ${money(ta.ma40, ta.currency)}.`)
  ].join("");

  const supportSentence = ta.nearSupport
    ? "Cena je blízko významnějšího supportu z posledních 24 měsíců, takže zde může docházet k obraně ceny nebo nové akumulaci."
    : "Cena není těsně u nejbližšího supportu, proto je vhodné hlídat, zda se k němu trh vrátí nebo zda vytvoří vyšší minimum.";
  const pocSentence = ta.nearPoc
    ? "Zároveň se akcie nachází poblíž POC, tedy cenového pásma, kde v posledních letech proběhl největší objem obchodů."
    : ta.poc
      ? `Hlavní objemový POC leží v pásmu ${money(ta.poc.low, ta.currency)} až ${money(ta.poc.high, ta.currency)}.`
      : "Objemový POC nelze z dostupných dat spolehlivě určit.";
  const trendSentence =
    ta.trend === "rostoucí"
      ? "Klouzavé průměry zatím podporují rostoucí trend."
      : ta.trend === "klesající"
        ? "Klouzavé průměry ukazují slabší technický obraz a potvrzení obratu by chtělo návrat nad kratší průměr."
        : "Klouzavé průměry jsou smíšené, takže technický obraz je spíše neutrální.";

  document.querySelector("#technicalText").textContent = `Akcie ${symbol} se aktuálně obchoduje za ${money(
    ta.price,
    ta.currency
  )}. Od historického maxima je níže o ${percent(ta.drawdown)} a poslední roční pásmo se pohybuje mezi ${money(
    ta.oneYearLow,
    ta.currency
  )} a ${money(ta.oneYearHigh, ta.currency)}. ${supportSentence} ${pocSentence} ${trendSentence} Růst nelze z technické analýzy jistě předpovídat, ale kombinace supportu, POC a trendu pomáhá určit, zda je aktuální cena technicky zajímavá pro další sledování.`;
}

function renderDividend(data) {
  const m = data.metrics || {};
  const div = data.dividends || {};
  const currency = data.quote?.currency || "";
  const pays = dividendPays(data);
  const latestYear = div.yearly?.at(-1);
  const lastDividend = div.dividends?.at(-1);

  document.querySelector("#dividendGrid").innerHTML = [
    metricCard("Vyplácí dividendu?", pays ? "ANO" : "NE", pays ? "Dividendová výplata je v datech nalezena." : "Bez nalezené dividendové historie."),
    metricCard("Dividend rate", money(m.dividendRate, currency), "Odhadovaná roční dividenda na akcii."),
    metricCard("Dividendový výnos", percent(m.dividendYield), m.fiveYearAvgDividendYield ? `5letý průměr: ${number(m.fiveYearAvgDividendYield)} %.` : "Aktuální dividendový výnos."),
    metricCard("Historie výplat", div.yearsPaid ? `${div.yearsPaid} let` : "N/A", div.firstPaidYear ? `Od ${div.firstPaidYear}, poslední rok ${div.latestPaidYear}.` : "Historie nebyla dostupná."),
    metricCard("Navyšování", div.increasingYears ? `${div.increasingYears} let` : "N/A", "Počet posledních po sobě jdoucích let bez poklesu roční výplaty."),
    metricCard("Poslední výplata", lastDividend ? money(lastDividend.amount, currency) : "N/A", lastDividend ? plainDate(lastDividend.date) : "Datum není dostupné."),
    metricCard("Výplata za poslední rok", latestYear ? money(latestYear.amount, currency) : "N/A", latestYear ? `Rok ${latestYear.year}.` : "Roční součet není dostupný."),
    metricCard("Payout ratio", percent(m.payoutRatio), "Podíl zisku vyplacený akcionářům.")
  ].join("");
}

function renderSummary(data) {
  const q = data.quote || {};
  const p = data.profile || {};
  document.querySelector("#companyName").textContent = `${q.name || q.symbol} (${q.symbol})`;
  document.querySelector("#companyMeta").textContent = [q.exchange, p.sector, p.industry, p.country]
    .filter(Boolean)
    .join(" | ");
  document.querySelector("#currentPrice").textContent = money(q.price, q.currency);
  document.querySelector("#priceMeta").textContent = q.regularMarketTime
    ? `Aktualizace: ${plainDate(q.regularMarketTime)}`
    : "Aktuální cena z trhu";
  document.querySelector("#introTitle").textContent = q.name || "Představení společnosti";
  document.querySelector("#companyIntro").textContent =
    p.summary ||
    "U této společnosti nebyl v datovém zdroji dostupný slovní popis. Finanční část analýzy lze přesto vyhodnotit z čísel.";

  const website = document.querySelector("#companyWebsite");
  if (p.website) {
    website.href = p.website;
    website.hidden = false;
  } else {
    website.hidden = true;
  }

  summaryBand.hidden = false;
  workspace.hidden = false;
}

function renderFootnote(data) {
  const prices = data.chart?.prices || [];
  const first = prices[0]?.date;
  const last = prices.at(-1)?.date;
  const warnings = data.warnings?.length ? ` Varování zdroje: ${data.warnings.join(" ")}` : "";
  document.querySelector("#chartFootnote").textContent = first
    ? `Graf používá měsíční upravenou zavírací cenu od ${plainDate(first)} do ${plainDate(last)}.${warnings}`
    : `Historie cen není dostupná.${warnings}`;
}

function render(data) {
  state.data = data;
  renderSummary(data);
  renderMetrics(data);
  renderValuation(data);
  renderTechnical(data);
  renderScreening(data);
  renderDividend(data);
  renderSwot(data);
  renderFootnote(data);
  drawChart();
}

async function analyze(symbol) {
  setStatus(`Načítám data pro ${symbol}...`);
  suggestions.hidden = true;

  try {
    const data = await getJson(`/api/analyze?symbol=${encodeURIComponent(symbol)}`);
    render(data);
    setStatus(`Analýza hotová pro ${data.quote?.name || data.symbol}. Data jsou z online finančního zdroje.`, "success");
  } catch (error) {
    setStatus(error.message || "Analýzu se nepodařilo načíst.", "error");
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = input.value.trim();
  if (value) analyze(value);
});

input.addEventListener(
  "input",
  debounce((event) => search(event.target.value), 280)
);

suggestions.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-symbol]");
  if (!button) return;
  input.value = button.dataset.symbol;
  analyze(button.dataset.symbol);
});

document.querySelectorAll(".range-controls button").forEach((button) => {
  button.addEventListener("click", () => {
    state.range = button.dataset.range;
    document.querySelectorAll(".range-controls button").forEach((item) => {
      item.classList.toggle("active", item === button);
    });
    drawChart();
  });
});

window.addEventListener("resize", debounce(drawChart, 120));
analyze(input.value);
