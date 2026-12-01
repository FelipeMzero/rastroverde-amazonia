#!/bin/sh
set -e

echo "[blockchain] Iniciando nó EVM local (Hardhat, compatível com Besu/RBB)..."
npx hardhat node --hostname 0.0.0.0 --port 8545 &
NODE_PID=$!

echo "[blockchain] Aguardando RPC na porta 8545..."
until node -e "fetch('http://127.0.0.1:8545',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',method:'eth_blockNumber',params:[],id:1})}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; do
  sleep 1
done

echo "[blockchain] Fazendo deploy do contrato Rastreio..."
npx hardhat run scripts/deploy.js --network localhost

echo "[blockchain] Nó pronto e contrato implantado."
wait $NODE_PID
