const { ethers } = require("ethers");
const { pool } = require("./db");
const {
  getContract,
  hashObject,
  toBytes32Label,
} = require("./blockchain");
const { processMerkleBatch } = require("./routes/hardware");

async function seedDemoData({ force = false } = {}) {
  const { rows: existing } = await pool.query("SELECT code, onchain_id FROM lots ORDER BY id ASC");
  const adminContract = getContract("admin");

  if (existing.length >= 3 && !force) {
    const chainLot = await adminContract.lotes(existing[0].onchain_id);
    if (Number(chainLot.criadoEm) > 0) {
      console.log("[seed] Banco e blockchain já sincronizados. Mantendo dados existentes.");
      return;
    }
    console.log("[seed] Blockchain reiniciada detectada. Ressincronizando base de demonstração...");
  }

  await pool.query("TRUNCATE voyages, validation_logs, telemetry_readings, events, hardware_tags, lots RESTART IDENTITY CASCADE");

  console.log("[seed] Criando lotes piloto (Oriximiná & Santarém) com RBAC, Polígono EUDR e Merkle Batch...");

  async function pickFreeCode(base) {
    let candidate = base;
    for (let n = 1; n <= 50; n++) {
      const info = await adminContract.lotes(toBytes32Label(candidate));
      if (Number(info.criadoEm) === 0) return candidate;
      candidate = `${base}-R${n}`;
    }
    return `${base}-${Date.now().toString().slice(-4)}`;
  }

  const coopContract = getContract("cooperativa");
  const barcoContract = getContract("transportador");
  const ubaContract = getContract("uba");

  // 1) Castanha-do-Para com Poligono EUDR (> 4 ha) assinado pela carteira da Cooperativa CEQMO
  const castCode = await pickFreeCode("CAST-ORX-2026-001");
  const castOnchainId = toBytes32Label(castCode);
  const castPolygon = {
    type: "Polygon",
    coordinates: [[
      [-56.152318, -1.334512],
      [-56.132318, -1.334512],
      [-56.132318, -1.314512],
      [-56.152318, -1.314512],
      [-56.152318, -1.334512],
    ]],
  };
  const castOrigin = {
    geometry: castPolygon,
    area_ha: 6.4,
    eudr_cutoff_verified: "2020-12-31",
    community_pseudonym: toBytes32Label("Quilombo Boa Vista - Rio Trombetas").slice(0, 18),
  };
  const castOriginHash = hashObject(castOrigin);
  let tx = await coopContract.criarLote(castOnchainId, toBytes32Label("castanha-do-para"), castOriginHash, 420000n);
  let rc = await tx.wait();

  await pool.query(
    `INSERT INTO lots (code, onchain_id, product_type, product_label, origin_community, origin_lat, origin_lng, origin_area_ha, origin_polygon, origin_hash, weight_kg, status, tx_hash)
     VALUES ($1,$2,'castanha-do-para','Castanha-do-Pará (Bertholletia excelsa)','Quilombo Boa Vista — Rio Trombetas (Oriximiná/PA)',-1.324512,-56.142318,6.4,$3,$4,420,'ativo',$5)`,
    [castCode, castOnchainId, JSON.stringify(castPolygon), castOriginHash, rc.hash]
  );

  const castEvents = [
    {
      contract: coopContract,
      event_type: "commissioning",
      action: "ADD",
      biz: "commissioning",
      actor: "Cooperativa CEQMO (Carteira #1)",
      loc: "Tapiri Castanhal Boa Vista - Alto Trombetas",
      lat: -1.324512,
      lng: -56.142318,
      notes: "Coleta de ouriços em polígono de 6,4 ha livre de desmatamento pós-2020 (EUDR).",
    },
    {
      contract: ubaContract,
      event_type: "storing",
      action: "OBSERVE",
      biz: "storing",
      actor: "UBA Boa Vista do Cuminã (Carteira #3)",
      loc: "Armazém Comunitário - Secagem Solar",
      lat: -1.491204,
      lng: -56.012451,
      notes: "Secagem controlada e triagem física de amêndoas.",
    },
    {
      contract: barcoContract,
      event_type: "shipping",
      action: "OBSERVE",
      biz: "shipping",
      actor: "B/M Amazônia Bio I (Carteira #2)",
      loc: "Porto Fluvial de Oriximiná/PA",
      lat: -1.765831,
      lng: -55.866122,
      notes: "Embarque fluvial em sacas lacradas com tag BLE nRF52840.",
    },
  ];

  for (const ev of castEvents) {
    const payload = {
      type: "ObjectEvent",
      epcisVersion: "2.0",
      action: ev.action,
      bizStep: ev.biz,
      lotCode: castCode,
      locationName: ev.loc,
      lat: ev.lat,
      lng: ev.lng,
      notes: ev.notes,
      recordedAt: new Date().toISOString(),
    };
    const h = hashObject(payload);
    const eTx = await ev.contract.registrarEvento(castOnchainId, toBytes32Label(ev.event_type), h);
    const eRc = await eTx.wait();
    const total = Number(await adminContract.totalEventos(castOnchainId));
    await pool.query(
      `INSERT INTO events (lot_code, chain_index, event_type, epcis_action, biz_step, actor_name, author_address, location_name, lat, lng, payload, payload_hash, tx_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [castCode, total - 1, ev.event_type, ev.action, ev.biz, ev.actor, eRc.from, ev.loc, ev.lat, ev.lng, payload, h, eRc.hash]
    );
  }

  // Provisiona Tag BLE nRF52840 e ancora 3 leituras via Merkle Batch (1 TX!)
  const tagCastWallet = ethers.Wallet.createRandom();
  const bindRc1 = await (await coopContract.vincularTag(tagCastWallet.address, castOnchainId)).wait();
  await pool.query(
    `INSERT INTO hardware_tags (tag_uid, hardware_type, secure_element, eth_address, sim_private_key, lot_code, status, battery_mv, seal_status, last_nonce, calibration_due, tx_hash)
     VALUES ('TAG-BLE-ORX01','BLE-nRF52840','CryptoCell-310 + SHT40',$1,$2,$3,'vinculada',2980,'intacto',0,'2027-06-01',$4)`,
    [tagCastWallet.address, tagCastWallet.privateKey, castCode, bindRc1.hash]
  );

  await processMerkleBatch({
    tag_uid: "TAG-BLE-ORX01",
    gateway_id: "GW-APP-COOP-01 (Android BLE Merkle)",
    readings: [
      { measured_at: new Date(Date.now() - 180 * 60000).toISOString(), temperature_c: 27.4, humidity_pct: 63.2, battery_mv: 2985, lat: -1.491204, lng: -56.012451, location_label: "UBA Cuminã" },
      { measured_at: new Date(Date.now() - 90 * 60000).toISOString(), temperature_c: 28.1, humidity_pct: 69.8, battery_mv: 2982, lat: -1.621400, lng: -55.941200, location_label: "Rio Trombetas" },
      { measured_at: new Date(Date.now() - 20 * 60000).toISOString(), temperature_c: 29.3, humidity_pct: 78.4, battery_mv: 2980, lat: -1.765831, lng: -55.866122, location_label: "Porto Oriximiná" },
    ],
  });

  // 2) Polpa de Acai Congelada (Cadeia Fria - Santarem)
  const acaiCode = await pickFreeCode("ACAI-STM-2026-002");
  const acaiOnchainId = toBytes32Label(acaiCode);
  const acaiOrigin = {
    geometry: { type: "Point", coordinates: [-54.708333, -2.443056] },
    area_ha: 2.1,
    eudr_cutoff_verified: "2020-12-31",
    community_pseudonym: toBytes32Label("Várzea do Lago Grande - Santarém/PA").slice(0, 18),
  };
  const acaiOriginHash = hashObject(acaiOrigin);
  tx = await coopContract.criarLote(acaiOnchainId, toBytes32Label("acai-congelado"), acaiOriginHash, 280000n);
  rc = await tx.wait();

  await pool.query(
    `INSERT INTO lots (code, onchain_id, product_type, product_label, origin_community, origin_lat, origin_lng, origin_area_ha, origin_hash, weight_kg, status, tx_hash)
     VALUES ($1,$2,'acai-congelado','Polpa de Açaí Congelada (Euterpe oleracea)','Várzea do Lago Grande — Santarém/PA',-2.443056,-54.708333,2.1,$3,280,'ativo',$4)`,
    [acaiCode, acaiOnchainId, acaiOriginHash, rc.hash]
  );

  const acaiInit = {
    type: "ObjectEvent",
    epcisVersion: "2.0",
    action: "ADD",
    bizStep: "commissioning",
    lotCode: acaiCode,
    locationName: "Agroindústria Familiar de Polpa - Santarém/PA",
    lat: -2.443056,
    lng: -54.708333,
    notes: "Despolpamento higiênico, branqueamento térmico (80°C/10s) e congelamento rápido a -22°C.",
    recordedAt: new Date().toISOString(),
  };
  const acaiInitHash = hashObject(acaiInit);
  const aRc = await (await coopContract.registrarEvento(acaiOnchainId, toBytes32Label("commissioning"), acaiInitHash)).wait();
  await pool.query(
    `INSERT INTO events (lot_code, chain_index, event_type, epcis_action, biz_step, actor_name, author_address, location_name, lat, lng, payload, payload_hash, tx_hash)
     VALUES ($1,0,'commissioning','ADD','commissioning','Cooperativa Baixo Amazonas (Carteira #1)',$2,'Agroindústria Santarém',-2.443056,-54.708333,$3,$4,$5)`,
    [acaiCode, aRc.from, acaiInit, acaiInitHash, aRc.hash]
  );

  const tagAcaiWallet = ethers.Wallet.createRandom();
  const bindRc2 = await (await coopContract.vincularTag(tagAcaiWallet.address, acaiOnchainId)).wait();
  await pool.query(
    `INSERT INTO hardware_tags (tag_uid, hardware_type, secure_element, eth_address, sim_private_key, lot_code, status, battery_mv, seal_status, last_nonce, calibration_due, tx_hash)
     VALUES ('TAG-LORA-ACAI02','LoRa-SX1262','nRF52840 + ATECC608B (ER14250)',$1,$2,$3,'vinculada',3580,'intacto',0,'2027-06-01',$4)`,
    [tagAcaiWallet.address, tagAcaiWallet.privateKey, acaiCode, bindRc2.hash]
  );

  await processMerkleBatch({
    tag_uid: "TAG-LORA-ACAI02",
    gateway_id: "GW-LORA-PORTO-STM (AU915 Merkle)",
    readings: [
      { measured_at: new Date(Date.now() - 120 * 60000).toISOString(), temperature_c: -22.3, humidity_pct: 86.0, battery_mv: 3585, lat: -2.443056, lng: -54.708333, location_label: "Câmara Fria Santarém" },
      { measured_at: new Date(Date.now() - 40 * 60000).toISOString(), temperature_c: -20.8, humidity_pct: 87.2, battery_mv: 3580, lat: -2.418120, lng: -54.721900, location_label: "Porto Santarém" },
    ],
  });

  // 3) Pecuaria Sustentavel do Para (SRBIPA / Selo Verde / CAR / GTA / Fornecedores Indiretos / EUDR)
  const bovCode = await pickFreeCode("BOV-OBD-2026-003");
  const bovOnchainId = toBytes32Label(bovCode);
  const bovPolygon = {
    type: "Polygon",
    coordinates: [[
      [-55.5580, -1.8980],
      [-55.5080, -1.8980],
      [-55.5080, -1.8580],
      [-55.5580, -1.8580],
      [-55.5580, -1.8980],
    ]],
  };
  const bovIndirect = [
    { stage: "Cria (Bezerro)", farm: "Fazenda Esperança — Alenquer/PA", car: "PA-1500404-9A1D3F77C21048B9", status: "REGULAR" },
    { stage: "Recria", farm: "Fazenda Vale Verde — Curuá/PA", car: "PA-1502855-4E7C11B2F90441A2", status: "REGULAR" },
  ];
  const bovEarTags = Array.from({ length: 12 }, (_, idx) => `BR0150026${String(idx + 1).padStart(4, "0")}`);
  const bovOrigin = {
    geometry: bovPolygon,
    area_ha: 420.0,
    car_code: "PA-1505106-7B2E94F1C3A042E1",
    gta_number: "GTA-PA-2026-884120",
    animal_count: 60,
    eudr_cutoff_verified: "2020-12-31",
    indirect_suppliers_count: bovIndirect.length,
  };
  const bovOriginHash = hashObject(bovOrigin);
  const bTx = await coopContract.criarLote(bovOnchainId, toBytes32Label("bovino-vivo"), bovOriginHash, 28800000n); // 28.800 kg (60 cabecas x 480 kg)
  const bRc = await bTx.wait();

  await pool.query(
    `INSERT INTO lots
      (code, onchain_id, product_type, product_label, origin_community, origin_lat, origin_lng, origin_area_ha, origin_polygon, origin_hash, weight_kg, car_code, gta_number, animal_count, ear_tags, indirect_suppliers, export_destination, status, tx_hash)
     VALUES ($1,$2,'bovino-vivo','Pecuária Sustentável — Gado Vivo (SRBIPA / Selo Verde)','Fazenda São Jorge — Óbidos/PA',-1.878000,-55.533000,420.0,$3,$4,28800,'PA-1505106-7B2E94F1C3A042E1','GTA-PA-2026-884120',60,$5,$6,'Porto de Vila do Conde (Barcarena/PA) → Rotterdam (UE)','ativo',$7)`,
    [
      bovCode,
      bovOnchainId,
      JSON.stringify(bovPolygon),
      bovOriginHash,
      JSON.stringify(bovEarTags),
      JSON.stringify(bovIndirect),
      bRc.hash,
    ]
  );

  const bovEvents = [
    {
      contract: coopContract,
      event_type: "commissioning",
      action: "ADD",
      biz: "commissioning",
      actor: "Fazenda São Jorge — Óbidos/PA (Carteira #1)",
      loc: "Curral de Embarque — Óbidos/PA",
      lat: -1.9185,
      lng: -55.5180,
      notes: "60 cabeças conferidas com brincos RFID SRBIPA, GTA-PA-2026-884120 e Selo Verde SEMAS regular (direto + 2 indiretos).",
    },
    {
      contract: barcoContract,
      event_type: "shipping",
      action: "OBSERVE",
      biz: "shipping",
      actor: "Balsa Boiadeira Tapajós Express (Carteira #2)",
      loc: "Porto Fluvial de Óbidos — Embarque",
      lat: -1.9185,
      lng: -55.5180,
      notes: "Partida fluvial Óbidos → Porto de Vila do Conde (Barcarena/PA) com ventilação ativa e monitoramento de ITU.",
    },
  ];

  for (const ev of bovEvents) {
    const payload = {
      type: "ObjectEvent",
      epcisVersion: "2.0",
      action: ev.action,
      bizStep: ev.biz,
      lotCode: bovCode,
      locationName: ev.loc,
      lat: ev.lat,
      lng: ev.lng,
      notes: ev.notes,
      recordedAt: new Date().toISOString(),
    };
    const h = hashObject(payload);
    const eRc = await (await ev.contract.registrarEvento(bovOnchainId, toBytes32Label(ev.event_type), h)).wait();
    const total = Number(await adminContract.totalEventos(bovOnchainId));
    await pool.query(
      `INSERT INTO events (lot_code, chain_index, event_type, epcis_action, biz_step, actor_name, author_address, location_name, lat, lng, payload, payload_hash, tx_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [bovCode, total - 1, ev.event_type, ev.action, ev.biz, ev.actor, eRc.from, ev.loc, ev.lat, ev.lng, payload, h, eRc.hash]
    );
  }

  const tagBovWallet = ethers.Wallet.createRandom();
  const bindRc3 = await (await coopContract.vincularTag(tagBovWallet.address, bovOnchainId)).wait();
  await pool.query(
    `INSERT INTO hardware_tags (tag_uid, hardware_type, secure_element, eth_address, sim_private_key, lot_code, status, battery_mv, seal_status, last_nonce, calibration_due, tx_hash)
     VALUES ('TAG-LORA-BOI03','LoRa-SX1262','nRF52840 + SHT40 (Balsa Boiadeira)',$1,$2,$3,'vinculada',3590,'intacto',0,'2027-06-01',$4)`,
    [tagBovWallet.address, tagBovWallet.privateKey, bovCode, bindRc3.hash]
  );

  await processMerkleBatch({
    tag_uid: "TAG-LORA-BOI03",
    gateway_id: "GW-BALSA-BOIADEIRA-03 (AU915 Merkle)",
    readings: [
      { measured_at: new Date(Date.now() - 240 * 60000).toISOString(), temperature_c: 25.4, humidity_pct: 71.0, battery_mv: 3595, lat: -1.9185, lng: -55.5180, location_label: "Porto de Óbidos" },
      { measured_at: new Date(Date.now() - 120 * 60000).toISOString(), temperature_c: 26.2, humidity_pct: 73.5, battery_mv: 3592, lat: -2.4160, lng: -54.7060, location_label: "Santarém (Escala Hidratação)" },
      { measured_at: new Date(Date.now() - 30 * 60000).toISOString(), temperature_c: 25.9, humidity_pct: 74.0, battery_mv: 3590, lat: -2.0250, lng: -54.0600, location_label: "Monte Alegre (Rio Amazonas)" },
    ],
  });

  // Atualiza destinos de exportacao da Castanha e Acai para enriquecer a visao do Exportador
  await pool.query("UPDATE lots SET car_code = 'PA-1505304-QUILOMBO-TROMBETAS', export_destination = 'Porto de Belém (PA) → Hamburgo (DE)' WHERE code = $1", [castCode]);
  await pool.query("UPDATE lots SET car_code = 'PA-1506807-VARZEA-LAGOGRANDE', export_destination = 'Porto de Belém (PA) → Miami (US)' WHERE code = $1", [acaiCode]);

  // Historico inicial de viagens fluviais (fornece medias reais de tempo de viagem, velocidade e SLA!)
  await pool.query(
    `INSERT INTO voyages (lot_code, tag_uid, vessel_name, route_name, origin_port, destination_port, status, km_traveled, avg_speed_kmh, duration_hours, estimated_hours, delay_hours, compliance_pct, tx_count, alert_pins, started_at, finished_at)
     VALUES
       ($1, 'TAG-BLE-ORX01', 'B/M Amazônia Bio I', 'Óbidos → Belém', 'Óbidos', 'Belém', 'concluida', 1015, 19.9, 51.0, 49.5, 1.5, 91.7, 8, $4, NOW() - INTERVAL '5 days', NOW() - INTERVAL '3 days'),
       ($2, 'TAG-LORA-ACAI02', 'B/M Tapajós Frigorífico', 'Santarém → Belém', 'Santarém', 'Belém', 'concluida', 876, 20.8, 42.1, 43.0, -0.9, 100.0, 6, '[]'::jsonb, NOW() - INTERVAL '4 days', NOW() - INTERVAL '2 days'),
       ($3, 'TAG-LORA-BOI03', 'Balsa Boiadeira Tapajós Express', 'Óbidos → Vila do Conde (Barcarena)', 'Óbidos', 'Vila do Conde', 'concluida', 985, 20.3, 48.5, 48.0, 0.5, 100.0, 7, '[]'::jsonb, NOW() - INTERVAL '3 days', NOW() - INTERVAL '1 day')`,
    [
      castCode,
      acaiCode,
      bovCode,
      JSON.stringify([{ lat: -1.691, lng: -50.48, km: 745, title: "Alerta Aflatoxina (Breves)", detail: "UR 78.4% nos Estreitos de Breves", severity: "warn" }]),
    ]
  );

  console.log("[seed] Dados piloto criados (Castanha, Açaí, Pecuária SRBIPA + Histórico de Viagens)!");
}

module.exports = { seedDemoData };
