const { hashObject, verifyTagSignatureLocal, getContract } = require("./blockchain");

/**
 * Regras de qualidade + Balanco de Massa (rendimento maximo fisico em basis points)
 * por produto da bioeconomia amazonica.
 */
const PRODUCT_RULES = {
  "castanha-do-para": {
    label: "Castanha-do-Pará (Bertholletia excelsa)",
    maxHumidityPct: 75.0,
    minTempC: 10.0,
    maxTempC: 42.0,
    maxYieldBps: 6500, // 65% max apos quebra/secagem/beneficiamento (impede lavagem de carga)
    alertNote: "Umidade > 75% eleva risco de proliferação fúngica e aflatoxina B1. Rendimento máx. beneficiamento: 65%.",
  },
  "acai-congelado": {
    label: "Polpa de Açaí Congelada (Euterpe oleracea)",
    maxTempC: -18.0,
    minTempC: -32.0,
    maxHumidityPct: 100.0,
    maxYieldBps: 9800, // 98% max (perda de envase)
    alertNote: "Temperatura > -18°C indica quebra da cadeia fria (formação de macrocristais e deterioração).",
  },
  "cacau-nativo": {
    label: "Amêndoa de Cacau Nativo (Theobroma cacao)",
    maxHumidityPct: 70.0,
    minTempC: 12.0,
    maxTempC: 45.0,
    maxYieldBps: 8500, // 85% max apos beneficiamento/torra
    alertNote: "Umidade > 70% em amêndoas secas favorece mofo e perda de qualidade aromática.",
  },
  "oleo-andiroba": {
    label: "Óleo de Andiroba (Carapa guianensis)",
    maxHumidityPct: 85.0,
    minTempC: 15.0,
    maxTempC: 40.0,
    maxYieldBps: 4500, // 45% max de extracao de oleo das sementes
    alertNote: "Temperatura > 40°C acelera oxidação lipídica do óleo vegetal.",
  },
  "bovino-vivo": {
    label: "Pecuária Sustentável — Gado Vivo (SRBIPA / Selo Verde)",
    maxHumidityPct: 95.0,
    minTempC: 15.0,
    maxTempC: 36.0,
    maxThi: 78.0, // Indice de Temperatura e Umidade (ITU/THI) para bem-estar bovino em balsa boiadeira
    maxYieldBps: 10000, // Balanco de massa/cabecas: nunca podem chegar mais animais/kg do que embarcaram
    alertNote: "ITU (estresse térmico bovino) > 78 exige ventilação/hidratação na balsa boiadeira. Obrigatório CAR, GTA e brincos SRBIPA.",
  },
  "carne-bovina-resfriada": {
    label: "Carne Bovina Exportação (SIF / Cadeia Fria EUDR)",
    maxHumidityPct: 95.0,
    minTempC: -2.0,
    maxTempC: 4.0,
    maxYieldBps: 5600, // Rendimento medio de carcaca/desossa max 56% (impede lavagem de carne ilegal)
    alertNote: "Cadeia fria estrita de -2°C a +4°C até o contêiner refrigerado no porto. Rendimento máx. frigorífico: 56%.",
  },
};

/**
 * Calcula o Indice de Temperatura e Umidade (ITU / THI) para bem-estar animal bovino:
 * ITU = 0.8 * T + (UR / 100) * (T - 14.4) + 46.4
 */
