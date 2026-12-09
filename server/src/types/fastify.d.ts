import type { Pool } from 'pg';
import type { PilotScopeProfile } from '../config.ts';
import type { Database } from '../db/client.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: Pool;
    orm: Database;
    pilotScopeProfile: PilotScopeProfile;
    jobQueueSchema: string;
  }
}

export {};
