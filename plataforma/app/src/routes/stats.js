const express = require("express");
const { pool } = require("../db");
const { getChainStatus } = require("../blockchain");
const { seedDemoData } = require("../seed");

const router = express.Router();

router.get("/stats", async (req, res, next) => {
  try {
    const [lotsRes, evRes, tagsRes, alertRes, rejRes, chain] = await Promise.all([
      pool.query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'ativo')::int AS active FROM lots"),
      pool.query("SELECT COUNT(*)::int AS total FROM events"),
      pool.query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'vinculada')::int AS bound FROM hardware_tags"),
      pool.query("SELECT COUNT(*)::int AS total FROM telemetry_readings WHERE validation_status = 'alerta'"),
      pool.query("SELECT COUNT(*)::int AS total FROM validation_logs WHERE outcome = 'rejeitado'"),
      getChainStatus(),
    ]);

    res.json({
      lots: lotsRes.rows[0],
      events: evRes.rows[0],
      tags: tagsRes.rows[0],
      alerts: alertRes.rows[0].total,
      rejectedAttempts: rejRes.rows[0].total,
      blockchain: chain,
    });
  } catch (err) {
    next(err);
  }
});

// Recria dados de demonstração (útil para apresentações à banca/orientador)
router.post("/demo/reset", async (req, res, next) => {
  try {
    await seedDemoData({ force: true });
    res.json({ message: "Dados de demonstração recriados e ancorados na blockchain." });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
