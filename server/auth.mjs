import { randomBytes } from 'node:crypto';
import { roles, teamRoles } from '../workflows.mjs';
import { RequestError } from './store.mjs';

const API = 'https://discord.com/api/v10';
const scopes = 'identify guilds.members.read';
const sessionSeconds = 8 * 60 * 60;
const refreshAfter = 30_000;
const sessionCookie = 'bonfire_session';
const stateCookie = 'bonfire_oauth_state';
export const discordId = (value) => typeof value === 'string' && /^\d{17,20}$/.test(value);

function readConfig(env) {
  const { DISCORD_CLIENT_ID: clientId, DISCORD_CLIENT_SECRET: secret, DISCORD_GUILD_ID: guild, DISCORD_REDIRECT_URI: uri } = env;
  const roleIds = Object.fromEntries(teamRoles.map((role) => [role, env['DISCORD_ROLE_' + role.toUpperCase()]]));
  const ids = Object.values(roleIds);
  if (!secret || ![clientId, guild, ...ids].every(discordId) || new Set(ids).size !== ids.length || ids.includes(guild)) return null;
  let redirect;
  try { redirect = new URL(uri); } catch { return null; }
  const localHttp = redirect.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(redirect.hostname);
  if ((!localHttp && redirect.protocol !== 'https:') || redirect.pathname !== '/api/auth/discord/callback'
    || redirect.search || redirect.hash || redirect.username || redirect.password) return null;
  return { clientId, secret, guild, roleIds, redirect };
}

function readCookie(request, key) {
  const match = (request.headers.cookie ?? '').split(';').map((part) => part.trim()).find((part) => part.startsWith(key + '='));
  return match?.slice(key.length + 1);
}

export function createAuth({ demo, env = process.env, fetchDiscord = fetch }) {
  const config = demo ? null : readConfig(env);
  const sessions = new Map();
  const demoAccess = (selected = ['staff']) => ({ id: 'demo', name: 'Acesso de demonstração', roles: selected, demo: true });

  function cookie(name, value, seconds) {
    return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${config?.redirect.protocol === 'https:' ? '; Secure' : ''}`;
  }

  function redirect(response, location, cookies = []) {
    response.writeHead(303, { Location: location, 'Set-Cookie': cookies, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    response.end();
  }

  function newSession(access, seconds, identity, token) {
    for (const [key, value] of sessions) if (value.expiresAt <= Date.now()) sessions.delete(key);
    const key = randomBytes(32).toString('hex');
    sessions.set(key, { access, identity, token, expiresAt: Date.now() + seconds * 1000, refreshAt: Date.now() + refreshAfter });
    return cookie(sessionCookie, key, seconds);
  }

  async function discord(path, options) {
    try {
      return await fetchDiscord(API + path, { ...options, signal: AbortSignal.timeout(8000), redirect: 'error' });
    } catch {
      throw new RequestError(503, 'O Discord está indisponível. Tente novamente.');
    }
  }

  async function membership(token, user) {
    const result = await discord(`/users/@me/guilds/${config.guild}/member`, {
      headers: { Authorization: 'Bearer ' + token },
    });
    if ([401, 403, 404].includes(result.status)) throw new RequestError(403, 'A conta precisa ser membro do servidor Bonfire.');
    if (!result.ok) throw new RequestError(503, 'Não foi possível consultar os cargos no Discord.');
    const member = await result.json();
    if (!Array.isArray(member.roles)) throw new RequestError(503, 'O Discord não retornou os cargos do membro.');
    const selected = teamRoles.filter((role) => member.roles.includes(config.roleIds[role]));
    return { id: user.id, name: member.nick || user.name, roles: selected.length ? selected : ['player'] };
  }

  async function getAccess(request) {
    const key = readCookie(request, sessionCookie);
    const session = sessions.get(key);
    if (!session || session.expiresAt <= Date.now()) {
      sessions.delete(key);
      return demo ? demoAccess() : null;
    }
    if (demo || session.refreshAt > Date.now()) return session.access;
    session.refreshing ??= membership(session.token, session.identity).then((access) => {
      session.access = access;
      session.refreshAt = Date.now() + refreshAfter;
      return access;
    }).catch((error) => {
      if (error.status === 403) {
        sessions.delete(key);
        return null;
      }
      throw error;
    }).finally(() => { delete session.refreshing; });
    return session.refreshing;
  }

  function login(request, response) {
    if (!config) throw new RequestError(503, 'Configure a integração com o Discord para entrar.');
    if (request.headers.host !== config.redirect.host) {
      return redirect(response, config.redirect.origin + '/api/auth/discord/login');
    }
    const state = randomBytes(32).toString('hex');
    const url = new URL('https://discord.com/oauth2/authorize');
    url.search = new URLSearchParams({
      client_id: config.clientId, redirect_uri: config.redirect.href, response_type: 'code', scope: scopes, state,
    });
    redirect(response, url.href, [cookie(stateCookie, state, 600)]);
  }

  async function callback(request, response, params) {
    const clearState = cookie(stateCookie, '', 0);
    const state = params.get('state');
    const code = params.get('code');
    if (!config || !code || !state || state !== readCookie(request, stateCookie)) {
      return redirect(response, '/?login=cancelado', [clearState]);
    }
    try {
      const exchange = await discord('/oauth2/token', {
        method: 'POST',
        body: new URLSearchParams({
          client_id: config.clientId, client_secret: config.secret, code, grant_type: 'authorization_code',
          redirect_uri: config.redirect.href,
        }),
      });
      if (!exchange.ok) throw new RequestError(502, 'O Discord recusou a autorização.');
      const { access_token: token, expires_in: expiresIn } = await exchange.json();
      if (typeof token !== 'string' || !Number.isFinite(expiresIn) || expiresIn < 1) throw new RequestError(502, 'Autorização inválida.');
      const userResponse = await discord('/users/@me', { headers: { Authorization: 'Bearer ' + token } });
      if (!userResponse.ok) throw new RequestError(502, 'Não foi possível identificar a conta no Discord.');
      const user = await userResponse.json();
      if (!discordId(user.id) || typeof user.username !== 'string') throw new RequestError(502, 'Conta inválida.');
      const identity = { id: user.id, name: user.global_name || user.username };
      const access = await membership(token, identity);
      const seconds = Math.floor(Math.min(sessionSeconds, expiresIn));
      sessions.delete(readCookie(request, sessionCookie));
      redirect(response, '/', [newSession(access, seconds, identity, token), clearState]);
    } catch (error) {
      redirect(response, error.status === 403 ? '/?login=sem-acesso' : '/?login=falhou', [clearState]);
    }
  }

  return {
    configured: Boolean(config),
    publicHost: config?.redirect.host,
    publicOrigin: config?.redirect.origin,
    getAccess,
    login,
    callback,
    setDemo(request, response, selected) {
      if (!demo) throw new RequestError(404, 'Rota não encontrada.');
      if (!Array.isArray(selected) || !selected.length || selected.some((role) => typeof role !== 'string' || !Object.hasOwn(roles, role))
        || (selected.includes('player') && selected.length !== 1)) throw new RequestError(400, 'Selecione os cargos ou o perfil de jogador.');
      sessions.delete(readCookie(request, sessionCookie));
      const access = demoAccess([...new Set(selected)]);
      response.setHeader('Set-Cookie', newSession(access, sessionSeconds));
      return access;
    },
    logout(request, response) {
      sessions.delete(readCookie(request, sessionCookie));
      response.setHeader('Set-Cookie', cookie(sessionCookie, '', 0));
    },
  };
}
