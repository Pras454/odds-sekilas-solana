"use strict";
/*
 * Odds Sekilas Solana — read-only dashboard.
 * Sources (public, no keys, no wallet):
 *  - Velocity data API (Solana perps): https://data.velocity.exchange/stats/markets
 *  - Polymarket Gamma API (prediction odds): https://gamma-api.polymarket.com
 * Every value is labelled LIVE only when it just came from an API response.
 * If an API is unreachable, a clearly labelled FALLBACK sample is shown instead.
 */

const PERP_SYMBOLS = ["SOL-PERP", "BTC-PERP", "ETH-PERP", "HYPE-PERP"];

// Sample data used ONLY when an API cannot be reached. Always labelled FALLBACK.
const FALLBACK_PERPS = [
  { symbol: "SOL-PERP", price: 0, fundingHourlyPct: 0.0012 },
  { symbol: "BTC-PERP", price: 0, fundingHourlyPct: -0.0008 },
  { symbol: "ETH-PERP", price: 0, fundingHourlyPct: 0.0005 },
  { symbol: "HYPE-PERP", price: 0, fundingHourlyPct: 0.0021 },
];
const FALLBACK_PREDICTIONS = [
  { question: "Sample market (API unreachable)", outcome: "Yes", probability: 0.5, volume: 0 },
];

const state = {
  perps: [],
  predictions: [],
  alerts: loadAlerts(),
  timer: null,
};

function loadAlerts() {
  try { return JSON.parse(localStorage.getItem("odds-sekilas-alerts") || "[]"); }
  catch { return []; }
}
function saveAlerts() {
  localStorage.setItem("odds-sekilas-alerts", JSON.stringify(state.alerts));
}

async function fetchJSON(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: "application/json" } });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

/* ---------- Velocity perps (Solana) ---------- */
async function fetchVelocityPerps() {
  // Velocity's public Data API returns per-market stats including oracle/mark
  // prices and funding. Verified live 2026-12-03: { success, markets: [...] }
  // with fundingRate as { long, short } hourly fractions (e.g. "0.000092").
  const data = await fetchJSON("https://data.velocity.exchange/stats/markets");
  const rows = Array.isArray(data) ? data : (data.markets || data.data || []);
  const out = [];
  for (const r of rows) {
    const symbol = r.symbol || r.name || r.marketName || "";
    if (!PERP_SYMBOLS.includes(symbol)) continue;
    if (r.marketType && r.marketType !== "perp") continue;
    if (r.status && r.status !== "active") continue;
    const price = num(r.markPrice ?? r.oraclePrice ?? r.price ?? r.lastPrice);
    const fr = r.fundingRate;
    let funding = num((fr && typeof fr === "object" ? fr.long : fr) ?? r.funding ?? r.hourlyFundingRate);
    if (price === null || price <= 0 || funding === null) continue;
    if (Math.abs(funding) > 1) funding = funding / 1e9; // scaled integer form
    out.push({ symbol, price, fundingHourlyPct: funding * 100 });
  }
  if (!out.length) throw new Error("no readable perp markets");
  // Keep a stable order.
  out.sort((a, b) => PERP_SYMBOLS.indexOf(a.symbol) - PERP_SYMBOLS.indexOf(b.symbol));
  return out;
}

function num(v) {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
}

/* ---------- Prediction markets ---------- */
async function fetchVelocityPredictions() {
  const data = await fetchJSON("https://data.velocity.exchange/stats/markets");
  const rows = Array.isArray(data) ? data : (data.markets || data.data || []);
  const out = [];
  for (const r of rows) {
    const symbol = r.symbol || r.name || "";
    const isPrediction = /-BET$/.test(symbol) || r.marketType === "prediction" || r.isPrediction === true;
    if (!isPrediction) continue;
    const p = num(r.markPrice ?? r.oraclePrice ?? r.price);
    if (p === null || p < 0 || p > 1) continue;
    out.push({
      question: prettyBetName(symbol),
      outcome: "Yes",
      probability: p,
      volume: num(r.quoteVolume ?? r.volume24h ?? r.volume) ?? 0,
    });
  }
  if (!out.length) throw new Error("no velocity prediction markets");
  return out.slice(0, 8);
}

