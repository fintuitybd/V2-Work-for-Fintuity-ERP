import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getAuth } from '../auth/context.ts';
import { truncateUserAgent } from '../auth/tokens.ts';
import { AppError } from '../errors.ts';
import {
  ATTACHMENT_ENTITY_TYPES,
  confirmPresignedAttachmentUpload,
  createPresignedAttachmentUpload,
  downloadAttachment,
  linkAttachment,
  listAttachments,
  uploadAttachment,
} from '../storage/attachmentService.ts';
import { MAX_ATTACHMENT_BYTES, type ObjectStore } from '../storage/objectStore.ts';
import { parseInput } from '../validation.ts';

const BINARY_CONTENT_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/csv',
  'application/xml',
  'text/xml',
  'application/octet-stream',
  'text/plain',
] as const;

const companyParamsSchema = z.object({
  companyId: z.string().uuid(),
});

const attachmentParamsSchema = z.object({
  companyId: z.string().uuid(),
  id: z.string().uuid(),
});

const presignBodySchema = z.object({
  mode: z.literal('presign'),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  sizeBytes: z.coerce.number().int(),
  sha256: z.string().trim().min(1).max(128),
});

const confirmBodySchema = z.object({
  mode: z.literal('confirm'),
  storageKey: z.string().trim().min(1).max(512),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  sizeBytes: z.coerce.number().int(),
  sha256: z.string().trim().min(1).max(128),
});

const jsonUploadBodySchema = z.object({
  mode: z.literal('upload').optional(),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  contentBase64: z.string().min(1),
  sha256: z.string().trim().optional(),
});

const listQuerySchema = z
  .object({
    entityType: z.enum(ATTACHMENT_ENTITY_TYPES).optional(),
    entityId: z.string().uuid().optional(),
    unlinkedBillFiles: z.literal('true').optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
    offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
  })
  .superRefine((query, ctx) => {
    if (query.unlinkedBillFiles && (query.entityId || query.entityType)) {
      ctx.addIssue({
        code: 'custom',
        path: ['unlinkedBillFiles'],
        message: 'Unlinked bill files cannot be filtered by a linked entity.',
      });
    }
    if (query.entityId && !query.entityType) {
      ctx.addIssue({
        code: 'custom',
        path: ['entityType'],
        message: 'entityType is required when entityId is provided.',
      });
    }
  });

const linkBodySchema = z.object({
  entityType: z.enum(ATTACHMENT_ENTITY_TYPES),
  entityId: z.string().uuid(),
});

function readSingleHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

function buildAsciiFallbackFileName(fileName: string): string {
  const fallback = fileName
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;/]/g, '_')
    .trim();
  return fallback.length > 0 ? fallback : 'attachment';
}

function decodeBase64Strict(raw: string): Buffer {
  const compact = raw.replace(/\s+/g, '');
  if (compact.length === 0) {
    throw new AppError(400, 'EMPTY_ATTACHMENT', 'Attachment payload cannot be empty.');
  }
  if (compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) {
    throw new AppError(400, 'INVALID_BASE64', 'contentBase64 must be a valid base64 string.');
  }
  const padding = compact.endsWith('==') ? 2 : compact.endsWith('=') ? 1 : 0;
  const decodedLength = (compact.length / 4) * 3 - padding;
  if (decodedLength === 0) {
    throw new AppError(400, 'EMPTY_ATTACHMENT', 'Attachment payload cannot be empty.');
  }
  if (decodedLength > MAX_ATTACHMENT_BYTES) {
    throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Attachment exceeds maximum allowed size of 15 MiB.');
  }
  return Buffer.from(compact, 'base64');
}

export interface AttachmentRoutesOptions {
  objectStore: ObjectStore;
}

