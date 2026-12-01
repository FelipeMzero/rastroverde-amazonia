# 11 — Plano Completo de Desenvolvimento de Hardware (RastroVerde)

> Guia prático de engenharia cobrindo **o que é o hardware**, **o que e onde comprar no Brasil (BOM com 3 orçamentos)**, **esquema elétrico e cuidados críticos de bateria**, **passo a passo de configuração do firmware até a blockchain**, **testes de bancada/campo** e **cronograma de 12 semanas** até uma placa própria (PCB).

---

## 1. O que será o Hardware (Arquitetura em 3 Dispositivos)

O hardware do RastroVerde resolve o **problema do oráculo** (garantir que o dado físico seja verdadeiro *antes* de entrar na blockchain) usando a mesma filosofia de baixo consumo de uma **Apple AirTag**, mas adaptada para a realidade sem 4G da Amazônia (*Store-and-Forward* + rede comunitária/fluvial):

```mermaid
flowchart LR
  subgraph Carga["1. Na Saca / Caixa Térmica"]
    T1["RV-Tag-BLE<br/>XIAO nRF52840 + SHT40<br/>Reed Switch + Flash<br/>~7 uA (anos de bateria)"]
  end

  subgraph Transporte["2. No Barco / Porto (Óbidos → Belém)"]
    T2["RV-Node-LoRa<br/>nRF52840 + SX1262 (AU915)<br/>Antena 915 MHz + Solar/LiPo"]
    GW["Celular Android (PWA)<br/>Web Bluetooth + IndexedDB"]
  end

  subgraph Varejo["3. Na Embalagem Final"]
    T3["RV-Seal-NFC<br/>NTAG 424 DNA<br/>AES-128 SUN/SDM"]
  end

  subgraph Plataforma["Plataforma RastroVerde (Docker)"]
    API["Node.js API<br/>POST /gateway/binary (24B)<br/>Validação em 5 Camadas"]
    BC[("Rastreio.sol<br/>Merkle Batch + ECDSA")]
  end

  T1 -- "BLE GATT (24B)" --> GW
  T1 -. "BLE / LoRa" .-> T2
  T2 -- "LoRa AU915 → MQTT/HTTP" --> API
  GW -- "4G / Starlink" --> API
  T3 -- "Toque celular (URL dinâmica)" --> API
  API --> BC
```

| Dispositivo | Onde vai fisicamente | Função principal | Rádio / Energia |
|---|---|---|---|
| **RV-Tag-BLE** *(Nível 1 — Foco principal)* | Presa à boca da saca de castanha ou dentro do baú térmico de açaí | Mede **Temperatura + Umidade** a cada 10 min, monitora **lacre físico**, encadeia hashes na flash offline e **assina** com chave privada inviolável | BLE 5.0 · CR2032 (castanha) ou **ER14250** (açaí −20 °C) |
| **RV-Node-LoRa** *(Nível 2 — Fluvial)* | Cabine do barco regional (`B/M Amazônia Bio I`) e porto comunitário | Transmite pacotes binários de **24 bytes** a quilômetros pelo rio em **915 MHz (AU915)** via LoRa/Meshtastic | LoRa SX1262 (AU915) · Bateria LiPo/18650 + painel solar 10 W |
| **RV-Seal-NFC** *(Nível 0 — Embalagem)* | Pote/pacote final vendido ao consumidor ou exportado | Impede cópia de QR Code: cada toque gera URL criptográfica única (**SUN/SDM AES-128**) | NFC passivo (sem bateria) |

---

## 2. Lista de Materiais (BOM) e Como Comprar no Brasil

Os preços abaixo refletem médias pesquisadas no mercado brasileiro (lojas nacionais com NF-e e importação via AliExpress *Remessa Conforme*).

### Opção A — Kit Enxuto (MVP de Bancada · **~R$ 340 a R$ 480**)
*Ideal para começar já, testar com o PWA Web Bluetooth e apresentar hardware real na entrevista do PIBITI.*

