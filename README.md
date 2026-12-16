# TransparanPro V2

Escrow pengadaan pemerintah dengan pencairan dana bertahap (milestone) berbasis blockchain.
Proyek Akhir (UAS) Mata Kuliah Blockchain, Program Studi Sistem Informasi, Universitas Pancasakti Tegal.

> Mendukung pencairan bertahap per milestone, **penolakan milestone** oleh auditor,
> **pembatalan proyek**, dan **pengembalian dana (refund)** ke pemberi dana.

## Ringkasan

Dana proyek disetor admin ke smart contract (escrow) dan hanya cair ke vendor setelah tiap milestone
dibuktikan dan disetujui auditor. Jika bukti tidak memadai, auditor **menolak** milestone dan vendor
mengunggah bukti baru. Proyek dapat **dibatalkan** dan sisa dana **dikembalikan** ke pemberi dana.
Setelah semua milestone lunas, vendor menerima NFT (ERC-721) sebagai sertifikat penyelesaian proyek.

| Peran | Hak |
|---|---|
| Admin (owner) | Membuat proyek dan menyetor dana penuh, mendaftarkan auditor, membatalkan proyek (refund) |
| Vendor | Mengunggah bukti progres (CID IPFS), mengunggah ulang bukti jika ditolak, mundur dari proyek |
| Auditor | Menyetujui milestone (dana cair) atau menolaknya dengan alasan |

## Yang Baru di V2

| Fitur | Fungsi | Aturan |
|---|---|---|
| Penolakan milestone | `rejectMilestone(id, index, reason)` | Hanya auditor; milestone harus berstatus `Submitted`; alasan wajib; dana tidak bergerak; status menjadi `Rejected` |
| Unggah ulang bukti | `submitEvidence` | Boleh untuk status `Pending` atau `Rejected`; ditolak (`AlreadySubmitted`) jika bukti masih menunggu verifikasi |
| Pembatalan proyek + refund | `cancelProject(id, reason)` | Admin atau vendor; sisa dana (`total - paid`) dikirim ke pemberi dana (`funder`); dana yang sudah cair tetap milik vendor |
| Perlindungan vendor | `PendingReview` | Admin tidak dapat membatalkan saat ada bukti menunggu verifikasi; vendor boleh mundur kapan saja |
| Status proyek tertutup | `ProjectClosed` | Proyek selesai atau dibatalkan menolak semua aksi lanjutan |
| Riwayat penolakan | `rejectReason`, `rejectCount` | Tersimpan on-chain per milestone |

Event baru: `MilestoneRejected`, `ProjectCancelled`. Custom error baru: `NotParty`, `ProjectClosed`,
`AlreadySubmitted`, `PendingReview`.

## Arsitektur

UI (HTML/CSS/JS) <-> Ethers.js v6 <-> MetaMask <-> Smart Contract (Solidity, Sepolia) <-> IPFS (Pinata)

## Struktur Repository

```
transparanpro-v2/
├── index.html                      antarmuka web
├── app.js                          integrasi Ethers.js, MetaMask, dan Pinata
├── contracts/
│   ├── TransparanProV2.sol         smart contract utama (di-deploy ke Sepolia)
│   └── test/
│       ├── VulnerableEscrow.sol    versi SENGAJA rentan, hanya untuk demo serangan
│       ├── ReentrancyAttacker.sol  penyerang untuk approveMilestone
│       └── RefundAttacker.sol      penyerang untuk refund (cancelProject)
├── test/
│   ├── TransparanProV2.test.js     44 unit test fungsi kontrak
│   └── Reentrancy.test.js          5 test demo serangan reentrancy
├── hardhat.config.js
├── package.json
└── README.md
```

Smart contract: Solidity ^0.8.20, OpenZeppelin v5 (`ERC721URIStorage`, `Ownable`, `ReentrancyGuard`).

## Deployment

- Jaringan: Ethereum Sepolia Testnet
- Alamat kontrak V2: `I0x46A088be63c70BB82401785E02225422B2EA96F6` 
- Etherscan (terverifikasi): `https://sepolia.etherscan.io/address/0x46A088be63c70BB82401785E02225422B2EA96F6#code`

Setelah deploy, tempel alamat kontrak ke konstanta `CONTRACT_ADDRESS` di `app.js`.
Alamat V1 tidak dapat dipakai karena ABI-nya berbeda.

## Fitur Keamanan

- Pola Checks-Effects-Interactions pada `approveMilestone` dan `cancelProject`, ditambah `ReentrancyGuard` (`nonReentrant`)
- Hak akses lewat modifier `onlyOwner`, `onlyAuditor`, `onlyVendor`, serta pemeriksaan pihak pada `cancelProject`
- Custom error: `NotAuditor`, `NotVendor`, `NotParty`, `WrongOrder`, `NotSubmitted`, `AlreadySubmitted`, `PendingReview`, `ProjectClosed`, `WrongFunding`, `InvalidInput`, `ProjectNotFound`, `TransferFailed`
- Milestone harus berurutan; dana yang disetor harus sama dengan total milestone
- Refund dihitung dari `total - paid` sehingga tidak dapat menguras dana proyek lain
- Aritmetika Solidity 0.8 (pemeriksaan overflow bawaan)

## Menjalankan Aplikasi (Frontend)

1. Pasang ekstensi MetaMask dan pindah ke jaringan Sepolia. Minta Sepolia ETH dari faucet.
2. Jalankan frontend lewat server lokal, misalnya `npx serve .` atau Live Server di VS Code.
   Jangan buka `index.html` langsung (`file://`).
