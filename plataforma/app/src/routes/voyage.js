const express = require("express");
const { pool } = require("../db");
const {
  getContract,
  hashObject,
  toBytes32Label,
  signReadingAsTag,
} = require("../blockchain");
const { processSignedPacket, processMerkleBatch } = require("./hardware");

const router = express.Router();

const OBIDOS_BELEM_WAYPOINTS = [
  { lat: -1.9185, lng: -55.5180, port: "Óbidos", kind: "port", connectivity: "4g_porto", desc: "Porto de Óbidos (Garganta do Amazonas) — Embarque da carga", km: 0 },
  { lat: -1.9950, lng: -55.3400, kind: "river", connectivity: "offgrid_rio", desc: "Calha do Rio Amazonas (Trecho Óbidos–Alenquer)" },
  { lat: -2.0750, lng: -55.1800, kind: "river", connectivity: "offgrid_rio", desc: "Rio Amazonas — Próximo a Curuá" },
  { lat: -2.1750, lng: -55.0200, kind: "river", connectivity: "offgrid_rio", desc: "Rio Amazonas — Várzea do Baixo Amazonas" },
  { lat: -2.2950, lng: -54.8800, kind: "river", connectivity: "offgrid_rio", desc: "Aproximação da Foz do Tapajós" },
  { lat: -2.3950, lng: -54.7750, kind: "river", connectivity: "lora_porto", desc: "Cobertura LoRa AU915 — Porto de Santarém" },
  { lat: -2.4160, lng: -54.7060, port: "Santarém", kind: "port", connectivity: "4g_porto", desc: "Porto de Santarém — Encontro das Águas (Tapajós/Amazonas)", km: 118 },
  { lat: -2.3500, lng: -54.5200, kind: "river", connectivity: "offgrid_rio", desc: "Rio Amazonas — Canal de Santarém" },
  { lat: -2.2200, lng: -54.3400, kind: "river", connectivity: "offgrid_rio", desc: "Rio Amazonas — Ilha do Tapará" },
  { lat: -2.0900, lng: -54.1700, kind: "river", connectivity: "offgrid_rio", desc: "Aproximação de Monte Alegre" },
  { lat: -2.0250, lng: -54.0600, port: "Monte Alegre", kind: "port", connectivity: "4g_porto", desc: "Porto Fluvial de Monte Alegre", km: 225 },
  { lat: -1.9450, lng: -53.8500, kind: "river", connectivity: "offgrid_rio", desc: "Rio Amazonas — Trecho Monte Alegre–Prainha" },
  { lat: -1.8600, lng: -53.6600, kind: "river", connectivity: "offgrid_rio", desc: "Rio Amazonas — Paraná de Prainha" },
  { lat: -1.8120, lng: -53.4800, port: "Prainha", kind: "port", connectivity: "lora_porto", desc: "Prainha — Escala ribeirinha e gateway comunitário", km: 315 },
  { lat: -1.7300, lng: -53.2600, kind: "river", connectivity: "offgrid_rio", desc: "Calha Principal do Rio Amazonas" },
  { lat: -1.6600, lng: -53.0400, kind: "river", connectivity: "offgrid_rio", desc: "Rio Amazonas — Trecho isolado sem sinal celular" },
  { lat: -1.5900, lng: -52.8100, kind: "river", connectivity: "offgrid_rio", desc: "Aproximação de Almeirim" },
  { lat: -1.5350, lng: -52.5810, port: "Almeirim", kind: "port", connectivity: "4g_porto", desc: "Porto de Almeirim — Foz do Rio Paru", km: 430 },
  { lat: -1.5200, lng: -52.3200, kind: "river", connectivity: "offgrid_rio", desc: "Rio Amazonas — Próximo à Foz do Xingu" },
  { lat: -1.4850, lng: -52.0600, kind: "river", connectivity: "offgrid_rio", desc: "Canal do Gurupá — Navegação entre ilhas" },
  { lat: -1.4350, lng: -51.8400, kind: "river", connectivity: "offgrid_rio", desc: "Aproximação de Gurupá" },
  { lat: -1.4040, lng: -51.6400, port: "Gurupá", kind: "port", connectivity: "lora_porto", desc: "Gurupá — Portal dos Estreitos de Breves", km: 575 },
  { lat: -1.4450, lng: -51.4000, kind: "river", connectivity: "offgrid_rio", desc: "Estreito de Breves — Furo do Tajapuru (mata fechada, off-grid)" },
  { lat: -1.5300, lng: -51.1400, kind: "river", connectivity: "offgrid_rio", desc: "Furo do Tajapuru — Comunidades ribeirinhas do Marajó" },
  { lat: -1.6200, lng: -50.8600, kind: "river", connectivity: "offgrid_rio", desc: "Furo dos Macacos — Travessia dos Estreitos" },
  { lat: -1.6850, lng: -50.6400, kind: "river", connectivity: "offgrid_rio", desc: "Rio Parauaú — Aproximação de Breves" },
  { lat: -1.6910, lng: -50.4800, port: "Breves", kind: "port", connectivity: "4g_porto", desc: "Porto de Breves (Marajó) — Sincronização de telemetria", km: 745 },
  { lat: -1.7750, lng: -50.2500, kind: "river", connectivity: "offgrid_rio", desc: "Rio Pará — Saída de Breves" },
  { lat: -1.8150, lng: -49.9400, kind: "river", connectivity: "offgrid_rio", desc: "Canal de Curralinho — Rio Pará" },
  { lat: -1.7600, lng: -49.6200, kind: "river", connectivity: "offgrid_rio", desc: "Baía do Marajó — Travessia aberta" },
  { lat: -1.6500, lng: -49.3000, kind: "river", connectivity: "offgrid_rio", desc: "Baía do Marajó — Rumo a Barcarena" },
  { lat: -1.5500, lng: -48.9800, kind: "river", connectivity: "lora_porto", desc: "Ponta de Pedras / Barcarena — Sinal de rede retomado" },
  { lat: -1.5150, lng: -48.7200, kind: "river", connectivity: "4g_porto", desc: "Porto de Vila do Conde / Baía do Guajará" },
  { lat: -1.4540, lng: -48.5040, port: "Belém", kind: "port", connectivity: "4g_porto", desc: "Porto Fluvial de Belém (Baía do Guajará) — Desembarque e Exportação", km: 1015 },
];

