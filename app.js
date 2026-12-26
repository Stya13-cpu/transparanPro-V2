// ===== Konfigurasi =====
const CONTRACT_ADDRESS = "0x46A088be63c70BB82401785E02225422B2EA96F6";
const SEPOLIA_CHAIN_ID = 11155111n;
const GATEWAY = "https://coral-rapid-dove-279.mypinata.cloud/ipfs/";
const ABI = [
  "function owner() view returns (address)",
  "function auditors(address) view returns (bool)",
  "function projectCount() view returns (uint256)",
  "function getProject(uint256 id) view returns (tuple(uint256 id,string name,address vendor,string contractCID,uint256 total,uint256 paid,uint256 doneCount,uint256 milestoneCount,bool completed,address funder,bool cancelled,uint256 refunded))",
  "function getMilestones(uint256 id) view returns (tuple(string title,uint256 amount,string evidenceCID,uint8 status,string rejectReason,uint256 rejectCount)[])",
  "function setAuditor(address account,bool active)",
  "function createProject(string name,address vendor,string contractCID,string[] titles,uint256[] amounts) payable",
  "function submitEvidence(uint256 id,uint256 index,string cid)",
  "function approveMilestone(uint256 id,uint256 index)",
  "function rejectMilestone(uint256 id,uint256 index,string reason)",
  "function cancelProject(uint256 id,string reason)",
  "event ProjectCreated(uint256 indexed id,address indexed vendor,uint256 total)",
  "event EvidenceSubmitted(uint256 indexed id,uint256 index,string cid)",
  "event MilestonePaid(uint256 indexed id,uint256 index,uint256 amount)",
  "event MilestoneRejected(uint256 indexed id,uint256 index,string reason)",
  "event ProjectCancelled(uint256 indexed id,address indexed by,uint256 refund,string reason)",
  "event ProjectCompleted(uint256 indexed id,uint256 tokenId)",
  "error NotAuditor()", "error NotVendor()", "error NotParty()", "error ProjectNotFound()", "error ProjectClosed()",
  "error InvalidInput()", "error WrongFunding(uint256 expected,uint256 sent)", "error WrongOrder(uint256 expectedIndex)",
  "error NotSubmitted()", "error AlreadySubmitted()", "error PendingReview()", "error TransferFailed()",
  "error OwnableUnauthorizedAccount(address account)"
];
const STATUS = ["Pending", "Submitted", "Paid", "Rejected"];
const STATUS_ID = ["Belum dikerjakan", "Menunggu verifikasi", "Sudah dicairkan", "Ditolak, perlu bukti baru"];

let provider, signer, contract, me = "", isOwner = false, isAuditor = false;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);

function toast(msg, ms = 5000) {
  const t = $("toast"); t.textContent = msg; t.style.display = "block";
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.style.display = "none"), ms);
}

// ===== Autentikasi: koneksi MetaMask =====
async function connectWallet() {
  if (window.ethereum == null) return toast("MetaMask tidak terdeteksi. Pasang ekstensi MetaMask dulu.");
  if (/^0x0+$/.test(CONTRACT_ADDRESS)) return toast("Alamat kontrak V2 belum diisi di app.js. Deploy kontrak lalu tempel alamatnya.", 8000);
  try {
    provider = new ethers.BrowserProvider(window.ethereum);
    await provider.send("eth_requestAccounts", []);
    const net = await provider.getNetwork();
    if (net.chainId !== SEPOLIA_CHAIN_ID) {
      $("walletStatus").textContent = "Jaringan salah";
      try {
        await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
        provider = new ethers.BrowserProvider(window.ethereum);
      } catch { return toast("Pindahkan MetaMask ke jaringan Sepolia Testnet."); }
    }
    signer = await provider.getSigner();
    me = await signer.getAddress();
    contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, signer);
    isOwner = (await contract.owner()).toLowerCase() === me.toLowerCase();
    isAuditor = await contract.auditors(me);

    $("walletStatus").textContent = "Sepolia · " + short(me);
    const role = $("roleChip"); role.classList.remove("hide");
    role.textContent = isOwner ? "Peran: Admin" : isAuditor ? "Peran: Auditor" : "Peran: Publik / Vendor";
    $("adminPanel").classList.toggle("hide", !isOwner);
    setupEvents();
    await readData();
  } catch (e) { handleError(e); }
}

