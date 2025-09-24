# simple-cruise-revenue-management-app

A **proof‑of‑concept (POC)** cruise revenue‑management stack that loads sample data into PostgreSQL, generates **price recommendations** via a tiny **FastAPI** microservice, and visualizes results with a **React (Vite) web UI**.

> **POC scope:** Single‑tenant demo, **no login**, **no security/auditing**, designed for quick iteration. See the simplified POC spec: `./simplified-cruise-revenue-management-app.md`.

_Last updated: 2025-09-20_

---

## ✨ Features (POC)
- **One‑command setup** with Docker Compose (Postgres + API + Web).
- **Sample datasets** (voyages, cabins, inventory, bookings, competitor prices, demand signals).
- **Greedy recommender** (myopic, fast): moving‑average demand + pooled log‑log elasticity → price ladder choice.
- **Downloadable output**: `recs.csv` with recommended prices and expected revenue.
- **Web UI** (Mantine + TanStack Table + Recharts):
  - **Dashboard**: KPIs and charts from `recs.csv`.
  - **Preview**: first 10 rows from `/recs/run`.
  - **Full Results**: loads full CSV with sorting and filtering.
  - **What‑If**: sliders to simulate ladder multipliers and optional global elasticity override.

---

## 🧱 Architecture
```
docker-compose
├─ postgres (16-alpine)  # stores all tables, loads CSV on first boot
├─ api (FastAPI)         # /recs/run builds recs.csv from DB; /recs.csv downloads
└─ web (Vite + React)    # UI: dashboard, tables, what-if simulator
```

### Services
- **Postgres**  
  - Initializes from `db/init.sql`, bulk‑loads CSVs from `./data`.  
  - Creates `mv_product_day` for quick BI exploration.

- **API** (`services/api`)  
  - `GET /health` – liveness check.  
  - `GET /recs/run?run_date=YYYY-MM-DD` – generates recommendations for the given date (default: today), returns JSON summary + 10‑row preview.  
  - `GET /recs.csv` – latest recommendations CSV.

- **Web** (`services/web`)  
  - React 18 + Mantine + TanStack Table + Recharts (served with Vite Preview).  
  - Calls the API (base URL via `VITE_API_BASE`, set in docker‑compose).

---

## 🚀 Quickstart
```bash
docker compose up -d --build
open http://localhost:5173           # web UI
curl http://localhost:8000/health    # API health
```

### Typical flow
1. **Generate recommendations**: in the UI, click **Run Recommendations** (or `GET /recs/run`).  
2. **Explore** in **Dashboard** / **Full Results**.  
3. **Download CSV** via **Download CSV** button (or `GET /recs.csv`).  
4. **Experiment** in **What‑If**: adjust ladder multipliers and optional global β; compare simulated KPIs.

> If Postgres starts before CSVs are available or you want a clean reload, see **Resetting** below.

---

## 🗂️ Data model (subset used for POC)
Tables created in `db/init.sql` and populated from `./data/*.csv`:
- `dim_ship`, `dim_voyage`, `dim_cabin_type`, `dim_channel`, `dim_competitor`
- `fct_inventory` (daily available by voyage×cabin×date)
- `fct_bookings` (event‑level bookings with price and pax)
- `fct_comp_prices` (daily competitor quotes)
- `fct_demand_signals` (optional UI charting)

Materialized view:
- `mv_product_day` – per‑product daily snapshot (joins inventory, signals, comp prices, and bookings stats).

---

## 🧮 Modeling (simplified)
- **Demand proxy**: 7‑day moving average of recent daily bookings per (voyage, cabin).  
- **Elasticity β**: log‑log slope between daily price and quantity if ≥6 observations; else fallback β = −1.0; clamp to [−3.0, −0.2].  
- **Price ladder**: `[0.75×p₀, 1.00×p₀, 1.25×p₀]`, where `p₀` is historical median price.  
- **Objective**: choose price with highest **p·min(available, Q̂·(p/p₀)^β)**.  
- **What‑If** (client‑side): reuse the above with adjustable ladder multipliers and optional global β override.

> This is intentionally simple for fast iteration. The DP optimizer and experimentation framework are deferred to future versions.

---

## 🖥️ Web UI tabs
- **Dashboard**
  - KPIs: sum projected revenue, average price change, % price increases, median expected sales.
  - Charts: top voyages by expected revenue, revenue by cabin type, revenue by date.
  - Click **Load/Refresh Data** to read the latest `recs.csv`.
- **What‑If**
  - Sliders for low/mid/high ladder multipliers (0.5×–1.5× of base `current_price`), optional global β override.
  - Click **Simulate Ladder** → computes simulated prices/sales/revenue and KPIs client‑side.
- **Preview** – 10‑row sample from `/recs/run` JSON.
- **Full Results** – loads `/recs.csv`, supports global text filter and header‑click sorting.

---

## 🔧 Configuration
- `docker-compose.yml`  
  - `postgres` – exposes 5432.  
  - `api` – exposes 8000; `DATABASE_URL` points to Postgres.  
  - `web` – exposes 5173; `VITE_API_BASE` points to API.
- To change API base for the web UI, edit:
  ```yaml
  web:
    environment:
      - VITE_API_BASE=http://localhost:8000
  ```

---

## 🧪 Smoke tests
```bash
# count voyages
psql "postgresql://cruise_user:cruise_pass@localhost:5432/cruisedb" -c "SELECT COUNT(*) FROM dim_voyage;"

# preview mv_product_day
psql "postgresql://cruise_user:cruise_pass@localhost:5432/cruisedb" -c "SELECT * FROM mv_product_day LIMIT 5;"
```

---

## 🔁 Resetting (re-run init.sql and reload CSVs)
The init script runs **once** for a fresh data volume. To reset:
```bash
docker compose down -v
docker compose up -d --build
```

---

## 🧭 Roadmap (post‑POC)
- CSV upload from UI, incremental loads.
- Per‑voyage drilldowns and scenario saving.
- Better forecasts (ETS/Prophet) and per‑product elasticities.
- A/B testing framework and guardrails.
- Multi‑user auth (Azure AD B2B), auditing, RBAC.
- DP optimizer and multi‑product capacity coupling.
- GraphQL API and Kubernetes orchestration.
- Power BI dataset export.

---

## ⚠️ Notes & limitations
- **For demo only** — no login, no encryption beyond Docker network, no PII handling.
- Demand/elasticity estimates are rough; use for **illustration**, not production pricing.
- The **What‑If** tab approximates \hat Q from the original recommendation; good for direction, not exact outcomes.

---

## 🛠️ Troubleshooting
- **API 404 on `/recs.csv`**: run **Run Recommendations** or call `/recs/run` first.
- **CSV didn’t load**: ensure files exist in `./data` and match names referenced in `db/init.sql`.
- **Init didn’t re-run**: try `docker compose down -v` to clear the volume, then start again.
- **CORS errors**: the API enables CORS for local dev; ensure UI is at `http://localhost:5173` and API at `http://localhost:8000`.

---

## 📄 Files of interest
- `db/init.sql` – schema, indexes, CSV load, materialized view.
- `services/api/main.py` – recommendation logic and endpoints.
- `services/web/src/App.jsx` – UI tabs, dashboard, full table, and What‑If simulator.
- `simplified-cruise-revenue-management-app.md` – POC redesign spec.
