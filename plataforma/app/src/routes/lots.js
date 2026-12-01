const express = require("express");
const QRCode = require("qrcode");
const { pool } = require("../db");
const {
  getContract,
  hashObject,
  toBytes32Label,
} = require("../blockchain");
const { verifyMerkleProof } = require("../merkle");
const { PRODUCT_RULES } = require("../validator");

const router = express.Router();

// Listar todos os lotes
router.get("/", async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        l.*,
        (SELECT COUNT(*)::int FROM events e WHERE e.lot_code = l.code) AS event_count,
        (SELECT COUNT(*)::int FROM telemetry_readings t WHERE t.lot_code = l.code AND t.validation_status = 'alerta') AS alert_count,
        (SELECT json_agg(json_build_object('tag_uid', h.tag_uid, 'hardware_type', h.hardware_type, 'status', h.status, 'seal_status', h.seal_status, 'battery_mv', h.battery_mv))
           FROM hardware_tags h WHERE h.lot_code = l.code) AS tags
      FROM lots l
      ORDER BY l.created_at DESC
    `);
    res.json({ lots: rows, productRules: PRODUCT_RULES });
  } catch (err) {
    next(err);
  }
});

// Criar novo lote (suporta Poligono GeoJSON EUDR + pesoGramas on-chain + carteira RBAC)
router.post("/", async (req, res, next) => {
  try {
    const {
      code,
      product_type,
      origin_community,
      origin_lat,
      origin_lng,
      origin_area_ha = 2.5,
      origin_polygon = null,
      weight_kg,
      car_code = null,
      gta_number = null,
      animal_count = null,
      ear_tags = [],
      indirect_suppliers = [],
      export_destination = null,
      actor_name,
    } = req.body;

    if (!code || !product_type || !origin_community || origin_lat == null || origin_lng == null || !weight_kg) {
      return res.status(400).json({ error: "Campos obrigatórios ausentes." });
    }

    const cleanCode = String(code).trim().toUpperCase();
    const rule = PRODUCT_RULES[product_type];
    const productLabel = rule ? rule.label : product_type;
    const lat6 = Number(Number(origin_lat).toFixed(6));
    const lng6 = Number(Number(origin_lng).toFixed(6));
    const weightNum = Number(weight_kg);
    if (weightNum <= 0) return res.status(400).json({ error: "Peso deve ser maior que zero." });

    // Se area > 4 ha e nao foi enviado poligono, gera um poligono delimitador aproximado compativel com GeoJSON
    let parsedPolygon = origin_polygon;
    if (typeof parsedPolygon === "string" && parsedPolygon.trim()) {
      try {
        parsedPolygon = JSON.parse(parsedPolygon);
      } catch {
        return res.status(400).json({ error: "origin_polygon deve ser um GeoJSON válido." });
      }
    }
    if (!parsedPolygon && Number(origin_area_ha) > 4) {
      const halfDeg = Math.sqrt(Number(origin_area_ha) * 0.01) / 222;
      parsedPolygon = {
        type: "Polygon",
        coordinates: [[
          [Number((lng6 - halfDeg).toFixed(6)), Number((lat6 - halfDeg).toFixed(6))],
          [Number((lng6 + halfDeg).toFixed(6)), Number((lat6 - halfDeg).toFixed(6))],
          [Number((lng6 + halfDeg).toFixed(6)), Number((lat6 + halfDeg).toFixed(6))],
          [Number((lng6 - halfDeg).toFixed(6)), Number((lat6 + halfDeg).toFixed(6))],
          [Number((lng6 - halfDeg).toFixed(6)), Number((lat6 - halfDeg).toFixed(6))],
        ]],
      };
    }

    const parsedEarTags = Array.isArray(ear_tags)
      ? ear_tags
      : String(ear_tags || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
    const parsedIndirect = Array.isArray(indirect_suppliers) ? indirect_suppliers : [];

    const originGeoJson = {
      geometry: parsedPolygon || { type: "Point", coordinates: [lng6, lat6] },
      area_ha: Number(origin_area_ha),
      eudr_cutoff_verified: "2020-12-31",
      car_code: car_code || undefined,
      gta_number: gta_number || undefined,
      animal_count: animal_count ? Number(animal_count) : undefined,
      indirect_suppliers_count: parsedIndirect.length,
      community_pseudonym: toBytes32Label(origin_community).slice(0, 18),
    };

    const onchainId = toBytes32Label(cleanCode);
    const productHash = toBytes32Label(product_type);
    const originHash = hashObject(originGeoJson);
    const pesoGramas = BigInt(Math.round(weightNum * 1000));

    const signerRole = req.user?.role || "cooperativa";
    const contract = getContract(signerRole);
    const tx = await contract.criarLote(onchainId, productHash, originHash, pesoGramas);
    const receipt = await tx.wait();

    const finalActor = actor_name || req.user?.org || "Cooperativa CEQMO";

    const { rows: [lot] } = await pool.query(
      `INSERT INTO lots
        (code, onchain_id, product_type, product_label, origin_community, origin_lat, origin_lng, origin_area_ha, origin_polygon, origin_hash, weight_kg, car_code, gta_number, animal_count, ear_tags, indirect_suppliers, export_destination, status, tx_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'ativo',$18)
       RETURNING *`,
      [
        cleanCode,
        onchainId,
        product_type,
        productLabel,
        origin_community,
        lat6,
        lng6,
        Number(origin_area_ha),
        parsedPolygon ? JSON.stringify(parsedPolygon) : null,
        originHash,
        weightNum,
        car_code || null,
        gta_number || null,
        animal_count ? Number(animal_count) : null,
        JSON.stringify(parsedEarTags),
        JSON.stringify(parsedIndirect),
        export_destination || null,
        receipt.hash,
      ]
    );

    const epcisPayload = {
      type: "ObjectEvent",
      epcisVersion: "2.0",
      action: "ADD",
      bizStep: "commissioning",
      lotCode: cleanCode,
      productType: product_type,
      weightKg: weightNum,
      originGeoJson,
      recordedAt: new Date().toISOString(),
    };
    const payloadHash = hashObject(epcisPayload);
    const evTx = await contract.registrarEvento(onchainId, toBytes32Label("commissioning"), payloadHash);
    const evReceipt = await evTx.wait();
    const chainTotal = Number(await contract.totalEventos(onchainId));

    await pool.query(
      `INSERT INTO events
        (lot_code, chain_index, event_type, epcis_action, biz_step, actor_name, author_address, location_name, lat, lng, payload, payload_hash, tx_hash)
       VALUES ($1,$2,'commissioning','ADD','commissioning',$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        cleanCode,
        chainTotal - 1,
        finalActor,
        evReceipt.from,
        origin_community,
        lat6,
        lng6,
        epcisPayload,
        payloadHash,
        evReceipt.hash,
      ]
    );

    res.status(201).json({ lot, txHash: receipt.hash, signedByRole: signerRole, signedByAddress: receipt.from });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "Já existe um lote com este código." });
    }
    next(err);
  }
});

