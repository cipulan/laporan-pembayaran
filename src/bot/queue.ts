import { Queue, Worker } from 'bullmq';
import { getRedisClient } from './redis';
import { PaymentJobData } from '../types';
import { downloadWahaMedia } from './waha';
import { appendTransaction } from './sheets';
import { generateReceiptPDF } from './pdf';
import { buildPreviewHtml } from './preview';
import { uploadToS3, uploadBuktiTransferS3, getNotaBaseUrl } from './s3';
import { sendWahaMessage, sendWahaMessageToMultiple } from './waha';
import { createModuleLogger } from '../utils/logger';

const log = createModuleLogger('queue');

function generateBaseName(): string {
  const now = new Date();
  const date = now.toISOString().slice(0, 10).replace(/-/g, '');
  const time = now.toTimeString().slice(0, 8).replace(/:/g, '');
  return `${date}_${time}`;
}

function generateFileName(ext: string): string {
  return `${generateBaseName()}.${ext}`;
}

let paymentQueue: Queue | null = null;

export function getPaymentQueue(): Queue | null {
  const redis = getRedisClient();
  if (!paymentQueue && redis) {
    paymentQueue = new Queue('paymentQueue', { connection: redis });
    paymentQueue.on('error', (err: any) => {
      log.warn({ error: err.message }, 'Queue error');
      if (err.message && err.message.includes('NOAUTH')) {
        log.warn('Queue: Authentication required but not provided. Closing queue.');
        paymentQueue?.close();
      }
    });
  }
  return paymentQueue;
}

