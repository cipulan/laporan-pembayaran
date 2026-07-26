import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import logger from '../utils/logger';

export interface RequestWithId extends Request {
  requestId?: string;
  userId?: string;
}

const requestLogger = (req: Request, res: Response, next: NextFunction) => {
  const requestId = randomUUID();
  (req as RequestWithId).requestId = requestId;

  res.setHeader('X-Request-ID', requestId);

  const start = Date.now();

  logger.info({
    requestId,
    method: req.method,
    url: req.url,
    ip: req.ip,
    userAgent: req.get('user-agent'),
  }, `Incoming request: ${req.method} ${req.url}`);

  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.info({
      requestId,
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      duration: `${duration}ms`,
    }, `Request completed: ${req.method} ${req.url} ${res.statusCode}`);
  });

  next();
};

export default requestLogger;
