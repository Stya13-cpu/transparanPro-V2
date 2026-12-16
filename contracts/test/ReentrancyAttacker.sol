// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";

interface ITarget {
    function approveMilestone(uint256 id, uint256 index) external;
    function submitEvidence(uint256 id, uint256 index, string calldata cid) external;
}

/// @title ReentrancyAttacker
/// @notice Kontrak penyerang untuk pengujian. Berperan sebagai vendor sekaligus auditor,
///         dan memanggil ulang `approveMilestone` setiap kali menerima ETH.
contract ReentrancyAttacker is IERC721Receiver {
    ITarget public immutable target;
    bool public immutable swallow;          // true: kegagalan re-entry ditangkap (try/catch)
    uint256 public immutable maxReentries;  // batas percobaan re-entry

    uint256 public reentries;
    bool public reentryBlocked;
    uint256 private pid;
    uint256 private idx;

    constructor(address _target, bool _swallow, uint256 _maxReentries) {
        target = ITarget(_target);
        swallow = _swallow;
        maxReentries = _maxReentries;
    }

    function submit(uint256 id, uint256 index, string calldata cid) external {
        target.submitEvidence(id, index, cid);
    }

    function attack(uint256 id, uint256 index) external {
        pid = id;
        idx = index;
        target.approveMilestone(id, index);
    }

    receive() external payable {
        if (reentries < maxReentries) {
            reentries++;
            if (swallow) {
                try target.approveMilestone(pid, idx) {} catch { reentryBlocked = true; }
            } else {
                target.approveMilestone(pid, idx);
            }
        }
    }

    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return IERC721Receiver.onERC721Received.selector;
    }
}
