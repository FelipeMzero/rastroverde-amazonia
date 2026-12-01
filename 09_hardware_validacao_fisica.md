# 09 — Ferramentas Físicas de Hardware e Protocolo de Validação das Informações

> Como garantir que a informação que nasce na floresta, no barco ou na câmara fria seja **fisicamente verdadeira** antes mesmo de chegar à blockchain — e quais ferramentas físicas de bancada e de campo precisamos para construir, calibrar e provar isso no PIBITI.

---

## 1. O Problema Central: Blockchain não valida o mundo físico

Uma blockchain garante **imutabilidade** (ninguém altera depois de gravado), mas não garante **veracidade na origem** (*problema do oráculo*). Em cadeias da bioeconomia amazônica, existem fraudes físicas reais:

| Ameaça física / digital | Exemplo na cadeia (Castanha / Açaí) | Como neutralizamos |
|---|---|---|
| **Clonagem de tag / envio forjado** | Alguém cria um script enviando "umidade 55%" fingindo ser a tag da saca | Chave privada nasce e nunca sai do chip (**CryptoCell-310 / ATECC608B**); contrato valida assinatura ECDSA |
| **Ataque de replay** | Interceptar um pacote antigo de "temperatura −22 °C" e reenviar hoje | `nonce` sequencial verificado dentro do smart contract `Rastreio.sol` |
| **Apagar leituras ruins da memória** | A castanha molhou no barco; antes de sincronizar, alguém apaga 4 horas de log | **Cadeia de hashes local** na flash da tag (`hash_n = H(leitura_n \|\| hash_{n-1})`) |
| **Tirar a tag de dentro da saca / freezer** | Deixar a tag num quarto com ar-condicionado enquanto a carga viaja no calor | **Lacre físico (reed switch / fio condutivo)** + detecção de gradiente térmico anômalo (`dT/dt > 15 °C/min`) + sensor de luz interna |
| **Trocar o produto sem violar a tag** | Misturar castanha de área desmatada com castanha quilombola | **Balanço de massa** (peso na balança da coleta vs peso na UBA) + lacre na boca da saca + selo **NFC NTAG 424 DNA** na embalagem final |
| **GPS falso (spoofing)** | Simular coordenada de área manejada no celular | Checagem de velocidade impossível entre pontos + cruzamento com polígono CAR/AgroTag + assinatura do gateway |
| **Adulterar o banco de dados depois** | Alterar um registro no PostgreSQL para esconder alerta de aflatoxina | Auditoria independente recalcula o hash Keccak-256 canônico e compara com o contrato `Rastreio.sol` |

---

## 2. Ferramentas Físicas: Kit de Campo (O que vai para a cadeia)

### A. Dispositivo na Carga (Nível 1 — Tag BLE Logger para Castanha e Açaí)
- **Microcontrolador / Rádio:** **nRF52840** (ex.: *Seeed XIAO nRF52840* ou módulo MDBT50Q) — BLE 5.3, ARM Cortex-M4F, consumo ~1,5 µA em sono, acelerador criptográfico **ARM CryptoCell-310** integrado.
- **Sensor ambiental:** **Sensirion SHT40 / SHT41** (I2C, precisão ±0,2 °C e ±1,5 % UR, consumo < 0,1 µA em média, faixa −40 a +125 °C).
- **Elemento Seguro (opcional se usar MCU sem CryptoCell, ex. ESP32-C3):** **Microchip ATECC608B** (armazenamento inviolável de chave privada ECDSA).
- **Sensor de Lacre / Tamper:**
  - *Opção 1 (caixa térmica de açaí):* **Reed switch** + pequeno ímã na tampa + fotodiodo (detecta abertura pela entrada de luz e afastamento do ímã).
  - *Opção 2 (saca de castanha):* **Laço condutivo rompível** (fio fino trançado no lacre plástico ligado a um pino GPIO com pull-up de alta impedância — cortar o fio dispara interrupção imediata).
- **Memória Flash:** Flash SPI externa 2–8 MB (W25Q16/W25Q64) ou flash interna do nRF52840 para guardar meses de leituras encadeadas offline.
- **Bateria:**
  - *Castanha (temperatura ambiente):* **CR2032** (~220 mAh, 2+ anos) ou **CR2450**.
  - *Açaí congelado (−18 °C a −25 °C):* **Li-SOCl₂ (Lítio-Cloreto de Tionila) ER14250** (3,6 V, 1.200 mAh, opera de −55 °C a +85 °C — CR2032 falha no congelador!).
