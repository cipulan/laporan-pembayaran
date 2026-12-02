import axios from 'axios';
import { exec } from 'child_process';
import { google } from 'googleapis';
import { readFileSync } from 'fs';
import { S3Client, HeadBucketCommand } from '@aws-sdk/client-s3';
import { getRedisClient } from '../bot/redis';
import { createModuleLogger } from './logger';

const log = createModuleLogger('health');

export interface HealthResult {
  service: string;
  status: 'ok' | 'error' | 'warning';
  message: string;
  latency?: number;
  details?: any;
}

export interface HealthReport {
  status: 'ok' | 'degraded' | 'down';
  timestamp: string;
  services: HealthResult[];
}

function getGoogleAuth() {
  const value = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON?.trim();
  if (!value) throw new Error('GOOGLE_APPLICATION_CREDENTIALS_JSON not configured');
  
  const credentials = value.startsWith('{') 
    ? JSON.parse(value) 
    : JSON.parse(readFileSync(value, 'utf-8'));
  
  return new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

function getS3Client() {
  return new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    },
  });
}

export async function checkRedis(): Promise<HealthResult> {
  const start = Date.now();
  try {
    const client = getRedisClient();
    if (!client) {
      return { service: 'Redis', status: 'error', message: 'Not configured' };
    }
    await client.ping();
    return {
      service: 'Redis',
      status: 'ok',
      message: 'Connected',
      latency: Date.now() - start
    };
  } catch (error: any) {
    return {
      service: 'Redis',
      status: 'error',
      message: error.message,
      latency: Date.now() - start
    };
  }
}

export async function checkWaha(): Promise<HealthResult> {
  const start = Date.now();
  const wahaUrl = process.env.WAHA_API_URL;
  const apiKey = process.env.WA_API_KEY;

  if (!wahaUrl) {
    return { service: 'WAHA API', status: 'warning', message: 'Not configured' };
  }

  try {
    const response = await axios.get(`${wahaUrl.replace(/\/$/, '')}/../health`, {
      headers: { 'X-Api-Key': apiKey || '' },
      timeout: 10000
    });
    const sessions = response.data?.info?.sessions || [];
    const activeSession = sessions.find((s: any) => s.status === 'WORKING');
    return {
      service: 'WAHA API',
      status: 'ok',
      message: activeSession ? `Session: ${activeSession.name}` : 'API accessible',
      latency: Date.now() - start,
      details: { sessions: sessions.map((s: any) => ({ name: s.name, status: s.status })) }
    };
  } catch (error: any) {
    return {
      service: 'WAHA API',
      status: 'error',
      message: error.message,
      latency: Date.now() - start
    };
  }
}

export async function checkGoogleSheets(): Promise<HealthResult> {
  const start = Date.now();
  try {
    const auth = getGoogleAuth();
    const sheets = google.sheets({ version: 'v4', auth });
    await sheets.spreadsheets.get({
      spreadsheetId: process.env.GOOGLE_SHEETS_ID,
      fields: 'spreadsheetId'
    });
    return {
      service: 'Google Sheets',
      status: 'ok',
      message: 'API accessible',
      latency: Date.now() - start
    };
  } catch (error: any) {
    return {
      service: 'Google Sheets',
      status: 'error',
      message: error.message,
      latency: Date.now() - start
    };
  }
}

export async function checkS3Nota(): Promise<HealthResult> {
  const start = Date.now();
  try {
    const s3 = getS3Client();
    await s3.send(new HeadBucketCommand({ Bucket: process.env.S3_BUCKET_NOTA }));
    return {
      service: 'S3 (Nota)',
      status: 'ok',
      message: 'Bucket accessible',
      latency: Date.now() - start
    };
  } catch (error: any) {
    return {
      service: 'S3 (Nota)',
      status: 'error',
      message: error.message,
      latency: Date.now() - start
    };
  }
}

export async function checkS3Bukti(): Promise<HealthResult> {
  const start = Date.now();
  try {
    const s3 = getS3Client();
    await s3.send(new HeadBucketCommand({ Bucket: process.env.S3_BUCKET_BUKTI_TRANSFER }));
    return {
      service: 'S3 (Bukti)',
      status: 'ok',
      message: 'Bucket accessible',
      latency: Date.now() - start
    };
  } catch (error: any) {
    return {
      service: 'S3 (Bukti)',
      status: 'error',
      message: error.message,
      latency: Date.now() - start
    };
  }
}

export async function checkWkhtmltopdf(): Promise<HealthResult> {
  const start = Date.now();
  return new Promise((resolve) => {
    exec('wkhtmltopdf --version', { timeout: 5000 }, (error, stdout) => {
      if (error) {
        resolve({
          service: 'wkhtmltopdf',
          status: 'error',
          message: 'Not found or not executable',
          latency: Date.now() - start
        });
      } else {
        resolve({
          service: 'wkhtmltopdf',
          status: 'ok',
          message: stdout.trim(),
          latency: Date.now() - start
        });
      }
    });
  });
}

