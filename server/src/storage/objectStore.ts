import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { ConfigurationError, type AppConfig, type S3SseMode } from '../config.ts';
import { AppError } from '../errors.ts';

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15,728,640 bytes

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/csv',
  'application/xml',
  'text/xml',
] as const;

export type AllowedAttachmentMimeType = (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number];

export interface ValidateAttachmentInput {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  expectedSha256?: string;
}

export interface ValidatedAttachmentPayload {
  fileName: string;
  mimeType: AllowedAttachmentMimeType;
  sizeBytes: number;
  sha256Hex: string;
}

export interface PutObjectInput {
  key: string;
  body: Buffer;
  mimeType: string;
  sha256Hex: string;
}

export interface PutObjectResult {
  encryptionAlgorithm: string;
  encryptionIv: string | null;
  encryptionAuthTag: string | null;
}

export interface GetObjectInput {
  key: string;
  expectedSha256Hex: string;
  encryptionAlgorithm: string;
  encryptionIv: string | null;
  encryptionAuthTag: string | null;
}

export interface PresignedUploadInput {
  key: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hex: string;
  expiresInSeconds?: number;
}

export interface PresignedUploadResult {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
}

export interface ObjectStore {
  readonly backend: 'local' | 's3';
  readonly encryptionAlgorithm?: string;
  putObject(input: PutObjectInput): Promise<PutObjectResult>;
  getObject(input: GetObjectInput): Promise<Buffer>;
  getObjectStream(input: GetObjectInput): Promise<Readable>;
  deleteObject(key: string): Promise<void>;
  createPresignedUploadUrl?(input: PresignedUploadInput): PresignedUploadResult;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const EMPTY_PAYLOAD_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export function sanitizeAttachmentFileName(fileName: string): string {
  if (typeof fileName !== 'string') {
    throw new AppError(400, 'INVALID_FILE_NAME', 'Attachment fileName is required.');
  }
  let sanitized = '';
  for (const ch of fileName) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f) ||
      ch === '/' ||
      ch === '\\' ||
      ch === '"' ||
      ch === "'" ||
      ch === ';'
    ) {
      continue;
    }
    sanitized += ch;
  }
  const trimmed = sanitized.trim();
  if (trimmed.length === 0) {
    throw new AppError(400, 'INVALID_FILE_NAME', 'Attachment fileName is required.');
  }
  if (trimmed.length > 255) {
    throw new AppError(400, 'INVALID_FILE_NAME', 'Attachment fileName must not exceed 255 characters.');
  }
  return trimmed;
}

export function normalizeAttachmentMimeType(mimeType: string): AllowedAttachmentMimeType {
  if (typeof mimeType !== 'string') {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported attachment media type.');
  }
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!(ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(normalized)) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', `Unsupported attachment media type: ${normalized || 'unknown'}.`);
  }
  return normalized as AllowedAttachmentMimeType;
}

function decodeStrictUtf8NoNul(buffer: Buffer): string {
  if (buffer.includes(0)) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Attachment payload contains invalid NUL bytes.');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Attachment payload is not valid UTF-8 text.');
  }
}

function assertMagicBytesMatch(mimeType: AllowedAttachmentMimeType, buffer: Buffer): void {
  switch (mimeType) {
    case 'application/pdf': {
      if (buffer.length < PDF_MAGIC.length || !buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
        throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Attachment content does not match application/pdf.');
      }
      return;
    }
    case 'image/png': {
      if (buffer.length < PNG_MAGIC.length || !buffer.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
        throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Attachment content does not match image/png.');
      }
      return;
    }
    case 'image/jpeg': {
      if (buffer.length < 3 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
        throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Attachment content does not match image/jpeg.');
      }
      return;
    }
    case 'application/xml':
    case 'text/xml': {
      const text = decodeStrictUtf8NoNul(buffer);
      const stripped = text.replace(/^\uFEFF/, '').trimStart();
      if (!stripped.startsWith('<')) {
        throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', `Attachment content does not match ${mimeType}.`);
      }
      return;
    }
    case 'text/csv': {
      decodeStrictUtf8NoNul(buffer);
      return;
    }
  }
}

