# Simple Cruise Revenue Management — Recruiter Overview

_Last updated: 2025-09-20_

A single-command, login-free **POC** that loads sample cruise data, generates **price recommendations**, and shows them in a tiny **web dashboard**.

## 60‑Second Demo Script
1. **Start** the stack:
   ```bash
   docker compose up -d --build
   open http://localhost:5173
   ```
2. **Generate recommendations**: click **Run Recommendations** (calls `/recs/run`).
3. **Dashboard**: click the **Dashboard** tab → KPIs (projected revenue, price deltas, % price increases) and simple charts.
4. **Full Results**: open the **Full Results** tab → click **Load Full CSV** to view sortable/filterable table.
5. **What‑If**: open **What‑If** → click **Load/Refresh Data**, adjust ladder multipliers (e.g., 0.9× / 1.0× / 1.1×) and optional global elasticity β, then **Simulate Ladder** to see KPI shifts.
6. **Export**: click **Download CSV** to save the recommendations.

> Everything runs locally. No login. Data are synthetic demo files included in `/data`.

## Screenshots
![Dashboard](./screenshots/dashboard.png)
![Full Results](./screenshots/full_results.png)


## What this shows (at a glance)
- **Greedy price recommender** using quick demand + elasticity approximations.
- **Meaningful KPIs** (projected revenue, price change rates) and **defensible guardrails** (elasticity clamp).
- **What‑If** exploration without re-training or complex pipelines.

## Tech Snapshot
- **DB**: PostgreSQL 16 (CSV seed + materialized view)
- **API**: FastAPI (`/recs/run`, `/recs.csv`)
- **UI**: React + Mantine + TanStack Table + Recharts (Vite)
- **Orchestration**: Docker Compose

## Run / Reset
```bash
docker compose up -d --build
# reset (re-runs init.sql and reloads CSVs)
docker compose down -v && docker compose up -d --build
```

## Notes
- This is a **POC**: no auth, no PII, no production-grade hardening.
- All data are **synthetic**; suitable for demos and code reviews.
