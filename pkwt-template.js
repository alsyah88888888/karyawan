/**
 * PKWT TEMPLATE ENGINE — PT. KOLA BORASI INDONESIA
 * Merender dokumen resmi Perjanjian Kerja Waktu Tertentu (Pasal 1-15 + Lampiran I)
 * serta Halaman 9 (Lembar Petunjuk Pengisian — khusus HR/Admin).
 * Digunakan bersama oleh Portal Karyawan (employee.js) dan Dashboard Admin (admin.js).
 */
(function (global) {
  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatRp(num) {
    const n = Number(num) || 0;
    return n > 0 ? "Rp " + Math.round(n).toLocaleString("id-ID") : "Rp ……………………………";
  }

  function angkaTerbilang(n) {
    const num = Math.max(0, Math.floor(Number(n) || 0));
    const satuan = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];
    if (num < 12) return satuan[num];
    if (num < 20) return satuan[num - 10] + " belas";
    if (num < 100) {
      const puluh = Math.floor(num / 10);
      const sisa = num % 10;
      return satuan[puluh] + " puluh" + (sisa ? " " + satuan[sisa] : "");
    }
    return String(num);
  }

  function formatTanggalIndo(dateStr) {
    if (!dateStr) return null;
    const d = new Date(dateStr + (String(dateStr).length === 10 ? "T00:00:00" : ""));
    if (isNaN(d.getTime())) return null;
    const hari = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
    const bulan = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
    return {
      hari: hari[d.getDay()],
      tgl: String(d.getDate()).padStart(2, "0"),
      bulan: bulan[d.getMonth()],
      tahun: String(d.getFullYear()),
      lengkap: `${d.getDate()} ${bulan[d.getMonth()]} ${d.getFullYear()}`,
    };
  }

  function getDefaultJobRef(jabatan, dept) {
    const j = (jabatan || "").toUpperCase();
    const d = (dept || "").toUpperCase();
    if (j.includes("DRIVER") || j.includes("SUPIR") || j.includes("PENGEMUDI")) {
      return {
        pasal: "Pasal 18.3, 18.7, 21, 25, 27, 33.4 (Pengemudi)",
        formulir: "F-01, F-02, F-03, F-06, F-16",
        roleErp: "Tidak ada",
        syarat: "SIM sesuai golongan armada, masih berlaku",
        kpi: "Ketepatan pengiriman, keselamatan berkendara, kepatuhan cek armada & presensi",
      };
    }
    if (j.includes("HELPER") || j.includes("KENEK")) {
      return {
        pasal: "Pasal 18.2, 33.5 (Helper / Kenek)",
        formulir: "—",
        roleErp: "Tidak ada",
        syarat: "—",
        kpi: "Ketepatan bongkar muat, keutuhan barang pengiriman, kedisiplinan presensi",
      };
    }
    if (j.includes("QUALITY") || j.includes("QC")) {
      return {
        pasal: "Pasal 29–32, 33.6 (Quality Checker)",
        formulir: "F-07 s.d. F-10",
        roleErp: "WAREHOUSE",
        syarat: "—",
        kpi: "Akurasi pemeriksaan barang masuk/keluar & kelengkapan formulir QC",
      };
    }
    if (j.includes("KEPALA GUDANG") || j.includes("KOORDINATOR GUDANG")) {
      return {
        pasal: "Pasal 30.2, 33.8 (Koordinator Gudang)",
        formulir: "F-11",
        roleErp: "WAREHOUSE",
        syarat: "—",
        kpi: "Akurasi stok gudang, kerapihan FIFO/FEFO, dan ketepatan laporan F-11",
      };
    }
    if (j.includes("LOGISTIK")) {
      return {
        pasal: "Pasal 21–23, 33.7 (Koordinator Logistik)",
        formulir: "F-05, F-06",
        roleErp: "WAREHOUSE",
        syarat: "—",
        kpi: "Efisiensi rute pengiriman, ketepatan jadwal armada & pelaporan F-05/F-06",
      };
    }
    if (j.includes("ARMADA") || j.includes("MEKANIK")) {
      return {
        pasal: "Pasal 25–28, 33.9 (Koordinator Armada / Mekanik)",
        formulir: "F-01, F-03, F-04, F-16",
        roleErp: "Tidak ada",
        syarat: "—",
        kpi: "Kelaikan jalan armada, perawatan berkala & pengendalian biaya servis",
      };
    }
    if (j.includes("SALES") || j.includes("MARKETING")) {
      return {
        pasal: "Pasal 34, 35, 40, 41.1 (Sales)",
        formulir: "F-14",
        roleErp: "SALES",
        syarat: "—",
        kpi: "Pencapaian target penjualan, akuisisi & retensi pelanggan, ketepatan laporan F-14",
      };
    }
    if (d.includes("FINANCE") || j.includes("FINANCE")) {
      return {
        pasal: "Pasal 34, 35, 37, 41 (Finance)",
        formulir: "F-14",
        roleErp: "FINANCE",
        syarat: "—",
        kpi: "Akurasi pembukuan, ketepatan rekonsiliasi keuangan & kepatuhan SOP ERP",
      };
    }
    if (j.includes("PURCHASE") || d.includes("PURCHASE")) {
      return {
        pasal: "Pasal 34, 35, 38 (Admin Purchase)",
        formulir: "—",
        roleErp: "PURCHASE",
        syarat: "—",
        kpi: "Ketepatan pengadaan barang, negosiasi pemasok & kepatuhan SOP ERP",
      };
    }
    if (d.includes("GUDANG") || d.includes("WAREHOUSE")) {
      return {
        pasal: "Pasal 34, 35, 39 (Admin Warehouse)",
        formulir: "F-07, F-11",
        roleErp: "WAREHOUSE",
        syarat: "—",
        kpi: "Akurasi pencatatan stok masuk/keluar & kesesuaian data ERP dengan fisik",
      };
    }
    return {
      pasal: "Pasal 34–36, 41 (Admin Sistem ERP)",
      formulir: "F-14",
      roleErp: "ADMIN",
      syarat: "—",
      kpi: "Ketepatan input data ERP, kepatuhan cross-check & kedisiplinan presensi",
    };
  }

  function renderKopSurat(logoUrl) {
    return `
      <div class="pkwt-kop">
        <div class="pkwt-kop-logo">
          <img src="${esc(logoUrl || "logokoboi.png")}" alt="PT. Kola Borasi Indonesia" crossorigin="anonymous">
        </div>
        <div class="pkwt-kop-text">
          <div class="pkwt-kop-company">PT. KOLA BORASI INDONESIA</div>
          <div class="pkwt-kop-addr">Jl. Arjuna IV Green Kartika Residence Blok EE NO.2, CIBINONG, KAB. BOGOR - JAWA BARAT, 16911</div>
          <div class="pkwt-kop-contact">
            <em>Email: <span class="pkwt-link">kolaborasindo88@gmail.com</span> | Telp: 0857-7444-4805 | Website: www.kolaborasi.id</em>
          </div>
        </div>
      </div>
    `;
  }

  function renderCheckbox(checked) {
    return checked
      ? `<span class="pkwt-chk pkwt-chk-on">☑</span>`
      : `<span class="pkwt-chk">☐</span>`;
  }

  function renderPkwtDocumentHtml(emp, contract, options = {}) {
    const c = contract || {};
    const e = emp || {};
    const includeAdminGuide = Boolean(options.includeAdminGuide);
    const logoUrl = options.logoUrl || "logokoboi.png";

    const tglSurat = formatTanggalIndo(c.tanggal_surat);
    const tglMulai = formatTanggalIndo(c.tanggal_mulai);
    const tglSelesai = formatTanggalIndo(c.tanggal_selesai);
    const durasi = Number(c.durasi_bulan) || 12;

    const upahPokok = Number(e.gaji) || 0;
    const tunjTetap = Number(c.tunjangan_tetap) || 0;
    const totalUpahTetap = upahPokok + tunjTetap;
    const tunjTidakTetap = Number(c.tunjangan_tidak_tetap) || 0;

    const jobRef = getDefaultJobRef(e.jabatan, e.dept);
    const roleErpVal = (c.role_erp || jobRef.roleErp || "Tidak ada").toUpperCase();
    const dasar = c.dasar_pkwt || "waktu_singkat";

    const fill = (val, dots = "………………………………………") =>
      val && String(val).trim() !== ""
        ? `<span class="pkwt-filled">${esc(String(val).trim())}</span>`
        : `<span class="pkwt-blank">${dots}</span>`;

    const pihak1Nama = (c.pihak_pertama_nama && c.pihak_pertama_nama.trim()) ? c.pihak_pertama_nama.trim() : "Ir. Jonara Aprilano Harefa";
    const pihak1Jabatan = (c.pihak_pertama_jabatan && c.pihak_pertama_jabatan.trim()) ? c.pihak_pertama_jabatan.trim() : "Direktur";

    const nomorDisplay = c.nomor_pkwt && c.nomor_pkwt.trim()
      ? `<span class="pkwt-filled">${esc(c.nomor_pkwt.trim())}</span>`
      : `……… /PKWT/KBI/ ……… /20……`;

    const isSigned = c.status === "SIGNED" && c.signature_data;
    const signedAtInfo = c.signed_at ? new Date(c.signed_at).toLocaleString("id-ID", {
      day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"
    }) + " WIB" : "";

    const totalPages = includeAdminGuide ? 9 : 8;

    const adminGuideSection = includeAdminGuide ? `
      <div class="pkwt-page pkwt-page-break pkwt-admin-guide-page">
        ${renderKopSurat(logoUrl)}
        <div class="pkwt-guide-title">LEMBAR PETUNJUK PENGISIAN</div>
        <div class="pkwt-guide-sub"><em>Untuk HR/Admin — lepaskan halaman ini sebelum Perjanjian ditandatangani</em></div>

        <table class="pkwt-table">
          <thead>
            <tr>
              <th style="width: 38px; text-align: center;">No.</th>
              <th>Yang harus dipastikan sebelum tanda tangan</th>
              <th style="width: 190px;">Dasar</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="text-align: center;">1</td>
              <td>Pekerjaan memang bersifat sementara/tidak tetap dan salah satu kotak di Pasal 2 ayat (1) dicentang. Untuk pekerjaan yang bersifat tetap, gunakan PKWTT (karyawan tetap), bukan PKWT.</td>
              <td>Pasal 59 UU 13/2003 jo. UU 6/2023; Pasal 4–5 PP 35/2021</td>
            </tr>
            <tr>
              <td style="text-align: center;">2</td>
              <td>Total masa kontrak termasuk semua perpanjangan tidak lebih dari 5 tahun.</td>
              <td>Pasal 8 PP 35/2021</td>
            </tr>
            <tr>
              <td style="text-align: center;">3</td>
              <td>Tidak ada klausul masa percobaan. Masa percobaan dalam PKWT batal demi hukum.</td>
              <td>Pasal 12 PP 35/2021</td>
            </tr>
            <tr>
              <td style="text-align: center;">4</td>
              <td>Upah pokok + tunjangan tetap ≥ UMK Kabupaten Bogor tahun berjalan; upah pokok ≥ 75% dari jumlah tersebut.</td>
              <td>PP 36/2021 sebagaimana diubah</td>
            </tr>
            <tr>
              <td style="text-align: center;">5</td>
              <td>Perjanjian dicatatkan secara daring paling lama 3 hari kerja setelah ditandatangani.</td>
              <td>Pasal 13 PP 35/2021</td>
            </tr>
            <tr>
              <td style="text-align: center;">6</td>
              <td>Karyawan didaftarkan BPJS Ketenagakerjaan &amp; BPJS Kesehatan sejak hari pertama bekerja.</td>
              <td>UU 24/2011</td>
            </tr>
            <tr>
              <td style="text-align: center;">7</td>
              <td>Karyawan sudah menerima Buku Saku Karyawan v2.2 dan menandatangani F-15.</td>
              <td>Pasal 8 Perjanjian</td>
            </tr>
            <tr>
              <td style="text-align: center;">8</td>
              <td>Uang kompensasi dianggarkan dan dibayar saat kontrak berakhir (termasuk bila berakhir lebih awal).</td>
              <td>Pasal 15–17 PP 35/2021</td>
            </tr>
            <tr>
              <td style="text-align: center;">9</td>
              <td>Dibuat rangkap 2, masing-masing bermeterai Rp10.000, setiap halaman diparaf kedua pihak.</td>
              <td>UU 10/2020 tentang Bea Meterai</td>
            </tr>
          </tbody>
        </table>

        <p class="pkwt-guide-note">
          <em>Dokumen ini adalah templat. Sebelum digunakan pertama kali, disarankan untuk ditinjau oleh HR atau konsultan hukum ketenagakerjaan, terutama bila terdapat perubahan peraturan setelah November 2026.</em>
        </p>

        <div class="pkwt-footer">PKWT PT. Kola Borasi Indonesia · Halaman 9 dari ${totalPages} · Khusus HR/Admin</div>
      </div>
    ` : "";

    return `
      <div class="pkwt-doc-root">
        <!-- BAGIAN UTAMA PERJANJIAN (PASAL 1 - 15) -->
        <div class="pkwt-page">
          ${renderKopSurat(logoUrl)}

          <div class="pkwt-title-block">
            <div class="pkwt-main-title">PERJANJIAN KERJA WAKTU TERTENTU</div>
            <div class="pkwt-nomor">Nomor: ${nomorDisplay}</div>
          </div>

          <p class="pkwt-p">
            Pada hari ini ${fill(tglSurat?.hari, "……………………")}, tanggal ${fill(tglSurat?.tgl, "……")} bulan ${fill(tglSurat?.bulan, "……………………")} tahun ${fill(tglSurat?.tahun, "……………")}, bertempat di Cibinong, Kabupaten Bogor, yang bertanda tangan di bawah ini:
          </p>

          <table class="pkwt-id-table">
            <tr><td class="lbl">Nama</td><td class="sep">:</td><td>${fill(pihak1Nama, "…………………………………………")}</td></tr>
            <tr><td class="lbl">Jabatan</td><td class="sep">:</td><td>${fill(pihak1Jabatan, "…………………………………………")}</td></tr>
            <tr><td class="lbl">Alamat</td><td class="sep">:</td><td>Jl. Arjuna IV, Green Kartika Residence Blok EE No. 2, Cibinong, Kab. Bogor, Jawa Barat 16911</td></tr>
          </table>
          <p class="pkwt-p">
            dalam hal ini bertindak untuk dan atas nama <strong>PT. Kola Borasi Indonesia</strong>, perusahaan yang bergerak di bidang distribusi produk FMCG, selanjutnya disebut <strong>PIHAK PERTAMA</strong>.
          </p>

          <table class="pkwt-id-table">
            <tr><td class="lbl">Nama lengkap</td><td class="sep">:</td><td>${fill(e.nama, "…………………………………………")}</td></tr>
            <tr><td class="lbl">NIK (KTP)</td><td class="sep">:</td><td>${fill(c.ktp_nik, "…………………………………………")}</td></tr>
            <tr><td class="lbl">Tempat, tanggal lahir / umur</td><td class="sep">:</td><td>${fill(c.ttl, "…………………………………………")} / ${fill(c.umur, "……")} tahun</td></tr>
            <tr><td class="lbl">Jenis kelamin</td><td class="sep">:</td><td>${fill(c.jenis_kelamin, "…………………………………………")}</td></tr>
            <tr><td class="lbl">Pendidikan terakhir</td><td class="sep">:</td><td>${fill(c.pendidikan, "…………………………………………")}</td></tr>
            <tr><td class="lbl">Alamat sesuai KTP</td><td class="sep">:</td><td>${fill(c.alamat_ktp, "…………………………………………")}</td></tr>
            <tr><td class="lbl">Alamat domisili</td><td class="sep">:</td><td>${fill(c.alamat_domisili, "…………………………………………")}</td></tr>
            <tr><td class="lbl">Nomor telepon</td><td class="sep">:</td><td>${fill(e.nomor_wa || e.no_wa || e.no_hp || e.telepon || c.no_telp, "…………………………………………")}</td></tr>
          </table>
          <p class="pkwt-p">
            dalam hal ini bertindak untuk dan atas nama diri sendiri, selanjutnya disebut <strong>PIHAK KEDUA</strong>.
          </p>
          <p class="pkwt-p"><strong>PIHAK PERTAMA</strong> dan <strong>PIHAK KEDUA</strong> secara bersama-sama disebut <strong>PARA PIHAK</strong>.</p>
          <p class="pkwt-p">Para Pihak terlebih dahulu menerangkan hal-hal sebagai berikut:</p>
          <ol class="pkwt-alpha-list">
            <li>Bahwa Perjanjian ini dibuat dengan berpedoman pada Undang-Undang Nomor 13 Tahun 2003 tentang Ketenagakerjaan sebagaimana diubah dengan Undang-Undang Nomor 6 Tahun 2023 tentang Penetapan Perppu Nomor 2 Tahun 2022 tentang Cipta Kerja menjadi Undang-Undang, Peraturan Pemerintah Nomor 35 Tahun 2021, dan Peraturan Pemerintah Nomor 36 Tahun 2021 tentang Pengupahan beserta perubahannya;</li>
            <li>Bahwa PIHAK PERTAMA memiliki Buku Saku Karyawan Nomor KB-BSK-001 Versi 2.2 yang berlaku sejak 10 November 2026 (selanjutnya disebut <strong>Buku Saku Karyawan</strong>) sebagai pedoman etos kerja, tata tertib, uraian tugas, dan standar operasional prosedur;</li>
            <li>Bahwa PIHAK PERTAMA membutuhkan tenaga kerja untuk pekerjaan yang menurut jenis, sifat, atau kegiatannya akan selesai dalam waktu tertentu sebagaimana disebutkan dalam Pasal 2, dan PIHAK KEDUA bersedia melaksanakannya.</li>
          </ol>
          <p class="pkwt-p">
            Berdasarkan hal-hal tersebut, Para Pihak sepakat mengikatkan diri dalam Perjanjian Kerja Waktu Tertentu (selanjutnya disebut <strong>Perjanjian</strong>) dengan ketentuan sebagai berikut:
          </p>

          <!-- PASAL 1 -->
          <div class="pkwt-pasal">PASAL 1<br>JABATAN DAN TUGAS</div>
          <ol class="pkwt-num-list">
            <li>PIHAK PERTAMA mempekerjakan PIHAK KEDUA sebagai ${fill(e.jabatan, "……………………………")} pada Divisi ${fill(e.dept, "……………………………")}, dengan Atasan Langsung ${fill(c.atasan_langsung, "……………………………")}.</li>
            <li>Uraian tugas, alur kerja harian, kewajiban pemeriksaan ulang (<em>cross-check</em>), dan indikator kinerja PIHAK KEDUA mengikuti Buku Saku Karyawan sesuai jabatannya, sebagaimana dirinci dalam Lampiran I.</li>
            <li>PIHAK PERTAMA dapat memberikan tugas lain yang wajar dan masih berkaitan dengan jabatan PIHAK KEDUA. Perubahan jabatan, tempat kerja, atau upah hanya sah apabila dituangkan dalam addendum tertulis yang ditandatangani Para Pihak.</li>
          </ol>

          <!-- PASAL 2 -->
          <div class="pkwt-pasal">PASAL 2<br>DASAR DAN JANGKA WAKTU PERJANJIAN</div>
          <ol class="pkwt-num-list">
            <li>Perjanjian ini didasarkan atas jangka waktu, untuk pekerjaan yang (beri tanda ✓ salah satu):
              <div class="pkwt-check-list">
                <div>${renderCheckbox(dasar === "waktu_singkat")} akan selesai dalam waktu yang tidak terlalu lama;</div>
                <div>${renderCheckbox(dasar === "musiman")} bersifat musiman atau untuk memenuhi peningkatan volume pekerjaan tertentu;</div>
                <div>${renderCheckbox(dasar === "produk_baru")} berhubungan dengan produk baru, kegiatan baru, atau produk tambahan yang masih dalam percobaan atau penjajakan; atau</div>
                <div>${renderCheckbox(dasar === "tidak_tetap")} jenis dan sifat atau kegiatannya bersifat tidak tetap, yaitu: ${dasar === "tidak_tetap" ? fill(c.dasar_pkwt_lain, "………………………………………….") : "…………………………………………."}</div>
              </div>
            </li>
            <li>Perjanjian berlaku selama ${fill(durasi, "……")} (${fill(angkaTerbilang(durasi), "……………")}) <strong>bulan</strong>, terhitung mulai tanggal ${fill(tglMulai?.lengkap, "……………………")} sampai dengan tanggal ${fill(tglSelesai?.lengkap, "……………………")}.</li>
            <li>Perjanjian ini <strong>tidak mensyaratkan masa percobaan kerja</strong>. Masa kerja PIHAK KEDUA dihitung sejak hari pertama bekerja.</li>
            <li>Perjanjian dapat diperpanjang berdasarkan kesepakatan tertulis Para Pihak, yang dibuat sebelum jangka waktu Perjanjian berakhir. Jangka waktu keseluruhan Perjanjian beserta perpanjangannya tidak melebihi 5 (lima) tahun.</li>
            <li>PIHAK PERTAMA mencatatkan Perjanjian ini pada kementerian yang menyelenggarakan urusan pemerintahan di bidang ketenagakerjaan secara daring paling lama 3 (tiga) hari kerja sejak penandatanganan, atau secara tertulis di dinas ketenagakerjaan Kabupaten Bogor paling lama 7 (tujuh) hari kerja apabila pencatatan daring belum tersedia.</li>
            <li>Apabila Perjanjian ini tidak memenuhi ketentuan peraturan perundang-undangan mengenai jenis pekerjaan, jangka waktu, atau perpanjangan PKWT, maka demi hukum hubungan kerja Para Pihak menjadi hubungan kerja waktu tidak tertentu (PKWTT).</li>
          </ol>

          <!-- PASAL 3 -->
          <div class="pkwt-pasal">PASAL 3<br>TEMPAT DAN WAKTU KERJA</div>
          <ol class="pkwt-num-list">
            <li>Tempat kerja PIHAK KEDUA adalah ${fill(c.tempat_kerja, "…………………………………")} PT. Kola Borasi Indonesia di Cibinong, Kabupaten Bogor, serta lokasi pengiriman atau penugasan yang ditetapkan PIHAK PERTAMA sesuai jabatannya.</li>
            <li>Waktu kerja adalah 40 (empat puluh) jam per minggu dalam 6 (enam) hari kerja, yaitu Senin sampai Jumat pukul 09.00–17.00 WIB dengan istirahat pukul 12.00–13.00 WIB, dan Sabtu pukul 09.00–14.00 WIB, sesuai Pasal 8 Buku Saku Karyawan.</li>
            <li>PIHAK PERTAMA dapat menetapkan pola shift atau jam kerja lain secara tertulis paling lambat 3 (tiga) hari sebelumnya, sepanjang tidak melebihi 40 (empat puluh) jam per minggu.</li>
            <li>PIHAK KEDUA wajib melakukan presensi masuk dan pulang dengan akunnya sendiri melalui aplikasi presensi resmi PIHAK PERTAMA. Keterlambatan dan ketidakhadiran diatur dalam Pasal 9 Buku Saku Karyawan.</li>
          </ol>

          <!-- PASAL 4 -->
          <div class="pkwt-pasal">PASAL 4<br>UPAH</div>
          <ol class="pkwt-num-list">
            <li>PIHAK KEDUA berhak atas upah setiap bulan dengan rincian sebagai berikut:
              <table class="pkwt-table" style="margin: 8px 0 10px;">
                <thead>
                  <tr>
                    <th>Komponen upah</th>
                    <th style="width: 220px;">Jumlah per bulan</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>a. Upah pokok</td>
                    <td><strong>${formatRp(upahPokok)}</strong></td>
                  </tr>
                  <tr>
                    <td>b. Tunjangan tetap: ${c.tunjangan_tetap_ket ? esc(c.tunjangan_tetap_ket) : "……………………………"}</td>
                    <td>${tunjTetap > 0 ? `<strong>${formatRp(tunjTetap)}</strong>` : "Rp ……………………………"}</td>
                  </tr>
                  <tr style="background: #f8fafc;">
                    <td><strong>Jumlah upah pokok + tunjangan tetap</strong></td>
                    <td><strong>${formatRp(totalUpahTetap)}</strong></td>
                  </tr>
                  <tr>
                    <td>c. Tunjangan tidak tetap: ${c.tunjangan_tidak_tetap_ket ? esc(c.tunjangan_tidak_tetap_ket) : "……………………"} (dibayar per hari hadir / sesuai ketentuan)</td>
                    <td>${tunjTidakTetap > 0 ? `${formatRp(tunjTidakTetap)} per ${esc(c.tunjangan_tidak_tetap_satuan || "hari hadir")}` : "Rp …………… per ……………"}</td>
                  </tr>
                </tbody>
              </table>
            </li>
            <li>Upah pokok paling sedikit 75% (tujuh puluh lima persen) dari jumlah upah pokok dan tunjangan tetap, dan jumlah upah pokok dan tunjangan tetap tidak lebih rendah dari upah minimum Kabupaten Bogor yang berlaku. Apabila upah minimum berubah, upah PIHAK KEDUA disesuaikan sekurang-kurangnya sama dengan upah minimum yang baru.</li>
            <li>Upah dibayarkan paling lambat tanggal ${fill(c.tanggal_bayar || 28, "………")} setiap bulan melalui transfer ke rekening bank atas nama PIHAK KEDUA, disertai slip upah yang memuat rincian upah dan potongan. Keterlambatan pembayaran upah dikenai denda sesuai peraturan perundang-undangan.</li>
            <li>Pajak Penghasilan Pasal 21 atas upah PIHAK KEDUA dipotong dan disetorkan oleh PIHAK PERTAMA sesuai ketentuan perpajakan.</li>
            <li>Pemotongan upah selain untuk pajak dan iuran jaminan sosial hanya dapat dilakukan untuk hal yang diatur peraturan perundang-undangan dan berdasarkan persetujuan tertulis PIHAK KEDUA, dengan jumlah keseluruhan potongan tidak melebihi batas yang ditetapkan peraturan perundang-undangan.</li>
            <li>PIHAK PERTAMA menyediakan seragam, kartu identitas, alat pelindung diri, dan perlengkapan kerja tanpa memungut biaya dari PIHAK KEDUA.</li>
          </ol>

          <!-- PASAL 5 -->
          <div class="pkwt-pasal">PASAL 5<br>KERJA LEMBUR</div>
          <ol class="pkwt-num-list">
            <li>Kerja lembur hanya dilaksanakan atas perintah tertulis PIHAK PERTAMA melalui Surat Perintah Lembur (F-12) dan dengan persetujuan PIHAK KEDUA, kecuali dalam keadaan darurat sebagaimana diatur Pasal 11.6 Buku Saku Karyawan.</li>
            <li>Kerja lembur paling lama 4 (empat) jam dalam 1 (satu) hari dan 18 (delapan belas) jam dalam 1 (satu) minggu, tidak termasuk kerja lembur pada hari istirahat mingguan atau hari libur resmi.</li>
            <li>PIHAK PERTAMA wajib membayar upah kerja lembur sesuai peraturan perundang-undangan, memberikan kesempatan istirahat secukupnya, dan memberikan makanan dan minuman paling sedikit 1.400 (seribu empat ratus) kilokalori untuk kerja lembur 4 (empat) jam atau lebih, yang tidak dapat diganti dengan uang.</li>
          </ol>

          <!-- PASAL 6 -->
          <div class="pkwt-pasal">PASAL 6<br>WAKTU ISTIRAHAT, IZIN, DAN CUTI</div>
          <ol class="pkwt-num-list">
            <li>PIHAK KEDUA berhak atas istirahat antara jam kerja, istirahat mingguan 1 (satu) hari, dan libur pada hari libur resmi.</li>
            <li>PIHAK KEDUA berhak atas cuti tahunan 12 (dua belas) hari kerja setelah bekerja 12 (dua belas) bulan secara terus-menerus, termasuk masa kerja yang dicapai melalui perpanjangan Perjanjian.</li>
            <li>PIHAK KEDUA berhak atas izin dengan upah penuh dalam hal sakit dengan keterangan dokter, izin khusus karena alasan penting, menjalankan ibadah yang diwajibkan agamanya, serta hak istirahat melahirkan, keguguran, dan hak terkait haid bagi pekerja perempuan, sesuai peraturan perundang-undangan.</li>
            <li>Tata cara pengajuan izin, sakit, dan cuti mengikuti Pasal 10 Buku Saku Karyawan.</li>
          </ol>

          <!-- PASAL 7 -->
          <div class="pkwt-pasal">PASAL 7<br>JAMINAN SOSIAL DAN TUNJANGAN HARI RAYA</div>
          <ol class="pkwt-num-list">
            <li>PIHAK PERTAMA wajib mendaftarkan PIHAK KEDUA sebagai peserta program BPJS Ketenagakerjaan (Jaminan Kecelakaan Kerja, Jaminan Kematian, Jaminan Hari Tua, Jaminan Pensiun, dan Jaminan Kehilangan Pekerjaan sesuai ketentuan) dan BPJS Kesehatan, dengan pembayaran iuran sesuai porsi masing-masing pihak menurut peraturan perundang-undangan.</li>
            <li>PIHAK KEDUA yang telah bekerja paling sedikit 1 (satu) bulan secara terus-menerus berhak atas Tunjangan Hari Raya Keagamaan, yang dibayarkan paling lambat 7 (tujuh) hari sebelum hari raya keagamaan, dengan besaran sesuai peraturan perundang-undangan (proporsional untuk masa kerja kurang dari 12 bulan).</li>
          </ol>

          <!-- PASAL 8 -->
          <div class="pkwt-pasal">PASAL 8<br>KEWAJIBAN DAN TATA TERTIB</div>
          <ol class="pkwt-num-list">
            <li>PIHAK KEDUA menyatakan telah menerima, membaca, dan memahami Buku Saku Karyawan, serta bersedia mematuhinya. Buku Saku Karyawan merupakan bagian yang tidak terpisahkan dari Perjanjian ini.</li>
            <li>PIHAK KEDUA menandatangani Lembar Pernyataan Komitmen (F-15) bersamaan dengan penandatanganan Perjanjian ini.</li>
            <li>Tanpa mengurangi ketentuan lain dalam Buku Saku Karyawan, PIHAK KEDUA dilarang:
              <ol class="pkwt-alpha-list">
                <li>mengemudikan armada atau bekerja dalam keadaan mabuk atau di bawah pengaruh alkohol, narkotika, atau obat yang menurunkan kesadaran (Pasal 17.1, 18.3, dan 18.7 Buku Saku Karyawan);</li>
                <li>membawa pulang, menggandakan, atau menyerahkan kunci armada kepada orang lain tanpa izin tertulis (Pasal 27.3);</li>
                <li>menitipkan presensi, melakukan presensi untuk orang lain, atau memanipulasi data presensi (Pasal 9.2);</li>
                <li>berbagi akun Sistem ERP atau menggunakan akun milik orang lain (Pasal 14.1);</li>
                <li>memalsukan dokumen atau data, menerima gratifikasi, atau mengambil barang maupun uang PIHAK PERTAMA tanpa hak (Pasal 16).</li>
              </ol>
            </li>
            <li>Perubahan atau revisi Buku Saku Karyawan berlaku bagi PIHAK KEDUA setelah disosialisasikan, sepanjang tidak mengurangi hak PIHAK KEDUA dalam Perjanjian ini dan peraturan perundang-undangan.</li>
            <li>PIHAK PERTAMA wajib memperlakukan PIHAK KEDUA secara adil, tanpa diskriminasi, serta menyediakan lingkungan kerja yang aman dan bebas dari pelecehan dan intimidasi.</li>
          </ol>

          <!-- PASAL 9 -->
          <div class="pkwt-pasal">PASAL 9<br>KESELAMATAN KERJA DAN ASET PERUSAHAAN</div>
          <ol class="pkwt-num-list">
            <li>PIHAK KEDUA wajib menaati ketentuan keselamatan dan kesehatan kerja serta menggunakan alat pelindung diri sesuai area kerja (Pasal 18 Buku Saku Karyawan).</li>
            <li>PIHAK KEDUA berhak menolak bekerja atau mengemudi dalam kondisi yang membahayakan keselamatan, termasuk kendaraan yang tidak laik jalan. Penolakan atas dasar tersebut bukan merupakan pelanggaran.</li>
            <li>PIHAK KEDUA wajib menjaga aset PIHAK PERTAMA yang dipercayakan kepadanya dan segera melaporkan setiap kerusakan atau kehilangan.</li>
            <li>Penggantian kerugian oleh PIHAK KEDUA hanya dapat dilakukan apabila terbukti ada unsur kesengajaan atau kelalaian berat melalui pemeriksaan, dituangkan dalam kesepakatan tertulis, dan pembayarannya tunduk pada batas pemotongan upah menurut peraturan perundang-undangan.</li>
          </ol>

          <!-- PASAL 10 -->
          <div class="pkwt-pasal">PASAL 10<br>KERAHASIAAN DAN KONFLIK KEPENTINGAN</div>
          <ol class="pkwt-num-list">
            <li>PIHAK KEDUA wajib merahasiakan informasi PIHAK PERTAMA, antara lain harga beli, margin, data keuangan, data pemasok, dan data pelanggan, baik selama maupun setelah berakhirnya Perjanjian.</li>
            <li>Selama Perjanjian berlaku, PIHAK KEDUA tidak bekerja pada perusahaan distribusi FMCG lain tanpa izin tertulis PIHAK PERTAMA, dan wajib mengungkapkan secara tertulis apabila memiliki hubungan usaha atau keluarga dengan pemasok atau pelanggan PIHAK PERTAMA.</li>
            <li>Pada saat Perjanjian berakhir, PIHAK KEDUA wajib mengembalikan seluruh dokumen, data, perangkat, kunci, dan aset lain milik PIHAK PERTAMA.</li>
          </ol>

          <!-- PASAL 11 -->
          <div class="pkwt-pasal">PASAL 11<br>PENILAIAN KINERJA, SANKSI, DAN PENGHARGAAN</div>
          <ol class="pkwt-num-list">
            <li>PIHAK PERTAMA menilai kinerja PIHAK KEDUA paling sedikit 2 (dua) kali dalam setahun berdasarkan indikator jabatan dan indikator etos kerja dalam Buku Saku Karyawan, dan hasilnya disampaikan kepada PIHAK KEDUA.</li>
            <li>Pelanggaran tata tertib ditangani menurut tingkat pelanggaran dan prosedur dalam Pasal 42 dan 43 Buku Saku Karyawan. Sebelum sanksi dijatuhkan, PIHAK KEDUA berhak memberikan penjelasan dan berhak mengajukan keberatan tertulis.</li>
            <li>Surat Peringatan berlaku paling lama 6 (enam) bulan. Sanksi tidak boleh berupa denda yang dipotong dari upah di luar ketentuan Pasal 4 ayat (5) Perjanjian ini.</li>
            <li>PIHAK KEDUA berhak atas penghargaan sebagaimana diatur dalam Pasal 44 Buku Saku Karyawan.</li>
          </ol>

          <!-- PASAL 12 -->
          <div class="pkwt-pasal">PASAL 12<br>BERAKHIRNYA PERJANJIAN</div>
          <ol class="pkwt-num-list">
            <li>Perjanjian berakhir apabila:
              <ol class="pkwt-alpha-list">
                <li>jangka waktu sebagaimana dimaksud dalam Pasal 2 ayat (2) telah berakhir;</li>
                <li>PIHAK KEDUA meninggal dunia;</li>
                <li>adanya putusan pengadilan dan/atau putusan lembaga penyelesaian perselisihan hubungan industrial yang telah mempunyai kekuatan hukum tetap; atau</li>
                <li>terjadi pemutusan hubungan kerja karena alasan dan sesuai prosedur yang diatur peraturan perundang-undangan, termasuk pelanggaran yang diatur dalam Perjanjian ini dan Buku Saku Karyawan.</li>
              </ol>
            </li>
            <li>Perjanjian tidak berakhir karena meninggalnya pimpinan PIHAK PERTAMA atau beralihnya hak atas perusahaan.</li>
            <li>Apabila salah satu pihak mengakhiri hubungan kerja sebelum berakhirnya jangka waktu Perjanjian, bukan karena alasan pada ayat (1) huruf b sampai d, pihak yang mengakhiri wajib membayar ganti rugi kepada pihak lainnya sebesar upah PIHAK KEDUA sampai batas waktu berakhirnya jangka waktu Perjanjian.</li>
            <li>PIHAK KEDUA yang hendak mengakhiri Perjanjian lebih awal mengajukan pemberitahuan tertulis paling lambat 30 (tiga puluh) hari sebelumnya dan menyelesaikan serah terima pekerjaan, aset, kunci, serta akun Sistem ERP.</li>
          </ol>

          <!-- PASAL 13 -->
          <div class="pkwt-pasal">PASAL 13<br>UANG KOMPENSASI</div>
          <ol class="pkwt-num-list">
            <li>Pada saat Perjanjian berakhir, PIHAK PERTAMA wajib membayar uang kompensasi kepada PIHAK KEDUA yang telah bekerja paling sedikit 1 (satu) bulan secara terus-menerus.</li>
            <li>Besarnya uang kompensasi adalah: <strong>(masa kerja dalam bulan ÷ 12) × 1 (satu) bulan upah</strong>, dengan dasar perhitungan upah pokok ditambah tunjangan tetap.</li>
            <li>Apabila Perjanjian diperpanjang, uang kompensasi dibayarkan pada saat berakhirnya jangka waktu Perjanjian sebelum perpanjangan, dan uang kompensasi berikutnya dibayarkan pada saat berakhirnya jangka waktu perpanjangan.</li>
            <li>Apabila salah satu pihak mengakhiri hubungan kerja sebelum berakhirnya jangka waktu Perjanjian, PIHAK PERTAMA tetap wajib membayar uang kompensasi yang dihitung berdasarkan jangka waktu Perjanjian yang telah dilaksanakan PIHAK KEDUA.</li>
          </ol>

          <!-- PASAL 14 -->
          <div class="pkwt-pasal">PASAL 14<br>PENYELESAIAN PERSELISIHAN</div>
          <ol class="pkwt-num-list">
            <li>Perselisihan yang timbul dari Perjanjian ini diselesaikan terlebih dahulu secara musyawarah melalui jalur keluhan berjenjang dalam Pasal 45 Buku Saku Karyawan dan perundingan bipartit paling lama 30 (tiga puluh) hari kerja.</li>
            <li>Apabila perundingan bipartit tidak mencapai kesepakatan, Para Pihak menyelesaikannya melalui mediasi atau konsiliasi pada dinas ketenagakerjaan Kabupaten Bogor dan selanjutnya Pengadilan Hubungan Industrial yang berwenang, sesuai Undang-Undang Nomor 2 Tahun 2004 tentang Penyelesaian Perselisihan Hubungan Industrial.</li>
          </ol>

          <!-- PASAL 15 -->
          <div class="pkwt-pasal">PASAL 15<br>KETENTUAN PENUTUP</div>
          <ol class="pkwt-num-list">
            <li>Hal-hal yang belum diatur dalam Perjanjian ini tunduk pada Buku Saku Karyawan dan peraturan perundang-undangan di bidang ketenagakerjaan. Apabila terdapat ketentuan dalam Perjanjian ini atau Buku Saku Karyawan yang lebih rendah dari ketentuan peraturan perundang-undangan, maka yang berlaku adalah peraturan perundang-undangan.</li>
            <li>Apabila terdapat perbedaan antara Perjanjian ini dan Buku Saku Karyawan, berlaku ketentuan yang lebih menguntungkan PIHAK KEDUA.</li>
            <li>Perubahan atas Perjanjian ini hanya sah apabila dibuat secara tertulis dalam addendum yang ditandatangani Para Pihak.</li>
            <li>Perjanjian ini dibuat dalam Bahasa Indonesia dan huruf Latin, dalam rangkap 2 (dua) asli yang masing-masing bermeterai cukup dan mempunyai kekuatan hukum yang sama, 1 (satu) untuk PIHAK PERTAMA dan 1 (satu) untuk PIHAK KEDUA.</li>
            <li>Para Pihak menandatangani Perjanjian ini dalam keadaan sadar, sehat jasmani dan rohani, serta tanpa paksaan dari pihak mana pun.</li>
          </ol>

          <!-- BLOK TANDA TANGAN -->
          <div class="pkwt-sign-date">
            Cibinong, ${fill(tglSurat?.lengkap, "……………………………… 20……")}
          </div>
          <div class="pkwt-sign-grid">
            <div class="pkwt-sign-col">
              <div class="pkwt-sign-party">PIHAK PERTAMA</div>
              <div class="pkwt-sign-org">PT. Kola Borasi Indonesia</div>
              <div class="pkwt-digital-sig-wrap">
                <img src="${esc(options.directorSigUrl || "ttd-direktur-kbi.png")}" alt="Tanda Tangan Direktur" class="pkwt-digital-sig-img" crossorigin="anonymous">
                <div class="pkwt-digital-sig-stamp" style="color: #475569;">Ditandatangani oleh Pihak Pertama</div>
              </div>
              <div class="pkwt-sign-line">( ${fill(pihak1Nama, "…………………………………………")} )</div>
              <div class="pkwt-sign-role">Jabatan: ${fill(pihak1Jabatan, "………………………")}</div>
            </div>
            <div class="pkwt-sign-col">
              <div class="pkwt-sign-party">PIHAK KEDUA</div>
              <div class="pkwt-sign-org">Karyawan</div>
              ${isSigned ? `
                <div class="pkwt-digital-sig-wrap">
                  <img src="${c.signature_data}" alt="Tanda Tangan Karyawan" class="pkwt-digital-sig-img">
                  <div class="pkwt-digital-sig-stamp">Ditandatangani digital · ${esc(signedAtInfo)}</div>
                </div>
              ` : `
                <div class="pkwt-meterai">Meterai Rp10.000</div>
              `}
              <div class="pkwt-sign-line">( ${fill(c.signed_name || e.nama, "…………………………………………")} )</div>
              <div class="pkwt-sign-role">Nama jelas</div>
            </div>
          </div>

          <div class="pkwt-footer">PKWT PT. Kola Borasi Indonesia · Halaman 1–7 dari ${totalPages} · Paraf: Pihak Pertama …… Pihak Kedua ……</div>
        </div>

        <!-- LAMPIRAN I -->
        <div class="pkwt-page pkwt-page-break">
          ${renderKopSurat(logoUrl)}
          <div class="pkwt-title-block" style="margin-bottom: 12px;">
            <div class="pkwt-main-title" style="text-decoration: none;">LAMPIRAN I</div>
            <div class="pkwt-nomor">Perjanjian Kerja Waktu Tertentu Nomor: ${nomorDisplay}</div>
            <div class="pkwt-lampiran-sub">RINCIAN JABATAN DAN RUJUKAN BUKU SAKU KARYAWAN</div>
          </div>

          <table class="pkwt-table" style="margin-bottom: 14px;">
            <tbody>
              <tr><td style="width: 220px; font-weight: 700; background: #f8fafc;">Nama karyawan</td><td>${esc(e.nama || "")}</td></tr>
              <tr><td style="font-weight: 700; background: #f8fafc;">Jabatan / Divisi</td><td>${esc([e.jabatan, e.dept].filter(Boolean).join(" / "))}</td></tr>
              <tr><td style="font-weight: 700; background: #f8fafc;">Atasan Langsung</td><td>${esc(c.atasan_langsung || "")}</td></tr>
              <tr><td style="font-weight: 700; background: #f8fafc;">Rujukan uraian tugas di Buku Saku</td><td>${esc(jobRef.pasal)}</td></tr>
              <tr>
                <td style="font-weight: 700; background: #f8fafc;">Role Sistem ERP (bila ada)</td>
                <td>
                  ${renderCheckbox(roleErpVal === "MANAJEMEN")} MANAJEMEN &nbsp;
                  ${renderCheckbox(roleErpVal === "ADMIN")} ADMIN &nbsp;
                  ${renderCheckbox(roleErpVal === "FINANCE")} FINANCE &nbsp;
                  ${renderCheckbox(roleErpVal === "PURCHASE")} PURCHASE &nbsp;
                  ${renderCheckbox(roleErpVal === "WAREHOUSE")} WAREHOUSE &nbsp;
                  ${renderCheckbox(roleErpVal === "SALES")} SALES &nbsp;
                  ${renderCheckbox(roleErpVal === "LAIN-LAIN")} LAIN-LAIN &nbsp;
                  ${renderCheckbox(roleErpVal === "TIDAK ADA" || !["MANAJEMEN","ADMIN","FINANCE","PURCHASE","WAREHOUSE","SALES","LAIN-LAIN"].includes(roleErpVal))} Tidak ada
                </td>
              </tr>
              <tr><td style="font-weight: 700; background: #f8fafc;">Formulir yang menjadi tanggung jawabnya</td><td>${esc(c.lampiran_formulir || jobRef.formulir)}</td></tr>
              <tr><td style="font-weight: 700; background: #f8fafc;">Indikator kinerja utama</td><td>${esc(c.lampiran_kpi || jobRef.kpi)}</td></tr>
              <tr><td style="font-weight: 700; background: #f8fafc;">Persyaratan khusus jabatan</td><td>${esc(c.lampiran_syarat_khusus || jobRef.syarat || "(mis. SIM sesuai golongan armada, masih berlaku)")}</td></tr>
            </tbody>
          </table>

          <p class="pkwt-p" style="font-weight: 600; margin-bottom: 6px;">Rujukan cepat uraian tugas per jabatan dalam Buku Saku Karyawan KB-BSK-001 Versi 2.2:</p>
          <table class="pkwt-table pkwt-table-compact">
            <thead>
              <tr>
                <th>Jabatan</th>
                <th>Pasal Buku Saku</th>
                <th>Formulir</th>
                <th>Syarat khusus</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>Pengemudi</td><td>18.3, 18.7, 21, 25, 27, 33.4</td><td>F-01, F-02, F-03, F-06, F-16</td><td>SIM sesuai golongan armada</td></tr>
              <tr><td>Helper / Kenek</td><td>18.2, 33.5</td><td>—</td><td>—</td></tr>
              <tr><td>Quality Checker</td><td>29–32, 33.6</td><td>F-07 s.d. F-10</td><td>—</td></tr>
              <tr><td>Koordinator Logistik</td><td>21–23, 33.7</td><td>F-05, F-06</td><td>—</td></tr>
              <tr><td>Koordinator Gudang</td><td>30.2, 33.8</td><td>F-11</td><td>—</td></tr>
              <tr><td>Koordinator Armada / Mekanik</td><td>25–28, 33.9</td><td>F-01, F-03, F-04, F-16</td><td>—</td></tr>
              <tr><td>Admin Sistem (ERP)</td><td>34–36, 41</td><td>F-14</td><td>—</td></tr>
              <tr><td>Finance</td><td>34, 35, 37, 41</td><td>F-14</td><td>—</td></tr>
              <tr><td>Admin Purchase</td><td>34, 35, 38</td><td>—</td><td>—</td></tr>
              <tr><td>Admin Warehouse</td><td>34, 35, 39</td><td>F-07, F-11</td><td>—</td></tr>
              <tr><td>Sales</td><td>34, 35, 40, 41.1</td><td>F-14</td><td>—</td></tr>
            </tbody>
          </table>

          <table class="pkwt-paraf-table">
            <tr>
              <th>Paraf PIHAK PERTAMA</th>
              <th>Paraf PIHAK KEDUA</th>
            </tr>
            <tr>
              <td><img src="${esc(options.directorSigUrl || "ttd-direktur-kbi.png")}" alt="Paraf Direktur" crossorigin="anonymous" style="max-height: 40px; max-width: 120px; object-fit: contain;"></td>
              <td>${isSigned ? `<img src="${c.signature_data}" alt="Paraf" style="max-height: 44px; max-width: 140px; object-fit: contain;">` : ""}</td>
            </tr>
          </table>

          <div class="pkwt-footer">PKWT PT. Kola Borasi Indonesia · Halaman 8 dari ${totalPages} · Paraf: Pihak Pertama …… Pihak Kedua ……</div>
        </div>

        ${adminGuideSection}
      </div>
    `;
  }

  function getPkwtDocumentStyles() {
    return `
      .pkwt-doc-root {
        font-family: "Times New Roman", "Liberation Serif", Georgia, serif;
        color: #111827;
        font-size: 13px;
        line-height: 1.55;
      }
      .pkwt-page {
        background: #ffffff;
        padding: 28px 32px;
        border-radius: 12px;
        border: 1px solid #e2e8f0;
        margin-bottom: 18px;
        box-shadow: 0 4px 16px rgba(15, 23, 42, 0.06);
      }
      .pkwt-kop {
        display: flex;
        align-items: center;
        gap: 16px;
        border-bottom: 2.5px solid #1e293b;
        padding-bottom: 10px;
        margin-bottom: 16px;
      }
      .pkwt-kop-logo img {
        width: 68px;
        height: 68px;
        object-fit: contain;
      }
      .pkwt-kop-text {
        flex: 1;
        text-align: right;
      }
      .pkwt-kop-company {
        font-family: "Outfit", Arial, sans-serif;
        font-size: 20px;
        font-weight: 900;
        color: #0f172a;
        letter-spacing: 0.4px;
      }
      .pkwt-kop-addr {
        font-size: 10.5px;
        color: #334155;
        margin-top: 2px;
      }
      .pkwt-kop-contact {
        font-size: 11px;
        color: #1e293b;
        margin-top: 2px;
      }
      .pkwt-link {
        color: #2563eb;
        text-decoration: underline;
      }
      .pkwt-title-block {
        text-align: center;
        margin-bottom: 14px;
      }
      .pkwt-main-title {
        font-family: Arial, sans-serif;
        font-size: 15px;
        font-weight: 800;
        text-decoration: underline;
        letter-spacing: 0.4px;
        color: #0f172a;
      }
      .pkwt-nomor {
        font-size: 12.5px;
        margin-top: 3px;
        color: #1e293b;
      }
      .pkwt-lampiran-sub {
        font-family: Arial, sans-serif;
        font-size: 13px;
        font-weight: 800;
        margin-top: 4px;
      }
      .pkwt-p {
        margin: 0 0 8px;
        text-align: justify;
      }
      .pkwt-filled {
        font-weight: 700;
        color: #0f172a;
      }
      .pkwt-blank {
        color: #64748b;
      }
      .pkwt-id-table {
        width: 100%;
        border-collapse: collapse;
        margin: 6px 0 8px 14px;
      }
      .pkwt-id-table td {
        padding: 2px 4px;
        vertical-align: top;
      }
      .pkwt-id-table td.lbl {
        width: 185px;
      }
      .pkwt-id-table td.sep {
        width: 14px;
      }
      .pkwt-pasal {
        text-align: center;
        font-family: Arial, sans-serif;
        font-size: 12.5px;
        font-weight: 800;
        margin: 14px 0 6px;
        color: #0f172a;
        line-height: 1.35;
      }
      .pkwt-num-list {
        margin: 0 0 8px 22px;
        padding: 0;
      }
      .pkwt-num-list > li {
        margin-bottom: 5px;
        text-align: justify;
      }
      .pkwt-alpha-list {
        list-style-type: lower-alpha;
        margin: 4px 0 6px 22px;
        padding: 0;
      }
      .pkwt-alpha-list > li {
        margin-bottom: 4px;
        text-align: justify;
      }
      .pkwt-check-list {
        margin: 6px 0 6px 14px;
      }
      .pkwt-check-list > div {
        margin-bottom: 3px;
      }
      .pkwt-chk {
        font-size: 14px;
        margin-right: 4px;
      }
      .pkwt-chk-on {
        color: #15803d;
        font-weight: 800;
      }
      .pkwt-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
      }
      .pkwt-table th {
        background: #2c3e2d;
        color: #ffffff;
        padding: 7px 9px;
        text-align: left;
        border: 1px solid #334155;
        font-family: Arial, sans-serif;
        font-size: 11.5px;
      }
      .pkwt-table td {
        padding: 6px 9px;
        border: 1px solid #94a3b8;
        vertical-align: top;
      }
      .pkwt-table-compact td, .pkwt-table-compact th {
        padding: 4.5px 7px;
        font-size: 11px;
      }
      .pkwt-sign-date {
        text-align: right;
        margin: 20px 10px 12px;
      }
      .pkwt-sign-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 24px;
        text-align: center;
        margin-bottom: 18px;
      }
      .pkwt-sign-party {
        font-weight: 800;
        font-family: Arial, sans-serif;
        font-size: 12.5px;
      }
      .pkwt-sign-org {
        font-weight: 700;
        font-size: 12px;
        margin-bottom: 8px;
      }
      .pkwt-meterai {
        height: 64px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #94a3b8;
        font-style: italic;
        font-size: 11px;
      }
      .pkwt-digital-sig-wrap {
        min-height: 64px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 4px 0;
      }
      .pkwt-digital-sig-img {
        max-height: 58px;
        max-width: 190px;
        object-fit: contain;
      }
      .pkwt-digital-sig-stamp {
        font-family: Arial, sans-serif;
        font-size: 9.5px;
        color: #15803d;
        font-weight: 700;
        margin-top: 2px;
      }
      .pkwt-sign-line {
        font-weight: 700;
        margin-top: 4px;
      }
      .pkwt-sign-role {
        font-size: 11.5px;
        color: #334155;
      }
      .pkwt-paraf-table {
        width: 320px;
        margin: 18px auto 12px;
        border-collapse: collapse;
        text-align: center;
        font-size: 11.5px;
      }
      .pkwt-paraf-table th, .pkwt-paraf-table td {
        border: 1px solid #64748b;
        padding: 6px;
      }
      .pkwt-paraf-table td {
        height: 54px;
        vertical-align: middle;
      }
      .pkwt-guide-title {
        text-align: center;
        font-family: Arial, sans-serif;
        font-size: 15px;
        font-weight: 900;
        color: #c2410c;
        margin-bottom: 4px;
      }
      .pkwt-guide-sub {
        text-align: center;
        font-size: 12px;
        color: #475569;
        margin-bottom: 14px;
      }
      .pkwt-guide-note {
        margin-top: 12px;
        font-size: 11.5px;
        color: #334155;
      }
      .pkwt-footer {
        margin-top: 16px;
        padding-top: 8px;
        border-top: 1px solid #e2e8f0;
        text-align: center;
        font-family: Arial, sans-serif;
        font-size: 10px;
        color: #64748b;
      }
      .pkwt-page-break {
        page-break-before: always;
        break-before: page;
      }
      @media (max-width: 640px) {
        .pkwt-page { padding: 16px 14px; }
        .pkwt-kop { flex-direction: column; text-align: center; }
        .pkwt-kop-text { text-align: center; }
        .pkwt-id-table { margin-left: 0; }
        .pkwt-id-table td.lbl { width: 130px; }
        .pkwt-sign-grid { grid-template-columns: 1fr; gap: 18px; }
      }
    `;
  }

  async function downloadPkwtPdf(emp, contract, options = {}) {
    const htmlBody = renderPkwtDocumentHtml(emp, contract, options);
    const filename = `PKWT_KBI_${String(emp?.nama || "Karyawan").replace(/[^a-zA-Z0-9]+/g, "_")}.pdf`;

    if (typeof html2pdf === "undefined") {
      printPkwtDocument(emp, contract, options);
      return;
    }

    // Simpan posisi scroll agar html2canvas menangkap dari koordinat (0, 0) dengan sempurna
    const prevScrollX = window.scrollX || window.pageXOffset || 0;
    const prevScrollY = window.scrollY || window.pageYOffset || 0;

    // Overlay loading agar tampilan rapi selama proses render PDF berlangsung
    const backdrop = document.createElement("div");
    backdrop.style.cssText =
      "position:fixed;inset:0;z-index:999999;background:rgba(15,23,42,0.82);display:flex;align-items:center;justify-content:center;color:#fff;font-family:Outfit,Arial,sans-serif;font-weight:700;font-size:15px;";
    backdrop.innerHTML = `<div style="background:#1e293b;padding:18px 26px;border-radius:14px;border:1px solid rgba(255,255,255,0.15);box-shadow:0 20px 50px rgba(0,0,0,0.45);">Menyiapkan file PDF PKWT... Mohon tunggu sebentar</div>`;

    // Wrapper harus berada di koordinat (0,0) dalam dokumen agar html2canvas TIDAK menghasilkan halaman putih kosong
    const wrapper = document.createElement("div");
    wrapper.style.cssText =
      "position:absolute;top:0;left:0;width:760px;background:#ffffff;z-index:999990;padding:0;margin:0;";
    wrapper.innerHTML = `
      <style>
        ${getPkwtDocumentStyles()}
        .pkwt-page { border: none !important; box-shadow: none !important; margin: 0 !important; padding: 10px 16px !important; border-radius: 0 !important; }
      </style>
      ${htmlBody}
    `;

    document.body.appendChild(wrapper);
    document.body.appendChild(backdrop);
    window.scrollTo(0, 0);

    // Tunggu seluruh gambar (logo & tanda tangan digital) selesai dimuat
    const imgs = Array.from(wrapper.querySelectorAll("img"));
    await Promise.all(
      imgs.map((img) => {
        if (img.complete && img.naturalWidth > 0) return Promise.resolve();
        return new Promise((resolve) => {
          img.onload = resolve;
          img.onerror = resolve;
          setTimeout(resolve, 2500);
        });
      })
    );

    try {
      await html2pdf()
        .set({
          margin: [10, 10, 10, 10],
          filename,
          image: { type: "jpeg", quality: 0.95 },
          html2canvas: {
            scale: 2,
            useCORS: true,
            allowTaint: true,
            scrollX: 0,
            scrollY: 0,
            windowWidth: 794,
            backgroundColor: "#ffffff",
            logging: false,
          },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          pagebreak: {
            mode: ["css", "legacy"],
            before: ".pkwt-page-break",
            avoid: ["tr", ".pkwt-sign-grid", ".pkwt-paraf-table"],
          },
        })
        .from(wrapper)
        .save();
    } catch (err) {
      console.error("Gagal generate PDF PKWT:", err);
      printPkwtDocument(emp, contract, options);
    } finally {
      wrapper.remove();
      backdrop.remove();
      window.scrollTo(prevScrollX, prevScrollY);
    }
  }

  function printPkwtDocument(emp, contract, options = {}) {
    const htmlBody = renderPkwtDocumentHtml(emp, contract, options);
    const win = window.open("", "_blank");
    if (!win) {
      alert("Pop-up diblokir browser. Harap izinkan pop-up untuk mencetak PKWT.");
      return;
    }
    win.document.write(`
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="UTF-8">
        <title>PKWT - ${esc(emp?.nama || "PT. Kola Borasi Indonesia")}</title>
        <style>
          body { margin: 0; padding: 12px; background: #fff; }
          ${getPkwtDocumentStyles()}
          .pkwt-page { border: none; box-shadow: none; margin: 0; padding: 8px 14px; }
          @media print {
            body { padding: 0; }
            @page { size: A4 portrait; margin: 12mm; }
          }
        </style>
      </head>
      <body>
        ${htmlBody}
        <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 350); };</script>
      </body>
      </html>
    `);
    win.document.close();
  }

  global.PKWT_ENGINE = {
    renderPkwtDocumentHtml,
    getPkwtDocumentStyles,
    getDefaultJobRef,
    downloadPkwtPdf,
    printPkwtDocument,
  };
})(window);
