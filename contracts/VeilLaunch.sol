// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {VeilToken} from "./VeilToken.sol";
import {IConfidentialERC20} from "./interfaces/IConfidentialERC20.sol";

/// @title VeilLaunch
/// @notice A sealed-bid token launch. Bidders submit encrypted quantities at public price tiers.
///         Individual bids stay encrypted forever; only the aggregate demand curve is revealed after close.
/// @dev The sale token uses 6 decimals. Quantities and prices are expressed in those base units.
contract VeilLaunch is ZamaMultiChainConfig {
    uint64 private constant UNIT = 1_000_000;
    uint256 private constant MAX_TICKS = 16;

    struct Bid {
        address bidder;
        uint8 tick;
        euint64 qty;
        euint64 escrow;
        euint64 allocation;
        euint64 refund;
        bool claimed;
        bool exists;
    }

    address public immutable quote;
    address public immutable issuer;
    address public immutable saleToken;

    uint64 public immutable supply;
    uint64 public immutable startTime;
    uint64 public immutable endTime;
    uint8 public immutable tickCount;

    uint64[] public tickPrices;

    euint64[] private _demand;
    euint64 private _unsold;
    bytes32[] private _demandHandles;

    Bid[] private _bids;
    mapping(address => uint256[]) private _bidIds;

    bool public closed;
    bool public settled;
    bool public unsoldWithdrawn;

    uint8 public clearingTick;
    uint64 public clearingPrice;
    uint64 public remainingAtClearing;
    uint64 public demandAtClearing;
    uint256 public unclaimedBids;

    event BidPlaced(uint256 indexed bidId, address indexed bidder, uint8 indexed tick);
    event Closed(bytes32[] demandHandles);
    event DemandRevealed(uint8 indexed tick, uint64 value);
    event Settled(uint8 clearingTick, uint64 clearingPrice, uint64 remainingAtClearing, uint64 demandAtClearing);
    event Claimed(uint256 indexed bidId, address indexed bidder);
    event UnsoldWithdrawn(address indexed issuer);

    constructor(
        address quote_,
        address issuer_,
        string memory name_,
        string memory symbol_,
        uint64 supply_,
        uint64[] memory ticks_,
        uint64 start_,
        uint64 end_
    ) {
        require(quote_ != address(0) && issuer_ != address(0), "VEIL: zero address");
        require(supply_ > 0, "VEIL: supply");
        require(ticks_.length > 0 && ticks_.length <= MAX_TICKS, "VEIL: ticks");
        require(end_ > start_, "VEIL: window");
        require(end_ > block.timestamp, "VEIL: ended");

        uint64 maxPrice = 0;
        for (uint256 i = 0; i < ticks_.length; i++) {
            require(ticks_[i] > maxPrice, "VEIL: prices");
            maxPrice = ticks_[i];
        }
        // Escrow and charge are computed in euint128 before narrowing to euint64. This bound guarantees
        // the narrowed quotient fits in uint64 while the uint128 intermediate cannot overflow
        // (supply * maxPrice <= (2^64 - 1) * 1e6 < 2^84).
        require(uint256(supply_) * uint256(maxPrice) / UNIT <= type(uint64).max, "VEIL: overflow");

        quote = quote_;
        issuer = issuer_;
        supply = supply_;
        startTime = start_;
        endTime = end_;
        tickCount = uint8(ticks_.length);

        for (uint256 i = 0; i < ticks_.length; i++) {
            tickPrices.push(ticks_[i]);
        }

        saleToken = address(new VeilToken(name_, symbol_, 6, supply_, address(this)));

        for (uint256 i = 0; i < ticks_.length; i++) {
            euint64 zero = FHE.asEuint64(0);
            FHE.allowThis(zero);
            _demand.push(zero);
            _demandHandles.push(euint64.unwrap(zero));
        }

        _unsold = FHE.asEuint64(supply_);
        FHE.allowThis(_unsold);
    }

    function bid(uint8 tick, externalEuint64 encryptedQty, bytes calldata inputProof) external returns (uint256 bidId) {
        require(block.timestamp >= startTime, "VEIL: not started");
        require(block.timestamp < endTime, "VEIL: ended");
        require(!closed, "VEIL: closed");
        require(tick < tickCount, "VEIL: tick");

        euint64 qty = FHE.fromExternal(encryptedQty, inputProof);
        euint64 bounded = _safeQuantity(qty, tick);

        (euint64 countedQty, euint64 escrow) = _collectEscrow(bounded, tickPrices[tick]);

        _demand[tick] = FHE.add(_demand[tick], countedQty);
        FHE.allowThis(_demand[tick]);
        _demandHandles[tick] = euint64.unwrap(_demand[tick]);

        bidId = _bids.length;
        _bids.push(
            Bid({
                bidder: msg.sender,
                tick: tick,
                qty: countedQty,
                escrow: escrow,
                allocation: FHE.asEuint64(0),
                refund: FHE.asEuint64(0),
                claimed: false,
                exists: true
            })
        );
        _bidIds[msg.sender].push(bidId);
        unclaimedBids++;

        emit BidPlaced(bidId, msg.sender, tick);
    }

    /// @notice Clamp an encrypted quantity to the supply and drop it if it would overflow the tier's
    ///         encrypted uint64 demand bucket. Overflow is detected homomorphically via the wrapped sum.
    function _safeQuantity(euint64 qty, uint8 tick) internal returns (euint64 bounded) {
        ebool sane = FHE.le(qty, supply);
        bounded = FHE.select(sane, qty, FHE.asEuint64(0));
        euint64 next = FHE.add(_demand[tick], bounded);
        ebool overflow = FHE.lt(next, _demand[tick]);
        bounded = FHE.select(overflow, FHE.asEuint64(0), bounded);
    }

    /// @notice Pull encrypted cUSDC escrow and drop the bid homomorphically if the transfer fails or costs 0.
    /// @dev ERC-7984 tokens return the encrypted amount actually moved (0 on insufficient balance).
    ///      The product is computed in euint128 so it cannot wrap before division; the quotient is bounded
    ///      to fit uint64 by the constructor check.
    function _collectEscrow(
        euint64 bounded,
        uint64 tickPrice
    ) internal returns (euint64 countedQty, euint64 escrow) {
        euint128 product = FHE.mul(FHE.asEuint128(bounded), uint128(tickPrice));
        euint64 cost = FHE.asEuint64(FHE.div(product, uint128(UNIT)));
        FHE.allowTransient(cost, quote);
        euint64 transferred = IConfidentialERC20(quote).confidentialTransferFrom(msg.sender, address(this), cost);
        ebool paid = FHE.gt(transferred, 0);
        countedQty = FHE.select(paid, bounded, FHE.asEuint64(0));
        escrow = FHE.select(paid, cost, FHE.asEuint64(0));

        FHE.allowThis(countedQty);
        FHE.allow(countedQty, msg.sender);
        FHE.allowThis(escrow);
        FHE.allow(escrow, msg.sender);
    }

    /// @notice After the sale ends, make every aggregate demand handle publicly decryptable.
    function close() external {
        require(block.timestamp >= endTime, "VEIL: not ended");
        require(!closed, "VEIL: closed");

        closed = true;
        uint256 n = tickCount;
        for (uint256 k = 0; k < n; k++) {
            euint64 handle = FHE.makePubliclyDecryptable(_demand[k]);
            _demandHandles[k] = euint64.unwrap(handle);
        }

        emit Closed(_demandHandles);
    }

    /// @notice Verify the publicly decrypted demand curve and compute the uniform clearing price.
    /// @param abiEncodedCleartexts One ABI-encoded uint64 per tick, in tick order (32 bytes each).
    /// @param decryptionProof Single KMS proof covering every demand handle.
    function settle(bytes calldata abiEncodedCleartexts, bytes calldata decryptionProof) external {
        require(closed && !settled, "VEIL: not closed");

        uint256 n = tickCount;
        require(abiEncodedCleartexts.length == n * 32, "VEIL: cleartexts");

        bytes32[] memory handles = new bytes32[](n);
        uint64[] memory values = new uint64[](n);
        for (uint256 k = 0; k < n; k++) {
            handles[k] = _demandHandles[k];
            uint256 word;
            assembly ("memory-safe") {
                word := calldataload(add(abiEncodedCleartexts.offset, mul(k, 32)))
            }
            require(word >> 64 == 0, "VEIL: encoding");
            values[k] = uint64(word);
        }

        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);

        for (uint256 k = 0; k < n; k++) {
            emit DemandRevealed(uint8(k), values[k]);
        }

        // Walk from the highest tier down. The first tier where cumulative demand reaches supply
        // is the uniform clearing price.
        // Sums are accumulated in uint256 so the plaintext curve walk cannot overflow across tiers.
        uint256 cumulative = 0;
        uint8 found = uint8(n);
        for (uint256 k = n; k > 0; k--) {
            cumulative += uint256(values[k - 1]);
            if (cumulative >= uint256(supply)) {
                found = uint8(k - 1);
                break;
            }
        }

        if (found == uint8(n)) {
            clearingTick = uint8(n);
            clearingPrice = 0;
            remainingAtClearing = 0;
            demandAtClearing = 0;
        } else {
            uint256 above = 0;
            for (uint256 k = uint256(found) + 1; k < n; k++) {
                above += uint256(values[k]);
            }
            require(above < uint256(supply), "VEIL: curve");

            clearingTick = found;
            clearingPrice = tickPrices[found];
            remainingAtClearing = uint64(uint256(supply) - above);
            demandAtClearing = values[found];
        }

        _unsold = FHE.asEuint64(supply);
        FHE.allowThis(_unsold);
        settled = true;

        emit Settled(clearingTick, clearingPrice, remainingAtClearing, demandAtClearing);
    }

    /// @notice Settle one bid: transfer encrypted allocations, charge the issuer, refund the rest.
    function claim(uint256 bidId) external {
        require(settled, "VEIL: not settled");
        Bid storage b = _bids[bidId];
        require(b.exists, "VEIL: no bid");
        require(!b.claimed, "VEIL: claimed");
        require(msg.sender == b.bidder, "VEIL: bidder");

        b.claimed = true;
        unclaimedBids--;

        bool sold = clearingTick != tickCount;
        euint64 alloc;
        if (!sold || b.tick < clearingTick) {
            alloc = FHE.asEuint64(0);
        } else if (b.tick > clearingTick) {
            alloc = b.qty;
        } else {
            euint128 numerator = FHE.mul(FHE.asEuint128(b.qty), uint128(remainingAtClearing));
            uint128 denominator = uint128(demandAtClearing);
            alloc = FHE.asEuint64(FHE.div(numerator, denominator));
        }

        // 128-bit intermediate avoids uint64 wrap before division; the quotient is bounded by the
        // constructor check (alloc <= supply, clearingPrice <= maxPrice), and escrow >= charge.
        euint128 chargeProduct = FHE.mul(FHE.asEuint128(alloc), uint128(clearingPrice));
        euint64 charge = FHE.asEuint64(FHE.div(chargeProduct, uint128(UNIT)));
        euint64 refund = FHE.sub(b.escrow, charge);

        if (sold && b.tick >= clearingTick) {
            FHE.allowTransient(alloc, saleToken);
            IConfidentialERC20(saleToken).confidentialTransfer(b.bidder, alloc);

            _unsold = FHE.sub(_unsold, alloc);
            FHE.allowThis(_unsold);
        }

        if (sold && b.tick >= clearingTick) {
            FHE.allowTransient(charge, quote);
            IConfidentialERC20(quote).confidentialTransfer(issuer, charge);
        }

        FHE.allowTransient(refund, quote);
        IConfidentialERC20(quote).confidentialTransfer(b.bidder, refund);

        b.allocation = alloc;
        b.refund = refund;
        FHE.allowThis(alloc);
        FHE.allow(alloc, b.bidder);
        FHE.allowThis(refund);
        FHE.allow(refund, b.bidder);

        emit Claimed(bidId, b.bidder);
    }

    /// @notice Once every bid has been claimed, the issuer withdraws unsold tokens and rounding dust.
    function withdrawUnsold() external {
        require(settled, "VEIL: not settled");
        require(!unsoldWithdrawn, "VEIL: withdrawn");
        require(unclaimedBids == 0, "VEIL: claims open");
        require(msg.sender == issuer, "VEIL: issuer");

        unsoldWithdrawn = true;
        FHE.allowTransient(_unsold, saleToken);
        IConfidentialERC20(saleToken).confidentialTransfer(issuer, _unsold);

        emit UnsoldWithdrawn(issuer);
    }

    function bidCount() external view returns (uint256) {
        return _bids.length;
    }

    function bidIdsOf(address bidder) external view returns (uint256[] memory) {
        return _bidIds[bidder];
    }

    function getBid(
        uint256 bidId
    )
        external
        view
        returns (
            address bidder,
            uint8 tick,
            euint64 qty,
            euint64 escrow,
            euint64 allocation,
            euint64 refund,
            bool claimed
        )
    {
        Bid storage b = _bids[bidId];
        return (b.bidder, b.tick, b.qty, b.escrow, b.allocation, b.refund, b.claimed);
    }

    function getDemandHandles() external view returns (bytes32[] memory) {
        return _demandHandles;
    }

    function demandHandle(uint8 tick) external view returns (bytes32) {
        require(tick < tickCount, "VEIL: tick");
        return _demandHandles[tick];
    }
}
