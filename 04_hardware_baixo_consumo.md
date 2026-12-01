# 04 — Sua pesquisa de hardware de baixo consumo se encaixa?

## Resposta curta
**Sim, e muito bem**, mas como **camada física/de coleta de dados** do sistema, não como substituto da blockchain.

O ponto fraco conhecido de toda rastreabilidade por blockchain é o **problema do oráculo**: a blockchain garante que o registro *não muda depois de gravado*, mas não garante que ele era *verdadeiro na hora da gravação*. Se alguém digita "castanha do Trombetas, armazenada seca" e é mentira, a mentira vira imutável.

Uma tag de baixo consumo que **mede (temperatura, umidade, movimento, abertura do lacre) e assina digitalmente o que mediu** transforma o dado em evidência. Esse é o diferencial que a maioria dos projetos (inclusive os citados no doc 02) não tem.

```mermaid
flowchart LR
  T["Tag BLE/LoRa no lote<br/>mede + assina"] -->|BLE / LoRa| G["Gateway<br/>celular do agente, barco, armazém"]
  G -->|quando houver internet| API["Backend / Oráculo<br/>verifica assinatura"]
  API -->|hash + raiz Merkle| BC[("Blockchain<br/>Besu QBFT")]
  API --> DB[("Postgres<br/>dados completos")]
  C["Consumidor / comprador UE"] -->|QR Code| WEB["Página de rastreio"]
  WEB --> DB
  WEB -->|confere hash| BC
```

## Tags tipo AirTag na Amazônia: o que serve e o que não serve

Uma AirTag é: **beacon BLE** + **rede de "achadores"** (milhões de iPhones que repassam a localização) + **criptografia ponta a ponta** com chaves que mudam o tempo todo.

| Ideia da AirTag | Funciona no interior da Amazônia? | O que fazer |
|---|---|---|
| Beacon BLE de consumo ultrabaixo (moeda CR2032 por anos) | ✅ Sim | Reaproveitar integralmente |
| Rede de achadores Apple/Google | ❌ Quase não: poucos celulares no Alto Trombetas, rede proprietária, usar com tag DIY (OpenHaystack) não é homologado e vai contra os termos; e tags fora do padrão **DULT** (anti‑perseguição, IETF) disparam alertas | Criar uma **rede de achadores comunitária**: celulares dos agentes da cooperativa, gateway no barco e no armazém |
| Criptografia/assinatura no dispositivo | ✅ Sim, e é o mais importante | Chave privada dentro do chip; cada leitura assinada |
| Localização por GPS | ⚠️ Caro em energia e ruim sob copa densa | Usar **localização do gateway** (o celular tem GPS) + GPS na tag só em eventos |

> Ou seja: **pegue a eletrônica e a criptografia da AirTag, troque a rede da Apple por uma rede "store‑and‑forward" própria.** O dado fica guardado na tag/gateway e sobe quando o barco chega a Oriximiná (4G) ou a um ponto com Starlink.

## Três níveis de hardware (do mais barato ao mais completo)

### Nível 0 — NFC autenticável (por embalagem) · ~R$ 3–6/unidade
- Etiqueta **NTAG 424 DNA**: cada toque gera uma URL com código criptográfico único (SUN/SDM) → impossível clonar com uma foto de QR Code.
- Sem bateria. Serve para o **produto final** (pote de castanha, polpa) e o consumidor toca com o celular.
- Complementa o QR Code (que pode ser copiado).

### Nível 1 — Tag BLE "logger" do lote (sua pesquisa) · ~R$ 60–120/unidade em protótipo
- SoC **nRF52832/nRF52840** (BLE, ARM Cortex‑M4; o 52840 tem acelerador criptográfico CryptoCell‑310) — melhor que ESP32 para bateria.
- Sensor **SHT40** (temperatura + umidade), opcional **LIS2DH12** (acelerômetro: queda/movimento) e **reed switch/sensor de luz** (lacre aberto).
- Grava leituras na flash; quando um gateway se aproxima, descarrega via BLE.
- Uso: saca de castanha (umidade → risco de aflatoxina), caixa de açaí congelado (quebra da cadeia fria).

### Nível 2 — Tag LoRa para transporte · ~R$ 150–300/unidade em protótipo
- nRF52840 + **SX1262** (ex.: módulo RAK4631 / placas Heltec, LilyGo) em **AU915**.
- Alcance de km ao longo do rio, rede **Meshtastic** (mesh) ou **LoRaWAN** (ChirpStack) num gateway no porto.
- Uso: acompanhar o barco/carga no trajeto comunidade → Oriximiná/Óbidos/Santarém.
- Opcional futuro: IoT via satélite (Myriota, Lacuna/LoRa via satélite, Sateliot NB‑IoT NTN) para trechos sem cobertura nenhuma — fora do escopo de 12 meses, mas vale citar.

## Orçamento de energia (estimativas a validar em bancada)

**Nível 1 — nRF52 + SHT40, anúncio BLE a cada 2 s, leitura a cada 10 min**

| Componente | Corrente média aprox. |
|---|---|
| nRF52 em sono com RTC | ~1,5 µA |
| Anúncio BLE a cada 2 s (0 dBm) | ~5 µA |
| SHT40 (1 medição/10 min) | < 0,1 µA |
| **Total** | **≈ 7 µA** |

