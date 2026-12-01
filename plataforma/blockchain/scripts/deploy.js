const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const [admin, coop, transportador, uba] = await hre.ethers.getSigners();
  const network = await hre.ethers.provider.getNetwork();
  const contract = await hre.ethers.deployContract("Rastreio");
  await contract.waitForDeployment();

  // Concede papeis on-chain distintos para cada organizacao da cadeia (RBAC multi-organizacao)
  const REGISTRADOR = await contract.REGISTRADOR();
  const COOPERATIVA_ROLE = await contract.COOPERATIVA_ROLE();
  const TRANSPORTADOR_ROLE = await contract.TRANSPORTADOR_ROLE();
  const UBA_ROLE = await contract.UBA_ROLE();

  await (await contract.grantRole(REGISTRADOR, coop.address)).wait();
  await (await contract.grantRole(COOPERATIVA_ROLE, coop.address)).wait();

  await (await contract.grantRole(REGISTRADOR, transportador.address)).wait();
  await (await contract.grantRole(TRANSPORTADOR_ROLE, transportador.address)).wait();

  await (await contract.grantRole(REGISTRADOR, uba.address)).wait();
  await (await contract.grantRole(UBA_ROLE, uba.address)).wait();

  const address = await contract.getAddress();
  const artifact = await hre.artifacts.readArtifact("Rastreio");

  const output = {
    contractName: "Rastreio",
    address,
    chainId: Number(network.chainId),
    deployer: admin.address,
    roleWallets: {
      admin: admin.address,
      cooperativa: coop.address,
      transportador: transportador.address,
      uba: uba.address,
    },
    deployedAt: new Date().toISOString(),
    abi: artifact.abi,
  };

  const sharedDir = process.env.SHARED_DIR || "/shared";
  fs.mkdirSync(sharedDir, { recursive: true });
  const target = path.join(sharedDir, "deployment.json");
  fs.writeFileSync(target, JSON.stringify(output, null, 2));
  console.log(`[blockchain] Rastreio implantado em ${address} (chainId=${output.chainId})`);
  console.log(`[blockchain] Papeis RBAC on-chain: Admin=${admin.address.slice(0,10)}, Coop=${coop.address.slice(0,10)}, Barco=${transportador.address.slice(0,10)}, UBA=${uba.address.slice(0,10)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
