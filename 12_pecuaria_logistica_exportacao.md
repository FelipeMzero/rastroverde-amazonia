# 12 — Visão de Produto: Pecuária Sustentável, Transporte Fluvial e Exportação (EUDR / Selo Verde)

> Como o **RastroVerde** evolui de um rastreador de bioeconomia florestal para uma **plataforma completa de inteligência e conformidade da Amazônia**, atendendo simultaneamente quem **produz** (pecuarista / cooperativa), quem **leva a mercadoria** (transportador fluvial / balsa boiadeira) e quem **exporta** (frigorífico / trading / comprador europeu).

---

## 1. Por que a Pecuária Sustentável encaixa perfeitamente nesta arquitetura?

No Pará, a cadeia bovina enfrenta exatamente os mesmos desafios estruturais da bioeconomia florestal — com pressão regulatória ainda maior:
1. **EUDR (Regulamento UE 2023/1115):** carne bovina e couro estão na lista obrigatória de commodities livres de desmatamento pós-**31/12/2020**, com exigência de **Polígono GeoJSON** e *Due Diligence* a partir de **30/12/2026**.
2. **SRBIPA (Decreto Estadual nº 3.533/2023 — Pará) + Plataforma Selo Verde (SEMAS-PA) + PNIB (MAPA):** exigem identificação individual por **brinco auricular (RFID ISO 11784/11785)**, cruzamento de **CAR** (fornecedores diretos e indiretos) e emissão de **GTA (ADEPARÁ)**.
3. **Combate à "Lavagem de Gado" (Triangulação de Indiretos):** animais criados em áreas desmatadas são transferidos para fazendas "limpas" antes do abate. Ao registrar a cadeia completa de **fornecedores indiretos (Cria → Recria → Engorda)** e validar o **Balanço de Massa/Cabeças** no contrato `Rastreio.sol` (rendimento de carcaça/desossa máx. **56%** no frigorífico), a fraude fica travada na origem.
4. **Bem-Estar Animal no Transporte Fluvial (Balsa Boiadeira):** no transporte de Óbidos/Santarém até o **Porto de Vila do Conde (Barcarena/PA)** (~985 km, ~48 h), a plataforma calcula automaticamente o **ITU (Índice de Temperatura e Umidade / THI)**:
   $$\text{ITU} = 0{,}8 \cdot T + \frac{\text{UR}}{100} \cdot (T - 14{,}4) + 46{,}4$$
   - **ITU ≤ 74:** conforto térmico.
   - **ITU 75–78:** atenção (monitorar ventilação/hidratação na balsa).
   - **ITU > 78:** **alerta de estresse térmico** ancorado na blockchain com pin geográfico exato no rio.

---

## 2. O que cada ator visualiza na plataforma (3 Visões Complementares)

| Perfil | O que precisa ver no dia a dia | O que já implementamos no RastroVerde |
|---|---|---|
| **1. Produtor / Pecuarista / Cooperativa** | Cadastrar lotes rápido (mesmo sem sinal), provar origem limpa e ganhar prêmio de preço | Cadastro com **Polígono EUDR**, **CAR**, **GTA**, **brincos SRBIPA**, fornecedores indiretos, PWA offline (IndexedDB) + Web Bluetooth |
| **2. Transportador (Quem leva a mercadoria)** | Tempo de viagem, **ETA (previsão de chegada ao porto)**, velocidade em km/h e nós, alertas de cabine (ITU/frio/umidade/lacre), paradas e buffer offline | Aba **Mapa Fluvial** com ETA ao vivo, velocidade, ITU bovino, buffer *Store-and-Forward*, sincronização **Merkle Batch** e tabela de **média de tempo de viagem por rota** |
| **3. Exportador / Frigorífico / Comprador UE** | Semáforo imediato (**APTO / ATENÇÃO / BLOQUEADO**), árvore de indiretos, SLA térmico/viagem, dossiê pronto para alfândega europeia | Aba **Pecuária & Exportação** com Score 0–100% (6 critérios), média de tempo/atraso por rota, **Certificado PDF imprimível** (`/export-report`) e **Dossiê EUDR JSON** (`/eudr-export`) |

---

## 3. Referência de Médias de Tempo de Viagem Fluvial no Pará

| Rota Fluvial | Distância | Velocidade Média | Tempo Previsto | Uso Principal |
|---|---:|---:|---:|---|
| **Óbidos → Belém** | ~1.015 km | ~20,5 km/h (11,1 nós) | **~49,5 h** | Castanha-do-pará, açaí, cacau, carga geral |
| **Óbidos → Vila do Conde (Barcarena)** | ~985 km | ~20,5 km/h (11,1 nós) | **~48,0 h** | **Exportação de gado vivo e carne bovina** |
| **Santarém → Belém** | ~876 km | ~20,5 km/h (11,1 nós) | **~43,0 h** | Polpa de açaí congelada, pescado, grãos |
| **Oriximiná → Óbidos** | ~42 km | ~18,0 km/h (9,7 nós) | **~2,3 h** | Escoamento do Rio Trombetas (CEQMO / Coopaflora) |

> A API `GET /api/analytics/overview` calcula automaticamente o **tempo médio real vs previsto**, **atraso médio (h)**, **velocidade média (km/h e nós)** e **taxa de conformidade da carga (%)** a partir das viagens registradas na tabela `voyages`.

---

## 4. Próximas Evoluções de Alto Valor (Nível Produção / Mercado)

1. **Integração com Leitor RFID UHF / Bastão ISO 11784/11785 (Curral):** leitura automática dos brincos SRBIPA na entrada da balsa boiadeira via Bluetooth direto para o PWA, contando cabeças automaticamente e vinculando cada brinco ao lote on-chain.
2. **Integração API ADEPARÁ (GTA) + SICAR/Selo Verde + MapBiomas Alerta:** validação automática em tempo real de que todos os CARs (direto + indiretos) estão ativos, sem embargos do IBAMA e sem alertas de desmatamento pós-31/12/2020.
3. **Rastreamento AIS Fluvial + Balança IoT no Embarque/Desembarque:** cruzar a posição AIS oficial da balsa com a telemetria da tag LoRa/BLE (eliminando spoofing) e registrar o peso vivo na saída da fazenda vs chegada ao frigorífico (perda de peso / quebra de transporte).
4. **Alertas Ativos (WhatsApp / Telegram / E-mail):** notificação instantânea para o comandante da balsa e para o exportador no momento em que o ITU ultrapassar 78, o açaí/carne sair da cadeia fria ou um lacre for violado.
5. **Painel Multi-Embarcação & Previsão de Chegada por Maré/Estação:** na Amazônia, a vazante/seca severa altera drasticamente o calado e o tempo médio de viagem (especialmente nos Estreitos de Breves e no Rio Trombetas); registrar sazonalidade no banco permite calcular **ETA realista por época do ano (cheia vs seca)**.
