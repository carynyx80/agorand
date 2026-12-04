// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {HookMiner} from "@uniswap/v4-periphery/test/shared/HookMiner.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {AgorandHook} from "../src/AgorandHook.sol";
import {AgorandFactory} from "../src/AgorandFactory.sol";
import {AgorandLocker, IOperator} from "../src/AgorandLocker.sol";
import {Defaults} from "./Defaults.sol";

interface IPosmView {
    function poolManager() external view returns (address);
}

/// forge script script/Deploy.s.sol --rpc-url $ELYSIUM_RPC_URL --broadcast
contract Deploy is Script {
    address constant CREATE2 = 0x4e59b44847b379578588920cA78FbF26c0B4956C;

    function run() external {
        require(block.chainid == 99901, "Elysium mainnet only");
        // Either a private key, or DEPLOYER=<address> with `--browser` so a browser wallet signs.
        uint256 pk = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        address deployer = pk != 0 ? vm.addr(pk) : vm.envAddress("DEPLOYER");
        IPoolManager pm = IPoolManager(vm.envAddress("V4_POOL_MANAGER"));
        IPositionManager posm = IPositionManager(vm.envAddress("V4_POSITION_MANAGER"));
        IAllowanceTransfer permit2 = IAllowanceTransfer(0x000000000022D473030F116dDEE9F6B43aC78BA3);
        address company = vm.envAddress("COMPANY_WALLET_ADDRESS");
        uint256 launchFee = vm.envOr("LAUNCH_FEE_WEI", uint256(0.1 ether));
        require(IPosmView(address(posm)).poolManager() == address(pm), "v4 addresses do not match");

        bytes memory args = abi.encode(pm, deployer, company, company, Defaults.curve());
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
                | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        (address expected, bytes32 salt) = HookMiner.find(CREATE2, flags, type(AgorandHook).creationCode, args);

        if (pk != 0) vm.startBroadcast(pk);
        else vm.startBroadcast(deployer);
        AgorandHook hook = new AgorandHook{salt: salt}(pm, deployer, company, company, Defaults.curve());
        require(address(hook) == expected, "hook address");
        AgorandLocker locker = new AgorandLocker(posm, pm, permit2, IOperator(address(hook)));
        AgorandFactory factory = new AgorandFactory(pm, posm, permit2, hook, address(locker), launchFee);
        hook.setFactory(address(factory));
        vm.stopBroadcast();

        console2.log("HOOK_ADDRESS=%s", address(hook));
        console2.log("LOCKER_ADDRESS=%s", address(locker));
        console2.log("FACTORY_ADDRESS=%s", address(factory));
        console2.log("START_BLOCK (use the L2 block from the explorer, not block.number)");
    }
}
