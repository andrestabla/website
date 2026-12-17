-- Cotizador · carpetas para organizar las cotizaciones del listado.
--
-- Una cotización está en una carpeta o en ninguna. Borrar una carpeta no borra
-- sus cotizaciones: vuelven a «Sin carpeta» (ON DELETE SET NULL).
--
-- Aditivo e idempotente. Se aplica ANTES de desplegar: el código nuevo lee
-- "folderId" en cada consulta de Quote; el publicado hoy la ignora.

CREATE TABLE IF NOT EXISTS "QuoteFolder" (
  "id"        TEXT NOT NULL,
  "name"      TEXT NOT NULL,
  "ownerId"   TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuoteFolder_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "QuoteFolder_ownerId_name_idx" ON "QuoteFolder"("ownerId", "name");

ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "folderId" TEXT;
CREATE INDEX IF NOT EXISTS "Quote_folderId_updatedAt_idx" ON "Quote"("folderId", "updatedAt" DESC);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Quote_folderId_fkey') THEN
    ALTER TABLE "Quote" ADD CONSTRAINT "Quote_folderId_fkey"
      FOREIGN KEY ("folderId") REFERENCES "QuoteFolder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
