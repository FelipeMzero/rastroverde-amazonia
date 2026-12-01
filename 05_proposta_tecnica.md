# 05 — O que podemos desenvolver (proposta técnica)

## Nome de trabalho
**RastroVerde** (provisório) — *Sistema de rastreabilidade com blockchain e sensores de baixo consumo para produtos da sociobiodiversidade amazônica.*

## Objetivo geral
Desenvolver e validar um protótipo de sistema que registre, de forma verificável e à prova de adulteração, o caminho de um lote de produto da bioeconomia (piloto: **castanha‑do‑pará** de Oriximiná) desde a coleta até o consumidor, funcionando mesmo sem internet no campo.

## Objetivos específicos
1. Mapear a cadeia do produto piloto (atores, etapas, dados que existem hoje).
2. Definir um modelo de eventos baseado em **GS1 EPCIS 2.0**.
3. Implementar smart contracts de registro de lotes, eventos e dispositivos (Solidity, rede **Hyperledger Besu QBFT**).
4. Desenvolver app de campo **offline‑first** e página pública de rastreio via **QR Code / GS1 Digital Link**.
5. Integrar uma tag de baixo consumo que assina leituras de sensores (temperatura/umidade/lacre).
6. Avaliar desempenho (latência, custo, consumo de energia) e usabilidade com usuários reais.

## Arquitetura

```mermaid
flowchart TB
  subgraph Campo["Campo (sem internet)"]
    TAG["Tag BLE/LoRa<br/>sensor + assinatura"]
    APP["App offline-first<br/>(Flutter/React Native + SQLite)"]
    TAG -- BLE --> APP
  end
  subgraph Nuvem["Servidor (UFOPA / nuvem)"]
    API["API REST (Node.js/NestJS ou Python/FastAPI)<br/>EPCIS 2.0 + verificação de assinatura"]
    PG[("PostgreSQL + PostGIS<br/>dados completos / pessoais")]
    API --> PG
  end
  subgraph Chain["Blockchain permissionada"]
    BESU[("Besu QBFT — 4 nós Docker<br/>UFOPA · Cooperativa · Comprador · Auditor")]
    SC["Contratos: ActorRegistry, DeviceRegistry,<br/>LotRegistry, EventAnchor"]
    BESU --- SC
  end
  APP -- "sincroniza quando há rede" --> API
  API -- "hash dos eventos" --> SC
  PUB["Página pública /l/{lote}<br/>QR Code"] --> API
  PUB -. "confere hash" .-> SC
```

**Princípio central: dados na base, provas na blockchain.** Na cadeia vai só `hash(evento)`, IDs pseudônimos e carimbo de tempo. Nome, CPF, foto do extrativista ficam no Postgres (LGPD, direito ao esquecimento).

## Cadeia piloto: castanha‑do‑pará (Trombetas → consumidor)

| # | Etapa (CTE) | Quem | Evento EPCIS | Dados-chave (KDE) | Sensor |
|---|---|---|---|---|---|
| 1 | Coleta no castanhal | Coletor/família | ObjectEvent `commissioning` | área (ponto/polígono), data, peso, coletor (pseudônimo) | — |
| 2 | Secagem/armazenamento no tapiri/comunidade | Comunidade | ObjectEvent `storing` | local, duração | **umidade/temperatura** |
| 3 | Agregação em sacas/lote | Associação | AggregationEvent | sacas → lote, tag ID | tag acoplada |
| 4 | Transporte fluvial | Barco da cooperativa | ObjectEvent `shipping`/`receiving` | origem, destino, horário | localização do gateway, lacre |
| 5 | Beneficiamento (UBA / usina) | Cooperativa | **TransformationEvent** | lote in → lote out, análise de aflatoxina | — |
| 6 | Venda | Cooperativa → comprador | TransactionEvent | nota fiscal (hash), comprador | — |
| 7 | Consumidor | — | consulta | página QR / NFC | — |

## Smart contracts (PoC já implementada e testada)

O contrato completo está em [poc/contracts/Rastreio.sol](poc/contracts/Rastreio.sol), com 6 testes passando ([poc/test/Rastreio.test.js](poc/test/Rastreio.test.js)) e uma demo ([poc/scripts/simular-tag.js](poc/scripts/simular-tag.js)).

