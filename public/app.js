// App para Barbeiros — frontend (sem build, JS puro).
const API = (window.APP_API_BASE || '').replace(/\/$/, '');
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAYS_FULL = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const PAY_METHODS = { pix: 'Pix', dinheiro: 'Dinheiro', debito: 'Débito', credito: 'Crédito' };

function fmtBRL(cents) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function fmtDateBR(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}
function dateISO(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}
function weekdayOf(iso) {
  return new Date(iso + 'T12:00:00').getDay();
}
async function api(path, opts = {}) {
  const r = await fetch(API + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Erro ao falar com o servidor.');
  return data;
}
function show(id) {
  $$('main > section').forEach((s) => s.classList.add('hidden'));
  $(id).classList.remove('hidden');
  window.scrollTo(0, 0);
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Sessão do barbeiro (persiste ao atualizar a página) ----------
const session = {
  get() {
    try { return JSON.parse(localStorage.getItem('barberSession') || 'null'); } catch { return null; }
  },
  set(v) { localStorage.setItem('barberSession', JSON.stringify(v)); },
  clear() { localStorage.removeItem('barberSession'); },
};

// ---------- Diretório ----------
let barbers = [];
async function loadHome() {
  const data = await api('/api/barbers');
  barbers = data.barbers;
  const list = $('#barber-list');
  if (!barbers.length) {
    list.innerHTML = '<p class="muted">Nenhuma barbearia cadastrada ainda. Seja a primeira!</p>';
    return;
  }
  list.innerHTML = barbers.map((b) => {
    const days = b.schedule.filter((d) => d.open).map((d) => WEEKDAYS[d.weekday]).join('–');
    const services = b.services.map((s) => `${esc(s.name)} ${s.duration_min} min ${fmtBRL(s.price_cents)}`).join(' · ') || 'Sem serviços ainda';
    return `<div class="card" style="margin-top:10px">
      <h3>${esc(b.shop_name)}</h3>
      <p class="muted">${esc(b.barber_name)} · @${esc(b.instagram)} · ${days || 'Horários a definir'}</p>
      <p style="margin:6px 0">${services}</p>
      <button data-book="${b.id}">Agendar</button>
    </div>`;
  }).join('');
  list.querySelectorAll('[data-book]').forEach((btn) =>
    btn.addEventListener('click', () => openBooking(Number(btn.dataset.book)))
  );
  const sel = $('#login-barber');
  sel.innerHTML = barbers.map((b) => `<option value="${b.id}">${esc(b.shop_name)} — @${esc(b.instagram)}</option>`).join('');
}

// ---------- Agendamento ----------
let booking = null; // { barber, serviceIds: [], quantity, date, slot, paymentMethod }
// quantity = quantos clientes na mesma marcação (ex.: casal, 2 cortes). Máx. 4.
function nextOpenDay(barber) {
  for (let i = 0; i < 30; i++) {
    const iso = dateISO(i);
    const day = barber.schedule.find((d) => d.weekday === weekdayOf(iso));
    if (day && day.open) return iso;
  }
  return dateISO(0);
}
async function openBooking(barberId) {
  const data = await api(`/api/barbers/${barberId}`);
  booking = { barber: data.barber, serviceIds: [], quantity: 1, date: nextOpenDay(data.barber), slot: null, paymentMethod: data.barber.has_pix ? 'pix' : 'dinheiro' };
  $('#book-shop').textContent = data.barber.shop_name;
  $('#book-barber').textContent = `${data.barber.barber_name} · @${data.barber.instagram}`;
  $('#book-error').textContent = '';
  $('#client-name').value = '';
  renderServices();
  renderDays();
  renderSlots();
  renderPayment();
  show('#view-book');
}
// Forma de pagamento escolhida pelo cliente na hora de marcar — já entra
// certa no caixa do barbeiro. Pix só aparece se o barbeiro cadastrou chave.
function renderPayment() {
  const el = $('#book-payment');
  const methods = booking.barber.has_pix ? ['pix', 'dinheiro', 'debito', 'credito'] : ['dinheiro', 'debito', 'credito'];
  el.innerHTML = methods.map((m) =>
    `<span class="chip ${booking.paymentMethod === m ? 'selected' : ''}" data-pay-method="${m}">${PAY_METHODS[m]}</span>`
  ).join('');
  el.querySelectorAll('[data-pay-method]').forEach((c) =>
    c.addEventListener('click', () => { booking.paymentMethod = c.dataset.payMethod; renderPayment(); })
  );
}
function selectedServices() {
  return booking.serviceIds.map((id) => booking.barber.services.find((s) => s.id === id)).filter(Boolean);
}
function renderServices() {
  const el = $('#book-services');
  const sel = selectedServices();
  const q = booking.quantity || 1;
  const totalMin = sel.reduce((a, s) => a + s.duration_min, 0) * q;
  const totalPrice = sel.reduce((a, s) => a + s.price_cents, 0) * q;
  const qtyLabel = q === 1 ? '1 cliente' : `${q} clientes`;
  el.innerHTML = (booking.barber.services.map((s) =>
    `<span class="chip ${booking.serviceIds.includes(s.id) ? 'selected' : ''}" data-svc="${s.id}">${esc(s.name)} · ${s.duration_min} min · ${fmtBRL(s.price_cents)}</span>`
  ).join('') || '<p class="muted">Essa barbearia ainda não cadastrou serviços.</p>')
  + `<div style="flex-basis:100%;margin-top:10px">
      <p class="muted" style="margin-bottom:6px">Quantos clientes? — às vezes vem mais de 1, ex.: um casal, 2 cortes. O tempo e o preço multiplicam.</p>
      <div class="row" style="max-width:220px">
        <button class="ghost small" id="qty-minus" type="button">−</button>
        <span style="text-align:center;font-weight:700">${qtyLabel}</span>
        <button class="ghost small" id="qty-plus" type="button">+</button>
      </div>
    </div>`
  + (sel.length ? `<p class="muted" style="flex-basis:100%;margin-top:8px">Selecionado: ${sel.map((s) => esc(s.name)).join(' + ')} × ${q} — total ${totalMin} min · ${fmtBRL(totalPrice)}</p>` : '<p class="muted" style="flex-basis:100%;margin-top:8px">Toque para escolher um ou mais serviços — ex.: cabelo + barba + sobrancelha.</p>');
  el.querySelectorAll('[data-svc]').forEach((c) =>
    c.addEventListener('click', () => {
      const id = Number(c.dataset.svc);
      booking.serviceIds = booking.serviceIds.includes(id)
        ? booking.serviceIds.filter((x) => x !== id)
        : [...booking.serviceIds, id];
      booking.slot = null;
      renderServices();
      renderSlots();
    })
  );
  $('#qty-minus').addEventListener('click', () => {
    if (booking.quantity > 1) { booking.quantity--; booking.slot = null; renderServices(); renderSlots(); }
  });
  $('#qty-plus').addEventListener('click', () => {
    if (booking.quantity < 4) { booking.quantity++; booking.slot = null; renderServices(); renderSlots(); }
  });
}
function renderDays() {
  const el = $('#book-days');
  let html = '';
  for (let i = 0; i < 30; i++) {
    const iso = dateISO(i);
    const wd = weekdayOf(iso);
    const day = booking.barber.schedule.find((d) => d.weekday === wd);
    const hol = (booking.barber.holidays || []).find((h) => h.date === iso);
    const closed = hol ? !hol.open : (!day || !day.open);
    const [, m, d] = iso.split('-');
    html += `<div class="day ${closed ? 'closed' : ''} ${booking.date === iso ? 'selected' : ''}" data-day="${iso}">
      <small>${WEEKDAYS[wd]}</small>${Number(d)}/${Number(m)}${closed ? '<small>fechado</small>' : hol ? '<small>feriado 10–14h</small>' : ''}
    </div>`;
  }
  el.innerHTML = html;
  el.querySelectorAll('[data-day]').forEach((d) =>
    d.addEventListener('click', () => {
      if (d.classList.contains('closed')) return;
      booking.date = d.dataset.day;
      booking.slot = null;
      renderDays();
      renderSlots();
    })
  );
}
async function renderSlots() {
  const el = $('#book-slots');
  if (!booking.serviceIds.length) { el.innerHTML = '<p class="muted">Escolha um serviço primeiro.</p>'; return; }
  el.innerHTML = '<p class="muted">Carregando horários…</p>';
  try {
    const data = await api(`/api/barbers/${booking.barber.id}/availability?service_ids=${booking.serviceIds.join(',')}&date=${booking.date}&quantity=${booking.quantity || 1}`);
    if (!data.slots.length) { el.innerHTML = '<p class="muted">Nenhum horário livre nesse dia. Tente outro dia.</p>'; return; }
    el.innerHTML = data.slots.map((s) =>
      `<div class="slot ${booking.slot === s ? 'selected' : ''}" data-slot="${s}">${s}</div>`
    ).join('');
    el.querySelectorAll('[data-slot]').forEach((s) =>
      s.addEventListener('click', () => { booking.slot = s.dataset.slot; renderSlots(); })
    );
  } catch (e) {
    el.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
  }
}
$('#btn-confirm').addEventListener('click', async () => {
  const err = $('#book-error');
  err.textContent = '';
  const name = $('#client-name').value.trim();
  if (!booking.serviceIds.length) return (err.textContent = 'Escolha um serviço.');
  if (!booking.slot) return (err.textContent = 'Escolha um horário.');
  if (!name) return (err.textContent = 'Informe seu nome.');
  try {
    const data = await api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({ barber_id: booking.barber.id, service_ids: booking.serviceIds, quantity: booking.quantity || 1, date: booking.date, start_time: booking.slot, client_name: name, payment_method: booking.paymentMethod }),
    });
    const b = data.booking;
    const qty = b.quantity || 1;
    const qtyText = qty === 1 ? '1 cliente' : `${qty} clientes`;
    const svcNames = b.service || selectedServices().map((s) => s.name).join(' + ');
    const totalPrice = b.total_price_cents ?? selectedServices().reduce((a, s) => a + s.price_cents, 0) * qty;
    const payLabel = PAY_METHODS[b.payment_method || booking.paymentMethod] || '';
    $('#confirm-code').textContent = b.code;
    $('#confirm-details').textContent =
      `${b.client_name} · ${svcNames} × ${qty} (${qtyText}) · ${fmtDateBR(b.date)} às ${b.start_time}–${b.end_time} · ${fmtBRL(totalPrice)} · Pagamento: ${payLabel}${b.payment_method === 'dinheiro' || b.payment_method === 'debito' || b.payment_method === 'credito' ? ' (pagar na barbearia)' : ''} · ${booking.barber.shop_name}`;
    // Pix simples: mostra chave + código copia e cola, se o barbeiro cadastrou chave.
    const pixBox = $('#confirm-pix');
    if (data.pix) {
      pixBox.classList.remove('hidden');
      $('#confirm-pix-amount').textContent = `Total a pagar: ${fmtBRL(data.pix.amount_cents)}`;
      // QR gerado na hora, com o valor exato dos serviços escolhidos (e da quantidade).
      try {
        const qr = qrcode(0, 'M');
        qr.addData(data.pix.copy_paste);
        qr.make();
        $('#confirm-pix-qr').innerHTML = qr.createImgTag(5, 8);
      } catch (e) {
        $('#confirm-pix-qr').innerHTML = '<p class="muted">Não consegui gerar o QR — use o código copia e cola abaixo.</p>';
      }
      $('#confirm-pix-key').textContent = data.pix.key;
      $('#confirm-pix-code').textContent = data.pix.copy_paste;
      $('#btn-copy-pix').onclick = async () => {
        try { await navigator.clipboard.writeText(data.pix.copy_paste); $('#btn-copy-pix').textContent = 'Copiado!'; setTimeout(() => ($('#btn-copy-pix').textContent = 'Copiar código Pix'), 2000); }
        catch { alert('Não consegui copiar automaticamente. Selecione o código e copie.'); }
      };
      $('#btn-copy-pix-key').onclick = async () => {
        try { await navigator.clipboard.writeText(data.pix.key); $('#btn-copy-pix-key').textContent = 'Copiada!'; setTimeout(() => ($('#btn-copy-pix-key').textContent = 'Copiar chave Pix'), 2000); }
        catch { alert('Não consegui copiar automaticamente. Selecione a chave e copie.'); }
      };
    } else {
      pixBox.classList.add('hidden');
    }
    const msg = `Oi! Marquei um horário na ${booking.barber.shop_name}: ${svcNames} para ${qtyText}, ${fmtDateBR(b.date)} às ${b.start_time}. Meu nome é ${b.client_name} e o código é ${b.code}.${data.pix ? ` Vou pagar ${fmtBRL(data.pix.amount_cents)} no Pix.` : payLabel ? ` Vou pagar ${fmtBRL(totalPrice)} em ${payLabel.toLowerCase()} na barbearia.` : ''}`;
    $('#confirm-message').textContent = msg;
    $('#btn-direct').onclick = () => window.open(`https://ig.me/m/${data.barber.instagram}`, '_blank');
    $('#btn-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(msg); $('#btn-copy').textContent = 'Copiado!'; setTimeout(() => ($('#btn-copy').textContent = 'Copiar mensagem'), 2000); }
      catch { alert('Não consegui copiar automaticamente. Selecione a mensagem e copie.'); }
    };
    show('#view-confirm');
  } catch (e) {
    err.textContent = e.message;
  }
});