export function startWorker() {
  const redis = getRedisClient();
  if (!redis) {
    log.warn('Cannot start BullMQ worker: Redis is not configured.');
    return;
  }

  const worker = new Worker('paymentQueue', async (job) => {
    const data = job.data as PaymentJobData;
    log.info({ jobId: job.id, userId: data.phone }, 'Processing payment job');

    // Step 4: Handle Media Attachment (Bukti Transfer)
    let buktiTransferUrl = '';
    if (data.hasMedia && data.mediaUrl) {
      const media = await downloadWahaMedia(data.mediaUrl);
      if (media) {
        const ext = media.mimeType === 'application/pdf' ? 'pdf' : 
                    media.mimeType === 'image/png' ? 'png' : 'jpg';
        buktiTransferUrl = await uploadBuktiTransferS3(
          generateFileName(ext), 
          media.mimeType, 
          media.buffer
        );
      }
    }

    // Step 6: Generate and Upload Receipt (Done before sheets to save URL)
    // Satu base name untuk PDF + thumbnail + halaman preview agar ketiganya
    // selalu berpasangan (mis. 20261206_140608.pdf/.jpg/.html).
    const receipt = await generateReceiptPDF({
      student_name: data.extractedData.student_name,
      class_name: data.extractedData.class_name,
      class_group: data.extractedData.class_group || '',
      amount: data.extractedData.amount,
      keterangan: data.extractedData.keterangan,
    });

    const baseName = generateBaseName();
    const pdfFileName = `${baseName}.pdf`;
    const b2Url = await uploadToS3(pdfFileName, receipt.pdfBuffer);

    // Halaman preview HTML (Opsi 2) + thumbnail JPG halaman 1 PDF.
    // Link yang dikirim ke WA adalah halaman preview ini, bukan PDF langsung,
    // supaya WhatsApp bisa menampilkan kartu preview dan PDF baru terunduh
    // bila penerima menekan tombol di halaman tersebut.
    // Bila langkah ini gagal (mis. pdftoppm belum tersedia), nota tetap
    // terkirim dengan link PDF lama — pembayaran tidak boleh gagal karenanya.
    let previewUrl = b2Url;
    try {
      let thumbnailUrl: string | null = null;
      if (receipt.thumbnailBuffer) {
        thumbnailUrl = await uploadToS3(`${baseName}.jpg`, receipt.thumbnailBuffer, 'image/jpeg');
      }
      // Versi kecil khusus og:image (234px lebar) agar WhatsApp menampilkan
      // thumbnail kecil di samping teks, bukan kartu besar yang memanjang.
      let ogThumbnailUrl: string | null = null;
      if (receipt.ogThumbnailBuffer) {
        ogThumbnailUrl = await uploadToS3(`${baseName}-og.jpg`, receipt.ogThumbnailBuffer, 'image/jpeg');
      }
      const previewFileName = `${baseName}.html`;
      const previewHtml = buildPreviewHtml({
        receiptNumber: receipt.receiptNumber,
        studentInfo: receipt.studentInfo,
        amountInWords: receipt.amountInWords,
        amountFormatted: receipt.amountFormatted,
        date: receipt.date,
        keterangan: data.extractedData.keterangan,
        pdfUrl: b2Url,
        thumbnailUrl,
        ogThumbnailUrl,
        previewUrl: `${getNotaBaseUrl()}/${previewFileName}`,
      });
      previewUrl = await uploadToS3(previewFileName, Buffer.from(previewHtml, 'utf-8'), 'text/html');
    } catch (err: any) {
      log.warn({ jobId: job.id, error: err?.message }, 'Preview page failed, falling back to PDF link');
      previewUrl = b2Url;
    }

    // Step 5: Data Persistence
    await appendTransaction({
      teacher_name: data.teacherName || data.phone,
      student_name: data.extractedData.student_name,
      class_name: data.extractedData.class_name,
      class_group: data.extractedData.class_group || '',
      amount: data.extractedData.amount,
      keterangan: data.extractedData.keterangan,
      b2Url,
      driveUrl: buktiTransferUrl,
    });

    // Step 7: User and Admin Notification
    // PENTING: WhatsApp hanya membuat kartu preview untuk link PERTAMA
    // dalam satu pesan — link berikutnya tetap teks biasa. Karena itu link
    // Nota (halaman preview HTML) harus di atas link Bukti Transfer (JPG
    // mentah tanpa OG tags), kalau tidak slot preview habis dipakai JPG
    // dan kartu nota tidak pernah muncul.
    let userMsg = `Proses berhasil. Laporan pembayaran sebesar: Rp ${data.extractedData.amount.toLocaleString('id-ID')} sudah diterima.\n`;
    userMsg += `\n🧾 *Nota*: ${previewUrl}`;
    if (buktiTransferUrl) {
      userMsg += `\n📎 *Bukti Transfer*: ${buktiTransferUrl}`;
    }
    userMsg += `\n\nTerimakasih.`;
    // Preview aktif (default), tapi linkPreviewHighQuality tetap mati
    // (default false di waha.ts): mode high-quality membuat kartu tampil
    // besar di atas pesan, sedangkan tanpa itu kartu tampil kecil di samping
    // seperti saat link dikirim manual dari HP.
    await sendWahaMessage(data.phone, userMsg);

    const adminRecipients = process.env.ADMIN_PHONE_NUMBER;
    if (adminRecipients) {
      // Laporan ke admin/group sengaja tanpa preview: link tampil sebagai
      // teks biasa saja, kartu preview dimatikan (linkPreview: false).
      const adminMsg = `Pembayaran baru tercatat:

👤 Guru: *${data.teacherName || '-'}*
👦 Siswa: *${data.extractedData.student_name}*
🏫 Kelas: *${data.extractedData.class_name} - ${data.extractedData.class_group || '-'}*
💰 Nominal: *Rp ${data.extractedData.amount.toLocaleString('id-ID')}*
📝 Keterangan: *${data.extractedData.keterangan || '-'}*
🧾 *Nota*: ${previewUrl}
📎 *Bukti transfer*: ${buktiTransferUrl ? buktiTransferUrl : '*Tidak ada*'}`;
      await sendWahaMessageToMultiple(adminRecipients, adminMsg, { linkPreview: false });
    }

    log.info({ jobId: job.id, userId: data.phone, b2Url, previewUrl }, 'Payment job completed');

  }, { 
    connection: redis,
    limiter: {
      max: 10,
      duration: 1000
    }
  });

  worker.on('error', (err: any) => {
    log.warn({ error: err.message }, 'Worker connection error');
    if (err.message && err.message.includes('NOAUTH')) {
      log.warn('Worker: Authentication required but not provided. Closing worker.');
      worker.close();
    }
  });

  worker.on('failed', async (job, err) => {
    log.error({ jobId: job?.id, error: err.message }, 'Job failed');
    const adminRecipients = process.env.ADMIN_PHONE_NUMBER;
    if (adminRecipients) {
      await sendWahaMessageToMultiple(adminRecipients, `⚠️ System Error: Job ${job?.id} failed.\nError: ${err.message}`, { linkPreview: false });
    }
  });
}