| Função | O que faz |
|---|---|
| `criarLote(id, produto, origemHash)` | Registra lote com hash da geolocalização de origem |
| `registrarEvento(lote, tipo, dadosHash)` | Ancora o hash de um evento EPCIS (coleta, secagem, transporte…) |
| `transformar(entradas[], saidas[], produto)` | Beneficiamento: encerra lotes de entrada e cria lotes derivados |
| `vincularTag(tagAddr, lote)` | Liga a chave pública da tag física ao lote |
| `registrarLeituraAssinada(dadosHash, nonce, sig)` | **Qualquer gateway** envia; o contrato recupera quem assinou (`ECDSA.recover`) e só aceita se for a tag vinculada — anti-replay por nonce |

Trecho central (a "prova" vem da assinatura da tag, não de quem envia):
```solidity
function registrarLeituraAssinada(bytes32 dadosHash, uint256 nonce, bytes calldata assinatura) external {
    bytes32 msgHash = MessageHashUtils.toEthSignedMessageHash(
        keccak256(abi.encode(block.chainid, address(this), dadosHash, nonce))
    );
    address tag = ECDSA.recover(msgHash, assinatura);
    bytes32 loteId = tagDoLote[tag];
    require(loteId != bytes32(0), "tag desconhecida");
    require(nonce == nonceTag[tag], "nonce invalido");
    nonceTag[tag] = nonce + 1;
    _registrar(loteId, "leitura-sensor", dadosHash, tag);
}
```
> Próximos passos: contratos menores (registro de atores/dispositivos separado), ancoragem em lote via raiz Merkle, análise com **Slither**, implantação na Besu QBFT.

## Stack sugerida
| Camada | Escolha | Por quê |
|---|---|---|
| Contratos | Solidity + **Hardhat** (ou Foundry) + OpenZeppelin | Ecossistema mais maduro |
| Rede | **Hyperledger Besu** QBFT em Docker Compose (4 nós) + **Blockscout** | Igual à RBB, sem gas |
| Backend | Node.js (NestJS) + ethers.js **ou** Python (FastAPI) + web3.py | Escolher o que você domina |
| Banco | PostgreSQL + PostGIS | Polígonos EUDR |
| App campo | Flutter (offline + BLE com `flutter_blue_plus`) | 1 código Android/iOS, BLE bom |
| Web pública | Next.js/React + Leaflet | Mapa da origem, linha do tempo |
| Firmware | Zephyr / nRF Connect SDK (nRF52) | Baixo consumo + cripto |
| CI | GitHub Actions (testes de contrato e API) | Qualidade |

## MVP (o mínimo que prova a ideia)
1. Cadastrar ator e lote no app **sem internet**, com GPS do celular.
2. Sincronizar → API valida → grava hash na Besu.
3. Gerar QR (GS1 Digital Link) do lote.
4. Página pública mostra mapa + linha do tempo + selo "✔ conferido na blockchain" (recalcula hash).
5. Uma tag (ou simulador) envia leituras de umidade assinadas que aparecem na linha do tempo.

## Como avaliar (vira a seção de resultados do relatório)
| Métrica | Como medir |
|---|---|
| Latência de confirmação | tempo envio → bloco (Besu QBFT ~2–5 s) |
| Vazão | transações/s com Hyperledger Caliper ou script k6 |
| Custo de infraestrutura | CPU/RAM dos 4 nós; custo mensal em nuvem |
| Consumo da tag | µA médios medidos (PPK2/INA219) → vida da bateria |
| Detecção de fraude | teste: alterar dado no Postgres → página acusa divergência |
| Usabilidade | **SUS (System Usability Scale)** com agentes da cooperativa |
| Integridade offline | % de eventos sincronizados sem perda após X dias sem rede |

## Produtos esperados (PIBITI)
- **Registro de software no INPI** (sistema RastroVerde) — via Agência/Núcleo de Inovação da UFOPA.
- Código aberto no GitHub (licença a definir com o orientador, antes do registro).
- Artigo curto: **WBlockchain (SBRC)**, **SBSeg** (salão/trilha), **WCAMA (CSBC – computação aplicada ao meio ambiente)** ou evento regional.
- Possível pedido de **modelo de utilidade** do lacre/tag (se o hardware tiver solução original).
- Relatórios parcial e final + apresentação no seminário de IC/IT da UFOPA.