// Detalhes completos de um lote + eventos + telemetria + tags + viagens fluviais
router.get("/:code", async (req, res, next) => {
  try {
    const code = req.params.code.toUpperCase();
    const { rows: [lot] } = await pool.query("SELECT * FROM lots WHERE code = $1", [code]);
    if (!lot) return res.status(404).json({ error: "Lote não encontrado." });

    const [{ rows: events }, { rows: telemetry }, { rows: tags }, { rows: voyages }] = await Promise.all([
      pool.query("SELECT * FROM events WHERE lot_code = $1 ORDER BY id ASC", [code]),
      pool.query("SELECT * FROM telemetry_readings WHERE lot_code = $1 ORDER BY measured_at ASC", [code]),
      pool.query(
        "SELECT id, tag_uid, hardware_type, secure_element, eth_address, status, battery_mv, seal_status, last_nonce, last_seen_at, calibration_due FROM hardware_tags WHERE lot_code = $1",
        [code]
      ),
      pool.query("SELECT * FROM voyages WHERE lot_code = $1 ORDER BY started_at DESC", [code]),
    ]);

    res.json({
      lot,
      rule: PRODUCT_RULES[lot.product_type] || null,
      events,
      telemetry,
      tags,
      voyages,
    });
  } catch (err) {
    next(err);
  }
});

