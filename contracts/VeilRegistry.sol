// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {VeilLaunch} from "./VeilLaunch.sol";
import {VeilToken} from "./VeilToken.sol";

/// @title VeilRegistry
/// @notice Index of VEIL launches. Launches are deployed directly by their issuer; the registry only
///         verifies and records them, so it stays tiny and ownerless.
contract VeilRegistry {
    struct LaunchInfo {
        address launch;
        address issuer;
        address saleToken;
        string name;
        string symbol;
        uint64 supply;
        uint64 startTime;
        uint64 endTime;
        uint8 tickCount;
    }

    address public immutable quote;
    LaunchInfo[] private _launches;
    mapping(address => bool) public isRegistered;

    event LaunchRegistered(
        address indexed launch,
        address indexed issuer,
        address indexed saleToken,
        string name,
        string symbol,
        uint64 supply,
        uint64 startTime,
        uint64 endTime,
        uint8 tickCount
    );

    constructor(address quote_) {
        require(quote_ != address(0), "VEIL: quote");
        quote = quote_;
    }

    function register(address launch) external {
        require(launch != address(0), "VEIL: launch");
        require(!isRegistered[launch], "VEIL: registered");

        VeilLaunch l = VeilLaunch(launch);
        require(l.quote() == quote, "VEIL: quote");
        require(l.issuer() == msg.sender, "VEIL: issuer");

        VeilToken token = VeilToken(l.saleToken());
        string memory name_ = token.name();
        string memory symbol_ = token.symbol();
        uint64 supply_ = l.supply();
        uint64 start_ = l.startTime();
        uint64 end_ = l.endTime();
        uint8 ticks_ = l.tickCount();

        isRegistered[launch] = true;
        _launches.push(
            LaunchInfo({
                launch: launch,
                issuer: msg.sender,
                saleToken: l.saleToken(),
                name: name_,
                symbol: symbol_,
                supply: supply_,
                startTime: start_,
                endTime: end_,
                tickCount: ticks_
            })
        );

        emit LaunchRegistered(launch, msg.sender, l.saleToken(), name_, symbol_, supply_, start_, end_, ticks_);
    }

    function launchCount() external view returns (uint256) {
        return _launches.length;
    }

    function launches(uint256 index) external view returns (address) {
        return _launches[index].launch;
    }

    function getLaunch(uint256 index) external view returns (LaunchInfo memory) {
        return _launches[index];
    }

    function getLaunches(uint256 offset, uint256 limit) external view returns (LaunchInfo[] memory page) {
        uint256 total = _launches.length;
        if (offset >= total) {
            return new LaunchInfo[](0);
        }
        uint256 end = offset + limit;
        if (end > total) {
            end = total;
        }
        page = new LaunchInfo[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _launches[i];
        }
    }
}