// ---------- Minha marcação ----------
$('#btn-lookup').addEventListener('click', async () => {
  const code = $('#lookup-code').value.trim().toUpperCase();
  const out = $('#lookup-result');
  if (!code) return (out.innerHTML = '<p class="muted">Digite o código.</p>');
  try {
    const { booking: b } = await api(`/api/bookings/${code}`);
    const status = b.status === 'confirmada'
      ? '<span class="badge">Confirmada</span>'
      : '<span class="badge cancelada">Cancelada</span>';
    const bQty = b.quantity || 1;
    const payMethodLabel = b.payment_method ? PAY_METHODS[b.payment_method] : (b.payment_status === 'aguardando_pix' ? 'Pix' : '');
    const payText = b.payment_status === 'pago' ? ` · ${payMethodLabel} pago` : b.payment_status === 'aguardando_pix' ? ' · Pix aguardando pagamento' : payMethodLabel ? ` · ${payMethodLabel}` : '';
    out.innerHTML = `<div class="card" style="margin-top:10px">
      <p><strong>${esc(b.client_name)}</strong> · ${esc(b.service_name)}${bQty > 1 ? ` × ${bQty} (${bQty} clientes)` : ''} · ${fmtBRL(b.price_cents)}${payText}</p>
      <p class="muted">${fmtDateBR(b.date)} às ${b.start_time} · ${esc(b.shop_name)} — ${esc(b.barber_name)} (@${esc(b.instagram)})</p>
      <p style="margin:8px 0">${status}</p>
      ${b.status === 'confirmada' ? '<button class="ghost" id="btn-cancel-mine">Cancelar marcação</button>' : ''}
    </div>`;
    const cancel = $('#btn-cancel-mine');
    if (cancel) cancel.addEventListener('click', async () => {
      if (!confirm('Cancelar essa marcação?')) return;
      await api(`/api/bookings/${code}`, { method: 'DELETE' });
      out.innerHTML = '<p class="muted">Marcação cancelada. O horário ficou livre novamente.</p>';
    });
  } catch (e) {
    out.innerHTML = `<p style="color:#ff6b6b">${esc(e.message)}</p>`;
  }
});

