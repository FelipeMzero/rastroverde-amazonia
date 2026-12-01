// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title Rastreio - Contrato de rastreabilidade RastroVerde (EVM / Hyperledger Besu QBFT)
/// @notice Suporta RBAC multi-organizacao, Balanco de Massa anti-lavagem, Ancoragem Merkle Batch e assinaturas de hardware.
contract Rastreio is AccessControl {
    bytes32 public constant REGISTRADOR = keccak256("REGISTRADOR");
    bytes32 public constant COOPERATIVA_ROLE = keccak256("COOPERATIVA_ROLE");
    bytes32 public constant TRANSPORTADOR_ROLE = keccak256("TRANSPORTADOR_ROLE");
    bytes32 public constant UBA_ROLE = keccak256("UBA_ROLE");

    struct Lote {
        bytes32 produto;
        bytes32 origemHash;
        uint64 pesoGramas;   // peso em gramas para validacao de balanco de massa
        uint64 criadoEm;
        address dono;
        bool ativo;
    }

    struct Evento {
        bytes32 tipo;
        bytes32 dadosHash;   // hash do evento EPCIS ou Merkle Root de um lote de leituras
        uint64 quando;
        address autor;       // carteira da organizacao OU chave publica da tag de hardware
    }

    mapping(bytes32 => Lote) public lotes;
    mapping(address => bytes32) public tagDoLote;
    mapping(address => uint256) public nonceTag;
    mapping(bytes32 => Evento[]) private historico;

    event LoteCriado(bytes32 indexed loteId, bytes32 produto, uint64 pesoGramas, address dono);
    event EventoRegistrado(bytes32 indexed loteId, bytes32 tipo, bytes32 dadosHash, address autor);
    event LoteMerkleAncorado(
        bytes32 indexed loteId,
        address indexed tag,
        bytes32 merkleRoot,
        uint32 quantidade,
        uint256 nonce
    );
    event Transformado(bytes32[] entradas, bytes32[] saidas, uint64 pesoEntradaTotal, uint64 pesoSaidaTotal);
    event TagVinculada(address indexed tag, bytes32 indexed loteId);
    event TagRevogada(address indexed tag, bytes32 indexed loteAnterior);

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(REGISTRADOR, msg.sender);
        _grantRole(COOPERATIVA_ROLE, msg.sender);
        _grantRole(TRANSPORTADOR_ROLE, msg.sender);
        _grantRole(UBA_ROLE, msg.sender);
    }

    function criarLote(
        bytes32 id,
        bytes32 produto,
        bytes32 origemHash,
        uint64 pesoGramas
    ) external onlyRole(REGISTRADOR) {
        require(lotes[id].criadoEm == 0, "lote existe");
        require(pesoGramas > 0, "peso invalido");
        lotes[id] = Lote(produto, origemHash, pesoGramas, uint64(block.timestamp), msg.sender, true);
        emit LoteCriado(id, produto, pesoGramas, msg.sender);
    }

    function registrarEvento(bytes32 loteId, bytes32 tipo, bytes32 dadosHash) external onlyRole(REGISTRADOR) {
        _registrar(loteId, tipo, dadosHash, msg.sender);
    }

    /// @notice Beneficiamento/transformacao com verificacao de Balanco de Massa (anti-lavagem de produto).
    /// @param maxRendimentoBps Rendimento maximo fisico em basis points (ex.: 6500 = 65%, 10000 = 100%).
    function transformar(
        bytes32[] calldata entradas,
        bytes32[] calldata saidas,
        uint64[] calldata pesosSaidaGramas,
        bytes32 produto,
        uint16 maxRendimentoBps
    ) external onlyRole(REGISTRADOR) {
        require(entradas.length > 0 && saidas.length > 0, "listas vazias");
        require(saidas.length == pesosSaidaGramas.length, "tamanhos divergentes");
        require(maxRendimentoBps > 0 && maxRendimentoBps <= 10500, "rendimento invalido");

        uint256 somaEntradas = 0;
        for (uint256 i; i < entradas.length; i++) {
            require(lotes[entradas[i]].ativo, "entrada inativa");
            somaEntradas += lotes[entradas[i]].pesoGramas;
            lotes[entradas[i]].ativo = false;
        }

        uint256 somaSaidas = 0;
        bytes32 origem = keccak256(abi.encode(entradas));
        for (uint256 i; i < saidas.length; i++) {
            require(lotes[saidas[i]].criadoEm == 0, "saida existe");
            require(pesosSaidaGramas[i] > 0, "peso saida invalido");
            somaSaidas += pesosSaidaGramas[i];
            lotes[saidas[i]] = Lote(
                produto,
                origem,
                pesosSaidaGramas[i],
                uint64(block.timestamp),
                msg.sender,
                true
            );
            emit LoteCriado(saidas[i], produto, pesosSaidaGramas[i], msg.sender);
        }

        // Validacao on-chain de Balanco de Massa (impede "esquentar" carga ilegal)
        require(somaSaidas * 10000 <= somaEntradas * uint256(maxRendimentoBps), "violacao balanco de massa");
        emit Transformado(entradas, saidas, uint64(somaEntradas), uint64(somaSaidas));
    }

    function vincularTag(address tag, bytes32 loteId) external onlyRole(REGISTRADOR) {
        require(tag != address(0), "tag invalida");
        require(lotes[loteId].ativo, "lote inativo");
        tagDoLote[tag] = loteId;
        emit TagVinculada(tag, loteId);
    }

    function revogarTag(address tag) external onlyRole(REGISTRADOR) {
        bytes32 anterior = tagDoLote[tag];
        require(anterior != bytes32(0), "tag nao vinculada");
        tagDoLote[tag] = bytes32(0);
        emit TagRevogada(tag, anterior);
    }

    /// @notice Ancoragem individual de 1 leitura assinada pela tag.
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

    /// @notice Ancoragem em lote via Arvore de Merkle: 1 unica transacao ancora N leituras assinadas pela tag!
    function ancorarLoteMerkle(
        bytes32 merkleRoot,
        uint32 quantidade,
        uint256 nonce,
        bytes calldata assinatura
    ) external {
        require(quantidade > 0, "quantidade invalida");
        bytes32 msgHash = MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode(block.chainid, address(this), merkleRoot, quantidade, nonce))
        );
        address tag = ECDSA.recover(msgHash, assinatura);
        bytes32 loteId = tagDoLote[tag];
        require(loteId != bytes32(0), "tag desconhecida");
        require(nonce == nonceTag[tag], "nonce invalido");
        nonceTag[tag] = nonce + 1;
        _registrar(loteId, "leitura-merkle", merkleRoot, tag);
        emit LoteMerkleAncorado(loteId, tag, merkleRoot, quantidade, nonce);
    }

    /// @notice Verifica matematicamente se uma leitura individual (folha) pertence a uma raiz Merkle ancorada.
    function verificarProvaMerkle(
        bytes32 folha,
        bytes32[] calldata prova,
        bytes32 raiz
    ) external pure returns (bool) {
        return MerkleProof.verify(prova, raiz, folha);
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
