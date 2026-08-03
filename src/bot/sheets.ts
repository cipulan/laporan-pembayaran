import { google } from 'googleapis';
import { readFileSync } from 'fs';
import { getWhitelistCache } from './redis';
import { createModuleLogger } from '../utils/logger';

const log = createModuleLogger('sheets');

export interface StudentData {
  nama_lengkap: string;
  kelas: string;
  nama_kelas: string;
}

export interface WhitelistEntry {
  phone: string;
  name: string;
}

function getGoogleAuth() {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON) {
    throw new Error('GOOGLE_APPLICATION_CREDENTIALS_JSON is not configured');
  }
  
  const value = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON.trim();
  let credentials: any;
  
  if (value.startsWith('{')) {
    credentials = JSON.parse(value);
  } else {
    credentials = JSON.parse(readFileSync(value, 'utf-8'));
  }
  
  return new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

export async function isUserAuthorized(phone: string): Promise<{ authorized: boolean; name: string }> {
  const whitelist = await getWhitelistCache();
  
  // Strip device suffix for matching
  const basePhone = phone.replace(/:\d+$/, '');
  
  if (whitelist.length > 0) {
    const entry = whitelist.find((w: WhitelistEntry) => w.phone === phone || w.phone === basePhone);
    return {
      authorized: !!entry,
      name: entry?.name || phone
    };
  }
  
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON || !process.env.GOOGLE_SHEETS_ID) {
    log.warn({ phone }, 'Google Sheets credentials not found. Defaulting to authorized.');
    return { authorized: true, name: phone };
  }

  try {
    const auth = getGoogleAuth();
    const sheets = google.sheets({ version: 'v4', auth });
    
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: process.env.GOOGLE_SHEETS_ID,
      range: 'DaftarGuru!A:B',
    });

    const rows = response.data.values || [];
    const dataRows = rows.slice(1);
    
    // Strip device suffix for matching
    const basePhone = phone.replace(/:\d+$/, '');
    
    for (const row of dataRows) {
      const rowPhone = String(row[0]).trim();
      if (rowPhone === phone || rowPhone === basePhone) {
        return { authorized: true, name: row[1] || phone };
      }
    }
    
    return { authorized: false, name: phone };
  } catch (error: any) {
    log.error({ phone, error: error.message }, 'Error validating user against Google Sheets');
    return { authorized: false, name: phone };
  }
}

export async function loadWhitelist(): Promise<WhitelistEntry[]> {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON || !process.env.GOOGLE_SHEETS_ID) {
    log.warn('Google Sheets not configured. Cannot load DaftarGuru.');
    return [];
  }

  try {
    const auth = getGoogleAuth();
    const sheets = google.sheets({ version: 'v4', auth });
    
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: process.env.GOOGLE_SHEETS_ID,
      range: 'DaftarGuru!A:B',
    });

    const rows = response.data.values || [];
    const dataRows = rows.slice(1);
    
    const whitelist = dataRows.map(row => ({
      phone: String(row[0] || '').trim(),
      name: String(row[1] || '').trim()
    }));
    
    log.info({ count: whitelist.length }, 'Whitelist loaded from Google Sheets');
    return whitelist;
  } catch (error: any) {
    log.error({ error: error.message }, 'Error loading whitelist from Google Sheets');
    return [];
  }
}

export async function appendTransaction(data: {
  teacher_name: string;
  student_name: string;
  class_name: string;
  class_group: string;
  amount: number;
  keterangan: string;
  b2Url: string;
  driveUrl?: string;
}): Promise<void> {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON || !process.env.GOOGLE_SHEETS_ID) {
    log.warn({ data }, 'Google Sheets not configured. Skipping append row.');
    return;
  }

  const auth = getGoogleAuth();
  const sheets = google.sheets({ version: 'v4', auth });

  await sheets.spreadsheets.values.append({
    spreadsheetId: process.env.GOOGLE_SHEETS_ID,
    range: 'DataTransaksi!A:I',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [
        [
          new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' }).replace('T', ' '),
          data.teacher_name,
          data.student_name,
          data.class_name,
          data.class_group,
          data.amount,
          data.keterangan,
          data.b2Url,
          data.driveUrl || ''
        ]
      ]
    }
  });
  
  log.info({ student_name: data.student_name, amount: data.amount }, 'Transaction appended to Google Sheets');
}

export async function loadStudents(): Promise<StudentData[]> {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON || !process.env.GOOGLE_SHEETS_ID) {
    log.warn('Google Sheets not configured. Cannot load students.');
    return [];
  }

  try {
    const auth = getGoogleAuth();
    const sheets = google.sheets({ version: 'v4', auth });
    
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: process.env.GOOGLE_SHEETS_ID,
      range: 'Siswa!A:C',
    });

    const rows = response.data.values || [];
    const dataRows = rows.slice(1);
    
    const students = dataRows.map(row => ({
      nama_lengkap: String(row[0] || '').trim(),
      kelas: String(row[1] || '').trim(),
      nama_kelas: String(row[2] || '').trim()
    }));
    
    log.info({ count: students.length }, 'Students loaded from Google Sheets');
    return students;
  } catch (error: any) {
    log.error({ error: error.message }, 'Error loading students from Google Sheets');
    return [];
  }
}
