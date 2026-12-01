const path = require("path");
const express = require("express");
const cors = require("cors");
const { initDb } = require("./db");
const { initBlockchain } = require("./blockchain");
const { seedDemoData } = require("./seed");
const { attachUser } = require("./auth");

const authRoutes = require("./routes/auth");
const lotsRoutes = require("./routes/lots");
const hardwareRoutes = require("./routes/hardware");
const statsRoutes = require("./routes/stats");
const dockerRoutes = require("./routes/docker");
const voyageRoutes = require("./routes/voyage");
const benchmarkRoutes = require("./routes/benchmark");
const analyticsRoutes = require("./routes/analytics");

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(attachUser);

// Arquivos estaticos do frontend + PWA
app.use(express.static(path.join(__dirname, "../public")));

// API REST
app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "rastroverde-platform", time: new Date().toISOString() });
});

app.use("/api/auth", authRoutes);
app.use("/api", statsRoutes);
app.use("/api/lots", lotsRoutes);
app.use("/api/hardware", hardwareRoutes);
app.use("/api/docker", dockerRoutes);
app.use("/api/voyage", voyageRoutes);
app.use("/api/benchmark", benchmarkRoutes);
app.use("/api/analytics", analyticsRoutes);

app.use((err, req, res, next) => {
  console.error("[api-error]", err);
  const message =
    err.shortMessage || err.reason || err.message || "Erro interno do servidor";
  res.status(err.status || 500).json({ error: message });
});

async function bootstrap() {
  await initDb();
  await initBlockchain();
  if (process.env.AUTO_SEED !== "false") {
    await seedDemoData();
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[server] Plataforma RastroVerde rodando em http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error("[fatal] Falha ao iniciar plataforma:", err);
  process.exit(1);
});
