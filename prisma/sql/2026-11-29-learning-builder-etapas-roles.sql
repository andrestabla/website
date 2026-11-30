-- Learning Builder · estado de cada etapa del flujo (fase 2).
--
-- Cada etapa de un recurso —Escritura, Guion, Recurso producido y Recurso
-- entregado— dice en qué va: EN_CURSO, EN_REVISION o APROBADA. Se guarda en la
-- misma tabla LbStage, que ya tenía una fila por etapa de documento; ahora
-- también puede tenerla el producido y el entregado.
--
-- Los roles nuevos (autor, diseñador instruccional, diseñador gráfico) no
-- necesitan columnas: LbWorkspaceMember.role ya es texto libre.
--
-- Aditivo e idempotente.

ALTER TABLE "LbStage" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'EN_CURSO';
ALTER TABLE "LbStage" ADD COLUMN IF NOT EXISTS "statusAt" TIMESTAMP(3);
ALTER TABLE "LbStage" ADD COLUMN IF NOT EXISTS "statusById" TEXT;
