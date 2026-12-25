// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";

/// @title Minimal ERC-7984 surface used by VEIL.
/// @notice Matches the official cUSDCMock (OpenZeppelin Confidential Contracts ERC7984): transfer
///         functions return the encrypted amount actually transferred, not a boolean.
interface IConfidentialERC20 {
    function confidentialBalanceOf(address account) external view returns (euint64);

    function confidentialTotalSupply() external view returns (euint64);

    function confidentialTransfer(address to, euint64 amount) external returns (euint64);

    function confidentialTransfer(
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (euint64);

    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64);

    function confidentialTransferFrom(
        address from,
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof
    ) external returns (euint64);

    function setOperator(address operator, uint48 until) external;

    function isOperator(address owner, address spender) external view returns (bool);
}
