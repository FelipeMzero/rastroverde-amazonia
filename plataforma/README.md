# Plataforma Web RastroVerde (Node.js + PostgreSQL + Blockchain EVM em Docker)

Plataforma de gestão de rastreabilidade da bioeconomia amazônica com **Smart Contract EVM (`Rastreio.sol`)**, **PostgreSQL off-chain (LGPD)** e **Motor de Validação em 5 Camadas** para dados vindos de hardware de baixo consumo (tags BLE nRF52840 / LoRa SX1262 / NFC NTAG 424 DNA).

## Arquitetura em Docker

```mermaid
flowchart LR
  WEB["rastroverde-web<br/>Node.js + Express + Painel Web<br/>:3000"] --> PG[("rastroverde-postgres<br/>PostgreSQL 16<br/>:5432")]
  WEB --> BC[("rastroverde-blockchain<br/>Nó EVM + Rastreio.sol<br/>:8545")]
  GW["Gateway Físico / App Android BLE /<br/>ESP32 LoRa"] -->|"POST /api/hardware/gateway/telemetry"| WEB
```

## Como rodar

Pré-requisito: Docker Desktop (ou Docker Engine + Docker Compose) rodando.

```bash
cd plataforma
docker compose up --build
```

Acesse no navegador:
- **Painel de Gestão:** <http://localhost:3000>
- **Passaporte Público (exemplo QR Code):** <http://localhost:3000/lote.html?code=CAST-ORX-2026-001>
- **Healthcheck API:** <http://localhost:3000/api/health>

Para parar:
```bash
docker compose down        # mantém o volume do Postgres
docker compose down -v     # limpa tudo (reseta banco e deployment)
```

## O que a plataforma faz
1. **Interface Moderna (Fonte Outfit + Ícones SVG):** sidebar responsiva, indicadores ao vivo de Blockchain + Docker Engine, zero emojis e design focado em bioeconomia amazônica.
2. **Simulação Fluvial Interativa: Óbidos → Belém (~1.015 km):** mapa Leaflet com embarcação SVG rotativa navegando pelo Rio Amazonas, Santarém, Monte Alegre, Prainha, Almeirim, Gurupá, **Estreitos de Breves (off-grid)** e Baía do Marajó até Belém — acumulando leituras na flash simulada nos trechos sem sinal e sincronizando automaticamente (*Store-and-Forward*) na blockchain nos portos, com curva SVG de telemetria e injeção de incidentes (chuva > 75% UR, falha freezer, rompimento de lacre, sync Starlink).
3. **Conexão Real com Docker Engine (`/var/run/docker.sock`):** aba dedicada mostrando versão do Docker Engine, CPU % e Memória MB ao vivo de cada container `rastroverde-*`, visualizador de logs (`stdout`/`stderr`) e reinício controlado de containers do stack.
4. **Gestão de Lotes & Eventos EPCIS 2.0:** cadastro de lotes com geolocalização EUDR (6 casas decimais), eventos de coleta/secagem/transporte/laudo, transformação (beneficiamento na UBA), QR Code e página pública com mapa.
5. **Gestão de Hardware & Validação em 5 Camadas (`src/validator.js`):** provisionamento de tags físicas ou simuladas, vínculo/revogação on-chain e validação ECDSA + Nonce + Cadeia de Hashes + Plausibilidade Física + Lacre + Regras da Bioeconomia.
6. **Auditoria Independente & Antifraude:** recalcula o hash canônico de cada evento no PostgreSQL e confronta com o smart contract `Rastreio.sol`, com demonstração de detecção de adulteração.

## Migração futura para Hyperledger Besu / RBB
O backend conversa via JSON-RPC padrão (`ethers` v6) e o contrato é Solidity padrão (`0.8.24`). Para apontar para uma rede Hyperledger Besu QBFT (como a Rede Blockchain Brasil), basta definir `RPC_URL` e `REGISTRAR_PRIVATE_KEY` no `.env` e fornecer o `deployment.json` do contrato implantado na Besu.