function prettyBetName(symbol) {
  return symbol.replace(/-BET$/, "").replace(/-/g, " ");
}

async function fetchPolymarket() {
  const url = "https://gamma-api.polymarket.com/markets?active=true&closed=false&limit=8&order=volume24hr&ascending=false";
  const rows = await fetchJSON(url);
  const out = [];
  for (const r of rows) {
    let prices = r.outcomePrices;
    if (typeof prices === "string") { try { prices = JSON.parse(prices); } catch { prices = null; } }
    let outcomes = r.outcomes;
    if (typeof outcomes === "string") { try { outcomes = JSON.parse(outcomes); } catch { outcomes = null; } }
    if (!Array.isArray(prices) || !prices.length) continue;
    const p = num(prices[0]);
    if (p === null) continue;
    out.push({
      question: r.question || "Prediction market",
      outcome: (Array.isArray(outcomes) && outcomes[0]) || "Yes",
      probability: p,
      volume: num(r.volume24hr ?? r.volume) ?? 0,
    });
  }
  if (!out.length) throw new Error("no polymarket rows");
  return out;
}

/* ---------- Rendering ---------- */
const $ = (id) => document.getElementById(id);

function fmtPrice(p) {
  if (!p) return "—";
  return "$" + p.toLocaleString("en-US", { maximumFractionDigits: p < 10 ? 4 : 2 });
}
function fmtFunding(pct) {
  const sign = pct > 0 ? "+" : "";
  return sign + pct.toFixed(4) + "%/h";
}

function makeCard(title, live, mainHTML, subText, onAlert) {
  const tpl = $("card-template").content.cloneNode(true);
  tpl.querySelector(".card-title").textContent = title;
  const badge = tpl.querySelector(".src");
  badge.textContent = live ? "LIVE" : "FALLBACK";
  badge.classList.add(live ? "live" : "fallback");
  tpl.querySelector(".card-main").innerHTML = mainHTML;
  tpl.querySelector(".card-sub").textContent = subText;
  tpl.querySelector(".set-alert").addEventListener("click", onAlert);
  return tpl;
}

function renderPerps(live) {
  const wrap = $("perps");
  wrap.innerHTML = "";
  for (const m of state.perps) {
    const cls = m.fundingHourlyPct >= 0 ? "pos" : "neg";
    const card = makeCard(
      m.symbol, live,
      `${fmtPrice(m.price)} <span class="${cls}" style="font-size:15px">${fmtFunding(m.fundingHourlyPct)}</span>`,
      live ? "Velocity funding (longs pay shorts when positive)" : "sample values — Velocity API unreachable",
      () => promptAlert("perp", m.symbol, "funding %/h", m.fundingHourlyPct)
    );
    wrap.appendChild(card);
  }
}

function renderPredictions(live, sourceLabel) {
  const wrap = $("predictions");
  wrap.innerHTML = "";
  for (const m of state.predictions) {
    const pct = Math.round(m.probability * 1000) / 10;
    const card = makeCard(
      m.question, live,
      `${pct}% <span style="font-size:15px">“${escapeHTML(m.outcome)}”</span>`,
      live ? `${sourceLabel} · 24h volume $${Math.round(m.volume).toLocaleString("en-US")}` : "sample value — APIs unreachable",
      () => promptAlert("prediction", m.question, "probability %", pct)
    );
    const bar = document.createElement("div");
    bar.className = "prob-bar";
    bar.innerHTML = `<div style="width:${pct}%"></div>`;
    card.querySelector(".card").appendChild(bar);
    wrap.appendChild(card);
  }
}