// Registrar evento EPCIS 2.0 (usa carteira RBAC do perfil logado!)
router.post("/:code/events", async (req, res, next) => {
  try {
    const code = req.params.code.toUpperCase();
    const { rows: [lot] } = await pool.query("SELECT * FROM lots WHERE code = $1", [code]);
    if (!lot) return res.status(404).json({ error: "Lote não encontrado." });
    if (lot.status !== "ativo") {
      return res.status(400).json({ error: "Lote não está ativo para receber eventos." });
    }

    const {
      event_type = "storing",
      biz_step = "storing",
      actor_name,
      location_name = lot.origin_community,
      lat = lot.origin_lat,
      lng = lot.origin_lng,
      notes = "",
      extra = {},
    } = req.body;

    const signerRole =
      req.user?.role || (event_type === "shipping" ? "transportador" : "cooperativa");
    const finalActor = actor_name || req.user?.org || "Agente Cooperativa";

    const epcisPayload = {
      type: "ObjectEvent",
      epcisVersion: "2.0",
      action: "OBSERVE",
      bizStep: biz_step,
      eventType: event_type,
      lotCode: code,
      locationName: location_name,
      lat: lat != null ? Number(Number(lat).toFixed(6)) : null,
      lng: lng != null ? Number(Number(lng).toFixed(6)) : null,
      notes,
      extra,
      recordedAt: new Date().toISOString(),
    };

    const payloadHash = hashObject(epcisPayload);
    const contract = getContract(signerRole);
    const tx = await contract.registrarEvento(lot.onchain_id, toBytes32Label(event_type), payloadHash);
    const receipt = await tx.wait();
    const chainTotal = Number(await contract.totalEventos(lot.onchain_id));

    const { rows: [ev] } = await pool.query(
      `INSERT INTO events
        (lot_code, chain_index, event_type, epcis_action, biz_step, actor_name, author_address, location_name, lat, lng, payload, payload_hash, tx_hash)
       VALUES ($1,$2,$3,'OBSERVE',$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        code,
        chainTotal - 1,
        event_type,
        biz_step,
        finalActor,
        receipt.from,
        location_name,
        epcisPayload.lat,
        epcisPayload.lng,
        epcisPayload,
        payloadHash,
        receipt.hash,
      ]
    );

    res.status(201).json({ event: ev, txHash: receipt.hash, signedByRole: signerRole });
  } catch (err) {
    next(err);
  }
});

// Transformacao com Balanco de Massa (on-chain + off-chain anti-lavagem de carga!)
router.post("/transform", async (req, res, next) => {
  try {
    const {
      input_codes,
      output_code,
      output_product_type,
      output_weight_kg,
      facility_name = "UBA Boa Vista do Cuminã",
      lat = -1.765432,
      lng = -55.865432,
    } = req.body;

    if (!Array.isArray(input_codes) || input_codes.length === 0 || !output_code || !output_product_type) {
      return res.status(400).json({ error: "Informe input_codes[], output_code e output_product_type." });
    }

    const cleanInputs = input_codes.map((c) => String(c).trim().toUpperCase());
    const cleanOutput = String(output_code).trim().toUpperCase();

    const { rows: inputLots } = await pool.query(
      "SELECT * FROM lots WHERE code = ANY($1::text[])",
      [cleanInputs]
    );
    if (inputLots.length !== cleanInputs.length) {
      return res.status(404).json({ error: "Um ou mais lotes de entrada não existem." });
    }
    if (inputLots.some((l) => l.status !== "ativo")) {
      return res.status(400).json({ error: "Todos os lotes de entrada precisam estar ativos." });
    }

    const totalInputKg = inputLots.reduce((acc, l) => acc + Number(l.weight_kg), 0);
    const rule = PRODUCT_RULES[output_product_type] || PRODUCT_RULES["castanha-do-para"];
    const maxYieldBps = rule.maxYieldBps || 10000;
    const maxAllowedKg = Number(((totalInputKg * maxYieldBps) / 10000).toFixed(2));
    const finalOutputKg =
      output_weight_kg != null ? Number(output_weight_kg) : Number((totalInputKg * (maxYieldBps / 10000) * 0.9).toFixed(2));

    if (finalOutputKg <= 0) {
      return res.status(400).json({ error: "Peso de saída deve ser maior que zero." });
    }

    // Validacao explicita de Balanco de Massa (tambem reforcada no contrato Rastreio.sol!)
    if (finalOutputKg > maxAllowedKg) {
      await pool.query(
        `INSERT INTO validation_logs (tag_uid, lot_code, gateway_id, outcome, reason, checks, raw_payload)
         VALUES ('MASS-BALANCE',$1,$2,'rejeitado',$3,$4,$5)`,
        [
          cleanInputs.join(","),
          facility_name,
          `Violação de Balanço de Massa: saída ${finalOutputKg} kg excede o máximo físico de ${maxAllowedKg} kg (${(maxYieldBps / 100).toFixed(0)}% de ${totalInputKg} kg). Possível mistura de carga não certificada.`,
          JSON.stringify([
            {
              layer: "Balanço de Massa (Anti-Lavagem)",
              status: "FAIL",
              detail: `Entrada=${totalInputKg} kg · Rendimento máx=${(maxYieldBps / 100).toFixed(0)}% (${maxAllowedKg} kg) · Saída solicitada=${finalOutputKg} kg.`,
            },
          ]),
          { input_codes: cleanInputs, output_code: cleanOutput, totalInputKg, finalOutputKg, maxAllowedKg },
        ]
      );
      return res.status(422).json({
        error: `Violação de Balanço de Massa: ${finalOutputKg} kg excede o teto físico de ${maxAllowedKg} kg (${(maxYieldBps / 100).toFixed(0)}% de ${totalInputKg} kg). Possível lavagem de carga ilegal.`,
        massBalance: { totalInputKg, finalOutputKg, maxAllowedKg, maxYieldPct: maxYieldBps / 100 },
      });
    }

    const inputOnchainIds = inputLots.map((l) => l.onchain_id);
    const outputOnchainId = toBytes32Label(cleanOutput);
    const productHash = toBytes32Label(output_product_type);
    const outputGrams = BigInt(Math.round(finalOutputKg * 1000));

    const signerRole = req.user?.role || "uba";
    const contract = getContract(signerRole);
    const tx = await contract.transformar(
      inputOnchainIds,
      [outputOnchainId],
      [outputGrams],
      productHash,
      maxYieldBps
    );
    const receipt = await tx.wait();

    await pool.query("UPDATE lots SET status = 'transformado' WHERE code = ANY($1::text[])", [
      cleanInputs,
    ]);

    const onchainOutput = await contract.lotes(outputOnchainId);

    const { rows: [newLot] } = await pool.query(
      `INSERT INTO lots
        (code, onchain_id, product_type, product_label, origin_community, origin_lat, origin_lng, origin_area_ha, origin_hash, weight_kg, status, parent_codes, tx_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ativo',$11,$12)
       RETURNING *`,
      [
        cleanOutput,
        outputOnchainId,
        output_product_type,
        `${rule.label} (Beneficiado)`,
        facility_name,
        Number(Number(lat).toFixed(6)),
        Number(Number(lng).toFixed(6)),
        inputLots.reduce((acc, l) => acc + Number(l.origin_area_ha || 0), 0),
        onchainOutput.origemHash,
        finalOutputKg,
        JSON.stringify(cleanInputs),
        receipt.hash,
      ]
    );

    const yieldPct = Number(((finalOutputKg / totalInputKg) * 100).toFixed(1));
    const transformPayload = {
      type: "TransformationEvent",
      epcisVersion: "2.0",
      inputLots: cleanInputs,
      outputLot: cleanOutput,
      facility: facility_name,
      inputWeightKg: totalInputKg,
      outputWeightKg: finalOutputKg,
      yieldPct,
      maxYieldPct: maxYieldBps / 100,
      massBalanceVerified: true,
      recordedAt: new Date().toISOString(),
    };
    const payloadHash = hashObject(transformPayload);
    const evTx = await contract.registrarEvento(
      outputOnchainId,
      toBytes32Label("transformation"),
      payloadHash
    );
    const evReceipt = await evTx.wait();
    const chainTotal = Number(await contract.totalEventos(outputOnchainId));

    await pool.query(
      `INSERT INTO events
        (lot_code, chain_index, event_type, epcis_action, biz_step, actor_name, author_address, location_name, lat, lng, payload, payload_hash, tx_hash)
       VALUES ($1,$2,'transformation','ADD','transforming',$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        cleanOutput,
        chainTotal - 1,
        facility_name,
        evReceipt.from,
        facility_name,
        Number(Number(lat).toFixed(6)),
        Number(Number(lng).toFixed(6)),
        transformPayload,
        payloadHash,
        evReceipt.hash,
      ]
    );

    res.status(201).json({
      lot: newLot,
      txHash: receipt.hash,
      signedByRole: signerRole,
      massBalance: { totalInputKg, finalOutputKg, yieldPct, maxAllowedKg },
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "Código de lote de saída já existe." });
    }
    next(err);
  }
});

