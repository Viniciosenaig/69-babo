const BETA_PROJECT = 'https://qbqwppcpihcunmdbcodv.supabase.co';
const BETA_PUBLISHABLE = 'sb_publishable_Ow2-U3a_DLTFjAszR1Otig_MQLlEPCG';
const kinds = ['ads', 'boost', 'vip'];
const kindLabel = { ads: 'Ads', boost: 'Boost', vip: 'VIP' };
const states = Object.freeze({
  active: 'Ativo', pending_payment: 'Aguardando Pix simulado', pending_review: 'Aguardando análise',
  expired: 'Vencido', revoked: 'Revogado',
});
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function money(cents) {
  return Number.isSafeInteger(Number(cents)) && cents !== null && cents !== '' ? brl.format(Number(cents) / 100) : '—';
}
function day(value) {
  if (!value) return '—';
  const stamp = new Date(value);
  return Number.isFinite(stamp.valueOf()) ? date.format(stamp) : '—';
}
function list(value, key) {
  return Array.isArray(value) ? value : Array.isArray(value?.[key]) ? value[key] : [];
}
function validPlan(p) {
  return p && kinds.includes(p.kind) && typeof p.label === 'string' &&
    typeof p.code === 'string' && /^[a-z0-9-]{3,48}$/.test(p.code) &&
    Number.isSafeInteger(Number(p.cents)) && Number(p.cents) > 0;
}
function period(plan) {
  if (plan.kind === 'vip') return 'por mês';
  if (plan.code === 'boost-24h') return 'por 24 horas';
  const days = Number(plan.duration_days);
  if (['ads-premium', 'ads-official'].includes(plan.code)) return Number.isSafeInteger(days) && days > 0 ? 'prazo de ensaio: ' + days + ' dias' : 'prazo de ensaio';
  return Number.isSafeInteger(days) && days > 0 ? 'por ' + days + (days === 1 ? ' dia' : ' dias') : '';
}

