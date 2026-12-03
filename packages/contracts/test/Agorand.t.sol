// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
import {PoolSwapTest} from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {PositionManager} from "@uniswap/v4-periphery/src/PositionManager.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {IPositionDescriptor} from "@uniswap/v4-periphery/src/interfaces/IPositionDescriptor.sol";
import {IWETH9} from "@uniswap/v4-periphery/src/interfaces/external/IWETH9.sol";
import {HookMiner} from "@uniswap/v4-periphery/test/shared/HookMiner.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {DeployPermit2} from "permit2/test/utils/DeployPermit2.sol";
import {WETH} from "solmate/src/tokens/WETH.sol";
import {ERC721} from "solmate/src/tokens/ERC721.sol";
import {AgorandHook} from "../src/AgorandHook.sol";
import {AgorandFactory} from "../src/AgorandFactory.sol";
import {AgorandLocker, IOperator} from "../src/AgorandLocker.sol";
import {AgorandToken} from "../src/AgorandToken.sol";
import {Defaults} from "../script/Defaults.sol";

abstract contract AgorandSuite is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    IPoolManager pm;
    IPositionManager posm;
    IAllowanceTransfer permit2;
    PoolSwapTest router;
    AgorandHook hook;
    AgorandFactory factory;
    AgorandLocker locker;

    address owner = makeAddr("owner");
    address operator = makeAddr("operator");
    address company = makeAddr("company");
    address creator = makeAddr("creator");
    address trader = makeAddr("trader");
    uint256 constant FEE = 0.1 ether;

    function _infra() internal virtual;

    function setUp() public virtual {
        _infra();
        router = new PoolSwapTest(pm);
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
                | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        bytes memory args = abi.encode(pm, owner, operator, company, Defaults.curve());
        (, bytes32 salt) = HookMiner.find(address(this), flags, type(AgorandHook).creationCode, args);
        hook = new AgorandHook{salt: salt}(pm, owner, operator, company, Defaults.curve());
        locker = new AgorandLocker(posm, pm, permit2, IOperator(address(hook)));
        factory = new AgorandFactory(pm, posm, permit2, hook, address(locker), FEE);
        vm.prank(owner);
        hook.setFactory(address(factory));
        vm.deal(creator, 1000 ether);
        vm.deal(trader, 1000 ether);
        vm.deal(operator, 1000 ether);
    }

    function _launch(uint256 hype, uint32 priv) internal returns (address token, uint256 id, PoolKey memory key) {
        vm.prank(creator);
        (token, id) = factory.launch{value: hype + FEE}(keccak256("a"), "Coin", "COIN", priv, FEE);
        key = factory.poolKey(token);
    }

    function _swap(address who, PoolKey memory key, bool buy, int256 spec) internal returns (BalanceDelta d) {
        vm.startPrank(who, who);
        uint256 value = buy ? (spec < 0 ? uint256(-spec) : 500 ether) : 0;
        d = router.swap{value: value}(
            key,
            SwapParams(buy, spec, buy ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1),
            PoolSwapTest.TestSettings(false, false),
            ""
        );
        vm.stopPrank();
    }

    function test_launch_locksEverything() public {
        uint256 c0 = company.balance;
        (address token, uint256 id, PoolKey memory key) = _launch(10 ether, 0);
        assertEq(AgorandToken(token).totalSupply(), 1e27);
        assertEq(ERC721(address(posm)).ownerOf(id), address(locker));
        assertGt(posm.getPositionLiquidity(id), 0);
        assertEq(company.balance - c0, FEE);
        assertEq(AgorandToken(token).balanceOf(creator), 0);
        assertEq(AgorandToken(token).balanceOf(address(factory)), 0);
        assertEq(address(factory).balance, 0);
        assertGt(AgorandToken(token).balanceOf(address(pm)), 1e27 - 1e18); // all but rounding dust
        (uint160 p,,,) = pm.getSlot0(key.toId());
        assertGt(p, 0);
    }

    function test_launch_sameIdRevertsNoDoubleDeploy() public {
        _launch(10 ether, 0);
        vm.prank(creator);
        vm.expectRevert();
        factory.launch{value: 10 ether + FEE}(keccak256("a"), "Coin", "COIN", 0, FEE);
        // another creator can't grief the id: the salt includes msg.sender
        vm.deal(trader, 100 ether);
        vm.prank(trader);
        factory.launch{value: 10 ether + FEE}(keccak256("a"), "Coin", "COIN", 0, FEE);
    }

    function test_launch_guards() public {
        vm.startPrank(creator);
        vm.expectRevert(AgorandFactory.BadValue.selector);
        factory.launch{value: FEE}(keccak256("x"), "C", "C", 0, FEE);
        vm.expectRevert(AgorandFactory.BadValue.selector);
        factory.launch{value: 10 ether}(keccak256("x"), "C", "C", 0, FEE - 1);
        vm.expectRevert(AgorandHook.BadConfig.selector);
        factory.launch{value: 10 ether}(keccak256("x"), "C", "C", 2 hours, FEE);
        vm.stopPrank();
    }

    function test_lockerCannotReleasePosition() public {
        (, uint256 id,) = _launch(10 ether, 0);
        vm.prank(creator);
        vm.expectRevert();
        ERC721(address(posm)).transferFrom(address(locker), creator, id);
        vm.prank(owner);
        vm.expectRevert(AgorandLocker.Unauthorized.selector);
        locker.compound(id, 0);
    }

    function test_feeCurve_stepsDownToBase() public {
        (,, PoolKey memory key) = _launch(10 ether, 0);
        PoolId id = key.toId();
        uint24[10] memory want = Defaults.curve().steps;
        uint256 t0 = block.timestamp;
        for (uint256 i; i < 10; ++i) {
            assertEq(hook.launchFeeAt(id, t0 + i * 60), want[i]);
            assertEq(hook.launchFeeAt(id, t0 + i * 60 + 59), want[i]);
        }
        assertEq(hook.launchFeeAt(id, t0 + 600), 10_000);
        assertEq(hook.launchFeeAt(id, t0 + 365 days), 10_000);
    }

    function test_buyExactIn_sniperPays25Percent() public {
        (,, PoolKey memory key) = _launch(10 ether, 0);
        uint256 c0 = company.balance;
        uint256 b0 = trader.balance;
        _swap(trader, key, true, -1 ether);
        assertEq(company.balance - c0, 0.25 ether);
        assertEq(b0 - trader.balance, 1 ether);
    }

    function test_allFourDirections_feeExact() public {
        (address token,, PoolKey memory key) = _launch(100 ether, 0);
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        vm.prank(trader);
        AgorandToken(token).approve(address(router), type(uint256).max);

        uint256 c = company.balance;
        _swap(trader, key, true, -1 ether);
        assertEq(company.balance - c, 0.01 ether);

        vm.warp(vm.getBlockTimestamp() + 1 days);
        c = company.balance;
        uint256 b = trader.balance;
        _swap(trader, key, true, int256(1_000_000e18)); // exact tokens out
        uint256 paid = b - trader.balance;
        assertApproxEqAbs(company.balance - c, paid / 100, 2);

        vm.warp(vm.getBlockTimestamp() + 1 days);
        c = company.balance;
        b = trader.balance;
        _swap(trader, key, false, -int256(1_000_000e18));
        uint256 got = trader.balance - b;
        assertApproxEqAbs(company.balance - c, (got + (company.balance - c)) / 100, 2);

        vm.warp(vm.getBlockTimestamp() + 1 days);
        c = company.balance;
        b = trader.balance;
        _swap(trader, key, false, int256(0.1 ether)); // exact HYPE out
        assertEq(trader.balance - b, 0.1 ether);
        assertApproxEqAbs(company.balance - c, uint256(0.1 ether) / 99, 2);
    }

    function test_volatilityRaisesAndDecays() public {
        (,, PoolKey memory key) = _launch(10 ether, 0);
        PoolId id = key.toId();
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        _swap(trader, key, true, -0.1 ether); // seeds lastTick
        _swap(trader, key, true, -2 ether);
        uint24 v = hook.volatilityFee(id);
        assertGt(v, 0);
        vm.warp(vm.getBlockTimestamp() + Defaults.curve().volWindow / 2);
        assertLt(hook.volatilityFee(id), v);
        vm.warp(vm.getBlockTimestamp() + Defaults.curve().volWindow);
        assertEq(hook.volatilityFee(id), 0);
    }

    function test_driftOnlyTaxesClosingDirection_andGoesStale() public {
        (,, PoolKey memory key) = _launch(10 ether, 0);
        PoolId id = key.toId();
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        (, int24 tick,,) = pm.getSlot0(id);
        PoolId[] memory ids = new PoolId[](1);
        int24[] memory ticks = new int24[](1);
        ids[0] = id;
        ticks[0] = tick - 500; // reference says the token is worth ~5% more HYPE
        vm.expectRevert(AgorandHook.Unauthorized.selector);
        hook.setReference(ids, ticks);
        vm.prank(operator);
        hook.setReference(ids, ticks);
        (, uint24 lpBuy,) = hook.currentFee(id, true);
        (, uint24 lpSell,) = hook.currentFee(id, false);
        assertGt(lpBuy, 0);
        assertLe(lpBuy, Defaults.curve().driftMaxFee);
        assertEq(lpSell, 0);
        vm.warp(vm.getBlockTimestamp() + Defaults.curve().refMaxAge + 1);
        (, lpBuy,) = hook.currentFee(id, true);
        assertEq(lpBuy, 0);
    }

    function test_compoundReturnsDriftFeesToLockedPosition() public {
        (address token, uint256 pid, PoolKey memory key) = _launch(10 ether, 0);
        PoolId id = key.toId();
        vm.warp(vm.getBlockTimestamp() + 1 hours);
        (, int24 tick,,) = pm.getSlot0(id);
        PoolId[] memory ids = new PoolId[](1);
        int24[] memory ticks = new int24[](1);
        ids[0] = id;
        ticks[0] = tick - 5000;
        vm.prank(operator);
        hook.setReference(ids, ticks);
        _swap(trader, key, true, -1 ether);
        ticks[0] = tick + 5000;
        vm.prank(operator);
        hook.setReference(ids, ticks);
        uint256 bal = AgorandToken(token).balanceOf(trader);
        vm.prank(trader);
        AgorandToken(token).approve(address(router), type(uint256).max);
        _swap(trader, key, false, -int256(bal / 2));
        uint128 l0 = posm.getPositionLiquidity(pid);
        vm.prank(operator);
        uint128 added = locker.compound(pid, 1);
        assertEq(posm.getPositionLiquidity(pid), l0 + added);
        assertGt(added, 0);
        (uint128 dh, uint128 dt) = locker.dust(pid);
        assertEq(address(locker).balance, dh);
        assertEq(AgorandToken(token).balanceOf(address(locker)), dt);
    }

    function test_privateWindow_onlyOperator_thenCurveStarts() public {
        (,, PoolKey memory key) = _launch(10 ether, 300);
        vm.deal(trader, 10 ether);
        vm.startPrank(trader, trader);
        vm.expectRevert();
        router.swap{value: 1 ether}(
            key, SwapParams(true, -1 ether, TickMath.MIN_SQRT_PRICE + 1), PoolSwapTest.TestSettings(false, false), ""
        );
        vm.stopPrank();
        uint256 c = company.balance;
        _swap(operator, key, true, -1 ether);
        assertEq(company.balance - c, 0.01 ether); // private buyers pay only the base fee
        vm.warp(vm.getBlockTimestamp() + 300);
        c = company.balance;
        _swap(trader, key, true, -1 ether);
        assertGe(company.balance - c, 0.25 ether);
    }

    function test_onlyFactoryCanCreatePools() public {
        PoolKey memory key = factory.poolKey(address(0xBEEF));
        vm.expectRevert();
        pm.initialize(key, TickMath.getSqrtPriceAtTick(0));
        vm.expectRevert(AgorandHook.Unauthorized.selector);
        hook.register(key, 0);
    }

    function test_ownerCannotChangeLivePoolCurve() public {
        (,, PoolKey memory key) = _launch(10 ether, 0);
        AgorandHook.Curve memory c = Defaults.curve();
        for (uint256 i; i < 10; ++i) c.steps[i] = 500_000;
        vm.prank(owner);
        hook.setDefaultCurve(c);
        assertEq(hook.launchFeeAt(key.toId(), block.timestamp), 250_000);
        c.steps[0] = 500_001;
        vm.prank(owner);
        vm.expectRevert(AgorandHook.BadConfig.selector);
        hook.setDefaultCurve(c);
    }

    function testFuzz_buyFeeNeverExceedsCap(uint96 amt, uint32 dt) public {
        uint256 a = bound(uint256(amt), 1e6, 5 ether);
        (,, PoolKey memory key) = _launch(10 ether, 0);
        vm.warp(vm.getBlockTimestamp() + (dt % 2 hours));
        uint256 c = company.balance;
        _swap(trader, key, true, -int256(a));
        assertLe(company.balance - c, a / 2);
        assertGe(company.balance - c, a / 100);
    }
}

