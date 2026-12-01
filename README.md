# RastroVerde — Rastreabilidade com Blockchain e IoT na Bioeconomia Amazônica

Plataforma full-stack em **Node.js**, **PostgreSQL**, **Blockchain EVM (Solidity / Hyperledger Besu QBFT)** e **Hardware de Baixo Consumo (BLE / LoRa AU915 / NFC)** para rastreabilidade verificável da cadeia de suprimentos de produtos da sociobiodiversidade amazônica (como **Castanha-do-Pará**, **Polpa de Açaí**, **Cacau Nativo** e **Óleo de Andiroba**).

O sistema resolve o *problema do oráculo* combinando **tags de baixo consumo que medem e assinam leituras na borda** (umidade/risco de aflatoxina, cadeia fria do açaí, violação de lacre físico), comunicação **offline-first (*Store-and-Forward*)** para trechos sem sinal na Amazônia, **ancoragem em lote por Árvore de Merkle**, **balanço de massa on-chain** e conformidade com a regulamentação europeia **EUDR (UE 2023/1115)**.

---

## Arquitetura do Sistema

```mermaid
flowchart LR
  subgraph Campo["Campo & Navegação Fluvial (Offline)"]
    TAG["Tag BLE/LoRa (nRF52840 + SHT40)<br/>Frame 24B + Assinatura ECDSA"]
    PWA["PWA Celular / Barco<br/>Web Bluetooth · Web NFC · IndexedDB"]
    TAG --> PWA
  end

  subgraph Docker["Stack Docker Compose"]
    WEB["rastroverde-web<br/>Node.js + Express + Painel Web<br/>:3000"]
    PG[("rastroverde-postgres<br/>PostgreSQL 16 (LGPD)<br/>:5432")]
    BC[("rastroverde-blockchain<br/>Nó EVM / Besu QBFT<br/>Rastreio.sol :8545")]
    DK["Docker Engine API<br/>/var/run/docker.sock"]
    WEB --> PG
    WEB --> BC
    WEB -. monitora .-> DK
  end

  PWA -- "4G / LoRa / Starlink" --> WEB
```

---

## Tecnologias Utilizadas

| Camada | Tecnologias |
|---|---|
| **Backend & API REST** | Node.js 20/22, Express 4, `pg` (PostgreSQL), `ethers` v6, `qrcode`, JWT nativo (HMAC-SHA256 / RBAC), Docker Engine API via Unix Socket |
| **Frontend & PWA** | HTML5, CSS3 (fonte **Outfit** + **JetBrains Mono**), ícones **SVG**, JavaScript Vanilla, **Leaflet** (mapas interativos e polígonos GeoJSON), **Service Worker**, **IndexedDB**, **Web Bluetooth API**, **Web NFC API** |
| **Blockchain & Smart Contracts** | **Solidity 0.8.24**, **OpenZeppelin** (`AccessControl`, `ECDSA`, `MerkleProof`), **Hardhat** (nó EVM local + testes), perfil de consórcio **Hyperledger Besu QBFT** (4 nós, padrão Rede Blockchain Brasil) |
| **Banco de Dados** | **PostgreSQL 16** (armazenamento off-chain de dados pessoais/geográficos em conformidade com a LGPD, telemetria, provas Merkle e histórico de viagens fluviais) |
| **Infraestrutura & CI** | **Docker**, **Docker Compose**, GitHub Actions (testes Solidity, análise estática **Slither** e testes `node:test`) |
| **Padrões & Regulação** | **GS1 EPCIS 2.0**, **GS1 Digital Link (QR Code)**, **EUDR (Regulamento UE 2023/1115)**, **LGPD**, **Anatel AU915** |
| **Hardware & Firmware** | **Seeed XIAO nRF52840 / ESP32-C3**, **Sensirion SHT40**, **Semtech SX1262 (LoRa AU915)**, **ATECC608B / CryptoCell-310**, **NXP NTAG 424 DNA (NFC SUN/SDM)**, **Reed Switch**, **ER14250 (Li-SOCl₂)**, **PlatformIO / Arduino** |

