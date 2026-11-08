import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from server.app import create_app
from server.migrate_postgres import MigrationError, migrate, postgres_snapshot, sqlite_snapshot
from server.store import Store
from server.workflows import RequestError

BASE = "http://127.0.0.1:5173"
DEMO_USER = {"id": "demo", "demo": True}
TEST_URL = os.environ.get("BONFIRE_TEST_DATABASE_URL")


@unittest.skipUnless(TEST_URL, "Defina BONFIRE_TEST_DATABASE_URL com um banco PostgreSQL de teste vazio.")
class PostgresTest(unittest.TestCase):
    def test_import_preserves_history_and_supports_concurrent_edits(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "origem.sqlite"
            source = Store(path)
            story = source.create(
                {"type": "historia", "title": "Canção da Fogueira", "character": "Ivo", "description": "História inicial"},
                "player", DEMO_USER,
            )
            source.act(story["id"], {"action": "return", "version": 1, "note": "Complete a origem."}, "lore", DEMO_USER)
            source.act(story["id"], {"action": "resubmit", "version": 2, "description": "História revisada"}, "player", DEMO_USER)
            original = sqlite_snapshot(path)
            imported, counts = migrate(path, TEST_URL)
            self.assertTrue(imported)
            self.assertEqual(counts, {"requests": 1, "activity": 3})
            self.assertEqual(migrate(path, TEST_URL), (False, counts))
            self.assertEqual(sqlite_snapshot(path), original)

            app = create_app(demo=True, env={"BONFIRE_DEMO_DATABASE_URL": TEST_URL})
            with app.test_client() as client:
                client.post("/api/demo/access", base_url=BASE, json={"roles": ["lore"]})
                result = client.get(f"/api/solicitacoes/{story['id']}", base_url=BASE, headers={"X-Bonfire-Role": "lore"})
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.json, source.read(story["id"], "lore", DEMO_USER))
                self.assertEqual(client.get("/api/solicitacoes", base_url=BASE, headers={"X-Bonfire-Role": "staff"}).status_code, 403)

            target = Store(url=TEST_URL)

            def add_comment(note):
                try:
                    target.act(story["id"], {"action": "comment", "version": 3, "note": note}, "lore", DEMO_USER)
                    return 200
                except RequestError as error:
                    return error.status

            with ThreadPoolExecutor(max_workers=2) as workers:
                self.assertEqual(sorted(workers.map(add_comment, ["Primeiro", "Segundo"])), [200, 409])
            ticket = target.create({"type": "ticket", "title": "Teste de sequência", "description": "Novo registro"}, "player", DEMO_USER)
            self.assertGreater(ticket["id"], story["id"])
            self.assertGreater(ticket["activity"][0]["id"], 3)
            with target.transaction(write=False) as db:
                before = postgres_snapshot(db)
            with self.assertRaises(MigrationError):
                migrate(path, TEST_URL)
            with target.transaction(write=False) as db:
                self.assertEqual(postgres_snapshot(db), before)
