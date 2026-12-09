import type { Pool, PoolClient } from 'pg';
import { writeAuditEvent } from '../auth/audit.ts';
import { getActiveTenantContext, withReadOnlySnapshot, withTenantContext, withTransaction } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import {
  MAX_ATTACHMENT_BYTES,
  normalizeAttachmentMimeType,
  sanitizeAttachmentFileName,
  validateAttachmentPayload,
  type ObjectStore,
  type PresignedUploadResult,
} from './objectStore.ts';

export const ATTACHMENT_ENTITY_TYPES = [
  'journal',
  'sales_document',
  'purchase_document',
  'bank_statement_line',
  'fixed_asset',
] as const;

export type AttachmentEntityType = (typeof ATTACHMENT_ENTITY_TYPES)[number];

const ENTITY_TABLE_BY_TYPE: Record<AttachmentEntityType, string> = {
  journal: 'journals',
  sales_document: 'sales_documents',
  purchase_document: 'purchase_documents',
  bank_statement_line: 'bank_statement_lines',
  fixed_asset: 'fixed_assets',
};

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

export interface AttachmentAuditContext {
  organisationId: string;
  actorUserId: string;
  sessionId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface AttachmentRecord {
  id: string;
  companyId: string;
  organisationId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hex: string;
  storageBackend: 'local' | 's3';
  storageKey: string;
  encryptionAlgorithm: string;
  uploadedBy: string;
  createdAt: string;
}

export interface AttachmentLinkRecord {
  id: string;
  companyId: string;
  attachmentId: string;
  entityType: AttachmentEntityType;
  entityId: string;
  linkedBy: string;
  createdAt: string;
}

interface AttachmentRow {
  id: string;
  company_id: string;
  organisation_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: string | number;
  sha256_hex: string;
  storage_backend: 'local' | 's3';
  storage_key: string;
  encryption_algorithm: string;
  encryption_iv: string | null;
  encryption_auth_tag: string | null;
  uploaded_by: string;
  created_at: Date | string;
}

interface AttachmentLinkRow {
  id: string;
  company_id: string;
  attachment_id: string;
  entity_type: AttachmentEntityType;
  entity_id: string;
  linked_by: string;
  created_at: Date | string;
}

function mapAttachmentRow(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    organisationId: row.organisation_id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256Hex: row.sha256_hex,
    storageBackend: row.storage_backend,
    storageKey: row.storage_key,
    encryptionAlgorithm: row.encryption_algorithm,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

function mapAttachmentLinkRow(row: AttachmentLinkRow): AttachmentLinkRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    attachmentId: row.attachment_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    linkedBy: row.linked_by,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

async function runInTenantTx<T>(
  pool: Pool,
  companyId: string,
  organisationId: string | undefined,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const active = getActiveTenantContext();
  if (active?.companyId === companyId) {
    return withTransaction(pool, fn);
  }
  if (organisationId) {
    return withTenantContext(pool, { companyId, organisationId }, fn);
  }
  return withTransaction(pool, fn);
}

export function buildAttachmentStorageKey(companyId: string, sha256Hex: string): string {
  return `${companyId}/${sha256Hex.slice(0, 2)}/${sha256Hex}.bin`;
}

export interface UploadAttachmentInput {
  companyId: string;
  organisationId: string;
  actorUserId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  expectedSha256?: string;
  audit?: AttachmentAuditContext;
}

export interface UploadAttachmentResult {
  attachment: AttachmentRecord;
  deduplicated: boolean;
}

export async function uploadAttachment(
  pool: Pool,
  objectStore: ObjectStore,
  input: UploadAttachmentInput,
): Promise<UploadAttachmentResult> {
  const validated = validateAttachmentPayload({
    fileName: input.fileName,
    mimeType: input.mimeType,
    buffer: input.buffer,
    expectedSha256: input.expectedSha256,
  });

  const storageKey = buildAttachmentStorageKey(input.companyId, validated.sha256Hex);

  return runInTenantTx(pool, input.companyId, input.organisationId, async (client) => {
    const existing = await client.query<AttachmentRow>(
      `SELECT * FROM attachments
        WHERE company_id = $1::uuid AND sha256_hex = $2
        LIMIT 1`,
      [input.companyId, validated.sha256Hex],
    );
    if (existing.rows.length > 0) {
      return {
        attachment: mapAttachmentRow(existing.rows[0]!),
        deduplicated: true,
      };
    }

    const putMeta = await objectStore.putObject({
      key: storageKey,
      body: input.buffer,
      mimeType: validated.mimeType,
      sha256Hex: validated.sha256Hex,
    });

    try {
      const inserted = await client.query<AttachmentRow>(
        `INSERT INTO attachments (
           company_id,
           organisation_id,
           file_name,
           mime_type,
           size_bytes,
           sha256_hex,
           storage_backend,
           storage_key,
           encryption_algorithm,
           encryption_iv,
           encryption_auth_tag,
           uploaded_by
         ) VALUES (
           $1::uuid, $2::uuid, $3, $4, $5::bigint, $6,
           $7, $8, $9, $10, $11, $12::uuid
         )
         ON CONFLICT (company_id, sha256_hex) DO NOTHING
         RETURNING *`,
        [
          input.companyId,
          input.organisationId,
          validated.fileName,
          validated.mimeType,
          String(validated.sizeBytes),
          validated.sha256Hex,
          objectStore.backend,
          storageKey,
          putMeta.encryptionAlgorithm,
          putMeta.encryptionIv,
          putMeta.encryptionAuthTag,
          input.actorUserId,
        ],
      );

      if (inserted.rows.length === 0) {
        const winner = await client.query<AttachmentRow>(
          `SELECT * FROM attachments
            WHERE company_id = $1::uuid AND sha256_hex = $2
            LIMIT 1`,
          [input.companyId, validated.sha256Hex],
        );
        if (winner.rows.length === 0) {
          throw new AppError(500, 'ATTACHMENT_PERSIST_FAILED', 'Failed to persist attachment metadata.');
        }
        return {
          attachment: mapAttachmentRow(winner.rows[0]!),
          deduplicated: true,
        };
      }

      const row = inserted.rows[0]!;
      await writeAuditEvent(client, {
        organisationId: input.audit?.organisationId ?? input.organisationId,
        companyId: input.companyId,
        actorUserId: input.audit?.actorUserId ?? input.actorUserId,
        sessionId: input.audit?.sessionId ?? null,
        action: 'attachment.uploaded',
        entityType: 'attachment',
        entityId: row.id,
        after: {
          fileName: row.file_name,
          mimeType: row.mime_type,
          sizeBytes: Number(row.size_bytes),
          sha256Hex: row.sha256_hex,
          storageBackend: row.storage_backend,
        },
        ip: input.audit?.ip ?? null,
        userAgent: input.audit?.userAgent ?? null,
        requestId: input.audit?.requestId ?? null,
      });

      return {
        attachment: mapAttachmentRow(row),
        deduplicated: false,
      };
    } catch (error) {
      await objectStore.deleteObject(storageKey).catch(() => undefined);
      throw error;
    }
  });
}

export interface CreatePresignedUploadInput {
  companyId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hex: string;
}

export interface CreatePresignedUploadResult {
  storageKey: string;
  upload: PresignedUploadResult;
}

export function createPresignedAttachmentUpload(
  objectStore: ObjectStore,
  input: CreatePresignedUploadInput,
): CreatePresignedUploadResult {
  sanitizeAttachmentFileName(input.fileName);
  const mimeType = normalizeAttachmentMimeType(input.mimeType);

  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0) {
    throw new AppError(400, 'EMPTY_ATTACHMENT', 'Attachment sizeBytes must be a positive integer.');
  }
  if (input.sizeBytes > MAX_ATTACHMENT_BYTES) {
    throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Attachment exceeds maximum allowed size of 15 MiB.');
  }

  const normalizedSha256 = input.sha256Hex.trim().toLowerCase();
  if (!SHA256_HEX_PATTERN.test(normalizedSha256)) {
    throw new AppError(400, 'INVALID_CHECKSUM', 'sha256 must be a 64-character hexadecimal SHA-256 digest.');
  }

  if (!objectStore.createPresignedUploadUrl) {
    throw new AppError(
      501,
      'PRESIGN_NOT_SUPPORTED',
      'Presigned uploads are only supported on the S3/R2 storage backend.',
    );
  }

  const storageKey = buildAttachmentStorageKey(input.companyId, normalizedSha256);
  const upload = objectStore.createPresignedUploadUrl({
    key: storageKey,
    mimeType,
    sizeBytes: input.sizeBytes,
    sha256Hex: normalizedSha256,
  });

  return { storageKey, upload };
}

export interface DownloadAttachmentInput {
  companyId: string;
  attachmentId: string;
}

export interface DownloadAttachmentResult {
  attachment: AttachmentRecord;
  buffer: Buffer;
}

export async function downloadAttachment(
  pool: Pool,
  objectStore: ObjectStore,
  input: DownloadAttachmentInput,
): Promise<DownloadAttachmentResult> {
  const row = await withReadOnlySnapshot(pool, async (client) => {
    const res = await client.query<AttachmentRow>(
      `SELECT * FROM attachments
        WHERE id = $1::uuid AND company_id = $2::uuid
        LIMIT 1`,
      [input.attachmentId, input.companyId],
    );
    return res.rows[0] ?? null;
  });

  if (!row) {
    throw new AppError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found.');
  }

  const buffer = await objectStore.getObject({
    key: row.storage_key,
    expectedSha256Hex: row.sha256_hex,
    encryptionAlgorithm: row.encryption_algorithm,
    encryptionIv: row.encryption_iv,
    encryptionAuthTag: row.encryption_auth_tag,
  });

  return {
    attachment: mapAttachmentRow(row),
    buffer,
  };
}

export interface LinkAttachmentInput {
  companyId: string;
  attachmentId: string;
  entityType: AttachmentEntityType;
  entityId: string;
  actorUserId: string;
  audit?: AttachmentAuditContext;
}

export interface LinkAttachmentResult {
  link: AttachmentLinkRecord;
  alreadyLinked: boolean;
}

export async function linkAttachment(pool: Pool, input: LinkAttachmentInput): Promise<LinkAttachmentResult> {
  const targetTable = ENTITY_TABLE_BY_TYPE[input.entityType];
  if (!targetTable) {
    throw new AppError(400, 'INVALID_ENTITY_TYPE', 'Unsupported attachment link entityType.');
  }

  return runInTenantTx(pool, input.companyId, input.audit?.organisationId, async (client) => {
    const attachmentRes = await client.query<{ id: string }>(
      `SELECT id FROM attachments WHERE id = $1::uuid AND company_id = $2::uuid LIMIT 1`,
      [input.attachmentId, input.companyId],
    );
    if (attachmentRes.rows.length === 0) {
      throw new AppError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found.');
    }

    const entityRes = await client.query<{ id: string }>(
      `SELECT id FROM ${targetTable} WHERE id = $1::uuid AND company_id = $2::uuid LIMIT 1`,
      [input.entityId, input.companyId],
    );
    if (entityRes.rows.length === 0) {
      throw new AppError(404, 'TARGET_ENTITY_NOT_FOUND', 'Target entity not found.');
    }

    const inserted = await client.query<AttachmentLinkRow>(
      `INSERT INTO attachment_links (company_id, attachment_id, entity_type, entity_id, linked_by)
       VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid)
       ON CONFLICT (company_id, attachment_id, entity_type, entity_id) DO NOTHING
       RETURNING *`,
      [input.companyId, input.attachmentId, input.entityType, input.entityId, input.actorUserId],
    );

    if (inserted.rows.length === 0) {
      const existing = await client.query<AttachmentLinkRow>(
        `SELECT * FROM attachment_links
          WHERE company_id = $1::uuid
            AND attachment_id = $2::uuid
            AND entity_type = $3
            AND entity_id = $4::uuid
          LIMIT 1`,
        [input.companyId, input.attachmentId, input.entityType, input.entityId],
      );
      if (existing.rows.length === 0) {
        throw new AppError(500, 'ATTACHMENT_LINK_FAILED', 'Failed to persist attachment link.');
      }
      return {
        link: mapAttachmentLinkRow(existing.rows[0]!),
        alreadyLinked: true,
      };
    }

    const linkRow = inserted.rows[0]!;
    if (input.audit?.organisationId) {
      await writeAuditEvent(client, {
        organisationId: input.audit.organisationId,
        companyId: input.companyId,
        actorUserId: input.audit.actorUserId ?? input.actorUserId,
        sessionId: input.audit.sessionId ?? null,
        action: 'attachment.linked',
        entityType: 'attachment_link',
        entityId: linkRow.id,
        after: {
          attachmentId: input.attachmentId,
          targetEntityType: input.entityType,
          targetEntityId: input.entityId,
        },
        ip: input.audit.ip ?? null,
        userAgent: input.audit.userAgent ?? null,
        requestId: input.audit.requestId ?? null,
      });
    }

    return {
      link: mapAttachmentLinkRow(linkRow),
      alreadyLinked: false,
    };
  });
}

export interface ListAttachmentsInput {
  companyId: string;
  entityType?: AttachmentEntityType;
  entityId?: string;
  limit?: number;
  offset?: number;
}

export interface ListAttachmentsResult {
  attachments: AttachmentRecord[];
  total: number;
  limit: number;
  offset: number;
}

export async function listAttachments(pool: Pool, input: ListAttachmentsInput): Promise<ListAttachmentsResult> {
  const limit = Math.max(1, Math.min(200, input.limit ?? 50));
  const offset = Math.max(0, input.offset ?? 0);

  if (input.entityId && !input.entityType) {
    throw new AppError(400, 'VALIDATION_FAILED', 'entityType is required when entityId is specified.');
  }

  return withReadOnlySnapshot(pool, async (client) => {
    if (input.entityType && input.entityId) {
      const countRes = await client.query<{ total: string }>(
        `SELECT count(*)::text AS total
           FROM attachments a
           JOIN attachment_links al
             ON al.company_id = a.company_id
            AND al.attachment_id = a.id
          WHERE a.company_id = $1::uuid
            AND al.entity_type = $2
            AND al.entity_id = $3::uuid`,
        [input.companyId, input.entityType, input.entityId],
      );
      const rowsRes = await client.query<AttachmentRow>(
        `SELECT a.*
           FROM attachments a
           JOIN attachment_links al
             ON al.company_id = a.company_id
            AND al.attachment_id = a.id
          WHERE a.company_id = $1::uuid
            AND al.entity_type = $2
            AND al.entity_id = $3::uuid
          ORDER BY al.created_at DESC, a.created_at DESC
          LIMIT $4 OFFSET $5`,
        [input.companyId, input.entityType, input.entityId, limit, offset],
      );
      return {
        attachments: rowsRes.rows.map(mapAttachmentRow),
        total: Number(countRes.rows[0]?.total ?? 0),
        limit,
        offset,
      };
    }

    if (input.entityType) {
      const countRes = await client.query<{ total: string }>(
        `SELECT count(DISTINCT a.id)::text AS total
           FROM attachments a
           JOIN attachment_links al
             ON al.company_id = a.company_id
            AND al.attachment_id = a.id
          WHERE a.company_id = $1::uuid
            AND al.entity_type = $2`,
        [input.companyId, input.entityType],
      );
      const rowsRes = await client.query<AttachmentRow>(
        `SELECT DISTINCT a.*
           FROM attachments a
           JOIN attachment_links al
             ON al.company_id = a.company_id
            AND al.attachment_id = a.id
          WHERE a.company_id = $1::uuid
            AND al.entity_type = $2
          ORDER BY a.created_at DESC
          LIMIT $3 OFFSET $4`,
        [input.companyId, input.entityType, limit, offset],
      );
      return {
        attachments: rowsRes.rows.map(mapAttachmentRow),
        total: Number(countRes.rows[0]?.total ?? 0),
        limit,
        offset,
      };
    }

    const countRes = await client.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM attachments WHERE company_id = $1::uuid`,
      [input.companyId],
    );
    const rowsRes = await client.query<AttachmentRow>(
      `SELECT *
         FROM attachments
        WHERE company_id = $1::uuid
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3`,
      [input.companyId, limit, offset],
    );
    return {
      attachments: rowsRes.rows.map(mapAttachmentRow),
      total: Number(countRes.rows[0]?.total ?? 0),
      limit,
      offset,
    };
  });
}