---

## Comandos de Montagem e Execução com Docker

### Pré-requisitos
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (ou Docker Engine + Docker Compose v2) rodando.

### 1. Clonar e subir toda a plataforma (PostgreSQL + Blockchain EVM + App Web)
```bash
git clone https://github.com/FelipeMzero/rastroverde-amazonia.git
cd rastroverde-amazonia/plataforma

# Monta as imagens e sobe os 3 containers em segundo plano
docker compose up -d --build
```

Após subir (~10–30 segundos na primeira vez):
- **Painel de Gestão:** <http://localhost:3000>
- **Passaporte Público (exemplo QR Code — Castanha):** <http://localhost:3000/lote.html?code=CAST-ORX-2026-001>
- **Passaporte Público (Açaí Congelado):** <http://localhost:3000/lote.html?code=ACAI-STM-2026-002>
- **Healthcheck da API:** <http://localhost:3000/api/health>

### 2. Comandos úteis de gerenciamento Docker
```bash
# Ver status e portas dos containers
docker compose ps

# Acompanhar logs em tempo real
docker compose logs -f

# Logs de um serviço específico
docker compose logs -f app
docker compose logs -f blockchain

# Executar a suíte completa de testes automatizados (unitários + ponta a ponta)
docker exec rastroverde-web npm test

# Parar os containers mantendo os dados do PostgreSQL
docker compose down

# Parar e limpar todos os volumes (reseta banco e blockchain do zero)
docker compose down -v

# Reconstruir apenas a aplicação web após alterações no código
docker compose up -d --build app
```

### 3. Consórcio Multi-Nó Hyperledger Besu QBFT (4 Validadores)
```bash
cd plataforma
# Consulte plataforma/besu/README.md para geração das chaves dos validadores QBFT
docker compose -f docker-compose.besu.yml up -d
```

### 4. Testes da PoC Solidity isolada (Hardhat)
```bash
cd poc
npm install
npx hardhat test
npx hardhat run scripts/simular-tag.js
```

### 5. Compilação e gravação do Firmware (PlatformIO)
```bash
cd plataforma/firmware
pio run -e xiao_nrf52840 -t upload
pio device monitor -b 115200
```

---

## Funcionalidades Implementadas
- **Gestão de Lotes & EPCIS 2.0:** criação de lotes com coordenadas de 6 casas decimais e **Polígono GeoJSON EUDR**, registro de eventos, **transformação com Balanço de Massa on-chain** (bloqueia mistura/lavagem de carga ilegal) e QR Code.
- **Mapa Fluvial Interativo (Óbidos → Belém · ~1.015 km):** simulação de embarcação regional navegando pelo Rio Amazonas, Santarém, Almeirim, **Estreitos de Breves (off-grid)** e Baía do Marajó até Belém, com buffer *Store-and-Forward*, ancoragem **Merkle Batch**, pins clicáveis de alertas no rio e histórico persistido.
- **Motor de Validação em 5 Camadas (`validator.js`):** Criptografia ECDSA + Nonce anti-replay → Cadeia de hashes local → Plausibilidade física (faixa SHT40, `dT/dt`, GPS spoofing) → Lacre físico → Regras da bioeconomia (Castanha UR ≤ 75% contra aflatoxina; Açaí −18 °C a −25 °C).
- **Auditoria Independente & Antifraude:** recalcula o hash canônico de cada evento no PostgreSQL (incluindo provas Merkle) e confronta com o smart contract `Rastreio.sol`, com modo demonstração de detecção de adulteração.
- **Exportação EUDR (`GET /api/lots/:code/eudr-export`):** baixa o *Due Diligence Statement* em JSON com GeoJSON, corte `2020-12-31`, eventos EPCIS 2.0, telemetria e provas blockchain.
- **RBAC Multi-Organização (JWT + 4 Carteiras On-Chain):** perfis distintos para Admin UFOPA, Cooperativa CEQMO, Transportador Fluvial e UBA.
- **Conexão ao vivo com Docker Engine:** painel integrado monitorando CPU %, memória MB, status, redes e logs (`stdout`/`stderr`) dos containers do stack via `/var/run/docker.sock`.
- **Benchmark On-Chain + CSV:** compara transações individuais vs **Merkle Batch** direto na blockchain e exporta CSV.
- **Pecuária Sustentável & Visão do Exportador:** suporte a `bovino-vivo` (cálculo automático do **ITU/THI** de estresse térmico na balsa boiadeira, **CAR**, **GTA**, **brincos SRBIPA** e **fornecedores indiretos** contra lavagem de gado) e `carne-bovina-resfriada` (−2 °C a +4 °C, rendimento máx. 56%), com **Semáforo de Prontidão para Exportação (0–100%)**, **média de tempo de viagem / ETA por rota fluvial** e **Certificado de Exportação imprimível em PDF** (`/export-report`).
- **PWA Offline-First + Hardware Real:** Service Worker, fila IndexedDB, **Web Bluetooth (nRF52840)**, **Web NFC (NTAG 424 DNA)** e endpoint binário **LoRa 24 bytes** (`POST /api/hardware/gateway/binary`).

