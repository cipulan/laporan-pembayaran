import { exec } from 'child_process';
import { readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { writeFile, unlink } from 'fs/promises';
import { createModuleLogger } from '../utils/logger';

const log = createModuleLogger('pdf');

function numberToWords(num: number): string {
  if (num === 0) return 'nol rupiah';
  if (num < 0) return 'minus ' + numberToWords(-num);

  const ones = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'];
  const teens = ['sepuluh', 'sebelas', 'dua belas', 'tiga belas', 'empat belas', 'lima belas', 'enam belas', 'tujuh belas', 'delapan belas', 'sembilan belas'];
  const tens = ['', '', 'dua puluh', 'tiga puluh', 'empat puluh', 'lima puluh', 'enam puluh', 'tujuh puluh', 'delapan puluh', 'sembilan puluh'];
  const thousands = ['', 'ribu', 'juta', 'miliar', 'triliun'];

  function convertChunk(n: number): string {
    let result = '';
    
    if (n >= 100) {
      const hundreds = Math.floor(n / 100);
      if (hundreds === 1) {
        result += 'seratus ';
      } else {
        result += ones[hundreds] + ' ratus ';
      }
      n %= 100;
    }
    
    if (n >= 20) {
      result += tens[Math.floor(n / 10)] + ' ';
      n %= 10;
    } else if (n >= 10) {
      result += teens[n - 10] + ' ';
      return result.trim();
    }
    
    if (n > 0) {
      result += ones[n] + ' ';
    }
    
    return result.trim();
  }

  let result = '';
  let chunkIndex = 0;
  
  while (num > 0) {
    const chunk = num % 1000;
    if (chunk > 0) {
      let chunkStr = convertChunk(chunk);
      
      // Special case for "satu ribu" -> "seribu"
      if (chunkIndex === 1 && chunk === 1) {
        chunkStr = 'se';
      }
      
      result = chunkStr + (thousands[chunkIndex] ? ' ' + thousands[chunkIndex] : '') + (result ? ' ' : '') + result;
    }
    num = Math.floor(num / 1000);
    chunkIndex++;
  }

  const finalResult = result.trim() + ' rupiah';
  return finalResult.charAt(0).toUpperCase() + finalResult.slice(1);
}

function generateReceiptNumber(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const random = String(Math.floor(Math.random() * 1000)).padStart(3, '0');
  return `${year}${month}${day}-${random}`;
}

export interface GeneratedReceipt {
  pdfBuffer: Buffer;
  /** JPG halaman 1 PDF resolusi penuh (875x1240), untuk tombol "Lihat Gambar Nota". */
  thumbnailBuffer: Buffer | null;
  /**
   * JPG halaman 1 PDF versi kecil untuk og:image (A5 @ 40 DPI = 234x331).
   * WhatsApp menampilkan kartu BESAR bila og:image >= 300px lebar — untuk
   * nota portrait A5 itu jadi kartu yang sangat memanjang ke atas. Lebar
   * 100–299px membuat WhatsApp menampilkan thumbnail KECIL di samping teks,
   * seperti preview link bukti transfer. Gagal di sini tidak menggagalkan nota.
   */
  ogThumbnailBuffer: Buffer | null;
  receiptNumber: string;
  studentInfo: string;
  amountInWords: string;
  amountFormatted: string;
  date: string;
}

function runPdftoppm(pdfPath: string, outBase: string, dpi: number, quality: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    exec(
      `pdftoppm -jpeg -jpegopt quality=${quality} -r ${dpi} -f 1 -singlefile "${pdfPath}" "${outBase}"`,
      (error, stdout, stderr) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      }
    );
  });
}

export async function generateReceiptPDF(data: {
  student_name: string;
  class_name: string;
  class_group: string;
  amount: number;
  keterangan: string;
}): Promise<GeneratedReceipt> {
  const templatePath = join(process.cwd(), 'receipt.html');
  let html = readFileSync(templatePath, 'utf-8');

  const receiptNumber = generateReceiptNumber();
  
  const studentInfo = data.class_group 
    ? `${data.student_name} (${data.class_name} ${data.class_group})`
    : data.student_name;
  
  const amountInWords = numberToWords(data.amount);
  const amountFormatted = data.amount.toLocaleString('id-ID');
  const date = new Date().toLocaleDateString('id-ID', { 
    day: 'numeric', 
    month: 'long', 
    year: 'numeric' 
  });

  html = html.replace('{{receiptNumber}}', receiptNumber);
  html = html.replace('{{studentInfo}}', studentInfo);
  html = html.replace('{{amountInWords}}', amountInWords);
  html = html.replace('{{keterangan}}', data.keterangan);
  html = html.replace('{{amountFormatted}}', amountFormatted);
  html = html.replace('{{date}}', date);
  html = html.replace(/\{\{TREASURER_NAME\}\}/g, process.env.RECEIPT_TREASURER_NAME || '');
  html = html.replace(/\{\{SIGNATURE_URL\}\}/g, process.env.RECEIPT_SIGNATURE_URL || '');

  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmpHtml = join(tmpdir(), `receipt_${stamp}.html`);
  const tmpPdf = join(tmpdir(), `receipt_${stamp}.pdf`);
  const tmpThumbBase = join(tmpdir(), `receipt_thumb_${stamp}`);
  const tmpThumb = `${tmpThumbBase}.jpg`;
  const tmpOgBase = join(tmpdir(), `receipt_og_${stamp}`);
  const tmpOg = `${tmpOgBase}.jpg`;

  await writeFile(tmpHtml, html);

  try {
    await new Promise<void>((resolve, reject) => {
      exec(
        `wkhtmltopdf --page-size A5 --orientation Portrait --margin-top 10mm --margin-bottom 10mm --margin-left 10mm --margin-right 10mm --enable-local-file-access "${tmpHtml}" "${tmpPdf}"`,
        (error, stdout, stderr) => {
          if (error) {
            log.error({ error: stderr }, 'wkhtmltopdf error');
            reject(error);
          } else {
            resolve();
          }
        }
      );
    });

    const pdfBuffer = readFileSync(tmpPdf);

    // Dua versi JPG halaman 1. Gagal di sini tidak boleh menggagalkan nota.
    let thumbnailBuffer: Buffer | null = null;
    try {
      await runPdftoppm(tmpPdf, tmpThumbBase, 150, 80);
      thumbnailBuffer = readFileSync(tmpThumb);
      log.info({ size: thumbnailBuffer.length }, 'Receipt thumbnail generated');
    } catch (err: any) {
      log.warn({ error: err?.message }, 'pdftoppm thumbnail error, continuing without thumbnail');
      thumbnailBuffer = null;
    }

    let ogThumbnailBuffer: Buffer | null = null;
    try {
      await runPdftoppm(tmpPdf, tmpOgBase, 40, 75);
      ogThumbnailBuffer = readFileSync(tmpOg);
      log.info({ size: ogThumbnailBuffer.length }, 'Receipt OG thumbnail generated');
    } catch (err: any) {
      log.warn({ error: err?.message }, 'pdftoppm OG thumbnail error, continuing without OG thumbnail');
      ogThumbnailBuffer = null;
    }

    return {
      pdfBuffer,
      thumbnailBuffer,
      ogThumbnailBuffer,
      receiptNumber,
      studentInfo,
      amountInWords,
      amountFormatted,
      date,
    };
  } finally {
    await unlink(tmpHtml).catch(() => {});
    await unlink(tmpPdf).catch(() => {});
    await unlink(tmpThumb).catch(() => {});
    await unlink(tmpOg).catch(() => {});
  }
}