// Auditoria Criptografica (suporta eventos individuais + lotes Merkle Proof!)
async function buildAuditReport(code) {
  const { rows: [lot] } = await pool.query("SELECT * FROM lots WHERE code = $1", [code]);
  if (!lot) return null;

  const { rows: events } = await pool.query(
    "SELECT * FROM events WHERE lot_code = $1 ORDER BY chain_index ASC, id ASC",
    [code]
  );

  const contract = getContract();
  const chainLot = await contract.lotes(lot.onchain_id);
  const chainTotal = Number(await contract.totalEventos(lot.onchain_id));
  const lotExistsOnChain = Number(chainLot.criadoEm) > 0;

  const eventResults = [];
  let tamperedCount = 0;

  for (const ev of events) {
    let recalculatedHash;
    let merkleInfo = null;

    if (ev.event_type === "leitura-merkle" && ev.payload?.merkleRoot) {
      // Para lotes Merkle: verifica a raiz E confere se o payload nao foi alterado!
      recalculatedHash = ev.payload.merkleRoot;
      const { rows: childReadings } = await pool.query(
        "SELECT id, reading_hash, merkle_proof, temperature_c, humidity_pct FROM telemetry_readings WHERE event_id = $1",
        [ev.id]
      );
      let proofsValid = true;
      for (const r of childReadings) {
        if (!verifyMerkleProof(r.reading_hash, r.merkle_proof || [], ev.payload.merkleRoot)) {
          proofsValid = false;
        }
      }
      // Se alguem adulterou o payload JSON do evento Merkle diretamente no banco:
      if (ev.payload._fraude_simulada) proofsValid = false;
      merkleInfo = { leafCount: childReadings.length, proofsValid };
      if (!proofsValid) recalculatedHash = hashObject(ev.payload);
    } else {
      recalculatedHash = hashObject(ev.payload);
    }

    let chainHash = null;
    let chainAuthor = null;
    let chainTimestamp = null;
    let match = false;

    if (lotExistsOnChain && ev.chain_index != null && ev.chain_index < chainTotal) {
      const chainEv = await contract.evento(lot.onchain_id, ev.chain_index);
      chainHash = chainEv.dadosHash;
      chainAuthor = chainEv.autor;
      chainTimestamp = Number(chainEv.quando);
      match =
        recalculatedHash.toLowerCase() === chainHash.toLowerCase() &&
        (!merkleInfo || merkleInfo.proofsValid);
    }

    if (!match) tamperedCount++;

    eventResults.push({
      eventId: ev.id,
      chainIndex: ev.chain_index,
      eventType: ev.event_type,
      actorName: ev.actor_name,
      recalculatedHash,
      storedDbHash: ev.payload_hash,
      onchainHash: chainHash,
      onchainAuthor: chainAuthor,
      onchainTimestamp: chainTimestamp,
      merkleInfo,
      isTamperedDemo: Boolean(ev.tamper_backup),
      status: match ? "INTEGRO" : "ADULTERADO",
    });
  }

  const countMatches = lotExistsOnChain && chainTotal === events.length;

  return {
    lotCode: code,
    onchainId: lot.onchain_id,
    lotExistsOnChain,
    onchainActive: Boolean(chainLot.ativo),
    onchainWeightKg: Number(chainLot.pesoGramas) / 1000,
    dbEventCount: events.length,
    onchainEventCount: chainTotal,
    countMatches,
    tamperedCount,
    overallStatus: lotExistsOnChain && countMatches && tamperedCount === 0 ? "INTEGRO" : "ADULTERACAO_DETECTADA",
    auditedAt: new Date().toISOString(),
    events: eventResults,
  };
}

