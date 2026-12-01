const { expect } = require("chai");
const { ethers } = require("hardhat");

const id = (s) => ethers.id(s); // keccak256 de string
const CASTANHA = id("castanha-do-para");

describe("Rastreio", function () {
  let c, admin, outro, tag;

  beforeEach(async () => {
    [admin, outro] = await ethers.getSigners();
    tag = ethers.Wallet.createRandom(); // simula a chave guardada dentro da tag
    c = await ethers.deployContract("Rastreio");
  });

  async function assinarLeitura(wallet, leitura, nonce) {
    const dadosHash = ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(leitura)));
    const { chainId } = await ethers.provider.getNetwork();
    const inner = ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(
        ["uint256", "address", "bytes32", "uint256"],
        [chainId, await c.getAddress(), dadosHash, nonce]
      )
    );
    const sig = await wallet.signMessage(ethers.getBytes(inner));
    return { dadosHash, sig };
  }

  it("cria lote e registra evento de coleta", async () => {
    await c.criarLote(id("LOTE-1"), CASTANHA, id("poligono-geojson"));
    await expect(c.registrarEvento(id("LOTE-1"), id("coleta"), id("epcis-json")))
      .to.emit(c, "EventoRegistrado");
    expect(await c.totalEventos(id("LOTE-1"))).to.equal(1n);
  });

  it("impede lote duplicado e quem não é registrador", async () => {
    await c.criarLote(id("LOTE-1"), CASTANHA, ethers.ZeroHash);
    await expect(c.criarLote(id("LOTE-1"), CASTANHA, ethers.ZeroHash)).to.be.revertedWith("lote existe");
    await expect(c.connect(outro).criarLote(id("LOTE-2"), CASTANHA, ethers.ZeroHash))
      .to.be.revertedWithCustomError(c, "AccessControlUnauthorizedAccount");
  });

  it("transforma lotes e encerra as entradas", async () => {
    await c.criarLote(id("A"), CASTANHA, ethers.ZeroHash);
    await c.criarLote(id("B"), CASTANHA, ethers.ZeroHash);
    await c.transformar([id("A"), id("B")], [id("BENEF-1")], id("castanha-beneficiada"));
    expect((await c.lotes(id("A"))).ativo).to.equal(false);
    expect((await c.lotes(id("BENEF-1"))).ativo).to.equal(true);
    await expect(c.registrarEvento(id("A"), id("x"), ethers.ZeroHash)).to.be.revertedWith("lote inativo");
  });

  it("aceita leitura assinada pela tag, retransmitida por qualquer gateway", async () => {
    await c.criarLote(id("LOTE-1"), CASTANHA, ethers.ZeroHash);
    await c.vincularTag(tag.address, id("LOTE-1"));
    const { dadosHash, sig } = await assinarLeitura(tag, { t: 27.1, ur: 62.0, ts: 1764590000 }, 0);
    await expect(c.connect(outro).registrarLeituraAssinada(dadosHash, 0, sig))
      .to.emit(c, "EventoRegistrado")
      .withArgs(id("LOTE-1"), ethers.encodeBytes32String("leitura-sensor"), dadosHash, tag.address);
    const ev = await c.evento(id("LOTE-1"), 0);
    expect(ev.autor).to.equal(tag.address);
  });

  it("rejeita replay e tag não registrada", async () => {
    await c.criarLote(id("LOTE-1"), CASTANHA, ethers.ZeroHash);
    await c.vincularTag(tag.address, id("LOTE-1"));
    const { dadosHash, sig } = await assinarLeitura(tag, { t: 27.1 }, 0);
    await c.registrarLeituraAssinada(dadosHash, 0, sig);
    await expect(c.registrarLeituraAssinada(dadosHash, 0, sig)).to.be.revertedWith("nonce invalido");

    const falsa = ethers.Wallet.createRandom();
    const f = await assinarLeitura(falsa, { t: 5 }, 0);
    await expect(c.registrarLeituraAssinada(f.dadosHash, 0, f.sig)).to.be.revertedWith("tag desconhecida");
  });

  it("detecta adulteração: dado alterado off-chain não bate com o hash", async () => {
    await c.criarLote(id("LOTE-1"), CASTANHA, ethers.ZeroHash);
    const original = { evento: "secagem", ur: 12.5 };
    const h = ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(original)));
    await c.registrarEvento(id("LOTE-1"), id("secagem"), h);
    const adulterado = { ...original, ur: 9.0 };
    const h2 = ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(adulterado)));
    expect((await c.evento(id("LOTE-1"), 0)).dadosHash).to.not.equal(h2);
  });
});
