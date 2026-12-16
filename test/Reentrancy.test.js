const { expect } = require("chai");
const { ethers } = require("hardhat");

const E = ethers.parseEther;
const bal = (a) => ethers.provider.getBalance(a);

// Skenario: escrow menampung 0,6 ETH (proyek penyerang 0,2 ETH + proyek orang lain 0,4 ETH).
// Penyerang adalah vendor SEKALIGUS auditor pada proyek 1, dan memanggil ulang
// approveMilestone(1, 0) setiap kali menerima ETH (maksimal 5 kali).

describe("Demo Reentrancy", function () {
  describe("VulnerableEscrow (sengaja rentan)", function () {
    it("diserang: seluruh dana escrow terkuras, bukan hanya hak penyerang", async function () {
      const [, honest] = await ethers.getSigners();
      const v = await (await ethers.getContractFactory("VulnerableEscrow")).deploy();
      const a = await (await ethers.getContractFactory("ReentrancyAttacker")).deploy(await v.getAddress(), true, 5);
      const aAddr = await a.getAddress();

      await v.setAuditor(aAddr, true);
      await v.createProject(aAddr, [E("0.1"), E("0.1")], { value: E("0.2") });
      await v.createProject(honest.address, [E("0.4")], { value: E("0.4") });

      await a.attack(1, 0);

      expect(await a.reentries()).to.equal(5);
      expect(await bal(aAddr)).to.equal(E("0.6")); // seharusnya hanya 0,1
      expect(await bal(await v.getAddress())).to.equal(0); // dana proyek lain ikut habis
    });
  });

  describe("TransparanProV2 (CEI + nonReentrant)", function () {
    async function setup(swallow) {
      const [, honest] = await ethers.getSigners();
      const c = await (await ethers.getContractFactory("TransparanProV2")).deploy();
      const a = await (await ethers.getContractFactory("ReentrancyAttacker")).deploy(await c.getAddress(), swallow, 5);
      const aAddr = await a.getAddress();
      await c.setAuditor(aAddr, true);
      await c.createProject("Proyek penyerang", aAddr, "cidKontrak", ["T1", "T2"], [E("0.1"), E("0.1")], { value: E("0.2") });
      await c.createProject("Proyek lain", honest.address, "cidKontrak", ["T1"], [E("0.4")], { value: E("0.4") });
      await a.submit(1, 0, "cidBukti");
      return { c, a, aAddr };
    }

    it("serangan diblokir: penyerang hanya menerima haknya (0,1 ETH), dana lain aman", async function () {
      const { c, a, aAddr } = await setup(true);

      await a.attack(1, 0);

      expect(await a.reentryBlocked()).to.equal(true); // re-entry ditolak ReentrancyGuard
      expect(await bal(aAddr)).to.equal(E("0.1"));     // tepat satu kali pembayaran
      expect(await bal(await c.getAddress())).to.equal(E("0.5"));
      const p = await c.getProject(1);
      expect(p.paid).to.equal(E("0.1"));
      expect(p.doneCount).to.equal(1);
    });

    it("jika re-entry tidak ditangkap, seluruh transaksi dibatalkan (TransferFailed)", async function () {
      const { c, a, aAddr } = await setup(false);

      await expect(a.attack(1, 0)).to.be.revertedWithCustomError(c, "TransferFailed");

      expect(await bal(aAddr)).to.equal(0);
      expect(await bal(await c.getAddress())).to.equal(E("0.6"));
      expect((await c.getMilestones(1))[0].status).to.equal(1); // tetap Submitted
    });
  });

  // ---- V2: reentrancy pada refund (cancelProject) ----
  describe("TransparanProV2 refund (cancelProject) melawan reentrancy", function () {
    async function setup(swallow) {
      const [, honest, vendor] = await ethers.getSigners();
      const c = await (await ethers.getContractFactory("TransparanProV2")).deploy();
      const a = await (await ethers.getContractFactory("RefundAttacker")).deploy(await c.getAddress(), swallow, 5);
      const aAddr = await a.getAddress();
      // proyek orang lain (0,4 ETH) dibuat admin sebelum kepemilikan dialihkan ke penyerang
      await c.createProject("Proyek lain", honest.address, "cidKontrak", ["T1"], [E("0.4")], { value: E("0.4") });
      await c.transferOwnership(aAddr);
      await a.create(vendor.address, E("0.2"), { value: E("0.2") }); // proyek 2 milik penyerang
      return { c, a, aAddr };
    }

    it("re-entry saat refund diblokir: penyerang hanya menerima 0,2 ETH, dana lain aman", async function () {
      const { c, a, aAddr } = await setup(true);
      await a.attack(2);
      expect(await a.reentryBlocked()).to.equal(true);
      expect(await bal(aAddr)).to.equal(E("0.2"));
      expect(await bal(await c.getAddress())).to.equal(E("0.4"));
      const p = await c.getProject(2);
      expect(p.cancelled).to.equal(true);
      expect(p.refunded).to.equal(E("0.2"));
    });

    it("jika re-entry tidak ditangkap, seluruh pembatalan di-revert (TransferFailed)", async function () {
      const { c, a, aAddr } = await setup(false);
      await expect(a.attack(2)).to.be.revertedWithCustomError(c, "TransferFailed");
      expect(await bal(aAddr)).to.equal(0);
      expect(await bal(await c.getAddress())).to.equal(E("0.6"));
      expect((await c.getProject(2)).cancelled).to.equal(false);
    });
  });
});
