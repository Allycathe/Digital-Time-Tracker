CREATE TABLE IF NOT EXISTS sesiones (
    id uuid PRIMARY KEY, dispositivo text NOT NULL, objetivo text NOT NULL,
    inicio timestamptz NOT NULL, fin timestamptz NOT NULL, CHECK (fin >= inicio));
CREATE TABLE IF NOT EXISTS reglas (
    id serial PRIMARY KEY, nombre text NOT NULL UNIQUE,
    segundos_diarios integer NOT NULL CHECK (segundos_diarios > 0));
CREATE TABLE IF NOT EXISTS regla_objetivos (
    objetivo text PRIMARY KEY,               -- dominio o paquete Android
    regla_id integer NOT NULL REFERENCES reglas ON DELETE CASCADE);
