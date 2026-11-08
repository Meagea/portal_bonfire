import json
import sqlite3
from contextlib import closing, contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from .workflows import ACTION_STATUS, QUEUES, ROLES, RequestError, available_actions, discord_id

SCHEMA = """
CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    character TEXT NOT NULL,
    player TEXT NOT NULL,
    playerId TEXT,
    description TEXT NOT NULL,
    link TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new',
    assignee TEXT,
    assigneeId TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    revision INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY,
    requestId INTEGER NOT NULL REFERENCES requests(id),
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    note TEXT NOT NULL,
    at TEXT NOT NULL,
    previousDescription TEXT,
    previousLink TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS activity_request ON activity (requestId, id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY) STRICT;
"""
INSERT_REQUEST = """
INSERT INTO requests (type, title, character, player, description, link, status, assignee, createdAt, updatedAt, playerId)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
"""


def timestamp(age=0):
    return (datetime.now(UTC) - timedelta(hours=age)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def field(value, maximum, label, required=False):
    if value is not None and not isinstance(value, str):
        raise RequestError(400, f"Campo inválido: {label}.")
    result = (value or "").strip()
    if required and not result:
        raise RequestError(400, f"Preencha o campo {label}.")
    try:
        length = len(result.encode("utf-16-le")) // 2
    except UnicodeEncodeError as error:
        raise RequestError(400, f"Campo inválido: {label}.") from error
    if length > maximum:
        raise RequestError(400, f"{label} aceita até {maximum} caracteres.")
    return result


def reference_link(value):
    link = field(value, 2000, "link")
    if link:
        try:
            url = urlsplit(link)
            if not url.hostname or (url.port is not None and not 0 <= url.port <= 65535):
                raise ValueError
        except ValueError as error:
            raise RequestError(400, "Informe um link completo.") from error
        if url.scheme not in ("https", "http"):
            raise RequestError(400, "O link deve começar com https:// ou http://.")
    return link


def actor_name(role, user):
    return ROLES[role]["name"] if user.get("demo") else user["name"]


class Store:
    def __init__(self, path, seed=False):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as db:
            db.execute("PRAGMA journal_mode = WAL")
            db.executescript(SCHEMA)
        with self.transaction() as db:
            columns = {row["name"] for row in db.execute("PRAGMA table_info(requests)")}
            if "playerId" not in columns:
                db.execute("ALTER TABLE requests ADD COLUMN playerId TEXT")
            if "assigneeId" not in columns:
                db.execute("ALTER TABLE requests ADD COLUMN assigneeId TEXT")
            db.execute(
                "UPDATE requests SET status = ? WHERE type = 'historia' AND status = 'new'",
                (QUEUES["historia"]["initialStatus"],),
            )
            initialized = db.execute("INSERT OR IGNORE INTO settings VALUES ('initialized')").rowcount
            if initialized and seed:
                self.seed(db)

    def connect(self):
        db = sqlite3.connect(self.path, timeout=5, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        return db

    @contextmanager
    def transaction(self, write=True):
        with closing(self.connect()) as db:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            with db:
                yield db

    @staticmethod
    def record(db, item_id, actor, action, note, at, previous_description=None, previous_link=None):
        db.execute(
            """INSERT INTO activity (requestId, actor, action, note, at, previousDescription, previousLink)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (item_id, actor, action, note, at, previous_description, previous_link),
        )

    def seed(self, db):
        samples = json.loads(Path(__file__).with_name("demo.json").read_text(encoding="utf-8"))
        for kind, title, character, player, status, age, assigned, description in samples:
            at = timestamp(age)
            reviewer = ROLES[QUEUES[kind]["role"]]["name"]
            item_id = db.execute(
                INSERT_REQUEST,
                (kind, title, character, player, description, "", status, reviewer if assigned else None, at, at, None),
            ).fetchone()["id"]
            self.record(db, item_id, player, "create", "", at)
            if status == "reviewing" and assigned:
                self.record(db, item_id, reviewer, "start", "", at)
            if status == "waiting":
                self.record(db, item_id, reviewer, "return", "Envie mais detalhes para seguirmos com a análise.", at)
            if status == "done":
                self.record(db, item_id, reviewer, "finish", "Solicitação conferida e concluída.", at)

    @staticmethod
    def visible(item, role, user):
        if role == "player":
            return item["playerId"] == user["id"] or (
                user.get("demo") and not item["playerId"] and item["player"] == ROLES["player"]["name"]
            )
        return QUEUES[item["type"]]["role"] == role

    def list(self, role, user):
        with closing(self.connect()) as db:
            items = db.execute("SELECT * FROM requests ORDER BY updatedAt DESC, id DESC")
            return [dict(item) for item in items if self.visible(item, role, user)]

    def read(self, item_id, role, user):
        with self.transaction(write=False) as db:
            return self.detail(db, item_id, role, user)

    def detail(self, db, item_id, role, user):
        item = db.execute("SELECT * FROM requests WHERE id = ?", (item_id,)).fetchone()
        if item is None or not self.visible(item, role, user):
            raise RequestError(404, "Solicitação não encontrada.")
        activity = db.execute("SELECT * FROM activity WHERE requestId = ? ORDER BY id DESC", (item_id,))
        return {**dict(item), "activity": [dict(entry) for entry in activity]}

    def create(self, body, role, user):
        kind = body.get("type")
        if not isinstance(kind, str) or kind not in QUEUES:
            raise RequestError(400, "Selecione um tipo de solicitação.")
        queue = QUEUES[kind]
        if role not in ("player", queue["role"]):
            raise RequestError(403, "Este perfil não registra solicitações nesta fila.")
        title = field(body.get("title"), 120, "título", True)
        character = field(body.get("character"), 90, "personagem", queue.get("characterRequired"))
        actor = actor_name(role, user)
        player = actor if role == "player" else field(body.get("player"), 90, "jogador", True)
        supplied_id = ""
        if role != "player" and not user.get("demo"):
            supplied_id = field(body.get("playerId"), 20, "ID do Discord")
            if supplied_id and not discord_id(supplied_id):
                raise RequestError(400, "Informe um ID de usuário válido do Discord.")
        player_id = user["id"] if role == "player" else supplied_id or None
        description = field(body.get("description"), 16000, "descrição", True)
        link = reference_link(body.get("link"))
        with self.transaction() as db:
            at = timestamp()
            item_id = db.execute(
                INSERT_REQUEST,
                (kind, title, character, player, description, link, queue.get("initialStatus", "new"), None, at, at, player_id),
            ).fetchone()["id"]
            self.record(db, item_id, actor, "create", "", at)
            return self.detail(db, item_id, role, user)

    def act(self, item_id, body, role, user):
        with self.transaction() as db:
            item = self.detail(db, item_id, role, user)
            action = body.get("action")
            if not isinstance(action, str) or action not in available_actions(item, role):
                raise RequestError(403, "Ação indisponível para este perfil ou status.")
            if type(body.get("version")) is not int or body["version"] != item["version"]:
                raise RequestError(409, "A solicitação mudou. Recarregue os dados antes de tentar novamente.")
            note_required = action in {"return", "finish", "reject", "comment", "reopen"}
            note = field(body.get("note"), 4000, "observação", note_required)
            revised = action == "resubmit"
            description = field(body.get("description"), 16000, "descrição atualizada", True) if revised else item["description"]
            link = reference_link(body.get("link")) if revised else item["link"]
            status = ACTION_STATUS.get(action, item["status"])
            actor = actor_name(role, user)
            assignee, assignee_id = item["assignee"], item["assigneeId"]
            if action == "release":
                assignee, assignee_id = None, None
            elif role != "player" and (action == "claim" or action in ACTION_STATUS):
                assignee, assignee_id = actor, user["id"]
            at = timestamp()
            db.execute(
                """UPDATE requests SET status = ?, assignee = ?, assigneeId = ?, description = ?, link = ?,
                   revision = ?, updatedAt = ?, version = version + 1 WHERE id = ?""",
                (status, assignee, assignee_id, description, link, item["revision"] + int(revised), at, item_id),
            )
            self.record(
                db, item_id, actor, action, note, at,
                item["description"] if revised else None, item["link"] if revised else None,
            )
            return self.detail(db, item_id, role, user)
