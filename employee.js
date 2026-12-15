/**
 * KOBOI ESS PORTAL - LOGIC (Hardened & Synced with Admin Payroll Engine)
 * Handles personal employee actions: Payslips, Leave Requests, and Performance.
 */

// 1. CONFIGURATION
const SB_URL = "https://ulmwpmzcaiuyubgehptt.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVsbXdwbXpjYWl1eXViZ2VocHR0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE4MzI2MjUsImV4cCI6MjA4NzQwODYyNX0._Y2MkIiRDM52CVMsZEp-lSRBQ93ZYGkwkFbmxfZ5tFo";

const EMP_TOKEN_KEY = "hris_employee_token";
const EMP_USER_KEY = "hris_user";

function getEmployeeToken() {
  return localStorage.getItem(EMP_TOKEN_KEY) || null;
}

const supabaseClient = supabase.createClient(SB_URL, SB_KEY, {
  accessToken: async () => getEmployeeToken(),
});

let CURRENT_USER = null;
let MY_LOGS = [];
let MY_HOLIDAYS = [];
let MY_PKWT = null;
let empSigHasStroke = false;
let empSigInitialized = false;

const STANDAR_MASUK = 9;

// --- SECURITY & FORMAT HELPERS ---
function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeJwtPayload(token) {
  const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), "=");
  return JSON.parse(atob(padded));
}

function toLocalISO(date) {
  const pad = (num) => (num < 10 ? "0" : "") + num;
  return (
    date.getFullYear() +
    "-" + pad(date.getMonth() + 1) +
    "-" + pad(date.getDate()) +
    "T" + pad(date.getHours()) +
    ":" + pad(date.getMinutes()) +
    ":" + pad(date.getSeconds())
  );
}

function getWIBThreshold(dateObj, targetHour) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(dateObj);
  const d = parts.find((p) => p.type === "day").value;
  const m = parts.find((p) => p.type === "month").value;
  const y = parts.find((p) => p.type === "year").value;
  return new Date(`${y}-${m}-${d}T${String(targetHour).padStart(2, "0")}:00:00+07:00`);
}

function isMasukStatus(status) {
  const s = (status || "").toUpperCase();
  return s.startsWith("MASUK") || s.startsWith("BERANGKAT") || s.startsWith("DINAS LUAR");
}

function isHolidayDate(dateStr) {
  return Array.isArray(MY_HOLIDAYS) && MY_HOLIDAYS.some((h) => h.tgl === dateStr);
}

function hitungHariKerjaEfektif(startStr, endStr) {
  if (!startStr || !endStr) return 22;
  const start = new Date(startStr + "T00:00:00");
  const end = new Date(endStr + "T23:59:59");
  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    const curStr = toLocalISO(cur).split("T")[0];
    if (cur.getDay() !== 0 && !isHolidayDate(curStr)) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

function isGajiMingguan(k) {
  if (!k) return false;
  const dept = (k.dept || "").toUpperCase();
  const jabatan = (k.jabatan || "").toUpperCase();
  const gaji = parseFloat(k.gaji) || 0;
  if (dept.includes("OFFICE") || dept.includes("FINANCE") || jabatan.includes("ADMIN") || dept.includes("ADMIN")) {
    return false;
  }
  if (
    dept.includes("OPERASIONAL") ||
    dept.includes("OPS") ||
    dept.includes("GUDANG") ||
    jabatan.includes("DRIVER") ||
    jabatan.includes("HELPER") ||
    jabatan.includes("SUPIR") ||
    jabatan.includes("KURIR") ||
    jabatan.includes("GUDANG") ||
    (gaji > 0 && gaji < 2000000)
  ) {
    return true;
  }
  return false;
}

function getTarifLemburKaryawan(k) {
  if (!k) return 10000;
  if (k.tarif_lembur && parseFloat(k.tarif_lembur) > 0) {
    return Math.round(parseFloat(k.tarif_lembur));
  }
  const isAdminRole =
    (k.jabatan || "").toUpperCase().includes("ADMIN") ||
    (k.dept || "").toUpperCase().includes("ADMIN");
  if (isAdminRole) return 10000;
  const gapok = parseFloat(k.gaji) || 0;
  if (gapok > 0) return Math.max(Math.round(gapok / 173), 10000);
  return 20000;
}

function getCompanyBranding(perusahaan) {
  const name = (perusahaan || "PT. Kola Borasi Indonesia").trim();
  const lower = name.toLowerCase();
  if (lower.includes("fortune") || lower.includes("frz")) {
    return { key: "frz", shortName: "FRZ", name: "PT. FORTUNE REEF ZONA", subtitle: "Human Resource Information System", logo: "logofrz-icon.png", lightBg: true, manifest: "manifest-frz.json", nikHint: "FRZ-XXXXXX" };
  }
  if (lower.includes("mitra") || lower === "mb") {
    return { key: "mb", shortName: "MITRA BELANJA", name: "MITRA BELANJA", subtitle: "Human Resource Information System", logo: "logomitrabelanja-icon.png", lightBg: true, manifest: "manifest-mb.json", nikHint: "MB-XXXXXX" };
  }
  const displayName = (lower === "kbi" || lower === "koboi") ? "PT. KOLA BORASI INDONESIA" : name.toUpperCase();
  return { key: "kbi", shortName: "KOBOI", name: displayName, subtitle: "Human Resource Information System", logo: "logokoboi.png", lightBg: false, manifest: "manifest.json", nikHint: "KBI-XXXXXX" };
}

function getLockedPortalBrand() {
  const params = new URLSearchParams(window.location.search);
  const ptParam = (params.get("pt") || "").trim().toLowerCase();
  if (ptParam === "kbi" || ptParam === "frz" || ptParam === "mb") return ptParam;
  return null;
}

function applyPortalBrand(brandInput) {
  const b = getCompanyBranding(brandInput);
  const styleLogo = (el) => {
    if (!el) return;
    el.src = b.logo;
    el.alt = b.shortName;
    if (b.lightBg) {
      el.style.background = "#ffffff";
      el.style.padding = "4px";
      el.style.borderRadius = "10px";
    } else {
      el.style.background = "";
      el.style.padding = "";
      el.style.borderRadius = "";
    }
  };
  styleLogo(document.getElementById("loginBrandLogo"));
  styleLogo(document.getElementById("sidebarBrandLogo"));

  const loginTitle = document.getElementById("loginBrandTitle");
  if (loginTitle) loginTitle.innerText = `${b.shortName} PORTAL`;
  const sideTitle = document.getElementById("sidebarBrandTitle");
  if (sideTitle) sideTitle.innerText = b.shortName;

  const nikInput = document.getElementById("loginNik");
  if (nikInput) nikInput.placeholder = b.nikHint;

  document.title = `${b.shortName} - Employee Self Service`;
  const favicon = document.querySelector('link[rel="icon"]');
  if (favicon) favicon.href = b.logo;
  const appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
  if (appleIcon) appleIcon.href = b.logo;
  const manifestLink = document.querySelector('link[rel="manifest"]');
  if (manifestLink && b.manifest) manifestLink.href = b.manifest;

  const targetPt = getLockedPortalBrand() || b.key;
  document.querySelectorAll(".back-to-absensi-link").forEach((a) => {
    a.href = `/${targetPt}`;
  });
}

function previewBrandFromNik(nikVal) {
  // Jika dibuka lewat link khusus perusahaan (?pt=mb|frz|kbi), kunci logo tetap sesuai perusahaan tersebut
  if (getLockedPortalBrand()) return;
  const v = (nikVal || "").trim().toUpperCase();
  if (v.startsWith("FRZ")) applyPortalBrand("PT. Fortune Reef Zona");
  else if (v.startsWith("MB")) applyPortalBrand("Mitra Belanja");
  else if (v.startsWith("KBI")) applyPortalBrand("PT. Kola Borasi Indonesia");
}

// --- AUTHENTICATION ---
async function loginEmployee() {
  const nik = document.getElementById("loginNik").value.trim().toUpperCase();
  const pin = document.getElementById("loginPin").value.trim();
  const errEl = document.getElementById("loginError");
  if (errEl) errEl.innerText = "";

  if (!nik || !pin) {
    if (errEl) errEl.innerText = "Harap isi NIK dan PIN!";
    return;
  }

  showLoading(true);
  try {
    const res = await fetch(`${SB_URL}/functions/v1/login-employee`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nik, pin }),
    });
    const result = await res.json();
    if (!res.ok || result.error) throw new Error(result.error || "NIK atau PIN salah!");

    localStorage.setItem(EMP_TOKEN_KEY, result.token);

    const { data, error } = await supabaseClient
      .from("karyawan")
      .select("*")
      .eq("id", result.user.id)
      .single();
    if (error || !data) throw new Error("Gagal memuat profil karyawan.");

    const lockedPt = getLockedPortalBrand();
    const empBrand = getCompanyBranding(data.perusahaan);
    if (lockedPt && empBrand.key !== lockedPt) {
      throw new Error(`NIK ini terdaftar di ${empBrand.name}. Silakan masuk melalui portal /${empBrand.key}.`);
    }

    CURRENT_USER = data;
    localStorage.setItem(EMP_USER_KEY, JSON.stringify(data));
    document.getElementById("loginOverlay").style.display = "none";
    document.getElementById("portalContainer").style.display = "flex";

    initPortal();
  } catch (err) {
    if (errEl) errEl.innerText = err.message;
    localStorage.removeItem(EMP_TOKEN_KEY);
    localStorage.removeItem(EMP_USER_KEY);
  } finally {
    showLoading(false);
  }
}