| Item | Especificação exata | Qtd | Preço unit. (R$) | Subtotal (R$) | Onde comprar |
|---|---|---:|---:|---:|---|
| Microcontrolador BLE | **Seeed Studio XIAO nRF52840** *(normal ou Sense)* | 2 | 100 – 140 | 200 – 280 | RoboCore / Mercado Livre |
| Sensor Temp/Umidade | **Módulo Sensirion SHT40 I2C** *(alternativa: SHT31)* | 2 | 25 – 45 | 50 – 90 | Mercado Livre / Usinainfo |
| Lacre Físico | **Reed Switch** (ampola + ímã neodímio) | 4 | 3 – 6 | 12 – 24 | MakerHero / Mercado Livre |
| Medidor de Corrente | **Módulo INA219 I2C** (para medir consumo na bancada) | 1 | 18 – 30 | 18 – 30 | MakerHero / Usinainfo |
| Energia + Protoboard | Bateria LiPo 3,7 V 300–500 mAh + protoboard + jumpers | 2 | 25 – 35 | 50 – 70 | RoboCore / MakerHero |
| Calibração 75,3% UR | Pote hermético + sal puro (NaCl) + água destilada | 1 | 15 | 15 | Mercado local |
| **Total Kit Enxuto** | | | | **R$ 345 – 509** | |

### Opção B — Kit Completo PIBITI (Campo Castanha + Açaí + LoRa Fluvial · **~R$ 1.150 a R$ 1.650**)
*Adiciona tudo do Kit Enxuto + transporte fluvial LoRa AU915, bateria para freezer −20 °C, proteção IP65 e selos NFC anticlonagem.*

| Item adicional (além do Kit A) | Especificação exata | Qtd | Preço unit. (R$) | Subtotal (R$) | Onde comprar |
|---|---|---:|---:|---:|---|
| Rádio LoRa Fluvial (915 MHz) | **Heltec WiFi LoRa 32 V3 (915 MHz)** *ou* **Wio-SX1262 for XIAO** *ou* **RAK4631 Starter Kit** | 2 | 180 – 320 | 360 – 640 | Mercado Livre / AliExpress |
| Elemento Seguro *(opcional p/ ESP32)* | **Breakout Microchip ATECC608B (I2C)** | 2 | 45 – 75 | 90 – 150 | AliExpress / Mouser |
| Bateria Frio Extremo (Açaí) | **ER14250 Li-SOCl₂ 3,6 V** (−55 a +85 °C) + suporte | 3 | 35 – 48 | 105 – 144 | Casa da Pilha / Mercado Livre |
| Buffer de Pulso + Isolamento | **Supercapacitor LIC 3,8 V (100–400 mF)** + diodo Schottky + chave slide | 2 | 25 – 40 | 50 – 80 | AliExpress / Mouser |
| Etiquetas NFC Anticlonagem | **NXP NTAG 424 DNA** (adesivo 25–30 mm) | 10 | 5 – 9 | 50 – 90 | AliExpress (*Remessa Conforme*) |
| Invólucro Amazônia | **Caixa estanque IP65** (~10×6 cm) + **membrana PTFE respirável** (vent plug) | 3 | 25 – 45 | 75 – 135 | Mercado Livre / AliExpress |
| Antena LoRa Externa (Barco) | Antena omnidirecional **915 MHz 3–5 dBi** + cabo SMA/IPEX | 2 | 35 – 60 | 70 – 120 | Mercado Livre |
| **Total Kit Completo (A + B)** | | | | **R$ 1.145 – 1.868** | |

### Opção C — Instrumentação de Laboratório UFOPA (se houver edital de custeio FAPESPA / CNPq)
- **Nordic Power Profiler Kit II (PPK2)** (~R$ 650–950 via Mouser/DigiKey/ML): mede de 200 nA a 1 A em tempo real — gera o gráfico de consumo perfeito para artigo científico.
- **Termo-higrômetro digital calibrado (RBC/INMETRO)** (~R$ 250–400): referência metrológica para validar o erro do SHT40.
- **Receptor RTL-SDR V4** (~R$ 220–300): visualiza transmissões na faixa 915 MHz (conformidade Anatel AU915).

### Guia Prático de Compra no Brasil (Recurso Próprio vs Verba Pública UFOPA)
1. **Regra de ouro para LoRa no Brasil:** compre **EXCLUSIVAMENTE 915 MHz (AU915)** — nunca 433 MHz ou 868 MHz (Europa), que violam a regulamentação da Anatel.
2. **Comprando com recurso próprio / bolsa:**
   - Placas e sensores comuns: **RoboCore**, **MakerHero (FilipeFlop)**, **Usinainfo** e **Mercado Livre Full** (chega em 2–7 dias no Pará).
   - Itens específicos (NTAG 424 DNA, Wio-SX1262, ATECC608B, membrana PTFE, LIC 3,8 V): **AliExpress** sob *Remessa Conforme* (imposto já pago no checkout, entrega em 15–25 dias). Divida pedidos para manter cada remessa abaixo de US$ 50 quando possível.