3. Klik **Hubungkan MetaMask**.
4. Untuk mengunggah berkas ke IPFS, buat API Key di pinata.cloud dan tempel **JWT** di kolom Pinata JWT.
   JWT hanya disimpan di browser dan tidak ada di kode sumber.

## Menjalankan Unit Test (Hardhat)

Kebutuhan: Node.js 20 LTS dan koneksi internet (pemasangan awal dan unduhan compiler).

```bash
npm install
npx hardhat test
```

Pengujian berjalan di jaringan lokal Hardhat (bukan Sepolia), tanpa MetaMask maupun ETH.

Hasil yang diharapkan: **49 passing**.

| Kelompok | Jumlah | Isi |
|---|---|---|
| Deployment dan access control | 3 | owner, nama/simbol token, `setAuditor` |
| `createProject` | 5 | data tersimpan, `WrongFunding`, `InvalidInput`, non-owner, overflow (Panic 0x11) |
| `submitEvidence` | 5 | bukti tercatat, `NotVendor`, `WrongOrder`, CID kosong, `ProjectNotFound` |
| `approveMilestone` | 6 | `NotAuditor`, `NotSubmitted`, `WrongOrder`, dana cair, event, tidak dibayar dua kali |
| Penyelesaian proyek dan NFT | 1 | NFT ERC-721 dicetak ke vendor saat milestone terakhir |
| View function | 1 | `ProjectNotFound` |
| **`rejectMilestone` (baru)** | 10 | penolakan, dana tidak bergerak, akses, alasan kosong, urutan, unggah ulang lalu dibayar, `rejectCount`, `AlreadySubmitted` |
| **`cancelProject` (baru)** | 13 | refund penuh dan parsial, vendor mundur, `PendingReview`, `NotParty`, `ProjectClosed`, tanpa NFT, dana proyek lain aman |
| Demo reentrancy | 3 | serangan pada `approveMilestone` (lihat bagian berikut) |
| **Reentrancy refund (baru)** | 2 | serangan pada `cancelProject` |

## Demo Serangan Reentrancy

`contracts/test/VulnerableEscrow.sol` adalah versi sengaja rentan (dana dikirim sebelum status
diperbarui), dan `ReentrancyAttacker.sol` memanggil ulang `approveMilestone` hingga 5 kali.

| Target | Hasil |
|---|---|
| `VulnerableEscrow` | Penyerang menerima 0,6 ETH, escrow habis (serangan berhasil) |
| `TransparanProV2` (approve) | Penyerang hanya menerima 0,1 ETH, re-entry ditolak, escrow tersisa 0,5 ETH |
| `TransparanProV2` (approve, re-entry tidak ditangkap) | Revert `TransferFailed`, tidak ada dana keluar |
| `TransparanProV2` (refund) | Penyerang hanya menerima refund 0,2 ETH satu kali, dana proyek lain (0,4 ETH) aman |
| `TransparanProV2` (refund, re-entry tidak ditangkap) | Revert `TransferFailed`, proyek tetap tidak berstatus batal |

> **Peringatan:** `VulnerableEscrow` hanya untuk pembelajaran. Jangan di-deploy ke jaringan mana pun.

## Pengujian Manual Alur DApp (Sepolia)

Alur normal:
1. Admin mendaftarkan auditor (`setAuditor`).
2. Admin membuat proyek dan menyetor dana (`createProject`).
3. Vendor mengunggah bukti milestone (`submitEvidence`).
4. Auditor menyetujui dan mencairkan dana (`approveMilestone`).
5. Setelah milestone terakhir cair, NFT sertifikat diterbitkan ke vendor.

Alur penolakan (baru):
1. Vendor mengunggah bukti, auditor menekan **Tolak** dengan alasan (`rejectMilestone`).
2. Status milestone menjadi "Ditolak", dana tidak bergerak, alasan tampil di UI.
3. Vendor mengunggah bukti baru, auditor menyetujui, dana cair.

Alur pembatalan dan refund (baru):
1. Admin menekan **Batalkan proyek & refund** dengan alasan (`cancelProject`).
2. Sisa dana kembali ke dompet admin; milestone yang sudah cair tetap milik vendor.
3. Proyek berstatus "Dibatalkan" dan menolak aksi lanjutan. Vendor juga dapat memakai tombol **Mundur dari proyek**.

Kasus gagal yang diuji manual: non-owner memanggil `setAuditor` (`OwnableUnauthorizedAccount`), non-auditor
memanggil `approveMilestone` atau `rejectMilestone` (`NotAuditor`), bukti milestone dilompati (`WrongOrder`),
setoran tidak sama dengan total milestone (`WrongFunding`), admin membatalkan saat bukti menunggu verifikasi
(`PendingReview`), dan pihak lain membatalkan proyek (`NotParty`).

## Keterbatasan

- Berjalan di testnet dan belum diaudit secara profesional.
- Penolakan dan persetujuan milestone bergantung pada satu atau beberapa auditor tepercaya; belum ada mekanisme
  banding, batas jumlah penolakan, atau batas waktu (timeout) jika auditor tidak merespons.
- Pembatalan oleh admin diblokir selama bukti menunggu verifikasi, sehingga auditor yang tidak aktif dapat menahan pembatalan (vendor tetap dapat mundur).
- Refund selalu ke alamat penyetor dana awal; belum ada pembagian kompensasi untuk pekerjaan yang belum dibayar.
- Pengujian otomatis berjalan di jaringan lokal; cakupan kode (coverage) belum diukur.
- Token Pinata dimasukkan lewat browser sehingga hanya layak untuk demonstrasi.

## Pengembang

Nama: Eka Stya Ningsih
NPM: 6724600003
Program Studi Sistem Informasi, Universitas Pancasakti Tegal
