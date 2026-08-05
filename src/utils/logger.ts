import pino from 'pino';
import path from 'path';
import fs from 'fs';

// Set timezone from env or default to Asia/Jakarta
process.env.TZ = process.env.TZ || 'Asia/Jakarta';

const isProduction = process.env.NODE_ENV === 'production';
const logLevel = process.env.LOG_LEVEL || (isProduction ? 'info' : 'debug');
const logDir = process.env.LOG_DIR || './logs';

// Ensure log directory exists
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

const logFile = path.join(logDir, 'app.log');

// Create transport for file logging with rotation
const fileTransport = pino.transport({
  target: 'pino-roll',
  options: {
    file: logFile,
    extension: '.log',
    dateFormat: 'Y-MM-DD',
    limit: { count: 7 },
    mkdir: true,
  },
});

// Create transport for console output
const consoleTransport = pino.transport({
  target: 'pino-pretty',
  options: {
    colorize: true,
    translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
    ignore: 'pid,hostname',
  },
});

const logger = pino({
  level: logLevel,
  formatters: {
    level: (label) => {
      return { level: label };
    },
  },
  timestamp: () => {
    const now = new Date();
    const jakartaTime = now.toLocaleString('sv-SE', { timeZone: process.env.TZ });
    return `,"time":"${jakartaTime.replace(' ', 'T')}+07:00"`;
  },
  base: {
    pid: false,
    hostname: false,
  },
}, pino.multistream([
  { stream: process.stdout, level: logLevel },
  { stream: fileTransport, level: logLevel },
]));

export default logger;

export function createModuleLogger(module: string) {
  return logger.child({ module });
}