// ---------- Cadastro de barbeiro ----------
$('#btn-do-register').addEventListener('click', async () => {
  const err = $('#reg-error');
  err.textContent = '';
  const payload = {
    shop_name: $('#reg-shop').value.trim(),
    barber_name: $('#reg-barber').value.trim(),
    instagram: $('#reg-ig').value.trim(),
    access_key: $('#reg-key').value,
  };
  try {
    const data = await api('/api/barbers', { method: 'POST', body: JSON.stringify(payload) });
    session.set({ barber_id: data.barber_id, access_key: payload.access_key });
    await loadHome();
    await openPro();
  } catch (e) {
    err.textContent = e.message;
  }
});

// ---------- Área do profissional ----------
function proHeaders() {
  const s = session.get();
  return { 'X-Access-Key': s ? s.access_key : '' };
}
async function openPro() {
  const s = session.get();
  if (!s) { show('#view-login'); return; }
  try {
    const data = await api(`/api/barbers/${s.barber_id}/login`, { method: 'POST', headers: proHeaders(), body: JSON.stringify({}) });
    const b = data.barber;
    $('#pro-shop').textContent = b.shop_name;
    $('#pro-barber').textContent = `${b.barber_name} · @${b.instagram}`;
    window._pro = b;
    renderAgenda();
    renderCash();
    renderProServices();
    renderProSchedule();
    renderProProfile();
    show('#view-pro');
  } catch (e) {
    session.clear();
    $('#login-error').textContent = 'Sessão expirada. Entre novamente com sua chave.';
    show('#view-login');
  }
}
$('#btn-do-login').addEventListener('click', async () => {
  const err = $('#login-error');
  err.textContent = '';
  const barberId = Number($('#login-barber').value);
  const key = $('#login-key').value;
  try {
    await api(`/api/barbers/${barberId}/login`, { method: 'POST', body: JSON.stringify({ access_key: key }) });
    session.set({ barber_id: barberId, access_key: key });
    await openPro();
  } catch (e) {
    err.textContent = e.message;
  }
});
$('#btn-logout').addEventListener('click', () => { session.clear(); show('#view-home'); });