export function validateAttachmentPayload(input: ValidateAttachmentInput): ValidatedAttachmentPayload {
  const fileName = sanitizeAttachmentFileName(input.fileName);
  const mimeType = normalizeAttachmentMimeType(input.mimeType);

  if (!Buffer.isBuffer(input.buffer) || input.buffer.length === 0) {
    throw new AppError(400, 'EMPTY_ATTACHMENT', 'Attachment payload cannot be empty.');
  }
  if (input.buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Attachment exceeds maximum allowed size of 15 MiB.');
  }

  assertMagicBytesMatch(mimeType, input.buffer);

  const sha256Hex = createHash('sha256').update(input.buffer).digest('hex');
  if (input.expectedSha256 !== undefined) {
    const normalizedExpected = input.expectedSha256.trim().toLowerCase();
    if (!SHA256_HEX_PATTERN.test(normalizedExpected) || normalizedExpected !== sha256Hex) {
      throw new AppError(400, 'CHECKSUM_MISMATCH', 'Attachment SHA-256 checksum does not match payload.');
    }
  }

  return {
    fileName,
    mimeType,
    sizeBytes: input.buffer.length,
    sha256Hex,
  };
}

function decodeEncryptionKey(rawKey: Buffer | string): Buffer {
  if (Buffer.isBuffer(rawKey)) {
    if (rawKey.length !== 32) {
      throw new ConfigurationError(['LocalEncryptedObjectStore encryptionKey must be 32 bytes.']);
    }
    return Buffer.from(rawKey);
  }
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  if (/^[A-Za-z0-9+/]+=*$/.test(trimmed)) {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === 32) {
      return buf;
    }
  }
  throw new ConfigurationError(['LocalEncryptedObjectStore encryptionKey must be 32 bytes (64-hex or base64).']);
}

function* chunkBuffer(buffer: Buffer, chunkSize = 64 * 1024): Generator<Buffer> {
  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    yield buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
  }
}

function bufferToReadable(buffer: Buffer): Readable {
  return Readable.from(chunkBuffer(buffer, 64 * 1024), {
    objectMode: false,
    highWaterMark: 64 * 1024,
  });
}

async function readStreamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks);
}

export function assertValidStorageKey(key: string): string[] {
  if (
    typeof key !== 'string' ||
    key.length === 0 ||
    key.includes('\u0000') ||
    key.includes('\\') ||
    key.startsWith('/')
  ) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid storage key.');
  }
  const segments = key.split('/');
  for (const segment of segments) {
    if (segment.length === 0 || segment === '.' || segment === '..') {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid storage key.');
    }
  }
  return segments;
}

export interface LocalEncryptedObjectStoreOptions {
  rootDir: string;
  encryptionKey?: Buffer | string;
  encryptionKeyHex?: string;
}

export class LocalEncryptedObjectStore implements ObjectStore {
  readonly backend = 'local' as const;
  readonly encryptionAlgorithm = 'AES-256-GCM';
  private readonly rootDir: string;
  private readonly encryptionKey?: Buffer;

  constructor(options: LocalEncryptedObjectStoreOptions) {
    this.rootDir = path.resolve(options.rootDir);
    const rawKey = options.encryptionKey ?? options.encryptionKeyHex;
    this.encryptionKey = rawKey !== undefined ? decodeEncryptionKey(rawKey) : undefined;
  }

  private requireEncryptionKey(): Buffer {
    if (!this.encryptionKey) {
      throw new AppError(
        500,
        'STORAGE_ENCRYPTION_KEY_MISSING',
        'STORAGE_ENCRYPTION_KEY must be configured for local vault storage in production.',
      );
    }
    return this.encryptionKey;
  }