contract LocalTest is AgorandSuite, DeployPermit2 {
    function _infra() internal override {
        pm = new PoolManager(address(this));
        vm.deal(address(this), 10000 ether);
        (bool ok,) = address(pm).call{value: 0}("");
        ok;
        vm.deal(address(pm), 0);
        permit2 = IAllowanceTransfer(deployPermit2());
        posm = new PositionManager(
            pm, permit2, 100_000, IPositionDescriptor(address(0)), IWETH9(address(new WETH()))
        );
    }
}

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

/// @dev Runs the same suite against the real contracts on Elysium. Set ELYSIUM_FORK_RPC to enable.
contract ElysiumForkTest is AgorandSuite {
    IUniversalRouter constant UR = IUniversalRouter(0xA13f7611115752DEB2B13813BDDE16A5073e4b45);

    function _infra() internal override {
        string memory rpc = vm.envOr("ELYSIUM_FORK_RPC", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        pm = IPoolManager(0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1);
        posm = IPositionManager(0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518);
        permit2 = IAllowanceTransfer(0x000000000022D473030F116dDEE9F6B43aC78BA3);
    }

    struct SwapOld {
        PoolKey k;
        bool z;
        uint128 amountIn;
        uint128 min;
        bytes hookData;
    }

    struct SwapNew {
        PoolKey k;
        bool z;
        uint128 amountIn;
        uint128 min;
        uint256 minHopPriceX36;
        bytes hookData;
    }

    function _ur(PoolKey memory key, bool buy, uint128 amt, bool newAbi) internal returns (bool ok) {
        bytes[] memory p = new bytes[](3);
        p[0] = newAbi ? abi.encode(SwapNew(key, buy, amt, 1, 0, "")) : abi.encode(SwapOld(key, buy, amt, 1, ""));
        p[1] = abi.encode(buy ? key.currency0 : key.currency1, uint256(amt));
        p[2] = abi.encode(buy ? key.currency1 : key.currency0, uint256(1));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(abi.encodePacked(uint8(0x06), uint8(0x0c), uint8(0x0f)), p);
        vm.startPrank(trader, trader);
        (ok,) = address(UR).call{value: buy ? amt : 0}(
            abi.encodeCall(IUniversalRouter.execute, (hex"10", inputs, block.timestamp))
        );
        vm.stopPrank();
    }

    function test_universalRouter_buyAndSell() public {
        (address token,, PoolKey memory key) = _launch(10 ether, 0);
        bool newAbi = _ur(key, true, 1 ether, true);
        bool oldAbi = _ur(key, true, 1 ether, false);
        emit log_named_string("UR 2.1.2 new ABI", newAbi ? "ok" : "fail");
        emit log_named_string("UR 2.1.2 old ABI", oldAbi ? "ok" : "fail");
        assertTrue(newAbi || oldAbi);
        uint256 bal = AgorandToken(token).balanceOf(trader);
        assertGt(bal, 0);
        vm.startPrank(trader);
        AgorandToken(token).approve(address(permit2), type(uint256).max);
        permit2.approve(token, address(UR), type(uint160).max, type(uint48).max);
        vm.stopPrank();
        uint256 h = trader.balance;
        assertTrue(_ur(key, false, uint128(bal / 2), newAbi));
        assertGt(trader.balance, h);
    }
}