router.get("/route", (req, res) => {
  res.json({
    id: "obidos-belem",
    title: "Rota Fluvial Amazônica: Óbidos → Belém",
    vesselDefault: "B/M Amazônia Bio I (Embarcação Regional)",
    totalKm: 1015,
    avgSpeedKmh: 20.5,
    estimatedHours: 49.5,
    waypoints: OBIDOS_BELEM_WAYPOINTS,
  });
});

// Sincronizacao Store-and-Forward (usa Merkle Batch automaticamente quando >= 2 leituras!)
router.post("/sync", async (req, res, next) => {
  try {
    const {
      tag_uid,
      gateway_id = "GW-BARCO-OBIDOS-BELEM",
      readings = [],
      batch_mode = "merkle",
    } = req.body;

    if (!tag_uid || !Array.isArray(readings) || readings.length === 0) {
      return res.status(400).json({ error: "Informe tag_uid e readings[] com ao menos 1 leitura." });
    }

    if (batch_mode === "merkle" && readings.length >= 2) {
      const batch = await processMerkleBatch({ tag_uid, gateway_id, readings });
      return res.json({
        mode: "merkle_batch",
        ...batch,
      });
    }

    // 1 leitura -> ancoragem individual
    const cleanUid = String(tag_uid).trim().toUpperCase();
    const { rows: [tag] } = await pool.query("SELECT * FROM hardware_tags WHERE tag_uid = $1", [cleanUid]);
    if (!tag) return res.status(404).json({ error: "Tag não encontrada." });
    if (!tag.sim_private_key) return res.status(400).json({ error: "Requer tag simulada." });
    if (!tag.lot_code) return res.status(400).json({ error: "Vincule a tag a um lote ativo." });

    const contract = getContract();
    let currentNonce = Number(await contract.nonceTag(tag.eth_address));
    let prevHash = tag.last_hash;

    const results = [];
    for (const r of readings) {
      const payload = {
        tag_uid: cleanUid,
        measured_at: r.measured_at || new Date().toISOString(),
        temperature_c: Number(r.temperature_c),
        humidity_pct: Number(r.humidity_pct),
        battery_mv: Number(r.battery_mv ?? tag.battery_mv ?? 2980),
        seal_intact: r.seal_intact !== false,
        lat: Number(Number(r.lat).toFixed(6)),
        lng: Number(Number(r.lng).toFixed(6)),
        voyage_km: r.voyage_km != null ? Number(Number(r.voyage_km).toFixed(1)) : undefined,
        location_label: r.location_label || "Rio Amazonas",
        prev_hash: prevHash,
      };
      const hash = hashObject(payload);
      const { signature } = await signReadingAsTag(tag.sim_private_key, hash, currentNonce);
      const out = await processSignedPacket({
        tag_uid: cleanUid,
        gateway_id,
        nonce: currentNonce,
        payload,
        signature,
      });
      results.push({ ...out, payload });
      if (out.accepted) {
        currentNonce++;
        prevHash = hash;
      }
    }

    res.json({
      mode: "individual",
      syncedCount: results.filter((x) => x.accepted).length,
      rejectedCount: results.filter((x) => !x.accepted).length,
      txCount: results.filter((x) => x.accepted).length,
      txSaved: 0,
      results,
    });
  } catch (err) {
    next(err);
  }
});