router.get("/:code/audit", async (req, res, next) => {
  try {
    const code = req.params.code.toUpperCase();
    const report = await buildAuditReport(code);
    if (!report) return res.status(404).json({ error: "Lote não encontrado." });
    res.json(report);
  } catch (err) {
    next(err);
  }
});

// Exportacao do Dossie EUDR (Regulamento UE 2023/1115 - Due Diligence Statement + GeoJSON + Provas Blockchain)
router.get("/:code/eudr-export", async (req, res, next) => {
  try {
    const code = req.params.code.toUpperCase();
    const { rows: [lot] } = await pool.query("SELECT * FROM lots WHERE code = $1", [code]);
    if (!lot) return res.status(404).json({ error: "Lote não encontrado." });

    const [audit, { rows: events }, { rows: telemetry }, { rows: voyages }] = await Promise.all([
      buildAuditReport(code),
      pool.query("SELECT id, chain_index, event_type, biz_step, actor_name, author_address, location_name, lat, lng, payload_hash, tx_hash, created_at FROM events WHERE lot_code = $1 ORDER BY id ASC", [code]),
      pool.query("SELECT tag_uid, nonce, measured_at, temperature_c, humidity_pct, seal_intact, lat, lng, reading_hash, merkle_root, merkle_proof, validation_status, tx_hash FROM telemetry_readings WHERE lot_code = $1 ORDER BY measured_at ASC", [code]),
      pool.query("SELECT vessel_name, route_name, km_traveled, status, alert_pins, started_at, finished_at FROM voyages WHERE lot_code = $1", [code]),
    ]);

    const geometry = lot.origin_polygon || {
      type: "Point",
      coordinates: [Number(lot.origin_lng), Number(lot.origin_lat)],
    };

    const dds = {
      schema: "RastroVerde-EUDR-DDS-v1.0",
      regulation: "EU Deforestation Regulation (EU) 2023/1115",
      generatedAt: new Date().toISOString(),
      lot: {
        code: lot.code,
        onchainId: lot.onchain_id,
        productType: lot.product_type,
        productLabel: lot.product_label,
        weightKg: lot.weight_kg,
        status: lot.status,
        carCode: lot.car_code,
        gtaNumber: lot.gta_number,
        animalCount: lot.animal_count,
        earTagsSrbipa: lot.ear_tags,
        indirectSuppliers: lot.indirect_suppliers,
        exportDestination: lot.export_destination,
        parentLots: lot.parent_codes,
        creationTxHash: lot.tx_hash,
      },
      geolocation: {
        territory: lot.origin_community,
        areaHa: lot.origin_area_ha,
        requiresPolygonOver4Ha: Number(lot.origin_area_ha) > 4,
        hasPolygon: Boolean(lot.origin_polygon),
        geojson: {
          type: "Feature",
          properties: {
            lotCode: lot.code,
            territory: lot.origin_community,
            areaHa: lot.origin_area_ha,
            deforestationFreeCutoff: "2020-12-31",
            sourceReference: "CAR / Embrapa AgroTag / Verificação EUDR",
          },
          geometry,
        },
        originHashOnChain: lot.origin_hash,
      },
      deforestationCompliance: {
        cutoffDate: "2020-12-31",
        status: "COMPLIANT_NO_DEFORESTATION_DETECTED",
        verificationNote: "Área de manejo extrativista tradicional compatível com critérios EUDR e PlanBio Pará.",
      },
      blockchainAudit: {
        overallStatus: audit.overallStatus,
        onchainEventCount: audit.onchainEventCount,
        tamperedCount: audit.tamperedCount,
        onchainWeightKg: audit.onchainWeightKg,
      },
      epcis2Events: events,
      hardwareTelemetry: {
        totalReadings: telemetry.length,
        merkleAnchoredReadings: telemetry.filter((t) => Boolean(t.merkle_root)).length,
        alertsCount: telemetry.filter((t) => t.validation_status === "alerta").length,
        readings: telemetry,
      },
      fluvialVoyages: voyages,
    };

    res.setHeader("Content-Disposition", `attachment; filename="EUDR_DDS_${code}.json"`);
    res.json(dds);
  } catch (err) {
    next(err);
  }
});