// ===== Read: baca data dari blockchain (gratis gas) =====
async function readData() {
  if (!contract) return toast("Hubungkan wallet terlebih dahulu.");
  try {
    const n = Number(await contract.projectCount());
    const list = [];
    for (let i = 1; i <= n; i++) list.push([await contract.getProject(i), await contract.getMilestones(i)]);
    let locked = 0n, paid = 0n, refunded = 0n;
    list.forEach(([p]) => {
      paid += p.paid; refunded += p.refunded;
      if (!p.cancelled) locked += p.total - p.paid; // proyek batal: dana sudah kembali
    });
    $("stCount").textContent = n;
    $("stLocked").textContent = ethers.formatEther(locked) + " ETH";
    $("stPaid").textContent = ethers.formatEther(paid) + " ETH";
    $("stRefund").textContent = ethers.formatEther(refunded) + " ETH";
    render(list.reverse());
  } catch (e) { handleError(e); }
}

function render(list) {
  const box = $("projects");
  if (!list.length) { box.innerHTML = '<div class="panel empty">Belum ada proyek. Admin dapat membuat proyek pertama.</div>'; return; }
  box.innerHTML = list.map(([p, ms]) => {
    const isVendor = p.vendor.toLowerCase() === me.toLowerCase();
    const closed = p.completed || p.cancelled;
    const rows = ms.map((m, i) => {
      const s = STATUS[Number(m.status)];
      const current = i === Number(p.doneCount) && !closed;
      let act = "";
      if ((s === "Pending" || s === "Rejected") && isVendor && current)
        act = `<input type="file" id="ev-${p.id}-${i}" style="width:200px"><button data-ev="${p.id}:${i}">${s === "Rejected" ? "Unggah bukti baru" : "Unggah bukti"}</button>`;
      if (s === "Submitted" && isAuditor && current)
        act = `<input type="text" id="rj-${p.id}-${i}" placeholder="Alasan penolakan (wajib jika menolak)" maxlength="200">
               <button class="go" data-ap="${p.id}:${i}">Setujui &amp; cairkan</button>
               <button class="bad" data-rj="${p.id}:${i}">Tolak</button>`;
      const link = m.evidenceCID ? ` · <a href="${GATEWAY}${esc(m.evidenceCID)}" target="_blank" rel="noopener">bukti</a>` : "";
      const rc = Number(m.rejectCount);
      const why = rc > 0 && s !== "Paid"
        ? `<div class="reason">Ditolak ${rc}× · alasan terakhir: ${esc(m.rejectReason)}</div>` : "";
      return `<div class="ms"><div><b>${esc(m.title)}</b> · ${ethers.formatEther(m.amount)} ETH${link}</div>
        <div><span class="badge ${s}">${STATUS_ID[Number(m.status)]}</span></div>
        ${why}${act ? `<div class="row-act">${act}</div>` : ""}</div>`;
    }).join("");
    const bar = ms.map((m) => `<div class="seg ${p.cancelled && Number(m.status) !== 2 ? "Cancelled" : STATUS[Number(m.status)]}"></div>`).join("");
    const state = p.cancelled ? ["Cancelled", "Dibatalkan · dana dikembalikan"]
      : p.completed ? ["Paid", "Selesai · NFT diterbitkan"] : ["Submitted", "Berjalan"];
    // Admin & vendor boleh membatalkan proyek yang masih berjalan (kontrak yang menegakkan aturan detailnya)
    const cancelBox = (!closed && (isOwner || isVendor))
      ? `<div class="row-act" style="margin-top:10px"><input type="text" id="cx-${p.id}" placeholder="Alasan pembatalan" maxlength="200">
         <button class="bad" data-cx="${p.id}">${isVendor && !isOwner ? "Mundur dari proyek" : "Batalkan proyek &amp; refund"}</button></div>` : "";
    const refundNote = p.cancelled
      ? `<div style="font-size:13px;color:var(--mute)">Refund ${ethers.formatEther(p.refunded)} ETH dikembalikan ke ${esc(short(p.funder))}</div>` : "";
    return `<div class="panel">
      <div class="proj-head"><h3>#${p.id} · ${esc(p.name)}</h3>
        <span class="badge ${state[0]}">${state[1]}</span></div>
      <div class="addr">Vendor: ${esc(p.vendor)} · <a href="${GATEWAY}${esc(p.contractCID)}" target="_blank" rel="noopener">dokumen kontrak</a></div>
      <div class="ledger" aria-label="Progres milestone">${bar}</div>
      <div style="font-size:13px;color:var(--mute)">${ethers.formatEther(p.paid)} dari ${ethers.formatEther(p.total)} ETH cair</div>
      ${refundNote}${rows}${cancelBox}</div>`;
  }).join("");
}