3. **Comprando com verba institucional (UFOPA / PROPPIT / CNPq / FAPESPA):**
   - Exige **3 orçamentos formais** com CNPJ, **Nota Fiscal eletrônica (NF-e)** e fornecedores regulares no Brasil. Priorize **RoboCore**, **MakerHero**, **Usinainfo**, **Farnell/Newark Brasil** ou distribuidores nacionais com CNPJ.
   - Itens abaixo de R$ 1.500 geralmente entram como **material de consumo** (mais fácil de prestar contas do que equipamento permanente).

---

## 3. Arquitetura Elétrica, Pinagem e Cuidados Críticos

### Pinagem Exata — `RV-Tag-BLE` (Seeed XIAO nRF52840 + SHT40 + Lacre + ATECC608B)

> **ATENÇÃO ELÉTRICA:** Todos os pinos GPIO do nRF52840 operam em **3,3 V**. Nunca aplique 5 V nos pinos `D0–D10`.

| Componente | Pino do Módulo | Pino no XIAO nRF52840 | Observação |
|---|---|---|---|
| **Sensor SHT40** *(I2C `0x44`)* | `VIN` / `3V3` | `3V3` | Alimentado pelo regulador interno (ou por pino GPIO se quiser corte total) |
| | `GND` | `GND` | Terra comum |
| | `SDA` | **`D4` (P0.04)** | Barramento I2C dados |
| | `SCL` | **`D5` (P0.05)** | Barramento I2C clock |
| **ATECC608B** *(opcional, I2C `0x60`)* | `VCC` / `GND` / `SDA` / `SCL` | `3V3` / `GND` / **`D4`** / **`D5`** | Compartilha o mesmo barramento I2C do SHT40 sem conflito de endereço |
| **Lacre Físico (Reed Switch / Fio)** | Terminal A | **`D2` (P0.28)** | Configurado como `INPUT_PULLUP` + interrupção `RISING` (`PIN_SEAL_SWITCH = 2` no firmware!) |
| | Terminal B | `GND` | Com lacre fechado/ímã próximo, pino fica `LOW`; abrir/cortar vai para `HIGH` e dispara latch irreversível |
| **Wio-SX1262 LoRa** *(opcional)* | `SCK` / `MISO` / `MOSI` | **`D8`** / **`D9`** / **`D10`** | Encaixe direto (stack) sobre o XIAO nRF52840 |

### ⚠️ ALERTA CRÍTICO DE SEGURANÇA: Bateria no XIAO nRF52840

Os pads `BAT+` / `BAT-` na parte inferior do **Seeed XIAO nRF52840** estão ligados diretamente ao CI carregador de LiPo **BQ25101**:
- **Com bateria LiPo recarregável (3,7 V):** pode soldar direto em `BAT+` / `BAT-` e recarregar normalmente pela USB-C (ótimo para bancada e para castanha em temperatura ambiente).
- **Com bateria primária NÃO recarregável (`ER14250 Li-SOCl₂ 3,6 V` para freezer −20 °C ou `CR2032`):**
  - **NUNCA conecte a USB-C com uma bateria primária ligada aos pads `BAT+`/`BAT-`!** O BQ25101 tentará forçar carga numa célula de lítio primária → **risco grave de superaquecimento, vazamento ou explosão.**
  - **Como montar com segurança:**
    1. Coloque uma **chave seletora física (ou conector JST removível)** isolando totalmente a bateria antes de plugar o cabo USB-C para gravar firmware; **e/ou**
    2. Alimente o trilho de 3,3 V via **diodo Schottky de baixa queda** + regulador LDO de baixíssima corrente quiescente (**STMicro STLQ020**, $I_q \approx 300\text{ nA}$, ou **MCP1711**, $I_q \approx 600\text{ nA}$).
    3. **Para uso com LoRa SX1262 + ER14250:** a ER14250 tem alta resistência interna e sofre queda de tensão (*brownout*) nos picos de 100–120 mA do TX LoRa. Coloque em paralelo um **Supercapacitor LIC 3,8 V (100–400 mF)** — nunca use supercapacitor EDLC comum de 2,7 V em bateria de 3,6 V!