function calcBovineThi(tempC, humPct) {
  return Number((0.8 * tempC + (humPct / 100) * (tempC - 14.4) + 46.4).toFixed(1));
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Codifica/Decodifica payload binario compacto de 24 bytes para LoRaWAN AU915 (SF10-SF12 limite ~51 bytes).
 * Layout Big-Endian (24 bytes):
 *   [0..1]   int16  temp_c * 100
 *   [2..3]   uint16 humidity_pct * 100
 *   [4..5]   uint16 battery_mv
 *   [6]      uint8  flags (bit 0 = seal_intact)
 *   [7]      uint8  version (0x01)
 *   [8..11]  int32  lat * 1e6
 *   [12..15] int32  lng * 1e6
 *   [16..19] uint32 unix_timestamp_sec
 *   [20..23] uint32 nonce
 */
function encodeCompactLoRaPayload(obj) {
  const buf = Buffer.alloc(24);
  buf.writeInt16BE(Math.round(Number(obj.temperature_c) * 100), 0);
  buf.writeUInt16BE(Math.max(0, Math.round(Number(obj.humidity_pct) * 100)), 2);
  buf.writeUInt16BE(Math.max(0, Math.round(Number(obj.battery_mv ?? 3000))), 4);
  buf.writeUInt8(obj.seal_intact === false ? 0x00 : 0x01, 6);
  buf.writeUInt8(0x01, 7);
  buf.writeInt32BE(Math.round(Number(obj.lat ?? 0) * 1e6), 8);
  buf.writeInt32BE(Math.round(Number(obj.lng ?? 0) * 1e6), 12);
  const tsSec = Math.floor(new Date(obj.measured_at || Date.now()).getTime() / 1000);
  buf.writeUInt32BE(tsSec, 16);
  buf.writeUInt32BE(Number(obj.nonce ?? 0), 20);
  return buf;
}

function decodeCompactLoRaPayload(input, encoding = "hex") {
  const clean = String(input || "").replace(/^0x/i, "").trim();
  const buf = Buffer.from(clean, encoding === "base64" ? "base64" : "hex");
  if (buf.length !== 24) {
    throw new Error(`Payload binário LoRa deve ter exatamente 24 bytes (recebido ${buf.length} bytes).`);
  }
  const version = buf.readUInt8(7);
  if (version !== 1) {
    throw new Error(`Versão de frame LoRa não suportada: ${version}`);
  }
  const tsSec = buf.readUInt32BE(16);
  return {
    temperature_c: Number((buf.readInt16BE(0) / 100).toFixed(2)),
    humidity_pct: Number((buf.readUInt16BE(2) / 100).toFixed(2)),
    battery_mv: buf.readUInt16BE(4),
    seal_intact: (buf.readUInt8(6) & 0x01) === 1,
    lat: Number((buf.readInt32BE(8) / 1e6).toFixed(6)),
    lng: Number((buf.readInt32BE(12) / 1e6).toFixed(6)),
    measured_at: new Date(tsSec * 1000).toISOString(),
    nonce: buf.readUInt32BE(20),
    frame_bytes: 24,
  };
}

/**
 * Validacao das Camadas 3, 4 e 5 (Plausibilidade Fisica, Lacre e Regras da Bioeconomia).
 * Reutilizada tanto na ingestao individual quanto na ancoragem em lote Merkle.
 */
function validatePhysicalAndDomain({ readingPayload, lotRow, lastReading }) {
  const checks = [];
  let rejected = false;
  let hasAlert = false;
  const reasons = [];

  const temp = Number(readingPayload.temperature_c);
  const hum = Number(readingPayload.humidity_pct);
  const bat = Number(readingPayload.battery_mv ?? 3000);

  if (Number.isNaN(temp) || temp < -40 || temp > 125 || Number.isNaN(hum) || hum < 0 || hum > 100) {
    checks.push({
      layer: "3. Plausibilidade Física (SHT40)",
      status: "FAIL",
      detail: `Valor fora da faixa física do sensor SHT40 (T=${temp}°C, UR=${hum}%). Sensor defeituoso ou dado forjado.`,
    });
    rejected = true;
    reasons.push("Leitura fora da faixa física do sensor");
  } else if (bat < 1800 || bat > 4500) {
    checks.push({
      layer: "3. Plausibilidade Física (Bateria)",
      status: "WARN",
      detail: `Tensão de bateria anômala (${bat} mV).`,
    });
    hasAlert = true;
    reasons.push(`Bateria crítica/anômala (${bat} mV)`);
  } else {
    let physDetail = `T=${temp}°C, UR=${hum}%, Bateria=${bat} mV dentro dos limites físicos.`;
    let physStatus = "PASS";

    if (lastReading) {
      const dtSec = Math.max(
        1,
        (new Date(readingPayload.measured_at).getTime() - new Date(lastReading.measured_at).getTime()) / 1000
      );
      if (dtSec > 0 && dtSec < 3600) {
        const rateTempPerMin = Math.abs(temp - Number(lastReading.temperature_c)) / (dtSec / 60);
        if (rateTempPerMin > 15) {
          physStatus = "WARN";
          physDetail = `Taxa de variação térmica suspeita (${rateTempPerMin.toFixed(1)} °C/min) — possível remoção da tag da carga.`;
          hasAlert = true;
          reasons.push("Gradiente térmico anômalo");
        }
      }
      if (
        readingPayload.lat != null &&
        readingPayload.lng != null &&
        lastReading.lat != null &&
        lastReading.lng != null &&
        dtSec > 10
      ) {
        const distKm = haversineKm(
          Number(lastReading.lat),
          Number(lastReading.lng),
          Number(readingPayload.lat),
          Number(readingPayload.lng)
        );
        const speedKmh = distKm / (dtSec / 3600);
        if (speedKmh > 140) {
          physStatus = "WARN";
          physDetail = `Velocidade implausível entre pontos (${speedKmh.toFixed(0)} km/h em ${distKm.toFixed(1)} km) — possível GPS spoofing.`;
          hasAlert = true;
          reasons.push("Velocidade geográfica implausível (possível GPS spoofing)");
        }
      }
    }

    checks.push({
      layer: "3. Plausibilidade Física",
      status: physStatus,
      detail: physDetail,
    });
  }

  // Camada 4: Lacre Fisico
  const sealIntact = readingPayload.seal_intact !== false;
  if (!sealIntact) {
    checks.push({
      layer: "4. Lacre Físico (Tamper Switch)",
      status: "WARN",
      detail: "LACRE VIOLADO! Circuito de continuidade/reed switch registrou abertura da saca ou caixa.",
    });
    hasAlert = true;
    reasons.push("Violação de lacre físico detectada pela tag");
  } else {
    checks.push({
      layer: "4. Lacre Físico (Tamper Switch)",
      status: "PASS",
      detail: "Lacre físico intacto no momento da medição.",
    });
  }

  // Camada 5: Regras da Bioeconomia e Pecuaria Sustentavel (inclui ITU/THI bovino)
  const rule = PRODUCT_RULES[lotRow.product_type] || PRODUCT_RULES["castanha-do-para"];
  const qualityIssues = [];
  let thiValue = null;
  if (rule.maxThi != null) {
    thiValue = calcBovineThi(temp, hum);
    if (thiValue > rule.maxThi) {
      qualityIssues.push(`ITU bovino ${thiValue} > limite ${rule.maxThi} (estresse térmico no transporte)`);
    }
  }
  if (hum > rule.maxHumidityPct) qualityIssues.push(`UR ${hum}% > limite ${rule.maxHumidityPct}%`);
  if (temp > rule.maxTempC) qualityIssues.push(`T ${temp}°C > máximo ${rule.maxTempC}°C`);
  if (temp < rule.minTempC) qualityIssues.push(`T ${temp}°C < mínimo ${rule.minTempC}°C`);

  if (qualityIssues.length > 0) {
    checks.push({
      layer: "5. Conformidade Bioeconomia / Pecuária",
      status: "WARN",
      detail: `${qualityIssues.join("; ")}. ${rule.alertNote}`,
    });
    hasAlert = true;
    reasons.push(`Alerta de qualidade: ${qualityIssues.join(", ")}`);
  } else {
    checks.push({
      layer: "5. Conformidade Bioeconomia / Pecuária",
      status: "PASS",
      detail: `Dentro dos parâmetros seguros para ${rule.label}${thiValue != null ? ` (ITU=${thiValue} — conforto térmico OK)` : ""}.`,
    });
  }

  return { checks, rejected, hasAlert, reasons };
}

async function validateTelemetryPacket({ packet, tagRow, lotRow, lastReading }) {
  const checks = [];
  let rejected = false;
  let hasAlert = false;
  const reasons = [];

  const readingPayload = packet.payload;
  const nonce = Number(packet.nonce);
  const signature = packet.signature;
  const dadosHash = hashObject(readingPayload);

  // Camada 1: Criptografia e Identidade do Hardware
  const sigCheck = verifyTagSignatureLocal(dadosHash, nonce, signature);
  if (!sigCheck.valid || !sigCheck.recovered) {
    checks.push({
      layer: "1. Criptografia ECDSA",
      status: "FAIL",
      detail: "Assinatura criptográfica malformada ou inválida.",
    });
    rejected = true;
    reasons.push("Assinatura ECDSA inválida");
  } else if (sigCheck.recovered.toLowerCase() !== tagRow.eth_address.toLowerCase()) {
    checks.push({
      layer: "1. Criptografia ECDSA",
      status: "FAIL",
      detail: `Assinante recuperado (${sigCheck.recovered}) não corresponde à chave pública da tag (${tagRow.eth_address}).`,
    });
    rejected = true;
    reasons.push("Assinatura não pertence à tag cadastrada (possível spoofing/clone)");
  } else {
    checks.push({
      layer: "1. Criptografia ECDSA",
      status: "PASS",
      detail: `Assinatura verificada para a chave pública ${sigCheck.recovered}.`,
    });
  }

  const contract = getContract();
  const onchainNonce = Number(await contract.nonceTag(tagRow.eth_address));
  const onchainLot = await contract.tagDoLote(tagRow.eth_address);

  if (onchainLot === "0x0000000000000000000000000000000000000000000000000000000000000000") {
    checks.push({
      layer: "1b. Registro On-Chain",
      status: "FAIL",
      detail: "Tag não vinculada ou revogada no contrato inteligente.",
    });
    rejected = true;
    reasons.push("Tag revogada ou não vinculada na blockchain");
  } else if (onchainLot.toLowerCase() !== lotRow.onchain_id.toLowerCase()) {
    checks.push({
      layer: "1b. Registro On-Chain",
      status: "FAIL",
      detail: "Tag está vinculada a outro lote no contrato inteligente.",
    });
    rejected = true;
    reasons.push("Divergência de vínculo tag/lote na blockchain");
  } else if (nonce !== onchainNonce) {
    checks.push({
      layer: "1b. Anti-Replay (Nonce)",
      status: "FAIL",
      detail: `Nonce recebido (${nonce}) difere do esperado on-chain (${onchainNonce}). Possível ataque de replay.`,
    });
    rejected = true;
    reasons.push(`Nonce inválido (esperado ${onchainNonce}, recebido ${nonce})`);
  } else {
    checks.push({
      layer: "1b. Anti-Replay (Nonce)",
      status: "PASS",
      detail: `Nonce sequencial #${nonce} validado contra o contrato inteligente.`,
    });
  }

  // Camada 2: Cadeia de Hashes Local
  const expectedPrev = tagRow.last_hash;
  if (readingPayload.prev_hash && expectedPrev && readingPayload.prev_hash !== expectedPrev) {
    checks.push({
      layer: "2. Cadeia Local (Hash Chain)",
      status: "WARN",
      detail: "prev_hash diverge do último registro conhecido — possível omissão de leituras intermediárias.",
    });
    hasAlert = true;
    reasons.push("Quebra na cadeia de hashes local");
  } else {
    checks.push({
      layer: "2. Cadeia Local (Hash Chain)",
      status: "PASS",
      detail: "Encadeamento criptográfico com a leitura anterior íntegro.",
    });
  }

  // Camadas 3, 4 e 5
  const phys = validatePhysicalAndDomain({ readingPayload, lotRow, lastReading });
  checks.push(...phys.checks);
  if (phys.rejected) rejected = true;
  if (phys.hasAlert) hasAlert = true;
  reasons.push(...phys.reasons);

  const outcome = rejected ? "rejeitado" : hasAlert ? "alerta" : "validado";

  return {
    outcome,
    rejected,
    hasAlert,
    dadosHash,
    checks,
    summary: reasons.length ? reasons.join(" | ") : "Todas as 5 camadas validadas com sucesso.",
  };
}

module.exports = {
  PRODUCT_RULES,
  calcBovineThi,
  validateTelemetryPacket,
  validatePhysicalAndDomain,
  encodeCompactLoRaPayload,
  decodeCompactLoRaPayload,
};
