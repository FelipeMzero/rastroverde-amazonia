const { Pool } = require("pg");

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgres://rastroverde:rastroverde@postgres:5432/rastroverde",
});

async function waitForDb(retries = 25, delayMs = 1500) {
  for (let i = 0; i < retries; i++) {
    try {
      await pool.query("SELECT 1");
      return;
    } catch (err) {
      if (i === retries - 1) throw err;
      console.log(`[db] Aguardando PostgreSQL (${i + 1}/${retries})...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

async function initDb() {
  await waitForDb();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS lots (
      id SERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      onchain_id TEXT UNIQUE NOT NULL,
      product_type TEXT NOT NULL,
      product_label TEXT NOT NULL,
      origin_community TEXT NOT NULL,
      origin_lat DOUBLE PRECISION NOT NULL,
      origin_lng DOUBLE PRECISION NOT NULL,
      origin_area_ha DOUBLE PRECISION DEFAULT 2.5,
      origin_polygon JSONB,
      origin_hash TEXT NOT NULL,
      weight_kg DOUBLE PRECISION NOT NULL,
      car_code TEXT,
      gta_number TEXT,
      animal_count INTEGER,
      ear_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
      indirect_suppliers JSONB NOT NULL DEFAULT '[]'::jsonb,
      export_destination TEXT,
      status TEXT NOT NULL DEFAULT 'ativo',
      parent_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
      tx_hash TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS events (
      id SERIAL PRIMARY KEY,
      lot_code TEXT NOT NULL REFERENCES lots(code) ON DELETE CASCADE,
      chain_index INTEGER,
      event_type TEXT NOT NULL,
      epcis_action TEXT NOT NULL DEFAULT 'OBSERVE',
      biz_step TEXT,
      actor_name TEXT NOT NULL,
      author_address TEXT,
      location_name TEXT,
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      payload JSONB NOT NULL,
      payload_hash TEXT NOT NULL,
      tx_hash TEXT,
      tamper_backup JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS hardware_tags (
      id SERIAL PRIMARY KEY,
      tag_uid TEXT UNIQUE NOT NULL,
      hardware_type TEXT NOT NULL,
      secure_element TEXT NOT NULL DEFAULT 'CryptoCell-310 / ATECC608B',
      eth_address TEXT UNIQUE NOT NULL,
      sim_private_key TEXT,
      lot_code TEXT REFERENCES lots(code) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'disponivel',
      battery_mv INTEGER NOT NULL DEFAULT 3000,
      seal_status TEXT NOT NULL DEFAULT 'intacto',
      last_nonce BIGINT NOT NULL DEFAULT 0,
      last_hash TEXT NOT NULL DEFAULT '0x0000000000000000000000000000000000000000000000000000000000000000',
      last_seen_at TIMESTAMPTZ,
      calibration_due DATE,
      tx_hash TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS telemetry_readings (
      id SERIAL PRIMARY KEY,
      tag_uid TEXT NOT NULL REFERENCES hardware_tags(tag_uid) ON DELETE CASCADE,
      lot_code TEXT NOT NULL REFERENCES lots(code) ON DELETE CASCADE,
      event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      nonce BIGINT NOT NULL,
      measured_at TIMESTAMPTZ NOT NULL,
      temperature_c DOUBLE PRECISION,
      humidity_pct DOUBLE PRECISION,
      battery_mv INTEGER,
      seal_intact BOOLEAN NOT NULL DEFAULT TRUE,
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      gateway_id TEXT,
      prev_hash TEXT,
      reading_hash TEXT NOT NULL,
      merkle_root TEXT,
      merkle_proof JSONB,
      signature TEXT NOT NULL,
      validation_status TEXT NOT NULL,
      validation_checks JSONB NOT NULL,
      tx_hash TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS validation_logs (
      id SERIAL PRIMARY KEY,
      tag_uid TEXT,
      lot_code TEXT,
      gateway_id TEXT,
      outcome TEXT NOT NULL,
      reason TEXT NOT NULL,
      checks JSONB NOT NULL,
      raw_payload JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS voyages (
      id SERIAL PRIMARY KEY,
      lot_code TEXT NOT NULL REFERENCES lots(code) ON DELETE CASCADE,
      tag_uid TEXT NOT NULL,
      vessel_name TEXT NOT NULL DEFAULT 'B/M Amazônia Bio I',
      route_name TEXT NOT NULL DEFAULT 'Óbidos → Belém',
      origin_port TEXT NOT NULL DEFAULT 'Óbidos',
      destination_port TEXT NOT NULL DEFAULT 'Belém',
      status TEXT NOT NULL DEFAULT 'em_andamento',
      km_traveled DOUBLE PRECISION NOT NULL DEFAULT 0,
      avg_speed_kmh DOUBLE PRECISION NOT NULL DEFAULT 20.5,
      duration_hours DOUBLE PRECISION NOT NULL DEFAULT 49.5,
      estimated_hours DOUBLE PRECISION NOT NULL DEFAULT 49.5,
      delay_hours DOUBLE PRECISION NOT NULL DEFAULT 0,
      compliance_pct DOUBLE PRECISION NOT NULL DEFAULT 100,
      tx_count INTEGER NOT NULL DEFAULT 0,
      trail_points JSONB NOT NULL DEFAULT '[]'::jsonb,
      alert_pins JSONB NOT NULL DEFAULT '[]'::jsonb,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    );

    -- Migracoes seguras para bancos ja existentes
    ALTER TABLE lots ADD COLUMN IF NOT EXISTS origin_polygon JSONB;
    ALTER TABLE lots ADD COLUMN IF NOT EXISTS car_code TEXT;
    ALTER TABLE lots ADD COLUMN IF NOT EXISTS gta_number TEXT;
    ALTER TABLE lots ADD COLUMN IF NOT EXISTS animal_count INTEGER;
    ALTER TABLE lots ADD COLUMN IF NOT EXISTS ear_tags JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE lots ADD COLUMN IF NOT EXISTS indirect_suppliers JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE lots ADD COLUMN IF NOT EXISTS export_destination TEXT;
    ALTER TABLE telemetry_readings ADD COLUMN IF NOT EXISTS merkle_root TEXT;
    ALTER TABLE telemetry_readings ADD COLUMN IF NOT EXISTS merkle_proof JSONB;
    ALTER TABLE voyages ADD COLUMN IF NOT EXISTS origin_port TEXT NOT NULL DEFAULT 'Óbidos';
    ALTER TABLE voyages ADD COLUMN IF NOT EXISTS destination_port TEXT NOT NULL DEFAULT 'Belém';
    ALTER TABLE voyages ADD COLUMN IF NOT EXISTS avg_speed_kmh DOUBLE PRECISION NOT NULL DEFAULT 20.5;
    ALTER TABLE voyages ADD COLUMN IF NOT EXISTS duration_hours DOUBLE PRECISION NOT NULL DEFAULT 49.5;
    ALTER TABLE voyages ADD COLUMN IF NOT EXISTS estimated_hours DOUBLE PRECISION NOT NULL DEFAULT 49.5;
    ALTER TABLE voyages ADD COLUMN IF NOT EXISTS delay_hours DOUBLE PRECISION NOT NULL DEFAULT 0;
    ALTER TABLE voyages ADD COLUMN IF NOT EXISTS compliance_pct DOUBLE PRECISION NOT NULL DEFAULT 100;

    CREATE INDEX IF NOT EXISTS idx_events_lot_code ON events(lot_code);
    CREATE INDEX IF NOT EXISTS idx_telemetry_lot_code ON telemetry_readings(lot_code);
    CREATE INDEX IF NOT EXISTS idx_telemetry_tag_uid ON telemetry_readings(tag_uid);
    CREATE INDEX IF NOT EXISTS idx_validation_logs_created ON validation_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_voyages_lot_code ON voyages(lot_code);
  `);

  console.log("[db] PostgreSQL pronto e esquema atualizado (EUDR Polygon, Merkle Proofs, Voyages).");
}

module.exports = { pool, initDb };
