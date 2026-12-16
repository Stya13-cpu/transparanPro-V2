// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title VulnerableEscrow
/// @notice SENGAJA RENTAN. Hanya untuk demonstrasi serangan reentrancy pada laporan.
///         Jangan pernah di-deploy ke jaringan nyata. Kerentanannya: dana dikirim
///         (interaksi) SEBELUM status `paid` diperbarui (effect).
contract VulnerableEscrow {
    struct Milestone { uint256 amount; bool paid; }

    address public owner;
    uint256 public projectCount;
    mapping(address => bool) public auditors;
    mapping(uint256 => address) public vendorOf;
    mapping(uint256 => Milestone[]) public milestones;

    constructor() { owner = msg.sender; }

    function setAuditor(address account, bool active) external {
        require(msg.sender == owner, "not owner");
        auditors[account] = active;
    }

    function createProject(address vendor, uint256[] calldata amounts) external payable {
        require(msg.sender == owner, "not owner");
        uint256 total;
        uint256 id = ++projectCount;
        vendorOf[id] = vendor;
        for (uint256 i = 0; i < amounts.length; i++) {
            total += amounts[i];
            milestones[id].push(Milestone(amounts[i], false));
        }
        require(msg.value == total, "wrong funding");
    }

    /// @dev Disediakan agar antarmukanya sama dengan TransparanPro. Tidak dipakai.
    function submitEvidence(uint256, uint256, string calldata) external {}

    function approveMilestone(uint256 id, uint256 index) external {
        require(auditors[msg.sender], "not auditor");
        Milestone storage m = milestones[id][index];

        require(!m.paid, "already paid");                          // CHECK
        (bool ok, ) = vendorOf[id].call{value: m.amount}("");      // INTERACTION (terlalu dini)
        require(ok, "transfer failed");
        m.paid = true;                                             // EFFECT (terlambat)
    }
}
