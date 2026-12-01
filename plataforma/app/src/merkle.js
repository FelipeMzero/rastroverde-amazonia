const { ethers } = require("ethers");

/**
 * Arvore de Merkle pair-sorted Keccak-256, 100% compativel com OpenZeppelin MerkleProof.verify().
 */
function hashPair(a, b) {
  const [left, right] = a.toLowerCase() <= b.toLowerCase() ? [a, b] : [b, a];
  return ethers.solidityPackedKeccak256(["bytes32", "bytes32"], [left, right]);
}

function buildMerkleTree(leaves) {
  if (!Array.isArray(leaves) || leaves.length === 0) {
    throw new Error("A arvore de Merkle precisa de ao menos 1 folha.");
  }
  const layers = [leaves.map((l) => String(l))];
  while (layers[layers.length - 1].length > 1) {
    const prev = layers[layers.length - 1];
    const next = [];
    for (let i = 0; i < prev.length; i += 2) {
      if (i + 1 < prev.length) {
        next.push(hashPair(prev[i], prev[i + 1]));
      } else {
        // Promove folha impar diretamente (padrao OpenZeppelin StandardMerkleTree / MerkleProof)
        next.push(prev[i]);
      }
    }
    layers.push(next);
  }
  return {
    root: layers[layers.length - 1][0],
    layers,
  };
}

function getMerkleProof(tree, index) {
  const proof = [];
  let idx = index;
  for (let l = 0; l < tree.layers.length - 1; l++) {
    const layer = tree.layers[l];
    const isRight = idx % 2 === 1;
    const siblingIdx = isRight ? idx - 1 : idx + 1;
    if (siblingIdx < layer.length) {
      proof.push(layer[siblingIdx]);
    }
    idx = Math.floor(idx / 2);
  }
  return proof;
}

function verifyMerkleProof(leaf, proof, root) {
  let computed = String(leaf);
  for (const sibling of proof) {
    computed = hashPair(computed, sibling);
  }
  return computed.toLowerCase() === String(root).toLowerCase();
}

module.exports = {
  hashPair,
  buildMerkleTree,
  getMerkleProof,
  verifyMerkleProof,
};
