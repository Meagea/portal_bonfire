import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Check, ChevronRight, Clock3, X } from 'lucide-react';
import { actionLabel, availableActions, queues, requestCode, roles } from '../workflows.mjs';

const activityLabels = {
  create: 'Solicitação registrada',
  claim: 'Assumiu a solicitação',
  release: 'Liberou a solicitação',
  start: 'Iniciou a análise',
  return: 'Enviou devolutiva',
  comment: 'Adicionou comentário',
  finish: 'Concluiu a solicitação',
  reject: 'Recusou a história',
  resubmit: 'Enviou uma nova versão',
  reopen: 'Reabriu o ticket',
};

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function Modal({ title, label, onClose, children, wide = false, busy = false }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'modal modal-wide' : 'modal'} aria-labelledby="modal-title" onCancel={(event) => {
      event.preventDefault();
      if (!busy) onClose();
    }}>
      <div className="modal-heading">
        <div><div className="eyebrow">{label}</div><h2 id="modal-title">{title}</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Fechar" disabled={busy}><X size={20} /></button>
      </div>
      {children}
    </dialog>
  );
}

export function DemoDialog({ currentRoles, save, onClose }) {
  const [selected, setSelected] = useState(currentRoles);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function toggle(role) {
    setSelected((current) => {
      if (current.includes(role)) return current.filter((key) => key !== role);
      if (role === 'player') return ['player'];
      return [...current.filter((key) => key !== 'player'), role];
    });
  }

  return (
    <Modal title="Simular cargos" label="AMBIENTE DE DEMONSTRAÇÃO" onClose={onClose} busy={busy}>
      <form className="modal-body form" onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError('');
        try { await save(selected); }
        catch (failure) { setError(failure.message); }
        finally { setBusy(false); }
      }}>
        <fieldset className="demo-options" disabled={busy}>
          <legend>Escolha os cargos da conta de teste</legend>
          <p className="muted">Selecione dois ou mais para testar a troca de área na barra lateral.</p>
          {Object.entries(roles).map(([key, value]) => (
            <label key={key}><input type="checkbox" checked={selected.includes(key)} onChange={() => toggle(key)} /> {value.label}</label>
          ))}
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="button primary" disabled={busy || !selected.length}>Aplicar cargos</button>
        </div>
      </form>
    </Modal>
  );
}