### Proteção Mecânica para o Clima da Amazônia (Chuva, Calor e 95% UR)
- **Caixa ABS IP65** vedada com anel de borracha.
- **Janela respirável:** faça um furo de 8 mm sobre o sensor SHT40 e cole uma **membrana PTFE hidrofóbica (tipo Gore-Tex)** — permite que o vapor d'água entre para medir a umidade real da saca, mas bloqueia água líquida, respingos de chuva e poeira da castanha.
- **Proteção da placa:** aplique verniz protetor (*conformal coating* acrílico ou silicone) sobre as trilhas da placa — **protegendo com fita Kapton a janela branca do sensor SHT40** antes de aplicar!
- **Lacre da saca:** passe um fio esmaltado fino (ou cabo do reed switch) pelo cordão de fechamento da saca; se alguém cortar ou abrir a boca da saca no porão do barco, o pino `D2` abre e grava `seal_intact = false` permanentemente na memória assinada.

---

## 4. Como Configurar Passo a Passo (do Zero até a Blockchain)

O firmware base já está criado no repositório em [`plataforma/firmware/rastroverde_tag.ino`](plataforma/firmware/rastroverde_tag.ino) e [`plataforma/firmware/platformio.ini`](plataforma/firmware/platformio.ini).

### Passo 1 — Instalar o ambiente de gravação
1. Instale o **VS Code** + extensão **PlatformIO IDE** (recomendado) ou **Arduino IDE 2.x**.
2. Abra a pasta `plataforma/firmware/` no PlatformIO.
3. Conecte a placa **Seeed XIAO nRF52840** via cabo USB-C de dados (sem bateria primária conectada!).
4. Compile e grave o firmware:
   ```bash
   cd plataforma/firmware
   pio run -e xiao_nrf52840 -t upload
   pio device monitor -b 115200
   ```
   *(Se estiver testando com ESP32-C3, use `-e esp32c3`.)*

### Passo 2 — Verificar a leitura do sensor e o Frame Binário de 24 bytes
No monitor serial (115200 bps), você verá a cada ciclo um frame hexadecimal de **48 caracteres (= 24 bytes exatos)**:
```text
FRAME24:0ac819640ba40101ffe2b9dcfcb0dcd06b0f0b2000000000
```
Esse layout Big-Endian bate **byte a byte** com o decodificador em [`plataforma/app/src/validator.js`](plataforma/app/src/validator.js):
- Bytes `0..1`: Temperatura (`int16`, °C × 100 → `0x0ac8` = `27,60 °C`)
- Bytes `2..3`: Umidade (`uint16`, % × 100 → `0x1964` = `65,00 %`)
- Bytes `4..5`: Bateria (`uint16`, mV → `0x0ba4` = `2980 mV`)
- Byte `6`: Flags (`0x01` = lacre intacto, `0x00` = lacre violado)
- Byte `7`: Versão do protocolo (`0x01`)
- Bytes `8..11` / `12..15`: Latitude / Longitude (`int32`, graus × $10^6$)
- Bytes `16..19`: Timestamp Unix (`uint32`, segundos)
- Bytes `20..23`: Nonce anti-replay (`uint32`)