function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---------- Alerts ---------- */
function promptAlert(kind, label, unit, current) {
  const raw = window.prompt(
    `Alert me when ${label} (${unit}) is at or above…\nCurrent: ${current}`,
    String(current)
  );
  if (raw === null) return;
  const threshold = parseFloat(raw);
  if (!Number.isFinite(threshold)) { window.alert("Please enter a number."); return; }
  state.alerts.push({ id: Date.now(), kind, label, unit, threshold, triggered: false });
  saveAlerts();
  renderAlerts();
}

function checkAlerts() {
  const fired = [];
  for (const a of state.alerts) {
    let current = null;
    if (a.kind === "perp") {
      const m = state.perps.find((x) => x.symbol === a.label);
      if (m) current = m.fundingHourlyPct;
    } else {
      const m = state.predictions.find((x) => x.question === a.label);
      if (m) current = Math.round(m.probability * 1000) / 10;
    }
    if (current === null) continue;
    a.current = current;
    if (!a.triggered && current >= a.threshold) {
      a.triggered = true;
      fired.push(a);
    }
    if (a.triggered && current < a.threshold) a.triggered = false; // re-arm
  }
  saveAlerts();
  renderAlerts();
  const banner = $("alert-banner");
  if (fired.length) {
    banner.hidden = false;
    banner.textContent = "Alert: " + fired.map((a) => `${a.label} is ${a.current} (${a.unit}), at/above your ${a.threshold}`).join("; ");
  } else if (!state.alerts.some((a) => a.triggered)) {
    banner.hidden = true;
  }
}

function renderAlerts() {
  const wrap = $("alerts");
  if (!state.alerts.length) {
    wrap.innerHTML = '<p class="muted">No alerts yet. Use “Set alert” on any card.</p>';
    return;
  }
  wrap.innerHTML = "";
  for (const a of state.alerts) {
    const row = document.createElement("div");
    row.className = "alert-row" + (a.triggered ? " triggered" : "");
    const left = document.createElement("span");
    left.textContent = `${a.label} ≥ ${a.threshold} (${a.unit})` +
      (a.current !== undefined ? ` — now ${a.current}` : "") +
      (a.triggered ? " — TRIGGERED" : "");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Remove";
    btn.addEventListener("click", () => {
      state.alerts = state.alerts.filter((x) => x.id !== a.id);
      saveAlerts(); renderAlerts();
    });
    row.append(left, btn);
    wrap.appendChild(row);
  }
}

/* ---------- Refresh cycle ---------- */
async function refresh() {
  const badge = $("conn-badge");
  badge.textContent = "updating…";
  badge.className = "badge neutral";
  let liveCount = 0;

  try {
    state.perps = await fetchVelocityPerps();
    renderPerps(true);
    liveCount++;
  } catch {
    state.perps = FALLBACK_PERPS;
    renderPerps(false);
  }

  try {
    state.predictions = await fetchVelocityPredictions();
    renderPredictions(true, "Velocity prediction markets (Solana)");
    liveCount++;
  } catch {
    try {
      state.predictions = await fetchPolymarket();
      renderPredictions(true, "Polymarket (shown while Velocity prediction feed is unavailable)");
      liveCount++;
    } catch {
      state.predictions = FALLBACK_PREDICTIONS;
      renderPredictions(false, "");
    }
  }

  badge.textContent = liveCount === 2 ? "LIVE DATA" : liveCount === 1 ? "PARTIAL LIVE" : "OFFLINE — FALLBACK";
  badge.className = "badge " + (liveCount ? "live" : "fallback");
  $("updated").textContent = "updated " + new Date().toLocaleTimeString("en-GB");
  checkAlerts();
}

function setAutoRefresh() {
  if (state.timer) clearInterval(state.timer);
  const secs = parseInt($("interval").value, 10);
  if (secs > 0) state.timer = setInterval(refresh, secs * 1000);
}

$("refresh").addEventListener("click", refresh);
$("interval").addEventListener("change", setAutoRefresh);
renderAlerts();
refresh();
setAutoRefresh();
