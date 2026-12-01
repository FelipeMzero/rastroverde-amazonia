const express = require("express");
const { ethers } = require("ethers");
const { pool } = require("../db");
const {
  getContract,
  hashObject,
  signReadingAsTag,
  signMerkleRootAsTag,
} = require("../blockchain");
const { buildMerkleTree, getMerkleProof } = require("../merkle");
const {
  validateTelemetryPacket,
  validatePhysicalAndDomain,
  decodeCompactLoRaPayload,
  encodeCompactLoRaPayload,
} = require("../validator");

const router = express.Router();

router.get("/tags", async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        h.id, h.tag_uid, h.hardware_type, h.secure_element, h.eth_address,
        (h.sim_private_key IS NOT NULL) AS is_simulated,
        h.lot_code, h.status, h.battery_mv, h.seal_status, h.last_nonce,
        h.last_hash, h.last_seen_at, h.calibration_due, h.tx_hash, h.created_at,
        (SELECT COUNT(*)::int FROM telemetry_readings t WHERE t.tag_uid = h.tag_uid) AS reading_count
      FROM hardware_tags h
      ORDER BY h.created_at DESC
    `);
    res.json({ tags: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/tags", async (req, res, next) => {
  try {
    const {
      tag_uid,
      hardware_type = "BLE-nRF52840",
      secure_element = "CryptoCell-310 / ATECC608B",
      eth_address,
      mode = "simulated",
      calibration_due,
    } = req.body;

    if (!tag_uid) return res.status(400).json({ error: "Informe o tag_uid (ex.: TAG-BLE-003)." });
    const cleanUid = String(tag_uid).trim().toUpperCase();

    let finalAddress = eth_address ? String(eth_address).trim() : null;
    let simPk = null;

    if (mode === "physical") {
      if (!finalAddress || !ethers.isAddress(finalAddress)) {
        return res.status(400).json({
          error: "Para tag física real, informe um endereço público Ethereum válido derivado do chip.",
        });
      }
    } else {
      const wallet = ethers.Wallet.createRandom();
      finalAddress = wallet.address;
      simPk = wallet.privateKey;
    }

    const calDate =
      calibration_due ||
      new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString().slice(0, 10);

    const { rows: [tag] } = await pool.query(
      `INSERT INTO hardware_tags
        (tag_uid, hardware_type, secure_element, eth_address, sim_private_key, status, calibration_due)
       VALUES ($1,$2,$3,$4,$5,'disponivel',$6)
       RETURNING id, tag_uid, hardware_type, secure_element, eth_address, (sim_private_key IS NOT NULL) AS is_simulated, lot_code, status, battery_mv, seal_status, last_nonce, calibration_due`,
      [cleanUid, hardware_type, secure_element, finalAddress, simPk, calDate]
    );

    res.status(201).json({ tag });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "Tag UID ou endereço público já cadastrado." });
    }
    next(err);
  }
});

router.post("/tags/:uid/bind", async (req, res, next) => {
  try {
    const uid = req.params.uid.toUpperCase();
    const { lot_code } = req.body;
    if (!lot_code) return res.status(400).json({ error: "Informe lot_code." });

    const cleanLot = String(lot_code).trim().toUpperCase();
    const { rows: [tag] } = await pool.query("SELECT * FROM hardware_tags WHERE tag_uid = $1", [uid]);
    if (!tag) return res.status(404).json({ error: "Tag não encontrada." });

    const { rows: [lot] } = await pool.query("SELECT * FROM lots WHERE code = $1", [cleanLot]);
    if (!lot) return res.status(404).json({ error: "Lote não encontrado." });
    if (lot.status !== "ativo") return res.status(400).json({ error: "Lote não está ativo." });

    const contract = getContract(req.user?.role || "cooperativa");
    const tx = await contract.vincularTag(tag.eth_address, lot.onchain_id);
    const receipt = await tx.wait();
    const onchainNonce = Number(await contract.nonceTag(tag.eth_address));

    const { rows: [updated] } = await pool.query(
      `UPDATE hardware_tags
       SET lot_code = $1, status = 'vinculada', seal_status = 'intacto', last_nonce = $2, tx_hash = $3
       WHERE tag_uid = $4
       RETURNING id, tag_uid, hardware_type, eth_address, lot_code, status, last_nonce, tx_hash`,
      [cleanLot, onchainNonce, receipt.hash, uid]
    );

    res.json({ tag: updated, txHash: receipt.hash });
  } catch (err) {
    next(err);
  }
});

router.post("/tags/:uid/revoke", async (req, res, next) => {
  try {
    const uid = req.params.uid.toUpperCase();
    const { rows: [tag] } = await pool.query("SELECT * FROM hardware_tags WHERE tag_uid = $1", [uid]);
    if (!tag) return res.status(404).json({ error: "Tag não encontrada." });

    const contract = getContract(req.user?.role || "admin");
    const tx = await contract.revogarTag(tag.eth_address);
    const receipt = await tx.wait();

    await pool.query(
      "UPDATE hardware_tags SET status = 'revogada', lot_code = NULL, tx_hash = $1 WHERE tag_uid = $2",
      [receipt.hash, uid]
    );

    res.json({ message: `Tag ${uid} revogada na blockchain.`, txHash: receipt.hash });
  } catch (err) {
    next(err);
  }
});

async function processSignedPacket({ tag_uid, gateway_id = "GW-ANDROID-01", nonce, payload, signature }) {
  const cleanUid = String(tag_uid).trim().toUpperCase();
  const { rows: [tagRow] } = await pool.query("SELECT * FROM hardware_tags WHERE tag_uid = $1", [cleanUid]);
  if (!tagRow) {
    const err = new Error(`Tag ${cleanUid} não cadastrada.`);
    err.status = 404;
    throw err;
  }
  if (!tagRow.lot_code) {
    const err = new Error(`Tag ${cleanUid} não está vinculada a nenhum lote.`);
    err.status = 400;
    throw err;
  }

  const { rows: [lotRow] } = await pool.query("SELECT * FROM lots WHERE code = $1", [tagRow.lot_code]);
  const { rows: [lastReading] } = await pool.query(
    "SELECT * FROM telemetry_readings WHERE tag_uid = $1 ORDER BY measured_at DESC LIMIT 1",
    [cleanUid]
  );

  const validation = await validateTelemetryPacket({
    packet: { payload, nonce, signature },
    tagRow,
    lotRow,
    lastReading,
  });

  await pool.query(
    `INSERT INTO validation_logs (tag_uid, lot_code, gateway_id, outcome, reason, checks, raw_payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      cleanUid,
      lotRow.code,
      gateway_id,
      validation.outcome,
      validation.summary,
      JSON.stringify(validation.checks),
      payload,
    ]
  );

  if (validation.rejected) {
    return {
      accepted: false,
      outcome: "rejeitado",
      summary: validation.summary,
      checks: validation.checks,
    };
  }

  const contract = getContract("transportador");
  const tx = await contract.registrarLeituraAssinada(validation.dadosHash, BigInt(nonce), signature);
  const receipt = await tx.wait();
  const chainTotal = Number(await contract.totalEventos(lotRow.onchain_id));

  const { rows: [eventRow] } = await pool.query(
    `INSERT INTO events
      (lot_code, chain_index, event_type, epcis_action, biz_step, actor_name, author_address, location_name, lat, lng, payload, payload_hash, tx_hash)
     VALUES ($1,$2,'leitura-sensor','OBSERVE','sensor_telemetry',$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      lotRow.code,
      chainTotal - 1,
      `Tag ${cleanUid} via ${gateway_id}`,
      tagRow.eth_address,
      gateway_id,
      payload.lat ?? lotRow.origin_lat,
      payload.lng ?? lotRow.origin_lng,
      payload,
      validation.dadosHash,
      receipt.hash,
    ]
  );

  const { rows: [readingRow] } = await pool.query(
    `INSERT INTO telemetry_readings
      (tag_uid, lot_code, event_id, nonce, measured_at, temperature_c, humidity_pct, battery_mv, seal_intact, lat, lng, gateway_id, prev_hash, reading_hash, signature, validation_status, validation_checks, tx_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     RETURNING *`,
    [
      cleanUid,
      lotRow.code,
      eventRow.id,
      nonce,
      payload.measured_at,
      payload.temperature_c,
      payload.humidity_pct,
      payload.battery_mv ?? 3000,
      payload.seal_intact !== false,
      payload.lat ?? null,
      payload.lng ?? null,
      gateway_id,
      payload.prev_hash ?? null,
      validation.dadosHash,
      signature,
      validation.outcome,
      JSON.stringify(validation.checks),
      receipt.hash,
    ]
  );

  await pool.query(
    `UPDATE hardware_tags
     SET last_nonce = $1,
         last_hash = $2,
         battery_mv = $3,
         seal_status = $4,
         last_seen_at = NOW()
     WHERE tag_uid = $5`,
    [
      Number(nonce) + 1,
      validation.dadosHash,
      payload.battery_mv ?? tagRow.battery_mv,
      payload.seal_intact === false ? "violado" : tagRow.seal_status,
      cleanUid,
    ]
  );

  return {
    accepted: true,
    outcome: validation.outcome,
    summary: validation.summary,
    checks: validation.checks,
    txHash: receipt.hash,
    reading: readingRow,
  };
}

/**
 * Ancoragem em Lote via Arvore de Merkle: N leituras -> 1 unica transacao on-chain (ancorarLoteMerkle)!
 */
async function processMerkleBatch({ tag_uid, gateway_id = "GW-MERKLE-BATCH", readings = [] }) {
  const cleanUid = String(tag_uid).trim().toUpperCase();
  const { rows: [tagRow] } = await pool.query("SELECT * FROM hardware_tags WHERE tag_uid = $1", [cleanUid]);
  if (!tagRow) {
    const err = new Error(`Tag ${cleanUid} não cadastrada.`);
    err.status = 404;
    throw err;
  }
  if (!tagRow.lot_code) {
    const err = new Error(`Tag ${cleanUid} não vinculada a um lote.`);
    err.status = 400;
    throw err;
  }
  if (!tagRow.sim_private_key) {
    const err = new Error("Ancoragem Merkle automática requer chave de simulação da tag.");
    err.status = 400;
    throw err;
  }

  const { rows: [lotRow] } = await pool.query("SELECT * FROM lots WHERE code = $1", [tagRow.lot_code]);
  let { rows: [lastReading] } = await pool.query(
    "SELECT * FROM telemetry_readings WHERE tag_uid = $1 ORDER BY measured_at DESC LIMIT 1",
    [cleanUid]
  );

  let prevHash = tagRow.last_hash;
  const prepared = [];
  const rejectedItems = [];

  for (const r of readings) {
    const payload = {
      tag_uid: cleanUid,
      measured_at: r.measured_at || new Date().toISOString(),
      temperature_c: Number(r.temperature_c),
      humidity_pct: Number(r.humidity_pct),
      battery_mv: Number(r.battery_mv ?? tagRow.battery_mv ?? 2980),
      seal_intact: r.seal_intact !== false,
      lat: Number(Number(r.lat ?? lotRow.origin_lat).toFixed(6)),
      lng: Number(Number(r.lng ?? lotRow.origin_lng).toFixed(6)),
      voyage_km: r.voyage_km != null ? Number(Number(r.voyage_km).toFixed(1)) : undefined,
      location_label: r.location_label || "Rio Amazonas",
      prev_hash: prevHash,
    };

    const phys = validatePhysicalAndDomain({ readingPayload: payload, lotRow, lastReading });
    const leafHash = hashObject(payload);

    if (phys.rejected) {
      rejectedItems.push({ payload, summary: phys.reasons.join(" | "), checks: phys.checks });
      await pool.query(
        `INSERT INTO validation_logs (tag_uid, lot_code, gateway_id, outcome, reason, checks, raw_payload)
         VALUES ($1,$2,$3,'rejeitado',$4,$5,$6)`,
        [cleanUid, lotRow.code, gateway_id, phys.reasons.join(" | "), JSON.stringify(phys.checks), payload]
      );
      continue;
    }

    prepared.push({
      payload,
      leafHash,
      outcome: phys.hasAlert ? "alerta" : "validado",
      summary: phys.reasons.length ? phys.reasons.join(" | ") : "Validado no lote Merkle.",
      checks: [
        { layer: "1. Criptografia ECDSA (Merkle Root)", status: "PASS", detail: `Raiz assinada por ${tagRow.eth_address}.` },
        { layer: "2. Cadeia Local (Hash Chain)", status: "PASS", detail: "Encadeamento na flash íntegro." },
        ...phys.checks,
      ],
    });
    prevHash = leafHash;
    lastReading = payload;
  }

  if (prepared.length === 0) {
    return {
      accepted: false,
      syncedCount: 0,
      rejectedCount: rejectedItems.length,
      merkleRoot: null,
      txHash: null,
      results: rejectedItems,
    };
  }

  const tree = buildMerkleTree(prepared.map((p) => p.leafHash));
  const merkleRoot = tree.root;
  const contract = getContract("transportador");
  const nonce = Number(await contract.nonceTag(tagRow.eth_address));

  const { signature } = await signMerkleRootAsTag(
    tagRow.sim_private_key,
    merkleRoot,
    prepared.length,
    nonce
  );

  const tx = await contract.ancorarLoteMerkle(merkleRoot, prepared.length, BigInt(nonce), signature);
  const receipt = await tx.wait();
  const chainTotal = Number(await contract.totalEventos(lotRow.onchain_id));

  const lastPayload = prepared[prepared.length - 1].payload;
  const batchEventPayload = {
    type: "MerkleBatchTelemetry",
    merkleRoot,
    count: prepared.length,
    tagUid: cleanUid,
    gatewayId: gateway_id,
    nonce,
    firstMeasuredAt: prepared[0].payload.measured_at,
    lastMeasuredAt: lastPayload.measured_at,
    alertsCount: prepared.filter((p) => p.outcome === "alerta").length,
  };

  const { rows: [eventRow] } = await pool.query(
    `INSERT INTO events
      (lot_code, chain_index, event_type, epcis_action, biz_step, actor_name, author_address, location_name, lat, lng, payload, payload_hash, tx_hash)
     VALUES ($1,$2,'leitura-merkle','OBSERVE','merkle_batch_telemetry',$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      lotRow.code,
      chainTotal - 1,
      `Tag ${cleanUid} (Lote Merkle x${prepared.length}) via ${gateway_id}`,
      tagRow.eth_address,
      lastPayload.location_label || gateway_id,
      lastPayload.lat,
      lastPayload.lng,
      batchEventPayload,
      merkleRoot,
      receipt.hash,
    ]
  );

  const savedResults = [];
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    const proof = getMerkleProof(tree, i);

    const { rows: [readingRow] } = await pool.query(
      `INSERT INTO telemetry_readings
        (tag_uid, lot_code, event_id, nonce, measured_at, temperature_c, humidity_pct, battery_mv, seal_intact, lat, lng, gateway_id, prev_hash, reading_hash, merkle_root, merkle_proof, signature, validation_status, validation_checks, tx_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       RETURNING *`,
      [
        cleanUid,
        lotRow.code,
        eventRow.id,
        nonce,
        item.payload.measured_at,
        item.payload.temperature_c,
        item.payload.humidity_pct,
        item.payload.battery_mv,
        item.payload.seal_intact,
        item.payload.lat,
        item.payload.lng,
        gateway_id,
        item.payload.prev_hash,
        item.leafHash,
        merkleRoot,
        JSON.stringify(proof),
        signature,
        item.outcome,
        JSON.stringify(item.checks),
        receipt.hash,
      ]
    );

    await pool.query(
      `INSERT INTO validation_logs (tag_uid, lot_code, gateway_id, outcome, reason, checks, raw_payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        cleanUid,
        lotRow.code,
        `${gateway_id} [Merkle x${prepared.length}]`,
        item.outcome,
        item.summary,
        JSON.stringify(item.checks),
        item.payload,
      ]
    );

    savedResults.push({
      accepted: true,
      outcome: item.outcome,
      summary: item.summary,
      checks: item.checks,
      txHash: receipt.hash,
      merkleRoot,
      merkleProof: proof,
      payload: item.payload,
      reading: readingRow,
    });
  }

  const anySealBroken = prepared.some((p) => !p.payload.seal_intact);
  await pool.query(
    `UPDATE hardware_tags
     SET last_nonce = $1,
         last_hash = $2,
         battery_mv = $3,
         seal_status = $4,
         last_seen_at = NOW()
     WHERE tag_uid = $5`,
    [
      nonce + 1,
      prepared[prepared.length - 1].leafHash,
      lastPayload.battery_mv,
      anySealBroken ? "violado" : tagRow.seal_status,
      cleanUid,
    ]
  );

  return {
    accepted: true,
    syncedCount: savedResults.length,
    rejectedCount: rejectedItems.length,
    txCount: 1,
    txSaved: Math.max(0, savedResults.length - 1),
    merkleRoot,
    txHash: receipt.hash,
    results: savedResults,
  };
}

// Endpoint padrao JSON de ingestao para Gateways
router.post("/gateway/telemetry", async (req, res, next) => {
  try {
    const packets = Array.isArray(req.body.packets) ? req.body.packets : [req.body];
    const results = [];
    for (const pkt of packets) {
      const r = await processSignedPacket(pkt);
      results.push(r);
    }
    const allRejected = results.every((r) => !r.accepted);
    res.status(allRejected ? 422 : 200).json({ count: results.length, results });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// Endpoint binario compacto de 24 bytes (para pacotes LoRa AU915 SF10-SF12 / ChirpStack / Meshtastic / BLE)
router.post("/gateway/binary", async (req, res, next) => {
  try {
    const {
      tag_uid,
      gateway_id = "GW-LORA-AU915-BIN",
      frame,
      encoding = "hex",
      signature,
      auto_sign_demo = false,
    } = req.body || {};

    if (!tag_uid || !frame) {
      return res.status(400).json({ error: "Informe tag_uid e frame (24 bytes hex/base64)." });
    }

    const decoded = decodeCompactLoRaPayload(frame, encoding);
    const cleanUid = String(tag_uid).trim().toUpperCase();
    const { rows: [tagRow] } = await pool.query("SELECT * FROM hardware_tags WHERE tag_uid = $1", [cleanUid]);
    if (!tagRow) return res.status(404).json({ error: "Tag não cadastrada." });

    const payload = {
      tag_uid: cleanUid,
      measured_at: decoded.measured_at,
      temperature_c: decoded.temperature_c,
      humidity_pct: decoded.humidity_pct,
      battery_mv: decoded.battery_mv,
      seal_intact: decoded.seal_intact,
      lat: decoded.lat,
      lng: decoded.lng,
      prev_hash: tagRow.last_hash,
      lora_frame_bytes: 24,
    };

    let sig = signature;
    if (!sig && auto_sign_demo && tagRow.sim_private_key) {
      const h = hashObject(payload);
      const signed = await signReadingAsTag(tagRow.sim_private_key, h, decoded.nonce);
      sig = signed.signature;
    }
    if (!sig) return res.status(400).json({ error: "Assinatura ECDSA ausente." });

    const result = await processSignedPacket({
      tag_uid: cleanUid,
      gateway_id,
      nonce: decoded.nonce,
      payload,
      signature: sig,
    });

    res.status(result.accepted ? 200 : 422).json({
      decodedFrame: decoded,
      rawBytes: 24,
      result,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// Simulador integrado (inclui Merkle Batch + LoRa Binario 24 bytes + ataques!)
router.post("/simulate", async (req, res, next) => {
  try {
    const {
      tag_uid,
      scenario = "normal",
      gateway_id = "GW-BARCO-TROMBETAS-01",
      temperature_c,
      humidity_pct,
    } = req.body;

    if (!tag_uid) return res.status(400).json({ error: "Informe tag_uid." });
    const cleanUid = String(tag_uid).trim().toUpperCase();

    const { rows: [tag] } = await pool.query("SELECT * FROM hardware_tags WHERE tag_uid = $1", [cleanUid]);
    if (!tag) return res.status(404).json({ error: "Tag não encontrada." });
    if (!tag.sim_private_key) {
      return res.status(400).json({
        error: "Tag física real (sem chave privada no servidor). Use POST /api/hardware/gateway/telemetry.",
      });
    }
    if (!tag.lot_code) {
      return res.status(400).json({ error: "Vincule esta tag a um lote antes de simular leituras." });
    }

    const { rows: [lot] } = await pool.query("SELECT * FROM lots WHERE code = $1", [tag.lot_code]);
    const { rows: [lastReading] } = await pool.query(
      "SELECT * FROM telemetry_readings WHERE tag_uid = $1 ORDER BY measured_at DESC LIMIT 1",
      [cleanUid]
    );
    const contract = getContract();
    let currentNonce = Number(await contract.nonceTag(tag.eth_address));
    let prevHash = tag.last_hash;

    const baseLat = lastReading?.lat != null ? Number(lastReading.lat) : Number(lot.origin_lat);
    const baseLng = lastReading?.lng != null ? Number(lastReading.lng) : Number(lot.origin_lng);
    const isAcai = lot.product_type === "acai-congelado";

    // Cenario Merkle Batch Store-and-Forward: 5 leituras offline -> 1 UNICA TX na blockchain!
    if (scenario === "store_and_forward_lote" || scenario === "merkle_batch") {
      const readings = [];
      const lastTs = lastReading ? new Date(lastReading.measured_at).getTime() : Date.now() - 60 * 60 * 1000;
      const baseTime = Math.max(lastTs + 10 * 60 * 1000, Date.now() - 40 * 60 * 1000);
      for (let i = 0; i < 5; i++) {
        readings.push({
          measured_at: new Date(baseTime + i * 10 * 60 * 1000).toISOString(),
          temperature_c: isAcai ? Number((-21.6 + i * 0.5).toFixed(1)) : Number((27.2 + i * 0.4).toFixed(1)),
          humidity_pct: isAcai ? 87.5 : Number((65.0 + i * 3.0).toFixed(1)),
          battery_mv: Math.max(2500, tag.battery_mv - i * 3),
          seal_intact: true,
          lat: Number((baseLat + (i + 1) * 0.0015).toFixed(6)),
          lng: Number((baseLng + (i + 1) * 0.0015).toFixed(6)),
          location_label: `Sync Offline Merkle #${i + 1}/5`,
        });
      }
      const batch = await processMerkleBatch({
        tag_uid: cleanUid,
        gateway_id: `${gateway_id} (Merkle Batch 5→1 TX)`,
        readings,
      });
      return res.json({ scenario, merkleBatch: batch, results: batch.results });
    }

    // Cenario Frame Binario LoRa 24 bytes
    if (scenario === "lora_binario_24b") {
      const frameObj = {
        temperature_c: isAcai ? -21.2 : 28.1,
        humidity_pct: isAcai ? 86.0 : 66.8,
        battery_mv: Math.max(2500, tag.battery_mv - 2),
        seal_intact: true,
        lat: Number((baseLat + 0.0008).toFixed(6)),
        lng: Number((baseLng + 0.0008).toFixed(6)),
        measured_at: new Date().toISOString(),
        nonce: currentNonce,
      };
      const hexFrame = encodeCompactLoRaPayload(frameObj).toString("hex");
      const decoded = decodeCompactLoRaPayload(hexFrame, "hex");
      const payload = {
        tag_uid: cleanUid,
        measured_at: decoded.measured_at,
        temperature_c: decoded.temperature_c,
        humidity_pct: decoded.humidity_pct,
        battery_mv: decoded.battery_mv,
        seal_intact: decoded.seal_intact,
        lat: decoded.lat,
        lng: decoded.lng,
        prev_hash: prevHash,
        lora_frame_hex: hexFrame,
        lora_frame_bytes: 24,
      };
      const hash = hashObject(payload);
      const { signature } = await signReadingAsTag(tag.sim_private_key, hash, currentNonce);
      const result = await processSignedPacket({
        tag_uid: cleanUid,
        gateway_id: "GW-LORA-AU915 (24B Binário)",
        nonce: currentNonce,
        payload,
        signature,
      });
      return res.json({ scenario, hexFrame, frameBytes: 24, result });
    }

    // Demais cenarios individuais
    let temp = temperature_c != null ? Number(temperature_c) : isAcai ? -21.4 : 27.6;
    let hum = humidity_pct != null ? Number(humidity_pct) : isAcai ? 85.0 : 64.5;
    let sealIntact = true;
    let useNonce = currentNonce;
    let signingKey = tag.sim_private_key;

    if (scenario === "alerta_qualidade") {
      if (isAcai) temp = -11.5;
      else {
        hum = 83.2;
        temp = 31.4;
      }
    } else if (scenario === "lacre_violado") {
      sealIntact = false;
    } else if (scenario === "sensor_impossivel") {
      temp = 240.0;
      hum = 135.0;
    } else if (scenario === "ataque_assinatura_falsa") {
      signingKey = ethers.Wallet.createRandom().privateKey;
    } else if (scenario === "ataque_replay") {
      useNonce = Math.max(0, currentNonce - 1);
    }

    const payload = {
      tag_uid: cleanUid,
      measured_at: new Date().toISOString(),
      temperature_c: temp,
      humidity_pct: hum,
      battery_mv: Math.max(2400, tag.battery_mv - 2),
      seal_intact: sealIntact,
      lat: Number((baseLat + 0.0008).toFixed(6)),
      lng: Number((baseLng + 0.0008).toFixed(6)),
      prev_hash: prevHash,
    };

    const hash = hashObject(payload);
    const { signature } = await signReadingAsTag(signingKey, hash, useNonce);
    const result = await processSignedPacket({
      tag_uid: cleanUid,
      gateway_id,
      nonce: useNonce,
      payload,
      signature,
    });

    res.status(result.accepted ? 200 : 422).json({ scenario, result });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

router.get("/validation-logs", async (req, res, next) => {
  try {
    const limit = Math.min(100, Number(req.query.limit) || 30);
    const { rows } = await pool.query(
      "SELECT * FROM validation_logs ORDER BY created_at DESC LIMIT $1",
      [limit]
    );
    res.json({ logs: rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.processSignedPacket = processSignedPacket;
module.exports.processMerkleBatch = processMerkleBatch;
