const express = require("express");
const { ethers } = require("ethers");
const {
  getContract,
  hashObject,
  toBytes32Label,
  signReadingAsTag,
  signMerkleRootAsTag,
} = require("../blockchain");
const { buildMerkleTree, getMerkleProof } = require("../merkle");

const router = express.Router();
let lastBenchmark = null;

/**
 * Executa benchmark real on-chain comparando:
 *  A) Ancoragem Individual (N transacoes) vs
 *  B) Ancoragem Merkle Batch (1 unica transacao + verificacao de Merkle Proof on-chain)
 */
router.post("/run", async (req, res, next) => {
  try {
    const count = Math.max(5, Math.min(40, Number(req.body?.count) || 15));
    const contract = getContract("admin");
    const runId = `BENCH-${Date.now()}`;
    const lotId = toBytes32Label(runId);

    // Cria lote efemero on-chain (nao polui tabela de lotes de producao no Postgres)
    await (await contract.criarLote(lotId, toBytes32Label("castanha-do-para"), ethers.ZeroHash, 500000n)).wait();
    const tagWallet = ethers.Wallet.createRandom();
    await (await contract.vincularTag(tagWallet.address, lotId)).wait();

    // Gera N leituras sinteticas
    const leaves = [];
    for (let i = 0; i < count; i++) {
      leaves.push(
        hashObject({
          runId,
          seq: i,
          t: Number((27 + (i % 5) * 0.4).toFixed(1)),
          ur: Number((62 + (i % 8) * 1.8).toFixed(1)),
        })
      );
    }

    // 1) Benchmark Individual (N transacoes)
    let nonce = Number(await contract.nonceTag(tagWallet.address));
    const indivLatencies = [];
    const tIndStart = performance.now();
    for (let i = 0; i < count; i++) {
      const t0 = performance.now();
      const { signature } = await signReadingAsTag(tagWallet.privateKey, leaves[i], nonce);
      const tx = await contract.registrarLeituraAssinada(leaves[i], BigInt(nonce), signature);
      await tx.wait();
      indivLatencies.push(Number((performance.now() - t0).toFixed(2)));
      nonce++;
    }
    const indivTotalMs = Number((performance.now() - tIndStart).toFixed(2));

    // 2) Benchmark Merkle Batch (1 unica transacao!)
    const tMerkleStart = performance.now();
    const tree = buildMerkleTree(leaves);
    const { signature: merkleSig } = await signMerkleRootAsTag(
      tagWallet.privateKey,
      tree.root,
      count,
      nonce
    );
    const mTx = await contract.ancorarLoteMerkle(tree.root, count, BigInt(nonce), merkleSig);
    const mRc = await mTx.wait();
    const merkleTotalMs = Number((performance.now() - tMerkleStart).toFixed(2));

    // Verifica 1 prova Merkle diretamente no Smart Contract (view call)
    const sampleProof = getMerkleProof(tree, Math.floor(count / 2));
    const proofVerifiedOnChain = await contract.verificarProvaMerkle(
      leaves[Math.floor(count / 2)],
      sampleProof,
      tree.root
    );

    const sortedLat = [...indivLatencies].sort((a, b) => a - b);
    const p95 = sortedLat[Math.min(sortedLat.length - 1, Math.floor(sortedLat.length * 0.95))];

    lastBenchmark = {
      runId,
      executedAt: new Date().toISOString(),
      readingsCount: count,
      individual: {
        txCount: count,
        totalMs: indivTotalMs,
        avgMsPerReading: Number((indivTotalMs / count).toFixed(2)),
        p95Ms: p95,
        throughputReadingsPerSec: Number(((count / indivTotalMs) * 1000).toFixed(1)),
      },
      merkleBatch: {
        txCount: 1,
        totalMs: merkleTotalMs,
        avgMsPerReading: Number((merkleTotalMs / count).toFixed(2)),
        throughputReadingsPerSec: Number(((count / merkleTotalMs) * 1000).toFixed(1)),
        merkleRoot: tree.root,
        txHash: mRc.hash,
        proofLength: sampleProof.length,
        proofVerifiedOnChain: Boolean(proofVerifiedOnChain),
      },
      comparison: {
        txReductionPct: Number((((count - 1) / count) * 100).toFixed(1)),
        speedupFactor: Number((indivTotalMs / Math.max(1, merkleTotalMs)).toFixed(2)),
      },
    };

    res.json(lastBenchmark);
  } catch (err) {
    next(err);
  }
});

router.get("/last", (req, res) => {
  res.json({ benchmark: lastBenchmark });
});

router.get("/csv", (req, res) => {
  if (!lastBenchmark) {
    return res.status(404).json({ error: "Execute o benchmark primeiro (POST /api/benchmark/run)." });
  }
  const b = lastBenchmark;
  const csv = [
    "modo,leituras,transacoes_onchain,tempo_total_ms,ms_por_leitura,vazao_leituras_seg,reducao_tx_pct,prova_merkle_onchain",
    `Individual,${b.readingsCount},${b.individual.txCount},${b.individual.totalMs},${b.individual.avgMsPerReading},${b.individual.throughputReadingsPerSec},0,N/A`,
    `MerkleBatch,${b.readingsCount},${b.merkleBatch.txCount},${b.merkleBatch.totalMs},${b.merkleBatch.avgMsPerReading},${b.merkleBatch.throughputReadingsPerSec},${b.comparison.txReductionPct},${b.merkleBatch.proofVerifiedOnChain}`,
  ].join("\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="benchmark_${b.runId}.csv"`);
  res.send(csv);
});

module.exports = router;