// ===== Storage: unggah ke IPFS lewat Pinata =====
async function uploadToPinata(file) {
  const jwt = $("jwt").value.trim();
  if (!jwt) throw new Error("Isi Pinata JWT dulu.");
  if (!file) throw new Error("Pilih berkas dulu.");
  localStorage.setItem("pinataJwt", jwt);
  const fd = new FormData(); fd.append("file", file);
  const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", { method: "POST", headers: { Authorization: "Bearer " + jwt }, body: fd });
  if (!res.ok) throw new Error("Upload IPFS gagal (" + res.status + "). Cek JWT Pinata.");
  return (await res.json()).IpfsHash; // CID
}

// ===== Write: transaksi yang butuh tanda tangan MetaMask & gas =====
async function sendTx(label, fn) {
  try {
    toast("⏳ " + label + ": konfirmasi di MetaMask…");
    const tx = await fn();
    toast("📤 Terkirim (" + short(tx.hash) + "). Menunggu blok…", 30000);
    const rc = await tx.wait();
    toast("✅ " + label + " berhasil di blok #" + rc.blockNumber);
    await readData();
  } catch (e) { handleError(e); }
}

async function createProject() {
  if (!contract) return toast("Hubungkan wallet terlebih dahulu.");
  try {
    const name = $("pName").value.trim(), vendor = $("pVendor").value.trim();
    const lines = $("pMs").value.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!name || !ethers.isAddress(vendor) || !lines.length) return toast("Lengkapi nama, alamat vendor yang valid, dan milestone.");
    const titles = [], amounts = [];
    lines.forEach((l) => { const [t, a] = l.split("|"); titles.push(t.trim()); amounts.push(ethers.parseEther((a || "").trim())); });
    const total = amounts.reduce((x, y) => x + y, 0n);
    toast("⏳ Mengunggah dokumen kontrak ke IPFS…");
    const cid = await uploadToPinata($("pFile").files[0]);
    await sendTx("Buat proyek", () => contract.createProject(name, vendor, cid, titles, amounts, { value: total }));
  } catch (e) { handleError(e); }
}

async function submitEvidence(id, idx) {
  try {
    toast("⏳ Mengunggah bukti ke IPFS…");
    const cid = await uploadToPinata($(`ev-${id}-${idx}`).files[0]);
    await sendTx("Unggah bukti", () => contract.submitEvidence(id, idx, cid));
  } catch (e) { handleError(e); }
}

const approve = (id, idx) => sendTx("Cairkan dana", () => contract.approveMilestone(id, idx));
function reject(id, idx) {
  const reason = ($(`rj-${id}-${idx}`)?.value || "").trim();
  if (!reason) return toast("Isi alasan penolakan terlebih dahulu.");
  sendTx("Tolak milestone", () => contract.rejectMilestone(id, idx, reason));
}
function cancelProject(id) {
  const reason = ($(`cx-${id}`)?.value || "").trim();
  if (!reason) return toast("Isi alasan pembatalan terlebih dahulu.");
  if (!confirm("Proyek akan dibatalkan dan sisa dana dikembalikan ke pemberi dana. Lanjutkan?")) return;
  sendTx("Batalkan proyek", () => contract.cancelProject(id, reason));
}
const addAuditor = () => {
  const a = $("aAddr").value.trim();
  if (!ethers.isAddress(a)) return toast("Alamat auditor tidak valid.");
  sendTx("Tambah auditor", () => contract.setAuditor(a, true));
};