export const attachmentRoutes: FastifyPluginAsync<AttachmentRoutesOptions> = async (app, options) => {
  app.addContentTypeParser(
    [...BINARY_CONTENT_TYPES],
    { parseAs: 'buffer', bodyLimit: 16 * 1024 * 1024 },
    (_request, payload, done) => {
      done(null, payload);
    },
  );

  app.post(
    '/companies/:companyId/attachments',
    {
      bodyLimit: 22 * 1024 * 1024,
      config: {
        auth: {
          mode: 'company',
          anyPermissions: [
            'CREATE_COMMERCIAL_DRAFT',
            'POST_TO_GL',
            'MANAGE_MASTERS_AND_COA',
            'MANAGE_COMPANY_SETTINGS',
          ],
        },
      },
    },
    async (request, reply) => {
      const auth = getAuth(request);
      if (!auth.company) {
        throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
      }
      const { companyId } = parseInput(companyParamsSchema, request.params);

      if (Buffer.isBuffer(request.body)) {
        if (request.body.length > MAX_ATTACHMENT_BYTES) {
          throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'Attachment exceeds maximum allowed size of 15 MiB.');
        }
        const rawFileName = readSingleHeader(request.headers['x-file-name']);
        if (!rawFileName || rawFileName.trim().length === 0) {
          throw new AppError(400, 'INVALID_FILE_NAME', 'x-file-name header is required for binary uploads.');
        }
        const rawContentType = readSingleHeader(request.headers['content-type']) ?? '';
        const rawExpectedSha = readSingleHeader(request.headers['x-content-sha256']);

        const result = await uploadAttachment(app.db, options.objectStore, {
          companyId,
          organisationId: auth.company.organisationId,
          actorUserId: auth.user.id,
          fileName: rawFileName,
          mimeType: rawContentType,
          buffer: request.body,
          ...(rawExpectedSha ? { expectedSha256: rawExpectedSha } : {}),
          audit: {
            organisationId: auth.company.organisationId,
            actorUserId: auth.user.id,
            sessionId: auth.session.id,
            ip: request.ip,
            userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
            requestId: request.id,
          },
        });
        return reply.code(result.deduplicated ? 200 : 201).send(result);
      }

      const rawBody = request.body as Record<string, unknown> | undefined;
      if (rawBody && typeof rawBody === 'object' && rawBody.mode === 'presign') {
        const body = parseInput(presignBodySchema, rawBody);
        const presigned = await createPresignedAttachmentUpload(app.db, options.objectStore, {
          companyId,
          organisationId: auth.company.organisationId,
          fileName: body.fileName,
          mimeType: body.mimeType,
          sizeBytes: body.sizeBytes,
          sha256Hex: body.sha256,
        });
        return reply.code(200).send(presigned);
      }

      if (rawBody && typeof rawBody === 'object' && rawBody.mode === 'confirm') {
        const body = parseInput(confirmBodySchema, rawBody);
        const result = await confirmPresignedAttachmentUpload(app.db, options.objectStore, {
          companyId,
          organisationId: auth.company.organisationId,
          actorUserId: auth.user.id,
          storageKey: body.storageKey,
          fileName: body.fileName,
          mimeType: body.mimeType,
          sizeBytes: body.sizeBytes,
          sha256Hex: body.sha256,
          audit: {
            organisationId: auth.company.organisationId,
            actorUserId: auth.user.id,
            sessionId: auth.session.id,
            ip: request.ip,
            userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
            requestId: request.id,
          },
        });
        return reply.code(result.deduplicated ? 200 : 201).send(result);
      }

      const body = parseInput(jsonUploadBodySchema, request.body);
      const buffer = decodeBase64Strict(body.contentBase64);
      const result = await uploadAttachment(app.db, options.objectStore, {
        companyId,
        organisationId: auth.company.organisationId,
        actorUserId: auth.user.id,
        fileName: body.fileName,
        mimeType: body.mimeType,
        buffer,
        ...(body.sha256 !== undefined ? { expectedSha256: body.sha256 } : {}),
        audit: {
          organisationId: auth.company.organisationId,
          actorUserId: auth.user.id,
          sessionId: auth.session.id,
          ip: request.ip,
          userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
          requestId: request.id,
        },
      });
      return reply.code(result.deduplicated ? 200 : 201).send(result);
    },
  );

  app.get(
    '/companies/:companyId/attachments',
    {
      config: {
        auth: {
          mode: 'company',
          anyPermissions: ['VIEW_REPORTS', 'VIEW_LIMITED_REPORTS', 'CREATE_COMMERCIAL_DRAFT', 'EXPORT_DATA'],
        },
      },
    },
    async (request) => {
      const { companyId } = parseInput(companyParamsSchema, request.params);
      const query = parseInput(listQuerySchema, request.query);
      return listAttachments(app.db, {
        companyId,
        ...(query.entityType ? { entityType: query.entityType } : {}),
        ...(query.entityId ? { entityId: query.entityId } : {}),
        ...(query.unlinkedBillFiles ? { unlinkedBillFiles: true } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      });
    },
  );

  app.get(
    '/companies/:companyId/attachments/:id/download',
    {
      config: {
        auth: {
          mode: 'company',
          anyPermissions: ['VIEW_REPORTS', 'VIEW_LIMITED_REPORTS', 'CREATE_COMMERCIAL_DRAFT', 'EXPORT_DATA'],
        },
      },
    },
    async (request, reply) => {
      const { companyId, id } = parseInput(attachmentParamsSchema, request.params);
      const { attachment, stream } = await downloadAttachment(app.db, options.objectStore, {
        companyId,
        attachmentId: id,
      });
      const asciiFallback = buildAsciiFallbackFileName(attachment.fileName);
      reply.header('content-type', attachment.mimeType);
      reply.header('content-length', String(attachment.sizeBytes));
      reply.header(
        'content-disposition',
        `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeRfc5987(attachment.fileName)}`,
      );
      reply.header('x-content-sha256', attachment.sha256Hex);
      return reply.send(stream);
    },
  );

  app.post(
    '/companies/:companyId/attachments/:id/link',
    {
      config: {
        auth: {
          mode: 'company',
          anyPermissions: [
            'CREATE_COMMERCIAL_DRAFT',
            'POST_TO_GL',
            'MANAGE_MASTERS_AND_COA',
            'MANAGE_COMPANY_SETTINGS',
          ],
        },
      },
    },
    async (request, reply) => {
      const auth = getAuth(request);
      if (!auth.company) {
        throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
      }
      const { companyId, id } = parseInput(attachmentParamsSchema, request.params);
      const body = parseInput(linkBodySchema, request.body);

      const result = await linkAttachment(app.db, {
        companyId,
        attachmentId: id,
        entityType: body.entityType,
        entityId: body.entityId,
        actorUserId: auth.user.id,
        audit: {
          organisationId: auth.company.organisationId,
          actorUserId: auth.user.id,
          sessionId: auth.session.id,
          ip: request.ip,
          userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
          requestId: request.id,
        },
      });
      return reply.code(result.alreadyLinked ? 200 : 201).send(result);
    },
  );
};
