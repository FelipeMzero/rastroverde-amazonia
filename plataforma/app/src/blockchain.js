const fs = require("fs");
const { ethers } = require("ethers");

// Chaves padrao das contas #0..#3 do Hardhat local (APENAS para ambiente local/Docker; em producao configurar via env!)
const ROLE_KEYS = {
  admin:
    process.env.REGISTRAR_PRIVATE_KEY ||
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  cooperativa:
    process.env.COOP_PRIVATE_KEY ||
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  transportador:
    process.env.TRANSPORT_PRIVATE_KEY ||
    "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  uba:
    process.env.UBA_PRIVATE_KEY ||
    "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
};

let provider = null;
let roleWallets = {};
let roleContracts = {};
let deploymentInfo = null;

function canonicalize(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const sorted = {};
  for (const key of Object.keys(value).sort()) {
    sorted[key] = canonicalize(value[key]);
  }
  return sorted;
}

function canonicalStringify(obj) {
  return JSON.stringify(canonicalize(obj));
}

function hashObject(obj) {
  return ethers.keccak256(ethers.toUtf8Bytes(canonicalStringify(obj)));
}

function toBytes32Label(text) {
  return ethers.id(String(text));
}

async function waitForDeployment(filePath, retries = 40, delayMs = 1500) {
  for (let i = 0; i < retries; i++) {
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
        if (parsed.address && parsed.abi) return parsed;
      } catch (_) {}
    }
    if (i === retries - 1) {
      throw new Error(`Arquivo de deploy não encontrado em ${filePath}`);
    }
    console.log(`[blockchain] Aguardando deploy em ${filePath} (${i + 1}/${retries})...`);
    await new Promise((r) => setTimeout(r, delayMs));
  }
}

async function initBlockchain() {
  const rpcUrl = process.env.RPC_URL || "http://blockchain:8545";
  const deployFile = process.env.DEPLOYMENT_FILE || "/shared/deployment.json";

  deploymentInfo = await waitForDeployment(deployFile);
  // cacheTimeout: -1 evita cache de nonce do ethers v6 em redes automining (Hardhat/Besu)
  provider = new ethers.JsonRpcProvider(rpcUrl, undefined, { cacheTimeout: -1 });

  for (let i = 0; i < 20; i++) {
    try {
      await provider.getBlockNumber();
      break;
    } catch (err) {
      if (i === 19) throw err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  roleWallets = {};
  roleContracts = {};
  for (const [role, pk] of Object.entries(ROLE_KEYS)) {
    const w = new ethers.Wallet(pk, provider);
    roleWallets[role] = w;
    roleContracts[role] = new ethers.Contract(deploymentInfo.address, deploymentInfo.abi, w);
  }

  const code = await provider.getCode(deploymentInfo.address);
  if (code === "0x") {
    throw new Error(`Nenhum bytecode encontrado no endereço ${deploymentInfo.address}`);
  }

  console.log(
    `[blockchain] Conectado a ${rpcUrl} | Contrato Rastreio: ${deploymentInfo.address} | 4 carteiras RBAC carregadas.`
  );
}

function getContract(role = "admin") {
  const c = roleContracts[role] || roleContracts.admin;
  if (!c) throw new Error("Blockchain não inicializada");
  return c;
}

function getWallet(role = "admin") {
  const w = roleWallets[role] || roleWallets.admin;
  if (!w) throw new Error("Wallet não inicializada");
  return w;
}

function getRoleWalletAddress(role = "admin") {
  return (roleWallets[role] || roleWallets.admin)?.address || null;
}

function getProvider() {
  if (!provider) throw new Error("Provider não inicializado");
  return provider;
}

function getDeploymentInfo() {
  return deploymentInfo;
}

async function getChainStatus() {
  const blockNumber = await provider.getBlockNumber();
  const network = await provider.getNetwork();
  return {
    connected: true,
    rpcUrl: process.env.RPC_URL || "http://blockchain:8545",
    chainId: Number(network.chainId),
    blockNumber,
    contractAddress: deploymentInfo.address,
    registrarAddress: roleWallets.admin.address,
    roleWallets: Object.fromEntries(
      Object.entries(roleWallets).map(([r, w]) => [r, w.address])
    ),
    deployedAt: deploymentInfo.deployedAt,
  };
}

function buildTagInnerHash(dadosHash, nonce) {
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256", "address", "bytes32", "uint256"],
      [deploymentInfo.chainId, deploymentInfo.address, dadosHash, BigInt(nonce)]
    )
  );
}

function buildMerkleInnerHash(merkleRoot, count, nonce) {
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256", "address", "bytes32", "uint32", "uint256"],
      [deploymentInfo.chainId, deploymentInfo.address, merkleRoot, Number(count), BigInt(nonce)]
    )
  );
}

async function signReadingAsTag(privateKey, dadosHash, nonce) {
  const tagWallet = new ethers.Wallet(privateKey);
  const inner = buildTagInnerHash(dadosHash, nonce);
  const signature = await tagWallet.signMessage(ethers.getBytes(inner));
  return { signature, signerAddress: tagWallet.address };
}

async function signMerkleRootAsTag(privateKey, merkleRoot, count, nonce) {
  const tagWallet = new ethers.Wallet(privateKey);
  const inner = buildMerkleInnerHash(merkleRoot, count, nonce);
  const signature = await tagWallet.signMessage(ethers.getBytes(inner));
  return { signature, signerAddress: tagWallet.address };
}

function verifyTagSignatureLocal(dadosHash, nonce, signature) {
  try {
    const inner = buildTagInnerHash(dadosHash, nonce);
    const recovered = ethers.verifyMessage(ethers.getBytes(inner), signature);
    return { valid: true, recovered };
  } catch (err) {
    return { valid: false, recovered: null, error: err.message };
  }
}

module.exports = {
  initBlockchain,
  getContract,
  getProvider,
  getWallet,
  getRoleWalletAddress,
  getDeploymentInfo,
  getChainStatus,
  canonicalStringify,
  hashObject,
  toBytes32Label,
  buildTagInnerHash,
  buildMerkleInnerHash,
  signReadingAsTag,
  signMerkleRootAsTag,
  verifyTagSignatureLocal,
};
