import { DatabaseSync } from 'node:sqlite';
import { actionLabel, actionStatus, availableActions, canViewQueue, queues, roles } from '../workflows.mjs';
import { samples } from './demo.mjs';

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function field(value, max, label, required = false) {
  if (value != null && typeof value !== 'string') throw new RequestError(400, `Campo inválido: ${label}.`);
  const result = (value ?? '').trim();
  if (required && !result) throw new RequestError(400, `Preencha o campo ${label}.`);
  if (result.length > max) throw new RequestError(400, `${label} aceita até ${max} caracteres.`);
  return result;
}

function referenceLink(value) {
  const link = field(value, 2000, 'link');
  if (link) {
    let url;
    try { url = new URL(link); } catch { throw new RequestError(400, 'Informe um link completo.'); }
    if (!['https:', 'http:'].includes(url.protocol)) {
      throw new RequestError(400, 'O link deve começar com https:// ou http://.');
    }
  }
  return link;
}

export function openStore(path, demo = true) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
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
  `);
  transaction(() => {
    const columns = db.prepare('PRAGMA table_info(requests)').all().map(({ name }) => name);
    if (!columns.includes('playerId')) db.exec('ALTER TABLE requests ADD COLUMN playerId TEXT');
    if (!columns.includes('assigneeId')) db.exec('ALTER TABLE requests ADD COLUMN assigneeId TEXT');
    db.prepare("UPDATE requests SET status = ? WHERE type = 'historia' AND status = 'new'").run(queues.historia.initialStatus);
  });

  const insertRequest = db.prepare(`
    INSERT INTO requests (type, title, character, player, description, link, status, assignee, createdAt, updatedAt, playerId)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING *
  `);
  const insertActivity = db.prepare(`
    INSERT INTO activity (requestId, actor, action, note, at, previousDescription, previousLink)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const getRequest = db.prepare('SELECT * FROM requests WHERE id = ?');
  const getActivity = db.prepare('SELECT * FROM activity WHERE requestId = ? ORDER BY id DESC');
  const listRequests = db.prepare('SELECT * FROM requests ORDER BY updatedAt DESC, id DESC');
  const update = db.prepare(`
    UPDATE requests SET status = ?, assignee = ?, assigneeId = ?, description = ?, link = ?, revision = ?,
      updatedAt = ?, version = version + 1
    WHERE id = ?
  `);

  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function visible(item, { role, user }) {
    if (role === 'player') return item.playerId === user.id || (user.demo && !item.playerId && item.player === roles.player.name);
    return canViewQueue(item.type, role);
  }

  function record(id, actor, action, note, at, previousDescription = null, previousLink = null) {
    insertActivity.run(id, actor, action, note, at, previousDescription, previousLink);
  }

  function read(id, access) {
    const item = getRequest.get(id);
    if (!item || !visible(item, access)) throw new RequestError(404, 'Solicitação não encontrada.');
    return { ...item, activity: getActivity.all(id) };
  }

  transaction(() => {
    const marker = db.prepare("INSERT OR IGNORE INTO settings VALUES ('initialized')").run();
    if (!marker.changes || !demo) return;
    for (const [type, title, character, player, status, age, assigned, description] of samples) {
      const at = new Date(Date.now() - age * 3600000).toISOString();
      const reviewer = roles[queues[type].role].name;
      const item = insertRequest.get(type, title, character, player, description, '', status, assigned ? reviewer : null, at, at, null);
      record(item.id, player, 'create', '', at);
      if (status === 'reviewing' && assigned) record(item.id, reviewer, 'start', '', at);
      if (status === 'waiting') record(item.id, reviewer, 'return', 'Envie mais detalhes para seguirmos com a análise.', at);
      if (status === 'done') record(item.id, reviewer, 'finish', 'Solicitação conferida e concluída.', at);
    }
  });

  return {
    close: () => db.close(),
    list: (access) => listRequests.all().filter((item) => visible(item, access)),
    read,
    create(body, access) {
      const { role, user } = access;
      const type = body.type;
      if (typeof type !== 'string' || !Object.hasOwn(queues, type)) {
        throw new RequestError(400, 'Selecione um tipo de solicitação.');
      }
      if (role !== 'player' && queues[type].role !== role) {
        throw new RequestError(403, 'Este perfil não registra solicitações nesta fila.');
      }
      const title = field(body.title, 120, 'título', true);
      const character = field(body.character, 90, 'personagem', queues[type].characterRequired);
      const actor = user.demo ? roles[role].name : user.name;
      const player = role === 'player' ? actor : field(body.player, 90, 'jogador', true);
      const suppliedId = role !== 'player' && !user.demo ? field(body.playerId, 20, 'ID do Discord') : '';
      if (suppliedId && !/^\d{17,20}$/.test(suppliedId)) throw new RequestError(400, 'Informe um ID de usuário válido do Discord.');
      const playerId = role === 'player' ? user.id : suppliedId || null;
      const description = field(body.description, 16000, 'descrição', true);
      const link = referenceLink(body.link);
      return transaction(() => {
        const at = new Date().toISOString();
        const status = queues[type].initialStatus ?? 'new';
        const item = insertRequest.get(type, title, character, player, description, link, status, null, at, at, playerId);
        record(item.id, actor, 'create', '', at);
        return read(item.id, access);
      });
    },
    act(id, body, access) {
      const { role, user } = access;
      return transaction(() => {
        const item = read(id, access);
        const { action, version } = body;
        if (!availableActions(item, role).includes(action)) {
          throw new RequestError(403, 'Ação indisponível para este perfil ou status.');
        }
        if (version !== item.version) throw new RequestError(409, 'A solicitação mudou. Recarregue os dados antes de tentar novamente.');
        const noteRequired = ['return', 'finish', 'reject', 'comment', 'reopen'].includes(action);
        const note = field(body.note, 4000, actionLabel(action, item.type), noteRequired);
        const revised = action === 'resubmit';
        const description = revised ? field(body.description, 16000, 'descrição atualizada', true) : item.description;
        const link = revised ? referenceLink(body.link) : item.link;
        const status = actionStatus[action] ?? item.status;
        const actor = user.demo ? roles[role].name : user.name;
        let assignee = item.assignee;
        let assigneeId = item.assigneeId;
        if (action === 'release') {
          assignee = null;
          assigneeId = null;
        }
        if (role !== 'player' && (action === 'claim' || action in actionStatus)) {
          assignee = actor;
          assigneeId = user.id;
        }
        const at = new Date().toISOString();
        update.run(status, assignee, assigneeId, description, link, item.revision + Number(revised), at, id);
        record(id, actor, action, note, at, revised ? item.description : null, revised ? item.link : null);
        return read(id, access);
      });
    },
  };
}
