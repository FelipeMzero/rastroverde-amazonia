# 10 — Roadmap de Evoluções: o que melhorar e implementar no RastroVerde

> Análise crítica baseada no código atual da plataforma (`plataforma/`), pensando em três objetivos: **aprovação no PIBITI**, **rigor científico (artigo + registro no INPI)** e **viabilidade real na Amazônia**.

---

## Prioridade 1 — Alto impacto imediato (antes ou logo após a seleção)

### 1. Ancoragem em Lote via Árvore de Merkle (`Merkle Batch`)
- **Problema atual:** cada leitura de sensor gera 1 transação on-chain. Numa viagem Óbidos → Belém (~50 h) medindo a cada 10 min, seriam ~300 transações por saca.
- **Solução:** no `Rastreio.sol`, adicionar `ancorarLoteMerkle(bytes32 merkleRoot, uint32 qtd, uint256 nonce, bytes assinatura)`. A tag assina apenas a **raiz Merkle** de um bloco de leituras; o auditor verifica qualquer leitura individual usando uma **Merkle Proof** ($O(\log n)$).
- **Ganho científico:** gera um comparativo quantitativo excelente para artigo (latência, armazenamento e TPS: *1 TX por leitura* vs *Merkle Batch*).

### 2. Papéis Reais (RBAC) e Carteiras por Organização
- **Problema atual:** toda transação on-chain sai da mesma carteira (`REGISTRAR_PRIVATE_KEY`) e as rotas administrativas (`/api/docker`, `/simulate-tamper`) não têm autenticação.
- **Solução:**
  - Login com JWT + perfis (`cooperativa`, `transportador`, `uba`, `auditor`, `admin`).
  - No `Rastreio.sol`, separar `COLETOR_ROLE`, `TRANSPORTADOR_ROLE`, `UBA_ROLE` e vincular carteiras distintas — assim o `autor` gravado na blockchain prova **qual elo** registrou cada etapa.
  - Condicionar `/simulate-tamper` à variável `DEMO_MODE=true`.

### 3. Balanço de Massa Anti-Lavagem de Carga (*Mass Balance*)
- **Problema real na Amazônia:** "esquentar" produto de área ilegal misturando-o a um lote certificado.
- **Solução:** na transformação (`POST /api/lots/transform` e no contrato), validar **limites físicos de rendimento** por produto (ex.: castanha com casca → beneficiada rende ~40–55%; 420 kg de entrada nunca podem virar 600 kg de saída). Desvio acima da tolerância bloqueia ou ancora alerta de fraude de volume.

### 4. Suíte de Testes Automatizados (`npm test`) + Análise Estática (`Slither`)
- Transformar os testes ponta a ponta que rodamos em testes fixos usando `node --test` (nativo do Node 22) + GitHub Actions rodando `hardhat test` e **Slither** no `Rastreio.sol`.

---

## Prioridade 2 — Diferenciais fortes para o PIBITI e mercado (EUDR 2026)

### 5. Polígono EUDR + Exportação de Pacote de *Due Diligence*
- **Problema atual:** salvamos só 1 ponto (`lat`, `lng`), mas a lei europeia **EUDR** exige **polígono GeoJSON** para áreas > 4 ha e comprovação de ausência de desmatamento pós-31/12/2020.
- **Solução:**
  - Ferramenta no mapa Leaflet (Leaflet.draw) para desenhar ou importar `.geojson` (do CAR / AgroTag da Embrapa).
  - Botão **"Exportar Pacote EUDR"** gerando JSON/PDF assinado com o polígono, cadeia EPCIS 2.0, telemetria e hashes/TXs da blockchain.
  - Cruzamento automático com alertas públicos de desmatamento (**MapBiomas Alerta / DETER-INPE**).

### 6. PWA Offline-First + Web Bluetooth + Web NFC (Sem precisar de app nativo no início!)
- **Ideia prática:** transformar a interface móvel do agente da cooperativa num **PWA** (Service Worker + IndexedDB):
  - Funciona **100% sem internet** no rio ou castanhal e sincroniza automaticamente quando o celular pega 4G/Starlink.
  - No Chrome Android, a **Web Bluetooth API** lê diretamente uma placa **nRF52840 / ESP32** via BLE, e a **Web NFC API** lê etiquetas **NTAG 424 DNA** direto no navegador! Isso elimina meses de desenvolvimento nativo no começo do projeto.

