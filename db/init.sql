SET client_min_messages = WARNING;
CREATE SCHEMA IF NOT EXISTS public;

-- Dimensions
CREATE TABLE IF NOT EXISTS dim_ship (
  ship_id       INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  class         TEXT,
  capacity      INTEGER
);

CREATE TABLE IF NOT EXISTS dim_port (
  port_id       INTEGER PRIMARY KEY,
  code          TEXT NOT NULL,
  name          TEXT NOT NULL,
  country       TEXT,
  lat           DOUBLE PRECISION,
  lon           DOUBLE PRECISION
);

CREATE TABLE IF NOT EXISTS dim_cabin_type (
  cabin_type_id INTEGER PRIMARY KEY,
  code          TEXT NOT NULL,
  description   TEXT,
  max_occupancy INTEGER
);

CREATE TABLE IF NOT EXISTS dim_channel (
  channel_id    INTEGER PRIMARY KEY,
  code          TEXT NOT NULL,
  name          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dim_competitor (
  competitor_id INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  notes         TEXT
);

CREATE TABLE IF NOT EXISTS dim_voyage (
  voyage_id       INTEGER PRIMARY KEY,
  ship_id         INTEGER NOT NULL REFERENCES dim_ship(ship_id),
  sail_date       DATE NOT NULL,
  itinerary_code  TEXT,
  nights          INTEGER,
  origin_port     INTEGER REFERENCES dim_port(port_id),
  region          TEXT
);

-- Facts
CREATE TABLE IF NOT EXISTS fct_inventory (
  voyage_id      INTEGER NOT NULL REFERENCES dim_voyage(voyage_id),
  cabin_type_id  INTEGER NOT NULL REFERENCES dim_cabin_type(cabin_type_id),
  "date"         DATE NOT NULL,
  available      INTEGER NOT NULL,
  held           INTEGER DEFAULT 0,
  released_at    TIMESTAMP NULL,
  PRIMARY KEY (voyage_id, cabin_type_id, "date")
);

CREATE TABLE IF NOT EXISTS fct_bookings (
  booking_id     BIGINT PRIMARY KEY,
  voyage_id      INTEGER NOT NULL REFERENCES dim_voyage(voyage_id),
  cabin_type_id  INTEGER NOT NULL REFERENCES dim_cabin_type(cabin_type_id),
  channel_id     INTEGER NOT NULL REFERENCES dim_channel(channel_id),
  booked_date    DATE NOT NULL,
  travel_date    DATE NOT NULL,
  pax            INTEGER,
  net_price      NUMERIC(10,2),
  promo_code     TEXT
);

CREATE TABLE IF NOT EXISTS fct_comp_prices (
  competitor_id  INTEGER NOT NULL REFERENCES dim_competitor(competitor_id),
  voyage_id      INTEGER NOT NULL REFERENCES dim_voyage(voyage_id),
  cabin_type_id  INTEGER NOT NULL REFERENCES dim_cabin_type(cabin_type_id),
  "date"         DATE NOT NULL,
  listed_price   NUMERIC(10,2),
  collected_at   TIMESTAMP,
  PRIMARY KEY (competitor_id, voyage_id, cabin_type_id, "date")
);

CREATE TABLE IF NOT EXISTS fct_demand_signals (
  voyage_id      INTEGER NOT NULL REFERENCES dim_voyage(voyage_id),
  cabin_type_id  INTEGER NOT NULL REFERENCES dim_cabin_type(cabin_type_id),
  "date"         DATE NOT NULL,
  site_visits    INTEGER,
  searches       INTEGER,
  impressions    INTEGER,
  spend          NUMERIC(10,2),
  PRIMARY KEY (voyage_id, cabin_type_id, "date")
);

-- Indexes
CREATE INDEX IF NOT EXISTS ix_voyage_sail_date ON dim_voyage (sail_date);
CREATE INDEX IF NOT EXISTS ix_bookings_voyage ON fct_bookings (voyage_id);
CREATE INDEX IF NOT EXISTS ix_bookings_dates ON fct_bookings (travel_date, booked_date);
CREATE INDEX IF NOT EXISTS ix_inventory_voyage_date ON fct_inventory (voyage_id, "date");
CREATE INDEX IF NOT EXISTS ix_signals_voyage_date ON fct_demand_signals (voyage_id, "date");
CREATE INDEX IF NOT EXISTS ix_comp_prices_voyage_date ON fct_comp_prices (voyage_id, "date");

-- Bulk load CSVs
\copy dim_ship           FROM '/docker-entrypoint-initdb.d/data/dim_ship.csv'           CSV HEADER
\copy dim_port           FROM '/docker-entrypoint-initdb.d/data/dim_port.csv'           CSV HEADER
\copy dim_cabin_type     FROM '/docker-entrypoint-initdb.d/data/dim_cabin_type.csv'     CSV HEADER
\copy dim_channel        FROM '/docker-entrypoint-initdb.d/data/dim_channel.csv'        CSV HEADER
\copy dim_competitor     FROM '/docker-entrypoint-initdb.d/data/dim_competitor.csv'     CSV HEADER
\copy dim_voyage         FROM '/docker-entrypoint-initdb.d/data/dim_voyage.csv'         CSV HEADER

\copy fct_inventory      FROM '/docker-entrypoint-initdb.d/data/fct_inventory.csv'      CSV HEADER
\copy fct_bookings       FROM '/docker-entrypoint-initdb.d/data/fct_bookings.csv'       CSV HEADER
\copy fct_comp_prices    FROM '/docker-entrypoint-initdb.d/data/fct_comp_prices.csv'    CSV HEADER
\copy fct_demand_signals FROM '/docker-entrypoint-initdb.d/data/fct_demand_signals.csv' CSV HEADER

-- Materialized view
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_product_day AS
SELECT
  v.voyage_id,
  v.sail_date,
  v.nights,
  v.region,
  i.cabin_type_id,
  i."date",
  i.available,
  ds.site_visits,
  ds.searches,
  ds.impressions,
  ds.spend,
  cp_avg.avg_listed_price,
  b.avg_paid_price,
  b.pax_booked
FROM fct_inventory i
JOIN dim_voyage v ON v.voyage_id = i.voyage_id
LEFT JOIN fct_demand_signals ds
  ON ds.voyage_id = i.voyage_id AND ds.cabin_type_id = i.cabin_type_id AND ds."date" = i."date"
LEFT JOIN (
  SELECT voyage_id, cabin_type_id, "date",
         AVG(listed_price) AS avg_listed_price
  FROM fct_comp_prices
  GROUP BY 1,2,3
) cp_avg
  ON cp_avg.voyage_id = i.voyage_id AND cp_avg.cabin_type_id = i.cabin_type_id AND cp_avg."date" = i."date"
LEFT JOIN (
  SELECT voyage_id, cabin_type_id, travel_date AS "date",
         AVG(net_price) AS avg_paid_price,
         SUM(pax)      AS pax_booked
  FROM fct_bookings
  GROUP BY 1,2,3
) b
  ON b.voyage_id = i.voyage_id AND b.cabin_type_id = i.cabin_type_id AND b."date" = i."date";

REFRESH MATERIALIZED VIEW mv_product_day;
