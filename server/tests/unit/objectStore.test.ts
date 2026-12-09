import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, describe, expect, it } from 'vitest';
import { ConfigurationError, loadConfig } from '../../src/config.ts';
import { AppError } from '../../src/errors.ts';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  LocalEncryptedObjectStore,
  MAX_ATTACHMENT_BYTES,
  S3ObjectStore,
  createObjectStore,
  validateAttachmentPayload,
} from '../../src/storage/objectStore.ts';

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

describe('objectStore & storage configuration', () => {
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'fintuity-objstore-'));
    tempDirs.push(dir);
    return dir;
  }

  afterAll(() => {
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exposes exact constants and validates MIME, magic bytes, size, filename, and SHA-256', () => {
    expect(MAX_ATTACHMENT_BYTES).toBe(15 * 1024 * 1024);
    expect(ALLOWED_ATTACHMENT_MIME_TYPES).toEqual([
      'application/pdf',
      'image/png',
      'image/jpeg',
      'text/csv',
      'application/xml',
      'text/xml',
    ]);

    const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf8');
    const validated = validateAttachmentPayload({
      fileName: '  folder/sub\\"inv\u0001\u0085oi;ce.pdf"  ',
      mimeType: 'Application/PDF; charset=utf-8',
      buffer: pdfBuf,
      expectedSha256: sha256(pdfBuf).toUpperCase(),
    });
    expect(validated.mimeType).toBe('application/pdf');
    expect(validated.fileName).toBe('foldersubinvoice.pdf');
    expect(validated.sizeBytes).toBe(pdfBuf.length);
    expect(validated.sha256Hex).toBe(sha256(pdfBuf));

    // Empty payload -> 400 EMPTY_ATTACHMENT
    expect(() =>
      validateAttachmentPayload({
        fileName: 'empty.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.alloc(0),
      }),
    ).toThrowError(AppError);
    try {
      validateAttachmentPayload({ fileName: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) });
    } catch (err) {
      expect(err).toMatchObject({ statusCode: 400, code: 'EMPTY_ATTACHMENT' });
    }

    // Over 15 MiB -> 413 ATTACHMENT_TOO_LARGE
    const oversized = Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 0x20);
    oversized.write('%PDF-', 0, 'ascii');
    try {
      validateAttachmentPayload({ fileName: 'big.pdf', mimeType: 'application/pdf', buffer: oversized });
      expect.unreachable('should reject oversized attachment');
    } catch (err) {
      expect(err).toMatchObject({ statusCode: 413, code: 'ATTACHMENT_TOO_LARGE' });
    }

    // Magic byte spoof: PNG bytes claiming application/pdf -> 415
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    try {
      validateAttachmentPayload({ fileName: 'spoof.pdf', mimeType: 'application/pdf', buffer: pngBuf });
      expect.unreachable('should reject magic-byte mismatch');
    } catch (err) {
      expect(err).toMatchObject({ statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });
    }

    // XML with UTF-8 BOM + whitespace passes; CSV with NUL byte fails
    const xmlWithBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('  <Invoice/>', 'utf8')]);
    expect(
      validateAttachmentPayload({ fileName: 'ubl.xml', mimeType: 'application/xml', buffer: xmlWithBom }).mimeType,
    ).toBe('application/xml');

    const badCsv = Buffer.from('col1,col2\n\u0000evil', 'utf8');
    expect(() => validateAttachmentPayload({ fileName: 'bad.csv', mimeType: 'text/csv', buffer: badCsv })).toThrowError(
      AppError,
    );

    // Checksum mismatch -> 400 CHECKSUM_MISMATCH
    try {
      validateAttachmentPayload({
        fileName: 'doc.pdf',
        mimeType: 'application/pdf',
        buffer: pdfBuf,
        expectedSha256: '0'.repeat(64),
      });
      expect.unreachable('should reject checksum mismatch');
    } catch (err) {
      expect(err).toMatchObject({ statusCode: 400, code: 'CHECKSUM_MISMATCH' });
    }
  });

  it('encrypts with AES-256-GCM at rest in LocalEncryptedObjectStore and detects tamper', async () => {
    const dir = makeTempDir();
    const key = randomBytes(32);
    const store = new LocalEncryptedObjectStore({ rootDir: dir, encryptionKey: key });
    const plaintext = Buffer.from('%PDF-1.4\nSecret Invoice Payload 123456\n', 'utf8');
    const digest = sha256(plaintext);
    const keyPath = `company-a/${digest.slice(0, 2)}/${digest}.bin`;

    const meta = await store.putObject({
      key: keyPath,
      body: plaintext,
      mimeType: 'application/pdf',
      sha256Hex: digest,
    });
    expect(meta.encryptionAlgorithm).toBe('AES-256-GCM');
    expect(meta.encryptionIv).toMatch(/^[0-9a-f]{24}$/);
    expect(meta.encryptionAuthTag).toMatch(/^[0-9a-f]{32}$/);

    const onDisk = readFileSync(path.join(dir, keyPath));
    expect(onDisk.includes(Buffer.from('Secret Invoice Payload'))).toBe(false);

    const restored = await store.getObject({
      key: keyPath,
      expectedSha256Hex: digest,
      ...meta,
    });
    expect(restored.equals(plaintext)).toBe(true);

    const stream = await store.getObjectStream({
      key: keyPath,
      expectedSha256Hex: digest,
      ...meta,
    });
    expect(stream).toBeInstanceOf(Readable);
    const streamedChunks: Buffer[] = [];
    for await (const chunk of stream) {
      streamedChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    }
    expect(Buffer.concat(streamedChunks).equals(plaintext)).toBe(true);

    // Path traversal blocked
    await expect(
      store.putObject({ key: '../escape.bin', body: plaintext, mimeType: 'application/pdf', sha256Hex: digest }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_STORAGE_KEY' });

    // Tamper detection -> 500 ATTACHMENT_INTEGRITY_ERROR
    const tampered = Buffer.from(onDisk);
    tampered[0] = (tampered[0]! ^ 0xff) & 0xff;
    writeFileSync(path.join(dir, keyPath), tampered);
    await expect(store.getObject({ key: keyPath, expectedSha256Hex: digest, ...meta })).rejects.toMatchObject({
      statusCode: 500,
      code: 'ATTACHMENT_INTEGRITY_ERROR',
    });
  });

  it('signs AWS SigV4 requests, validates SHA-256 on download, and builds presigned PUT URLs in S3ObjectStore', async () => {
    const capturedRequests: Array<{ url: string; method: string; headers: Record<string, string>; body?: Buffer }> = [];
    const storedBodies = new Map<string, Buffer>();

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const rawHeaders = (init?.headers ?? {}) as Record<string, string>;
      const headers = Object.fromEntries(Object.entries(rawHeaders).map(([k, v]) => [k.toLowerCase(), v]));
      const body = init?.body ? Buffer.from(init.body as Uint8Array) : undefined;
      capturedRequests.push({ url, method, headers, body });

      if (method === 'PUT') {
        storedBodies.set(url, body ?? Buffer.alloc(0));
        return new Response(null, { status: 200 });
      }
      if (method === 'GET') {
        const data = storedBodies.get(url);
        if (!data) return new Response(null, { status: 404 });
        return new Response(new Uint8Array(data), { status: 200 });
      }
      if (method === 'DELETE') {
        storedBodies.delete(url);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 405 });
    };

    const s3 = new S3ObjectStore({
      endpoint: 'https://r2.example.test',
      region: 'auto',
      bucket: 'fintuity-vault',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      sseMode: 'AES256',
      fetchImpl: fakeFetch,
      now: () => new Date('2026-12-09T12:00:00.000Z'),
    });

    const body = Buffer.from('%PDF-1.5\nR2 test\n', 'utf8');
    const digest = sha256(body);
    const key = `11111111-1111-4111-8111-111111111111/${digest.slice(0, 2)}/${digest}.bin`;

    const putResult = await s3.putObject({ key, body, mimeType: 'application/pdf', sha256Hex: digest });
    expect(putResult.encryptionAlgorithm).toBe('S3_AES256');
    expect(capturedRequests[0]?.url).toBe(`https://r2.example.test/fintuity-vault/${key}`);
    expect(capturedRequests[0]?.headers['authorization']).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261209\/auto\/s3\/aws4_request, SignedHeaders=.*x-amz-server-side-encryption.*, Signature=[0-9a-f]{64}$/,
    );
    expect(capturedRequests[0]?.headers['x-amz-server-side-encryption']).toBe('AES256');
    expect(capturedRequests[0]?.headers['x-amz-content-sha256']).toBe(digest);

    const downloaded = await s3.getObject({
      key,
      expectedSha256Hex: digest,
      ...putResult,
    });
    expect(downloaded.equals(body)).toBe(true);

    const s3Stream = await s3.getObjectStream({
      key,
      expectedSha256Hex: digest,
      ...putResult,
    });
    expect(s3Stream).toBeInstanceOf(Readable);
    const s3Chunks: Buffer[] = [];
    for await (const chunk of s3Stream) {
      s3Chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    }
    expect(Buffer.concat(s3Chunks).equals(body)).toBe(true);

    // Tampered response from S3 triggers ATTACHMENT_INTEGRITY_ERROR
    storedBodies.set(`https://r2.example.test/fintuity-vault/${key}`, Buffer.from('%PDF-1.5\nTAMPERED\n', 'utf8'));
    await expect(s3.getObject({ key, expectedSha256Hex: digest, ...putResult })).rejects.toMatchObject({
      statusCode: 500,
      code: 'ATTACHMENT_INTEGRITY_ERROR',
    });

    const presigned = s3.createPresignedUploadUrl({
      key,
      mimeType: 'application/pdf',
      sizeBytes: body.length,
      sha256Hex: digest,
      expiresInSeconds: 600,
    });
    expect(presigned.method).toBe('PUT');
    expect(presigned.expiresAt).toBe('2026-12-09T12:10:00.000Z');
    const parsedUrl = new URL(presigned.url);
    expect(parsedUrl.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
    expect(parsedUrl.searchParams.get('X-Amz-Credential')).toBe('AKIAIOSFODNN7EXAMPLE/20261209/auto/s3/aws4_request');
    expect(parsedUrl.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(parsedUrl.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    expect(presigned.headers['content-type']).toBe('application/pdf');
    expect(presigned.headers['x-amz-content-sha256']).toBe(digest);
    expect(presigned.headers['x-amz-server-side-encryption']).toBe('AES256');

    // Deterministic AWS SigV4 verification from presigned URL & headers (HashedPayload === digest)
    const encodeRfc3986 = (value: string) =>
      encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
    const amzDate = parsedUrl.searchParams.get('X-Amz-Date')!;
    const dateStamp = amzDate.slice(0, 8);
    const credential = parsedUrl.searchParams.get('X-Amz-Credential')!;
    const credentialScope = credential.split('/').slice(1).join('/');
    const signedHeadersList = parsedUrl.searchParams.get('X-Amz-SignedHeaders')!.split(';');
    const signedHeaderMap: Record<string, string> = {
      ...Object.fromEntries(Object.entries(presigned.headers).map(([k, v]) => [k.toLowerCase(), v])),
      host: parsedUrl.host,
    };
    const canonicalHeaders = signedHeadersList.map((k) => `${k}:${signedHeaderMap[k]}\n`).join('');
    const queryEntries: Array<[string, string]> = [];
    for (const [k, v] of parsedUrl.searchParams.entries()) {
      if (k !== 'X-Amz-Signature') {
        queryEntries.push([k, v]);
      }
    }
    queryEntries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const canonicalQueryString = queryEntries.map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`).join('&');
    const canonicalRequest = [
      presigned.method,
      parsedUrl.pathname,
      canonicalQueryString,
      canonicalHeaders,
      signedHeadersList.join(';'),
      digest,
    ].join('\n');
    const canonicalRequestHash = createHash('sha256').update(canonicalRequest, 'utf8').digest('hex');
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, canonicalRequestHash].join('\n');
    const kDate = createHmac('sha256', 'AWS4wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY')
      .update(dateStamp, 'utf8')
      .digest();
    const kRegion = createHmac('sha256', kDate).update('auto', 'utf8').digest();
    const kService = createHmac('sha256', kRegion).update('s3', 'utf8').digest();
    const kSigning = createHmac('sha256', kService).update('aws4_request', 'utf8').digest();
    const expectedSignature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');
    expect(parsedUrl.searchParams.get('X-Amz-Signature')).toBe(expectedSignature);
  });

  it('aborts oversized S3 streams immediately with 413 ATTACHMENT_TOO_LARGE without buffering full payload', async () => {
    const chunkSize = 4 * 1024 * 1024; // 4 MiB per chunk -> 4th chunk hits 16 MiB > 15 MiB limit
    const totalScheduledChunks = 10; // Would be 40 MiB if fully buffered
    let pulledChunks = 0;
    let streamCancelled = false;

    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulledChunks >= totalScheduledChunks) {
          controller.close();
          return;
        }
        pulledChunks += 1;
        controller.enqueue(new Uint8Array(chunkSize));
      },
      cancel() {
        streamCancelled = true;
      },
    });

    const s3 = new S3ObjectStore({
      endpoint: 'https://r2.example.test',
      region: 'auto',
      bucket: 'fintuity-vault',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      fetchImpl: async () => new Response(oversizedStream, { status: 200 }),
    });

    await expect(
      s3.getObjectStream({
        key: '11111111-1111-4111-8111-111111111111/ab/oversized.bin',
        expectedSha256Hex: '0'.repeat(64),
        encryptionAlgorithm: 'S3_AES256',
        encryptionIv: null,
        encryptionAuthTag: null,
      }),
    ).rejects.toMatchObject({
      statusCode: 413,
      code: 'ATTACHMENT_TOO_LARGE',
    });

    expect(streamCancelled).toBe(true);
    expect(pulledChunks).toBeLessThan(totalScheduledChunks);
    expect(pulledChunks).toBeLessThanOrEqual(5);

    // Also aborts immediately when Content-Length header exceeds MAX_ATTACHMENT_BYTES
    let headerStreamCancelled = false;
    const headerStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024));
      },
      cancel() {
        headerStreamCancelled = true;
      },
    });
    const s3HeaderCheck = new S3ObjectStore({
      endpoint: 'https://r2.example.test',
      region: 'auto',
      bucket: 'fintuity-vault',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      fetchImpl: async () =>
        new Response(headerStream, {
          status: 200,
          headers: { 'content-length': String(MAX_ATTACHMENT_BYTES + 1) },
        }),
    });

    await expect(
      s3HeaderCheck.getObjectStream({
        key: '11111111-1111-4111-8111-111111111111/ab/oversized-header.bin',
        expectedSha256Hex: '0'.repeat(64),
        encryptionAlgorithm: 'S3_AES256',
        encryptionIv: null,
        encryptionAuthTag: null,
      }),
    ).rejects.toMatchObject({
      statusCode: 413,
      code: 'ATTACHMENT_TOO_LARGE',
    });
    expect(headerStreamCancelled).toBe(true);
  });

  it('fails closed in production when local encryption key or s3 credentials are missing', async () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.test:5432/fintuity',
        APP_ORIGIN: 'https://erp.example.test',
        STORAGE_BACKEND: 'local',
      }),
    ).toThrowError(ConfigurationError);

    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.test:5432/fintuity',
        APP_ORIGIN: 'https://erp.example.test',
        STORAGE_BACKEND: 's3',
        S3_ENDPOINT: 'https://r2.example.test',
      }),
    ).toThrowError(ConfigurationError);

    const prodImplicit = loadConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@db.example.test:5432/fintuity',
      APP_ORIGIN: 'https://erp.example.test',
    });
    expect(prodImplicit.storageBackend).toBe('local');
    expect(prodImplicit.storageEncryptionKey).toBeUndefined();

    const prodImplicitStore = createObjectStore(prodImplicit);
    expect(prodImplicitStore.backend).toBe('local');
    await expect(
      prodImplicitStore.putObject({
        key: 'company-a/ab/test.bin',
        body: Buffer.from('%PDF-1.4\ntest\n', 'utf8'),
        mimeType: 'application/pdf',
        sha256Hex: sha256(Buffer.from('%PDF-1.4\ntest\n', 'utf8')),
      }),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'STORAGE_ENCRYPTION_KEY_MISSING',
    });
    await expect(
      prodImplicitStore.getObjectStream({
        key: 'company-a/ab/test.bin',
        expectedSha256Hex: '0'.repeat(64),
        encryptionAlgorithm: 'AES-256-GCM',
        encryptionIv: '0'.repeat(24),
        encryptionAuthTag: '0'.repeat(32),
      }),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'STORAGE_ENCRYPTION_KEY_MISSING',
    });
    await expect(
      prodImplicitStore.getObject({
        key: 'company-a/ab/test.bin',
        expectedSha256Hex: '0'.repeat(64),
        encryptionAlgorithm: 'AES-256-GCM',
        encryptionIv: '0'.repeat(24),
        encryptionAuthTag: '0'.repeat(32),
      }),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'STORAGE_ENCRYPTION_KEY_MISSING',
    });

    const devConfig = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/postgres',
    });
    const store = createObjectStore(devConfig);
    expect(store.backend).toBe('local');
  });
});
