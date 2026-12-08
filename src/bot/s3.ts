import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { createModuleLogger } from '../utils/logger';

const log = createModuleLogger('s3');

function getS3Client() {
  if (!process.env.S3_ENDPOINT || !process.env.S3_REGION || !process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) {
    throw new Error("S3 credentials not fully configured.");
  }
  
  return new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    },
  });
}

export function getNotaBaseUrl(): string {
  if (!process.env.S3_ENDPOINT || !process.env.S3_BUCKET_NOTA) {
    return 'https://mock-s3.com/view';
  }
  const bucketName = process.env.S3_BUCKET_NOTA;
  return (process.env.NOTA_BASE_URL || `https://${bucketName}.${process.env.S3_ENDPOINT?.replace('https://', '')}`).replace(/\/$/, '');
}

export async function uploadToS3(fileName: string, buffer: Buffer, contentType = 'application/pdf'): Promise<string> {
  if (!process.env.S3_ENDPOINT || !process.env.S3_BUCKET_NOTA) {
    log.warn({ fileName }, 'S3 not configured. Skipping upload.');
    return `${getNotaBaseUrl()}/${fileName}`;
  }

  const s3 = getS3Client();
  const bucketName = process.env.S3_BUCKET_NOTA;

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: fileName,
    Body: buffer,
    ContentType: contentType,
  });

  await s3.send(command);

  const url = `${getNotaBaseUrl()}/${fileName}`;

  log.info({ fileName, url }, 'File uploaded to S3');
  return url;
}

export async function uploadBuktiTransferS3(fileName: string, mimeType: string, buffer: Buffer): Promise<string> {
  const bucketName = process.env.S3_BUCKET_BUKTI_TRANSFER;
  const baseUrl = process.env.BUKTI_TRANSFER_BASE_URL;

  if (!process.env.S3_ENDPOINT || !bucketName || !baseUrl) {
    log.warn({ fileName }, 'Bukti transfer S3 not configured. Skipping upload.');
    return '';
  }

  const s3 = getS3Client();

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: fileName,
    Body: buffer,
    ContentType: mimeType,
  });

  await s3.send(command);

  const url = `${baseUrl.replace(/\/$/, '')}/${fileName}`;
  log.info({ fileName, url }, 'Bukti transfer uploaded to S3');
  return url;
}
