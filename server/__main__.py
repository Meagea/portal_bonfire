import argparse
import logging

from waitress import serve

from .app import MAX_BODY_SIZE, create_app
from .workflows import ROOT


def main():
    parser = argparse.ArgumentParser(description="Servidor da Central Bonfire")
    parser.add_argument("--demo", action="store_true", help="Usa os cargos e o banco locais de demonstração.")
    parser.add_argument("--port", type=int, help="Porta HTTP. O padrão é 5173.")
    args = parser.parse_args()
    if not (ROOT / "dist" / "index.html").is_file():
        parser.exit(1, "Execute npm run build para preparar a interface.\n")
    try:
        app = create_app(demo=args.demo, port=args.port)
    except ValueError as error:
        parser.error(str(error))
    port = app.config["BONFIRE_PORT"]
    logging.basicConfig(level=logging.INFO)
    print(f"Central Bonfire · http://127.0.0.1:{port}", flush=True)
    serve(app, host="127.0.0.1", port=port, max_request_body_size=MAX_BODY_SIZE)


if __name__ == "__main__":
    main()