export function CreateDialog({ role, user, initialType, save, onClose }) {
  const types = Object.keys(queues).filter((type) => role === 'player' || queues[type].role === role);
  const [type, setType] = useState(types.includes(initialType) ? initialType : types[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { await save(Object.fromEntries(new FormData(event.currentTarget))); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return (
    <Modal title="Nova solicitação" label="CENTRAL BONFIRE" onClose={onClose} busy={busy}>
      <form className="modal-body form" onSubmit={submit}>
        <label>Tipo de solicitação
          <select name="type" value={type} onChange={(event) => setType(event.target.value)}>
            {types.map((key) => <option key={key} value={key}>{queues[key].singular}</option>)}
          </select>
        </label>
        <label>Título<input name="title" maxLength={120} required placeholder="Resuma a solicitação" /></label>
        <div className="form-row">
          <label>Jogador<input name="player" maxLength={90} required defaultValue={role === 'player' ? (user.demo ? roles.player.name : user.name) : ''} readOnly={role === 'player'} /></label>
          <label>Personagem {!queues[type].characterRequired && <span className="muted">(opcional)</span>}
            <input name="character" maxLength={90} required={queues[type].characterRequired} />
          </label>
        </div>
        {role !== 'player' && !user.demo && (
          <label>ID do Discord do jogador <span className="muted">(opcional)</span>
            <input name="playerId" inputMode="numeric" pattern="[0-9]{17,20}" maxLength={20} />
            <small className="muted">Preencha para que o jogador também possa acompanhar a solicitação.</small>
          </label>
        )}
        <label>{type === 'historia' ? 'História ou resumo' : 'Descrição'}
          <textarea name="description" rows={5} maxLength={16000} required placeholder="Inclua o contexto para a equipe analisar." />
        </label>
        <label>Link de referência <span className="muted">(opcional)</span>
          <input name="link" type="url" maxLength={2000} placeholder="https://" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="button primary" disabled={busy}>{busy ? 'Registrando…' : 'Registrar solicitação'}</button>
        </div>
      </form>
    </Modal>
  );
}

function Activity({ item }) {
  return (
    <section className="activity-section">
      <h3><Clock3 size={16} /> Histórico</h3>
      <ol className="timeline">
        {item.activity.map((event) => (
          <li key={event.id}>
            <strong>{activityLabels[event.action]}</strong>
            <small>{event.actor} · {dateFormat.format(new Date(event.at))}</small>
            {event.note && <p>{event.note}</p>}
            {event.previousDescription !== null && (
              <details><summary>Ver versão anterior</summary>
                <p>{event.previousDescription}</p>
                {event.previousLink && <Reference href={event.previousLink} />}
              </details>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Reference({ href }) {
  return <a className="reference" href={href} target="_blank" rel="noreferrer">Abrir referência <ArrowUpRight size={14} /></a>;
}

export function DetailDialog({ item, role, status, submitAction, reload, onClose, loadingError }) {
  const [action, setAction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const actions = item ? availableActions(item, role) : [];
  const queue = queues[item?.type];
  const immediate = ['claim', 'release', 'start'];
  const actionPrompts = {
    comment: 'Comentário',
    return: queue?.characterRequired ? 'O que precisa ser ajustado?' : 'Quais informações o jogador deve enviar?',
    finish: queue?.outcomePrompt,
    reject: 'Motivo da recusa',
    reopen: 'Motivo da reabertura',
    resubmit: 'Resumo dos ajustes (opcional)',
  };

  async function execute(nextAction, fields = {}) {
    setBusy(true);
    setError('');
    try {
      await submitAction(item.id, { ...fields, action: nextAction, version: item.version });
      setAction('');
    } catch (failure) {
      setError(failure.message);
      setStale(failure.status === 409 || failure.status === 403);
    } finally { setBusy(false); }
  }

  return (
    <Modal title={item?.title ?? 'Solicitação'} label={item ? requestCode(item) + ' / ' + queues[item.type].singular : 'CENTRAL BONFIRE'} onClose={onClose} busy={busy} wide>
      {!item && <div className="modal-body">{loadingError ? <p className="error" role="alert">{loadingError}</p> : <p role="status">Carregando solicitação…</p>}</div>}
      {item && (
        <div className="modal-body detail-body">
          <div className="detail-meta">{status}<span>Versão {item.revision}</span><span>{item.assignee ?? 'Sem responsável'}</span></div>
          <dl className="facts">
            <div><dt>Jogador</dt><dd>{item.player}</dd></div>
            {item.character && <div><dt>Personagem</dt><dd>{item.character}</dd></div>}
            <div><dt>Aberta em</dt><dd>{dateFormat.format(new Date(item.createdAt))}</dd></div>
          </dl>
          <section className="description">
            <h3>{item.type === 'historia' ? 'História submetida' : 'Descrição'}</h3>
            <p>{item.description}</p>
            {item.link && <Reference href={item.link} />}
          </section>
          {item.type === 'historia' && role === 'lore' && (
            <p className="lore-hint"><BookOpen size={16} /> Confira a versão submetida e registre no parecer qualquer condição para a aprovação.</p>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          {stale && <button className="button" disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              await reload();
              setStale(false);
              setError('');
              setAction('');
            } catch (failure) { setError(failure.message); }
            finally { setBusy(false); }
          }}>Recarregar solicitação</button>}
          {!action && actions.length > 0 && !stale && (
            <div className="action-strip">
              {actions.map((choice) => (
                <button key={choice} className={['finish', 'resubmit'].includes(choice) ? 'button primary' : 'button'} disabled={busy}
                  onClick={() => immediate.includes(choice) ? execute(choice) : setAction(choice)}>
                  {choice === 'finish' && <Check size={16} />}{actionLabel(choice, item.type)}
                </button>
              ))}
            </div>
          )}
          {action && !stale && (
            <form key={action} className="form action-form" onSubmit={(event) => {
              event.preventDefault();
              execute(action, Object.fromEntries(new FormData(event.currentTarget)));
            }}>
              <h3><ChevronRight size={16} /> {actionLabel(action, item.type)}</h3>
              {action === 'resubmit' && <>
                <label>Descrição atualizada<textarea name="description" rows={5} defaultValue={item.description} maxLength={16000} required /></label>
                <label>Link de referência<input name="link" type="url" defaultValue={item.link} maxLength={2000} /></label>
              </>}
              <label>{actionPrompts[action]}<textarea name="note" rows={3} maxLength={4000} required={action !== 'resubmit'} /></label>
              <div className="dialog-actions">
                <button type="button" className="button" disabled={busy} onClick={() => { setAction(''); setError(''); }}>Cancelar</button>
                <button className="button primary" disabled={busy}>{busy ? 'Salvando…' : 'Confirmar'}</button>
              </div>
            </form>
          )}
          <Activity item={item} />
        </div>
      )}
    </Modal>
  );
}
