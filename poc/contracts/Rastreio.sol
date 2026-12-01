// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title Rastreio - PoC de rastreabilidade de lotes da bioeconomia
/// @notice Na cadeia ficam apenas hashes e IDs; dados completos/pessoais ficam off-chain (LGPD).
contract Rastreio is AccessControl {
    bytes32 public constant REGISTRADOR = keccak256("REGISTRADOR"); // cooperativa, UBA, transportador

    struct Lote {
        bytes32 produto;     // ex.: keccak256("castanha-do-para")
        bytes32 origemHash;  // hash do polígono/ponto de origem ou dos lotes de entrada
        uint64 criadoEm;
        address dono;
        bool ativo;
    }

    struct Evento {
        bytes32 tipo;        // ex.: "coleta", "secagem", "transporte"
        bytes32 dadosHash;   // hash do evento EPCIS completo (off-chain)
        uint64 quando;
        address autor;       // conta do registrador OU endereço da tag que assinou
    }

    mapping(bytes32 => Lote) public lotes;
    mapping(address => bytes32) public tagDoLote;      // endereço (chave pública) da tag => lote
    mapping(address => uint256) public nonceTag;       // anti-replay por tag
    mapping(bytes32 => Evento[]) private historico;

    event LoteCriado(bytes32 indexed loteId, bytes32 produto, address dono);
    event EventoRegistrado(bytes32 indexed loteId, bytes32 tipo, bytes32 dadosHash, address autor);
    event Transformado(bytes32[] entradas, bytes32[] saidas);
    event TagVinculada(address indexed tag, bytes32 indexed loteId);

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(REGISTRADOR, msg.sender);
    }

    function criarLote(bytes32 id, bytes32 produto, bytes32 origemHash) external onlyRole(REGISTRADOR) {
        require(lotes[id].criadoEm == 0, "lote existe");
        lotes[id] = Lote(produto, origemHash, uint64(block.timestamp), msg.sender, true);
        emit LoteCriado(id, produto, msg.sender);
    }

    function registrarEvento(bytes32 loteId, bytes32 tipo, bytes32 dadosHash) external onlyRole(REGISTRADOR) {
        _registrar(loteId, tipo, dadosHash, msg.sender);
    }

    /// @notice Lotes de entrada são encerrados e novos lotes nascem deles (ex.: castanha in natura -> beneficiada).
    function transformar(bytes32[] calldata entradas, bytes32[] calldata saidas, bytes32 produto)
        external
        onlyRole(REGISTRADOR)
    {
        bytes32 origem = keccak256(abi.encode(entradas));
        for (uint256 i; i < entradas.length; i++) {
            require(lotes[entradas[i]].ativo, "entrada inativa");
            lotes[entradas[i]].ativo = false;
        }
        for (uint256 i; i < saidas.length; i++) {
            require(lotes[saidas[i]].criadoEm == 0, "saida existe");
            lotes[saidas[i]] = Lote(produto, origem, uint64(block.timestamp), msg.sender, true);
            emit LoteCriado(saidas[i], produto, msg.sender);
        }
        emit Transformado(entradas, saidas);
    }

    /// @notice Vincula uma tag física (identificada pelo endereço derivado da sua chave pública secp256k1) a um lote.
    function vincularTag(address tag, bytes32 loteId) external onlyRole(REGISTRADOR) {
        require(lotes[loteId].ativo, "lote inativo");
        tagDoLote[tag] = loteId;
        emit TagVinculada(tag, loteId);
    }

    /// @notice Qualquer um (ex.: gateway/celular) pode retransmitir leituras assinadas pela tag.
    ///         A prova vem da assinatura, não de quem envia -> resolve parte do "problema do oráculo".
    function registrarLeituraAssinada(bytes32 dadosHash, uint256 nonce, bytes calldata assinatura) external {
        bytes32 msgHash = MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode(block.chainid, address(this), dadosHash, nonce))
        );
        address tag = ECDSA.recover(msgHash, assinatura);
        bytes32 loteId = tagDoLote[tag];
        require(loteId != bytes32(0), "tag desconhecida");
        require(nonce == nonceTag[tag], "nonce invalido");
        nonceTag[tag] = nonce + 1;
        _registrar(loteId, "leitura-sensor", dadosHash, tag);
    }

    function totalEventos(bytes32 loteId) external view returns (uint256) {
        return historico[loteId].length;
    }

    function evento(bytes32 loteId, uint256 i) external view returns (Evento memory) {
        return historico[loteId][i];
    }

    function _registrar(bytes32 loteId, bytes32 tipo, bytes32 dadosHash, address autor) internal {
        require(lotes[loteId].ativo, "lote inativo");
        historico[loteId].push(Evento(tipo, dadosHash, uint64(block.timestamp), autor));
        emit EventoRegistrado(loteId, tipo, dadosHash, autor);
    }
}
