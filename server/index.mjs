import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { createAuth } from './auth.mjs';
import { openStore, RequestError } from './store.mjs';

const root = resolve(import.meta.dirname, '..');
const dev = process.argv.includes('--dev');
const demo = process.argv.includes('--demo');
const dist = resolve(root, 'dist');
const port = Number(process.env.PORT ?? 5173);
const host = '127.0.0.1';
const dataDirectory = resolve(root, 'data');
const database = process.env.BONFIRE_DB ?? resolve(dataDirectory, demo ? 'bonfire.sqlite' : 'bonfire-discord.sqlite');
if (!dev && !existsSync(resolve(dist, 'index.html'))) {
  console.error('Execute npm run build para preparar a interface.');
  process.exit(1);
}
if (!process.env.BONFIRE_DB) mkdirSync(dataDirectory, { recursive: true });
const store = openStore(database, demo && process.env.BONFIRE_DEMO !== '0');
const auth = createAuth({ demo });

function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function readBody(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RequestError(415, 'Envie o corpo no formato JSON.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= 128000) chunks.push(chunk);
  }
  if (size > 128000) throw new RequestError(413, 'O conteúdo enviado é muito grande.');
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new RequestError(400, 'Corpo JSON inválido.');
  }
}

async function api(request, response, url) {
  const path = url.pathname;
  const method = request.method;
  const origin = request.headers.origin;
  if (method !== 'GET' && origin && origin !== 'http://' + request.headers.host && origin !== auth.publicOrigin) {
    throw new RequestError(403, 'Origem não autorizada.');
  }
  if (path === '/api/session' && method === 'GET') {
    return json(response, 200, { user: await auth.getAccess(request), demo, discordConfigured: auth.configured });
  }
  if (path === '/api/demo/access' && method === 'POST') {
    if (!demo) throw new RequestError(404, 'Rota não encontrada.');
    const body = await readBody(request);
    return json(response, 200, { user: auth.setDemo(request, response, body.roles), demo, discordConfigured: false });
  }
  if (path === '/api/auth/discord/login' && method === 'GET' && !demo) return auth.login(request, response);
  if (path === '/api/auth/discord/callback' && method === 'GET' && !demo) return auth.callback(request, response, url.searchParams);
  if (path === '/api/auth/logout' && method === 'POST' && !demo) {
    auth.logout(request, response);
    return json(response, 200, { ok: true });
  }
  const user = await auth.getAccess(request);
  if (!user) throw new RequestError(401, 'Entre com sua conta do Discord para continuar.');
  const role = request.headers['x-bonfire-role'];
  if (!user.roles.includes(role)) throw new RequestError(403, 'Seu acesso a esta área mudou. Recarregue a página.');
  const access = { role, user };
  if (path === '/api/solicitacoes') {
    if (method === 'GET') return json(response, 200, store.list(access));
    if (method === 'POST') return json(response, 201, store.create(await readBody(request), access));
  }
  const match = /^\/api\/solicitacoes\/(\d+)$/.exec(path);
  if (match) {
    const id = Number(match[1]);
    if (method === 'GET') return json(response, 200, store.read(id, access));
    if (method === 'PATCH') return json(response, 200, store.act(id, await readBody(request), access));
  }
  throw new RequestError(404, 'Rota não encontrada.');
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ttf': 'font/ttf',
};
let vite;
const server = createServer(async (request, response) => {
  try {
    const localPort = server.address().port;
    const acceptedHosts = [`127.0.0.1:${localPort}`, `localhost:${localPort}`, auth.publicHost];
    if (!request.headers.host || !acceptedHosts.includes(request.headers.host)) throw new RequestError(403, 'Endereço não autorizado.');
    const url = new URL(request.url, 'http://127.0.0.1');
    const path = url.pathname;
    if (path.startsWith('/api/')) return await api(request, response, url);
    if (vite) {
      return vite.middlewares(request, response, () => json(response, 404, { error: 'Página não encontrada.' }));
    }
    const file = resolve(dist, '.' + (path === '/' ? '/index.html' : path));
    if (!['GET', 'HEAD'].includes(request.method) || !file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) {
      return json(response, 404, { error: 'Página não encontrada.' });
    }
    response.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' });
    if (request.method === 'HEAD') return response.end();
    createReadStream(file).pipe(response);
  } catch (error) {
    if (!(error instanceof RequestError)) console.error(error);
    json(response, error.status ?? 500, { error: error.status ? error.message : 'Erro ao processar a solicitação.' });
  }
});

if (dev) {
  const { createServer: createViteServer } = await import('vite');
  vite = await createViteServer({
    root,
    esbuild: { jsx: 'automatic' },
    server: {
      middlewareMode: true,
      hmr: { server },
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**', '**/server/**'] },
    },
  });
}
server.listen(port, host, () => console.log(`Central Bonfire · http://${host}:${server.address().port}`));
