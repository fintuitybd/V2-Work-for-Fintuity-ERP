import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { MemoryEmailSender } from '../../src/auth/email.ts';
import { withEnforcedRls, withTenantContext } from '../../src/db/transaction.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { MAX_ATTACHMENT_BYTES } from '../../src/storage/objectStore.ts';
import { seedBaselineFixture, type BaselineFixture } from '../helpers/baselineFixture.ts';
import { authHeaders, testConfig, type AppInstance } from '../helpers/identity.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

describe.skipIf(!databaseAvailable)('Encrypted Document Vault & Attachment Links (FORCE RLS)', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let fixture: BaselineFixture;
  let vaultDir: string;
  let alphaBillId: string;
  let betaBillId: string;

  beforeAll(async () => {
    vaultDir = mkdtempSync(path.join(tmpdir(), 'fintuity-vault-test-'));
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, {
      STORAGE_BACKEND: 'local',
      STORAGE_LOCAL_DIR: vaultDir,
      STORAGE_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    app = await buildApp({
      config,
      pool: database.pool,
      logger: createLogger(config),
      emailSender: new MemoryEmailSender(),
    });
    fixture = await seedBaselineFixture(database.pool, app, { suffix: 'attachments-vault' });

    // Seed one real supplier + purchase_documents bill in Alpha and one in Beta.
    alphaBillId = await withTenantContext(
      database.pool,
      { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
      async (client) => {
        const party = await client.query<{ id: string }>(
          `INSERT INTO parties (company_id, type, code, name_en, status)
           VALUES ($1, 'SUPPLIER', 'SUP-ALPHA-1', 'Alpha Supplier Ltd', 'ACTIVE')
           RETURNING id`,
          [fixture.companies.alpha.id],
        );
        const doc = await client.query<{ id: string }>(
          `INSERT INTO purchase_documents (
             company_id, doc_type, status, supplier_invoice_no, supplier_invoice_date,
             party_id, doc_date, due_date, narration_en, created_by
           ) VALUES ($1, 'PURCHASE_BILL', 'DRAFT', 'INV-A-001', '2026-01-15', $2, '2026-01-15', '2026-01-30', 'Alpha office bill', $3)
           RETURNING id`,
          [fixture.companies.alpha.id, party.rows[0]!.id, fixture.users.alphaAccountant.id],
        );
        return doc.rows[0]!.id;
      },
    );

    betaBillId = await withTenantContext(
      database.pool,
      { companyId: fixture.companies.beta.id, organisationId: fixture.organisationId },
      async (client) => {
        const party = await client.query<{ id: string }>(
          `INSERT INTO parties (company_id, type, code, name_en, status)
           VALUES ($1, 'SUPPLIER', 'SUP-BETA-1', 'Beta Supplier Ltd', 'ACTIVE')
           RETURNING id`,
          [fixture.companies.beta.id],
        );
        const doc = await client.query<{ id: string }>(
          `INSERT INTO purchase_documents (
             company_id, doc_type, status, supplier_invoice_no, supplier_invoice_date,
             party_id, doc_date, due_date, narration_en, created_by
           ) VALUES ($1, 'PURCHASE_BILL', 'DRAFT', 'INV-B-001', '2026-01-15', $2, '2026-01-15', '2026-01-30', 'Beta office bill', $3)
           RETURNING id`,
          [fixture.companies.beta.id, party.rows[0]!.id, fixture.users.betaAccountant.id],
        );
        return doc.rows[0]!.id;
      },
    );
  }, 45_000);

  afterAll(async () => {
    if (app) await app.close();
    if (database) await database.cleanup();
    if (vaultDir && existsSync(vaultDir)) {
      rmSync(vaultDir, { recursive: true, force: true });
    }
  });

  it('uploads JSON base64 & raw binary attachments, encrypts at rest, and downloads with matching SHA-256', async () => {
    const pdfPayload = Buffer.from('%PDF-1.7\nFintuity Confidential Bill Evidence 987654\n%%EOF\n', 'utf8');
    const pdfHash = sha256Hex(pdfPayload);

    const uploadJson = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'application/json',
      },
      payload: {
        fileName: 'supplier-bill.pdf',
        mimeType: 'application/pdf',
        contentBase64: pdfPayload.toString('base64'),
        sha256: pdfHash,
      },
    });
    expect(uploadJson.statusCode).toBe(201);
    const jsonBody = uploadJson.json<{
      attachment: {
        id: string;
        companyId: string;
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        sha256Hex: string;
        storageBackend: string;
        storageKey: string;
      };
      deduplicated: boolean;
    }>();
    expect(jsonBody.deduplicated).toBe(false);
    expect(jsonBody.attachment.companyId).toBe(fixture.companies.alpha.id);
    expect(jsonBody.attachment.sha256Hex).toBe(pdfHash);
    expect(jsonBody.attachment.sizeBytes).toBe(pdfPayload.length);
    expect(jsonBody.attachment.storageBackend).toBe('local');

    // Plaintext bytes must NOT appear on disk.
    const encryptedOnDisk = readFileSync(path.join(vaultDir, jsonBody.attachment.storageKey));
    expect(encryptedOnDisk.includes(Buffer.from('Fintuity Confidential Bill Evidence'))).toBe(false);

    // Download and verify plaintext + x-content-sha256 header.
    const downloadRes = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments/${jsonBody.attachment.id}/download`,
      headers: authHeaders(fixture.users.alphaAccountant.cookies),
    });
    expect(downloadRes.statusCode).toBe(200);
    expect(downloadRes.headers['content-type']).toBe('application/pdf');
    expect(downloadRes.headers['x-content-sha256']).toBe(pdfHash);
    expect(downloadRes.rawPayload.equals(pdfPayload)).toBe(true);

    // Raw binary upload (PNG).
    const pngPayload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49]);
    const pngHash = sha256Hex(pngPayload);
    const uploadBin = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'image/png',
        'x-file-name': 'challan-scan.png',
        'x-content-sha256': pngHash,
      },
      payload: pngPayload,
    });
    expect(uploadBin.statusCode).toBe(201);
    const binBody = uploadBin.json<{
      attachment: { id: string; sha256Hex: string; mimeType: string };
      deduplicated: boolean;
    }>();
    expect(binBody.deduplicated).toBe(false);
    expect(binBody.attachment.sha256Hex).toBe(pngHash);
    expect(binBody.attachment.mimeType).toBe('image/png');
  });

  it('enforces SHA-256 verification, per-tenant deduplication, and cross-tenant non-deduplication', async () => {
    const csvPayload = Buffer.from('date,amount\n2026-01-15,5000\n', 'utf8');
    const csvHash = sha256Hex(csvPayload);

    // SHA-256 mismatch -> 400 CHECKSUM_MISMATCH
    const mismatch = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'application/json',
      },
      payload: {
        fileName: 'statement.csv',
        mimeType: 'text/csv',
        contentBase64: csvPayload.toString('base64'),
        sha256: 'f'.repeat(64),
      },
    });
    expect(mismatch.statusCode).toBe(400);
    expect(mismatch.json<{ code: string }>().code).toBe('CHECKSUM_MISMATCH');

    // First upload in Alpha -> 201
    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'application/json',
      },
      payload: {
        fileName: 'statement.csv',
        mimeType: 'text/csv',
        contentBase64: csvPayload.toString('base64'),
        sha256: csvHash,
      },
    });
    expect(first.statusCode).toBe(201);
    const firstId = first.json<{ attachment: { id: string } }>().attachment.id;

    // Same-tenant duplicate -> 200 deduplicated: true, same id
    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'application/json',
      },
      payload: {
        fileName: 'statement-copy.csv',
        mimeType: 'text/csv',
        contentBase64: csvPayload.toString('base64'),
      },
    });
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json<{ deduplicated: boolean; attachment: { id: string } }>().deduplicated).toBe(true);
    expect(duplicate.json<{ attachment: { id: string } }>().attachment.id).toBe(firstId);

    // Cross-tenant upload of identical bytes -> 201 with Beta's own id
    const betaUpload = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.beta.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.betaAccountant.cookies),
        'content-type': 'application/json',
      },
      payload: {
        fileName: 'statement.csv',
        mimeType: 'text/csv',
        contentBase64: csvPayload.toString('base64'),
        sha256: csvHash,
      },
    });
    expect(betaUpload.statusCode).toBe(201);
    const betaBody = betaUpload.json<{ deduplicated: boolean; attachment: { id: string; companyId: string } }>();
    expect(betaBody.deduplicated).toBe(false);
    expect(betaBody.attachment.companyId).toBe(fixture.companies.beta.id);
    expect(betaBody.attachment.id).not.toBe(firstId);
  });

  it('rejects unsupported MIME types (415), magic-byte spoofing (415), >15 MiB payloads (413), and local presign (501)', async () => {
    // Unsupported MIME type -> 415
    const badMime = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'application/json',
      },
      payload: {
        fileName: 'script.sh',
        mimeType: 'application/x-sh',
        contentBase64: Buffer.from('#!/bin/sh\n', 'utf8').toString('base64'),
      },
    });
    expect(badMime.statusCode).toBe(415);

    // Magic-byte spoofing: PNG bytes sent as application/pdf -> 415
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
    const spoofed = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'application/pdf',
        'x-file-name': 'fake.pdf',
      },
      payload: pngBytes,
    });
    expect(spoofed.statusCode).toBe(415);

    // >15 MiB -> 413 ATTACHMENT_TOO_LARGE
    const huge = Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 0x41);
    huge.write('%PDF-', 0, 'ascii');
    const tooLarge = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'application/pdf',
        'x-file-name': 'huge.pdf',
      },
      payload: huge,
    });
    expect(tooLarge.statusCode).toBe(413);
    expect(tooLarge.json<{ code: string }>().code).toBe('ATTACHMENT_TOO_LARGE');

    // Local backend presign -> 501 PRESIGN_NOT_SUPPORTED
    const presign = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'application/json',
      },
      payload: {
        mode: 'presign',
        fileName: 'remote.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        sha256: 'a'.repeat(64),
      },
    });
    expect(presign.statusCode).toBe(501);
    expect(presign.json<{ code: string }>().code).toBe('PRESIGN_NOT_SUPPORTED');
  });

  it('links multiple files to a real purchase_documents bill, enforces cross-tenant 404, RBAC 403, and FORCE RLS', async () => {
    const fileOne = Buffer.from('%PDF-1.7\nBill Invoice PDF #1\n', 'utf8');
    const fileTwo = Buffer.from('<?xml version="1.0"?><Mushak63><No>M-001</No></Mushak63>', 'utf8');

    const up1 = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: { ...authHeaders(fixture.users.alphaAccountant.cookies), 'content-type': 'application/json' },
      payload: { fileName: 'bill-1.pdf', mimeType: 'application/pdf', contentBase64: fileOne.toString('base64') },
    });
    const up2 = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: { ...authHeaders(fixture.users.alphaAccountant.cookies), 'content-type': 'application/json' },
      payload: { fileName: 'mushak-63.xml', mimeType: 'application/xml', contentBase64: fileTwo.toString('base64') },
    });
    expect(up1.statusCode).toBe(201);
    expect(up2.statusCode).toBe(201);
    const id1 = up1.json<{ attachment: { id: string } }>().attachment.id;
    const id2 = up2.json<{ attachment: { id: string } }>().attachment.id;

    // Link both to Alpha's purchase bill.
    const link1 = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments/${id1}/link`,
      headers: { ...authHeaders(fixture.users.alphaAccountant.cookies), 'content-type': 'application/json' },
      payload: { entityType: 'purchase_document', entityId: alphaBillId },
    });
    expect(link1.statusCode).toBe(201);

    const link2 = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments/${id2}/link`,
      headers: { ...authHeaders(fixture.users.alphaAccountant.cookies), 'content-type': 'application/json' },
      payload: { entityType: 'purchase_document', entityId: alphaBillId },
    });
    expect(link2.statusCode).toBe(201);

    // List filtered by purchase_document returns both.
    const listed = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments?entityType=purchase_document&entityId=${alphaBillId}`,
      headers: authHeaders(fixture.users.alphaAccountant.cookies),
    });
    expect(listed.statusCode).toBe(200);
    const listedIds = listed.json<{ attachments: Array<{ id: string }> }>().attachments.map((a) => a.id);
    expect(listedIds).toEqual(expect.arrayContaining([id1, id2]));
    expect(listedIds).toHaveLength(2);

    // Nonexistent / cross-tenant entity link -> 404 TARGET_ENTITY_NOT_FOUND
    const crossEntityLink = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments/${id1}/link`,
      headers: { ...authHeaders(fixture.users.alphaAccountant.cookies), 'content-type': 'application/json' },
      payload: { entityType: 'purchase_document', entityId: betaBillId },
    });
    expect(crossEntityLink.statusCode).toBe(404);
    expect(crossEntityLink.json<{ code: string }>().code).toBe('TARGET_ENTITY_NOT_FOUND');

    const missingEntityLink = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments/${id1}/link`,
      headers: { ...authHeaders(fixture.users.alphaAccountant.cookies), 'content-type': 'application/json' },
      payload: { entityType: 'purchase_document', entityId: randomUUID() },
    });
    expect(missingEntityLink.statusCode).toBe(404);

    // Cross-tenant 404 on /download and /link (using Beta's accountant on Beta route with Alpha's attachment id).
    const crossDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.beta.id}/attachments/${id1}/download`,
      headers: authHeaders(fixture.users.betaAccountant.cookies),
    });
    expect(crossDownload.statusCode).toBe(404);

    const crossLink = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.beta.id}/attachments/${id1}/link`,
      headers: { ...authHeaders(fixture.users.betaAccountant.cookies), 'content-type': 'application/json' },
      payload: { entityType: 'purchase_document', entityId: betaBillId },
    });
    expect(crossLink.statusCode).toBe(404);

    // Missing permission -> 403 (alphaAuditor cannot upload or link).
    const forbiddenUpload = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: { ...authHeaders(fixture.users.alphaAuditor.cookies), 'content-type': 'application/json' },
      payload: { fileName: 'audit.pdf', mimeType: 'application/pdf', contentBase64: fileOne.toString('base64') },
    });
    expect(forbiddenUpload.statusCode).toBe(403);

    const forbiddenLink = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments/${id1}/link`,
      headers: { ...authHeaders(fixture.users.alphaAuditor.cookies), 'content-type': 'application/json' },
      payload: { entityType: 'purchase_document', entityId: alphaBillId },
    });
    expect(forbiddenLink.statusCode).toBe(403);

    // Direct PostgreSQL FORCE RLS verification: Beta sees 0 Alpha rows; unenforced context sees 0 rows.
    await withTenantContext(
      database.pool,
      { companyId: fixture.companies.beta.id, organisationId: fixture.organisationId },
      async (client) => {
        const aRes = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM attachments WHERE id = $1::uuid`,
          [id1],
        );
        const lRes = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM attachment_links WHERE attachment_id = $1::uuid`,
          [id1],
        );
        expect(aRes.rows[0]!.count).toBe(0);
        expect(lRes.rows[0]!.count).toBe(0);
      },
    );

    await withEnforcedRls(database.pool, async (client) => {
      const aRes = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM attachments`);
      const lRes = await client.query<{ count: number }>(`SELECT count(*)::int AS count FROM attachment_links`);
      expect(aRes.rows[0]!.count).toBe(0);
      expect(lRes.rows[0]!.count).toBe(0);
    });
  });

  it('detects local ciphertext tampering and returns 500 ATTACHMENT_INTEGRITY_ERROR', async () => {
    const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const up = await app.inject({
      method: 'POST',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments`,
      headers: {
        ...authHeaders(fixture.users.alphaAccountant.cookies),
        'content-type': 'image/jpeg',
        'x-file-name': 'receipt.jpg',
      },
      payload: jpgBuf,
    });
    expect(up.statusCode).toBe(201);
    const { attachment } = up.json<{ attachment: { id: string; storageKey: string } }>();

    const blobPath = path.join(vaultDir, attachment.storageKey);
    const cipherBytes = readFileSync(blobPath);
    cipherBytes[0] = (cipherBytes[0]! ^ 0x55) & 0xff;
    writeFileSync(blobPath, cipherBytes);

    const dl = await app.inject({
      method: 'GET',
      url: `/api/v1/companies/${fixture.companies.alpha.id}/attachments/${attachment.id}/download`,
      headers: authHeaders(fixture.users.alphaAccountant.cookies),
    });
    expect(dl.statusCode).toBe(500);
    expect(dl.json<{ code: string }>().code).toBe('ATTACHMENT_INTEGRITY_ERROR');
  });
});
