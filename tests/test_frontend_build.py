"""Run after npm run build to verify the Python server serves the compiled frontend."""
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

from server.app import create_app

ROOT = Path(__file__).resolve().parents[1]


class References(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in {'src', 'href'} and value and value.startswith('/'):
                self.urls.append(value)


@unittest.skipUnless((ROOT / 'dist/index.html').is_file(), 'Execute npm run build primeiro.')
class FrontendBuildTest(unittest.TestCase):
    def test_compiled_frontend_and_all_assets_are_served(self):
        with tempfile.TemporaryDirectory() as folder:
            client = create_app(demo=True, env={'BONFIRE_DB': str(Path(folder) / 'test.sqlite')}).test_client()
            response = client.get('/', base_url='http://127.0.0.1:5173')
            self.assertEqual(response.status_code, 200)
            page = response.get_data(as_text=True)
            self.assertNotIn('/src/main.', page)
            parser = References()
            parser.feed(page)
            self.assertTrue(any(url.endswith('.js') for url in parser.urls))
            urls = set(parser.urls)
            urls.update('/' + p.relative_to(ROOT / 'dist').as_posix()
                        for p in (ROOT / 'dist/assets').rglob('*') if p.is_file())
            for url in urls:
                with self.subTest(url=url):
                    asset = client.get(url, base_url='http://127.0.0.1:5173')
                    self.assertEqual(asset.status_code, 200)
                    self.assertGreater(len(asset.data), 0)
                    if url.endswith('.js'):
                        self.assertIn('javascript', asset.content_type)
                    if url.endswith('.css'):
                        self.assertIn('text/css', asset.content_type)
                    asset.close()
            response.close()
