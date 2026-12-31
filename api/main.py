import os
import re
import secrets
from datetime import datetime, time, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import AwareDatetime, BaseModel, Field, model_validator

DB = os.environ["DATABASE_URL"]
API_KEY = os.environ["API_KEY"]
TZ = ZoneInfo(os.environ.get("TZ_USUARIO", "America/Santiago"))


def autenticar(x_api_key: str = Header()):
    if not secrets.compare_digest(x_api_key.encode(), API_KEY.encode()):
        raise HTTPException(401, "API key inválida")


app = FastAPI(title="Digital Time Manager", dependencies=[Depends(autenticar)])


def normalizar(objetivo: str) -> str:
    """https://www.YouTube.com/x -> youtube.com (los paquetes Android quedan igual)."""
    o = re.sub(r"^https?://", "", objetivo.strip().lower()).split("/")[0]
    return re.sub(r"^(www|m)\.", "", o)


def buscar_regla(con, objetivo: str):
    # Calza el dominio exacto o un subdominio (old.reddit.com -> reddit.com)
    return con.execute(
        """SELECT r.id, r.nombre, r.segundos_diarios
           FROM regla_objetivos o JOIN reglas r ON r.id = o.regla_id
           WHERE %(o)s = o.objetivo OR right(%(o)s, length(o.objetivo) + 1) = '.' || o.objetivo
           ORDER BY length(o.objetivo) DESC LIMIT 1""",
        {"o": objetivo},
    ).fetchone()


def dia_actual():
    hoy = datetime.now(TZ).date()
    return {"desde": datetime.combine(hoy, time(), TZ),
            "hasta": datetime.combine(hoy + timedelta(days=1), time(), TZ)}


@app.get("/estado")
def estado(objetivo: str):
    objetivo = normalizar(objetivo)
    with psycopg.connect(DB) as con:
        regla = buscar_regla(con, objetivo)
        if regla is None:
            return {"objetivo": objetivo, "bloquear": False}
        regla_id, nombre, limite = regla
        # Todos los sitios y apps de la regla comparten el mismo tiempo
        usado = con.execute(
            """SELECT COALESCE(SUM(EXTRACT(EPOCH FROM
                      LEAST(s.fin, %(hasta)s) - GREATEST(s.inicio, %(desde)s))), 0)
               FROM sesiones s
               WHERE s.fin > %(desde)s AND s.inicio < %(hasta)s AND EXISTS (
                   SELECT 1 FROM regla_objetivos o WHERE o.regla_id = %(id)s AND
                   (s.objetivo = o.objetivo
                    OR right(s.objetivo, length(o.objetivo) + 1) = '.' || o.objetivo))""",
            {**dia_actual(), "id": regla_id},
        ).fetchone()[0]
    return {"objetivo": objetivo, "regla": nombre, "usado": int(usado),
            "restante": max(0, limite - int(usado)), "bloquear": usado >= limite}


class Sesion(BaseModel):
    id: UUID
    dispositivo: str
    objetivo: str
    inicio: AwareDatetime
    fin: AwareDatetime

    @model_validator(mode="after")
    def orden(self):
        if self.fin < self.inicio:
            raise ValueError("fin es anterior a inicio")
        return self


@app.put("/sesiones")
def guardar(s: Sesion):
    """Crea la sesión o extiende su fin. Reenviarla no duplica tiempo."""
    with psycopg.connect(DB) as con:
        con.execute(
            """INSERT INTO sesiones VALUES (%s, %s, %s, %s, %s)
               ON CONFLICT (id) DO UPDATE SET fin = GREATEST(sesiones.fin, EXCLUDED.fin)""",
            (s.id, s.dispositivo, normalizar(s.objetivo), s.inicio, s.fin),
        )
    return estado(s.objetivo)


class Regla(BaseModel):
    nombre: str = Field(min_length=1)
    minutos: int = Field(gt=0, le=1440)
    objetivos: list[str] = Field(min_length=1)


@app.get("/reglas")
def listar_reglas():
    with psycopg.connect(DB) as con:
        filas = con.execute(
            """SELECT r.id, r.nombre, r.segundos_diarios / 60, array_agg(o.objetivo)
               FROM reglas r LEFT JOIN regla_objetivos o ON o.regla_id = r.id
               GROUP BY r.id ORDER BY r.nombre""").fetchall()
    return [dict(zip(("id", "nombre", "minutos", "objetivos"), f)) for f in filas]


@app.post("/reglas")
def guardar_regla(r: Regla):
    """Crea la regla, o la reemplaza si ya existe una con ese nombre."""
    objetivos = {normalizar(o) for o in r.objetivos} - {""}
    try:
        with psycopg.connect(DB) as con:
            regla_id = con.execute(
                """INSERT INTO reglas (nombre, segundos_diarios) VALUES (%s, %s)
                   ON CONFLICT (nombre) DO UPDATE SET segundos_diarios = EXCLUDED.segundos_diarios
                   RETURNING id""", (r.nombre.strip(), r.minutos * 60)).fetchone()[0]
            con.execute("DELETE FROM regla_objetivos WHERE regla_id = %s", (regla_id,))
            for o in objetivos:
                con.execute("INSERT INTO regla_objetivos VALUES (%s, %s)", (o, regla_id))
    except psycopg.errors.UniqueViolation:
        raise HTTPException(409, "Ese sitio o app ya pertenece a otra regla")
    return {"id": regla_id}


@app.delete("/reglas/{regla_id}")
def borrar_regla(regla_id: int):
    with psycopg.connect(DB) as con:
        con.execute("DELETE FROM reglas WHERE id = %s", (regla_id,))
    return {"ok": True}


@app.get("/historial")
def historial():
    desde = datetime.now(timezone.utc) - timedelta(days=63)
    with psycopg.connect(DB) as con:
        filas = con.execute(
            "SELECT dispositivo, objetivo, inicio, fin FROM sesiones WHERE fin > %s ORDER BY inicio",
            (desde,)).fetchall()
        nombres = {}
        for _, o, _, _ in filas:
            if o not in nombres:
                regla = buscar_regla(con, o)
                nombres[o] = regla[1] if regla else o
    return [{"dispositivo": d, "app": nombres[o], "inicio": i, "fin": f} for d, o, i, f in filas]


@app.get("/estadisticas/hoy")
def estadisticas_hoy():
    with psycopg.connect(DB) as con:
        filas = con.execute(
            """SELECT dispositivo, SUM(EXTRACT(EPOCH FROM
                      LEAST(fin, %(hasta)s) - GREATEST(inicio, %(desde)s)))
               FROM sesiones WHERE fin > %(desde)s AND inicio < %(hasta)s
               GROUP BY dispositivo""", dia_actual()).fetchall()
    return {dispositivo: int(segundos) for dispositivo, segundos in filas}


app.mount("/panel", StaticFiles(directory="panel", html=True))
