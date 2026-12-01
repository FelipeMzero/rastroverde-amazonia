# 08 — Pitch para o Orientador (1 página)

> Use como mensagem/e‑mail ou leve impresso na entrevista. Ajuste o tom e os `[ ]`.

---

**Assunto:** Interesse no Plano de Trabalho 3 (PIBITI – Blockchain na rastreabilidade da bioeconomia)

Prof. Irley, bom dia.

Sou Felipe Monteiro, discente de [curso/semestre] da UFOPA, e tenho interesse na vaga de bolsista do Plano de Trabalho 3 do Edital nº 003/2026 – PROPPIT/UFOPA.

**O que já tenho:**
- Experiência em desenvolvimento de sistemas: [linguagens/projetos].
- Estou pesquisando **hardware de baixo consumo para rastreamento** (tags BLE semelhantes à AirTag, com vida útil de anos em bateria de moeda).
- Montei uma pequena prova de conceito: smart contract em Solidity para registrar lotes e eventos, com testes no Hardhat, e um simulador de "tag" que assina leituras de sensor e as ancora na blockchain → [link do GitHub].

**Proposta de contribuição:**
A rastreabilidade com blockchain tem um ponto fraco conhecido: ela garante que o dado não muda depois de gravado, mas não que ele era verdadeiro (o *problema do oráculo*). Minha ideia é complementar o sistema com **tags de baixo consumo que medem umidade/temperatura/abertura do lacre e assinam digitalmente as leituras**, funcionando **sem internet** (os dados ficam na tag e sobem quando o barco chega a um ponto com rede). Para a castanha‑do‑pará isso ajuda no controle de umidade (risco de aflatoxina); para o açaí, no controle da cadeia fria.

Arquitetura pensada: rede **Hyperledger Besu (QBFT)**, a mesma da Rede Blockchain Brasil; eventos no padrão **GS1 EPCIS 2.0**; QR Code no produto; dados pessoais fora da cadeia (LGPD). Produtos esperados: **registro de software no INPI**, artigo (WBlockchain/SBSeg/WCAMA) e protótipo testado com uma cooperativa da região (ex.: castanha em Oriximiná), caso o senhor ache viável.

Fico à disposição para apresentar a prova de conceito e para ajustar a proposta ao que o senhor já planejou para o projeto.

Atenciosamente,
Felipe Monteiro · [matrícula] · [e‑mail] · [Lattes] · [GitHub]

---

### Perguntas para fazer ao orientador
1. O projeto já tem um produto/cooperativa parceira definido?
2. Há preferência de plataforma (Fabric, Besu, RBB)?
3. Existe verba para pequenos componentes de hardware (~R$ 500–800)?
4. Qual a carga horária e o formato das reuniões?
5. A intenção é registrar software no INPI e/ou publicar? Em qual evento?
6. É necessário submeter ao Comitê de Ética / consulta às comunidades para o piloto?