### 7. Hardware Real: Firmware + Payload Binário Compacto (LoRa) + Bridge MQTT
- **Firmware de referência (`plataforma/firmware/`):** código real em C/Zephyr ou Arduino para **Seeed XIAO nRF52840 + SHT40 + reed switch + micro-ecc (secp256k1)**.
- **Payload binário (CBOR / struct de ~32 bytes):** JSON não cabe num pacote LoRa AU915 SF10–SF12 (limite ~51 bytes). O gateway recebe binário compacto da tag, desempacota e envia à API.
- **Conector MQTT / LoRaWAN / Meshtastic:** serviço no `docker-compose.yml` recebendo uplinks reais do **ChirpStack** ou de um rádio **Meshtastic** via USB/Wi-Fi.

### 8. Cluster Hyperledger Besu QBFT em Docker (`docker-compose.besu.yml`)
- Substituir (como perfil opcional de produção) o nó único Hardhat em memória por **4 nós validadores Hyperledger Besu QBFT** com persistência em disco + explorador **Blockscout**, espelhando a arquitetura real da **Rede Blockchain Brasil (RBB)**:
  - Nó 1: UFOPA · Nó 2: Cooperativa · Nó 3: Comprador/Porto · Nó 4: Auditor/SEMAS.

---

## Prioridade 3 — Evoluções no Mapa Fluvial e Evidências Científicas

### 9. Mapa Fluvial Avançado
- **Pins de alerta no ponto exato do rio:** quando a umidade passa de 75% nos Estreitos de Breves ou o freezer falha perto de Gurupá, cravar um marcador clicável naquela coordenada do mapa.
- **Múltiplas rotas amazônicas:** Oriximiná → Óbidos → Santarém → Belém; Rio Tapajós (Itaituba → Santarém); múltiplas embarcações simultâneas.
- **Persistência e Replay de Viagens:** gravar o trajeto percorrido numa tabela `voyages` para que o consumidor final veja o **replay da viagem fluvial** do seu lote no Passaporte Digital (`lote.html`).
- **Camadas geográficas reais:** sobrepor polígonos oficiais de Terras Quilombolas, Unidades de Conservação e portos.

### 10. Módulo de Benchmark Científico (Para o Artigo e Relatório PIBITI)
- Script e aba de métricas exportando CSV/gráficos prontos para publicação:
  - Latência (média, p95, p99) e vazão (TPS) em Besu QBFT vs Hardhat;
  - Redução de transações com Merkle Batch (ex.: 98% menos TXs em viagens de 50 h);
  - Matriz de detecção de ataques (clonagem, replay, GPS spoofing, adulteração off-chain);
  - Dados reais de bancada (consumo em µA via PPK2/INA219 e calibração NaCl 75,3% UR).

---

## O que NÃO fazer agora (evitar perder foco)
- **Tokenização financeira / criptomoeda própria / DeFi:** adiciona risco jurídico/regulatório e desvia do objetivo do Plano de Trabalho 3 (rastreabilidade).
- **Blockchain pública com taxa de gas (Ethereum Mainnet):** inviável economicamente para cooperativas extrativistas.
- **App nativo iOS + Android separado antes do piloto:** um PWA com Web Bluetooth/NFC resolve 90% do campo com 20% do esforço.
- **IA complexa sem dados reais:** só faz sentido treinar modelos preditivos (ex.: prever risco de aflatoxina pela rota/estação) depois de coletar séries temporais reais em campo.

---

## Sequência sugerida (próximos 3 sprints)
1. **Sprint 1 (Demo impecável p/ entrevista):** Merkle Batch + Balanço de Massa + Pins de alerta no mapa fluvial + Exportar relatório EUDR (JSON/PDF).
2. **Sprint 2 (Infra institucional + segurança):** RBAC/Carteiras por papel + `docker-compose.besu.yml` (4 nós QBFT) + suíte `npm test` + Slither.
3. **Sprint 3 (Mundo físico real):** PWA Offline + Web Bluetooth + Firmware real no XIAO nRF52840 + SHT40 + medição em bancada (PPK2/INA219 + teste NaCl 75,3% UR).
