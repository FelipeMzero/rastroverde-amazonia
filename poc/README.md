# PoC — Rastreio (Solidity + Hardhat)

Prova de conceito para a seleção do PIBITI (Plano de Trabalho 3). Mostra:
- criação de lotes, eventos e transformação (castanha in natura → beneficiada);
- **leitura de sensor assinada pela tag** e retransmitida por qualquer gateway (o contrato verifica a assinatura com `ECDSA.recover` → a prova vem da tag, não de quem envia);
- proteção contra replay (nonce) e tag não registrada;
- detecção de adulteração de dados off‑chain via hash.

## Rodar
```bash
npm install
npx hardhat test                          # 6 testes
npx hardhat run scripts/simular-tag.js    # demo: saca de castanha com tag de umidade
```

Saída esperada da demo:
```
leitura 4: t=28.3°C ur=76% -> ancorada  ⚠ UR > 75% (risco de aflatoxina)
Auditoria de 6 eventos: ÍNTEGRO ✔
Após adulterar a leitura 5 no banco: ADULTERAÇÃO DETECTADA ✔
```

## Arquivos
- `contracts/Rastreio.sol` — contrato
- `test/Rastreio.test.js` — testes
- `scripts/simular-tag.js` — simulação da tag de baixo consumo + gateway + auditor

## Limitações (conscientes) / próximos passos
- A tag aqui usa secp256k1 (nativo do Ethereum). Num nRF52840 real: secp256k1 via micro‑ecc, ou P‑256 no CryptoCell com verificação no oráculo.
- Uma transação por leitura é caro em escala → agrupar leituras e ancorar só a **raiz Merkle**.
- Rodar numa rede **Hyperledger Besu QBFT** (Docker) em vez da rede em memória do Hardhat.
- Análise estática com Slither; modelagem dos eventos em GS1 EPCIS 2.0.