---

## Estrutura do Repositório e Documentação

| Pasta / Arquivo | Descrição |
|---|---|
| [plataforma/](plataforma/README.md) | Plataforma Web Node.js, PostgreSQL, Blockchain EVM, Docker Compose, Firmware e Besu QBFT |
| [plataforma/firmware/](plataforma/firmware/README.md) | Firmware C++/PlatformIO para XIAO nRF52840 / ESP32-C3 + SHT40 + BLE GATT + Frame LoRa 24B |
| [plataforma/besu/](plataforma/besu/README.md) | Configuração de consórcio Hyperledger Besu QBFT (4 nós validadores) |
| [poc/](poc/README.md) | Prova de conceito isolada em Hardhat (contrato + 6 testes unitários + simulador) |
| [01_contexto_edital.md](01_contexto_edital.md) | Contexto institucional, EUDR, PlanBio Pará e Rede Blockchain Brasil |
| [02_estado_da_arte.md](02_estado_da_arte.md) | Revisão de iniciativas (Origens Brasil, Amazônia 4.0/USP, Embrapa, IBM Food Trust) e padrões |
| [03_o_que_temos.md](03_o_que_temos.md) | Inventário de recursos, ferramentas open-source e competências |
| [04_hardware_baixo_consumo.md](04_hardware_baixo_consumo.md) | Estudo de viabilidade de tags de baixo consumo tipo AirTag na Amazônia e orçamento energético |
| [05_proposta_tecnica.md](05_proposta_tecnica.md) | Arquitetura de referência, modelagem EPCIS da castanha e métricas de avaliação |
| [06_etapas_cronograma.md](06_etapas_cronograma.md) | Cronograma de desenvolvimento em 12 meses e planos de contingência |
| [07_referencias.md](07_referencias.md) | Artigos científicos, normas, ferramentas e datasheets |
| [08_pitch_orientador.md](08_pitch_orientador.md) | Apresentação resumida do projeto |
| [09_hardware_validacao_fisica.md](09_hardware_validacao_fisica.md) | Ferramentas físicas de campo e bancada + protocolo de validação em 5 camadas |
| [10_roadmap_evolucoes.md](10_roadmap_evolucoes.md) | Roadmap técnico de evoluções futuras |
| [11_plano_desenvolvimento_hardware.md](11_plano_desenvolvimento_hardware.md) | Plano completo de hardware: BOM no Brasil, onde comprar, pinagem, segurança elétrica e testes |
| [12_pecuaria_logistica_exportacao.md](12_pecuaria_logistica_exportacao.md) | Pecuária Sustentável (SRBIPA/Selo Verde/ITU), Visão do Transportador (Tempo Médio/ETA) e Visão do Exportador (EUDR/PDF) |
