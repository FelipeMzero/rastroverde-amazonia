# 03 — O que temos (inventário)

> Preencha os `[ ]` com o que for verdade. Isto vira a seção "competências" da conversa com o orientador e mostra onde estudar.

## 1. O que você (Felipe) já traz
| Ativo | Status | Como usar no projeto |
|---|---|---|
| Pesquisa em **hardware de baixo consumo / tags de rastreamento tipo AirTag** | em andamento | Camada física do sistema: tag de lote/sensor que gera o dado *assinado* que vai para a blockchain (resolve o "problema do oráculo") |
| Desenvolvimento de sistemas | [ ] backend [ ] frontend [ ] mobile [ ] banco de dados | API, app de campo, painel |
| Blockchain | [ ] Solidity [ ] Hardhat/Foundry [ ] Fabric [ ] nenhum ainda | Smart contracts de rastreio |
| Embarcados | [ ] Arduino/ESP32 [ ] nRF52/Zephyr [ ] BLE [ ] LoRa | Firmware da tag e do gateway |
| Git/GitHub, Linux, Docker | [ ] | Infra da rede Besu e CI |

## 2. O que a UFOPA / o contexto oferece
- **Orientador** com linha de pesquisa justamente em blockchain + bioeconomia.
- **Campus Oriximiná** (confirmar) → perto das cooperativas de castanha **CEQMO** e **Coopaflora** e de comunidades quilombolas do Trombetas. Acesso a campo real é raro e valioso.
- Possível acesso à **RNP** (parceira da RBB) e a laboratórios do curso.
- Seminário anual de IC/IT da UFOPA para apresentar resultados.

## 3. O que existe pronto e é gratuito (não precisa construir)
| Camada | Ferramenta open source |
|---|---|
| Blockchain | Hyperledger Besu, Hardhat, Foundry, OpenZeppelin Contracts, ethers.js/viem |
| Padrão de dados | OpenEPCIS (implementação EPCIS 2.0), bibliotecas GS1 Digital Link |
| Armazenamento off‑chain | PostgreSQL/PostGIS, IPFS (opcional) |
| App de campo offline | Flutter / React Native + SQLite, ou PWA; AgroTag (Embrapa) como referência |
| Mapas | Leaflet + OpenStreetMap, GeoJSON |
| Firmware | Zephyr RTOS / nRF Connect SDK, ESP‑IDF, Arduino; OpenHaystack (estudo) |
| LoRa | Meshtastic (mesh), ChirpStack (servidor LoRaWAN) |
| Explorer | Blockscout (explorador de blocos para Besu) |

## 4. O que falta (lacunas a cobrir)
- [ ] Dados reais da cadeia (entrevista com cooperativa: quais etapas, quem, quanto, como registram hoje — caderno? planilha?)
- [ ] Orçamento para hardware (estimativa no doc 04: R$ 300–800 para protótipos)
- [ ] Definição do produto piloto (sugestão: **castanha‑do‑pará**, por estar em Oriximiná; açaí como 2º caso por causa da cadeia fria)
- [ ] Termo de anuência/consentimento das comunidades (pesquisa com povos tradicionais → cuidado ético; conversar com orientador sobre CEP/consulta prévia)

## 5. Matriz rápida: Requisito do plano × Você
| Requisito do edital | Evidência que você pode mostrar |
|---|---|
| Desenvolvimento de sistemas | repositório GitHub com projeto (mesmo que pequeno) |
| Blockchain | **mini‑PoC antes da entrevista**: contrato `Rastreio.sol` + teste no Hardhat (ver doc 05) |
| Diferencial | protótipo/estudo da tag de baixo consumo + cálculo de bateria |
