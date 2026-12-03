// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-core/test/utils/LiquidityAmounts.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {FixedPointMathLib} from "solmate/src/utils/FixedPointMathLib.sol";
import {SafeTransferLib} from "solmate/src/utils/SafeTransferLib.sol";
import {AgorandToken} from "./AgorandToken.sol";
import {AgorandHook} from "./AgorandHook.sol";

/// @title AgorandFactory
/// @notice One transaction: deploy token, create its v4 pool, add ALL supply plus HYPE, lock the LP NFT forever.
contract AgorandFactory {
    using PoolIdLibrary for PoolKey;

    uint256 public constant SUPPLY = 1_000_000_000e18;
    int24 public constant TICK_SPACING = 60;
    uint256 public constant MIN_LIQUIDITY = 0.01 ether;
    uint256 public constant MAX_LAUNCH_FEE = 10 ether;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    IPoolManager public immutable poolManager;
    IPositionManager public immutable posm;
    IAllowanceTransfer public immutable permit2;
    AgorandHook public immutable hook;
    address public immutable locker;
    uint256 public launchFee;

    event Launched(
        bytes32 indexed launchId,
        address indexed token,
        address indexed creator,
        PoolId poolId,
        uint256 positionId,
        uint256 hypeLiquidity,
        uint256 launchFee,
        uint40 openAt
    );
    event LaunchFeeSet(uint256 fee);

    error BadValue();
    error Unauthorized();

    constructor(
        IPoolManager pm,
        IPositionManager posm_,
        IAllowanceTransfer permit2_,
        AgorandHook hook_,
        address locker_,
        uint256 launchFee_
    ) {
        poolManager = pm;
        posm = posm_;
        permit2 = permit2_;
        hook = hook_;
        locker = locker_;
        if (launchFee_ > MAX_LAUNCH_FEE) revert BadValue();
        launchFee = launchFee_;
    }

    receive() external payable {}

    function setLaunchFee(uint256 fee) external {
        if (msg.sender != hook.owner()) revert Unauthorized();
        if (fee > MAX_LAUNCH_FEE) revert BadValue();
        launchFee = fee;
        emit LaunchFeeSet(fee);
    }

    function poolKey(address token) public view returns (PoolKey memory) {
        return PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(token),
            fee: LPFeeLibrary.DYNAMIC_FEE_FLAG,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
    }

    /// @param launchId idempotency key. Reusing it from the same sender reverts (CREATE2 collision).
    /// @param maxLaunchFee protects the creator from a fee change between quote and inclusion
    function launch(
        bytes32 launchId,
        string calldata name,
        string calldata symbol,
        uint32 privateSeconds,
        uint256 maxLaunchFee
    ) external payable returns (address token, uint256 positionId) {
        uint256 fee = launchFee;
        if (fee > maxLaunchFee || msg.value < fee + MIN_LIQUIDITY) revert BadValue();
        uint256 hype = msg.value - fee;

        token = address(
            new AgorandToken{salt: keccak256(abi.encode(msg.sender, launchId))}(name, symbol, SUPPLY, address(this))
        );
        PoolKey memory key = poolKey(token);
        hook.register(key, privateSeconds);
        uint160 sqrtP = uint160(FixedPointMathLib.sqrt(FullMath.mulDiv(SUPPLY, 1 << 192, hype)));
        poolManager.initialize(key, sqrtP);
        positionId = _mintLocked(key, token, sqrtP, hype);

        if (fee > 0) SafeTransferLib.safeTransferETH(hook.feeRecipient(), fee);
        _emitLaunched(launchId, token, key.toId(), positionId, hype, fee);
    }

    function _emitLaunched(bytes32 launchId, address token, PoolId id, uint256 positionId, uint256 hype, uint256 fee)
        internal
    {
        (uint40 openAt,,,,,,) = hook.pools(id);
        emit Launched(launchId, token, msg.sender, id, positionId, hype, fee, openAt);
    }

    function _mintLocked(PoolKey memory key, address token, uint160 sqrtP, uint256 hype)
        internal
        returns (uint256 positionId)
    {
        int24 lo = TickMath.minUsableTick(TICK_SPACING);
        int24 hi = TickMath.maxUsableTick(TICK_SPACING);
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), hype, SUPPLY
        );
        AgorandToken(token).approve(address(permit2), SUPPLY);
        permit2.approve(token, address(posm), uint160(SUPPLY), uint48(block.timestamp));

        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(key, lo, hi, uint256(liq), uint128(hype), uint128(SUPPLY), locker, bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1);
        params[2] = abi.encode(key.currency0, msg.sender); // rounding dust back to the creator
        positionId = posm.nextTokenId();
        posm.modifyLiquidities{value: hype}(
            abi.encode(
                abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR), uint8(Actions.SWEEP)), params
            ),
            block.timestamp
        );
        uint256 left = AgorandToken(token).balanceOf(address(this));
        if (left > 0) AgorandToken(token).transfer(DEAD, left); // rounding dust only
    }
}
