const express = require("express");
const {
  authenticate,
  findUserByRole,
  listDemoAccounts,
  signJwt,
} = require("../auth");
const { getRoleWalletAddress } = require("../blockchain");

const router = express.Router();

// Lista perfis organizacionais disponiveis (sem senhas) + carteira blockchain de cada um
router.get("/profiles", (req, res) => {
  const profiles = listDemoAccounts().map((p) => ({
    ...p,
    walletAddress: getRoleWalletAddress(p.role),
  }));
  res.json({
    demoMode: process.env.DEMO_MODE !== "false",
    profiles,
  });
});

// Login padrao com email e senha
router.post("/login", (req, res) => {
  const { email, password } = req.body || {};
  const user = authenticate(email, password);
  if (!user) {
    return res.status(401).json({ error: "Credenciais inválidas." });
  }
  const token = signJwt(user);
  res.json({
    token,
    user: { ...user, walletAddress: getRoleWalletAddress(user.role) },
  });
});

// Troca rapida de perfil organizacional (habilitada apenas em DEMO_MODE para apresentacoes ao orientador!)
router.post("/demo-switch", (req, res) => {
  if (process.env.DEMO_MODE === "false") {
    return res.status(403).json({ error: "Troca rápida desabilitada fora do DEMO_MODE." });
  }
  const { role = "admin" } = req.body || {};
  const user = findUserByRole(role);
  if (!user) return res.status(404).json({ error: "Perfil não encontrado." });
  const token = signJwt(user);
  res.json({
    token,
    user: { ...user, walletAddress: getRoleWalletAddress(user.role) },
  });
});

router.get("/me", (req, res) => {
  if (!req.user) return res.json({ authenticated: false, user: null });
  res.json({
    authenticated: true,
    user: { ...req.user, walletAddress: getRoleWalletAddress(req.user.role) },
  });
});

module.exports = router;