### Passo 3 — Provisionamento Criptográfico Seguro (Identidade da Tag)
Na versão de campo (com `micro-ecc` ou `ATECC608B` habilitado no firmware):
1. **No primeiro boot de fábrica (em bancada segura na UFOPA):** o chip gera aleatoriamente sua chave privada `secp256k1` usando o TRNG de hardware (`CryptoCell-310` / `ATECC608B`) e grava na área protegida (nunca mais é exibida).
2. A placa imprime na serial apenas o seu **endereço Ethereum público** (ex.: `0x7A3f...91E2`).
3. Na plataforma web **RastroVerde** (<http://localhost:3000>):
   - Vá em **Hardware & Tags → Provisionar Tag**.
   - Selecione **Modo: Hardware Físico Real**, informe o `UID` (ex.: `TAG-BLE-REAL01`) e cole o **endereço público `0x...`** da placa.
   - Clique em **Vincular** e associe ao lote (isso chama `Rastreio.vincularTag(tagAddress, loteId)` na blockchain).

### Passo 4 — Testar a conexão real da placa com a Plataforma Web (2 caminhos)
- **Caminho 1 — Direto pelo celular Android / Desktop (Web Bluetooth):**
  1. Abra a plataforma no **Google Chrome** (Android ou PC com Bluetooth) em `http://localhost:3000` (ou HTTPS).
  2. Vá em **Hardware & Tags → Gateway de Campo PWA → Conectar Tag BLE Real (nRF52)**.
  3. Selecione **`RastroVerde-TAG01`** na janela do Bluetooth — o navegador lê o serviço GATT `19b10000-e8f2-537e-4f6c-d104768a1214` e exibe o frame de 24 bytes em tempo real!
- **Caminho 2 — Via Gateway HTTP / LoRa (`POST /api/hardware/gateway/binary`):**
  ```bash
  curl -X POST http://localhost:3000/api/hardware/gateway/binary \
    -H "Content-Type: application/json" \
    -d '{
      "tag_uid": "TAG-BLE-ORX01",
      "gateway_id": "GW-BANCADA-UFOPA",
      "frame": "0ac819640ba40101ffe2b9dcfcb0dcd06b0f0b2000000000",
      "encoding": "hex",
      "auto_sign_demo": true
    }'
  ```
  *(Em produção com a chave no chip, envia-se `"signature": "0x..."` gerada pela própria tag e `auto_sign_demo: false`.)*

### Passo 5 — Configuração LoRa AU915 (Brasil / Anatel)
Para os nós de barco (`Wio-SX1262` / `Heltec V3` / `RAK4631`):
- **Região:** `AU915` (915–928 MHz), **Sub-banda 2** (padrão ChirpStack / TTN Brasil: canais 8 a 15, 916,8–918,2 MHz).
- **Spreading Factor:** `SF9` ou `SF10` (bom compromisso entre alcance de vários km sobre o rio e tempo no ar curto; 24 bytes em SF10 levam ~370 ms).
- **Potência TX:** começar em **14 dBm** (subir até 20–22 dBm apenas com antena bem casada e dentro do limite EIRP da Anatel — Ato nº 14.448/2017).
- **Alternativa off-grid sem gateway LoRaWAN:** gravar **Meshtastic** nos rádios do barco + porto para retransmitir mensagens via rede mesh comunitária e coletar na porta serial/MQTT.

### Passo 6 — Configuração das Etiquetas NFC (`NTAG 424 DNA`)
1. Use o app oficial **NXP TagXplorer** (Desktop com leitor ACR122U) ou **NFC Tools / TagWriter / NTAG 424 DNA Programmer** (Android).
2. Grave uma chave **AES-128** única por etiqueta (registrada no banco da plataforma).
3. Ative **SDM/SUN** apontando para:
   `https://rastroverde.ufopa.edu.br/lote.html?code=CAST-ORX-2026-001&picc_data=00000000000000000000000000000000&cmac=0000000000000000`
4. A cada toque de um celular, o chip substitui dinamicamente `picc_data` (UID + contador incremental criptografado) e `cmac`, impedindo clonagem.

---

## 5. Otimização de Consumo e Testes de Bancada (Evidências para o PIBITI)

### Checklist de Firmware para atingir ~7–15 µA médios no nRF52840
- [ ] Habilitar o conversor DC/DC interno: `NRF_POWER->DCDCEN = 1;` (reduz corrente ativa do rádio/CPU em ~40%).
- [ ] Desligar todos os LEDs da placa e cortar a interface Serial USB (`Serial.end()`) no build de produção.
- [ ] Colocar o pino de leitura de bateria (`P0.14` no XIAO nRF52840) em alta impedância fora da medição para não vazar corrente pelo divisor resistivo.
- [ ] Usar **intervalo de advertising BLE de 2 s** (ou só ligar BLE ao pressionar botão/aproximar ímã de ativação) + leitura SHT40 a cada 10 min (`SHT4X_LOW_PRECISION` gasta ~2 ms).
- [ ] Usar **Merkle Batch** no descarregamento: assinar 1 raiz Merkle a cada 6–12 horas gasta fração de milissegundo de CPU, em vez de assinar cada amostra.

### 4 Testes Experimentais Obrigatórios (viram tabelas e gráficos do relatório!)

| Teste | Como montar na bancada | Meta de aprovação |
|---|---|---|
| **1. Calibração 75,3% UR (NaCl)** | Coloque 2 colheres de sal de cozinha num pote hermético, umedeça até virar "areia molhada" (sem poça solta), coloque a tag SHT40 suspensa acima (sem encostar no sal) + termo-higrômetro de referência por 12 h a ~25 °C | Leitura estável entre **73,5% e 77,0% UR** (erro < ±2% exatamente no limiar crítico da aflatoxina!) |
| **2. Perfil de Corrente (Autonomia)** | Ligue o **INA219** (com resistor shunt trocado para 1 Ω ou 10 Ω para melhor resolução em µA) ou **Nordic PPK2** em série com a bateria por 1 hora de operação real | Corrente em sono **< 15 µA**; projeção de autonomia **> 1 ano** em CR2032 ou **> 3 anos** em ER14250 |
| **3. Teste de Freezer (−20 °C — Açaí)** | Coloque 1 tag com **CR2032** e 1 tag com **ER14250** dentro de um freezer a −20 °C por 24 h; retire por 25 min para simular falha do gerador do barco; sincronize via BLE | Confirmar falha/queda da CR2032 vs estabilidade da ER14250 + alerta de quebra de cadeia fria ancorado na blockchain |
| **4. Teste de Lacre + Enlace RF** | Romper o reed switch com a tag fora da rede; depois aproximar o celular Android (BLE) e testar alcance LoRa AU915 em campo aberto/beira de rio anotando RSSI/SNR a 200 m, 1 km, 3 km | Flag `seal_intact=false` imutável na blockchain + mapa de perda de sinal (RSSI) no rio |

---

## 6. Cronograma de Desenvolvimento do Hardware (12 Semanas)

```mermaid
flowchart LR
  S1["Semanas 1–2<br/>Compra Kit Enxuto +<br/>Setup PlatformIO"] --> S2["Semanas 3–4<br/>Bancada I2C (SHT40) +<br/>Lacre + Frame 24B + BLE"]
  S2 --> S3["Semanas 5–6<br/>Assinatura ECDSA no Chip +<br/>Integração Web Bluetooth"]
  S3 --> S4["Semanas 7–8<br/>Otimização Sleep (µA) +<br/>Calibração NaCl + Freezer"]
  S4 --> S5["Semanas 9–10<br/>Módulo LoRa AU915 +<br/>Caixa IP65/PTFE + Campo"]
  S5 --> S6["Semanas 11–12<br/>Projeto PCB KiCad +<br/>Relatório PIBITI / INPI"]
```

| Semanas | Entregável concreto |
|---|---|
| **1–2** | Compra do Kit Enxuto (~R$ 350–450), instalação do PlatformIO, blink/serial no XIAO nRF52840 |
| **3–4** | SHT40 lendo T/UR real + reed switch com interrupção + emissão do `FRAME24` compatível com a plataforma Docker |
| **5–6** | Integração da biblioteca `micro-ecc` (ou `ATECC608B`) assinando `secp256k1` no chip + descarga real via Web Bluetooth no Chrome Android direto na blockchain |
| **7–8** | Medição de consumo (INA219/PPK2), ativação de Deep Sleep + DCDC, testes de bancada (**NaCl 75,3% UR** e **Freezer −20 °C**) |
| **9–10** | Montagem dentro da caixa IP65 com membrana PTFE + teste de enlace LoRa AU915 (barco/rio) + teste piloto numa saca real de castanha/caixa de açaí |
| **11–12** | Desenho da **Versão 2 em PCB customizada (KiCad)** (sem placa dev, sem LEDs, custo em lote ~R$ 45–65/unidade via JLCPCB) + avaliação de **Modelo de Utilidade no INPI** junto à Agência de Inovação da UFOPA |

---

## 7. Questões Legais, Anatel e Propriedade Intelectual (PIBITI)
- **Anatel:** durante a pesquisa acadêmica em bancada e piloto restrito (sem comercialização), o uso experimental na faixa ISM **915–928 MHz** é padrão, respeitando limites de potência. Para qualquer **implantação comercial ou em escala**, basta usar módulos com **certificação Anatel** pré-existente (ex.: módulos Nordic/RAK/Espressif homologados), o que reduz drasticamente o custo de homologação final.
- **Propriedade Intelectual (INPI):** o conjunto *"lacre eletrônico de baixo consumo com circuito rompível, assinatura criptográfica em borda e ancoragem Merkle para cadeias extrativistas"* tem ótimo potencial para **Pedido de Modelo de Utilidade** (além do **Registro de Programa de Computador** da plataforma Node.js + firmware). **Regra importante:** converse com o orientador e com a Agência de Inovação (AIT/UFOPA) *antes* de publicar detalhes mecânicos inéditos em artigo, para não perder o requisito de novidade.
