-- Learning Builder · IA atendida por la Mac de Algoritmo T.
--
-- La web no llama a la IA: deja el trabajo en LbAiJob y responde con su id.
-- Un trabajador que corre en la Mac (scripts/lb-ai-worker.ts) lo recoge,
-- lo procesa con Claude y escribe el resultado. La Mac no recibe conexiones:
-- solo sale hacia esta base, como cualquier cliente.
--
-- LbAiWorker es el latido del trabajador: si no late, la web usa el proveedor
-- de respaldo (OpenAI) y no deja trabajos esperando a nadie.
--
-- Aditivo e idempotente.

CREATE TABLE IF NOT EXISTS "LbAiJob" (
  "id"            TEXT PRIMARY KEY,
  "kind"          TEXT NOT NULL,
  "workspaceId"   TEXT NOT NULL,
  "resourceId"    TEXT,
  "folderId"      TEXT,
  "requestedById" TEXT,
  "prompt"        TEXT NOT NULL,
  "options"       JSONB NOT NULL DEFAULT '{}'::jsonb,
  "status"        TEXT NOT NULL DEFAULT 'QUEUED',
  "result"        JSONB,
  "error"         TEXT,
  "workerId"      TEXT,
  "attempts"      INTEGER NOT NULL DEFAULT 0,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimedAt"     TIMESTAMP(3),
  "finishedAt"    TIMESTAMP(3)
);
CREATE INDEX IF NOT EXISTS "LbAiJob_status_createdAt_idx" ON "LbAiJob" ("status", "createdAt");
CREATE INDEX IF NOT EXISTS "LbAiJob_workspaceId_idx" ON "LbAiJob" ("workspaceId");

CREATE TABLE IF NOT EXISTS "LbAiWorker" (
  "id"         TEXT PRIMARY KEY,
  "host"       TEXT NOT NULL,
  "version"    TEXT,
  "model"      TEXT,
  "startedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
