import argparse
import os
import sqlite3
from contextlib import closing
from pathlib import Path

import psycopg
from dotenv import load_dotenv

from .database import postgres_url
from .store import Store
from .workflows import QUEUES, ROOT

TABLES = {
    "requests": (
        "id", "type", "title", "character", "player", "playerId", "description", "link", "status",
        "assignee", "assigneeId", "version", "revision", "createdAt", "updatedAt",
    ),
    "activity": ("id", "requestId", "actor", "action", "note", "at", "previousDescription", "previousLink"),
}
OPTIONAL_LEGACY_COLUMNS = {"playerId", "assigneeId"}


class MigrationError(Exception):
    pass


def columns_sql(columns):
    return ", ".join(f'"{column}"' for column in columns)


def sqlite_snapshot(source):
    path = Path(source).resolve(strict=True)
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db, db:
        db.execute("BEGIN")
        snapshot = {}
        for table, columns in TABLES.items():
            available = {row[1] for row in db.execute(f"PRAGMA table_info({table})")}
            missing = set(columns) - available
            if missing - OPTIONAL_LEGACY_COLUMNS:
                raise MigrationError(f"A origem não tem a estrutura esperada para {table}.")
            selected = ", ".join(f'NULL AS "{column}"' if column in missing else f'"{column}"' for column in columns)
            snapshot[table] = db.execute(f"SELECT {selected} FROM {table} ORDER BY id").fetchall()
    requests = snapshot["requests"]
    status_index = TABLES["requests"].index("status")
    kind_index = TABLES["requests"].index("type")
    for index, row in enumerate(requests):
        if row[kind_index] == "historia" and row[status_index] == "new":
            requests[index] = (*row[:status_index], QUEUES["historia"]["initialStatus"], *row[status_index + 1:])
    for table, rows in snapshot.items():
        if any(isinstance(value, str) and "\x00" in value for row in rows for value in row):
            raise MigrationError(f"A origem contém texto com caractere NUL em {table}. Corrija o campo no SQLite antes da migração.")
    return snapshot


def postgres_snapshot(db):
    return {
        table: [tuple(row[column] for column in columns)
                for row in db.execute(f"SELECT {columns_sql(columns)} FROM {table} ORDER BY id")]
        for table, columns in TABLES.items()
    }


def migrate(source, url):
    snapshot = sqlite_snapshot(source)
    store = Store(url=url)
    with store.transaction() as db:
        db.execute("LOCK TABLE requests, activity IN SHARE ROW EXCLUSIVE MODE")
        current = postgres_snapshot(db)
        if any(current.values()):
            if current == snapshot:
                return False, {table: len(rows) for table, rows in snapshot.items()}
            raise MigrationError("O destino contém dados diferentes. Use um banco vazio para a importação.")
        for table, columns in TABLES.items():
            rows = snapshot[table]
            if not rows:
                continue
            placeholders = ", ".join("?" for _ in columns)
            db.executemany(f"INSERT INTO {table} ({columns_sql(columns)}) VALUES ({placeholders})", rows)
            next_id = max(rows[-1][0] + 1, 1)
            db.execute(f"ALTER TABLE {table} ALTER COLUMN id RESTART WITH {next_id}")
        if postgres_snapshot(db) != snapshot:
            raise MigrationError("A conferência dos registros no PostgreSQL falhou. A importação foi revertida.")
    return True, {table: len(rows) for table, rows in snapshot.items()}


def main():
    parser = argparse.ArgumentParser(description="Importa o banco SQLite da Central para PostgreSQL.")
    parser.add_argument("--sqlite", required=True, type=Path, help="Caminho para o arquivo SQLite de origem.")
    parser.add_argument("--demo", action="store_true", help="Usa o destino PostgreSQL exclusivo da demonstração.")
    args = parser.parse_args()
    load_dotenv(ROOT / ".env")
    url = postgres_url(os.environ, args.demo)
    if not url:
        key = "BONFIRE_DEMO_DATABASE_URL" if args.demo else "BONFIRE_DATABASE_URL"
        parser.exit(1, f"Preencha {key} antes de iniciar a migração.\n")
    try:
        imported, counts = migrate(args.sqlite, url)
    except (MigrationError, OSError) as error:
        parser.exit(1, f"{error}\n")
    except sqlite3.Error:
        parser.exit(1, "Não foi possível ler a origem SQLite. Confira o arquivo e tente novamente.\n")
    except (psycopg.Error, ValueError) as error:
        code = getattr(error, "sqlstate", None)
        suffix = f" (SQLSTATE {code})" if code else ""
        parser.exit(1, f"Falha no destino PostgreSQL{suffix}. Confira a conexão e as permissões do esquema.\n")
    result = "Importação concluída" if imported else "Importação já conferida"
    print(f"{result}. {counts['requests']} solicitações e {counts['activity']} eventos de histórico.")


if __name__ == "__main__":
    main()
