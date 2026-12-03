// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-core/test/utils/LiquidityAmounts.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {ERC20} from "solmate/src/tokens/ERC20.sol";

interface IOperator {
    function operator() external view returns (address);
}

/// @title AgorandLocker
/// @notice Holds launch LP NFTs forever. There is no function that transfers an NFT, approves one,
///         removes liquidity, or sends assets out. Fees can only be re-added to the same position.
contract AgorandLocker {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    IPositionManager public immutable posm;
    IPoolManager public immutable poolManager;
    IAllowanceTransfer public immutable permit2;
    IOperator public immutable hook;

    struct Dust {
        uint128 hype;
        uint128 token;
    }

    mapping(uint256 => Dust) public dust; // carried to the next compound of the same position

    event Compounded(uint256 indexed tokenId, uint128 liquidityAdded);

    error Unauthorized();

    constructor(IPositionManager posm_, IPoolManager pm, IAllowanceTransfer permit2_, IOperator hook_) {
        posm = posm_;
        poolManager = pm;
        permit2 = permit2_;
        hook = hook_;
    }

    receive() external payable {}

    /// @notice Re-add accrued LP fees to the same locked position. Operator-only to avoid sandwiching.
    function compound(uint256 tokenId, uint128 minLiquidity) external returns (uint128 liq) {
        if (msg.sender != hook.operator()) revert Unauthorized();
        (PoolKey memory key,) = posm.getPoolAndPositionInfo(tokenId);
        ERC20 token = ERC20(Currency.unwrap(key.currency1));
        uint256 h0 = address(this).balance;
        uint256 t0 = token.balanceOf(address(this));

        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(tokenId, uint256(0), uint128(0), uint128(0), bytes("")); // liquidity change is hardcoded to 0
        params[1] = abi.encode(key.currency0, key.currency1, address(this));
        posm.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.DECREASE_LIQUIDITY), uint8(Actions.TAKE_PAIR)), params),
            block.timestamp
        );
        Dust memory d = dust[tokenId];
        uint256 hype = address(this).balance - h0 + d.hype;
        uint256 tok = token.balanceOf(address(this)) - t0 + d.token;

        (uint160 sqrtP,,,) = poolManager.getSlot0(key.toId());
        liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP,
            TickMath.getSqrtPriceAtTick(TickMath.minUsableTick(key.tickSpacing)),
            TickMath.getSqrtPriceAtTick(TickMath.maxUsableTick(key.tickSpacing)),
            hype,
            tok
        );
        require(liq >= minLiquidity, "min liquidity");
        if (liq > 0) {
            token.approve(address(permit2), type(uint256).max);
            permit2.approve(address(token), address(posm), uint160(tok), uint48(block.timestamp));
            uint256 h1 = address(this).balance;
            uint256 t1 = token.balanceOf(address(this));
            params = new bytes[](3);
            params[0] = abi.encode(tokenId, uint256(liq), uint128(hype), uint128(tok), bytes(""));
            params[1] = abi.encode(key.currency0, key.currency1);
            params[2] = abi.encode(key.currency0, address(this));
            posm.modifyLiquidities{value: hype}(
                abi.encode(
                    abi.encodePacked(
                        uint8(Actions.INCREASE_LIQUIDITY), uint8(Actions.SETTLE_PAIR), uint8(Actions.SWEEP)
                    ),
                    params
                ),
                block.timestamp
            );
            hype -= h1 - address(this).balance;
            tok -= t1 - token.balanceOf(address(this));
        }
        dust[tokenId] = Dust(uint128(hype), uint128(tok));
        emit Compounded(tokenId, liq);
    }
}
