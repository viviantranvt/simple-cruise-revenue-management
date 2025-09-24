import os
from datetime import date, timedelta
import numpy as np
import pandas as pd
import psycopg2
from fastapi import FastAPI, Query
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware

DB_URL = os.getenv("DATABASE_URL", "postgresql://cruise_user:cruise_pass@postgres:5432/cruisedb")

app = FastAPI(title="Simple Cruise RM API (POC)", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def get_conn():
    return psycopg2.connect(DB_URL)

def fetch_df(sql: str, params=None) -> pd.DataFrame:
    with get_conn() as conn:
        return pd.read_sql(sql, conn, params=params)

@app.get("/health")
def health():
    return {"status": "ok"}

@app.get("/recs/run")
def run_recommendations(run_date: str | None = Query(None, description="YYYY-MM-DD; defaults to today")):
    today = date.fromisoformat(run_date) if run_date else date.today()

    inv_sql = """
      SELECT i.voyage_id, i.cabin_type_id, i.date, i.available
      FROM fct_inventory i
      WHERE i.date = %(d)s
    """
    inv = fetch_df(inv_sql, {"d": today})
    if inv.empty:
        return JSONResponse({"message": f"No inventory rows for date {today}."}, status_code=404)

    bookings_sql = """
      SELECT voyage_id, cabin_type_id, booked_date::date AS day, travel_date,
             AVG(net_price) AS avg_price, SUM(pax) AS pax
      FROM fct_bookings
      WHERE booked_date BETWEEN %(d0)s AND %(d1)s
      GROUP BY voyage_id, cabin_type_id, day, travel_date
    """
    d1 = today - timedelta(days=1)
    d0 = today - timedelta(days=60)
    bkg = fetch_df(bookings_sql, {"d0": d0, "d1": d1})
    if bkg.empty:
        df = inv.copy()
        df["current_price"] = np.nan
        df["rec_price"] = np.nan
        df["expected_sales"] = 0.0
        df["expected_revenue"] = 0.0
        df["reason_codes"] = "no_bookings_history"
        return df.to_dict(orient="records")

    price_hist = (bkg.groupby(["voyage_id","cabin_type_id"])["avg_price"]
                    .median().rename("p0").reset_index())
    demand_daily = (bkg.groupby(["voyage_id","cabin_type_id","day"])
                       .size().rename("q").reset_index())
    day_price = (bkg.groupby(["voyage_id","cabin_type_id","day"])["avg_price"]
                    .mean().rename("p").reset_index())
    dp = demand_daily.merge(day_price, on=["voyage_id","cabin_type_id","day"], how="left")

    def moving_avg_forecast(df_prod: pd.DataFrame) -> float:
        df_prod = df_prod.sort_values("day")
        last7 = df_prod.tail(7)["q"]
        if last7.empty:
            return 0.0
        return float(last7.mean())

    def estimate_beta(df_prod: pd.DataFrame) -> float:
        df_prod = df_prod.dropna(subset=["p","q"]).copy()
        df_prod = df_prod[df_prod["p"] > 0]
        df_prod = df_prod[df_prod["q"] > 0]
        if len(df_prod) < 6:
            return -1.0
        x = np.log(df_prod["p"].values)
        y = np.log(df_prod["q"].values)
        A = np.vstack([x, np.ones_like(x)]).T
        try:
            beta, alpha = np.linalg.lstsq(A, y, rcond=None)[0]
            beta = float(beta)
        except Exception:
            beta = -1.0
        return float(np.clip(beta, -3.0, -0.2))

    merged = inv.merge(price_hist, on=["voyage_id","cabin_type_id"], how="left")

    Qhat = {}
    Betas = {}
    for (v,c), grp in demand_daily.groupby(["voyage_id","cabin_type_id"]):
        Qhat[(v,c)] = moving_avg_forecast(grp)
    for (v,c), grp in dp.groupby(["voyage_id","cabin_type_id"]):
        Betas[(v,c)] = estimate_beta(grp)

    def get_Qhat(v,c): return float(Qhat.get((v,c), 0.0))
    def get_beta(v,c): return float(Betas.get((v,c), -1.0))

    rec_rows = []
    for row in merged.itertuples(index=False):
        v, c, d_date, avail, p0 = row.voyage_id, row.cabin_type_id, row.date, row.available, row.p0
        qhat = max(get_Qhat(v,c), 0.0)
        beta = get_beta(v,c)
        if pd.isna(p0) or p0 <= 0:
            p0 = 500.0
        ladder = [0.75*p0, 1.0*p0, 1.25*p0]
        best = None
        for p in ladder:
            q_p = qhat * (p / p0) ** beta
            s = min(avail, max(q_p, 0.0))
            rev = p * s
            if (best is None) or (rev > best["expected_revenue"]):
                best = {"rec_price": round(float(p), 2),
                        "expected_sales": float(s),
                        "expected_revenue": float(rev)}
        reason = []
        if qhat == 0.0:
            reason.append("low_history")
        reason.append(f"beta={beta:.2f}")
        rec_rows.append({
            "voyage_id": int(v),
            "cabin_type_id": int(c),
            "date": str(d_date),
            "available": int(avail),
            "current_price": round(float(p0),2),
            "rec_price": best["rec_price"],
            "expected_sales": round(best["expected_sales"], 3),
            "expected_revenue": round(best["expected_revenue"], 2),
            "reason_codes": ",".join(reason)
        })

    df_recs = pd.DataFrame(rec_rows)
    csv_path = "/tmp/price_recs.csv"
    df_recs.to_csv(csv_path, index=False)
    return {"rows": len(rec_rows), "csv": "/recs.csv", "sample": df_recs.head(10).to_dict(orient="records")}

@app.get("/recs.csv")
def download_recs_csv():
    csv_path = "/tmp/price_recs.csv"
    if not os.path.exists(csv_path):
        return JSONResponse({"message": "No recs.csv generated yet. Call /recs/run first."}, status_code=404)
    def iterfile():
        with open(csv_path, "rb") as f:
            yield from f
    headers = {"Content-Disposition": 'attachment; filename="price_recs.csv"'}
    return StreamingResponse(iterfile(), media_type="text/csv", headers=headers)