export function betaMonSession(search = '') {
  const slot = new URLSearchParams(search).get('sessao') === '2' ? '2' : '1';
  return { slot, storageKey: slot === '2' ? '69babo-beta-auth-secondary' : '69babo-beta-auth' };
}
export function mountBetaMonetization(api, doc = document, opts = {}) {
  const $ = id => doc.getElementById(id);
  const home = '/?sessao=' + betaMonSession(opts.search ?? globalThis.location?.search).slot;
  $('mon-home').href = home;
  $('mon-signin-link').href = home;
  const form = $('mon-purchase-form');
  const subjectField = $('mon-subject');
  const safeConfirm = opts.confirm ?? (message => globalThis.confirm(message));
  const uuid = opts.uuid ?? (() => globalThis.crypto.randomUUID());
  let epoch = 0, member = null, selected = null, request = null, buying = false, privileged = false;
  let ordersRound = 0, adminRound = 0, adminBusy = false, catalogDisabled = false;
  const el = (tag, txt, cls) => {
    const node = doc.createElement(tag);
    if (typeof txt === 'string') node.textContent = txt;
    if (cls) node.className = cls;
    return node;
  };
  const notice = (id, value) => { $(id).textContent = value; };
  const showAdmin = allow => {
    privileged = allow;
    $('mon-admin').hidden = $('mon-admin-link').hidden = !allow;
    if (!allow) {
      $('mon-admin-orders').replaceChildren();
      $('mon-admin-totals').replaceChildren();
      notice('mon-admin-status', '');
    }
  };
  const live = run => run === epoch && !!member;
  async function rpc(name, params) {
    const result = await api.rpc(name, params);
    if (result.error) throw result.error;
    return result.data;
  }

  function clearSelection() {
    selected = null;
    $('mon-checkout').hidden = true;
    form.reset();
    $('mon-submit').disabled = buying;
    notice('mon-order-status', '');
  }
  function choose(plan) {
    if (buying || !member || !plan.enabled) return;
    if (request && request.code !== plan.code) request = null;
    selected = plan;
    form.reset();
    $('mon-subject-group').hidden = plan.kind !== 'ads';
    subjectField.required = plan.kind === 'ads';
    notice('mon-selection', [plan.label, money(plan.cents), period(plan)].filter(Boolean).join(' · '));
    notice('mon-order-status', '');
    $('mon-checkout').hidden = false;
    $('mon-checkout-heading').focus();
  }
  function renderCatalog(offers) {
    for (const kind of kinds) {
      const fragment = doc.createDocumentFragment();
      const plans = offers.filter(p => validPlan(p) && p.kind === kind);
      for (const p of plans) {
        const card = el('article', null, 'card mon-plan');
        card.dataset.code = p.code;
        const price = el('div', null, 'mon-price');
        price.append(doc.createTextNode(money(p.cents) + ' '), el('small', period(p)));
        card.append(el('h3', p.label), price);
        if (Array.isArray(p.benefits) && p.benefits.some(x => typeof x === 'string')) {
          const perks = el('ul');
          p.benefits.filter(x => typeof x === 'string').forEach(x => perks.append(el('li', x)));
          card.append(perks);
        }
        const cta = el('button', p.enabled ? 'Escolher plano' : 'Indisponível no Beta');
        cta.type = 'button';
        cta.disabled = !p.enabled;
        cta.setAttribute('aria-label', p.enabled ? 'Escolher ' + p.label : p.label + ' · Indisponível no Beta');
        cta.addEventListener('click', () => choose(p));
        card.append(cta);
        fragment.append(card);
      }
      if (!plans.length) fragment.append(el('p', 'Nenhum plano disponível nesta modalidade.'));
      $('mon-plans-' + kind).replaceChildren(fragment);
    }
  }
  const titleByCode = new Map();
  function actionButton(label, handler) {
    const b = el('button', label, 'secondary');
    b.type = 'button';
    b.addEventListener('click', handler);
    return b;
  }
  function renderOrders(items, admin = false) {
    const target = $(admin ? 'mon-admin-orders' : 'mon-orders');
    const fragment = doc.createDocumentFragment();
    for (const item of items) {
      if (!item || typeof item.id !== 'string') continue;
      const row = el('article', null, 'mon-order');
      const name = el('h3', titleByCode.get(item.code) ?? kindLabel[item.kind] ?? 'Pedido');
      const status = el('span', Object.hasOwn(states, item.status) ? states[item.status] : 'Em verificação', 'mon-status-chip');
      status.dataset.state = Object.hasOwn(states, item.status) ? item.status : 'unknown';
      name.append(status);
      row.append(name, el('p', money(item.cents) + ' · #' + item.id.slice(0, 8)));
      if (typeof item.subject === 'string' && item.subject.trim()) row.append(el('p', item.subject));
      if (item.starts_at || item.ends_at) row.append(el('p', 'Validade: ' + day(item.starts_at) + ' a ' + day(item.ends_at)));
      if (admin) {
        const actions = el('div', null, 'mon-actions');
        if (item.status === 'pending_payment') actions.append(actionButton('Simular confirmação do Pix', e => decide(item, 'simulate_payment', e.currentTarget)));
        if (item.kind === 'ads' && item.status === 'pending_review') actions.append(actionButton('Aprovar campanha', e => decide(item, 'approve_campaign', e.currentTarget)));
        if (['pending_review', 'active'].includes(item.status)) actions.append(actionButton('Revogar benefício', e => decide(item, 'revoke', e.currentTarget)));
        if (actions.childElementCount) row.append(actions);
      }
      fragment.append(row);
    }
    if (!fragment.childElementCount) fragment.append(el('p', admin ? 'Nenhum pedido para revisar.' : 'Você ainda não tem pedidos de teste.'));
    target.replaceChildren(fragment);
  }
  function renderTotals(totals) {
    const target = $('mon-admin-totals');
    target.replaceChildren();
    for (const kind of kinds) {
      const raw = Array.isArray(totals) ? totals.find(x => x?.kind === kind) : totals?.[kind];
      if (raw == null) continue;
      const cents = typeof raw === 'object' ? raw.paid_cents ?? raw.simulated_cents ?? raw.total_cents : raw;
      if (!Number.isSafeInteger(Number(cents))) continue;
      const tile = el('div', null, 'mon-metric');
      tile.append(el('p', kindLabel[kind] + ' · valor simulado'), el('strong', money(cents)));
      target.append(tile);
    }
  }
  async function loadOrders(run = epoch, announce = true) {
    if (!live(run)) return;
    const round = ++ordersRound;
    if (announce) notice('mon-history-status', 'Carregando pedidos…');
    try {
      const data = await rpc('beta_mon_orders');
      if (!live(run) || round !== ordersRound) return;
      renderOrders(list(data, 'orders'));
      if (announce) notice('mon-history-status', '');
    } catch (error) {
      if (!live(run) || round !== ordersRound || !announce) return;
      if (catalogDisabled && error?.code === '42501') {
        $('mon-orders').replaceChildren();
        notice('mon-history-status', 'Pedidos de teste indisponíveis enquanto a monetização estiver desativada.');
      } else {
        notice('mon-history-status', 'Não foi possível atualizar os pedidos. Tente novamente.');
      }
    }
  }
  async function loadAdmin(run = epoch) {
    if (!live(run)) return;
    const round = ++adminRound;
    try {
      const result = await rpc('beta_mon_admin_overview');
      if (!live(run) || round !== adminRound) return;
      if (!Array.isArray(result) && !Array.isArray(result?.orders)) { showAdmin(false); return; }
      renderOrders(list(result, 'orders'), true);
      renderTotals(result?.totals);
      showAdmin(true);
    } catch {
      if (live(run) && round === adminRound) showAdmin(false);
    }
  }
  async function decide(item, action, button) {
    const run = epoch;
    if (!live(run) || !privileged || adminBusy) return;
    const prompts = {
      simulate_payment: 'Simular confirmação deste Pix? Nenhum dinheiro será movimentado.',
      approve_campaign: 'Aprovar o conteúdo desta campanha simulada?',
      revoke: 'Revogar este benefício simulado? Isso não gera estorno nem cobrança.',
    };
    if (!safeConfirm(prompts[action])) return;
    adminBusy = true;
    button.disabled = true;
    notice('mon-admin-status', 'Processando…');
    try {
      if (action === 'simulate_payment') {
        const result = await api.functions.invoke('beta-monetization-simulate', { body: { order_id: item.id } });
        if (result.error || result.data?.simulated !== true) throw new Error('simulation unavailable');
      } else {
        await rpc('beta_mon_admin_decide', { p_order: item.id, p_action: action });
      }
      if (!live(run)) return;
      await Promise.all([loadAdmin(run), loadOrders(run)]);
      if (live(run) && privileged) notice('mon-admin-status', 'Ação registrada no Beta.');
    } catch {
      if (live(run)) {
        await loadAdmin(run);
        if (live(run) && privileged) notice('mon-admin-status', 'Ação não confirmada. Atualize o painel antes de tentar novamente.');
      }
    } finally {
      if (live(run)) { adminBusy = false; button.disabled = false; }
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const run = epoch, p = selected;
    if (!live(run) || buying || !p?.enabled || !form.reportValidity()) return;
    const subject = p.kind === 'ads' ? subjectField.value.trim() : null;
    if (p.kind === 'ads' && (!subject || subject.length < 3 || subject.length > 80 || !/^[a-zÀ-ÖØ-öø-ÿ0-9][a-zÀ-ÖØ-öø-ÿ0-9 .&,!()_-]*$/iu.test(subject))) {
      notice('mon-order-status', 'Use um nome fictício com 3 a 80 caracteres, sem links nem símbolos incomuns.');
      subjectField.focus();
      return;
    }
    buying = true;
    $('mon-submit').disabled = $('mon-cancel').disabled = true;
    notice('mon-order-status', 'Preparando pedido…');
    try {
      if (!request || request.code !== p.code || request.subject !== subject) request = { id: uuid(), code: p.code, subject };
      await rpc('beta_mon_create', { p_code: p.code, p_request_id: request.id, p_subject: subject });
      if (!live(run)) return;
      request = null;
      clearSelection();
      await Promise.all([loadOrders(run, false), loadAdmin(run)]);
      if (!live(run)) return;
      notice('mon-history-status', 'Pedido criado. A confirmação do Pix é simulada pela administração do Beta.');
      $('mon-history-heading').focus();
    } catch (error) {
      if (live(run)) {
        const reason = error?.code === '42501' && p.kind === 'boost'
          ? 'Para usar o Boost, entre com um perfil de criador verificado no Beta.'
          : error?.code === '55000'
            ? 'Confira se já existe um pedido pendente, um benefício ativo ou se você atingiu o limite de teste.'
            : 'Pedido não confirmado. A mesma tentativa pode ser repetida sem criar outro pedido.';
        notice('mon-order-status', reason);
        await loadOrders(run);
      }
    } finally {
      if (live(run)) {
        buying = false;
        $('mon-submit').disabled = $('mon-cancel').disabled = false;
      }
    }
  });
  $('mon-cancel').addEventListener('click', () => { if (!buying) clearSelection(); });
  $('mon-refresh').addEventListener('click', () => { void loadOrders(); });
  $('mon-admin-refresh').addEventListener('click', () => { void loadAdmin(); });

  function reset() {
    ++epoch;
    member = null;
    catalogDisabled = false;
    request = null;
    buying = adminBusy = false;
    clearSelection();
    $('mon-cancel').disabled = false;
    $('mon-jumps').hidden = $('mon-content').hidden = $('mon-signin').hidden = true;
    $('mon-orders').replaceChildren();
    notice('mon-history-status', '');
    kinds.forEach(kind => $('mon-plans-' + kind).replaceChildren());
    showAdmin(false);
  }
  async function refreshIdentity() {
    reset();
    const run = epoch;
    notice('mon-status', 'Verificando acesso do Beta…');
    try {
      const result = await api.auth.getUser();
      if (run !== epoch) return;
      if (result.error || !result.data?.user?.id) {
        $('mon-signin').hidden = false;
        notice('mon-status', 'Entre com uma conta convidada para acessar a monetização de teste.');
        return;
      }
      member = result.data.user.id;
      const raw = await rpc('beta_mon_catalog');
      if (!live(run)) return;
      const plans = list(raw, 'plans');
      titleByCode.clear();
      const validPlans = plans.filter(validPlan);
      catalogDisabled = validPlans.length > 0 && validPlans.every(plan => !plan.enabled);
      validPlans.forEach(plan => titleByCode.set(plan.code, plan.label));
      renderCatalog(plans);
      $('mon-content').hidden = $('mon-jumps').hidden = false;
      notice('mon-status', '');
      await Promise.all([loadOrders(run), loadAdmin(run)]);
    } catch {
      if (run === epoch) {
        reset();
        notice('mon-status', 'Monetização indisponível nesta sessão de teste. Volte ao Beta para conferir seu acesso.');
      }
    }
  }
  if (!api) {
    notice('mon-status', 'Não foi possível carregar a conexão do Beta.');
    return { refreshIdentity: async () => {} };
  }
  api.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      reset();
      $('mon-signin').hidden = false;
      notice('mon-status', 'Sessão encerrada. Entre com uma conta convidada.');
      return;
    }
    if (event !== 'INITIAL_SESSION' && (event === 'USER_UPDATED' || event === 'MFA_CHALLENGE_VERIFIED' || session?.user?.id !== member)) {
      setTimeout(() => { void refreshIdentity(); }, 0);
    }
  });
  const ready = refreshIdentity();
  return { refreshIdentity, ready };
}

if (typeof document !== 'undefined' && document.getElementById('mon-main')) {
  const { storageKey } = betaMonSession(location.search);
  const api = globalThis.supabase?.createClient(BETA_PROJECT, BETA_PUBLISHABLE, {
    auth: { storageKey, detectSessionInUrl: false },
  });
  mountBetaMonetization(api);
}
