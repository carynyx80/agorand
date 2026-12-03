// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {AgorandHook} from "../src/AgorandHook.sol";

/// @dev Keep in sync with packages/shared/src/fees.ts (DEFAULT_CURVE).
library Defaults {
    function curve() internal pure returns (AgorandHook.Curve memory c) {
        c.steps = [uint24(250_000), 200_000, 150_000, 120_000, 90_000, 70_000, 50_000, 40_000, 30_000, 20_000];
        c.stepSeconds = 60;
        c.baseFee = 10_000;
        c.volWindow = 600;
        c.volPipsPerTick = 10;
        c.volMaxFee = 50_000;
        c.driftShareBps = 8_000;
        c.driftMaxFee = 50_000;
        c.refMaxAge = 300;
    }
}
