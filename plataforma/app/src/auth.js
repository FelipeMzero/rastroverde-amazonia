const crypto = require("crypto");

const JWT_SECRET = process.env.JWT_SECRET || "rastroverde-ufopa-2026-secret";

// Contas organizacionais pre-configuradas (cada uma mapeada a uma carteira on-chain distinta!)
const USERS = [
  {
    id: "usr-admin",
    email: "admin@rastroverde.ufopa.br",
    passwordHash: hashPass("ufopa2026"),
    name: "Admin UFOPA",
    org: "UFOPA — Coordenação de Pesquisa",
    role: "admin",
  },
  {
    id: "usr-coop",
    email: "coop@ceqmo.org.br",
    passwordHash: hashPass("coop2026"),
    name: "Agente Cooperativa CEQMO",
    org: "CEQMO — Quilombos de Oriximiná",
    role: "cooperativa",
  },
  {
    id: "usr-barco",
    email: "barco@amazoniabio.br",
    passwordHash: hashPass("barco2026"),
    name: "Comandante B/M Amazônia Bio I",
    org: "Transporte Fluvial Óbidos–Belém",
    role: "transportador",
  },
  {
    id: "usr-uba",
    email: "uba@cumina.org.br",
    passwordHash: hashPass("uba2026"),
    name: "Técnico UBA Boa Vista",
    org: "UBA Boa Vista do Cuminã",
    role: "uba",
  },
];

function hashPass(raw) {
  return crypto.createHash("sha256").update(`rv:${raw}`).digest("hex");
}

function b64url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function signJwt(payload, expiresSec = 86400) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + expiresSec }));
  const sig = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${header}.${body}`)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expected = crypto
      .createHmac("sha256", JWT_SECRET)
      .update(`${header}.${body}`)
      .digest("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const payload = JSON.parse(Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function authenticate(email, password) {
  const user = USERS.find((u) => u.email.toLowerCase() === String(email || "").toLowerCase());
  if (!user) return null;
  if (user.passwordHash !== hashPass(String(password || ""))) return null;
  return publicUser(user);
}

function findUserByRole(role) {
  const u = USERS.find((x) => x.role === role);
  return u ? publicUser(u) : null;
}

function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, org: u.org, role: u.role };
}

function listDemoAccounts() {
  return USERS.map((u) => ({
    email: u.email,
    name: u.name,
    org: u.org,
    role: u.role,
  }));
}

function attachUser(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (token) {
    const decoded = verifyJwt(token);
    if (decoded) req.user = decoded;
  }
  // Fallback explicito para modo demo aberto caso o cliente nao envie token (assume admin apenas se DEMO_MODE != false e rota nao estritamente protegida)
  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Autenticação JWT obrigatória para esta ação." });
    }
    if (allowedRoles.length && !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Perfil '${req.user.role}' não tem permissão. Requerido: ${allowedRoles.join(" ou ")}.`,
      });
    }
    next();
  };
}

module.exports = {
  signJwt,
  verifyJwt,
  authenticate,
  findUserByRole,
  listDemoAccounts,
  attachUser,
  requireRole,
};
