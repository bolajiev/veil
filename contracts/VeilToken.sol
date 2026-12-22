// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title VeilToken
/// @notice A fixed-supply ERC-7984-style confidential token used as the asset of a VEIL launch.
/// @dev Amounts and balances are encrypted. Only the holder can decrypt their own balance.
contract VeilToken is ZamaMultiChainConfig {
    string public name;
    string public symbol;
    uint8 public immutable decimals;

    euint64 private _totalSupply;
    mapping(address => euint64) private _balances;
    mapping(address => mapping(address => uint48)) private _operators;

    event ConfidentialTransfer(address indexed from, address indexed to, euint64 amount);
    event OperatorSet(address indexed owner, address indexed operator, uint48 until);

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint64 initialSupply,
        address recipient
    ) {
        require(recipient != address(0), "VEIL: recipient");
        name = name_;
        symbol = symbol_;
        decimals = decimals_;

        _totalSupply = FHE.asEuint64(0);
        FHE.allowThis(_totalSupply);

        if (initialSupply > 0) {
            _mint(recipient, initialSupply);
        }
    }

    function confidentialTotalSupply() external view returns (euint64) {
        return _totalSupply;
    }

    function confidentialBalanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }

    function setOperator(address operator, uint48 until) external {
        require(operator != address(0), "VEIL: operator");
        _operators[msg.sender][operator] = until;
        emit OperatorSet(msg.sender, operator, until);
    }

    function isOperator(address owner, address spender) public view returns (bool) {
        return _operators[owner][spender] >= block.timestamp;
    }

    function confidentialTransfer(address to, euint64 amount) external returns (ebool) {
        return _transfer(msg.sender, to, amount);
    }

    function confidentialTransfer(
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (ebool) {
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        return _transfer(msg.sender, to, amount);
    }

    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (ebool) {
        require(isOperator(from, msg.sender), "VEIL: not operator");
        return _transfer(from, to, amount);
    }

    function confidentialTransferFrom(
        address from,
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (ebool) {
        require(isOperator(from, msg.sender), "VEIL: not operator");
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        return _transfer(from, to, amount);
    }

    function _mint(address to, uint64 amount) internal {
        euint64 encrypted = FHE.asEuint64(amount);
        _totalSupply = FHE.add(_totalSupply, encrypted);
        FHE.allowThis(_totalSupply);

        if (!FHE.isInitialized(_balances[to])) {
            _balances[to] = FHE.asEuint64(0);
        }
        _balances[to] = FHE.add(_balances[to], encrypted);
        _writeBalance(to, _balances[to]);

        emit ConfidentialTransfer(address(0), to, encrypted);
    }

    function _transfer(address from, address to, euint64 amount) internal returns (ebool) {
        require(to != address(0), "VEIL: recipient");

        if (!FHE.isInitialized(_balances[from])) {
            _balances[from] = FHE.asEuint64(0);
        }
        if (!FHE.isInitialized(_balances[to])) {
            _balances[to] = FHE.asEuint64(0);
        }

        ebool ok = FHE.ge(_balances[from], amount);
        euint64 sent = FHE.select(ok, amount, FHE.asEuint64(0));

        _balances[from] = FHE.sub(_balances[from], sent);
        _balances[to] = FHE.add(_balances[to], sent);
        _writeBalance(from, _balances[from]);
        _writeBalance(to, _balances[to]);

        // The caller may need the success flag (VEIL's launch does), so grant it.
        FHE.allow(ok, msg.sender);

        emit ConfidentialTransfer(from, to, sent);
        return ok;
    }

    function _writeBalance(address owner, euint64 balance) private {
        FHE.allowThis(balance);
        FHE.allow(balance, owner);
    }
}