- CR2032 (≈160 mAh úteis) → 160 mAh ÷ 0,007 mA ≈ 22.800 h ≈ **2,5 anos** em temperatura ambiente.
- ⚠️ **Açaí congelado (−18 a −25 °C):** a CR2032 perde muita capacidade e tensão no frio. Use **lítio‑cloreto de tionila (Li‑SOCl₂), ex.: ER14250 (~1.200 mAh, −55 a +85 °C)**.
- Armazenamento: 8 bytes/leitura × 144 leituras/dia ≈ 1,2 KB/dia → 256 KB de flash ≈ **200+ dias** de histórico.
- ⚠️ Caixa metálica/freezer bloqueia BLE → modo logger: grava dentro, descarrega na saída.

**Nível 2 — nRF52840 + SX1262, 1 pacote LoRa (SF9, 20 bytes, 14 dBm) a cada 15 min**
- TX ≈ 45 mA × ~0,19 s ≈ 8,5 mC por pacote → ≈ 9 µA em média + ~3 µA de sono ≈ **12 µA**.
- GPS é o vilão: um *cold fix* de 30 s a ~25 mA gasta mais que **um dia** de LoRa. Só ligar GPS em eventos.
- Pico de TX (até ~120 mA a 22 dBm) **derruba CR2032** → usar Li‑SOCl₂ AA, 18650, ou supercapacitor de buffer.

> Referências de consumo: datasheets Nordic nRF52840, Semtech SX1262, Sensirion SHT40; estimativas de vida de CR2032 em interval de 1 s ≈ 9 µA / ~2,4 anos (Hubble/Nordic). **Meça com um medidor de corrente (Nordic PPK2, Otii, ou um INA219 barato) — isso vira dado do seu relatório.**

## Segurança: como a tag "prova" o dado

1. **Provisionamento**: cada tag gera um par de chaves (ECDSA P‑256) dentro do chip (CryptoCell do nRF52840 ou um secure element **ATECC608B**, ~R$ 15). A chave pública é registrada no smart contract `DeviceRegistry` ligada ao ID do lote.
2. **Cadeia de hashes local**: cada leitura inclui o hash da anterior → apagar ou trocar uma leitura quebra a cadeia.
3. **Assinatura do lote de leituras** quando o gateway descarrega.
4. **Backend/oráculo** verifica a assinatura e grava na blockchain só o **hash/raiz Merkle** do lote de leituras + referência ao evento EPCIS.
5. Qualquer pessoa pode baixar os dados brutos, recalcular o hash e conferir com a blockchain.

> ✅ Esse fluxo (tag assina → gateway qualquer retransmite → contrato verifica → auditor detecta adulteração) já está demonstrado em software em [poc/scripts/simular-tag.js](poc/scripts/simular-tag.js). O próximo passo é portar a parte "tag" para o firmware do nRF52.

> Observação técnica: verificar P‑256 dentro do contrato é caro em EVM sem pré‑compilado (RIP‑7212 só existe em algumas redes). Solução simples: verificar no oráculo e **guardar a assinatura** junto, para auditoria externa. Alternativa: secp256k1 (nativa no Ethereum via `ecrecover`) — checar suporte no CryptoCell‑310 / usar biblioteca micro‑ecc.

## Gateway: o mais barato é o celular
| Opção | Custo | Comentário |
|---|---|---|
| **App Android do agente da cooperativa** (escaneia BLE, guarda offline, sobe quando tiver rede) | R$ 0 extra | **Recomendado para o MVP** — vira o "achador" da rede comunitária |
| ESP32‑S3 + SX1262 + painel solar 10 W + bateria, no barco/armazém | ~R$ 250–400 | Automático, sem depender de pessoa |
| Raspberry Pi Zero 2 W + LoRa HAT | ~R$ 300–500 | Pode rodar nó leve/cliente e fila local |

## Lista de compras do protótipo (estimativa, preços variam)
| Item | Qtd | ~R$ |
|---|---|---|
| Placa nRF52840 (Seeed XIAO nRF52840 / Nice!Nano / Adafruit) | 2 | 120–250 |
| Sensor SHT40 (breakout) | 2 | 40–80 |
| Módulo LoRa SX1262 (Heltec/LilyGo/RAK) | 2 | 150–300 |
| Bateria ER14250 + suporte / CR2032 | 4 | 40–80 |
| Etiquetas NTAG 424 DNA | 10 | 40–60 |
| Caixinha IP65, fios, protoboard | — | 50 |
| **Total** | | **~R$ 450–800** |

## Riscos e como apresentar ao orientador
- **Escopo**: o plano é de *blockchain*. Proponha o hardware como **módulo de integração (Fase 4)**, e não como o núcleo; o núcleo continua sendo o sistema + smart contracts. Se não houver verba, a Fase 4 pode ser feita com **simulador de tags** (script que gera leituras assinadas) e 1–2 placas próprias.
- **Anatel**: protótipo de pesquisa ok; produto comercial precisa de módulos homologados.
- **Ética/privacidade**: rastrear *lotes*, não *pessoas*. Não usar tags que possam virar ferramenta de perseguição (o próprio DULT existe por isso).
- **Pode virar patente/modelo de utilidade** (ex.: "lacre eletrônico assinado para sacas de castanha") → produto PIBITI forte. Consultar a Agência de Inovação da UFOPA antes de publicar.