$('#pro-tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (!tab) return;
  $$('#pro-tabs .tab').forEach((t) => t.classList.toggle('selected', t === tab));
  ['agenda', 'cash', 'services', 'schedule', 'profile'].forEach((t) =>
    $(`#pro-${t}`).classList.toggle('hidden', t !== tab.dataset.tab)
  );
  if (tab.dataset.tab === 'cash') renderCash();
});

async function renderAgenda() {
  const el = $('#pro-agenda');
  const s = session.get();
  try {
    const { bookings } = await api(`/api/barbers/${s.barber_id}/agenda?from=${dateISO(0)}`, { headers: proHeaders() });
    if (!bookings.length) { el.innerHTML = '<p class="muted">Nenhuma marcação a partir de hoje.</p>'; return; }
    const byDay = {};
    bookings.forEach((b) => { (byDay[b.date] = byDay[b.date] || []).push(b); });
    el.innerHTML = Object.keys(byDay).sort().map((date) => `
      <h3>${WEEKDAYS_FULL[weekdayOf(date)]} — ${fmtDateBR(date)}</h3>
      <table><tr><th>Horário</th><th>Cliente</th><th>Serviço</th><th>Pix</th><th>Código</th><th></th></tr>
      ${byDay[date].map((b) => `<tr class="${b.status === 'cancelada' ? 'cancelada' : ''}">
        <td>${b.start_time}</td><td>${esc(b.client_name)}</td><td>${esc(b.service_name)}${(b.quantity || 1) > 1 ? ` × ${b.quantity}` : ''}</td>
        <td>${b.payment_status === 'pago' ? '<span class="badge">Pago</span>' : b.payment_status === 'aguardando_pix' ? '<span class="badge" style="background:#c8ff00;color:#0a0a0a">Aguardando Pix</span>' : '—'}</td>
        <td>${b.code}</td>
        <td>${b.status === 'confirmada' ? (b.payment_status === 'pago' ? `<span class="badge">Pago · ${PAY_METHODS[b.payment_method] || ''}</span> ` : `
          <select data-method="${b.id}" style="width:auto;padding:4px">
            <option value="pix" ${b.payment_method === 'pix' || b.payment_status === 'aguardando_pix' ? 'selected' : ''}>Pix</option>
            <option value="dinheiro" ${b.payment_method === 'dinheiro' ? 'selected' : ''}>Dinheiro</option>
            <option value="debito" ${b.payment_method === 'debito' ? 'selected' : ''}>Débito</option>
            <option value="credito" ${b.payment_method === 'credito' ? 'selected' : ''}>Crédito</option>
          </select>
          <button class="ghost small" data-pay="${b.id}">Recebido</button> `) + `<button class="ghost small" data-cancel="${b.id}">Cancelar</button>` : 'Cancelada'}</td>
      </tr>`).join('')}</table>`).join('');
    el.querySelectorAll('[data-cancel]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        await api(`/api/barbers/${s.barber_id}/bookings/${btn.dataset.cancel}/cancel`, { method: 'POST', headers: proHeaders() });
        renderAgenda();
      })
    );
    el.querySelectorAll('[data-pay]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const method = $(`[data-method="${btn.dataset.pay}"]`)?.value || 'pix';
        if (!confirm(`Confirmar que recebeu via ${PAY_METHODS[method]}?`)) return;
        await api(`/api/barbers/${s.barber_id}/bookings/${btn.dataset.pay}/pay`, { method: 'POST', headers: proHeaders(), body: JSON.stringify({ payment_method: method }) });
        renderAgenda();
      })
    );
    el.querySelectorAll('[data-method]').forEach((sel) =>
      sel.addEventListener('change', async () => {
        await api(`/api/barbers/${s.barber_id}/bookings/${sel.dataset.method}/payment-method`, { method: 'POST', headers: proHeaders(), body: JSON.stringify({ payment_method: sel.value }) });
      })
    );
  } catch (e) {
    el.innerHTML = `<p style="color:#ff6b6b">${esc(e.message)}</p>`;
  }
}
// ---------- Caixa: uma caixinha por profissional ----------
// Soma todos os cortes/serviços do período, por forma de pagamento
// (Pix, dinheiro, débito, crédito) e divide 50% barbeiro / 50% patrão.
function weekStartISO() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // segunda-feira desta semana
  return d.toISOString().slice(0, 10);
}
function weekEndISO() {
  const d = new Date();
  d.setDate(d.getDate() + (6 - ((d.getDay() + 6) % 7))); // sábado desta semana
  return d.toISOString().slice(0, 10);
}
async function renderCash(from, to) {
  const el = $('#pro-cash');
  const s = session.get();
  const b = window._pro;
  from = from || weekStartISO();
  to = to || weekEndISO();
  try {
    const { cash } = await api(`/api/barbers/${s.barber_id}/cash?from=${from}&to=${to}`, { headers: proHeaders() });
    const { closings } = await api(`/api/barbers/${s.barber_id}/cash/closings`, { headers: proHeaders() });
    const m = cash.by_method || {};
    const svcRows = Object.entries(cash.by_service || {}).map(([name, v]) => `<tr><td>${esc(name)}</td><td>${v.count}</td><td>${fmtBRL(v.total_cents)}</td></tr>`).join('');
    el.innerHTML = `
      <h3>Caixa — ${esc(b.barber_name)}</h3>
      <p class="muted">Soma todos os cortes e serviços confirmados no período. Cancelados não entram. O rateio é 50% para você e 50% para o patrão.</p>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <label style="flex:1">De <input type="date" id="cash-from" value="${from}"></label>
        <label style="flex:1">Até <input type="date" id="cash-to" value="${to}"></label>
      </div>
      <div class="row" style="flex-wrap:wrap;gap:8px;margin:10px 0">
        <button class="ghost small" id="cash-week">Esta semana</button>
        <button class="ghost small" id="cash-month">Este mês</button>
        <button class="ghost small" id="cash-all">Tudo</button>
        <button id="cash-refresh">Ver caixa</button>
      </div>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <div class="card" style="flex:1;min-width:140px"><p class="muted">Total bruto</p><h3>${fmtBRL(cash.total_cents)}</h3><p class="muted">${cash.bookings_count} marcações · ${cash.cuts_count} cortes</p></div>
        <div class="card" style="flex:1;min-width:140px"><p class="muted">Seus 50%</p><h3>${fmtBRL(cash.barber_cents)}</h3><p class="muted">Pix: ${esc(b.pix_key || 'cadastre no Perfil')}</p></div>
        <div class="card" style="flex:1;min-width:140px"><p class="muted">Patrão 50%</p><h3>${fmtBRL(cash.owner_cents)}</h3><p class="muted">${esc(b.owner_name || 'Patrão')} · Pix: ${esc(b.owner_pix_key || 'cadastre no Perfil')}</p></div>
      </div>
      <h3 style="margin-top:18px">Por forma de pagamento</h3>
      <table><tr><th>Pagamento</th><th>Total</th></tr>
        ${Object.keys(PAY_METHODS).map((k) => `<tr><td>${PAY_METHODS[k]}</td><td>${fmtBRL(m[k] || 0)}</td></tr>`).join('')}
      </table>
      <p class="muted">Recebido: ${fmtBRL(cash.received_cents)} · A receber: ${fmtBRL(cash.pending_cents)}</p>
      <h3 style="margin-top:18px">Por serviço</h3>
      ${svcRows ? `<table><tr><th>Serviço</th><th>Qtd.</th><th>Total</th></tr>${svcRows}</table>` : '<p class="muted">Nada no período.</p>'}
      <h3 style="margin-top:18px">Cortes do período</h3>
      ${cash.bookings.length ? `<table><tr><th>Data</th><th>Cliente</th><th>Serviço</th><th>Pagamento</th><th>Valor</th></tr>
        ${cash.bookings.map((bk) => `<tr><td>${fmtDateBR(bk.date)}</td><td>${esc(bk.client_name)}</td><td>${esc(bk.service_name)}${bk.quantity > 1 ? ` × ${bk.quantity}` : ''}</td><td>${bk.payment_method ? PAY_METHODS[bk.payment_method] : '—'}${bk.payment_status === 'pago' ? ' ✓' : ''}</td><td>${fmtBRL(bk.price_cents)}</td></tr>`).join('')}</table>` : '<p class="muted">Nenhum corte confirmado no período.</p>'}
      <div style="height:14px"></div>
      <button id="btn-close-cash">Fechar caixa (${fmtDateBR(from)} a ${fmtDateBR(to)})</button>
      <p class="muted">Fechar o caixa grava esse período com os valores acima, para você conferir depois. Não apaga nada.</p>
      <h3 style="margin-top:18px">Fechamentos anteriores</h3>
      ${closings.length ? closings.map((c) => `<div class="row" style="margin:6px 0"><span>${fmtDateBR(c.period_start)} a ${fmtDateBR(c.period_end)} · ${c.bookings_count} marcações · total ${fmtBRL(c.total_cents)} · você ${fmtBRL(c.barber_cents)} · patrão ${fmtBRL(c.owner_cents)}</span></div>`).join('') : '<p class="muted">Nenhum fechamento ainda.</p>'}`;
    $('#cash-refresh').addEventListener('click', () => renderCash($('#cash-from').value, $('#cash-to').value));
    $('#cash-week').addEventListener('click', () => renderCash(weekStartISO(), weekEndISO()));
    $('#cash-month').addEventListener('click', () => renderCash(new Date().toISOString().slice(0, 8) + '01', dateISO(0)));
    $('#cash-all').addEventListener('click', () => renderCash('2026-01-01', dateISO(0)));
    $('#btn-close-cash').addEventListener('click', async () => {
      if (!confirm(`Fechar o caixa de ${fmtDateBR(from)} a ${fmtDateBR(to)}? Total ${fmtBRL(cash.total_cents)} — você ${fmtBRL(cash.barber_cents)}, patrão ${fmtBRL(cash.owner_cents)}.`)) return;
      await api(`/api/barbers/${s.barber_id}/cash/close`, { method: 'POST', headers: proHeaders(), body: JSON.stringify({ period_start: from, period_end: to }) });
      alert('Caixa fechado.');
      renderCash(from, to);
    });
  } catch (e) {
    el.innerHTML = `<p style="color:#ff6b6b">${esc(e.message)}</p>`;
  }
}
function renderProServices() {
  const el = $('#pro-services');
  const b = window._pro;
  el.innerHTML = `
    <h3>Serviços</h3>
    ${b.services.map((s) => `<div class="row" style="margin:6px 0">
      <span>${esc(s.name)} · ${s.duration_min} min · ${fmtBRL(s.price_cents)}</span>
      <button class="ghost small" data-del-svc="${s.id}">Excluir</button>
    </div>`).join('') || '<p class="muted">Nenhum serviço ainda.</p>'}
    <h3>Adicionar serviço</h3>
    <label>Nome</label><input id="new-svc-name" placeholder="Ex.: Degradê">
    <label>Preço (R$)</label><input id="new-svc-price" type="number" min="0" step="0.01" placeholder="45">
    <label>Duração (minutos)</label><input id="new-svc-dur" type="number" min="5" step="5" placeholder="40">
    <div style="height:10px"></div>
    <button id="btn-add-svc">Adicionar serviço</button>`;
  el.querySelectorAll('[data-del-svc]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      await api(`/api/services/${btn.dataset.delSvc}`, { method: 'DELETE', headers: proHeaders() });
      await refreshPro();
    })
  );
  $('#btn-add-svc').addEventListener('click', async () => {
    const s = session.get();
    const price = Math.round(parseFloat($('#new-svc-price').value || '0') * 100);
    await api(`/api/barbers/${s.barber_id}/services`, {
      method: 'POST', headers: proHeaders(),
      body: JSON.stringify({ name: $('#new-svc-name').value.trim(), price_cents: price, duration_min: Number($('#new-svc-dur').value) }),
    });
    await refreshPro();
  });
}
function renderProSchedule() {
  const el = $('#pro-schedule');
  const b = window._pro;
  const holidays = b.holidays || [];
  el.innerHTML = `<h3>Horários da semana</h3>` + b.schedule.map((d, i) => `
    <div class="row" style="margin:8px 0">
      <span style="flex:0 0 90px">${WEEKDAYS_FULL[d.weekday]}</span>
      <select data-sch-open="${i}"><option value="1" ${d.open ? 'selected' : ''}>Aberto</option><option value="0" ${!d.open ? 'selected' : ''}>Fechado</option></select>
      <input type="time" data-sch-start="${i}" value="${d.start_time}">
      <input type="time" data-sch-end="${i}" value="${d.end_time}">
    </div>`).join('') + `<div style="height:10px"></div><button id="btn-save-sch">Salvar horários</button>
    <h3 style="margin-top:22px">Feriados — abre 10:00, fecha 14:00</h3>
    <p class="muted">Nesses dias o app só libera horários das 10:00 às 14:00, mesmo que o dia da semana tenha outro horário.</p>
    ${holidays.length ? holidays.map((h) => `<div class="row" style="margin:6px 0"><span>${fmtDateBR(h.date)} · ${h.open ? h.start_time + '–' + h.end_time : 'Fechado'}</span><button class="ghost small" data-del-hol="${h.date}">Remover</button></div>`).join('') : '<p class="muted">Nenhum feriado cadastrado.</p>'}
    <label>Adicionar feriado</label><input id="new-hol-date" type="date">
    <div style="height:10px"></div><button id="btn-add-hol">Adicionar feriado (10:00–14:00)</button>`;
  $('#btn-save-sch').addEventListener('click', async () => {
    const s = session.get();
    const days = b.schedule.map((d, i) => ({
      weekday: d.weekday,
      open: $(`[data-sch-open="${i}"]`).value === '1',
      start_time: $(`[data-sch-start="${i}"]`).value || '00:00',
      end_time: $(`[data-sch-end="${i}"]`).value || '00:00',
    }));
    await api(`/api/barbers/${s.barber_id}/schedule`, { method: 'PUT', headers: proHeaders(), body: JSON.stringify({ days }) });
    await refreshPro();
    alert('Horários salvos.');
  });
  el.querySelectorAll('[data-del-hol]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const s = session.get();
      await api(`/api/barbers/${s.barber_id}/holidays/${btn.dataset.delHol}`, { method: 'DELETE', headers: proHeaders() });
      await refreshPro();
    })
  );
  $('#btn-add-hol').addEventListener('click', async () => {
    const s = session.get();
    const date = $('#new-hol-date').value;
    if (!date) return alert('Escolha a data do feriado.');
    await api(`/api/barbers/${s.barber_id}/holidays`, {
      method: 'POST', headers: proHeaders(),
      body: JSON.stringify({ date, start_time: '10:00', end_time: '14:00', open: 1 }),
    });
    await refreshPro();
    alert('Feriado adicionado: 10:00–14:00.');
  });
}
function renderProProfile() {
  const el = $('#pro-profile');
  const b = window._pro;
  el.innerHTML = `
    <h3>Perfil</h3>
    <label>Nome da barbearia</label><input id="prof-shop" value="${esc(b.shop_name)}">
    <label>Seu nome</label><input id="prof-barber" value="${esc(b.barber_name)}">
    <label>Instagram (sem @)</label><input id="prof-ig" value="${esc(b.instagram)}">
    <label>Chave Pix (para receber pagamento)</label><input id="prof-pix" value="${esc(b.pix_key || '')}" placeholder="Ex.: telefone, e-mail ou chave aleatória">
    <p class="muted">Se preencher, o cliente vê sua chave Pix e o código copia e cola depois de marcar — e você confirma o pagamento na mão quando o dinheiro cair. Use de preferência telefone, e-mail ou chave aleatória; evite CPF.</p>
    <h3>Patrão (dono da barbearia) — para o rateio 50/50 do caixa</h3>
    <label>Nome do patrão</label><input id="prof-owner-name" value="${esc(b.owner_name || '')}" placeholder="Ex.: nome do dono">
    <label>Chave Pix do patrão</label><input id="prof-owner-pix" value="${esc(b.owner_pix_key || '')}" placeholder="Pix do patrão para receber os 50% dele">
    <p class="muted">No fechamento do caixa, metade do total vai para você e metade para o patrão, na chave Pix dele.</p>
    <div style="height:10px"></div>
    <button id="btn-save-prof">Salvar perfil</button>
    <h3>Trocar chave de acesso</h3>
    <label>Nova chave</label><input id="prof-key" type="password" placeholder="Mínimo 4 caracteres">
    <div style="height:10px"></div>
    <button class="ghost" id="btn-change-key">Trocar chave</button>`;
  $('#btn-save-prof').addEventListener('click', async () => {
    const s = session.get();
    await api(`/api/barbers/${s.barber_id}/profile`, {
      method: 'PUT', headers: proHeaders(),
      body: JSON.stringify({ shop_name: $('#prof-shop').value.trim(), barber_name: $('#prof-barber').value.trim(), instagram: $('#prof-ig').value.trim(), pix_key: $('#prof-pix').value.trim(), owner_name: $('#prof-owner-name').value.trim(), owner_pix_key: $('#prof-owner-pix').value.trim() }),
    });
    await refreshPro();
    alert('Perfil salvo.');
  });
  $('#btn-change-key').addEventListener('click', async () => {
    const s = session.get();
    const nk = $('#prof-key').value;
    await api(`/api/barbers/${s.barber_id}/change-key`, { method: 'POST', headers: proHeaders(), body: JSON.stringify({ new_access_key: nk }) });
    session.set({ barber_id: s.barber_id, access_key: nk });
    alert('Chave trocada. Guarde a nova chave.');
  });
}
async function refreshPro() {
  const s = session.get();
  const data = await api(`/api/barbers/${s.barber_id}/login`, { method: 'POST', headers: proHeaders(), body: JSON.stringify({}) });
  window._pro = data.barber;
  renderAgenda();
  renderCash();
  renderProServices();
  renderProSchedule();
  renderProProfile();
}

// ---------- Navegação ----------
$('#btn-my-booking').addEventListener('click', () => { $('#lookup-result').innerHTML = ''; show('#view-mine'); });
$('#btn-pro').addEventListener('click', () => { session.get() ? openPro() : show('#view-login'); });
$('#btn-register').addEventListener('click', () => show('#view-register'));
$$('[data-back]').forEach((b) => b.addEventListener('click', () => show('#view-home')));

loadHome().catch((e) => { $('#barber-list').innerHTML = `<p style="color:#ff6b6b">${esc(e.message)}</p>`; });