function logout() {
  localStorage.removeItem(EMP_TOKEN_KEY);
  localStorage.removeItem(EMP_USER_KEY);
  window.location.reload();
}

function tryResumeSession() {
  // Migrasi aman dari key lama hanya jika token lama benar-benar milik karyawan (jangan hapus token admin!)
  let token = localStorage.getItem(EMP_TOKEN_KEY);
  if (!token) {
    const legacy = localStorage.getItem("hris_token");
    if (legacy) {
      try {
        const legacyClaims = decodeJwtPayload(legacy);
        if (legacyClaims.app_role === "user" && legacyClaims.exp * 1000 > Date.now()) {
          localStorage.setItem(EMP_TOKEN_KEY, legacy);
          token = legacy;
        }
      } catch (_) {}
    }
  }

  const cachedUser = localStorage.getItem(EMP_USER_KEY);
  if (!token || !cachedUser) return;

  try {
    const claims = decodeJwtPayload(token);
    if (!claims.exp || claims.exp * 1000 < Date.now() || claims.app_role !== "user") {
      localStorage.removeItem(EMP_TOKEN_KEY);
      localStorage.removeItem(EMP_USER_KEY);
      return;
    }
    const parsedUser = JSON.parse(cachedUser);
    const lockedPt = getLockedPortalBrand();
    if (lockedPt && getCompanyBranding(parsedUser.perusahaan).key !== lockedPt) {
      // Sesi tersimpan milik perusahaan lain -> tampilkan form login perusahaan yang sedang dibuka
      return;
    }
    CURRENT_USER = parsedUser;
    document.getElementById("loginOverlay").style.display = "none";
    document.getElementById("portalContainer").style.display = "flex";
    initPortal();
  } catch {
    localStorage.removeItem(EMP_TOKEN_KEY);
    localStorage.removeItem(EMP_USER_KEY);
  }
}

function populateSlipYears() {
  const sel = document.getElementById("slipYear");
  if (!sel) return;
  const nowYear = new Date().getFullYear();
  sel.innerHTML = "";
  for (let y = nowYear; y >= nowYear - 2; y--) {
    const opt = document.createElement("option");
    opt.value = String(y);
    opt.textContent = String(y);
    sel.appendChild(opt);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const lockedPt = getLockedPortalBrand();
  applyPortalBrand(lockedPt || "kbi");
  populateSlipYears();
  tryResumeSession();
});

// --- PORTAL INITIALIZATION ---
function isKbiEmployee(emp = CURRENT_USER) {
  return Boolean(emp && getCompanyBranding(emp.perusahaan).key === "kbi");
}

function renderProfileHeader() {
  if (!CURRENT_USER) return;
  applyPortalBrand(CURRENT_USER.perusahaan);
  document.getElementById("welcomeMsg").innerText = `Selamat Datang, ${CURRENT_USER.nama}`;
  document.getElementById("userDept").innerText = `Departemen: ${CURRENT_USER.dept || "-"} | ID: ${CURRENT_USER.nik || "-"}`;
  document.getElementById("statLeave").innerText = CURRENT_USER.sisa_cuti || 0;

  // Menu Dokumen PKWT HANYA muncul untuk karyawan PT. Kola Borasi Indonesia
  const navPkwt = document.getElementById("navLinkPkwt");
  if (navPkwt) {
    navPkwt.style.display = isKbiEmployee(CURRENT_USER) ? "flex" : "none";
  }
}

async function initPortal() {
  renderProfileHeader();
  await syncData();
  renderProfileHeader();
  renderDashboard();
  if (typeof lucide !== "undefined") lucide.createIcons();
}

async function fetchAllMyLogs() {
  const allRows = [];
  const batchSize = 1000;
  let from = 0;
  while (true) {
    // Jangan select kolom 'foto' (base64 puluhan MB); filter dengan karyawan_id sesuai RLS
    const { data, error } = await supabaseClient
      .from("logs")
      .select("id, waktu, status, isLate, keterangan")
      .eq("karyawan_id", CURRENT_USER.id)
      .order("id", { ascending: false })
      .range(from, from + batchSize - 1);

    if (error) {
      console.error("Gagal memuat log karyawan:", error);
      break;
    }
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < batchSize) break;
    from += batchSize;
  }
  return allRows;
}

