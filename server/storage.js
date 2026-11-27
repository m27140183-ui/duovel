// Neon Object Storage (S3-mos). AWS_* o'zgaruvchilari `neon deploy` / `neon env pull` orqali beriladi.
// Sozlanmagan bo'lsa (lokal SQLite rejimi) rasmlar bazadagi `uploads` jadvalida saqlanadi.
import './config.js'; // .env avval yuklansin
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';

export const BUCKET = process.env.STORAGE_BUCKET || 'uploads';
export const storageEnabled = !!(process.env.AWS_ENDPOINT_URL_S3 && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);

// Neon path-style manzillashni talab qiladi; endpoint, region va kalitlar AWS_* env'dan olinadi
const s3 = storageEnabled ? new S3Client({ forcePathStyle: true }) : null;

export async function putObject(key, body, contentType) {
  await s3.send(new PutObjectCommand({
    Bucket: BUCKET, Key: key, Body: body, ContentType: contentType,
    CacheControl: 'public, max-age=31536000, immutable', // har bir rasm yangi kalit bilan yoziladi
  }));
}

/** Obyektni o'qiydi; topilmasa null qaytaradi */
export async function getObject(key) {
  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    return { body: Buffer.from(await r.Body.transformToByteArray()), contentType: r.ContentType || 'application/octet-stream' };
  } catch (e) {
    if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null;
    throw e;
  }
}
