import json
from _thread import LockType
from dataclasses import dataclass, field
from secrets import token_hex
from threading import Lock
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from flask import redirect

from .workflows import ROLES, TEAM_ROLES, RequestError, discord_id

API = "https://discord.com/api/v10"
SCOPES = "identify guilds.members.read"
SESSION_SECONDS = 8 * 60 * 60
REFRESH_SECONDS = 30
SESSION_COOKIE = "bonfire_session"
STATE_COOKIE = "bonfire_oauth_state"
LOGIN_PATH = "/api/auth/discord/login"
CALLBACK_PATH = "/api/auth/discord/callback"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch_discord(path, *, token=None, data=None):
    headers = {"Authorization": "Bearer " + token} if token else {}
    encoded = urlencode(data).encode("ascii") if data is not None else None
    request = Request(API + path, data=encoded, headers=headers)
    try:
        with build_opener(NoRedirect()).open(request, timeout=8) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        error.close()
        return error.code, None
    except (URLError, OSError, ValueError) as error:
        raise RequestError(503, "O Discord está indisponível. Tente novamente.") from error


@dataclass
class Config:
    client_id: str
    secret: str
    guild: str
    role_ids: dict
    redirect_uri: str
    host: str
    origin: str
    secure: bool

    @classmethod
    def from_env(cls, env):
        client_id = env.get("DISCORD_CLIENT_ID")
        secret = env.get("DISCORD_CLIENT_SECRET")
        guild = env.get("DISCORD_GUILD_ID")
        role_ids = {role: env.get("DISCORD_ROLE_" + role.upper()) for role in TEAM_ROLES}
        ids = list(role_ids.values())
        if not secret or not all(map(discord_id, [client_id, guild, *ids])):
            return None
        if len(set(ids)) != len(ids) or guild in ids:
            return None
        uri = env.get("DISCORD_REDIRECT_URI", "")
        try:
            url = urlsplit(uri)
            host, port = url.hostname, url.port
        except ValueError:
            return None
        secure = url.scheme == "https"
        local_http = url.scheme == "http" and host in {"127.0.0.1", "localhost"}
        if not host or not (secure or local_http) or url.path != CALLBACK_PATH:
            return None
        if url.username or url.password or url.query or url.fragment:
            return None
        address = f"[{host}]" if ":" in host else host
        if port is not None and port != (443 if secure else 80):
            address = f"{address}:{port}"
        return cls(client_id, secret, guild, role_ids, uri, address, f"{url.scheme}://{address}", secure)


@dataclass
class Session:
    access: dict
    expires_at: float
    refresh_at: float
    identity: dict | None = None
    token: str | None = None
    lock: LockType = field(default_factory=Lock, repr=False)