async function syncData() {
  // 1. Refresh profil terbaru dari DB agar gaji, sisa_cuti, & insentif tidak basi setelah reload
  try {
    const { data: freshProfile, error: profErr } = await supabaseClient
      .from("karyawan")
      .select("*")
      .eq("id", CURRENT_USER.id)
      .single();
    if (!profErr && freshProfile) {
      CURRENT_USER = freshProfile;
      localStorage.setItem(EMP_USER_KEY, JSON.stringify(freshProfile));
    }
  } catch (e) {
    console.warn("Gagal refresh profil karyawan:", e);
  }

  // 2. Ambil daftar hari libur nasional & seluruh log absensi (ringan tanpa foto, terpaginasi)
  const [logsData, holRes] = await Promise.all([
    fetchAllMyLogs(),
    supabaseClient.from("holidays").select("tgl, nama"),
  ]);

  MY_LOGS = logsData || [];
  MY_HOLIDAYS = (!holRes.error && holRes.data) ? holRes.data : [];

  // 3. Ambil dokumen PKWT khusus untuk karyawan PT. Kola Borasi Indonesia
  if (isKbiEmployee(CURRENT_USER)) {
    try {
      const { data: pkwtRow, error: pkwtErr } = await supabaseClient
        .from("pkwt_contracts")
        .select("*")
        .eq("employee_id", CURRENT_USER.id)
        .maybeSingle();
      MY_PKWT = (!pkwtErr && pkwtRow) ? pkwtRow : null;
    } catch (e) {
      console.warn("Gagal memuat data PKWT:", e);
      MY_PKWT = null;
    }
  } else {
    MY_PKWT = null;
  }
}

// --- UI NAVIGATION ---
function switchTab(tabId, evt) {
  if (evt && typeof evt.preventDefault === "function") evt.preventDefault();

  const tabs = document.querySelectorAll(".tab-content");
  tabs.forEach((t) => (t.style.display = "none"));
  const target = document.getElementById(tabId);
  if (target) target.style.display = "block";

  const links = document.querySelectorAll(".nav-link");
  links.forEach((l) => l.classList.remove("active"));
  if (evt?.currentTarget) evt.currentTarget.classList.add("active");

  if (tabId === "tabLeave") renderLeaveHistory();
  if (tabId === "tabPerformance") {
    renderPerformance();
    renderKpiSnapshotCard();
  }
  if (tabId === "tabPkwt") {
    if (!isKbiEmployee(CURRENT_USER)) {
      switchTab("tabDashboard");
      return;
    }
    renderEmployeePkwtTab();
  }
  if (typeof lucide !== "undefined") lucide.createIcons();
}

// --- DASHBOARD ---
function renderDashboard() {
  const body = document.getElementById("attendanceBody");
  if (!body) return;

  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const firstDayStr = toLocalISO(new Date(currentYear, currentMonth, 1)).split("T")[0];
  const lastDayStr = toLocalISO(new Date(currentYear, currentMonth + 1, 0)).split("T")[0];
  const totalHariKerjaBulanIni = hitungHariKerjaEfektif(firstDayStr, lastDayStr);

  // Terapkan buffer shift 4 jam SEBELUM filter bulan
  const monthLogs = MY_LOGS.filter((l) => {
    const shifted = new Date(new Date(l.waktu).getTime() - 4 * 3600000);
    return shifted.getMonth() === currentMonth && shifted.getFullYear() === currentYear;
  });

  const hadirCount = [
    ...new Set(
      monthLogs
        .filter((l) => isMasukStatus(l.status))
        .map((l) => {
          const d = new Date(new Date(l.waktu).getTime() - 4 * 3600000);
          const dStr = toLocalISO(d).split("T")[0];
          return d.getDay() !== 0 && !isHolidayDate(dStr) ? dStr : null;
        })
        .filter((d) => d !== null)
    ),
  ].length;

  const lateCount = monthLogs.filter((l) => isMasukStatus(l.status) && l.isLate).length;

  document.getElementById("statHadir").innerText = hadirCount;
  document.getElementById("statLate").innerText = lateCount;

  // CALCULATE LIVE KPI (clamped 0-100 & menggunakan hari kerja riil bulan ini)
  const liveKpi = calculateLiveKPI(hadirCount, lateCount, totalHariKerjaBulanIni);
  const kpiValEl = document.getElementById("statKpiVal");
  const kpiBadgeEl = document.getElementById("kpiGradeBadge");

  if (kpiValEl) {
    kpiValEl.innerText = liveKpi.score.toFixed(1);
    kpiValEl.style.color = liveKpi.color;
  }
  if (kpiBadgeEl) {
    kpiBadgeEl.innerText = liveKpi.grade;
    kpiBadgeEl.style.color = liveKpi.color;
    kpiBadgeEl.style.background = `${liveKpi.color}22`;
  }

  let html = "";
  MY_LOGS.slice(0, 10).forEach((l) => {
    const tgl = new Date(l.waktu);
    const sUpper = (l.status || "").toUpperCase();
    const isMasuk = isMasukStatus(l.status);
    let badgeClass = "badge-warning";
    if (isMasuk) badgeClass = "badge-success";
    else if (sUpper.includes("ALPHA") || sUpper.includes("TIDAK MASUK")) badgeClass = "badge-danger";

    let ketHtml = "-";
    if (isMasuk) {
      ketHtml = l.isLate
        ? '<span style="color:#ef4444; font-weight:700;">Terlambat</span>'
        : '<span style="color:#10b981; font-weight:600;">Tepat Waktu</span>';
    } else if (l.keterangan) {
      ketHtml = escapeHtml(l.keterangan);
    }

    html += `
      <tr>
        <td>${escapeHtml(tgl.toLocaleDateString("id-ID"))}</td>
        <td>${escapeHtml(tgl.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }))}</td>
        <td><span class="badge ${badgeClass}">${escapeHtml(l.status || "-")}</span></td>
        <td>${ketHtml}</td>
      </tr>
    `;
  });
  body.innerHTML = html || '<tr><td colspan="4" style="text-align:center; color:var(--text-muted);">Belum ada riwayat absensi.</td></tr>';
}

