-- Learning Builder · estructura académica de la biblioteca (fase 1).
--
-- Cada carpeta declara lo que representa —facultad, programa, curso o carpeta
-- genérica— y los programas y cursos pueden tener su planeación pedagógica,
-- con los archivos base que se suben para completarla u orientar a la IA.
--
-- Aditivo e idempotente: una columna nueva con valor por defecto (las carpetas
-- que ya existen quedan como «CARPETA», igual que hoy) y dos tablas nuevas.

ALTER TABLE "LbFolder" ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'CARPETA';

-- La planeación de un programa o un curso: una por carpeta.
CREATE TABLE IF NOT EXISTS "LbPlanning" (
  "id"          TEXT PRIMARY KEY,
  "folderId"    TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "data"        JSONB NOT NULL DEFAULT '{}'::jsonb,
  "updatedById" TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LbPlanning_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "LbFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LbPlanning_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "LbWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "LbPlanning_folderId_key" ON "LbPlanning" ("folderId");
CREATE INDEX IF NOT EXISTS "LbPlanning_workspaceId_idx" ON "LbPlanning" ("workspaceId");

-- Los archivos base de una planeación, ya convertidos a texto para la IA.
CREATE TABLE IF NOT EXISTS "LbPlanningSource" (
  "id"         TEXT PRIMARY KEY,
  "planningId" TEXT NOT NULL,
  "name"       TEXT NOT NULL,
  "format"     TEXT NOT NULL DEFAULT 'txt',
  "text"       TEXT NOT NULL,
  "charCount"  INTEGER NOT NULL DEFAULT 0,
  "truncated"  BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LbPlanningSource_planningId_fkey" FOREIGN KEY ("planningId") REFERENCES "LbPlanning"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "LbPlanningSource_planningId_idx" ON "LbPlanningSource" ("planningId");
