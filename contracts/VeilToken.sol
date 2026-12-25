// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title VeilToken
/// @notice A fixed-supply ERC-7984-style confidential token used as the asset of a VEIL launch.
/// @dev Amounts and balances are encrypted. Only the holder can decrypt their own balance. Transfers return
///      the encrypted amount actually moved (zero when the balance is insufficient), matching ERC-7984.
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

    function confidentialTransfer(address to, euint64 amount) external returns (euint64) {
        require(FHE.isAllowed(amount, msg.sender), "VEIL: amount not allowed");
        return _transfer(msg.sender, to, amount);
    }

    function confidentialTransfer(
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (euint64) {
        return _transfer(msg.sender, to, FHE.fromExternal(encryptedAmount, inputProof));
    }

    function confidentialTransferFrom(
        address from,
        address to,
        euint64 amount
    ) external returns (euint64 transferred) {
        require(FHE.isAllowed(amount, msg.sender), "VEIL: amount not allowed");
        require(isOperator(from, msg.sender), "VEIL: not operator");
        transferred = _transfer(from, to, amount);
        FHE.allowTransient(transferred, msg.sender);
    }

    function confidentialTransferFrom(
        address from,
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (euint64 transferred) {
        require(isOperator(from, msg.sender), "VEIL: not operator");
        transferred = _transfer(from, to, FHE.fromExternal(encryptedAmount, inputProof));
        FHE.allowTransient(transferred, msg.sender);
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

    /// @dev Moves up to `amount` and returns the encrypted amount actually transferred (0 on failure).
    function _transfer(address from, address to, euint64 amount) internal returns (euint64 transferred) {
        require(from != address(0), "VEIL: sender");
        require(to != address(0), "VEIL: recipient");

        if (!FHE.isInitialized(_balances[from])) {
            _balances[from] = FHE.asEuint64(0);
        }
        if (!FHE.isInitialized(_balances[to])) {
            _balances[to] = FHE.asEuint64(0);
        }

        ebool ok = FHE.ge(_balances[from], amount);
        transferred = FHE.select(ok, amount, FHE.asEuint64(0));

        _balances[from] = FHE.sub(_balances[from], transferred);
        _balances[to] = FHE.add(_balances[to], transferred);
        _writeBalance(from, _balances[from]);
        _writeBalance(to, _balances[to]);

        FHE.allowThis(transferred);
        FHE.allow(transferred, from);
        FHE.allow(transferred, to);

        emit ConfidentialTransfer(from, to, transferred);
    }

    function _writeBalance(address owner, euint64 balance) private {
        FHE.allowThis(balance);
        FHE.allow(balance, owner);
    }
}