// --- LEAVE MANAGEMENT ---
async function submitLeave() {
  const type = document.getElementById("leaveType").value;
  const start = document.getElementById("leaveStart").value;
  const end = document.getElementById("leaveEnd").value;
  const reason = (document.getElementById("leaveReason").value || "").trim();
  const fileInput = document.getElementById("leaveAttachment");
  const file = fileInput?.files?.[0];

  if (!start || !end || !reason) return alert("Harap isi semua data pengajuan (tanggal & alasan)!");
  if (end < start) return alert("Tanggal selesai tidak boleh lebih awal dari tanggal mulai!");

  const typeUpper = (type || "").toUpperCase();
  if (typeUpper.includes("TAHUNAN") || typeUpper === "CUTI") {
    const reqDays = Math.max(1, hitungHariKerjaEfektif(start, end));
    const saldo = Number(CURRENT_USER?.sisa_cuti || 0);
    if (reqDays > saldo) {
      return alert(`Sisa cuti tahunan Anda (${saldo} hari) tidak mencukupi untuk pengajuan ${reqDays} hari kerja.`);
    }
  }

  if (file && file.size > 5 * 1024 * 1024) {
    return alert("Ukuran file lampiran maksimal 5 MB!");
  }

  showLoading(true);
  try {
    let attachmentPath = null;
    if (file) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${CURRENT_USER.id}/${Date.now()}_${safeName}`;
      const { error: uploadErr } = await supabaseClient.storage.from("leave-attachments").upload(path, file);
      if (uploadErr) throw new Error("Gagal upload lampiran: " + uploadErr.message);
      attachmentPath = path;
    }

    const { data: inserted, error } = await supabaseClient
      .from("leave_requests")
      .insert([{
        employee_id: CURRENT_USER.id,
        type: type,
        start_date: start,
        end_date: end,
        reason: reason,
        attachment_url: attachmentPath,
        status: "PENDING",
      }])
      .select("id")
      .single();

    if (error) throw error;

    let waSent = false;
    try {
      const empToken = getEmployeeToken() || "";
      const waRes = await fetch(`${SB_URL}/functions/v1/send-leave-notification`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${empToken}`,
        },
        body: JSON.stringify({ leaveRequestId: inserted.id, event: "new_request" }),
      });
      const waJson = await waRes.json().catch(() => ({}));
      if (waRes.ok && waJson?.ok) waSent = true;
      else console.warn("Respons WA notifikasi cuti:", waRes.status, waJson);
    } catch (notifErr) {
      console.warn("Gagal kirim notifikasi WA:", notifErr);
    }

    if (waSent) {
      alert("Pengajuan cuti berhasil dikirim & surat cuti otomatis sudah diteruskan ke WA +6281386175161!");
    } else {
      const openDirect = confirm(
        "Pengajuan cuti berhasil tersimpan di sistem! Server WA otomatis sedang dalam pemeliharaan.\n\nKlik OK untuk langsung mengirim surat cuti lewat aplikasi WhatsApp ke +6281386175161 sekarang."
      );
      if (openDirect) {
        const perusahaan = CURRENT_USER?.perusahaan || "PT. Kola Borasi Indonesia";
        const fmtTgl = (iso) => {
          const d = new Date(iso + "T00:00:00");
          return isNaN(d.getTime()) ? iso : d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
        };
        const sD = new Date(start + "T00:00:00");
        const eD = new Date(end + "T00:00:00");
        const durasi = (!isNaN(sD) && !isNaN(eD) && eD >= sD) ? Math.round((eD - sD) / 86400000) + 1 : 1;
        const pesanWa =
          `*SURAT PERMOHONAN CUTI / IZIN*\n` +
          `*${perusahaan.toUpperCase()}*\n` +
          `================================\n\n` +
          `Yth. Pimpinan / HRD ${perusahaan}\n` +
          `Di tempat\n\n` +
          `Dengan hormat,\n\n` +
          `Saya yang bertanda tangan di bawah ini:\n` +
          `- Nama Lengkap : ${CURRENT_USER?.nama || "-"}\n` +
          `- NIK          : ${CURRENT_USER?.nik || "-"}\n` +
          `- Jabatan      : ${CURRENT_USER?.jabatan || "-"}\n` +
          `- Divisi       : ${CURRENT_USER?.dept || "-"}\n` +
          `- Sisa Cuti    : ${CURRENT_USER?.sisa_cuti ?? 0} hari\n\n` +
          `Dengan ini bermaksud mengajukan permohonan cuti/izin dengan rincian sebagai berikut:\n` +
          `- Jenis Cuti   : ${type}\n` +
          `- Tanggal      : ${fmtTgl(start)} s/d ${fmtTgl(end)} (${durasi} hari)\n` +
          `- Keperluan    : ${reason}\n` +
          `- Status       : MENUNGGU PERSETUJUAN (PENDING)\n\n` +
          `Demikian surat permohonan ini saya sampaikan. Atas perhatian dan persetujuan Bapak/Ibu, saya ucapkan terima kasih.\n\n` +
          `Hormat saya,\n` +
          `*${CURRENT_USER?.nama || "-"}*`;
        window.open(`https://wa.me/6281386175161?text=${encodeURIComponent(pesanWa)}`, "_blank", "noopener,noreferrer");
      }
    }
    document.getElementById("leaveStart").value = "";
    document.getElementById("leaveEnd").value = "";
    document.getElementById("leaveReason").value = "";
    if (fileInput) fileInput.value = "";
    renderLeaveHistory();
  } catch (err) {
    alert("Gagal: " + err.message);
  } finally {
    showLoading(false);
  }
}

async function renderLeaveHistory() {
  const body = document.getElementById("leaveHistoryBody");
  if (!body) return;

  const { data: leaves, error } = await supabaseClient
    .from("leave_requests")
    .select("*")
    .eq("employee_id", CURRENT_USER.id)
    .order("id", { ascending: false });

  if (error) {
    body.innerHTML = `<tr><td colspan="4" style="color:var(--danger);">Gagal memuat riwayat: ${escapeHtml(error.message)}</td></tr>`;
    return;
  }

  const list = leaves || [];
  const signedUrls = await Promise.all(
    list.map(async (lv) => {
      if (!lv.attachment_url) return null;
      const { data: signed } = await supabaseClient.storage
        .from("leave-attachments")
        .createSignedUrl(lv.attachment_url, 3600);
      return signed?.signedUrl || null;
    })
  );

  const html = list.map((lv, idx) => {
    const statusClass =
      lv.status === "APPROVED" ? "badge-success" : lv.status === "REJECTED" ? "badge-danger" : "badge-warning";

    const parts = [];
    if (lv.status === "REJECTED" && lv.rejection_reason) {
      parts.push(`Ditolak: ${escapeHtml(lv.rejection_reason)}`);
    }
    const url = signedUrls[idx];
    if (url && url.startsWith("https://")) {
      parts.push(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary); font-weight:700;">Lihat Lampiran</a>`);
    }
    const keterangan = parts.length > 0 ? parts.join(" &middot; ") : "-";

    return `
      <tr>
        <td>${escapeHtml(lv.type)}</td>
        <td>${escapeHtml(lv.start_date)} s/d ${escapeHtml(lv.end_date)}</td>
        <td><span class="badge ${statusClass}">${escapeHtml(lv.status)}</span></td>
        <td style="font-size:0.85em;">${keterangan}</td>
      </tr>
    `;
  }).join("");

  body.innerHTML = html || "<tr><td colspan='4'>Belum ada riwayat.</td></tr>";
}

function getPayslipHtml() {
  const m = document.getElementById("slipMonth").value;
  const y = document.getElementById("slipYear").value;
  if (m === "") return null;

  const lastDay = new Date(parseInt(y, 10), parseInt(m, 10) + 1, 0);
  const pad = (num) => (num < 10 ? "0" : "") + num;
  const startStr = `${y}-${pad(parseInt(m, 10) + 1)}-01`;
  const endStr = `${y}-${pad(parseInt(m, 10) + 1)}-${pad(lastDay.getDate())}`;

  const d = hitungDetailGaji(CURRENT_USER, startStr, endStr);
  return createSlipHtml(CURRENT_USER, d, `${getMonthName(m)} ${y}`);
}

