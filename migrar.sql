BEGIN;
ALTER TABLE sesiones DROP CONSTRAINT sesiones_objetivo_fkey;
UPDATE sesiones SET objetivo = 'youtube.com' WHERE objetivo = 'youtube';
INSERT INTO reglas (nombre, segundos_diarios) VALUES ('YouTube', 3600);
INSERT INTO regla_objetivos SELECT o, id FROM reglas,
    (VALUES ('youtube.com'), ('com.google.android.youtube')) v(o) WHERE nombre = 'YouTube';
DROP TABLE limites;
COMMIT;