  private resolveSafePath(key: string): string {
    const segments = assertValidStorageKey(key);
    const resolved = path.resolve(this.rootDir, ...segments);
    const rootWithSep = this.rootDir.endsWith(path.sep) ? this.rootDir : `${this.rootDir}${path.sep}`;
    if (!resolved.startsWith(rootWithSep)) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Storage key resolves outside vault root.');
    }
    return resolved;
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    const encryptionKey = this.requireEncryptionKey();
    const targetPath = this.resolveSafePath(input.key);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(input.body), cipher.final()]);
    const authTag = cipher.getAuthTag();

    await mkdir(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp.${randomUUID()}`;
    try {
      await writeFile(tmpPath, encrypted);
      await rename(tmpPath, targetPath);
    } catch (error) {
      await rm(tmpPath, { force: true }).catch(() => undefined);
      throw error;
    }

    return {
      encryptionAlgorithm: 'AES-256-GCM',
      encryptionIv: iv.toString('hex'),
      encryptionAuthTag: authTag.toString('hex'),
    };
  }

  async getObjectStream(input: GetObjectInput): Promise<Readable> {
    const encryptionKey = this.requireEncryptionKey();
    const targetPath = this.resolveSafePath(input.key);
    if (
      input.encryptionAlgorithm !== 'AES-256-GCM' ||
      !input.encryptionIv ||
      !input.encryptionAuthTag ||
      !/^[0-9a-f]{24}$/i.test(input.encryptionIv) ||
      !/^[0-9a-f]{32}$/i.test(input.encryptionAuthTag)
    ) {
      throw new AppError(500, 'ATTACHMENT_INTEGRITY_ERROR', 'Attachment encryption metadata is invalid.');
    }

    const iv = Buffer.from(input.encryptionIv, 'hex');
    const authTag = Buffer.from(input.encryptionAuthTag, 'hex');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, iv);
    decipher.setAuthTag(authTag);

    const fileStream = createReadStream(targetPath, { highWaterMark: 64 * 1024 });
    const hash = createHash('sha256');
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    try {
      for await (const chunk of fileStream) {
        const decrypted = decipher.update(chunk as Buffer);
        if (decrypted.length > 0) {
          totalBytes += decrypted.length;
          if (totalBytes > MAX_ATTACHMENT_BYTES) {
            fileStream.destroy();
            throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Attachment exceeds maximum allowed size of 15 MiB.');
          }
          hash.update(decrypted);
          chunks.push(decrypted);
        }
      }
      const finalChunk = decipher.final();
      if (finalChunk.length > 0) {
        totalBytes += finalChunk.length;
        if (totalBytes > MAX_ATTACHMENT_BYTES) {
          fileStream.destroy();
          throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Attachment exceeds maximum allowed size of 15 MiB.');
        }
        hash.update(finalChunk);
        chunks.push(finalChunk);
      }
    } catch (error) {
      fileStream.destroy();
      if (error instanceof AppError) {
        throw error;
      }
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'ENOENT' || code === 'EACCES' || code === 'EISDIR' || code === 'ENOTDIR') {
        throw new AppError(500, 'ATTACHMENT_INTEGRITY_ERROR', 'Attachment blob is missing or unreadable.');
      }
      throw new AppError(500, 'ATTACHMENT_INTEGRITY_ERROR', 'Attachment decryption failed integrity verification.');
    }

    const actualSha256 = hash.digest('hex');
    if (actualSha256 !== input.expectedSha256Hex.toLowerCase()) {
      throw new AppError(500, 'ATTACHMENT_INTEGRITY_ERROR', 'Attachment SHA-256 checksum verification failed.');
    }

    return bufferToReadable(Buffer.concat(chunks));
  }

  async getObject(input: GetObjectInput): Promise<Buffer> {
    this.requireEncryptionKey();
    const stream = await this.getObjectStream(input);
    return readStreamToBuffer(stream);
  }

  async deleteObject(key: string): Promise<void> {
    const targetPath = this.resolveSafePath(key);
    await rm(targetPath, { force: true });
  }
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

function sha256HexString(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate,
    dateStamp: amzDate.slice(0, 8),
  };
}

export interface S3ObjectStoreOptions {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  sseMode?: S3SseMode;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export class S3ObjectStore implements ObjectStore {
  readonly backend = 's3' as const;
  private readonly endpointUrl: URL;
  private readonly basePath: string;
  private readonly region: string;
  private readonly bucket: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly sseMode: S3SseMode;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;

  constructor(options: S3ObjectStoreOptions) {
    this.endpointUrl = new URL(options.endpoint);
    this.basePath = this.endpointUrl.pathname.replace(/\/+$/, '');
    this.region = options.region;
    this.bucket = options.bucket;
    this.accessKeyId = options.accessKeyId;
    this.secretAccessKey = options.secretAccessKey;
    this.sseMode = options.sseMode ?? 'AES256';
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  private buildObjectTarget(key: string): { url: string; canonicalUri: string; host: string } {
    const segments = assertValidStorageKey(key);
    const encodedSegments = [encodeRfc3986(this.bucket), ...segments.map(encodeRfc3986)];
    const canonicalUri = `${this.basePath}/${encodedSegments.join('/')}`;
    return {
      url: `${this.endpointUrl.origin}${canonicalUri}`,
      canonicalUri,
      host: this.endpointUrl.host,
    };
  }

  private deriveSigningKey(dateStamp: string): Buffer {
    const kDate = hmacSha256(`AWS4${this.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.region);
    const kService = hmacSha256(kRegion, 's3');
    return hmacSha256(kService, 'aws4_request');
  }

  private signHeadersRequest(
    method: 'PUT' | 'GET' | 'DELETE',
    key: string,
    payloadHash: string,
    extraHeaders: Record<string, string> = {},
  ): { url: string; headers: Record<string, string> } {
    const { url, canonicalUri, host } = this.buildObjectTarget(key);
    const { amzDate, dateStamp } = formatAmzDate(this.now());
    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;

    const allHeaders: Record<string, string> = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };
    for (const [k, v] of Object.entries(extraHeaders)) {
      allHeaders[k.toLowerCase()] = v.trim();
    }

    const sortedKeys = Object.keys(allHeaders).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${allHeaders[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256HexString(canonicalRequest)].join('\n');
    const signature = hmacSha256(this.deriveSigningKey(dateStamp), stringToSign).toString('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const requestHeaders: Record<string, string> = { ...allHeaders, authorization };
    delete requestHeaders.host;

    return { url, headers: requestHeaders };
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    const extraHeaders: Record<string, string> = {
      'content-type': input.mimeType,
    };
    if (this.sseMode === 'AES256') {
      extraHeaders['x-amz-server-side-encryption'] = 'AES256';
    }

    const { url, headers } = this.signHeadersRequest('PUT', input.key, input.sha256Hex, extraHeaders);
    const response = await this.fetchImpl(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(input.body),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new AppError(502, 'STORAGE_BACKEND_ERROR', `Object storage PUT failed with status ${response.status}.`);
    }

    return {
      encryptionAlgorithm: this.sseMode === 'AES256' ? 'S3_AES256' : 'NONE',
      encryptionIv: null,
      encryptionAuthTag: null,
    };
  }

  get encryptionAlgorithm(): string {
    return this.sseMode === 'AES256' ? 'S3_AES256' : 'NONE';
  }

  async getObjectStream(input: GetObjectInput): Promise<Readable> {
    const { url, headers } = this.signHeadersRequest('GET', input.key, EMPTY_PAYLOAD_SHA256);
    const response = await this.fetchImpl(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(30_000),
    });

    if (response.status === 404) {
      await response.body?.cancel().catch(() => undefined);
      throw new AppError(500, 'ATTACHMENT_INTEGRITY_ERROR', 'Attachment object not found in storage.', {
        reason: 'OBJECT_NOT_FOUND',
        s3Status: 404,
      });
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new AppError(502, 'STORAGE_BACKEND_ERROR', `Object storage GET failed with status ${response.status}.`);
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader !== null) {
      const parsedLength = Number(contentLengthHeader);
      if (Number.isFinite(parsedLength) && parsedLength > MAX_ATTACHMENT_BYTES) {
        await response.body?.cancel().catch(() => undefined);
        throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Attachment exceeds maximum allowed size of 15 MiB.');
      }
    }

    const hash = createHash('sha256');
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          const buf = Buffer.from(value);
          totalBytes += buf.length;
          if (totalBytes > MAX_ATTACHMENT_BYTES) {
            await reader.cancel().catch(() => undefined);
            throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Attachment exceeds maximum allowed size of 15 MiB.');
          }
          hash.update(buf);
          chunks.push(buf);
        }
      } catch (error) {
        await reader.cancel().catch(() => undefined);
        throw error;
      } finally {
        reader.releaseLock();
      }
    } else {
      const body = Buffer.from(await response.arrayBuffer());
      if (body.length > MAX_ATTACHMENT_BYTES) {
        throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Attachment exceeds maximum allowed size of 15 MiB.');
      }
      hash.update(body);
      chunks.push(body);
    }

    const actualSha256 = hash.digest('hex');
    if (actualSha256 !== input.expectedSha256Hex.toLowerCase()) {
      throw new AppError(500, 'ATTACHMENT_INTEGRITY_ERROR', 'Attachment SHA-256 checksum verification failed.');
    }

    return bufferToReadable(Buffer.concat(chunks));
  }

  async getObject(input: GetObjectInput): Promise<Buffer> {
    const stream = await this.getObjectStream(input);
    return readStreamToBuffer(stream);
  }

  async deleteObject(key: string): Promise<void> {
    const { url, headers } = this.signHeadersRequest('DELETE', key, EMPTY_PAYLOAD_SHA256);
    const response = await this.fetchImpl(url, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok && response.status !== 404 && response.status !== 204) {
      await response.body?.cancel().catch(() => undefined);
      throw new AppError(502, 'STORAGE_BACKEND_ERROR', `Object storage DELETE failed with status ${response.status}.`);
    }
  }

  createPresignedUploadUrl(input: PresignedUploadInput): PresignedUploadResult {
    const { canonicalUri, host } = this.buildObjectTarget(input.key);
    const expiresInSeconds = Math.max(1, Math.min(604_800, Math.floor(input.expiresInSeconds ?? 900)));
    const nowDate = this.now();
    const { amzDate, dateStamp } = formatAmzDate(nowDate);
    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const expiresAt = new Date(nowDate.getTime() + expiresInSeconds * 1000).toISOString();

    const headersToSign: Record<string, string> = {
      'content-type': input.mimeType,
      host,
      'x-amz-content-sha256': input.sha256Hex.toLowerCase(),
    };
    const clientHeaders: Record<string, string> = {
      'content-type': input.mimeType,
      'x-amz-content-sha256': input.sha256Hex.toLowerCase(),
    };
    if (this.sseMode === 'AES256') {
      headersToSign['x-amz-server-side-encryption'] = 'AES256';
      clientHeaders['x-amz-server-side-encryption'] = 'AES256';
    }

    const sortedHeaderKeys = Object.keys(headersToSign).sort();
    const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('');
    const signedHeaders = sortedHeaderKeys.join(';');

    const queryParams: Record<string, string> = {
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${this.accessKeyId}/${credentialScope}`,
      'X-Amz-Date': amzDate,
      'X-Amz-Expires': String(expiresInSeconds),
      'X-Amz-SignedHeaders': signedHeaders,
    };

    const canonicalQueryString = Object.keys(queryParams)
      .sort()
      .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(queryParams[k]!)}`)
      .join('&');

    const canonicalRequest = [
      'PUT',
      canonicalUri,
      canonicalQueryString,
      canonicalHeaders,
      signedHeaders,
      input.sha256Hex.toLowerCase(),
    ].join('\n');

    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256HexString(canonicalRequest)].join('\n');
    const signature = hmacSha256(this.deriveSigningKey(dateStamp), stringToSign).toString('hex');

    return {
      url: `${this.endpointUrl.origin}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`,
      method: 'PUT',
      headers: clientHeaders,
      expiresAt,
    };
  }
}

export function createObjectStore(config: AppConfig): ObjectStore {
  if (config.storageBackend === 'local') {
    return new LocalEncryptedObjectStore({
      rootDir: config.storageLocalDir,
      encryptionKeyHex: config.storageEncryptionKey,
    });
  }

  if (!config.s3Endpoint || !config.s3Bucket || !config.s3AccessKeyId || !config.s3SecretAccessKey) {
    throw new ConfigurationError([
      'S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required when STORAGE_BACKEND=s3.',
    ]);
  }

  return new S3ObjectStore({
    endpoint: config.s3Endpoint,
    region: config.s3Region,
    bucket: config.s3Bucket,
    accessKeyId: config.s3AccessKeyId,
    secretAccessKey: config.s3SecretAccessKey,
    sseMode: config.s3SseMode,
  });
}