function previewPayslip() {
  const html = getPayslipHtml();
  if (!html) return alert("Pilih bulan terlebih dahulu!");

  const container = document.getElementById("payslipPreviewContainer");
  const box = document.getElementById("payslipPreviewBox");
  box.innerHTML = html;
  container.style.display = "block";
  if (typeof lucide !== "undefined") lucide.createIcons();
}

// --- PAYSLIP DOWNLOAD ---
async function downloadPayslip() {
  const m = document.getElementById("slipMonth").value;
  const y = document.getElementById("slipYear").value;

  if (m === "") return alert("Pilih bulan terlebih dahulu!");

  showLoading(true);
  let wrapper = null;
  try {
    const slipHtml = getPayslipHtml();

    wrapper = document.createElement("div");
    wrapper.style.cssText = "position:fixed; left:-9999px; top:0; width:0; height:0; overflow:hidden;";
    const element = document.createElement("div");
    element.style.width = "800px";
    element.innerHTML = slipHtml;
    wrapper.appendChild(element);
    document.body.appendChild(wrapper);

    const opt = {
      margin: 10,
      filename: `Slip_Gaji_${CURRENT_USER.nama.replace(/\s+/g, "_")}_${getMonthName(m)}_${y}.pdf`,
      image: { type: "jpeg", quality: 0.98 },
      html2canvas: { scale: 2, windowWidth: 800 },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
    };

    await html2pdf().set(opt).from(element).save();
  } catch (err) {
    alert("Gagal mengunduh slip: " + err.message);
  } finally {
    if (wrapper && wrapper.parentNode) wrapper.remove();
    showLoading(false);
  }
}

// --- KPI OTOMATIS (diisi cron compute-kpi-snapshots) ---
async function renderKpiSnapshotCard() {
  const cont = document.getElementById("kpiSnapshotCard");
  if (!cont) return;

  const periods = [
    { type: "daily", label: "Hari Ini" },
    { type: "weekly", label: "Minggu Ini" },
    { type: "monthly", label: "Bulan Ini" },
  ];

  const cards = await Promise.all(
    periods.map(async (p) => {
      const { data } = await supabaseClient
        .from("kpi_snapshots")
        .select("final_score, final_grade, hadir, telat")
        .eq("employee_id", CURRENT_USER.id)
        .eq("period_type", p.type)
        .order("period_start", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!data) {
        return `<div style="background:rgba(255,255,255,0.03); border-radius:12px; padding:16px; text-align:center;">
          <div style="font-size:0.7rem; color:var(--text-muted); font-weight:700; text-transform:uppercase;">${escapeHtml(p.label)}</div>
          <div style="font-size:0.8rem; color:var(--text-muted); margin-top:8px;">Belum ada data</div>
        </div>`;
      }

      const color = data.final_grade === "A" ? "var(--success)" : data.final_grade === "B" ? "var(--warning)" : "var(--danger)";
      return `<div style="background:rgba(255,255,255,0.03); border-radius:12px; padding:16px; text-align:center; border-top: 3px solid ${color};">
        <div style="font-size:0.7rem; color:var(--text-muted); font-weight:700; text-transform:uppercase;">${escapeHtml(p.label)}</div>
        <div style="font-size:1.6rem; font-weight:800; color:${color};">${Number(data.final_score).toFixed(1)}</div>
        <div style="font-size:0.7rem; color:var(--text-muted);">Grade ${escapeHtml(data.final_grade)} &middot; Hadir ${Number(data.hadir) || 0} / Telat ${Number(data.telat) || 0}</div>
      </div>`;
    })
  );

  cont.innerHTML = cards.join("");
}

// --- PERFORMANCE ---
async function renderPerformance() {
  const cont = document.getElementById("performanceContent");
  if (!cont) return;

  const { data: reviews, error } = await supabaseClient
    .from("performance_reviews")
    .select("*")
    .eq("employee_id", CURRENT_USER.id)
    .order("id", { ascending: false });

  if (error || !reviews || reviews.length === 0) return;

  let html = "";
  reviews.forEach((r) => {
    const grade = String(r.final_grade || "C");
    const gradeColor = grade === "A" ? "#10b981" : grade === "B" ? "#f59e0b" : "#ef4444";
    const gradeBg = grade === "A" ? "rgba(16, 185, 129, 0.16)" : grade === "B" ? "rgba(245, 158, 11, 0.16)" : "rgba(239, 68, 68, 0.16)";
    html += `
      <div class="performance-card data-section" style="margin-bottom: 24px; border-left: 4px solid ${gradeColor}">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px; gap:12px; flex-wrap:wrap;">
            <div>
                <h4 style="color:var(--primary); font-size:1.1rem;">Rapor Periode: ${escapeHtml(r.period)}</h4>
                <p style="font-size:0.75rem; color:var(--text-muted);">Diterbitkan pada ${escapeHtml(new Date(r.created_at).toLocaleDateString("id-ID"))}</p>
            </div>
            <div style="text-align:right;">
                <span style="font-size:0.7rem; color:var(--text-muted); display:block; margin-bottom:4px;">GRADE AKHIR</span>
                <span class="badge" style="font-size:1.4rem; padding:10px 20px; background:${gradeBg}; color:${gradeColor};">${escapeHtml(grade)}</span>
            </div>
        </div>
        
        <div class="perf-metrics-grid">
            ${renderMetric("Attendance", r.attendance_score)}
            ${renderMetric("KPI (Target)", r.kpi_score)}
            ${renderMetric("OKR (Objektif)", r.okr_score)}
        </div>

        <div style="background:rgba(0,0,0,0.1); padding:15px; border-radius:12px;">
            <p style="font-size:0.7rem; color:var(--text-muted); text-transform:uppercase; font-weight:800; margin-bottom:8px;">Feedback Manajer:</p>
            <p style="font-size:0.9rem; font-style:italic; line-height:1.5;">"${escapeHtml(r.notes || "Pertahankan performa Anda dan terus berikan yang terbaik!")}"</p>
        </div>
      </div>
    `;
  });
  cont.innerHTML = html;
}

function renderMetric(label, score) {
  const numScore = Math.max(0, Math.min(100, Number(score) || 0));
  const color = numScore >= 85 ? "var(--success)" : numScore >= 70 ? "var(--warning)" : "var(--danger)";
  return `
    <div>
        <div style="display:flex; justify-content:space-between; font-size:0.75rem; margin-bottom:8px;">
            <span style="color:var(--text-muted); font-weight:600;">${escapeHtml(label)}</span>
            <span style="font-weight:800; color:${color}">${numScore}</span>
        </div>
        <div style="height:6px; background:rgba(255,255,255,0.1); border-radius:10px; overflow:hidden;">
            <div style="width:${numScore}%; height:100%; background:${color}; border-radius:10px;"></div>
        </div>
    </div>
  `;
}

// --- UTILS & HELPERS ---
function showLoading(show) {
  const el = document.getElementById("loadingOverlay");
  if (el) el.style.display = show ? "flex" : "none";
}

function getMonthName(idx) {
  return ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"][idx];
}

