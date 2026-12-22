// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {VeilToken} from "../VeilToken.sol";

/// @notice Test-only confidential quote token with a public faucet mint.
contract MockConfidentialUSDC is VeilToken {
    constructor() VeilToken("Mock Confidential USDC", "cUSDCMock", 6, 0, address(this)) {}

    function mint(address to, uint64 amount) external {
        _mint(to, amount);
    }
}
