import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from server.app import create_app

BASE = "http://127.0.0.1:5173"
STORY = {"type": "historia", "title": "O viajante", "description": "Primeira versão", "character": "Ivo"}


class PortalTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.database = Path(folder.name) / "portal.sqlite"

    def app(self, demo=True, **options):
        env = {"BONFIRE_DB": str(self.database), **options.pop("env", {})}
        return create_app(demo=demo, env=env, **options)

    def test_existing_sqlite_schema_and_records(self):
        client = self.app().test_client()
        client.post("/api/demo/access", base_url=BASE, json={"roles": ["lore"]})
        original = client.get("/api/solicitacoes/3", base_url=BASE, headers={"X-Bonfire-Role": "lore"}).json
        with closing(sqlite3.connect(self.database)) as connection, connection:
            connection.execute("ALTER TABLE requests DROP COLUMN playerId")
            connection.execute("ALTER TABLE requests DROP COLUMN assigneeId")
            connection.execute("UPDATE requests SET status='new' WHERE id=3")

        migrated = self.app().test_client()
        migrated.post("/api/demo/access", base_url=BASE, json={"roles": ["lore"]})
        result = migrated.get("/api/solicitacoes/3", base_url=BASE, headers={"X-Bonfire-Role": "lore"})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json, original)

    def test_story_revision_approval_and_scope(self):
        app = self.app()
        staff, player, lore = (app.test_client() for _ in range(3))
        player.post("/api/demo/access", base_url=BASE, json={"roles": ["player"]})
        lore.post("/api/demo/access", base_url=BASE, json={"roles": ["lore", "rules"]})
        self.assertEqual(staff.get("/api/solicitacoes", base_url=BASE, headers={"X-Bonfire-Role": "lore"}).status_code, 403)
        created = player.post("/api/solicitacoes", base_url=BASE, headers={"X-Bonfire-Role": "player"}, json=STORY)
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json["status"], "reviewing")
        path = f"/api/solicitacoes/{created.json['id']}"
        self.assertEqual(lore.get(path, base_url=BASE, headers={"X-Bonfire-Role": "rules"}).status_code, 404)

        def change(client, role, action, version, **fields):
            return client.patch(path, base_url=BASE, headers={"X-Bonfire-Role": role},
                                json={"action": action, "version": version, **fields})

        waiting = change(lore, "lore", "return", 1, note="Detalhe a origem.")
        self.assertEqual(waiting.json["status"], "waiting")
        revised = change(player, "player", "resubmit", 2, description="Nova versão")
        self.assertEqual(revised.json["revision"], 2)
        self.assertEqual(revised.json["activity"][0]["previousDescription"], STORY["description"])
        self.assertEqual(change(lore, "lore", "finish", 2, note="Aceita.").status_code, 409)
        done = change(lore, "lore", "finish", 3, note="Aceita.")
        self.assertEqual(done.json["status"], "done")
        self.assertEqual(len(done.json["activity"]), 4)

    def test_discord_login_enforces_granted_roles(self):
        env = {
            "DISCORD_CLIENT_ID": "100000000000000001",
            "DISCORD_CLIENT_SECRET": "test-placeholder",
            "DISCORD_GUILD_ID": "100000000000000002",
            "DISCORD_ROLE_STAFF": "100000000000000003",
            "DISCORD_ROLE_LORE": "100000000000000004",
            "DISCORD_ROLE_DEV": "100000000000000005",
            "DISCORD_ROLE_RULES": "100000000000000006",
            "DISCORD_ROLE_MEDIA": "100000000000000007",
            "DISCORD_REDIRECT_URI": BASE + "/api/auth/discord/callback",
        }
        calls = []

        def discord(path, *, token=None, data=None):
            calls.append(path)
            if path == "/oauth2/token":
                self.assertEqual(data["code"], "teste")
                return 200, {"access_token": "test-token", "expires_in": 3600}
            self.assertEqual(token, "test-token")
            if path == "/users/@me":
                return 200, {"id": "100000000000000009", "username": "Jogadora"}
            self.assertEqual(path, f"/users/@me/guilds/{env['DISCORD_GUILD_ID']}/member")
            return 200, {"roles": [env["DISCORD_ROLE_STAFF"], env["DISCORD_ROLE_RULES"]]}

        client = self.app(demo=False, env=env, fetcher=discord).test_client()
        self.assertEqual(client.post("/api/demo/access", base_url=BASE, json={"roles": ["staff"]}).status_code, 404)
        self.assertEqual(client.get("/api/solicitacoes", base_url=BASE, headers={"X-Bonfire-Role": "staff"}).status_code, 401)
        callback = "/api/auth/discord/callback"
        self.assertIn("login=cancelado", client.get(callback, base_url=BASE, query_string={"state": "invalid", "code": "teste"}).location)
        self.assertEqual(calls, [])
        start = client.get("/api/auth/discord/login", base_url=BASE)
        state = parse_qs(urlsplit(start.location).query)["state"][0]
        self.assertIn("HttpOnly", start.headers["Set-Cookie"])
        self.assertEqual(client.get(callback, base_url=BASE, query_string={"state": state, "code": "teste"}).location, "/")
        session = client.get("/api/session", base_url=BASE).json
        self.assertEqual(session["user"]["roles"], ["staff", "rules"])
        self.assertEqual(client.get("/api/solicitacoes", base_url=BASE, headers={"X-Bonfire-Role": "rules"}).status_code, 200)
        self.assertEqual(client.get("/api/solicitacoes", base_url=BASE, headers={"X-Bonfire-Role": "lore"}).status_code, 403)
        self.assertEqual(client.post("/api/auth/logout", base_url=BASE).status_code, 200)
        self.assertIsNone(client.get("/api/session", base_url=BASE).json["user"])


if __name__ == "__main__":
    unittest.main()