function calculateLiveKPI(hadir, telat, totalHariKerja = 22) {
  const denom = Math.max(1, totalHariKerja || 22);
  const attendanceScore = Math.max(0, Math.min(100, (hadir / denom) * 100));
  const punctualityScore = hadir > 0 ? Math.max(0, Math.min(100, ((hadir - telat) / hadir) * 100)) : 0;
  const finalScore = Math.max(0, Math.min(100, attendanceScore * 0.6 + punctualityScore * 0.4));

  let grade = "C";
  let color = "#ef4444";
  if (finalScore >= 85) { grade = "A"; color = "#10b981"; }
  else if (finalScore >= 70) { grade = "B"; color = "#f59e0b"; }

  return { score: finalScore, grade, color };
}

// --- PAYROLL ENGINE (100% Sinkron dengan admin.js: Opsi A Mingguan, Lembur, HKE, Insentif, Pinjaman, PPh21) ---
function hitungDetailGaji(k, customStart, customEnd) {
  const totalHariKerja = hitungHariKerjaEfektif(customStart, customEnd);
  const g = parseFloat(k?.gaji) || 0;
  const hkeRate = k ? (parseFloat(k.hke_rate) || 50000) : 50000;

  const weeklyScheme = isGajiMingguan(k);
  let jumlahMinggu = 1;
  if (weeklyScheme && customStart && customEnd) {
    const startD = new Date(customStart + "T00:00:00");
    const endD = new Date(customEnd + "T00:00:00");
    const diffDays = Math.max(1, Math.round((endD.getTime() - startD.getTime()) / 86400000) + 1);
    if (diffDays >= 11) {
      jumlahMinggu = Math.max(1, Math.round(diffDays / 7));
    }
  }
  const gapokEfektif = weeklyScheme ? g * jumlahMinggu : g;

  const incentive = k?.is_incentive_approved === true ? (parseFloat(k.incentive_approved_val) || 0) : 0;
  const pinjaman = k ? (parseFloat(k.pinjaman) || 0) : 0;
  const pph21 = k ? (parseFloat(k.pph21) || 0) : 0;

  const start = new Date(customStart + "T00:00:00");
  const end = new Date(customEnd + "T23:59:59");
  const endWithBuffer = new Date(end.getTime() + 4 * 3600000);

  const periodLogs = MY_LOGS
    .filter((l) => {
      const w = new Date(l.waktu);
      const s = (l.status || "").toUpperCase();
      if (s.startsWith("PULANG")) return w >= start && w <= endWithBuffer;
      return w >= start && w <= end;
    })
    .sort((a, b) => new Date(a.waktu) - new Date(b.waktu));

  const hariHadir = [
    ...new Set(
      periodLogs
        .filter((l) => isMasukStatus(l.status))
        .map((l) => {
          const d = new Date(new Date(l.waktu).getTime() - 4 * 3600000);
          const dStr = toLocalISO(d).split("T")[0];
          return d.getDay() !== 0 && !isHolidayDate(dStr) ? dStr : null;
        })
        .filter((d) => d !== null)
    ),
  ].length;

  const isAdminRole = k && (
    (k.jabatan || "").toUpperCase().includes("ADMIN") ||
    (k.dept || "").toUpperCase().includes("ADMIN")
  );
  const isOffice = k && (
    (k.dept && (k.dept.toUpperCase().includes("OFFICE") || k.dept.toUpperCase().includes("FINANCE"))) ||
    isAdminRole
  );
  const currentStdPulang = isOffice ? 18 : 17;

  const lemburPerHari = {};
  let i = 0;
  while (i < periodLogs.length) {
    const l = periodLogs[i];
    if (isMasukStatus(l.status)) {
      const actualMasuk = new Date(l.waktu);
      const shiftKey = toLocalISO(new Date(actualMasuk.getTime() - 4 * 3600000)).split("T")[0];
      const thresholdMasuk = getWIBThreshold(actualMasuk, STANDAR_MASUK);
      let lemburShift = 0;

      if (actualMasuk.getHours() >= 4 && actualMasuk < thresholdMasuk) {
        const jamPagi = (thresholdMasuk - actualMasuk) / 3600000;
        if (jamPagi > 0) lemburShift += jamPagi;
      }

      let shiftEnd = null;
      let j = i + 1;
      while (j < periodLogs.length && (periodLogs[j].status || "").toUpperCase().startsWith("PULANG")) {
        const candidateEnd = new Date(periodLogs[j].waktu);
        const durasiJam = (candidateEnd - actualMasuk) / 3600000;
        if (durasiJam > 0 && durasiJam <= 24) {
          shiftEnd = candidateEnd;
        } else {
          break;
        }
        j++;
      }

      if (shiftEnd) {
        const thresholdPulang = getWIBThreshold(actualMasuk, currentStdPulang);
        const jamSore = (shiftEnd - thresholdPulang) / 3600000;
        if (jamSore > 0) lemburShift += jamSore;
        i = j;
      } else {
        i++;
      }

      lemburPerHari[shiftKey] = (lemburPerHari[shiftKey] || 0) + lemburShift;
    } else {
      i++;
    }
  }

  let totalLembur = 0;
  Object.values(lemburPerHari).forEach((jamHari) => {
    totalLembur += isAdminRole ? Math.min(jamHari, 1) : jamHari;
  });

  const adjJam = k ? (parseFloat(k.lembur_adj) || 0) : 0;
  const isLemburAktif = isAdminRole ? true : (k ? k.is_lembur !== false : true);
  const tarifLembur = getTarifLemburKaryawan(k);

  let jamLemburBulat = 0;
  let uangLembur = 0;
  if (isLemburAktif) {
    jamLemburBulat = Math.round(Math.max(0, totalLembur + adjJam) * 10) / 10;
    uangLembur = Math.round(jamLemburBulat * tarifLembur);
  }

  const uangHKE = hariHadir * hkeRate;
  const totalPotongan = pinjaman + pph21;
  const thp = gapokEfektif + uangHKE + incentive + uangLembur - totalPotongan;
  const keteranganGapok = weeklyScheme && jumlahMinggu > 1
    ? `${jumlahMinggu} minggu (@Rp ${Math.floor(g).toLocaleString("id-ID")})`
    : "";

  return {
    gapok: gapokEfektif,
    keteranganGapok,
    uangHKE,
    hadir: hariHadir,
    totalHariKerja,
    totalLembur: jamLemburBulat.toFixed(1),
    tarifLembur,
    uangLembur,
    incentive,
    pinjaman,
    pph21,
    totalPotongan,
    thp: thp > 0 ? thp : 0,
  };
}