function aiErrorMessage(error: any): string {
  const status = error?.response?.status;
  const detail = error?.response?.data?.error?.message || error.message;
  if (status === 401) return `AI API key invalid (401): ${detail}`;
  if (status === 429) return `AI API rate limited (429): ${detail}`;
  if (status) return `AI API error (${status}): ${detail}`;
  return detail;
}

// AI_BASE_URL points at the chat-completions endpoint (same default as
// src/bot/ai.ts); the provider health endpoint lives at /api/health on the
// same host, e.g. https://9router.pingsut.com/api/health -> {"ok":true}.
function getHealthUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  if (trimmed.endsWith('/v1/chat/completions')) {
    return trimmed.slice(0, -'/v1/chat/completions'.length) + '/api/health';
  }
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed.slice(0, -'/chat/completions'.length) + '/api/health';
  }
  return `${trimmed}/api/health`;
}

const AI_BASE_URL_DEFAULT = 'https://9router.pingsut.com/v1/chat/completions';
const AI_MODEL_DEFAULT = 'gpt-codek';

// Lightweight check used by /api/health: GET provider /api/health, no tokens generated.
export async function checkAiApi(): Promise<HealthResult> {
  const start = Date.now();
  const apiKey = process.env.AI_API_KEY;
  const baseUrl = process.env.AI_BASE_URL || AI_BASE_URL_DEFAULT;

  if (!apiKey) {
    return { service: 'AI API', status: 'warning', message: 'Not configured' };
  }

  try {
    const response = await axios.get(getHealthUrl(baseUrl), {
      headers: { 'Authorization': `Bearer ${apiKey}` },
      timeout: 5000
    });
    if (response.data?.ok !== true) {
      return {
        service: 'AI API',
        status: 'error',
        message: 'AI API health check did not return ok:true',
        latency: Date.now() - start
      };
    }
    return {
      service: 'AI API',
      status: 'ok',
      message: 'AI API healthy',
      latency: Date.now() - start
    };
  } catch (error: any) {
    return {
      service: 'AI API',
      status: 'error',
      message: aiErrorMessage(error),
      latency: Date.now() - start
    };
  }
}

let deepCheckCache: { at: number; result: HealthResult } | null = null;
const DEEP_CHECK_CACHE_TTL_MS = 10 * 60_000;

// Deep check used by /api/health/ai only: a real 1-token chat completion,
// result cached 10 minutes so monitoring doesn't burn tokens.
export async function checkAiApiDeep(): Promise<HealthResult> {
  if (deepCheckCache && Date.now() - deepCheckCache.at < DEEP_CHECK_CACHE_TTL_MS) {
    return { ...deepCheckCache.result, message: `${deepCheckCache.result.message} (cached)` };
  }

  const start = Date.now();
  const apiKey = process.env.AI_API_KEY;
  const baseUrl = process.env.AI_BASE_URL || AI_BASE_URL_DEFAULT;
  const model = process.env.AI_MODEL || AI_MODEL_DEFAULT;

  if (!apiKey) {
    return { service: 'AI API (deep)', status: 'warning', message: 'Not configured' };
  }

  let result: HealthResult;
  try {
    const response = await axios.post(baseUrl, {
      model,
      messages: [{ role: 'user', content: 'Hi' }],
      max_tokens: 1,
      stream: false
    }, {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      timeout: 10000
    });
    if (!response.data?.choices?.[0]) {
      result = {
        service: 'AI API (deep)',
        status: 'error',
        message: 'AI API returned no choices',
        latency: Date.now() - start
      };
    } else {
      result = {
        service: 'AI API (deep)',
        status: 'ok',
        message: `Model ${model} responded`,
        latency: Date.now() - start
      };
    }
  } catch (error: any) {
    result = {
      service: 'AI API (deep)',
      status: 'error',
      message: aiErrorMessage(error),
      latency: Date.now() - start
    };
  }

  deepCheckCache = { at: Date.now(), result };
  return result;
}

export async function checkAllServices(): Promise<HealthReport> {
  const start = Date.now();
  
  log.info('Starting health check for all services');

  const checks = await Promise.allSettled([
    checkRedis(),
    checkWaha(),
    checkGoogleSheets(),
    checkS3Nota(),
    checkS3Bukti(),
    checkWkhtmltopdf(),
    checkAiApi(),
  ]);

  const services: HealthResult[] = checks.map((result) => {
    if (result.status === 'fulfilled') {
      return result.value;
    }
    return {
      service: 'Unknown',
      status: 'error',
      message: 'Check failed unexpectedly'
    };
  });

  const hasError = services.some(s => s.status === 'error');
  const hasWarning = services.some(s => s.status === 'warning');

  let overallStatus: 'ok' | 'degraded' | 'down' = 'ok';
  if (hasError) {
    const errorCount = services.filter(s => s.status === 'error').length;
    overallStatus = errorCount >= services.length / 2 ? 'down' : 'degraded';
  } else if (hasWarning) {
    overallStatus = 'degraded';
  }

  const report: HealthReport = {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    services
  };

  log.info({ status: overallStatus, duration: Date.now() - start }, 'Health check completed');

  return report;
}
