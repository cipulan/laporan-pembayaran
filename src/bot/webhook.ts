import { Router } from 'express';
import { WebhookPayload } from '../types';
import { isUserAuthorized, loadStudents, loadWhitelist } from './sheets';
import { getUserSession, saveUserSession, deleteUserSession, getStudentsCache, setStudentsCache, getRedisClient, setWhitelistCache } from './redis';
import { extractPaymentEntities } from './ai';
import { getPaymentQueue } from './queue';
import { sendWahaMessage, sendWahaTyping, sendWahaSeen } from './waha';
import { createModuleLogger } from '../utils/logger';

const log = createModuleLogger('webhook');

export const webhookRouter = Router();

function getTypingDelay(messageLength: number): number {
  const baseDelay = messageLength / 8;
  const randomOffset = Math.random() * 2 - 1;
  const delay = Math.max(1, baseDelay + randomOffset);
  return Math.round(delay * 1000);
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

webhookRouter.post('/waha', async (req, res) => {
  // Step 1: Respond HTTP 200 OK immediately
  res.status(200).send('OK');

  // Async Background Processing (Synchronous Phase from Blueprint)
  const payload = req.body as WebhookPayload;

  // Filter out messages that aren't incoming text/media
  if (!payload || !payload.payload || payload.payload.fromMe) {
    return;
  }

  // Extract sender phone - handle both @c.us and @lid formats
  const fromField = payload.payload.from || '';
  let senderPhone = '';

  if (fromField.endsWith('@c.us')) {
    senderPhone = fromField.replace('@c.us', '');
  } else if (fromField.endsWith('@lid')) {
    // LID format - get actual phone from SenderAlt
    const senderAlt = payload.payload._data?.Info?.SenderAlt || '';
    senderPhone = senderAlt.replace('@s.whatsapp.net', '').replace('@c.us', '');
  } else {
    senderPhone = fromField.replace(/[@].*/, '');
  }

  // Strip device suffix (e.g., :2, :3) from linked devices
  senderPhone = senderPhone.replace(/:\d+$/, '');

  const messageText = (payload.payload.body || '').trim();
  const hasMedia = payload.payload.hasMedia || false;
  const mediaUrl = payload.payload.media?.url || '';
  const mimeType = payload.payload.media?.mimetype || '';
  const chatId = `${senderPhone}@c.us`;

  log.info({ userId: senderPhone, raw: fromField, message: messageText, hasMedia }, 'Message received');

  // Mark message as seen
  await sendWahaSeen(chatId);

  try {
    // Step 2: Authorization
    const { authorized, name } = await isUserAuthorized(senderPhone);
    if (!authorized) {
      log.warn({ userId: senderPhone }, 'Unauthorized message dropped.');
      return;
    }

    // Get existing session first to check for confirmation pending
    let session = await getUserSession(senderPhone);

    // Handle confirmation if pending (check before greeting patterns)
    if (session?.confirmationPending) {
      const confirmPatterns = /^(ya|yes|ok|setuju|lanjut|benar|sudah)$/i;
      const cancelPatterns = /^(tidak|no|batal|tunggu|salah|belum)$/i;

      // Jika user mengirim gambar saat confirmation pending
      if (hasMedia && mediaUrl && !confirmPatterns.test(messageText) && !cancelPatterns.test(messageText)) {
        session.pendingHasMedia = true;
        session.pendingMediaUrl = mediaUrl;
        session.pendingMimeType = mimeType;
        session.pendingMessageId = payload.payload.id;
        await saveUserSession(senderPhone, session, 'confirmation');

        // Update recap dengan bukti transfer
        const d = session.extractedData || {};
        const recapMessage = `📎 Bukti transfer diterima!

📋 *Rekap Pembayaran*

👤 Guru: *${session.teacherName || name}*
👦 Siswa: *${d.student_name || '-'}*
🏫 Kelas: *${d.class_name || '-'} - ${d.class_group || '-'}*
💰 Nominal: *Rp ${(d.amount || 0).toLocaleString('id-ID')}*
📝 Keterangan: *${d.keterangan || '-'}*
📎 Bukti transfer: *Terlampir*

Apakah data sudah benar?
Balas *Ya* untuk melanjutkan atau *Tidak* untuk membatalkan.`;

        await sendWahaTyping(senderPhone);
        await sleep(1000);
        await sendWahaMessage(senderPhone, recapMessage);
        return;
      }

      await sendWahaTyping(senderPhone);
      const delay = getTypingDelay(messageText.length);
      await sleep(delay);

      if (confirmPatterns.test(messageText)) {
        // User confirmed - process payment
        await sendWahaMessage(senderPhone, 'Baik, data sedang diproses mohon tunggu...');

        const queue = getPaymentQueue();
        if (queue) {
          await queue.add('processPayment', {
            phone: senderPhone,
            teacherName: session.teacherName || name,
            messageId: session.pendingMessageId || payload.payload.id,
            hasMedia: session.pendingHasMedia || false,
            mediaUrl: session.pendingMediaUrl || '',
            extractedData: session.extractedData
          }, {
            attempts: 3,
            backoff: { type: 'fixed', delay: 5000 }
          });
        }

        await deleteUserSession(senderPhone);
        return;
      }

      if (cancelPatterns.test(messageText)) {
        // User cancelled
        await deleteUserSession(senderPhone);
        await sendWahaMessage(senderPhone, 'Pembatalan berhasil. Data tidak diproses.');
        return;
      }

      // Invalid response - show recap again
      const d = session.extractedData || {};
      const recapMessage = `📋 *Rekap Pembayaran*

👤 Guru: *${session.teacherName || name}*
👦 Siswa: *${d.student_name || '-'}*
🏫 Kelas: *${d.class_name || '-'} - ${d.class_group || '-'}*
💰 Nominal: *Rp ${(d.amount || 0).toLocaleString('id-ID')}*
📝 Keterangan: *${d.keterangan || '-'}*
📎 Bukti transfer: *${session.pendingHasMedia ? 'Terlampir' : 'Tidak ada'}*

Apakah data sudah benar?
Balas *Ya* untuk melanjutkan atau *Tidak* untuk membatalkan.`;
      await sendWahaMessage(senderPhone, recapMessage);
      return;
    }

    // Handle waitingForMedia state
    if (session?.waitingForMedia) {
      const skipPatterns = /^(lewati|skip|lanjut|tidak ada|tanpa bukti)$/i;

      // User mengirim gambar
      if (hasMedia && mediaUrl) {
        session.pendingHasMedia = true;
        session.pendingMediaUrl = mediaUrl;
        session.pendingMimeType = mimeType;
        session.pendingMessageId = payload.payload.id;
        session.waitingForMedia = false;
        session.confirmationPending = true;
        await saveUserSession(senderPhone, session, 'confirmation');

        const d = session.extractedData || {};
        const recapMessage = `📎 Bukti transfer diterima!

📋 *Rekap Pembayaran*

👤 Guru: *${session.teacherName || name}*
👦 Siswa: *${d.student_name || '-'}*
🏫 Kelas: *${d.class_name || '-'} - ${d.class_group || '-'}*
💰 Nominal: *Rp ${(d.amount || 0).toLocaleString('id-ID')}*
📝 Keterangan: *${d.keterangan || '-'}*
📎 Bukti transfer: *Terlampir*

Apakah data sudah benar?
Balas *Ya* untuk melanjutkan atau *Tidak* untuk membatalkan.`;

        await sendWahaTyping(senderPhone);
        await sleep(1000);
        await sendWahaMessage(senderPhone, recapMessage);
        return;
      }

      // User memilih lewati
      if (skipPatterns.test(messageText)) {
        session.waitingForMedia = false;
        session.confirmationPending = true;
        await saveUserSession(senderPhone, session, 'confirmation');

        const d = session.extractedData || {};
        const recapMessage = `📋 *Rekap Pembayaran*

👤 Guru: *${session.teacherName || name}*
👦 Siswa: *${d.student_name || '-'}*
🏫 Kelas: *${d.class_name || '-'} - ${d.class_group || '-'}*
💰 Nominal: *Rp ${(d.amount || 0).toLocaleString('id-ID')}*
📝 Keterangan: *${d.keterangan || '-'}*
📎 Bukti transfer: *Tidak ada*

Apakah data sudah benar?
Balas *Ya* untuk melanjutkan atau *Tidak* untuk membatalkan.`;

        await sendWahaTyping(senderPhone);
        await sleep(1000);
        await sendWahaMessage(senderPhone, recapMessage);
        return;
      }

      // Input tidak valid - tanya lagi
      await sendWahaTyping(senderPhone);
      await sleep(1000);
      await sendWahaMessage(senderPhone,
        `Silakan kirim foto bukti transfer atau ketik *Lewati* jika tidak ada.`);
      return;
    }

    // Handle gambar tanpa caption (mediaPending)
    if (hasMedia && mediaUrl && !messageText) {
      session = session || {
        phone: senderPhone,
        teacherName: name,
        lastUpdated: Date.now(),
        extractedData: {}
      };

      session.pendingHasMedia = true;
      session.pendingMediaUrl = mediaUrl;
      session.pendingMimeType = mimeType;
      session.pendingMessageId = payload.payload.id;
      session.mediaPending = true;
      await saveUserSession(senderPhone, session, 'incomplete');

      await sendWahaTyping(senderPhone);
      await sleep(1000);
      await sendWahaMessage(senderPhone,
        `📎 Bukti transfer diterima!\n\nSilakan masukkan data pembayaran dengan contoh format:\n*Bayar Gunawan kelas 1 Ruqoyah 340000 untuk SPP Juli*`);
      return;
    }

    // Handle greetings and non-payment messages
    const greetingPatterns = /^(hai|halo|hello|hi|hey|help|tolong|menu|info|start|p|assalam|assalamualaikum|selamat (pagi|siang|sore|malam)|test|tes|testing|tos)$/i;
    if (!hasMedia && (greetingPatterns.test(messageText) || messageText.length < 3)) {
      await sendWahaTyping(senderPhone);
      const delay = getTypingDelay(messageText.length);
      log.debug({ userId: senderPhone, delay, messageLength: messageText.length }, 'Typing delay for greeting');
      await sleep(delay);

      const helpMessage = `Halo *${name}*! 👋

Bot ini untuk mencatat pembayaran sekolah. Silakan kirim data dengan format:

📝 *Bayar [Nama] kelas [Kelas] [Nama Kelas] [Nominal] [Keterangan]*

Contoh:
*Bayar Gunawan kelas 1 Ruqoyah 340000 untuk SPP Juli*

📷 Atau kirim foto bukti transfer dengan caption data pembayaran.`;
      await sendWahaMessage(senderPhone, helpMessage);
      return;
    }

    // Handle refresh command
    if (messageText.toLowerCase() === '/refresh siswa') {
      await sendWahaTyping(senderPhone);
      const students = await loadStudents();
      await setStudentsCache(students);
      await sendWahaMessage(senderPhone, `✅ Data siswa berhasil di-refresh. ${students.length} siswa dimuat.`);
      return;
    }

    // Handle refresh daftarguru command
    if (messageText.toLowerCase() === '/refresh daftarguru') {
      await sendWahaTyping(senderPhone);
      const whitelist = await loadWhitelist();
      await setWhitelistCache(whitelist);
      await sendWahaMessage(senderPhone, `✅ Daftar guru berhasil di-refresh. ${whitelist.length} nama dimuat.`);
      return;
    }

    // Handle refresh session command
    if (messageText.toLowerCase() === '/refresh session') {
      await sendWahaTyping(senderPhone);

      const client = getRedisClient();
      if (client) {
        const keys = await client.keys('session:*');
        if (keys.length > 0) {
          await client.del(...keys);
          await sendWahaMessage(senderPhone, `✅ Semua session berhasil di-flush. ${keys.length} session dihapus.`);
        } else {
          await sendWahaMessage(senderPhone, '✅ Tidak ada session yang perlu dihapus.');
        }
      } else {
        await sendWahaMessage(senderPhone, '❌ Redis tidak terkoneksi.');
      }
      return;
    }

    // Step 3: AI Processing and Validation
    if (!session) {
      session = {
        phone: senderPhone,
        teacherName: name,
        lastUpdated: Date.now(),
        extractedData: {}
      };
    }

    // Simpan info media jika ada (caption dengan gambar)
    if (hasMedia && mediaUrl) {
      session.pendingHasMedia = true;
      session.pendingMediaUrl = mediaUrl;
      session.pendingMimeType = mimeType;
      session.pendingMessageId = payload.payload.id;
    }

    // Load students from cache and call AI
    const students = await getStudentsCache();

    // Handle "Nomor X" atau "no X" untuk memilih dari daftar
    const numberMatch = messageText.match(/^(?:nomor|no)\s*(\d+)$/i);
    if (numberMatch && session?.lastMatchedList) {
      const idx = parseInt(numberMatch[1]) - 1;
      if (idx >= 0 && idx < session.lastMatchedList.length) {
        const selected = session.lastMatchedList[idx];
        session.extractedData = session.extractedData || {};
        session.extractedData.student_name = selected.nama_lengkap;
        session.extractedData.class_group = selected.nama_kelas;
        if (!session.extractedData.class_name) {
          session.extractedData.class_name = selected.kelas;
        }
        session.lastMatchedList = null;

        // Cek apakah semua data sudah lengkap
        const d = session.extractedData;
        if (d.student_name && d.class_name && d.amount && d.keterangan) {
          // Data lengkap, tampilkan recap
          session.confirmationPending = true;
          await saveUserSession(senderPhone, session, 'confirmation');

          await sendWahaTyping(senderPhone);
          await sleep(1000);

          const recapMessage = `📋 *Rekap Pembayaran*

👤 Guru: *${session.teacherName || name}*
👦 Siswa: *${d.student_name}*
🏫 Kelas: *${d.class_name || '-'} - ${d.class_group || '-'}*
💰 Nominal: *Rp ${(d.amount || 0).toLocaleString('id-ID')}*
📝 Keterangan: *${d.keterangan || '-'}*
📎 Bukti transfer: *${session.pendingHasMedia ? 'Terlampir' : 'Tidak ada'}*

Apakah ada bukti transfer yang ingin dilampirkan?
Kirim foto atau ketik *Lewati*`;
          await sendWahaMessage(senderPhone, recapMessage);
          return;
        }

        // Data belum lengkap, minta data tambahan
        await saveUserSession(senderPhone, session, 'incomplete');
        const missing = [];
        if (!d.student_name) missing.push('nama siswa');
        if (!d.amount) missing.push('nominal pembayaran');
        if (!d.keterangan) missing.push('keterangan');

        await sendWahaTyping(senderPhone);
        await sleep(1000);
        await sendWahaMessage(senderPhone, `Data yang belum lengkap: ${missing.join(', ')}. Mohon dilengkapi.`);
        return;
      }
    }

    // Call AI dengan error handling
    let aiResult;
    try {
      aiResult = await extractPaymentEntities(messageText, session.extractedData, students);
    } catch (error: any) {
      log.error({ userId: senderPhone, error: error.message }, 'AI processing failed');

      await sendWahaTyping(senderPhone);
      await sleep(1000);

      // Simpan session agar user bisa coba lagi
      await saveUserSession(senderPhone, session, 'incomplete');

      if (error.message.includes('timeout') || error.message.includes('ETIMEDOUT')) {
        await sendWahaMessage(senderPhone,
          'Maaf, proses membutuhkan waktu lebih lama dari biasanya. Silakan kirim ulang pesan Anda.');
      } else {
        await sendWahaMessage(senderPhone,
          'Maaf, sistem sedang mengalami gangguan. Silakan coba lagi dalam beberapa menit.');
      }
      return;
    }

    // Update session data
    session.extractedData = { ...session.extractedData, ...aiResult.extracted_data };
    session.lastUpdated = Date.now();

    // VALIDASI: Cek nama siswa di database jika ada
    if (session.extractedData.student_name && students.length > 0) {
      const inputName = session.extractedData.student_name.toLowerCase();
      const inputClass = session.extractedData.class_name;

      // Helper function untuk matching yang lebih ketat
      const matchStudentName = (fullName: string, input: string): boolean => {
        const fullNameLower = fullName.toLowerCase();
        const inputLower = input.toLowerCase();

        // Split input dan full name menjadi kata-kata
        const inputWords = inputLower.split(/\s+/).filter(w => w.length > 0);
        const fullNameWords = fullNameLower.split(/\s+/).filter(w => w.length > 0);

        // Opsi 1: Input adalah substring dari full name (minimum 3 karakter)
        if (inputLower.length >= 3 && fullNameLower.includes(inputLower)) {
          return true;
        }

        // Opsi 2: Semua kata input ada di awal kata full name (prefix matching)
        const allWordsMatch = inputWords.every(word =>
          fullNameWords.some(fw => fw.startsWith(word))
        );

        return allWordsMatch;
      };

      // Step 1: Cari dengan filter nama + kelas
      const matchedWithClass = students.filter(s => {
        const fullName = (s.nama_lengkap || '').toLowerCase();
        const studentClass = s.kelas || '';
        const nameMatch = matchStudentName(fullName, inputName);
        const classMatch = !inputClass || studentClass === inputClass;
        return nameMatch && classMatch;
      });

      // Step 2: Cari tanpa filter kelas (untuk deteksi kelas salah)
      const matchedAnyClass = students.filter(s => {
        const fullName = (s.nama_lengkap || '').toLowerCase();
        return matchStudentName(fullName, inputName);
      });

      // Step 3: Evaluasi hasil
      if (matchedWithClass.length === 1) {
        // ✅ Tepat 1 match dengan kelas → gunakan
        const matched = matchedWithClass[0];
        session.extractedData.student_name = matched.nama_lengkap;
        session.extractedData.class_group = matched.nama_kelas;
        if (!session.extractedData.class_name) {
          session.extractedData.class_name = matched.kelas;
        }
        session.lastMatchedList = null;
      }
      else if (matchedWithClass.length > 1) {
        // ⚠️ Beberapa match di kelas yang sama → tampilkan daftar
        const list = matchedWithClass.map((s, i) => `${i + 1}. ${s.nama_lengkap}`).join('\n');
        const invalidName = session.extractedData.student_name;
        session.extractedData.student_name = '';
        session.lastMatchedList = matchedWithClass;
        await saveUserSession(senderPhone, session, 'incomplete');
        await sendWahaTyping(senderPhone);
        await sleep(1000);
        await sendWahaMessage(senderPhone,
          `Ditemukan beberapa siswa dengan nama "${invalidName}" di kelas ${inputClass}:\n\n${list}\n\nSilakan tulis nama lengkap siswa atau nomor urut (contoh: Nomor 2).`);
        return;
      }
      else if (matchedAnyClass.length > 0 && inputClass) {
        // ⚠️ Nama ditemukan tapi di kelas berbeda
        const foundClasses = [...new Set(matchedAnyClass.map(s => s.kelas))];
        const invalidName = session.extractedData.student_name;

        // Cek apakah kelas yang diinput user ada di daftar kelas yang ditemukan
        const classMatch = foundClasses.includes(inputClass);

        if (classMatch) {
          // ✅ Kelas benar! Gunakan data dari kelas yang benar
          const matched = matchedAnyClass.find(s => s.kelas === inputClass);
          if (matched) {
            session.extractedData.student_name = matched.nama_lengkap;
            session.extractedData.class_group = matched.nama_kelas;
            session.lastMatchedList = null;
            // Lanjut ke proses berikutnya (tidak return)
          }
        } else {
          // ❌ Kelas salah - tampilkan error, kosongkan nama DAN kelas
          session.extractedData.student_name = '';
          session.extractedData.class_name = '';
          session.lastMatchedList = null;
          await saveUserSession(senderPhone, session, 'incomplete');
          await sendWahaTyping(senderPhone);
          await sleep(1000);
          await sendWahaMessage(senderPhone,
            `Siswa '${invalidName}' ditemukan di kelas ${foundClasses.join(', ')}, bukan kelas ${inputClass}.\n\nSilakan periksa kembali nama atau kelas.`);
          return;
        }
      }
      else {
        // ❌ Nama tidak ditemukan sama sekali
        const invalidName = session.extractedData.student_name;
        session.extractedData.student_name = '';
        session.lastMatchedList = null;
        await saveUserSession(senderPhone, session, 'incomplete');
        await sendWahaTyping(senderPhone);
        await sleep(1000);
        await sendWahaMessage(senderPhone,
          `Nama '${invalidName}' tidak ditemukan dalam database${inputClass ? ` kelas ${inputClass}` : ''}. Silakan tulis nama lengkap siswa.`);
        return;
      }
    }

    if (aiResult.status === 'incomplete') {
      // Data incomplete: Save session with 9min TTL and ask user
      await saveUserSession(senderPhone, session, 'incomplete');
      await sendWahaTyping(senderPhone);
      const delay = getTypingDelay(aiResult.missing_fields_question.length);
      log.debug({ userId: senderPhone, delay }, 'Typing delay for incomplete response');
      await sleep(delay);
      await sendWahaMessage(senderPhone, aiResult.missing_fields_question);
      return;
    }

    if (aiResult.status === 'complete') {
      const d = session.extractedData;
      await sendWahaTyping(senderPhone);
      const delay = getTypingDelay(messageText.length);
      log.debug({ userId: senderPhone, delay }, 'Typing delay for recap');
      await sleep(delay);

      // Jika ada media, langsung ke confirmation
      if (session.pendingHasMedia) {
        session.confirmationPending = true;
        session.pendingMessageId = session.pendingMessageId || payload.payload.id;
        await saveUserSession(senderPhone, session, 'confirmation');

        const recapMessage = `📋 *Rekap Pembayaran*

👤 Guru: *${session.teacherName || name}*
👦 Siswa: *${d.student_name}*
🏫 Kelas: *${d.class_name || '-'} - ${d.class_group || '-'}*
💰 Nominal: *Rp ${(d.amount || 0).toLocaleString('id-ID')}*
📝 Keterangan: *${d.keterangan || '-'}*
📎 Bukti transfer: *Terlampir*

Apakah data sudah benar?
Balas *Ya* untuk melanjutkan atau *Tidak* untuk membatalkan.`;
        await sendWahaMessage(senderPhone, recapMessage);
      } else {
        // Tidak ada media, tanya apakah mau upload bukti transfer
        session.waitingForMedia = true;
        await saveUserSession(senderPhone, session, 'incomplete');

        const recapMessage = `📋 *Rekap Pembayaran*

👤 Guru: *${session.teacherName || name}*
👦 Siswa: *${d.student_name}*
🏫 Kelas: *${d.class_name || '-'} - ${d.class_group || '-'}*
💰 Nominal: *Rp ${(d.amount || 0).toLocaleString('id-ID')}*
📝 Keterangan: *${d.keterangan || '-'}*
📎 Bukti transfer: *Tidak ada*

Apakah ada bukti transfer yang ingin dilampirkan?
Kirim foto atau ketik *Lewati*`;
        await sendWahaMessage(senderPhone, recapMessage);
      }
    }
  } catch (error: any) {
    log.error({ userId: senderPhone, error: error.message }, 'Error processing WAHA webhook');
    await sendWahaMessage(senderPhone, 'Maaf, terjadi kesalahan sistem saat memproses pesan Anda.');
  }
});
