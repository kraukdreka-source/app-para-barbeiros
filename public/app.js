// App para Barbeiros — frontend (sem build, JS puro).
const API = (window.APP_API_BASE || '').replace(/\/$/, '');
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAYS_FULL = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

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
let booking = null; // { barber, serviceIds: [], date, slot }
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
  booking = { barber: data.barber, serviceIds: [], date: nextOpenDay(data.barber), slot: null };
  $('#book-shop').textContent = data.barber.shop_name;
  $('#book-barber').textContent = `${data.barber.barber_name} · @${data.barber.instagram}`;
  $('#book-error').textContent = '';
  $('#client-name').value = '';
  renderServices();
  renderDays();
  renderSlots();
  show('#view-book');
}
function selectedServices() {
  return booking.serviceIds.map((id) => booking.barber.services.find((s) => s.id === id)).filter(Boolean);
}
function renderServices() {
  const el = $('#book-services');
  const sel = selectedServices();
  const totalMin = sel.reduce((a, s) => a + s.duration_min, 0);
  const totalPrice = sel.reduce((a, s) => a + s.price_cents, 0);
  el.innerHTML = (booking.barber.services.map((s) =>
    `<span class="chip ${booking.serviceIds.includes(s.id) ? 'selected' : ''}" data-svc="${s.id}">${esc(s.name)} · ${s.duration_min} min · ${fmtBRL(s.price_cents)}</span>`
  ).join('') || '<p class="muted">Essa barbearia ainda não cadastrou serviços.</p>')
  + (sel.length ? `<p class="muted" style="margin-top:8px">Selecionado: ${sel.map((s) => esc(s.name)).join(' + ')} — total ${totalMin} min · ${fmtBRL(totalPrice)}</p>` : '<p class="muted" style="margin-top:8px">Toque para escolher um ou mais serviços — ex.: cabelo + barba + sobrancelha.</p>');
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
    const data = await api(`/api/barbers/${booking.barber.id}/availability?service_ids=${booking.serviceIds.join(',')}&date=${booking.date}`);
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
      body: JSON.stringify({ barber_id: booking.barber.id, service_ids: booking.serviceIds, date: booking.date, start_time: booking.slot, client_name: name }),
    });
    const b = data.booking;
    const svcNames = b.service || selectedServices().map((s) => s.name).join(' + ');
    const totalPrice = b.total_price_cents ?? selectedServices().reduce((a, s) => a + s.price_cents, 0);
    $('#confirm-code').textContent = b.code;
    $('#confirm-details').textContent =
      `${b.client_name} · ${svcNames} · ${fmtDateBR(b.date)} às ${b.start_time}–${b.end_time} · ${fmtBRL(totalPrice)} · ${booking.barber.shop_name}`;
    const msg = `Oi! Marquei um horário na ${booking.barber.shop_name}: ${svcNames}, ${fmtDateBR(b.date)} às ${b.start_time}. Meu nome é ${b.client_name} e o código é ${b.code}.`;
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
    out.innerHTML = `<div class="card" style="margin-top:10px">
      <p><strong>${esc(b.client_name)}</strong> · ${esc(b.service_name)} · ${fmtBRL(b.price_cents)}</p>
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
  ['agenda', 'services', 'schedule', 'profile'].forEach((t) =>
    $(`#pro-${t}`).classList.toggle('hidden', t !== tab.dataset.tab)
  );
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
      <table><tr><th>Horário</th><th>Cliente</th><th>Serviço</th><th>Código</th><th></th></tr>
      ${byDay[date].map((b) => `<tr class="${b.status === 'cancelada' ? 'cancelada' : ''}">
        <td>${b.start_time}</td><td>${esc(b.client_name)}</td><td>${esc(b.service_name)}</td><td>${b.code}</td>
        <td>${b.status === 'confirmada' ? `<button class="ghost small" data-cancel="${b.id}">Cancelar</button>` : 'Cancelada'}</td>
      </tr>`).join('')}</table>`).join('');
    el.querySelectorAll('[data-cancel]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        await api(`/api/barbers/${s.barber_id}/bookings/${btn.dataset.cancel}/cancel`, { method: 'POST', headers: proHeaders() });
        renderAgenda();
      })
    );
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
      body: JSON.stringify({ shop_name: $('#prof-shop').value.trim(), barber_name: $('#prof-barber').value.trim(), instagram: $('#prof-ig').value.trim() }),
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