// Marco portuario EPCIS 2.0 (assinado pela carteira do Transportador Fluvial!)
router.post("/port-event", async (req, res, next) => {
  try {
    const {
      lot_code,
      port_name,
      event_type = "shipping",
      vessel_name = "B/M Amazônia Bio I",
      lat,
      lng,
      notes = "",
    } = req.body;

    if (!lot_code || !port_name) {
      return res.status(400).json({ error: "Informe lot_code e port_name." });
    }

    const cleanCode = String(lot_code).trim().toUpperCase();
    const { rows: [lot] } = await pool.query("SELECT * FROM lots WHERE code = $1", [cleanCode]);
    if (!lot) return res.status(404).json({ error: "Lote não encontrado." });
    if (lot.status !== "ativo") return res.status(400).json({ error: "Lote não está ativo." });

    const epcisPayload = {
      type: "ObjectEvent",
      epcisVersion: "2.0",
      action: "OBSERVE",
      bizStep: event_type,
      lotCode: cleanCode,
      vessel: vessel_name,
      port: port_name,
      lat: lat != null ? Number(Number(lat).toFixed(6)) : null,
      lng: lng != null ? Number(Number(lng).toFixed(6)) : null,
      notes,
      recordedAt: new Date().toISOString(),
    };

    const payloadHash = hashObject(epcisPayload);
    const contract = getContract(req.user?.role || "transportador");
    const tx = await contract.registrarEvento(lot.onchain_id, toBytes32Label(event_type), payloadHash);
    const receipt = await tx.wait();
    const chainTotal = Number(await contract.totalEventos(lot.onchain_id));

    const { rows: [ev] } = await pool.query(
      `INSERT INTO events
        (lot_code, chain_index, event_type, epcis_action, biz_step, actor_name, author_address, location_name, lat, lng, payload, payload_hash, tx_hash)
       VALUES ($1,$2,$3,'OBSERVE',$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        cleanCode,
        chainTotal - 1,
        event_type,
        event_type,
        vessel_name,
        receipt.from,
        `Porto de ${port_name}`,
        epcisPayload.lat,
        epcisPayload.lng,
        epcisPayload,
        payloadHash,
        receipt.hash,
      ]
    );

    res.status(201).json({ event: ev, txHash: receipt.hash });
  } catch (err) {
    next(err);
  }
});

// Salva historico de viagem fluvial (com trilha, pins de alerta e tempos medios para SLA/Exportacao)
router.post("/save", async (req, res, next) => {
  try {
    const {
      lot_code,
      tag_uid,
      vessel_name = "B/M Amazônia Bio I",
      route_name = "Óbidos → Belém",
      origin_port = "Óbidos",
      destination_port = "Belém",
      status = "concluida",
      km_traveled = 1015,
      avg_speed_kmh = 20.5,
      duration_hours = 49.5,
      estimated_hours = 49.5,
      delay_hours = 0,
      compliance_pct = 100,
      tx_count = 0,
      trail_points = [],
      alert_pins = [],
    } = req.body || {};

    if (!lot_code || !tag_uid) return res.status(400).json({ error: "Informe lot_code e tag_uid." });

    const { rows: [voyage] } = await pool.query(
      `INSERT INTO voyages
        (lot_code, tag_uid, vessel_name, route_name, origin_port, destination_port, status, km_traveled, avg_speed_kmh, duration_hours, estimated_hours, delay_hours, compliance_pct, tx_count, trail_points, alert_pins, finished_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, CASE WHEN $7 = 'concluida' THEN NOW() ELSE NULL END)
       RETURNING *`,
      [
        String(lot_code).toUpperCase(),
        String(tag_uid).toUpperCase(),
        vessel_name,
        route_name,
        origin_port,
        destination_port,
        status,
        Number(km_traveled),
        Number(avg_speed_kmh),
        Number(duration_hours),
        Number(estimated_hours),
        Number(delay_hours),
        Number(compliance_pct),
        Number(tx_count),
        JSON.stringify(trail_points),
        JSON.stringify(alert_pins),
      ]
    );
    res.status(201).json({ voyage });
  } catch (err) {
    next(err);
  }
});

router.get("/history", async (req, res, next) => {
  try {
    const { rows } = await pool.query("SELECT * FROM voyages ORDER BY started_at DESC LIMIT 20");
    res.json({ voyages: rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
