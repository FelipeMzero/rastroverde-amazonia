# 06 — Etapas e Cronograma

## Fase 0 — Antes da seleção (1–2 semanas) 🎯
Objetivo: chegar na conversa com o Prof. Irley com **algo rodando**.

| # | Tarefa | Entregável | Tempo |
|---|---|---|---|
| 0.1 | Ler o edital e o Plano de Trabalho 3; anotar datas/critérios | checklist do doc 01 | 1 h |
| 0.2 | Ler o artigo Tejos et al. (SBSeg 2022) e a página do Origens Brasil | 1 parágrafo de resumo de cada | 3 h |
| 0.3 | Tutorial Solidity + Hardhat (CryptoZombies / docs Hardhat) | ambiente funcionando | 4–6 h |
| 0.4 | ✅ **Feito** em [poc/](poc/README.md): `Rastreio.sol` + 6 testes. Falta: entender cada linha e subir no seu GitHub | repo GitHub `rastroverde-poc` | 2–4 h de estudo |
| 0.5 | ✅ **Feito**: [simular-tag.js](poc/scripts/simular-tag.js) — tag assina leituras (secp256k1), gateway retransmite, auditor detecta adulteração | demo no terminal | ensaiar a apresentação |
| 0.6 | Se tiver a placa: medir consumo de um anúncio BLE | gráfico/print + número em µA | 2–4 h |
| 0.7 | Escrever o pitch de 1 página ([08_pitch_orientador.md](08_pitch_orientador.md)) | PDF/MD | 1 h |

## Plano de 12 meses (após aprovação)

| Mês | Fase | Atividades | Entregáveis |
|---|---|---|---|
| 1 | **1. Fundamentação** | Revisão sistemática curta (Scopus/IEEE/SBC‑SOL: "blockchain traceability agrifood", "Amazon bioeconomy"); estudo EPCIS 2.0, EUDR, LGPD | Quadro comparativo de 15–25 trabalhos |
| 2 | **2. Levantamento de campo** | Visita/entrevista com cooperativa (CEQMO/Coopaflora ou outra indicada pelo orientador); mapear etapas, gargalos, conectividade; termo de consentimento | Mapa da cadeia (BPMN) + requisitos |
| 3 | **3. Modelagem** | Requisitos, casos de uso, modelo de eventos EPCIS, arquitetura, escolha final Besu × Fabric | Documento de arquitetura |
| 4 | **4. Núcleo blockchain** | Rede Besu QBFT (Docker, 4 nós) + Blockscout; contratos + testes + Slither | Rede no ar + contratos testados |
| 5 | **5. Backend/API** | API EPCIS, verificação de assinaturas, ancoragem Merkle, Postgres/PostGIS | API documentada (OpenAPI) |
| 6 | **6. App de campo** | Flutter offline‑first, GPS, fila de sincronização, leitura BLE | APK de teste · **Relatório parcial** |
| 7 | **7. Hardware** | Firmware nRF52 (sensor + log + assinatura), medição de consumo, gateway | Tag protótipo + laudo de consumo |
| 8 | **8. Portal público** | Página QR/GS1 Digital Link, mapa, linha do tempo, verificação de hash; NFC NTAG 424 (opcional) | Portal web |
| 9 | **9. Integração** | Fluxo ponta a ponta com dados reais/simulados; testes de fraude e de carga (Caliper/k6) | Relatório de testes |
| 10 | **10. Piloto** | Teste com 1 cooperativa / 1 lote real (ou simulação em laboratório se o campo não for viável); SUS | Dados do piloto |
| 11 | **11. Resultados** | Análise, artigo, pedido de registro de software no INPI | Artigo submetido · pedido INPI |
| 12 | **12. Encerramento** | Documentação, vídeo demo, relatório final, apresentação no seminário | **Relatório final** |

> **Safra da castanha:** queda dos ouriços dez–jan, coleta/beneficiamento **fev–jun**. Ajuste os meses para que Levantamento (2) e Piloto (10) caiam dentro da safra. Se a bolsa começar em dez/jan, talvez seja melhor **antecipar o levantamento de campo** e fazer o piloto na safra seguinte com açaí (safra principal no 2º semestre no Pará) ou com dados do ano.

```mermaid
flowchart LR
  F0["Fase 0<br/>PoC p/ seleção"] --> F1["M1-3<br/>Pesquisa + campo + modelagem"]
  F1 --> F2["M4-6<br/>Blockchain + API + App"]
  F2 --> F3["M7-8<br/>Hardware + Portal"]
  F3 --> F4["M9-10<br/>Integração + Piloto"]
  F4 --> F5["M11-12<br/>Artigo + INPI + Relatório"]
```

## Marcos de controle (combinar com o orientador)
- **M3**: arquitetura aprovada.
- **M6**: demo ponta a ponta sem hardware (só app + API + blockchain) → relatório parcial.
- **M9**: demo com tag real.
- **M12**: produto registrado/artigo submetido.

## Plano B (se algo travar)
| Risco | Plano B |
|---|---|
| Sem acesso a campo / cooperativa | Dados sintéticos baseados na literatura + entrevista remota |
| Sem verba para hardware | Simulador de tags + 1 placa própria (XIAO nRF52840 ≈ R$ 80) |
| Besu complexo demais | Rede de desenvolvimento Hardhat/Anvil, mesmo código Solidity |
| Pouco tempo | Cortar NFC e LoRa; manter BLE logger + QR |

## Rotina semanal sugerida (bolsa ~20 h/semana — confirmar carga)
- 2 h: leitura/estudo
- 14 h: desenvolvimento
- 2 h: documentação (diário de bordo no repositório)
- 1 h: reunião com orientador
- 1 h: organização (issues/Kanban no GitHub)
