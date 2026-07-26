import { Redis } from 'ioredis';
import { createModuleLogger } from '../utils/logger';

const log = createModuleLogger('redis');

let redisClient: Redis | null = null;
let redisIsReady = false;

export function getRedisClient(): Redis | null {
  if (!redisClient && process.env.REDIS_URL) {
    redisClient = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: null,
      retryStrategy(times) {
        if (times > 3) {
          log.warn('Redis connection failed too many times. Stopping retries.');
          return null;
        }
        return Math.min(times * 100, 3000);
      }
    });
    
    redisClient.on('error', (err: any) => {
      log.warn({ error: err.message }, 'Redis connection error');
      if (err.message && err.message.includes('NOAUTH')) {
        log.warn('Authentication required but not provided. Disconnecting Redis.');
        redisClient?.disconnect();
        redisIsReady = false;
      }
    });

    redisClient.on('ready', () => {
      redisIsReady = true;
      log.info('Redis connected and ready');
    });
  }
  return redisClient;
}

export function isRedisReady() {
  return redisIsReady;
}

export async function testRedisConnection(): Promise<boolean> {
  const client = getRedisClient();
  if (!client) return false;
  
  try {
    await client.ping();
    return true;
  } catch (error: any) {
    log.warn({ error: error.message }, 'Redis ping failed');
    if (error.message && error.message.includes('NOAUTH')) {
      client.disconnect();
    }
    return false;
  }
}

const SESSION_TTL_SECONDS = 3600; // 1 hour (default)
const SESSION_TTL_INCOMPLETE = 540; // 9 minutes
const SESSION_TTL_CONFIRMATION = 240; // 4 minutes

export async function getUserSession(phone: string): Promise<any | null> {
  const client = getRedisClient();
  if (!client) return null;
  const data = await client.get(`session:${phone}`);
  if (data) {
    return JSON.parse(data);
  }
  return null;
}

export async function saveUserSession(phone: string, sessionData: any, ttlType?: 'incomplete' | 'confirmation'): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  
  let ttl = SESSION_TTL_SECONDS;
  if (ttlType === 'incomplete') {
    ttl = SESSION_TTL_INCOMPLETE;
  } else if (ttlType === 'confirmation') {
    ttl = SESSION_TTL_CONFIRMATION;
  }
  
  await client.set(`session:${phone}`, JSON.stringify(sessionData), 'EX', ttl);
  log.debug({ phone, ttlType, ttl }, 'Session saved');
}

export async function deleteUserSession(phone: string): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  await client.del(`session:${phone}`);
  log.debug({ phone }, 'Session deleted');
}

export async function getStudentsCache(): Promise<any[]> {
  const client = getRedisClient();
  if (!client) return [];
  const data = await client.get('students');
  if (data) {
    return JSON.parse(data);
  }
  return [];
}

export async function setStudentsCache(students: any[]): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  await client.set('students', JSON.stringify(students));
  log.info({ count: students.length }, 'Students cache updated');
}

export async function getWhitelistCache(): Promise<any[]> {
  const client = getRedisClient();
  if (!client) return [];
  const data = await client.get('whitelist');
  if (data) {
    return JSON.parse(data);
  }
  return [];
}

export async function setWhitelistCache(whitelist: any[]): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  await client.set('whitelist', JSON.stringify(whitelist));
  log.info({ count: whitelist.length }, 'Whitelist cache updated');
}
