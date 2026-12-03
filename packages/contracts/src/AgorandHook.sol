// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {LPFeeLibrary} from "@uniswap/v4-core/src/libraries/LPFeeLibrary.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @title AgorandHook
/// @notice Launch fee + volatility fee are taken in HYPE (currency0 is always native) and sent to
///         `feeRecipient`. The drift surcharge is an LP fee, so arbitrage profit stays in the pool.
/// @dev Each pool snapshots its curve at launch. The owner can only change the curve of FUTURE pools.
contract AgorandHook is IHooks {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint256 internal constant PIPS = 1_000_000;
    uint24 public constant MAX_HOOK_FEE = 500_000; // 50%
    uint24 public constant MAX_BASE_FEE = 50_000; // 5%
    uint24 public constant MAX_DRIFT_FEE = 100_000; // 10%
    uint32 public constant MAX_PRIVATE_WINDOW = 1 hours;
    uint32 public constant MAX_LAUNCH_PHASE = 1 hours;
    uint256 internal constant STEPS = 10;

    struct Curve {
        uint24[10] steps; // fee per step, in pips
        uint32 stepSeconds;
        uint24 baseFee;
        uint32 volWindow; // seconds over which accumulated tick movement decays to zero
        uint24 volPipsPerTick;
        uint24 volMaxFee;
        uint16 driftShareBps;
        uint24 driftMaxFee;
        uint32 refMaxAge; // a reference price older than this is ignored
    }

    struct PoolState {
        uint40 openAt; // public trading starts; the launch curve clock starts here too
        uint40 volAt;
        uint32 volAcc;
        int24 lastTick;
        int24 refTick;
        uint40 refAt;
        bool exists;
    }

    IPoolManager public immutable poolManager;
    address public owner;
    address public pendingOwner;
    address public factory;
    address public operator;
    address public feeRecipient;

    Curve internal _defaultCurve;
    mapping(PoolId => Curve) internal _curves;
    mapping(PoolId => PoolState) public pools;

    event PoolRegistered(PoolId indexed poolId, address indexed token, uint40 openAt);
    event AgorandSwap(
        PoolId indexed poolId,
        address indexed trader,
        bool isBuy,
        uint256 hypeGross,
        uint256 tokenAmount,
        uint256 hookFee,
        uint256 sniperTax,
        uint24 hookFeePips,
        uint24 lpFeePips,
        uint160 sqrtPriceX96,
        int24 tick
    );
    event ReferenceSet(PoolId indexed poolId, int24 refTick);
    event DefaultCurveSet();
    event OperatorSet(address operator);
    event FeeRecipientSet(address feeRecipient);
    event OwnershipTransferred(address owner);

    error Unauthorized();
    error BadConfig();
    error PrivateWindow();
    error NotImplemented();

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert Unauthorized();
        _;
    }

    constructor(IPoolManager pm, address owner_, address operator_, address feeRecipient_, Curve memory curve_) {
        poolManager = pm;
        if (owner_ == address(0) || operator_ == address(0) || feeRecipient_ == address(0)) revert BadConfig();
        owner = owner_;
        operator = operator_;
        feeRecipient = feeRecipient_;
        _setDefault(curve_);
        Hooks.validateHookPermissions(IHooks(address(this)), getHookPermissions());
    }

    function getHookPermissions() public pure returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeSwap = true;
        p.afterSwap = true;
        p.beforeSwapReturnDelta = true;
        p.afterSwapReturnDelta = true;
    }

    // ---------------------------------------------------------------- admin

    function setFactory(address factory_) external onlyOwner {
        if (factory != address(0) || factory_ == address(0)) revert BadConfig(); // set once
        factory = factory_;
    }

    function setOperator(address operator_) external onlyOwner {
        if (operator_ == address(0)) revert BadConfig();
        operator = operator_;
        emit OperatorSet(operator_);
    }

    function setFeeRecipient(address to) external onlyOwner {
        if (to == address(0)) revert BadConfig();
        feeRecipient = to;
        emit FeeRecipientSet(to);
    }

    function setDefaultCurve(Curve calldata c) external onlyOwner {
        _setDefault(c);
    }

    function transferOwnership(address to) external onlyOwner {
        pendingOwner = to;
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert Unauthorized();
        owner = msg.sender;
        pendingOwner = address(0);
        emit OwnershipTransferred(msg.sender);
    }

    function _setDefault(Curve memory c) internal {
        for (uint256 i; i < STEPS; ++i) {
            if (c.steps[i] > MAX_HOOK_FEE || c.steps[i] < c.baseFee) revert BadConfig();
            if (i > 0 && c.steps[i] > c.steps[i - 1]) revert BadConfig();
        }
        if (
            c.baseFee > MAX_BASE_FEE || c.volMaxFee > MAX_HOOK_FEE || c.driftMaxFee > MAX_DRIFT_FEE
                || c.driftShareBps > 10_000 || c.stepSeconds * STEPS > MAX_LAUNCH_PHASE || c.volWindow == 0
        ) revert BadConfig();
        _defaultCurve = c;
        emit DefaultCurveSet();
    }

    /// @notice Keeper pushes the Hyperliquid-derived reference tick. It can only raise the LP fee, up to the cap.
    function setReference(PoolId[] calldata ids, int24[] calldata ticks) external {
        if (msg.sender != operator) revert Unauthorized();
        if (ids.length != ticks.length) revert BadConfig();
        for (uint256 i; i < ids.length; ++i) {
            if (!pools[ids[i]].exists) revert BadConfig();
            pools[ids[i]].refTick = ticks[i];
            pools[ids[i]].refAt = uint40(block.timestamp);
            emit ReferenceSet(ids[i], ticks[i]);
        }
    }

    function register(PoolKey calldata key, uint32 privateSeconds) external {
        if (msg.sender != factory) revert Unauthorized();
        if (privateSeconds > MAX_PRIVATE_WINDOW) revert BadConfig();
        PoolId id = key.toId();
        _curves[id] = _defaultCurve;
        PoolState storage s = pools[id];
        s.exists = true;
        s.openAt = uint40(block.timestamp) + privateSeconds;
        s.volAt = uint40(block.timestamp);
        emit PoolRegistered(id, Currency.unwrap(key.currency1), s.openAt);
    }

    // ---------------------------------------------------------------- views

    function defaultCurve() external view returns (Curve memory) {
        return _defaultCurve;
    }

    function curveOf(PoolId id) external view returns (Curve memory) {
        return _curves[id];
    }

    /// @return launchFee fee from the launch schedule (equals baseFee once the schedule ends)
    function launchFeeAt(PoolId id, uint256 ts) public view returns (uint24 launchFee) {
        Curve storage c = _curves[id];
        uint256 openAt = pools[id].openAt;
        if (ts < openAt) return c.baseFee; // only the operator can trade here
        if (c.stepSeconds == 0) return c.baseFee;
        uint256 i = (ts - openAt) / c.stepSeconds;
        return i < STEPS ? c.steps[i] : c.baseFee;
    }

    function volatilityFee(PoolId id) public view returns (uint24) {
        Curve storage c = _curves[id];
        uint256 f = uint256(_decayed(id)) * c.volPipsPerTick;
        return f > c.volMaxFee ? c.volMaxFee : uint24(f);
    }

    function _decayed(PoolId id) internal view returns (uint32) {
        PoolState storage s = pools[id];
        uint256 dt = block.timestamp - s.volAt;
        uint256 w = _curves[id].volWindow;
        if (w == 0 || dt >= w) return 0;
        return uint32((uint256(s.volAcc) * (w - dt)) / w);
    }

    /// @notice Current hook fee (to ledger) and LP surcharge (stays in pool) for a direction.
    function currentFee(PoolId id, bool isBuy) public view returns (uint24 hookFee, uint24 lpFee, uint24 launchFee) {
        launchFee = launchFeeAt(id, block.timestamp);
        uint256 h = launchFee;
        if (block.timestamp >= pools[id].openAt) h += volatilityFee(id);
        hookFee = h > MAX_HOOK_FEE ? MAX_HOOK_FEE : uint24(h);
        lpFee = _driftFee(id, isBuy, hookFee);
    }

    function _driftFee(PoolId id, bool isBuy, uint24 hookFee) internal view returns (uint24) {
        PoolState storage s = pools[id];
        Curve storage c = _curves[id];
        if (s.refAt == 0 || block.timestamp > uint256(s.refAt) + c.refMaxAge) return 0;
        (, int24 tick,,) = poolManager.getSlot0(id);
        // Buying moves the tick down. Only trades that close the gap (the arbitrage direction) pay.
        int256 gap = isBuy ? int256(tick) - s.refTick : int256(s.refTick) - tick;
        if (gap <= 0) return 0;
        uint256 f = (uint256(gap) * 100 * c.driftShareBps) / 10_000; // one tick is ~100 pips
        if (f <= hookFee) return 0;
        f -= hookFee;
        return f > c.driftMaxFee ? c.driftMaxFee : uint24(f);
    }

    // ---------------------------------------------------------------- hooks

    function beforeInitialize(address sender, PoolKey calldata key, uint160) external view onlyPoolManager returns (bytes4) {
        if (sender != factory || !pools[key.toId()].exists) revert Unauthorized();
        return IHooks.beforeInitialize.selector;
    }

    function beforeSwap(address, PoolKey calldata key, SwapParams calldata p, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolId id = key.toId();
        // tx.origin is deliberate: the operator is an EOA trading through Uniswap's router.
        if (block.timestamp < pools[id].openAt && tx.origin != operator) revert PrivateWindow();

        (uint24 hookFee, uint24 lpFee, uint24 launchFee) = currentFee(id, p.zeroForOne);
        uint256 fee;
        bool exactIn = p.amountSpecified < 0;
        if (exactIn == p.zeroForOne) {
            // HYPE is the specified currency
            uint256 amt = exactIn ? uint256(-p.amountSpecified) : uint256(p.amountSpecified);
            fee = exactIn ? (amt * hookFee) / PIPS : (amt * hookFee) / (PIPS - hookFee);
            if (fee > 0) poolManager.take(key.currency0, feeRecipient, fee);
        }
        _store(fee, hookFee, lpFee, launchFee);
        return (
            IHooks.beforeSwap.selector,
            toBeforeSwapDelta(int128(int256(fee)), 0),
            lpFee | LPFeeLibrary.OVERRIDE_FEE_FLAG
        );
    }

    function afterSwap(address, PoolKey calldata key, SwapParams calldata p, BalanceDelta delta, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, int128)
    {
        (uint256 fee, uint24 hookFee, uint24 lpFee, uint24 launchFee) = _load();
        bool isBuy = p.zeroForOne;
        int128 a0 = delta.amount0();
        uint256 poolHype = uint256(int256(a0 < 0 ? -a0 : a0));
        int128 hookDelta;
        if ((p.amountSpecified < 0) != isBuy) {
            // HYPE is the unspecified currency
            fee = isBuy ? (poolHype * hookFee) / (PIPS - hookFee) : (poolHype * hookFee) / PIPS;
            if (fee > 0) poolManager.take(key.currency0, feeRecipient, fee);
            hookDelta = int128(int256(fee));
        }
        _emitSwap(key.toId(), isBuy, isBuy ? poolHype + fee : poolHype, delta.amount1(), fee, hookFee, lpFee, launchFee);
        return (IHooks.afterSwap.selector, hookDelta);
    }

    function _emitSwap(
        PoolId id,
        bool isBuy,
        uint256 gross,
        int128 a1,
        uint256 fee,
        uint24 hookFee,
        uint24 lpFee,
        uint24 launchFee
    ) internal {
        (uint160 sqrtP, int24 tick,,) = poolManager.getSlot0(id);
        PoolState storage s = pools[id];
        uint256 moved = uint256(int256(tick > s.lastTick ? tick - s.lastTick : s.lastTick - tick));
        uint256 acc = uint256(_decayed(id)) + (s.volAt == 0 || s.lastTick == 0 ? 0 : moved);
        s.volAcc = acc > type(uint32).max ? type(uint32).max : uint32(acc);
        s.volAt = uint40(block.timestamp);
        s.lastTick = tick;
        uint24 base = _curves[id].baseFee;
        uint256 tax = hookFee == 0 || launchFee <= base ? 0 : (fee * (launchFee - base)) / hookFee;
        emit AgorandSwap(
            id, tx.origin, isBuy, gross, uint256(int256(a1 < 0 ? -a1 : a1)), fee, tax, hookFee, lpFee, sqrtP, tick
        );
    }

    // Transient hand-off between beforeSwap and afterSwap of the same swap.
    function _store(uint256 fee, uint24 a, uint24 b, uint24 c) internal {
        uint256 v = (fee << 72) | (uint256(a) << 48) | (uint256(b) << 24) | c;
        assembly ("memory-safe") {
            tstore(0, v)
        }
    }

    function _load() internal view returns (uint256 fee, uint24 a, uint24 b, uint24 c) {
        uint256 v;
        assembly ("memory-safe") {
            v := tload(0)
        }
        return (v >> 72, uint24(v >> 48), uint24(v >> 24), uint24(v));
    }

    // ---------------------------------------------------------------- unused hooks

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert NotImplemented();
    }

    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert NotImplemented();
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert NotImplemented();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert NotImplemented();
    }

    function afterRemoveLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert NotImplemented();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert NotImplemented();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert NotImplemented();
    }
}