// ===== Event listener on-chain =====
function feed(text) {
  const ul = $("feed"); if (ul.firstChild && ul.firstChild.style) ul.innerHTML = "";
  const li = document.createElement("li"); li.textContent = new Date().toLocaleTimeString("id-ID") + " · " + text;
  ul.prepend(li);
}
function setupEvents() {
  contract.removeAllListeners();
  contract.on("ProjectCreated", (id, v, t) => { feed(`Proyek #${id} dibuat (${ethers.formatEther(t)} ETH)`); readData(); });
   contract.on("EvidenceSubmitted", (id, i) => { feed(`Bukti milestone ${Number(i) + 1} proyek #${id} diunggah`); readData(); });
  contract.on("MilestonePaid", (id, i, a) => { feed(`Milestone ${Number(i) + 1} proyek #${id} cair: ${ethers.formatEther(a)} ETH`); readData(); });
  contract.on("MilestoneRejected", (id, i, r) => { feed(`Milestone ${Number(i) + 1} proyek #${id} ditolak: ${r}`); readData(); });
  contract.on("ProjectCancelled", (id, by, rf, r) => { feed(`Proyek #${id} dibatalkan, refund ${ethers.formatEther(rf)} ETH (${r})`); readData(); });
  contract.on("ProjectCompleted", (id, t) => feed(`Proyek #${id} selesai, NFT sertifikat #${t} diterbitkan`));
}

// ===== Penanganan error (custom error Solidity ikut diterjemahkan) =====
function handleError(e) {
  console.error(e);
  const data = [e.data, e.info?.error?.data?.data, e.info?.error?.data, e.error?.data?.data].find((d) => typeof d === "string" && d.startsWith("0x"));
  const name = e.revert?.name || (data && contract?.interface.parseError(data)?.name) || "";
  const map = {
    NotAuditor: "Hanya auditor yang boleh menyetujui atau menolak milestone.",
    NotVendor: "Hanya vendor proyek ini yang boleh mengunggah bukti.",
    NotParty: "Hanya admin atau vendor proyek ini yang boleh membatalkan.",
    ProjectClosed: "Proyek sudah selesai atau dibatalkan.",
    AlreadySubmitted: "Bukti masih menunggu verifikasi auditor.",
    PendingReview: "Admin tidak dapat membatalkan saat ada bukti menunggu verifikasi. Auditor harus menyetujui atau menolaknya dulu.",
    InvalidInput: "Input tidak valid (alasan/CID tidak boleh kosong).",
    WrongOrder: "Milestone harus dikerjakan berurutan.",
    NotSubmitted: "Bukti belum diunggah vendor.",
    WrongFunding: "Dana yang disetor harus sama dengan total milestone.",
    OwnableUnauthorizedAccount: "Hanya admin yang boleh melakukan ini."
  };
  if (e.code === "ACTION_REJECTED" || e.code === 4001) return toast("❌ Transaksi dibatalkan di MetaMask.");
  if (e.code === "INSUFFICIENT_FUNDS") return toast("⚠️ Saldo Sepolia ETH tidak cukup untuk dana + gas.");
  toast("⚠️ " + (map[name] || e.reason || e.shortMessage || e.message), 7000);
}

$("btnConnect").addEventListener("click", connectWallet);
$("btnRead").addEventListener("click", readData);
$("btnCreate").addEventListener("click", createProject);
$("btnAuditor").addEventListener("click", addAuditor);
$("projects").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.ev) submitEvidence(...b.dataset.ev.split(":").map(Number));
  if (b.dataset.ap) approve(...b.dataset.ap.split(":").map(Number));
  if (b.dataset.rj) reject(...b.dataset.rj.split(":").map(Number));
  if (b.dataset.cx) cancelProject(Number(b.dataset.cx));
});
$("jwt").value = localStorage.getItem("pinataJwt") || "";


// Muat ulang halaman saat akun atau jaringan MetaMask diganti
window.ethereum?.on("accountsChanged", () => location.reload());
window.ethereum?.on("chainChanged", () => location.reload());

