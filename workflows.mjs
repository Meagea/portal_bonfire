import config from './workflow-config.json' with { type: 'json' };

export const { queues, roles } = config;

export function canViewQueue(type, role) {
  return role === 'player' || queues[type].role === role;
}

export const teamRoles = Object.keys(roles).filter((role) => role !== 'player');

export const statusLabels = {
  new: 'Nova',
  reviewing: 'Em análise',
  waiting: 'Aguardando jogador',
  rejected: 'Recusada',
};

export const storyStatusLabels = {
  reviewing: 'Em Análise',
  waiting: 'Revisar',
  done: 'Aprovado',
  rejected: 'Recusado',
};

export const isClosed = (status) => status === 'done' || status === 'rejected';
export function statusLabel(item) {
  if (item.type === 'historia') return storyStatusLabels[item.status];
  return item.status === 'done' ? queues[item.type].done : statusLabels[item.status];
}
const requestNumber = (item) => String(item.id).padStart(3, '0');
export const requestCode = (item) => roles[queues[item.type].role].prefix + '-' + requestNumber(item);
export const legacyRequestCode = (item) => queues[item.type].prefix + '-' + requestNumber(item);

export function availableActions(item, role) {
  if (role === 'player') {
    return item.status === 'waiting' ? ['resubmit', 'comment'] : isClosed(item.status) ? [] : ['comment'];
  }
  if (queues[item.type].role !== role) return [];
  if (isClosed(item.status)) return item.type === 'ticket' ? ['reopen'] : [];
  const actions = [item.assignee ? 'release' : 'claim', 'comment'];
  if (item.status === 'new') actions.push('start');
  if (item.status !== 'waiting') actions.push('return', 'finish');
  if (item.type === 'historia' && item.status !== 'waiting') actions.push('reject');
  return actions;
}

export const actionLabel = (action, type) => ({
  claim: 'Assumir',
  release: 'Liberar',
  start: 'Iniciar análise',
  comment: 'Comentar',
  return: queues[type].characterRequired ? 'Solicitar ajustes' : 'Pedir informações',
  finish: queues[type].finish,
  reject: 'Recusar história',
  resubmit: 'Reenviar para análise',
  reopen: 'Reabrir ticket',
})[action];
