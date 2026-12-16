const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

const E = ethers.parseEther;

async function deployFixture() {
  const [owner, vendor, auditor, other] = await ethers.getSigners();
  const c = await (await ethers.getContractFactory("TransparanProV2")).deploy();
  await c.setAuditor(auditor.address, true);
  return { c, owner, vendor, auditor, other };
}

async function projectFixture() {
  const f = await deployFixture();
  await f.c.createProject("Proyek A", f.vendor.address, "cidKontrak", ["Tahap 1", "Tahap 2"], [E("0.1"), E("0.1")], { value: E("0.2") });
  return f;
}

describe("TransparanProV2", function () {
  describe("Deployment dan access control", function () {
    it("menetapkan owner, nama, dan simbol token", async function () {
      const { c, owner } = await loadFixture(deployFixture);
      expect(await c.owner()).to.equal(owner.address);
      expect(await c.name()).to.equal("Sertifikat Proyek TransparanPro");
      expect(await c.symbol()).to.equal("TPRO");
      expect(await c.projectCount()).to.equal(0);
    });

    it("owner dapat menambah auditor dan event AuditorSet terpancar", async function () {
      const { c, other } = await loadFixture(deployFixture);
      await expect(c.setAuditor(other.address, true)).to.emit(c, "AuditorSet").withArgs(other.address, true);
      expect(await c.auditors(other.address)).to.equal(true);
    });

    it("non-owner tidak dapat menambah auditor (OwnableUnauthorizedAccount)", async function () {
      const { c, other } = await loadFixture(deployFixture);
      await expect(c.connect(other).setAuditor(other.address, true))
        .to.be.revertedWithCustomError(c, "OwnableUnauthorizedAccount").withArgs(other.address);
    });
  });

  describe("createProject", function () {
    it("membuat proyek, menyimpan data, dan menahan dana di escrow", async function () {
      const { c, vendor } = await loadFixture(deployFixture);
      await expect(c.createProject("Proyek A", vendor.address, "cidKontrak", ["Tahap 1", "Tahap 2"], [E("0.1"), E("0.1")], { value: E("0.2") }))
        .to.emit(c, "ProjectCreated").withArgs(1, vendor.address, E("0.2"));
      const p = await c.getProject(1);
      expect(p.name).to.equal("Proyek A");
      expect(p.vendor).to.equal(vendor.address);
      expect(p.contractCID).to.equal("cidKontrak");
      expect(p.total).to.equal(E("0.2"));
      expect(p.paid).to.equal(0);
      expect(p.milestoneCount).to.equal(2);
      expect(p.completed).to.equal(false);
      expect(await ethers.provider.getBalance(await c.getAddress())).to.equal(E("0.2"));
      const ms = await c.getMilestones(1);
      expect(ms.length).to.equal(2);
      expect(ms[0].title).to.equal("Tahap 1");
      expect(ms[0].status).to.equal(0);
    });

    it("ditolak jika dana tidak sama dengan total milestone (WrongFunding)", async function () {
      const { c, vendor } = await loadFixture(deployFixture);
      await expect(c.createProject("P", vendor.address, "cid", ["T1"], [E("0.1")], { value: 0 }))
        .to.be.revertedWithCustomError(c, "WrongFunding").withArgs(E("0.1"), 0);
    });

    it("ditolak untuk input tidak valid (InvalidInput)", async function () {
      const { c, vendor } = await loadFixture(deployFixture);
      await expect(c.createProject("P", ethers.ZeroAddress, "cid", ["T1"], [E("0.1")], { value: E("0.1") }))
        .to.be.revertedWithCustomError(c, "InvalidInput");
      await expect(c.createProject("P", vendor.address, "cid", [], [], { value: 0 }))
        .to.be.revertedWithCustomError(c, "InvalidInput");
      await expect(c.createProject("P", vendor.address, "cid", ["T1", "T2"], [E("0.1")], { value: E("0.1") }))
        .to.be.revertedWithCustomError(c, "InvalidInput");
      await expect(c.createProject("P", vendor.address, "cid", ["T1"], [0], { value: 0 }))
        .to.be.revertedWithCustomError(c, "InvalidInput");
    });

    it("ditolak jika dipanggil non-owner", async function () {
      const { c, vendor, other } = await loadFixture(deployFixture);
      await expect(c.connect(other).createProject("P", vendor.address, "cid", ["T1"], [E("0.1")], { value: E("0.1") }))
        .to.be.revertedWithCustomError(c, "OwnableUnauthorizedAccount");
    });

    it("overflow aritmetika dibatalkan otomatis (Panic 0x11)", async function () {
      const { c, vendor } = await loadFixture(deployFixture);
      await expect(c.createProject("P", vendor.address, "cid", ["T1", "T2"], [ethers.MaxUint256, 1n], { value: 0 }))
        .to.be.revertedWithPanic(0x11);
    });
  });

  describe("submitEvidence", function () {
    it("vendor dapat mengunggah bukti untuk milestone berjalan", async function () {
      const { c, vendor } = await loadFixture(projectFixture);
      await expect(c.connect(vendor).submitEvidence(1, 0, "cidBukti1"))
        .to.emit(c, "EvidenceSubmitted").withArgs(1, 0, "cidBukti1");
      const ms = await c.getMilestones(1);
      expect(ms[0].evidenceCID).to.equal("cidBukti1");
      expect(ms[0].status).to.equal(1); // Submitted
    });

    it("ditolak jika bukan vendor proyek (NotVendor)", async function () {
      const { c, other } = await loadFixture(projectFixture);
      await expect(c.connect(other).submitEvidence(1, 0, "cid")).to.be.revertedWithCustomError(c, "NotVendor");
    });

    it("ditolak jika melompati urutan (WrongOrder)", async function () {
      const { c, vendor } = await loadFixture(projectFixture);
      await expect(c.connect(vendor).submitEvidence(1, 1, "cid"))
        .to.be.revertedWithCustomError(c, "WrongOrder").withArgs(0);
    });

    it("ditolak jika CID kosong (InvalidInput)", async function () {
      const { c, vendor } = await loadFixture(projectFixture);
      await expect(c.connect(vendor).submitEvidence(1, 0, "")).to.be.revertedWithCustomError(c, "InvalidInput");
    });

    it("ditolak untuk proyek yang tidak ada (ProjectNotFound)", async function () {
      const { c, vendor } = await loadFixture(projectFixture);
      await expect(c.connect(vendor).submitEvidence(99, 0, "cid")).to.be.revertedWithCustomError(c, "ProjectNotFound");
    });
  });

  describe("approveMilestone", function () {
    it("ditolak jika bukan auditor (NotAuditor)", async function () {
      const { c, other } = await loadFixture(projectFixture);
      await expect(c.connect(other).approveMilestone(1, 0)).to.be.revertedWithCustomError(c, "NotAuditor");
    });

    it("ditolak jika bukti belum diunggah (NotSubmitted)", async function () {
      const { c, auditor } = await loadFixture(projectFixture);
      await expect(c.connect(auditor).approveMilestone(1, 0)).to.be.revertedWithCustomError(c, "NotSubmitted");
    });

    it("ditolak jika tidak berurutan (WrongOrder)", async function () {
      const { c, auditor } = await loadFixture(projectFixture);
      await expect(c.connect(auditor).approveMilestone(1, 1))
        .to.be.revertedWithCustomError(c, "WrongOrder").withArgs(0);
    });

    it("mencairkan dana milestone ke vendor dan memperbarui status", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cidBukti1");
      const addr = await c.getAddress();
      await expect(c.connect(auditor).approveMilestone(1, 0))
        .to.changeEtherBalances([vendor.address, addr], [E("0.1"), -E("0.1")]);
      const p = await c.getProject(1);
      expect(p.paid).to.equal(E("0.1"));
      expect(p.doneCount).to.equal(1);
      expect(p.completed).to.equal(false);
      expect((await c.getMilestones(1))[0].status).to.equal(2); // Paid
    });

    it("memancarkan event MilestonePaid", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cidBukti1");
      await expect(c.connect(auditor).approveMilestone(1, 0))
        .to.emit(c, "MilestonePaid").withArgs(1, 0, E("0.1"));
    });

    it("milestone yang sudah dibayar tidak dapat dibayar dua kali", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cidBukti1");
      await c.connect(auditor).approveMilestone(1, 0);
      await expect(c.connect(auditor).approveMilestone(1, 0))
        .to.be.revertedWithCustomError(c, "WrongOrder").withArgs(1);
    });
  });

  describe("Penyelesaian proyek dan NFT ERC-721", function () {
    it("mencetak NFT ke vendor saat milestone terakhir dibayar", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cidBukti1");
      await c.connect(auditor).approveMilestone(1, 0);
      await c.connect(vendor).submitEvidence(1, 1, "cidBukti2");
      await expect(c.connect(auditor).approveMilestone(1, 1))
        .to.emit(c, "ProjectCompleted").withArgs(1, 1);

      const p = await c.getProject(1);
      expect(p.completed).to.equal(true);
      expect(p.paid).to.equal(p.total);
      expect(await c.ownerOf(1)).to.equal(vendor.address);
      expect(await c.balanceOf(vendor.address)).to.equal(1);
      expect(await c.tokenURI(1)).to.equal("ipfs://cidBukti2");
      expect(await ethers.provider.getBalance(await c.getAddress())).to.equal(0);
    });
  });

  describe("View function", function () {
    it("proyek yang tidak ada ditolak (ProjectNotFound)", async function () {
      const { c } = await loadFixture(deployFixture);
      await expect(c.getProject(99)).to.be.revertedWithCustomError(c, "ProjectNotFound");
      await expect(c.getMilestones(0)).to.be.revertedWithCustomError(c, "ProjectNotFound");
    });
  });

  // ===================== FITUR BARU V2 =====================

  describe("rejectMilestone (penolakan milestone)", function () {
    it("auditor dapat menolak bukti: status Rejected, alasan tersimpan, event terpancar", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cidBukti1");
      await expect(c.connect(auditor).rejectMilestone(1, 0, "Foto tidak jelas"))
        .to.emit(c, "MilestoneRejected").withArgs(1, 0, "Foto tidak jelas");
      const m = (await c.getMilestones(1))[0];
      expect(m.status).to.equal(3); // Rejected
      expect(m.rejectReason).to.equal("Foto tidak jelas");
      expect(m.rejectCount).to.equal(1);
    });

    it("dana tidak bergerak saat milestone ditolak", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cidBukti1");
      const addr = await c.getAddress();
      await expect(c.connect(auditor).rejectMilestone(1, 0, "Tidak sesuai spesifikasi"))
        .to.changeEtherBalances([vendor.address, addr], [0, 0]);
      expect((await c.getProject(1)).paid).to.equal(0);
      expect((await c.getProject(1)).doneCount).to.equal(0);
    });

    it("ditolak jika bukan auditor (NotAuditor)", async function () {
      const { c, vendor, other } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cid");
      await expect(c.connect(other).rejectMilestone(1, 0, "x")).to.be.revertedWithCustomError(c, "NotAuditor");
    });

    it("ditolak jika bukti belum diunggah (NotSubmitted)", async function () {
      const { c, auditor } = await loadFixture(projectFixture);
      await expect(c.connect(auditor).rejectMilestone(1, 0, "x")).to.be.revertedWithCustomError(c, "NotSubmitted");
    });

    it("ditolak jika alasan kosong (InvalidInput)", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cid");
      await expect(c.connect(auditor).rejectMilestone(1, 0, "")).to.be.revertedWithCustomError(c, "InvalidInput");
    });

    it("ditolak jika tidak berurutan (WrongOrder)", async function () {
      const { c, auditor } = await loadFixture(projectFixture);
      await expect(c.connect(auditor).rejectMilestone(1, 1, "x"))
        .to.be.revertedWithCustomError(c, "WrongOrder").withArgs(0);
    });

    it("milestone yang sudah ditolak tidak dapat ditolak lagi sebelum bukti baru (NotSubmitted)", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cid1");
      await c.connect(auditor).rejectMilestone(1, 0, "x");
      await expect(c.connect(auditor).rejectMilestone(1, 0, "x")).to.be.revertedWithCustomError(c, "NotSubmitted");
      await expect(c.connect(auditor).approveMilestone(1, 0)).to.be.revertedWithCustomError(c, "NotSubmitted");
    });

    it("vendor mengunggah ulang bukti setelah ditolak, lalu disetujui dan dibayar", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cidLama");
      await c.connect(auditor).rejectMilestone(1, 0, "Perbaiki laporan");
      await expect(c.connect(vendor).submitEvidence(1, 0, "cidBaru"))
        .to.emit(c, "EvidenceSubmitted").withArgs(1, 0, "cidBaru");
      let m = (await c.getMilestones(1))[0];
      expect(m.status).to.equal(1);
      expect(m.evidenceCID).to.equal("cidBaru");
      expect(m.rejectCount).to.equal(1); // riwayat penolakan tetap tercatat
      await expect(c.connect(auditor).approveMilestone(1, 0))
        .to.changeEtherBalances([vendor.address], [E("0.1")]);
      m = (await c.getMilestones(1))[0];
      expect(m.status).to.equal(2);
    });

    it("penolakan berulang menambah rejectCount", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cid1");
      await c.connect(auditor).rejectMilestone(1, 0, "a");
      await c.connect(vendor).submitEvidence(1, 0, "cid2");
      await c.connect(auditor).rejectMilestone(1, 0, "b");
      const m = (await c.getMilestones(1))[0];
      expect(m.rejectCount).to.equal(2);
      expect(m.rejectReason).to.equal("b");
    });

    it("vendor tidak dapat mengunggah ulang saat bukti masih menunggu verifikasi (AlreadySubmitted)", async function () {
      const { c, vendor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cid1");
      await expect(c.connect(vendor).submitEvidence(1, 0, "cid2")).to.be.revertedWithCustomError(c, "AlreadySubmitted");
    });
  });

  describe("cancelProject (pembatalan proyek dan pengembalian dana)", function () {
    it("admin membatalkan sebelum ada pekerjaan: seluruh dana kembali ke admin", async function () {
      const { c, owner } = await loadFixture(projectFixture);
      const addr = await c.getAddress();
      await expect(c.cancelProject(1, "Anggaran dialihkan"))
        .to.changeEtherBalances([owner.address, addr], [E("0.2"), -E("0.2")]);
      const p = await c.getProject(1);
      expect(p.cancelled).to.equal(true);
      expect(p.refunded).to.equal(E("0.2"));
      expect(p.completed).to.equal(false);
    });

    it("memancarkan event ProjectCancelled", async function () {
      const { c, owner } = await loadFixture(projectFixture);
      await expect(c.cancelProject(1, "Alasan"))
        .to.emit(c, "ProjectCancelled").withArgs(1, owner.address, E("0.2"), "Alasan");
    });

    it("setelah satu milestone cair, hanya sisa dana yang dikembalikan; vendor tetap memegang yang sudah cair", async function () {
      const { c, owner, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cid1");
      await c.connect(auditor).approveMilestone(1, 0);
      const addr = await c.getAddress();
      await expect(c.cancelProject(1, "Vendor wanprestasi"))
        .to.changeEtherBalances([owner.address, vendor.address, addr], [E("0.1"), 0, -E("0.1")]);
      const p = await c.getProject(1);
      expect(p.paid).to.equal(E("0.1"));
      expect(p.refunded).to.equal(E("0.1"));
      expect(await ethers.provider.getBalance(addr)).to.equal(0);
    });

    it("vendor dapat mengundurkan diri dan sisa dana kembali ke pemberi dana (admin)", async function () {
      const { c, owner, vendor } = await loadFixture(projectFixture);
      await expect(c.connect(vendor).cancelProject(1, "Tidak sanggup mengerjakan"))
        .to.changeEtherBalances([owner.address, vendor.address], [E("0.2"), 0]);
      await expect(c.connect(vendor).cancelProject(1, "x")).to.be.revertedWithCustomError(c, "ProjectClosed");
    });

    it("vendor tetap dapat mundur saat buktinya menunggu verifikasi", async function () {
      const { c, owner, vendor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cid1");
      await expect(c.connect(vendor).cancelProject(1, "Mundur"))
        .to.changeEtherBalances([owner.address], [E("0.2")]);
    });

    it("admin tidak dapat membatalkan saat ada bukti menunggu verifikasi (PendingReview)", async function () {
      const { c, vendor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cid1");
      await expect(c.cancelProject(1, "x")).to.be.revertedWithCustomError(c, "PendingReview");
    });

    it("admin dapat membatalkan setelah milestone ditolak auditor", async function () {
      const { c, owner, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "cid1");
      await c.connect(auditor).rejectMilestone(1, 0, "Tidak sesuai");
      await expect(c.cancelProject(1, "Bukti tidak memenuhi syarat"))
        .to.changeEtherBalances([owner.address], [E("0.2")]);
    });

    it("pihak lain tidak dapat membatalkan (NotParty)", async function () {
      const { c, auditor, other } = await loadFixture(projectFixture);
      await expect(c.connect(other).cancelProject(1, "x")).to.be.revertedWithCustomError(c, "NotParty");
      await expect(c.connect(auditor).cancelProject(1, "x")).to.be.revertedWithCustomError(c, "NotParty");
    });

    it("ditolak jika alasan kosong (InvalidInput)", async function () {
      const { c } = await loadFixture(projectFixture);
      await expect(c.cancelProject(1, "")).to.be.revertedWithCustomError(c, "InvalidInput");
    });

    it("ditolak untuk proyek yang tidak ada (ProjectNotFound)", async function () {
      const { c } = await loadFixture(projectFixture);
      await expect(c.cancelProject(99, "x")).to.be.revertedWithCustomError(c, "ProjectNotFound");
    });

    it("proyek yang sudah dibatalkan menolak semua aksi (ProjectClosed) dan tidak ada NFT", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.cancelProject(1, "Batal");
      await expect(c.cancelProject(1, "Batal lagi")).to.be.revertedWithCustomError(c, "ProjectClosed");
      await expect(c.connect(vendor).submitEvidence(1, 0, "cid")).to.be.revertedWithCustomError(c, "ProjectClosed");
      await expect(c.connect(auditor).approveMilestone(1, 0)).to.be.revertedWithCustomError(c, "ProjectClosed");
      await expect(c.connect(auditor).rejectMilestone(1, 0, "x")).to.be.revertedWithCustomError(c, "ProjectClosed");
      expect(await c.balanceOf(vendor.address)).to.equal(0);
    });

    it("proyek yang sudah selesai tidak dapat dibatalkan (ProjectClosed)", async function () {
      const { c, vendor, auditor } = await loadFixture(projectFixture);
      await c.connect(vendor).submitEvidence(1, 0, "c1");
      await c.connect(auditor).approveMilestone(1, 0);
      await c.connect(vendor).submitEvidence(1, 1, "c2");
      await c.connect(auditor).approveMilestone(1, 1);
      await expect(c.cancelProject(1, "x")).to.be.revertedWithCustomError(c, "ProjectClosed");
      await expect(c.connect(vendor).cancelProject(1, "x")).to.be.revertedWithCustomError(c, "ProjectClosed");
    });

    it("pembatalan satu proyek tidak mengganggu dana proyek lain", async function () {
      const { c, vendor, other } = await loadFixture(projectFixture);
      await c.createProject("Proyek B", other.address, "cidB", ["T1"], [E("0.4")], { value: E("0.4") });
      const addr = await c.getAddress();
      await c.cancelProject(1, "Batal");
      expect(await ethers.provider.getBalance(addr)).to.equal(E("0.4"));
      expect((await c.getProject(2)).cancelled).to.equal(false);
    });
  });
});