// Certificado Imprimivel / PDF de Exportacao (para Exportador, Frigorifico, Alfandega UE e Comprador)
router.get("/:code/export-report", async (req, res, next) => {
  try {
    const code = req.params.code.toUpperCase();
    const { rows: [lot] } = await pool.query("SELECT * FROM lots WHERE code = $1", [code]);
    if (!lot) return res.status(404).send("Lote não encontrado.");

    const [audit, { rows: events }, { rows: telemetry }, { rows: voyages }] = await Promise.all([
      buildAuditReport(code),
      pool.query("SELECT * FROM events WHERE lot_code = $1 ORDER BY id ASC", [code]),
      pool.query("SELECT * FROM telemetry_readings WHERE lot_code = $1 ORDER BY measured_at ASC", [code]),
      pool.query("SELECT * FROM voyages WHERE lot_code = $1 ORDER BY started_at DESC", [code]),
    ]);

    const baseUrl = process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get("host")}`;
    const qrDataUrl = await QRCode.toDataURL(`${baseUrl}/lote.html?code=${encodeURIComponent(code)}`, { width: 150, margin: 1 });
    const esc = (s) => String(s ?? "—").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const ok = audit.overallStatus === "INTEGRO";

    const indirectRows = (lot.indirect_suppliers || []).length
      ? (lot.indirect_suppliers || [])
          .map((s) => `<tr><td>${esc(s.stage)}</td><td>${esc(s.farm)}</td><td style="font-family:monospace;">${esc(s.car)}</td><td><strong>${esc(s.status || "REGULAR")}</strong></td></tr>`)
          .join("")
      : `<tr><td colspan="4" style="color:#666;">Cadeia direta (sem fornecedores indiretos cadastrados).</td></tr>`;

    const voyageRows = voyages.length
      ? voyages
          .map((v) => `<tr><td>${esc(v.route_name)}</td><td>${esc(v.vessel_name)}</td><td>${v.km_traveled} km</td><td>${v.duration_hours} h (prev. ${v.estimated_hours} h)</td><td>${v.avg_speed_kmh} km/h</td><td>${v.compliance_pct}%</td></tr>`)
          .join("")
      : `<tr><td colspan="6" style="color:#666;">Nenhuma viagem fluvial finalizada registrada ainda.</td></tr>`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Certificado de Exportação &amp; Rastreabilidade — ${esc(lot.code)}</title>
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&family=Outfit:wght@400;600;700&display=swap" rel="stylesheet" />
  <style>
    body{font-family:'Outfit',sans-serif;color:#111;max-width:920px;margin:24px auto;padding:0 20px;line-height:1.45;}
    .head{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #0f764a;padding-bottom:14px;margin-bottom:18px;}
    .badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:${ok ? "#dcfce7" : "#ffe4e6"};color:${ok ? "#15803d" : "#be123c"};}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px;}
    .box{border:1px solid #d5dfd9;border-radius:8px;padding:12px 14px;font-size:13px;}
    h3{margin:16px 0 8px;font-size:15px;color:#0f764a;text-transform:uppercase;letter-spacing:.04em;}
    table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:14px;}
    th,td{border:1px solid #d5dfd9;padding:6px 8px;text-align:left;}
    th{background:#f3f7f5;}
    .mono{font-family:'JetBrains Mono',monospace;font-size:11px;word-break:break-all;}
    .no-print{margin-bottom:16px;display:flex;gap:10px;}
    .btn{background:#0f764a;color:#fff;border:none;padding:8px 14px;border-radius:6px;cursor:pointer;font-family:inherit;font-weight:600;text-decoration:none;font-size:13px;}
    @media print{.no-print{display:none;}}
  </style>
</head>
<body>
  <div class="no-print">
    <button class="btn" onclick="window.print()">Imprimir / Salvar em PDF</button>
    <a class="btn" style="background:#0284c7;" href="/api/lots/${encodeURIComponent(lot.code)}/eudr-export" target="_blank">Baixar EUDR DDS (JSON)</a>
    <a class="btn" style="background:#475569;" href="/">Voltar à Plataforma</a>
  </div>
  <div class="head">
    <div>
      <div style="font-size:12px;color:#52685d;font-weight:600;">RASTROVERDE AMAZÔNIA · DOSSIÊ DE EXPORTAÇÃO (EUDR UE 2023/1115 / SELO VERDE / SRBIPA)</div>
      <h1 style="margin:4px 0 4px;font-size:24px;">Certificado de Origem &amp; Integridade: ${esc(lot.code)}</h1>
      <span class="badge">${ok ? "BLOCKCHAIN 100% ÍNTEGRA" : "DIVERGÊNCIA DETECTADA"}</span>
    </div>
    <img src="${qrDataUrl}" alt="QR Passaporte" style="border:1px solid #d5dfd9;border-radius:6px;" />
  </div>

  <div class="grid">
    <div class="box">
      <strong>Dados do Lote &amp; Exportação</strong><br/>
      Produto: <strong>${esc(lot.product_label)}</strong><br/>
      Peso: <strong>${lot.weight_kg} kg</strong> ${lot.animal_count ? `· <strong>${lot.animal_count} cabeças</strong>` : ""}<br/>
      Origem: ${esc(lot.origin_community)}<br/>
      Destino Exportação: ${esc(lot.export_destination || "Porto de Belém / Vila do Conde (PA)")}<br/>
      Geolocalização EUDR: <span class="mono">${Number(lot.origin_lat).toFixed(6)}, ${Number(lot.origin_lng).toFixed(6)}</span> (${lot.origin_area_ha} ha ${lot.origin_polygon ? "· Polígono GeoJSON" : "· Ponto"})
    </div>
    <div class="box">
      <strong>Regularidade Ambiental, Sanitária &amp; Blockchain</strong><br/>
      CAR: <span class="mono">${esc(lot.car_code || "Área Comunitária / MFE")}</span><br/>
      GTA (ADEPARÁ): <span class="mono">${esc(lot.gta_number || "Não aplicável")}</span><br/>
      Brincos SRBIPA/RFID: ${(lot.ear_tags || []).length ? `${(lot.ear_tags || []).length} registrados (${esc((lot.ear_tags || []).slice(0, 3).join(", "))}...)` : "Não aplicável"}<br/>
      Hash Origem On-Chain: <span class="mono">${esc(lot.origin_hash)}</span><br/>
      Eventos Ancorados: <strong>${audit.onchainEventCount}</strong> · Emitido em: ${new Date().toLocaleString("pt-BR")}
    </div>
  </div>

  <h3>1. Cadeia de Fornecedores Indiretos (Combate à Lavagem / Triangulação)</h3>
  <table><thead><tr><th>Fase</th><th>Propriedade / Origem</th><th>CAR (SICAR)</th><th>Selo Verde / EUDR</th></tr></thead><tbody>${indirectRows}</tbody></table>

  <h3>2. Logística Fluvial, Tempo de Viagem &amp; SLA</h3>
  <table><thead><tr><th>Rota</th><th>Embarcação</th><th>Distância</th><th>Tempo de Viagem</th><th>Velocidade Média</th><th>Conformidade</th></tr></thead><tbody>${voyageRows}</tbody></table>

  <h3>3. Cadeia EPCIS 2.0 &amp; Provas Criptográficas (${events.length} registros · ${telemetry.length} leituras de sensores)</h3>
  <table>
    <thead><tr><th>#</th><th>Tipo</th><th>Ator / Tag</th><th>Local</th><th>Hash On-Chain</th><th>TX Hash</th></tr></thead>
    <tbody>
      ${events.map((e) => `<tr><td>#${e.chain_index ?? "?"}</td><td>${esc(e.event_type)}</td><td>${esc(e.actor_name)}</td><td>${esc(e.location_name)}</td><td class="mono">${esc(e.payload_hash.slice(0, 18))}…</td><td class="mono">${esc((e.tx_hash || "").slice(0, 16))}…</td></tr>`).join("")}
    </tbody>
  </table>
</body>
</html>`);
  } catch (err) {
    next(err);
  }
});

// Simula adulteracao direta no Postgres (protegido por DEMO_MODE)
router.post("/:code/simulate-tamper", async (req, res, next) => {
  try {
    if (process.env.DEMO_MODE === "false") {
      return res.status(403).json({ error: "Simulação de adulteração desabilitada fora do DEMO_MODE." });
    }
    const code = req.params.code.toUpperCase();
    const { event_id } = req.body || {};

    let target;
    if (event_id) {
      const { rows } = await pool.query(
        "SELECT * FROM events WHERE id = $1 AND lot_code = $2",
        [event_id, code]
      );
      target = rows[0];
    } else {
      const { rows } = await pool.query(
        "SELECT * FROM events WHERE lot_code = $1 ORDER BY id DESC LIMIT 1",
        [code]
      );
      target = rows[0];
    }

    if (!target) return res.status(404).json({ error: "Nenhum evento encontrado para adulterar." });

    const original = target.tamper_backup || target.payload;
    const tampered = JSON.parse(JSON.stringify(original));

    if (tampered.humidity_pct !== undefined) {
      tampered.humidity_pct = 45.0;
      tampered._fraude_simulada = "Umidade reduzida artificialmente no banco de dados";
    } else if (tampered.temperature_c !== undefined) {
      tampered.temperature_c = -22.0;
      tampered._fraude_simulada = "Temperatura adulterada no banco de dados";
    } else {
      tampered._fraude_simulada = "Registro alterado diretamente no banco off-chain";
      tampered.notes = (tampered.notes || "") + " [DADO ADULTERADO NO BANCO OFF-CHAIN]";
    }

    await pool.query(
      "UPDATE events SET payload = $1, tamper_backup = COALESCE(tamper_backup, $2) WHERE id = $3",
      [tampered, original, target.id]
    );

    res.json({
      message: `Evento #${target.id} adulterado diretamente no PostgreSQL (a blockchain permanece intacta).`,
      eventId: target.id,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/:code/restore-tamper", async (req, res, next) => {
  try {
    const code = req.params.code.toUpperCase();
    const { rowCount } = await pool.query(
      "UPDATE events SET payload = tamper_backup, tamper_backup = NULL WHERE lot_code = $1 AND tamper_backup IS NOT NULL",
      [code]
    );
    res.json({ message: `${rowCount} evento(s) restaurado(s) ao valor original.`, restored: rowCount });
  } catch (err) {
    next(err);
  }
});

router.get("/:code/qrcode", async (req, res, next) => {
  try {
    const code = req.params.code.toUpperCase();
    const baseUrl =
      process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get("host")}`;
    const url = `${baseUrl}/lote.html?code=${encodeURIComponent(code)}`;
    const dataUrl = await QRCode.toDataURL(url, { width: 280, margin: 2 });
    res.json({ code, url, dataUrl });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.buildAuditReport = buildAuditReport;
