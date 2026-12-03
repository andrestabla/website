-- Learning Builder · preferencias de avisos por correo.
--
-- Hasta ahora los avisos (etapa en revisión, comentario, respuesta, mención,
-- asignación, veredicto) salían siempre. Con esta tabla cada persona elige
-- cuáles no quiere recibir. Se guarda una fila por persona con la lista de
-- avisos apagados; quien no tiene fila recibe todo, como antes.
--
-- El código funciona sin esta tabla: mientras no exista, se envía todo y la
-- pantalla de preferencias dice que todavía no se pueden guardar.
--
-- Idempotente: una segunda pasada no cambia nada.

CREATE TABLE IF NOT EXISTS "LbNotifyPref" (
  "userId"    TEXT PRIMARY KEY,
  "off"       JSONB NOT NULL DEFAULT '[]'::jsonb,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