- **Invólucro:** Caixa estanque **IP65/IP67** com membrana respirável **PTFE (tipo Gore-Tex)** na janela do sensor SHT40 (deixa vapor d'água passar para medir umidade, mas barra poeira e respingos/chuva amazônica).

### B. Rastreamento Fluvial de Longo Alcance (Nível 2 — Barco / Transporte)
- **Módulo LoRa:** **Semtech SX1262** operando na faixa brasileira **AU915 (915–928 MHz)** — placas prontas como **RAK4631 (nRF52840 + SX1262)** ou **Heltec Wireless Tracker / LilyGo T-Beam**.
- **Antena externa:** Antena omnidirecional 915 MHz (3–5 dBi) montada no topo da cabine do barco ou em mastro no porto (essencial para vencer a atenuação da mata fechada).
- **Alimentação do Gateway no Barco/Armazém:** Painel solar 10 W + controlador + bateria LiFePO4 12 V (ou 18650).

### C. Identificação na Embalagem Final (Nível 0 — Varejo / Exportação)
- **QR Code GS1 Digital Link** impresso no rótulo (barato, universal).
- **Etiqueta NFC NTAG 424 DNA** (~R$ 4–6/unidade) para produtos premium/exportação: usa **SUN (Secure Unique NFC)** — cada leitura no celular gera uma URL diferente autenticada por AES-128, impedindo cópia por foto ou clone simples.

### D. Ferramentas Físicas Auxiliares na Cooperativa
- **Smartphone Android simples** (com BLE + GPS + NFC): atua como **Gateway "Store-and-Forward"** da rede comunitária — recolhe os logs assinados das tags na comunidade/barco e sincroniza via `POST /api/hardware/gateway/telemetry` quando chega a Oriximiná ou a um ponto com Starlink.
- **Balança digital com registro (ou foto do visor + hash):** valida o balanço de massa entre a coleta, a secagem (perda previsível de água) e o beneficiamento na UBA.

---

## 3. Ferramentas Físicas de Bancada (Como Calibrar, Medir e Provar no PIBITI)

Para um trabalho de iniciação tecnológica (**PIBITI**) ter rigor científico e virar artigo/patente, não basta dizer "funciona": precisamos **medir fisicamente em bancada**.

| Ferramenta de Bancada | Custo aprox. | Para que serve | Teste de validação gerado |
|---|---|---|---|
| **Nordic Power Profiler Kit II (PPK2)** *(ou alternativa barata: módulo INA219/INA226 + Arduino)* | R$ 600–900 *(INA219: R$ 25)* | Medir corrente de 200 nA a 1 A em tempo real | Gráfico de consumo em sono (~1,5 µA), pulso BLE (~5 mA) e cálculo real de anos de bateria |
| **Termo-higrômetro digital calibrado (RBC/INMETRO)** | R$ 150–350 | Referência padrão para calibrar o SHT40 | Curva de erro do sensor antes de ir a campo |
| **Kit de Calibração por Solução Salina Saturada (NaCl = 75,3% UR a 25 °C)** | ~R$ 15 (pote hermético + sal puro + água destilada) | **Truque clássico de metrologia:** uma solução saturada de sal de cozinha num pote fechado estabiliza exatamente em **75,3% UR** — justamente o limiar crítico da aflatoxina na castanha! | Comprova que o SHT40 dispara o alerta exatamente em 75% UR com erro < ±2% |
| **Freezer / Câmara Fria (−20 °C) + Termopar Tipo K** | Lab UFOPA / doméstico | Simular transporte de polpa de açaí congelada | Medir queda de tensão da CR2032 vs ER14250 no frio e confirmar gravação offline dentro do freezer |
| **Multímetro True-RMS + Estação de Solda + Gravador J-Link / SWD** | Lab UFOPA | Montagem, depuração e gravação do firmware seguro | Provisionamento seguro da chave no chip |
| **Receptor SDR barato (RTL-SDR)** *(opcional)* | ~R$ 200 | Visualizar espectro em 915 MHz | Verificar conformidade de faixa/canal **Anatel AU915** e medir RSSI/SNR do LoRa |
| **Medidor de Umidade de Grãos + Análise Laboratorial (parceria UFOPA)** | Lab UFOPA | Medir umidade interna da amêndoa e correlacionar com risco de aflatoxina | Validação biológica do limiar configurado na plataforma |

---

## 4. Protocolo de Validação em 5 Camadas (Implementado na Plataforma)

Toda leitura enviada por uma tag/gateway passa automaticamente pelo motor [`plataforma/app/src/validator.js`](plataforma/app/src/validator.js) **antes** de ser gravada na blockchain:

```mermaid
flowchart TD
  PKT["Pacote vindo do Gateway<br/>(payload + nonce + assinatura)"] --> L1
  L1["Camada 1: Criptografia ECDSA + Nonce On-Chain<br/>Quem assinou é a tag vinculada? Nonce confere?"]
  L1 -- Falha --> REJ["REJEITADO<br/>(logado em validation_logs;<br/>NÃO entra na blockchain)"]
  L1 -- OK --> L2["Camada 2: Cadeia de Hashes Local<br/>prev_hash bate com última leitura?"]
  L2 --> L3["Camada 3: Plausibilidade Física<br/>Faixa SHT40 (-40..125°C / 0..100% UR)<br/>dT/dt <= 15°C/min · Velocidade GPS <= 140 km/h"]
  L3 -- Impossível --> REJ
  L3 -- OK/Alerta --> L4["Camada 4: Lacre Físico<br/>seal_intact == true?"]
  L4 --> L5["Camada 5: Regras da Bioeconomia<br/>Castanha: UR <= 75%<br/>Açaí: -32°C <= T <= -18°C"]
  L5 --> CHAIN[("Ancoragem On-Chain<br/>Rastreio.registrarLeituraAssinada()<br/>+ PostgreSQL + Alerta no Painel")]
```

### Detalhe importante sobre o que é **REJEITADO** vs o que vira **ALERTA ANCORADO**:
- **Rejeitado (não vai para a blockchain):** assinatura falsa, tag revogada, ataque de replay (nonce errado), ou valor fisicamente impossível do sensor (ex.: 240 °C no SHT40). Isso evita poluir o ledger com lixo ou ataques, mas fica registrado no log de segurança (`validation_logs`).
- **Alerta Ancorado (vai para a blockchain marcado como alerta):** a leitura é **autêntica** (veio de fato da tag legítima), mas indica um problema real na carga — como umidade da castanha a 78,4%, descongelamento do açaí a −11 °C, ou rompimento do lacre físico. **Isso precisa ficar imutável na blockchain** justamente para impedir que alguém esconda o incidente depois!

---

## 5. Roteiro de Validação Experimental (Passo a Passo para o Relatório PIBITI)

1. **Teste de Bancada 1 — Calibração 75% UR (NaCl):** colocar 2 tags nRF52840 + SHT40 num pote hermético com solução saturada de NaCl por 12 h ao lado do termo-higrômetro de referência. Registrar o desvio médio.
2. **Teste de Bancada 2 — Perfil de Energia:** medir com PPK2/INA219 o consumo em sono, medição SHT40, assinatura ECDSA e transmissão BLE/LoRa. Calcular autonomia real.
3. **Teste de Bancada 3 — Cadeia Fria (−20 °C):** colocar a tag com bateria ER14250 dentro do freezer por 24 h; retirá-la por 20 min para simular falha de refrigeração; sincronizar via Bluetooth ao abrir e verificar o alerta ancorado na blockchain.
4. **Teste de Segurança (já automatizado na Plataforma Web):**
   - Enviar leitura normal → `PASS` nas 5 camadas + TX confirmada.
   - Enviar ataque de assinatura falsa → `FAIL` na Camada 1 (bloqueado).
   - Reenviar pacote antigo (replay) → `FAIL` na Camada 1b (bloqueado pelo nonce).
   - Adulterar leitura no PostgreSQL → Auditoria acusa `ADULTERACAO_DETECTADA` imediatamente.
5. **Teste Piloto em Campo (Oriximiná / Santarém):** acompanhar 1 lote real (ou carga experimental) da comunidade/armazém até a UBA usando o celular como gateway *store-and-forward* e validar o QR Code no destino.