function createSlipHtml(k, d, period) {
  const branding = getCompanyBranding(k?.perusahaan);
  return `
    <div style="font-family: 'Outfit', sans-serif; color: #1e293b; background: white; padding: 40px; border: 1px solid #e2e8f0; width: 100%; max-width: 800px; margin: 0 auto; box-sizing: border-box;">
      <header style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 30px; border-bottom: 2px solid #1e293b; padding-bottom: 20px;">
        <div style="display: flex; align-items: center; gap: 14px;">
          <img src="${escapeHtml(branding.logo)}" alt="Logo" style="width: 48px; height: 48px; border-radius: 10px; object-fit: contain; border: 1px solid #e2e8f0; background: #fff;">
          <div>
            <h1 style="font-size: 1.2rem; font-weight: 800; margin-bottom: 4px;">${escapeHtml(branding.name)}</h1>
            <p style="font-size: 0.75rem; color: #64748b;">${escapeHtml(branding.subtitle)}</p>
          </div>
        </div>
        <div style="text-align: right;">
          <h2 style="font-size: 1.4rem; font-weight: 800; color: #4f46e5; margin-bottom: 4px;">SLIP GAJI</h2>
          <p style="font-size: 0.85rem; font-weight: 600; color: #64748b;">Periode: ${escapeHtml(period)}</p>
        </div>
      </header>

      <section style="display: grid; grid-template-columns: 1fr 1fr; gap: 30px; margin-bottom: 30px; background: #f8fafc; padding: 20px; border-radius: 12px;">
        <div>
          <p style="font-size: 0.7rem; color: #64748b; font-weight: 600; text-transform: uppercase;">Nama Lengkap / NIK</p>
          <p style="font-weight: 700;">${escapeHtml(k.nama)} <span style="font-weight:500; color:#64748b; font-size:0.8rem;">(${escapeHtml(k.nik || "-")})</span></p>
        </div>
        <div>
          <p style="font-size: 0.7rem; color: #64748b; font-weight: 600; text-transform: uppercase;">Jabatan / Dept &bull; Kehadiran</p>
          <p style="font-weight: 700;">${escapeHtml(k.jabatan || k.dept || "-")} &bull; ${d.hadir}/${d.totalHariKerja} Hari</p>
        </div>
      </section>

      <section style="display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-bottom: 30px;">
        <div>
          <h3 style="font-size: 0.85rem; font-weight: 800; text-transform: uppercase; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px; margin-bottom: 12px; color: #4f46e5;">Penerimaan</h3>
          <div style="display: flex; justify-content: space-between; padding: 6px 0; font-size: 0.8rem; border-bottom: 1px solid #f8fafc;"><span>Gaji Pokok${d.keteranganGapok ? ` (${escapeHtml(d.keteranganGapok)})` : ""}</span><span style="font-weight: 600;">Rp ${Math.floor(d.gapok).toLocaleString("id-ID")}</span></div>
          <div style="display: flex; justify-content: space-between; padding: 6px 0; font-size: 0.8rem; border-bottom: 1px solid #f8fafc;"><span>HKE (${d.hadir} hari)</span><span style="font-weight: 600;">Rp ${Math.floor(d.uangHKE).toLocaleString("id-ID")}</span></div>
          <div style="display: flex; justify-content: space-between; padding: 6px 0; font-size: 0.8rem; border-bottom: 1px solid #f8fafc;"><span>Overtime (${d.totalLembur} jam @ Rp ${d.tarifLembur.toLocaleString("id-ID")})</span><span style="font-weight: 600;">Rp ${Math.floor(d.uangLembur).toLocaleString("id-ID")}</span></div>
          <div style="display: flex; justify-content: space-between; padding: 6px 0; font-size: 0.8rem; border-bottom: 1px solid #f8fafc;"><span>Incentive</span><span style="font-weight: 600;">Rp ${Math.floor(d.incentive).toLocaleString("id-ID")}</span></div>
        </div>
        <div>
          <h3 style="font-size: 0.85rem; font-weight: 800; text-transform: uppercase; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px; margin-bottom: 12px; color: #4f46e5;">Potongan</h3>
          <div style="display: flex; justify-content: space-between; padding: 6px 0; font-size: 0.8rem; border-bottom: 1px solid #f8fafc;"><span>Pinjaman Kantor</span><span style="font-weight: 600;">Rp ${Math.floor(d.pinjaman).toLocaleString("id-ID")}</span></div>
          <div style="display: flex; justify-content: space-between; padding: 6px 0; font-size: 0.8rem; border-bottom: 1px solid #f8fafc;"><span>PPh 21</span><span style="font-weight: 600;">Rp ${Math.floor(d.pph21).toLocaleString("id-ID")}</span></div>
          <div style="display: flex; justify-content: space-between; padding: 10px 0 6px; margin-top: 8px; font-size: 0.8rem; border-top: 1px solid #e2e8f0; font-weight: 800;"><span>Total Potongan</span><span>Rp ${Math.floor(d.totalPotongan).toLocaleString("id-ID")}</span></div>
        </div>
      </section>

      <section style="background: #1e293b; color: white; padding: 20px 30px; border-radius: 12px; display: flex; justify-content: space-between; align-items: center;">
        <div>
          <span style="font-size: 0.75rem; font-weight: 600; opacity: 0.7;">Total Gaji Bersih (THP)</span>
          <br>
          <span style="font-size: 1.75rem; font-weight: 800;">Rp ${Math.floor(d.thp).toLocaleString("id-ID")}</span>
        </div>
      </section>

      <p style="margin-top: 40px; font-size: 0.7rem; color: #94a3b8; text-align: center;">Dihasilkan secara otomatis oleh KOBOI ESS PORTAL pada ${escapeHtml(new Date().toLocaleString("id-ID"))}</p>
    </div>
  `;
}

// ============================================================================
// DOKUMEN PKWT & TANDA TANGAN DIGITAL (KHUSUS PT. KOLA BORASI INDONESIA)
// ============================================================================
function ensurePkwtStylesInjected() {
  if (document.getElementById("pkwtDocumentInlineStyles") || typeof PKWT_ENGINE === "undefined") return;
  const styleEl = document.createElement("style");
  styleEl.id = "pkwtDocumentInlineStyles";
  styleEl.textContent = PKWT_ENGINE.getPkwtDocumentStyles();
  document.head.appendChild(styleEl);
}

function getMergedEmployeePkwtData() {
  const base = MY_PKWT ? { ...MY_PKWT } : {};
  const isSigned = base.status === "SIGNED" && base.signature_data;
  if (isSigned) return base;

  const val = (id) => {
    const el = document.getElementById(id);
    return el ? el.value.trim() : "";
  };

  return {
    ...base,
    ktp_nik: val("empPkwtKtp") || base.ktp_nik || "",
    ttl: val("empPkwtTtl") || base.ttl || "",
    umur: val("empPkwtUmur") || base.umur || "",
    jenis_kelamin: val("empPkwtJk") || base.jenis_kelamin || "",
    pendidikan: val("empPkwtPendidikan") || base.pendidikan || "",
    alamat_ktp: val("empPkwtAlamatKtp") || base.alamat_ktp || "",
    alamat_domisili: val("empPkwtAlamatDomisili") || base.alamat_domisili || "",
    signed_name: val("empPkwtSignedName") || base.signed_name || CURRENT_USER?.nama || "",
  };
}

function refreshEmpPkwtPreview() {
  if (!CURRENT_USER || typeof PKWT_ENGINE === "undefined") return;
  ensurePkwtStylesInjected();
  const previewEl = document.getElementById("empPkwtPreview");
  if (!previewEl) return;
  const merged = getMergedEmployeePkwtData();
  // includeAdminGuide: false -> Halaman 9 (Lembar Petunjuk HR/Admin) DISEMBUNYIKAN dari Portal Karyawan!
  previewEl.innerHTML = PKWT_ENGINE.renderPkwtDocumentHtml(CURRENT_USER, merged, {
    includeAdminGuide: false,
    logoUrl: "logokoboi.png",
  });
}

