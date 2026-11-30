-- Learning Builder · se retira el rol «Editor».
--
-- Era el rol de antes de las etapas: escribía en todas, publicaba y
-- compartía. Con los roles por etapa (gestor, autor, diseñador instruccional,
-- diseñador gráfico, auditor, invitado) sobra. Quien lo tenía pasa a gestor,
-- que conserva todo lo que hacía. Decisión del 2026-11-30: la única membresía
-- era la de John Viracachá en «Unicafam - CONACED».
--
-- El código ya lee un «EDITOR» guardado como gestor (normalizeRole en
-- src/learning/lib/roles.ts), así que esto es ordenar los datos, no una
-- condición para que nadie pierda acceso.
--
-- Idempotente: una segunda pasada no encuentra nada que cambiar.

UPDATE "LbWorkspaceMember" SET "role" = 'MANAGER', "updatedAt" = CURRENT_TIMESTAMP WHERE "role" = 'EDITOR';

-- Quien entra a un workspace sin rol explícito entra como autor.
ALTER TABLE "LbWorkspaceMember" ALTER COLUMN "role" SET DEFAULT 'AUTHOR';
