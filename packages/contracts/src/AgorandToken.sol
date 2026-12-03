// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "solmate/src/tokens/ERC20.sol";

/// @notice Fixed supply ERC-20. No owner, no mint, no blacklist, no transfer tax.
contract AgorandToken is ERC20 {
    constructor(string memory name_, string memory symbol_, uint256 supply_, address to_) ERC20(name_, symbol_, 18) {
        _mint(to_, supply_);
    }
}