function initEmpSignaturePad() {
  const canvas = document.getElementById("empPkwtSigCanvas");
  if (!canvas || empSigInitialized) return;
  empSigInitialized = true;

  const ctx = canvas.getContext("2d");
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2.6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  let drawing = false;
  const getPos = (e) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const startDraw = (e) => {
    e.preventDefault();
    drawing = true;
    const p = getPos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };

  const moveDraw = (e) => {
    if (!drawing) return;
    e.preventDefault();
    const p = getPos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    empSigHasStroke = true;
  };

  const endDraw = () => {
    drawing = false;
  };

  canvas.addEventListener("mousedown", startDraw);
  canvas.addEventListener("mousemove", moveDraw);
  window.addEventListener("mouseup", endDraw);

  canvas.addEventListener("touchstart", startDraw, { passive: false });
  canvas.addEventListener("touchmove", moveDraw, { passive: false });
  canvas.addEventListener("touchend", endDraw);
}

function clearEmpSignaturePad() {
  const canvas = document.getElementById("empPkwtSigCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  empSigHasStroke = false;
}

function renderEmployeePkwtTab() {
  if (!CURRENT_USER || !isKbiEmployee(CURRENT_USER)) return;
  ensurePkwtStylesInjected();

  const c = MY_PKWT || {};
  const isSigned = c.status === "SIGNED" && Boolean(c.signature_data);

  const badge = document.getElementById("empPkwtStatusBadge");
  const metaLine = document.getElementById("empPkwtMetaLine");
  const signCard = document.getElementById("empPkwtSignCard");
  const signedBanner = document.getElementById("empPkwtSignedBanner");
  const signedInfo = document.getElementById("empPkwtSignedInfo");

  if (badge) {
    badge.className = isSigned ? "badge badge-success" : "badge badge-warning";
    badge.innerText = isSigned ? "SUDAH DITANDATANGANI" : "MENUNGGU TANDA TANGAN";
  }

  if (metaLine) {
    const nomor = c.nomor_pkwt ? `Nomor: ${c.nomor_pkwt}` : "Nomor PKWT menunggu pengisian HR";
    const periode = (c.tanggal_mulai && c.tanggal_selesai)
      ? ` · Masa Kontrak: ${c.tanggal_mulai} s/d ${c.tanggal_selesai} (${c.durasi_bulan || 12} bulan)`
      : "";
    metaLine.innerText = `PT. Kola Borasi Indonesia · ${nomor}${periode}`;
  }

  if (isSigned) {
    if (signCard) signCard.style.display = "none";
    if (signedBanner) signedBanner.style.display = "flex";
    if (signedInfo) {
      const waktu = c.signed_at ? new Date(c.signed_at).toLocaleString("id-ID", {
        day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"
      }) + " WIB" : "-";
      signedInfo.innerText = `Ditandatangani oleh ${c.signed_name || CURRENT_USER.nama} pada ${waktu}. Anda dapat mengunduh atau mencetak salinan PDF kapan saja.`;
    }
  } else {
    if (signedBanner) signedBanner.style.display = "none";
    if (signCard) signCard.style.display = "block";

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el && !el.value) el.value = v || "";
    };
    setVal("empPkwtKtp", c.ktp_nik || "");
    setVal("empPkwtTtl", c.ttl || "");
    setVal("empPkwtUmur", c.umur || "");
    setVal("empPkwtJk", c.jenis_kelamin || "");
    setVal("empPkwtPendidikan", c.pendidikan || "");
    setVal("empPkwtAlamatKtp", c.alamat_ktp || "");
    setVal("empPkwtAlamatDomisili", c.alamat_domisili || "");
    setVal("empPkwtSignedName", c.signed_name || CURRENT_USER.nama || "");

    initEmpSignaturePad();
  }

  refreshEmpPkwtPreview();
  if (typeof lucide !== "undefined") lucide.createIcons();
}

async function submitEmpPkwtSignature() {
  if (!CURRENT_USER || !isKbiEmployee(CURRENT_USER)) return;

  const agree = document.getElementById("empPkwtAgreeCheck")?.checked;
  if (!agree) {
    alert("Harap centang kotak pernyataan persetujuan PKWT & Buku Saku Karyawan terlebih dahulu.");
    return;
  }

  if (!empSigHasStroke) {
    alert("Harap goreskan tanda tangan Anda pada kotak tanda tangan terlebih dahulu.");
    return;
  }

  const signedName = (document.getElementById("empPkwtSignedName")?.value || CURRENT_USER.nama || "").trim();
  if (!signedName) {
    alert("Nama jelas wajib diisi.");
    return;
  }

  const canvas = document.getElementById("empPkwtSigCanvas");
  const signatureData = canvas ? canvas.toDataURL("image/png") : "";

  const btn = document.getElementById("btnSubmitEmpPkwtSign");
  if (btn) btn.disabled = true;
  showLoading(true);

  try {
    const { data, error } = await supabaseClient.rpc("employee_sign_pkwt", {
      p_signature_data: signatureData,
      p_signed_name: signedName,
      p_ktp_nik: (document.getElementById("empPkwtKtp")?.value || "").trim(),
      p_ttl: (document.getElementById("empPkwtTtl")?.value || "").trim(),
      p_umur: (document.getElementById("empPkwtUmur")?.value || "").trim(),
      p_jenis_kelamin: (document.getElementById("empPkwtJk")?.value || "").trim(),
      p_pendidikan: (document.getElementById("empPkwtPendidikan")?.value || "").trim(),
      p_alamat_ktp: (document.getElementById("empPkwtAlamatKtp")?.value || "").trim(),
      p_alamat_domisili: (document.getElementById("empPkwtAlamatDomisili")?.value || "").trim(),
      p_user_agent: navigator.userAgent || "",
    });
    if (error) throw error;

    MY_PKWT = data;
    alert("Terima kasih! Dokumen PKWT Anda berhasil disetujui dan ditandatangani secara digital.");
    renderEmployeePkwtTab();
  } catch (err) {
    alert("Gagal menyimpan tanda tangan PKWT: " + (err.message || err));
  } finally {
    showLoading(false);
    if (btn) btn.disabled = false;
  }
}

function downloadMyPkwtPdf() {
  if (!CURRENT_USER || typeof PKWT_ENGINE === "undefined") return;
  PKWT_ENGINE.downloadPkwtPdf(CURRENT_USER, getMergedEmployeePkwtData(), {
    includeAdminGuide: false,
    logoUrl: "logokoboi.png",
  });
}

function printMyPkwt() {
  if (!CURRENT_USER || typeof PKWT_ENGINE === "undefined") return;
  PKWT_ENGINE.printPkwtDocument(CURRENT_USER, getMergedEmployeePkwtData(), {
    includeAdminGuide: false,
    logoUrl: "logokoboi.png",
  });
}
