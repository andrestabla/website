-- Learning Builder · Escritura y Guion en línea (fase 3).
--
-- La Escritura y el Guion ya no solo se suben: se escriben en el navegador.
-- Lo que se está escribiendo vive como borrador en la fila de la etapa
-- (LbStage.draft, el JSON de TipTap) hasta que alguien lo guarda como versión:
-- entonces se vuelve un LbStageDoc más (formato «online»), con su lectura en
-- HTML, su enlace de revisión y sus comentarios, igual que un Word subido.
--
-- Aditivo e idempotente.

ALTER TABLE "LbStage" ADD COLUMN IF NOT EXISTS "draft" JSONB;
ALTER TABLE "LbStage" ADD COLUMN IF NOT EXISTS "draftAt" TIMESTAMP(3);
ALTER TABLE "LbStage" ADD COLUMN IF NOT EXISTS "draftById" TEXT;
