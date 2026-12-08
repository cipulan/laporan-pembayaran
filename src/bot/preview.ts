/**
 * Halaman preview HTML per nota (Opsi 2).
 *
 * Satu file .html di-upload ke bucket R2 yang sama dengan PDF-nya, dan link
 * inilah yang dikirim ke WhatsApp — bukan URL .pdf langsung. WhatsApp membaca
 * og:title / og:description / og:image dari file ini untuk kartu preview,
 * dan penerima baru mengunduh PDF bila menekan tombol di halaman ini,
 * sehingga storage HP tidak terisi otomatis.
 *
 * Data (nama siswa, nominal, keterangan) hanya tersedia di worker saat nota
 * dibuat (queue.ts), jadi HTML ini dibangun di sana, bukan dari nama file.
 */

export interface PreviewData {
  receiptNumber: string;
  studentInfo: string;
  amountInWords: string;
  amountFormatted: string;
  date: string;
  keterangan: string;
  pdfUrl: string;
  /** URL JPG thumbnail halaman 1 resolusi penuh, untuk tombol "Lihat Gambar Nota". */
  thumbnailUrl: string | null;
  /**
   * URL JPG kecil (234px lebar) untuk og:image. WhatsApp memakai lebar
   * og:image untuk memilih bentuk kartu: >= 300px jadi kartu besar,
   * 100–299px jadi thumbnail kecil di samping teks.
   */
  ogThumbnailUrl: string | null;
  previewUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPreviewHtml(data: PreviewData): string {
  const title = `Nota Rp ${data.amountFormatted} — SD Muh. Purwodiningratan`;
  const description = `Kwitansi pembayaran — ${data.date}. Tap untuk melihat nota, PDF hanya terunduh bila Anda tap Unduh.`;
  const keterangan = data.keterangan ? data.keterangan : '-';

  // og:image memakai versi kecil; bila gagal dibuat, fallback ke thumbnail
  // penuh (kartu jadi besar, tapi preview tetap ada).
  const ogImageUrl = data.ogThumbnailUrl ?? data.thumbnailUrl;
  const ogImage = ogImageUrl
    ? `<meta property="og:image" content="${escapeHtml(ogImageUrl)}">\n<meta property="og:image:type" content="image/jpeg">`
    : '';
  const imageButton = data.thumbnailUrl
    ? `<a class="btn ghost" href="${escapeHtml(data.thumbnailUrl)}">Lihat Gambar Nota</a>`
    : '';

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
${ogImage}
<meta property="og:url" content="${escapeHtml(data.previewUrl)}">
<meta property="og:type" content="website">
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, sans-serif; margin: 0; background: #f0f2f5; color: #111; }
  .wrap { max-width: 560px; margin: 0 auto; padding: 16px 14px 40px; }
  .page { background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 6px rgba(0,0,0,.12); }
  .page .accent { height: 6px; background: #14532d; }
  .page .accent-gold { height: 2px; background: #c9a227; }
  .page .body { padding: 16px; }
  .page h1 { font-size: 15px; color: #14532d; text-align: center; margin: 4px 0 2px; }
  .page .sub { text-align: center; font-size: 11px; letter-spacing: 2px; color: #777; margin-bottom: 12px; }
  .pill { display: inline-block; font-size: 12px; font-weight: bold; color: #14532d; background: #eaf4ec; border: 1px solid #14532d; padding: 5px 14px; }
  .center { text-align: center; margin-bottom: 12px; }
  table.kw { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  table.kw td { padding: 9px 10px; border: 1px solid #14532d; font-size: 13px; line-height: 1.5; vertical-align: top; }
  table.kw tr td:first-child { width: 34%; background: #eaf4ec; font-weight: bold; color: #14532d; }
  .amount { font-size: 18px; font-weight: bold; padding: 11px 14px; text-align: center; color: #fff; background: #14532d; margin-bottom: 14px; }
  .btn { display: block; text-align: center; text-decoration: none; font-weight: bold; font-size: 15px; padding: 13px; border-radius: 9px; margin-bottom: 10px; }
  .btn.primary { background: #14532d; color: #fff; }
  .btn.ghost { background: #fff; color: #14532d; border: 2px solid #14532d; }
  .note { font-size: 12.5px; color: #555; line-height: 1.55; text-align: center; }
</style>
</head>
<body>
<div class="wrap">
  <div class="page">
    <div class="accent"></div><div class="accent-gold"></div>
    <div class="body">
      <h1>SD MUHAMMADIYAH PURWODININGRATAN</h1>
      <div class="sub">BUKTI PEMBAYARAN RESMI</div>
      <div class="center"><span class="pill">NO. : ${escapeHtml(data.receiptNumber)}</span></div>
      <table class="kw">
        <tr><td>Sudah diterima Dari</td><td>${escapeHtml(data.studentInfo)}</td></tr>
        <tr><td>Banyaknya Uang</td><td>${escapeHtml(data.amountInWords)}</td></tr>
        <tr><td>Untuk Pembayaran</td><td>${escapeHtml(keterangan)}</td></tr>
        <tr><td>Tanggal</td><td>${escapeHtml(data.date)}</td></tr>
      </table>
      <div class="amount">Jumlah Rp. ${escapeHtml(data.amountFormatted)},-</div>
      <a class="btn primary" href="${escapeHtml(data.pdfUrl)}">Buka / Unduh PDF</a>
      ${imageButton}
      <p class="note">PDF hanya terunduh kalau tombol di atas ditekan.</p>
    </div>
  </div>
</div>
</body>
</html>
`;
}
