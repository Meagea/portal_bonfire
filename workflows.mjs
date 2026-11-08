export const queues = {
  ficha: {
    label: 'Correções de ficha',
    singular: 'Correção de ficha',
    role: 'staff',
    prefix: 'FIC',
    description: 'Revise a ficha e registre a correção aplicada.',
    done: 'Corrigida',
    characterRequired: true,
    finish: 'Registrar correção',
    outcomePrompt: 'Correção aplicada e referência da ficha atualizada',
  },
  ticket: {
    label: 'Tickets de suporte',
    singular: 'Ticket de suporte',
    role: 'staff',
    prefix: 'TKT',
    description: 'Acompanhe dúvidas, problemas e solicitações dos jogadores.',
    done: 'Resolvido',
    finish: 'Resolver ticket',
    outcomePrompt: 'Como o ticket foi resolvido?',
  },
  historia: {
    label: 'Histórias de personagens',
    singular: 'História de personagem',
    role: 'lore',
    prefix: 'LOR',
    description: 'Revise histórias e registre o parecer do Loremaster.',
    initialStatus: 'reviewing',
    characterRequired: true,
    finish: 'Aprovar história',
    outcomePrompt: 'Parecer do Loremaster',
  },
  desenvolvimento: {
    label: 'Bugs e melhorias',
    singular: 'Solicitação técnica',
    role: 'dev',
    prefix: 'DEV',
    description: 'Acompanhe bugs e melhorias nas ferramentas e sistemas do Bonfire.',
    done: 'Concluída',
    finish: 'Concluir solicitação',
    outcomePrompt: 'Qual foi a solução técnica ou melhoria entregue?',
  },
  regras: {
    label: 'Dúvidas e pareceres',
    singular: 'Solicitação sobre regras',
    role: 'rules',
    prefix: 'REG',
    description: 'Analise dúvidas, interpretações e propostas de ajuste nas regras.',
    done: 'Concluída',
    finish: 'Registrar parecer',
    outcomePrompt: 'Qual é o parecer sobre a regra?',
  },
  midia: {
    label: 'Pedidos de mídia',
    singular: 'Solicitação de mídia',
    role: 'media',
    prefix: 'MID',
    description: 'Acompanhe pedidos de artes, materiais e divulgação do Bonfire.',
    done: 'Concluída',
    finish: 'Registrar entrega',
    outcomePrompt: 'Qual foi o material entregue ou o encaminhamento?',
  },
};

export const roles = {
  staff: { label: 'Staff', name: 'Equipe Staff', prefix: 'st' },
  lore: { label: 'Loremaster', name: 'Loremaster', prefix: 'lo' },
  dev: { label: 'Devmaster', name: 'Devmaster', prefix: 'de' },
  rules: { label: 'Rulemaster', name: 'Rulemaster', prefix: 'ru' },
  media: { label: 'Mediamaster', name: 'Mediamaster', prefix: 'me' },
  player: { label: 'Jogador', name: 'Lia Vale' },
};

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

export const actionStatus = {
  start: 'reviewing',
  return: 'waiting',
  finish: 'done',
  reject: 'rejected',
  resubmit: 'reviewing',
  reopen: 'reviewing',
};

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
