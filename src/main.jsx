import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDown, ArrowUpRight, BookOpen, ChevronDown, ChevronRight, CircleHelp,
  Clock3, FileText, Flame, Inbox, LayoutGrid, LogIn, Plus, Search, Settings2, Ticket, UserRound,
} from 'lucide-react';
import { canViewQueue, isClosed, legacyRequestCode, queues, requestCode, roles, statusLabel, storyStatusLabels } from '../workflows.mjs';
import { CreateDialog, DemoDialog, DetailDialog } from './dialogs.jsx';
import bonfireLogo from './brand/icon.png';
import staffEmblem from './emblems/Staff.png';
import loremasterEmblem from './emblems/Loremaster.png';
import devmasterEmblem from './emblems/Devmaster.png';
import rulemasterEmblem from './emblems/Rulemaster.png';
import mediamasterEmblem from './emblems/Mediamaster.png';
import './styles.css';

const icons = { ficha: FileText, ticket: Ticket, historia: BookOpen, waiting: Clock3 };
const emblems = { desenvolvimento: devmasterEmblem, regras: rulemasterEmblem, midia: mediamasterEmblem };
const roleEmblems = { staff: staffEmblem, lore: loremasterEmblem, dev: devmasterEmblem, rules: rulemasterEmblem, media: mediamasterEmblem };
const queueLabels = { ficha: 'Fichas', ticket: 'Tickets', historia: 'Histórias', desenvolvimento: 'Demandas técnicas', regras: 'Demandas de regras', midia: 'Demandas de mídia' };
const queueClass = {
  ficha: 'amber', ticket: 'blue', historia: 'violet', waiting: 'teal',
  desenvolvimento: 'amber', regras: 'teal', midia: 'violet',
};
const filters = { all: 'Todas', open: 'Em aberto', waiting: 'Aguardando jogador', closed: 'Concluídas' };
const storyFilters = { all: filters.all, open: filters.open, ...storyStatusLabels };
const shortDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });

function normalized(value) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

async function request(role, path = '', method = 'GET', data, signal) {
  return api('/api/solicitacoes' + path, { role, method, data, signal });
}

