# POC Redesign — No Login, Fast Build (Overrides for MVP)

## A) Scope Changes (Proof‑of‑Concept)
- **No authentication, no users, no roles.** App is single‑tenant demo.
- **Security & auditing excluded** for MVP (local/dev use only).
- **Keep** core pricing workflow: ingest → simple forecast → simple elasticity → myopic price recommendation → export CSV.
- **Defer**: A/B testing, DP optimizer, model registry, GraphQL, SSO, Kubernetes, BI integration.

## B) Minimal Feature Set
1) **Data ingest**: Upload CSVs for voyages, cabin types, inventory, bookings, competitor prices, demand signals (same headers as in sample data).
2) **Forecasts**: Fast, simple method selectable per product grain:
   - Default: **Seasonal naïve** (last‑year/period) or **Damped Exponential Smoothing** (ETS) via `statsmodels` (if we later add it).
   - Optional: Prophet with only daily seasonality + holidays toggle (deferred to v1).
3) **Elasticity (lite)**:
   - Pooled log‑log OLS across products with fixed effects for cabin type and voyage month.
   - Guardrails: clamp elasticity to \([-3.0, -0.2]\).
4) **Price recommendations (greedy)**:
   - **Myopic objective:** maximize **today’s** expected revenue while steering to a target load factor curve by DTS.
   - Discrete price ladder per cabin from a base price table (derived from data quantiles or CSV).
   - Rule‑based constraints: min/max price, step size, competitor gap bound (±x%).
5) **UI pages** (public, no login):
   - **Dashboard:** KPIs + charts sourced from `recs.csv`.
   - **Recommendations:** table (TanStack) with current vs suggested price, expected lift, simple reason codes.
   - **Voyage Detail:** sparkline for OTB vs forecast, simple demand signal chart (optional).
   - **Export:** download `price_recs.csv`.

## C) Simplified Modeling & Algorithms

### C1) Forecasting (pick one default)
- **Damped ETS (recommended default when available)**
  \[ y_t = \ell_{t-1} + \phi b_{t-1} + s_{t-m} + \epsilon_t,\quad 0<\phi<1 \]
  Use automatic AIC selection (`statsmodels.tsa.exponential_smoothing.ETSModel`), horizon = DTS.
- **Seasonal naïve** (fallback for sparse series)
  \( \hat y_{t+h} = y_{t+h-m} \) with seasonal period \(m\) (weekly for DTS buckets).
- **Hierarchy/backoff:** product grain = voyage×cabin; if too few points, back off to region×cabin.
- **Accuracy display:** WAPE only (simple, fast).

### C2) Elasticity (pooled OLS)
- Model: \(\ln Q = \alpha + \beta \ln P + \delta_c + \tau_m + \epsilon\), where \(\delta_c\) = cabin FE, \(\tau_m\) = month FE.
- Estimate with `statsmodels.OLS` on historical (booking‑rate per DTS bucket). Clamp \(\beta\).
- Demand curve for each candidate price: \(\hat Q(p) = \hat Q(p_0) (p/p_0)^{\beta}\).

### C3) Greedy Price Recommendation (myopic)
For each product‑day (voyage×cabin×date with \(d\) days‑to‑sail):
1. Target remaining inventory \(I^*_d = C \times f(d)\) via a simple target curve (e.g., quadratic / piecewise linear). 
2. From forecast \(\hat Q_d\) and elasticity curve, evaluate expected sales for each ladder price \(p \in A\): \(\hat S_d(p) = \min(I_d, \hat Q_d(p))\).
3. Score **myopic revenue**: \(R(p) = p\,\hat S_d(p) - \lambda\,| (I_d - \hat S_d(p)) - I^*_d |\), where \(\lambda\) penalizes deviation from target pickup.
4. Pick argmax; log reason code (binding constraints, large gap to comp price, etc.).

### C4) Outputs
- `price_recs.csv` with: voyage_id, cabin_type_id, date, current_price, rec_price, expected_revenue, expected_sales, reason_codes.

## D) Slimmed Data Model (reuse existing tables; ignore unused)
- **Use:** `dim_ship`, `dim_voyage`, `dim_cabin_type`, `dim_channel`, `fct_inventory`, `fct_bookings`, `fct_comp_prices`.
- **Optional:** `fct_demand_signals`.
- **Skip:** `app_users`, `audit_log`, `exp_*`, `ml_*` for MVP (compute in Python and write `price_recs.csv`).

## E) API & Backend (MVP)
- **No auth**. Minimal endpoints:
  - `POST /upload/:table` → CSV to table (optional for later).
  - `GET /forecast/run` → triggers batch, returns summary (counts, WAPE) — *deferred in code sample*.
  - `GET /recs/run` → runs greedy recommender, writes `/tmp/price_recs.csv`.
  - `GET /recs.csv` → download recommendations.
- Current POC implements the recommender path; forecasting endpoints are future work.

## F) Frontend (Mantine + TanStack Table)
- Single‑page flow: **Dashboard** → **Preview** → **Full Results** → **What‑If**.
- Minimal charts (Recharts), sortable/filterable tables (TanStack).

## G) Delivery Plan (2–3 days build + 2 days polish)
1. **Day 1:** Dockerized Postgres + FastAPI + CSV seed + basic UI wiring.
2. **Day 2:** Implement moving‑average demand & pooled elasticity; greedy recommender; table.
3. **Day 3:** Charts, export CSV, validations.
4. **Polish:** screenshots + README(s); record 2‑min demo.

## H) Risks & Mitigations (POC)
- **Sparse series:** back off to region×cabin; use seasonal naïve.
- **Noisy elasticity:** clamp \(\beta\), smooth by DTS buckets.
- **Overfitting:** no hyper‑tuning; keep models simple and explainable.

## I) Deferred to v1
- Multi‑user/RBAC/SSO; auditing; A/B testing; DP optimizer; model registry; GraphQL; Kubernetes; BI dataset export.
