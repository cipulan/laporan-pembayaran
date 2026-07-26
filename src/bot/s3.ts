import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { createModuleLogger } from '../utils/logger';

const log = createModuleLogger('s3');

function getS3Client() {
  if (!process.env.B2_ENDPOINT || !process.env.B2_REGION || !process.env.B2_ACCESS_KEY_ID || !process.env.B2_SECRET_ACCESS_KEY) {
    throw new Error("Backblaze B2 credentials not fully configured.");
  }
  
  return new S3Client({
    endpoint: process.env.B2_ENDPOINT,
    region: process.env.B2_REGION,
    credentials: {
      accessKeyId: process.env.B2_ACCESS_KEY_ID,
      secretAccessKey: process.env.B2_SECRET_ACCESS_KEY,
    },
  });
}

export async function uploadToB2(fileName: string, buffer: Buffer): Promise<string> {
  if (!process.env.B2_ENDPOINT || !process.env.B2_BUCKET_NAME) {
    log.warn({ fileName }, 'Backblaze B2 not configured. Skipping upload.');
    return "https://mock-b2.com/view/receipt.pdf";
  }

  const s3 = getS3Client();
  const bucketName = process.env.B2_BUCKET_NAME;

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: fileName,
    Body: buffer,
    ContentType: 'application/pdf',
  });

  await s3.send(command);

  const notaBaseUrl = (process.env.NOTA_BASE_URL || `https://${bucketName}.${process.env.B2_ENDPOINT?.replace('https://', '')}`).replace(/\/$/, '');
  const url = `${notaBaseUrl}/${fileName}`;
  
  log.info({ fileName, url }, 'File uploaded to B2');
  return url;
}

export async function uploadBuktiTransferB2(fileName: string, mimeType: string, buffer: Buffer): Promise<string> {
  const bucketName = process.env.B2_BUCKET_BUKTI_TRANSFER;
  const baseUrl = process.env.BUKTI_TRANSFER_BASE_URL;

  if (!process.env.B2_ENDPOINT || !bucketName || !baseUrl) {
    log.warn({ fileName }, 'Bukti transfer B2 not configured. Skipping upload.');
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
  log.info({ fileName, url }, 'Bukti transfer uploaded to B2');
  return url;
}