async function api(path, { role, method = 'GET', data, signal } = {}) {
  const response = await fetch(path, {
    method, signal,
    headers: { ...(role && { 'X-Bonfire-Role': role }), ...(data && { 'Content-Type': 'application/json' }) },
    body: data && JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

function Status({ item }) {
  return <span className={'status status-' + item.status}><span />{statusLabel(item)}</span>;
}

function QueueIcon({ type, size }) {
  if (emblems[type]) return <img className="queue-emblem" src={emblems[type]} alt="" width={size + 4} height={size + 4} />;
  const Icon = icons[type];
  return <Icon size={size} strokeWidth={1.8} />;
}

function Sidebar({ user, role, switchRole, visibleTypes, page, navigate, counts }) {
  const multiple = user.roles.length > 1;
  return (
    <aside className="sidebar">
      <button className="brand" onClick={() => navigate('overview')} aria-label="Bonfire Tales, visão geral">
        <img className="brand-mark" src={bonfireLogo} alt="" width="38" height="44" />
        <span><strong>Bonfire Tales</strong><small>CENTRAL DE ATENDIMENTO</small></span>
      </button>
      <nav aria-label="Navegação principal">
        <p className="nav-label">CENTRAL</p>
        <button className={'nav-item ' + (page === 'overview' ? 'selected' : '')} aria-current={page === 'overview' ? 'page' : undefined} onClick={() => navigate('overview')}>
          <LayoutGrid size={18} /><span>{role === 'player' ? 'Minhas solicitações' : 'Visão geral'}</span>
        </button>
        {role !== 'player' && <>
          <p className="nav-label second-label">{multiple ? 'ÁREAS DE TRABALHO' : 'ÁREA DE TRABALHO'}</p>
          <ul className="work-groups" aria-label="Áreas de trabalho">
            {user.roles.map((key) => {
              const active = key === role;
              const emblem = <img className="queue-emblem" src={roleEmblems[key]} alt="" width="22" height="22" />;
              return (
                <li key={key}>
                  {multiple ? (
                    <button className={'work-group ' + (active ? 'active' : '')} aria-expanded={active} onClick={() => switchRole(key)}>
                      {emblem}<span>{roles[key].label}</span>{active ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                  ) : <div className="work-group active">{emblem}<span>{roles[key].label}</span></div>}
                  {active && (
                    <ul className="work-subgroups" aria-label={'Filas de ' + roles[key].label}>
                      {visibleTypes.map((type) => (
                        <li key={type}>
                          <button className={'nav-item ' + (page === type ? 'selected' : '')} aria-current={page === type ? 'page' : undefined} onClick={() => navigate(type)}>
                            <span>{queues[type].label}</span>{counts[type] > 0 && <small>{counts[type]}</small>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </>}
      </nav>
      {user.demo && (
        <div className="sidebar-footer">
          <span className="footer-icon"><CircleHelp size={16} /></span>
          <div><strong>Ambiente local</strong><small>Simulação de cargos</small></div>
        </div>
      )}
    </aside>
  );
}

function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 240 190" fill="none" aria-hidden="true">
      <circle cx="142" cy="93" r="73" stroke="currentColor" strokeDasharray="1 6" />
      <path d="m142 24 59 34v70l-59 34-59-34V58zm0 0 34 54 25-20m-118 0 25 20 34-54m-34 54 68 0-34 62zm-25 50 25-50m93 50-25-50m-93 50 59 12 59-12m-59 12v22" stroke="currentColor" />
      <path d="M142 8v8m0 154v8M57 93h8m154 0h8" stroke="currentColor" />
      <circle cx="72" cy="38" r="2" fill="currentColor" /><circle cx="206" cy="40" r="1.5" fill="currentColor" />
    </svg>
  );
}

function Hero({ page, role, openCreate }) {
  const queue = queues[page];
  const headline = queue?.label ?? (role === 'player' ? 'Minhas solicitações' : roles[role].label);
  const description = queue?.description ?? (role === 'player'
    ? 'Envie pedidos e acompanhe as devolutivas da equipe Bonfire.'
    : 'Acompanhe as solicitações e pendências da sua área.');
  return (
    <section className="hero">
      <HeroArt />
      <div className="hero-content">
        <div className="eyebrow hero-tag"><span /> BONFIRE TALES</div>
        <h1>{headline}</h1>
        <p>{description}</p>
      </div>
      <button className="button primary hero-action" onClick={openCreate}><Plus size={18} /> Nova solicitação</button>
    </section>
  );
}

function MetricCards({ counts, waiting, visibleTypes, navigate }) {
  const cards = [
    ...visibleTypes.map((key) => [
      key, queueLabels[key] + ' em aberto', roles[queues[key].role].label, counts[key],
    ]),
    ['waiting', visibleTypes.includes('historia') ? storyStatusLabels.waiting : filters.waiting, 'Com devolutiva da equipe', waiting],
  ];
  return (
    <section className="metrics" aria-label="Resumo das solicitações">
      {cards.map(([key, label, subtitle, total]) => (
          <button className="metric" key={key} onClick={() => key === 'waiting' ? navigate('overview', 'waiting') : navigate(key, 'open')}>
            <span className={'metric-icon ' + queueClass[key]}><QueueIcon type={key} size={19} /></span>
            <ArrowUpRight className="metric-arrow" size={15} />
            <span className="metric-total">{total}</span>
            <span className="metric-name">{label}</span>
            <span className="metric-caption">{subtitle}</span>
          </button>
      ))}
    </section>
  );
}

function RequestsTable({ items, loading, open }) {
  if (!items.length) return (
    <div className="empty" role="status">
      <Inbox size={27} />
      <strong>{loading ? 'Carregando solicitações…' : 'Nenhuma solicitação encontrada'}</strong>
      {!loading && <span>Altere os filtros ou registre uma nova solicitação.</span>}
    </div>
  );
  return (
    <div className="table-scroll" tabIndex={0} aria-label="Tabela de solicitações">
      <table>
        <thead><tr>
          <th scope="col">Referência</th><th scope="col">Solicitação</th><th scope="col">Fila</th><th scope="col">Status</th>
          <th scope="col">Responsável</th><th scope="col"><span className="date-head">Atualização <ArrowDown size={12} /></span></th>
          <th scope="col"><span className="sr-only">Detalhes</span></th>
        </tr></thead>
        <tbody>
          {items.map((item) => (
              <tr key={item.id} onClick={() => open(item.id)}>
                <td className="reference-cell">
                  <button className="request-reference" onClick={(event) => { event.stopPropagation(); open(item.id); }}>{requestCode(item)}</button>
                </td>
                <td className="request-title-cell">
                  <div className="request-cell">
                    <span className={'request-icon ' + queueClass[item.type]}><QueueIcon type={item.type} size={16} /></span>
                    <div>
                      <button className="row-link" onClick={(event) => { event.stopPropagation(); open(item.id); }}>{item.title}</button>
                      <small>{item.character || item.player}</small>
                    </div>
                  </div>
                </td>
                <td><span className="queue-tag">{queueLabels[item.type] ?? queues[item.type].label}</span></td>
                <td><Status item={item} /></td>
                <td>{item.assignee ?? <span className="muted">Sem responsável</span>}</td>
                <td className="table-date">{shortDate.format(new Date(item.updatedAt))}</td>
                <td className="table-arrow"><ChevronRight size={16} /></td>
              </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Workspace({ user, role, switchRole, accountControl }) {
  const [page, setPage] = useState('overview');
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [ownership, setOwnership] = useState('all');
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [loadKey, setLoadKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    request(role, '', 'GET', undefined, abort.signal).then((data) => {
      if (!abort.signal.aborted) setItems(data);
    }).catch((error) => {
      if (!abort.signal.aborted) setListError(error.message);
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, [role, loadKey]);

  useEffect(() => {
    if (!selectedId) return;
    const abort = new AbortController();
    request(role, '/' + selectedId, 'GET', undefined, abort.signal).then((data) => {
      if (!abort.signal.aborted) setSelected(data);
    }).catch((error) => {
      if (!abort.signal.aborted) setDetailError(error.message);
    });
    return () => abort.abort();
  }, [role, selectedId]);

  function navigate(nextPage, nextFilter = 'all') {
    setPage(nextPage);
    setFilter(nextFilter);
    setOwnership('all');
    setSearch('');
  }

  function closeDetail() {
    setSelectedId(null);
    setSelected(null);
    setDetailError('');
  }

  function open(id) {
    closeDetail();
    setSelectedId(id);
  }

  function merge(item) {
    const { activity, ...summary } = item;
    setItems((current) => [summary, ...current.filter((existing) => existing.id !== summary.id)]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id));
    setSelected(item);
  }

  const counts = Object.fromEntries(Object.keys(queues).map((key) => [
    key, items.filter((item) => item.type === key && !isClosed(item.status)).length,
  ]));
  const waiting = items.filter((item) => item.status === 'waiting').length;
  const query = normalized(search.trim());
  const filtered = items.filter((item) => {
    if (page !== 'overview' && item.type !== page) return false;
    if (filter === 'open' && isClosed(item.status)) return false;
    if (filter === 'closed' && !isClosed(item.status)) return false;
    if (Object.hasOwn(storyStatusLabels, filter) && item.status !== filter) return false;
    if (ownership === 'unassigned' && item.assignee) return false;
    const mine = item.assigneeId === user.id || (user.demo && !item.assigneeId && item.assignee === roles[role].name);
    if (ownership === 'mine' && !mine) return false;
    return !query || normalized([requestCode(item), legacyRequestCode(item), item.title, item.character, item.player].join(' ')).includes(query);
  });
  const queue = queues[page];
  const visibleTypes = Object.keys(queues).filter((type) => canViewQueue(type, role));

  return (
    <div className="app-shell">
      <Sidebar user={user} role={role} switchRole={switchRole} visibleTypes={visibleTypes} page={page} navigate={navigate} counts={counts} />
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs"><span>Central Bonfire</span><ChevronRight size={14} /><strong>{roles[role].label}</strong>
            {queue && <><ChevronRight size={14} /><span>{queue.label}</span></>}
          </div>
          {accountControl}
        </header>
        <main className="content">
          <Hero page={page} role={role} openCreate={() => setCreating(true)} />
          {page === 'overview' && role !== 'player' && <MetricCards counts={counts} waiting={waiting} visibleTypes={visibleTypes} navigate={navigate} />}
          <section className="requests-panel" aria-labelledby="requests-heading">
            <div className="panel-heading">
              <div>
                <h2 id="requests-heading">{page === 'overview' ? 'Solicitações' : 'Fila de trabalho'}</h2>
                <p>{queue ? 'Responsável pela fila · ' + roles[queue.role].label : 'Acompanhe o andamento das solicitações.'}</p>
              </div>
            </div>
            <div className="toolbar">
              <div className="tabs" role="group" aria-label="Filtrar por andamento">
                {Object.entries(role === 'lore' ? storyFilters : filters).map(([key, label]) => (
                  <button key={key} aria-pressed={filter === key} className={filter === key ? 'tab active' : 'tab'} onClick={() => setFilter(key)}>{label}</button>
                ))}
              </div>
              <div className="search-controls">
                <label className="search">
                  <Search size={16} /><input aria-label="Buscar solicitação" placeholder="Buscar por referência…" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                {role !== 'player' && (
                  <select aria-label="Filtrar por responsável" className="owner-filter" value={ownership} onChange={(event) => setOwnership(event.target.value)}>
                    <option value="all">Responsável</option>
                    <option value="mine">Comigo</option>
                    <option value="unassigned">Sem responsável</option>
                  </select>
                )}
              </div>
            </div>
            {listError ? (
              <div className="error list-error" role="alert">{listError} <button className="button" onClick={() => {
                setListError(''); setLoading(true); setLoadKey((value) => value + 1);
              }}>Tentar novamente</button></div>
            ) : <RequestsTable items={filtered} loading={loading} open={open} />}
            <div className="panel-footer" aria-live="polite">{loading ? 'Carregando…' : `${filtered.length} de ${items.filter((item) => !queue || item.type === page).length} solicitações`}</div>
          </section>
          <footer className="workspace-footer"><Flame size={14} /> Bonfire Tales <span>Central de Atendimento</span></footer>
        </main>
      </div>
      {creating && <CreateDialog role={role} user={user} initialType={page} onClose={() => setCreating(false)} save={async (data) => {
        const item = await request(role, '', 'POST', data);
        setCreating(false);
        if (role !== 'player') navigate(item.type);
        setSelectedId(item.id);
        merge(item);
      }} />}
      {selectedId && <DetailDialog item={selected} role={role} status={selected && <Status item={selected} />} onClose={closeDetail}
        loadingError={detailError} reload={async () => merge(await request(role, '/' + selectedId))}
        submitAction={async (id, data) => merge(await request(role, '/' + id, 'PATCH', data))} />}
    </div>
  );
}

const loginMessages = {
  cancelado: 'A autorização foi cancelada ou expirou. Tente entrar novamente.',
  'sem-acesso': 'Use uma conta que seja membro do servidor Bonfire no Discord.',
  falhou: 'Não foi possível entrar pelo Discord. Tente novamente.',
};

function App() {
  const [session, setSession] = useState(null);
  const [selectedRole, setSelectedRole] = useState(null);
  const [showDemo, setShowDemo] = useState(false);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    api('/api/session', { signal: abort.signal }).then(setSession).catch((failure) => {
      if (!abort.signal.aborted) setError(failure.message);
    });
    return () => abort.abort();
  }, []);

  const discordSession = Boolean(session?.user && !session.demo);
  useEffect(() => {
    if (!discordSession) return;
    const abort = new AbortController();
    const refresh = () => api('/api/session', { signal: abort.signal }).then(setSession).catch(() => {});
    const interval = setInterval(refresh, 60_000);
    return () => { abort.abort(); clearInterval(interval); };
  }, [discordSession]);

  const user = session?.user;
  if (!user) {
    const loginError = loginMessages[new URLSearchParams(window.location.search).get('login')];
    return (
      <main className="login-layout">
        <section className="login-card" aria-labelledby="login-title">
          <img className="brand-mark" src={bonfireLogo} alt="" width="38" height="44" />
          <div className="eyebrow">BONFIRE TALES</div>
          <h1 id="login-title">Central de Atendimento</h1>
          {error ? <p className="error" role="alert">{error}</p> : !session ? <p role="status">Carregando…</p> : (
            <>
              <p>Entre com a conta do Discord que você usa no servidor Bonfire.</p>
              {loginError && <p className="error" role="alert">{loginError}</p>}
              {session.discordConfigured
                ? <a href="/api/auth/discord/login" className="button primary"><LogIn size={16} /> Entrar com Discord</a>
                : <p className="muted">A integração com o Discord aguarda configuração.</p>}
            </>
          )}
        </section>
      </main>
    );
  }

  const role = user.roles.includes(selectedRole) ? selectedRole : user.roles[0];
  return (
    <>
      <Workspace key={user.id + ':' + role} user={user} role={role} switchRole={setSelectedRole} accountControl={user.demo ? (
        <button className="button" onClick={() => setShowDemo(true)}><Settings2 size={16} /> Simular cargos</button>
      ) : (
        <div className="profile">
          <span className="profile-icon"><UserRound size={17} /></span>
          <strong className="profile-name">{user.name}</strong>
          <button className="button" disabled={signingOut} onClick={async () => {
            setSigningOut(true);
            try { await api('/api/auth/logout', { method: 'POST' }); window.location.replace('/'); }
            catch (failure) { setError(failure.message); setSigningOut(false); }
          }}>Sair</button>
          {error && <span role="alert" className="error">{error}</span>}
        </div>
      )} />
      {showDemo && user.demo && <DemoDialog currentRoles={user.roles} onClose={() => setShowDemo(false)} save={async (selected) => {
        setSession(await api('/api/demo/access', { method: 'POST', data: { roles: selected } }));
        setShowDemo(false);
      }} />}
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
