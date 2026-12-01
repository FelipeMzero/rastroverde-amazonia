# Consórcio Hyperledger Besu QBFT (4 Nós — Padrão Rede Blockchain Brasil)

O `docker-compose.yml` principal utiliza um nó EVM local leve para desenvolvimento rápido. Quando for executar testes de consórcio distribuído, utilize `docker-compose.besu.yml` com 4 nós validadores **Hyperledger Besu** usando consenso **QBFT** (tolerante a falhas bizantinas com $3f+1 = 4$ nós, tolerando 1 nó fora do ar) e `zeroBaseFee: true` (custo zero de gas).

## Organização dos 4 Nós Validadores
1. **Nó 1 (`rastroverde-besu-ufopa` :8545)** — UFOPA (Instituição de Pesquisa / Coordenação)
2. **Nó 2 (`rastroverde-besu-cooperativa` :8546)** — Cooperativa CEQMO / Coopaflora
3. **Nó 3 (`rastroverde-besu-porto` :8547)** — Porto / Comprador / Exportador
4. **Nó 4 (`rastroverde-besu-auditor` :8548)** — Auditoria Ambiental / SEMAS-PA

## Como gerar chaves dos validadores e `extraData` QBFT
```bash
# Gera chaves + genesis.json com extraData QBFT usando a propria imagem oficial do Besu
docker run --rm -v ${PWD}/besu:/work hyperledger/besu:24.10.0 \
  operator generate-blockchain-config \
  --config-file=/work/qbftConfigFile.json \
  --to=/work/networkFiles \
  --private-key-file-name=key
```

Em seguida, aponte o serviço `app` no `.env`:
```env
RPC_URL=http://besu-node1-ufopa:8545
```
E implante `Rastreio.sol` usando `npx hardhat run scripts/deploy.js` apontando para o nó Besu.
