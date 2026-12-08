import axios from 'axios';
import { createModuleLogger } from '../utils/logger';

const log = createModuleLogger('waha');

function formatPhone(phone: string): string {
  let cleaned = phone.replace(/[^0-9]/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.slice(1);
  }
  return cleaned;
}

export async function sendWahaTyping(to: string) {
  const wahaUrl = process.env.WAHA_API_URL;
  const apiKey = process.env.WA_API_KEY;
  const session = process.env.WAHA_SESSION || 'default';

  if (!wahaUrl) return;

  const chatId = `${formatPhone(to)}@c.us`;

  try {
    await axios.post(`${wahaUrl.replace(/\/$/, '')}/startTyping`, {
      session: session,
      chatId: chatId,
    }, {
      headers: {
        'accept': 'application/json',
        'X-Api-Key': apiKey || '',
        'Content-Type': 'application/json'
      },
      timeout: 10000
    });
  } catch (err: any) {
    log.error({ chatId, error: err?.response?.data || err.message }, 'Failed to send typing status');
  }
}

export async function sendWahaSeen(chatId: string) {
  const wahaUrl = process.env.WAHA_API_URL;
  const apiKey = process.env.WA_API_KEY;
  const session = process.env.WAHA_SESSION || 'default';

  if (!wahaUrl) return;

  try {
    await axios.post(`${wahaUrl.replace(/\/$/, '')}/sendSeen`, {
      session: session,
      chatId: chatId,
    }, {
      headers: {
        'accept': 'application/json',
        'X-Api-Key': apiKey || '',
        'Content-Type': 'application/json'
      },
      timeout: 5000
    });
  } catch (err: any) {
    log.error({ chatId, error: err?.response?.data || err.message }, 'Failed to mark as seen');
  }
}

export interface SendMessageOptions {
  /** Default true: lampirkan kartu preview untuk link pertama di pesan. */
  linkPreview?: boolean;
  /**
   * Default false. Bila true, WAHA meng-upload preview kualitas tinggi ke
   * server WA — dan kartu preview tampil BESAR di atas pesan, bukan
   * thumbnail kecil di samping, meski og:image sudah kecil (234px).
   * Karena itu jangan diaktifkan untuk pesan nota: preview kecil seperti
   * saat link dikirim manual dari HP hanya didapat dengan false.
   */
  linkPreviewHighQuality?: boolean;
}

export async function sendWahaMessage(to: string, message: string, options: SendMessageOptions = {}) {
  const wahaUrl = process.env.WAHA_API_URL;
  const apiKey = process.env.WA_API_KEY;
  const session = process.env.WAHA_SESSION || 'default';
  const linkPreview = options.linkPreview ?? true;
  const linkPreviewHighQuality = options.linkPreviewHighQuality ?? false;

  if (!wahaUrl) {
    log.warn({ to, message }, 'WAHA URL not configured. Mock sending message.');
    return;
  }

  // Deteksi format chatId
  let chatId: string;
  if (to.endsWith('@g.us') || to.endsWith('@c.us')) {
    // Sudah dalam format lengkap
    chatId = to;
  } else if (to.includes('@')) {
    // Format lain (misal: @lid)
    chatId = to;
  } else {
    // Nomor telepon biasa, tambahkan @c.us
    chatId = `${formatPhone(to)}@c.us`;
  }

  try {
    await axios.post(`${wahaUrl.replace(/\/$/, '')}/sendText`, {
      session: session,
      chatId: chatId,
      text: message,
      linkPreview,
      linkPreviewHighQuality,
    }, {
      headers: {
        'accept': 'application/json',
        'X-Api-Key': apiKey || '',
        'Content-Type': 'application/json'
      },
      timeout: 60000
    });
    log.info({ chatId, message }, 'Message sent');
  } catch (err: any) {
    log.error({ chatId, error: err?.response?.data || err.message }, 'Failed to send WAHA message');
  }
}

export async function sendWahaMessageToMultiple(recipients: string, message: string, options: SendMessageOptions = {}) {
  const recipientList = recipients.split(',').map(r => r.trim()).filter(r => r);

  log.info({ count: recipientList.length }, 'Sending message to multiple recipients');

  for (const recipient of recipientList) {
    await sendWahaMessage(recipient, message, options);
  }
}

export async function downloadWahaMedia(mediaUrl: string): Promise<{ buffer: Buffer, mimeType: string } | null> {
  const apiKey = process.env.WA_API_KEY;
  
  if (!mediaUrl) {
    log.warn('No media URL provided');
    return null;
  }
  
  try {
    log.info({ mediaUrl }, 'Downloading media');
    const response = await axios.get(mediaUrl, {
      headers: { 
        'X-Api-Key': apiKey || '',
        'accept': '*/*'
      },
      responseType: 'arraybuffer',
      timeout: 60000
    });
    
    const contentType = response.headers['content-type'];
    const mimeType = typeof contentType === 'string' ? contentType : 'image/jpeg';
    log.info({ mimeType, size: response.data.length }, 'Media downloaded');
    
    return {
      buffer: Buffer.from(response.data),
      mimeType: mimeType
    };
  } catch (error: any) {
    log.error({ error: error.message }, 'Failed to download media');
    return null;
  }
}
