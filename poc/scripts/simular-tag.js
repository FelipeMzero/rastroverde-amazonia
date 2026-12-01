// Demo: simula uma tag de baixo consumo numa saca de castanha.
// A tag mede umidade/temperatura, encadeia hashes localmente (sem internet) e assina.
// Depois um "gateway" (celular/barco) retransmite as leituras para a blockchain.
// Rodar: npx hardhat run scripts/simular-tag.js
const { ethers } = require("hardhat");

const id = (s) => ethers.id(s);

async function main() {
  const [cooperativa, gateway] = await ethers.getSigners();
  const c = await ethers.deployContract("Rastreio");
  const addr = await c.getAddress();
  const { chainId } = await ethers.provider.getNetwork();
  console.log("Contrato Rastreio:", addr);

  // 1) Cooperativa cria o lote com hash do ponto de origem (EUDR: 6 casas decimais)
  const origem = { tipo: "Point", coordinates: [-56.123456, -1.234567], comunidade: "pseudonimo-123" };
  const loteId = id("CASTANHA-TROMBETAS-2027-0001");
  await c.criarLote(loteId, id("castanha-do-para"), ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(origem))));

  // 2) Tag física: par de chaves "dentro do chip"
  const tag = ethers.Wallet.createRandom();
  await c.vincularTag(tag.address, loteId);
  console.log("Tag vinculada:", tag.address);

  // 3) Offline: tag registra 6 leituras (a cada 10 min) com cadeia de hashes
  let anterior = ethers.ZeroHash;
  const log = [];
  for (let i = 0; i < 6; i++) {
    const leitura = { ts: 1798000000 + i * 600, t: +(26 + Math.random() * 3).toFixed(1), ur: +(60 + i * 4).toFixed(1), prev: anterior };
    anterior = ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(leitura)));
    log.push({ leitura, hash: anterior });
  }

  // 4) Barco chega com sinal: gateway (qualquer conta) retransmite leituras assinadas pela tag
  for (let nonce = 0; nonce < log.length; nonce++) {
    const { leitura, hash } = log[nonce];
    const inner = ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "address", "bytes32", "uint256"], [chainId, addr, hash, nonce])
    );
    const sig = await tag.signMessage(ethers.getBytes(inner));
    await c.connect(gateway).registrarLeituraAssinada(hash, nonce, sig);
    const alerta = leitura.ur > 75 ? "  ⚠ UR > 75% (risco de aflatoxina)" : "";
    console.log(`leitura ${nonce}: t=${leitura.t}°C ur=${leitura.ur}% -> ancorada${alerta}`);
  }

  // 5) Auditor confere: recalcula hashes do log bruto e compara com a cadeia
  const total = Number(await c.totalEventos(loteId));
  let ok = true;
  for (let i = 0; i < total; i++) {
    const ev = await c.evento(loteId, i);
    const recalculado = ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(log[i].leitura)));
    if (ev.dadosHash !== recalculado || ev.autor !== tag.address) ok = false;
  }
  console.log(`\nAuditoria de ${total} eventos: ${ok ? "ÍNTEGRO ✔" : "DIVERGENTE ✘"}`);

  // 6) Fraude: alguém muda a umidade no banco de dados
  log[5].leitura.ur = 50;
  const ev5 = await c.evento(loteId, 5);
  const h = ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(log[5].leitura)));
  console.log(`Após adulterar a leitura 5 no banco: ${ev5.dadosHash === h ? "não detectado" : "ADULTERAÇÃO DETECTADA ✔"}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
