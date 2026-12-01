# 02 — Estado da Arte: o que já existe

> Objetivo: saber o que já foi feito para (a) não reinventar, (b) citar na proposta, (c) achar a lacuna onde o projeto contribui.

## 1. Iniciativas na Amazônia / Brasil

| Iniciativa | O que faz | Tecnologia | Lição para nós |
|---|---|---|---|
| **Origens Brasil® (Imaflora + ISA)** | Rede de comércio ético; produto com QR Code mostra comunidade/território de origem | Plataforma centralizada + QR | Modelo de UX e de governança a imitar; **não usa blockchain** → a lacuna é a prova de integridade independente |
| **Amazônia 4.0 / USP (Tejos et al., SBSeg 2022)** | PoC blockchain + IoT para rastrear **cacau** (semente → chocolate) | Blockchain permissionada + IoT | Artigo-base para citar. DOI `10.5753/sbseg.2022.225338` |
| **Embrapa AgroTag / AgroTagMFE** | App gratuito de coleta georreferenciada em campo, com formulários para açaí, castanha, andiroba, cacau | App mobile + WebGIS | Fonte de dados geográficos (polígonos) → pode alimentar nosso sistema |
| **Embrapa Trace** (citado em notícias, confirmar) | Unificar geolocalização + relatório de desmatamento zero via API | APIs | Integração futura para EUDR |
| **Tokenização de açaí (Igarapé‑Miri/PA, startups de Manaus)** | Frações de safra viram tokens; antecipa capital ao produtor | Blockchain pública | Mostra que dá para ir além de rastreio (financiamento) — fora do escopo inicial |
| **Plataforma Selo Verde (SEMAS‑PA)** + SRBIPA | Cruza CAR, satélite e GTA para rastrear gado | Banco de dados estatal | Mostra apetite do governo do Pará por rastreabilidade |
| **Rede Blockchain Brasil (RBB)** | Rede pública‑permissionada do setor público (TCU, BNDES, RNP, IBICT…) | **Hyperledger Besu, QBFT** | Destino natural para "subir" um piloto institucional |

## 2. Casos internacionais de referência
- **IBM Food Trust / Walmart** (Hyperledger Fabric): rastrear manga de 7 dias para 2,2 segundos. Caso clássico de citar.
- **Chainlink / oráculos**: padrão de como dados do mundo físico entram em smart contracts.
- **Digital Product Passport (UE)**: passaporte digital de produto via QR — mesma direção.

## 3. Padrões que devemos seguir (dá credibilidade técnica)
| Padrão | Para quê |
|---|---|
| **GS1 EPCIS 2.0** (JSON‑LD + REST) | Formato padrão de *eventos* da cadeia: *o quê, quando, onde, por quê, como*. Tipos: ObjectEvent, AggregationEvent, TransformationEvent, TransactionEvent. Suporta dados de sensor. |
| **GS1 Digital Link** | QR Code com URL padronizada (GTIN + lote + série) que leva à página de rastreio |
| **CTE/KDE** (Critical Tracking Events / Key Data Elements) | Quais eventos e dados mínimos registrar em cada elo |
| **EUDR – geolocalização** | Ponto (≤ 4 ha) ou polígono (> 4 ha), 6 casas decimais |
| **LGPD** | Dados pessoais de extrativistas **fora** da blockchain (só hash) |
| **AU915 / Anatel** | Faixa LoRa no Brasil; equipamento comercial precisa de homologação |

## 4. Escolha de plataforma blockchain

| Critério | Hyperledger Fabric | Hyperledger Besu (EVM permissionada) | Ethereum público / L2 |
|---|---|---|---|
| Custo por transação | zero (só infra) | zero (só infra) | gas (pago) |
| Privacidade | Canais + Private Data | Privacidade limitada (Tessera) | Tudo público |
| Linguagem | Go / Java / TS | **Solidity** | Solidity |
| Ferramentas de dev | complexas (MSP, certificados) | **Hardhat/Foundry/Remix**, simples | idem |
| Alinhamento Brasil | — | **RBB usa Besu** | — |
| Curva p/ bolsista | alta | **média** | média |

**Recomendação:** desenvolver em **Solidity + Hardhat** e implantar numa **rede Besu QBFT própria (4 nós em Docker)** — e, se der, testar publicação de hashes numa testnet pública/RBB-lab para verificação externa. Justificativa: ferramenta mais madura, alinhada à RBB, sem custo de gas, e o mesmo contrato roda em qualquer EVM.

## 5. Problemas em aberto (onde está a lacuna de pesquisa)
1. **Problema do oráculo / "lixo entra, lixo fica imutável"** — blockchain garante que o registro não muda, mas não que o registro é verdadeiro. A maioria dos projetos registra dado digitado à mão.
2. **Conectividade** — comunidades do Trombetas/rios não têm 4G; quase todos os sistemas assumem internet.
3. **Custo e usabilidade** para cooperativas pequenas e usuários com pouca familiaridade digital.
4. **Cadeia fria do açaí** (polpa precisa ficar entre −18 °C e −25 °C; oscilação forma cristais e estraga) e **umidade da castanha** (UR > 75–80 % favorece *Aspergillus* → aflatoxina) — monitoramento físico real quase não existe nas propostas.

➡️ **Os itens 1, 2 e 4 são exatamente onde a sua pesquisa de hardware de baixo consumo entra.** Ver [04_hardware_baixo_consumo.md](04_hardware_baixo_consumo.md).
