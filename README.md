# Odds Sekilas Solana

A read-only Solana dashboard that puts **perpetual funding rates** and **prediction-market odds** on one glanceable page, with per-item alerts.

Built during the **Solana Perps and Prediction Markets hackathon** (December 2026).

## What it does

- **Perps section** — SOL, BTC, ETH and HYPE perpetuals from Pacifica (Solana): mark price plus the hourly funding rate, colour-coded so you can see at a glance whether longs or shorts are paying.
- **Prediction section** — market-implied probabilities with a probability bar, sourced from Velocity prediction markets on Solana when available, with Polymarket as a clearly labelled secondary source when the Velocity prediction feed is unavailable.
- **Per-item alerts** — set a threshold on any card (funding %/h or probability %). Alerts are stored in your browser and re-arm automatically after the value falls back below the threshold.
- **Honest data labelling** — every card is marked `LIVE` only when its value just came from a public API. If an API is unreachable, the card shows `FALLBACK` sample data instead of pretending to be live.

## Read-only by design

Odds Sekilas never connects a wallet, never asks for a signature, and never moves funds. It only reads public market data over HTTPS. There is no backend and no account — it is a static page.

## Run it

Open `index.html` in any browser, or serve the folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

No build step, no dependencies, no API keys.

## Data sources

- Pacifica API — `https://api.pacifica.fi/api/v1/info/prices` (Velocity's Data API sends no CORS header for third-party origins, so a static page cannot read it in the browser; Velocity prediction markets are still tried first for the prediction section)
- Polymarket Gamma API — `https://gamma-api.polymarket.com/markets`

## Files

- `index.html` — page structure
- `styles.css` — styling (dark, phone-friendly)
- `app.js` — data fetching, rendering, alerts

## Disclaimer

Market data is shown for information only and may be delayed or unavailable. This is not financial advice, and nothing here is an offer to trade.
