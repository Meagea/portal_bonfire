import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from werkzeug.exceptions import BadRequest, HTTPException

from .auth import CALLBACK_PATH, LOGIN_PATH, SESSION_SECONDS, Auth, fetch_discord
from .database import postgres_url
from .store import Store
from .workflows import ROOT, RequestError

MAX_BODY_SIZE = 128_000


def read_body():
    if request.mimetype != "application/json":
        raise RequestError(415, "Envie o corpo no formato JSON.")
    try:
        body = request.get_json()
    except BadRequest as error:
        raise RequestError(400, "Corpo JSON inválido.") from error
    if not isinstance(body, dict):
        raise RequestError(400, "Corpo JSON inválido.")
    return body


def create_app(demo=False, port=None, env=None, fetcher=fetch_discord):
    if env is None:
        load_dotenv(ROOT / ".env")
        env = os.environ
    port = int(env.get("PORT", "5173")) if port is None else port
    if not 1 <= port <= 65535:
        raise ValueError("A porta deve estar entre 1 e 65535.")
    auth = Auth(demo, env, fetcher)
    database = env.get("BONFIRE_DB") or ROOT / "data" / ("bonfire.sqlite" if demo else "bonfire-discord.sqlite")
    store = Store(database, seed=demo and env.get("BONFIRE_DEMO") != "0", url=postgres_url(env, demo))
    dist = ROOT / "dist"
    app = Flask(__name__, static_folder=None)
    app.config.update(MAX_CONTENT_LENGTH=MAX_BODY_SIZE, BONFIRE_PORT=port)
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    if port == 80:
        hosts.update({"127.0.0.1", "localhost"})
    if auth.config:
        hosts.add(auth.config.host)

    @app.before_request
    def check_origin():
        if request.host not in hosts:
            raise RequestError(403, "Endereço não autorizado.")
        origin = request.headers.get("Origin")
        allowed = {"http://" + request.host, auth.config.origin if auth.config else None}
        if request.method not in {"GET", "HEAD"} and origin and origin not in allowed:
            raise RequestError(403, "Origem não autorizada.")

    @app.after_request
    def headers(response):
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
            response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.errorhandler(RequestError)
    def application_error(error):
        return jsonify(error=str(error)), error.status

    @app.errorhandler(HTTPException)
    def http_error(error):
        messages = {
            400: "Requisição inválida.",
            404: "Rota não encontrada." if request.path.startswith("/api/") else "Página não encontrada.",
            405: "Método não permitido.",
            413: "O conteúdo enviado é muito grande.",
            500: "Erro ao processar a solicitação.",
        }
        return jsonify(error=messages.get(error.code, "Erro ao processar a solicitação.")), error.code

    def access():
        user = auth.get_access(request)
        if user is None:
            raise RequestError(401, "Entre com sua conta do Discord para continuar.")
        role = request.headers.get("X-Bonfire-Role")
        if role not in user["roles"]:
            raise RequestError(403, "Seu acesso a esta área mudou. Recarregue a página.")
        return role, user

    @app.get("/api/session")
    def session():
        return jsonify(user=auth.get_access(request), demo=demo, discordConfigured=auth.config is not None)

    if demo:
        @app.post("/api/demo/access")
        def demo_access():
            user = auth.validate_demo_roles(read_body().get("roles"))
            response = jsonify(user=user, demo=True, discordConfigured=False)
            auth.save(request, response, user, SESSION_SECONDS)
            return response
    else:
        @app.get(LOGIN_PATH)
        def discord_login():
            return auth.login(request)

        @app.get(CALLBACK_PATH)
        def discord_callback():
            return auth.callback(request)

        @app.post("/api/auth/logout")
        def logout():
            response = jsonify(ok=True)
            auth.logout(request, response)
            return response

    @app.get("/api/solicitacoes")
    def list_requests():
        return jsonify(store.list(*access()))

    @app.post("/api/solicitacoes")
    def create_request():
        role, user = access()
        return jsonify(store.create(read_body(), role, user)), 201

    @app.route("/api/solicitacoes/<int:item_id>", methods=["GET", "PATCH"])
    def request_detail(item_id):
        role, user = access()
        if item_id > 2**63 - 1:
            raise RequestError(404, "Solicitação não encontrada.")
        if request.method == "PATCH":
            return jsonify(store.act(item_id, read_body(), role, user))
        return jsonify(store.read(item_id, role, user))

    @app.get("/")
    def index():
        return send_from_directory(dist, "index.html")

    @app.get("/assets/<path:name>")
    def asset(name):
        content_types = {".ttf": "font/ttf", ".webp": "image/webp", ".js": "text/javascript"}
        return send_from_directory(dist / "assets", name, mimetype=content_types.get(Path(name).suffix))

    return app
