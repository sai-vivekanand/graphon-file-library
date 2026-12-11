import 'server-only';
import { S3Client } from '@aws-sdk/client-s3';
import { S3_ENDPOINT } from './config';

export function apiKey() {
  const key = process.env.GRAPHON_API_KEY;
  if (!key || !/^[^_]+_[^.]+\..+$/.test(key)) {
    throw new Error('Graphon is not configured. Set GRAPHON_API_KEY on the server.');
  }
  return key;
}

let client: S3Client | undefined;
export function storage() {
  const key = apiKey();
  return client ??= new S3Client({
    endpoint: S3_ENDPOINT,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: key.slice(key.indexOf('_') + 1, key.indexOf('.')),
      secretAccessKey: key,
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}