class Auth:
    def __init__(self, demo, env, fetcher=fetch_discord):
        self.demo = demo
        self.config = None if demo else Config.from_env(env)
        self.fetcher = fetcher
        self.sessions = {}
        self.lock = Lock()

    @staticmethod
    def demo_access(roles=None):
        return {"id": "demo", "name": "Acesso de demonstração", "roles": roles or ["staff"], "demo": True}

    def cookie(self, response, name, value, seconds):
        response.set_cookie(
            name, value, max_age=seconds, httponly=True, samesite="Lax",
            secure=bool(self.config and self.config.secure),
        )

    def save(self, request, response, access, seconds, identity=None, token=None):
        key = token_hex(32)
        now = monotonic()
        with self.lock:
            self.sessions.pop(request.cookies.get(SESSION_COOKIE), None)
            self.sessions = {key: session for key, session in self.sessions.items() if session.expires_at > now}
            self.sessions[key] = Session(access, now + seconds, now + REFRESH_SECONDS, identity, token)
        self.cookie(response, SESSION_COOKIE, key, seconds)

    def membership(self, token, user):
        status, member = self.fetcher(f"/users/@me/guilds/{self.config.guild}/member", token=token)
        if status in {401, 403, 404}:
            raise RequestError(403, "A conta precisa ser membro do servidor Bonfire.")
        if status != 200 or not isinstance(member, dict) or not isinstance(member.get("roles"), list):
            raise RequestError(503, "Não foi possível consultar os cargos no Discord.")
        selected = [role for role in TEAM_ROLES if self.config.role_ids[role] in member["roles"]]
        return {"id": user["id"], "name": member.get("nick") or user["name"], "roles": selected or ["player"]}

    def get_access(self, request):
        key = request.cookies.get(SESSION_COOKIE)
        with self.lock:
            session = self.sessions.get(key)
            if not session or session.expires_at <= monotonic():
                self.sessions.pop(key, None)
                return self.demo_access() if self.demo else None
        if self.demo:
            return session.access
        with session.lock:
            if session.refresh_at <= monotonic():
                try:
                    session.access = self.membership(session.token, session.identity)
                except RequestError as error:
                    if error.status != 403:
                        raise
                    with self.lock:
                        self.sessions.pop(key, None)
                    return None
                session.refresh_at = monotonic() + REFRESH_SECONDS
            return session.access

    def login(self, request):
        if not self.config:
            raise RequestError(503, "Configure a integração com o Discord para entrar.")
        if request.host != self.config.host:
            return redirect(self.config.origin + LOGIN_PATH, 303)
        state = token_hex(32)
        params = urlencode({
            "client_id": self.config.client_id,
            "redirect_uri": self.config.redirect_uri,
            "response_type": "code",
            "scope": SCOPES,
            "state": state,
        })
        response = redirect("https://discord.com/oauth2/authorize?" + params, 303)
        self.cookie(response, STATE_COOKIE, state, 600)
        return response

    def callback(self, request):
        state, code = request.args.get("state"), request.args.get("code")
        if not self.config or not code or not state or state != request.cookies.get(STATE_COOKIE):
            response = redirect("/?login=cancelado", 303)
        else:
            try:
                status, exchange = self.fetcher("/oauth2/token", data={
                    "client_id": self.config.client_id, "client_secret": self.config.secret,
                    "code": code, "grant_type": "authorization_code", "redirect_uri": self.config.redirect_uri,
                })
                if status != 200 or not isinstance(exchange, dict):
                    raise RequestError(502, "O Discord recusou a autorização.")
                token, expires = exchange.get("access_token"), exchange.get("expires_in")
                if not isinstance(token, str) or type(expires) is not int or expires < 1:
                    raise RequestError(502, "Autorização inválida.")
                status, user = self.fetcher("/users/@me", token=token)
                if status != 200 or not isinstance(user, dict) or not discord_id(user.get("id")) or not isinstance(user.get("username"), str):
                    raise RequestError(502, "Não foi possível identificar a conta no Discord.")
                identity = {"id": user["id"], "name": user.get("global_name") or user["username"]}
                access = self.membership(token, identity)
                response = redirect("/", 303)
                self.save(request, response, access, min(expires, SESSION_SECONDS), identity, token)
            except RequestError as error:
                destination = "/?login=sem-acesso" if error.status == 403 else "/?login=falhou"
                response = redirect(destination, 303)
        self.cookie(response, STATE_COOKIE, "", 0)
        return response

    def validate_demo_roles(self, selected):
        if not isinstance(selected, list) or not selected or any(not isinstance(role, str) or role not in ROLES for role in selected):
            raise RequestError(400, "Selecione os cargos ou o perfil de jogador.")
        if "player" in selected and len(selected) != 1:
            raise RequestError(400, "Selecione os cargos ou o perfil de jogador.")
        return self.demo_access(list(dict.fromkeys(selected)))

    def logout(self, request, response):
        with self.lock:
            self.sessions.pop(request.cookies.get(SESSION_COOKIE), None)
        self.cookie(response, SESSION_COOKIE, "", 0)
