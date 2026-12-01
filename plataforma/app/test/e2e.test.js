const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { buildMerkleTree, getMerkleProof, verifyMerkleProof } = require("../src/merkle");
const { encodeCompactLoRaPayload, decodeCompactLoRaPayload, calcBovineThi } = require("../src/validator");
const { hashObject } = require("../src/blockchain");

const BASE = process.env.TEST_BASE_URL || "http://localhost:3000";

async function req(path, method = "GET", body, token) {
  const headers = { "content-type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: r.status, json, text };
}

describe("Unit: Merkle Tree & LoRa 24B Binary Codec", () => {
  it("constroi arvore Merkle pair-sorted e valida todas as provas", () => {
    const leaves = ["a", "b", "c", "d", "e"].map((x) => hashObject({ x }));
    const tree = buildMerkleTree(leaves);
    assert.ok(tree.root.startsWith("0x") && tree.root.length === 66);
    for (let i = 0; i < leaves.length; i++) {
      const proof = getMerkleProof(tree, i);
      assert.equal(verifyMerkleProof(leaves[i], proof, tree.root), true);
    }
    assert.equal(verifyMerkleProof(hashObject({ x: "falso" }), getMerkleProof(tree, 0), tree.root), false);
  });

  it("codifica e decodifica frame binario LoRa de exatamente 24 bytes", () => {
    const original = {
      temperature_c: -21.45,
      humidity_pct: 78.32,
      battery_mv: 2975,
      seal_intact: false,
      lat: -1.918512,
      lng: -55.518034,
      measured_at: "2026-12-01T15:00:00.000Z",
      nonce: 42,
    };
    const buf = encodeCompactLoRaPayload(original);
    assert.equal(buf.length, 24);
    const decoded = decodeCompactLoRaPayload(buf.toString("hex"), "hex");
    assert.equal(decoded.temperature_c, original.temperature_c);
    assert.equal(decoded.humidity_pct, original.humidity_pct);
    assert.equal(decoded.battery_mv, original.battery_mv);
    assert.equal(decoded.seal_intact, false);
    assert.equal(decoded.lat, original.lat);
    assert.equal(decoded.lng, original.lng);
    assert.equal(decoded.nonce, 42);
  });

  it("calcula corretamente o ITU bovino (bem-estar animal em balsa boiadeira)", () => {
    assert.ok(calcBovineThi(25.0, 70.0) < 75); // conforto termico
    assert.ok(calcBovineThi(33.5, 82.0) > 78); // estresse termico critico
  });
});

describe("E2E: Plataforma RastroVerde em Docker (se servidor ativo)", async () => {
  let serverUp = false;
  try {
    const h = await req("/api/health");
    serverUp = h.status === 200 && h.json.ok;
  } catch {
    serverUp = false;
  }

  it("RBAC JWT: login com perfis organizacionais e bloqueio sem token em rota admin", async (t) => {
    if (!serverUp) return t.skip("Servidor Docker nao esta rodando em " + BASE);
    const noAuth = await req("/api/docker/containers/rastroverde-postgres/restart", "POST");
    assert.equal(noAuth.status, 401);

    const loginCoop = await req("/api/auth/login", "POST", {
      email: "coop@ceqmo.org.br",
      password: "coop2026",
    });
    assert.equal(loginCoop.status, 200);
    assert.equal(loginCoop.json.user.role, "cooperativa");

    const forbiddenCoop = await req(
      "/api/docker/containers/rastroverde-postgres/restart",
      "POST",
      null,
      loginCoop.json.token
    );
    assert.equal(forbiddenCoop.status, 403);
  });

  it("Docker Engine API conectada ao vivo com 3 containers", async (t) => {
    if (!serverUp) return t.skip("Servidor Docker nao esta rodando");
    const dk = await req("/api/docker/status");
    assert.equal(dk.status, 200);
    assert.equal(dk.json.connected, true);
    assert.equal(dk.json.containers.length, 3);
  });

  it("Balanco de Massa bloqueia tentativa de lavagem de carga (600 kg a partir de 420 kg)", async (t) => {
    if (!serverUp) return t.skip("Servidor Docker nao esta rodando");
    const lots = (await req("/api/lots")).json.lots;
    const castLot = lots.find((l) => l.product_type === "castanha-do-para" && l.status === "ativo");
    assert.ok(castLot);

    const fraud = await req("/api/lots/transform", "POST", {
      input_codes: [castLot.code],
      output_code: `FRAUDE-${Date.now()}`,
      output_product_type: "castanha-do-para",
      output_weight_kg: 600,
    });
    assert.equal(fraud.status, 422);
    assert.match(fraud.json.error, /Balanço de Massa/i);
  });

  it("Exportacao EUDR retorna Due Diligence Statement + GeoJSON Polygon + Auditoria INTEGRO", async (t) => {
    if (!serverUp) return t.skip("Servidor Docker nao esta rodando");
    const lots = (await req("/api/lots")).json.lots;
    const castLot = lots.find((l) => l.product_type === "castanha-do-para");
    const dds = await req(`/api/lots/${encodeURIComponent(castLot.code)}/eudr-export`);
    assert.equal(dds.status, 200);
    assert.equal(dds.json.regulation, "EU Deforestation Regulation (EU) 2023/1115");
    assert.equal(dds.json.geolocation.hasPolygon, true);
    assert.equal(dds.json.blockchainAudit.overallStatus, "INTEGRO");
  });

  it("Merkle Batch (5 leituras -> 1 TX) + Frame LoRa 24B + Auditoria INTEGRO", async (t) => {
    if (!serverUp) return t.skip("Servidor Docker nao esta rodando");
    const merkle = await req("/api/hardware/simulate", "POST", {
      tag_uid: "TAG-BLE-ORX01",
      scenario: "merkle_batch",
    });
    assert.equal(merkle.status, 200);
    assert.equal(merkle.json.merkleBatch.syncedCount, 5);
    assert.equal(merkle.json.merkleBatch.txCount, 1);
    assert.equal(merkle.json.merkleBatch.txSaved, 4);

    const lora = await req("/api/hardware/simulate", "POST", {
      tag_uid: "TAG-BLE-ORX01",
      scenario: "lora_binario_24b",
    });
    assert.equal(lora.status, 200);
    assert.equal(lora.json.frameBytes, 24);
    assert.equal(lora.json.hexFrame.length, 48);

    const lots = (await req("/api/lots")).json.lots;
    const castLot = lots.find((l) => l.product_type === "castanha-do-para");
    const audit = await req(`/api/lots/${encodeURIComponent(castLot.code)}/audit`);
    assert.equal(audit.json.overallStatus, "INTEGRO");
  });

  it("Benchmark On-Chain Individual vs Merkle Batch + Exportacao CSV", async (t) => {
    if (!serverUp) return t.skip("Servidor Docker nao esta rodando");
    const b = await req("/api/benchmark/run", "POST", { count: 10 });
    assert.equal(b.status, 200);
    assert.equal(b.json.individual.txCount, 10);
    assert.equal(b.json.merkleBatch.txCount, 1);
    assert.equal(b.json.merkleBatch.proofVerifiedOnChain, true);
    assert.equal(b.json.comparison.txReductionPct, 90);

    const csv = await req("/api/benchmark/csv");
    assert.equal(csv.status, 200);
    assert.match(csv.text, /MerkleBatch,10,1/);
  });

  it("PWA manifest, Service Worker, Outfit font e zero emojis", async (t) => {
    if (!serverUp) return t.skip("Servidor Docker nao esta rodando");
    for (const p of ["/manifest.json", "/sw.js", "/pwa.js", "/icons.js", "/voyage.js"]) {
      const r = await req(p);
      assert.equal(r.status, 200, `${p} deve retornar 200`);
    }
    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const p of ["/", "/app.js", "/lote.js", "/voyage.js", "/pwa.js", "/icons.js"]) {
      const r = await req(p);
      assert.equal(emojiRegex.test(r.text), false, `Sem emojis em ${p}`);
    }
  });

  it("Pecuaria Sustentavel, Analytics de Exportacao, Medias de Viagem e Certificado PDF", async (t) => {
    if (!serverUp) return t.skip("Servidor Docker nao esta rodando");
    const an = await req("/api/analytics/overview");
    assert.equal(an.status, 200);
    assert.ok(an.json.logistics.avgTravelHours > 0, "Tempo medio de viagem calculado");
    assert.ok(an.json.logistics.routeAverages.length >= 2, "Medias por rota fluvial populadas");
    assert.ok(an.json.livestock.totalCattleHeads >= 60, "Cabecas SRBIPA contabilizadas");
    assert.ok(an.json.livestock.totalIndirectFarms >= 2, "Fornecedores indiretos contabilizados");

    const bovLot = an.json.lots.find((l) => l.productType === "bovino-vivo");
    assert.ok(bovLot, "Lote bovino piloto presente no painel de exportacao");
    assert.equal(bovLot.readinessStatus, "APTO");
    assert.equal(bovLot.score, 100);

    const cert = await req(`/api/lots/${encodeURIComponent(bovLot.code)}/export-report`);
    assert.equal(cert.status, 200);
    assert.match(cert.text, /Certificado de Origem/);
    assert.match(cert.text, /Fornecedores Indiretos/);
  });
});
