/* Capital Nutri — painel de currículos (requer autenticação no servidor). */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let rows = [], statuses = [], total = 0;
  const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 3000); };

  // Mensagens prontas (envio sempre manual: o botão só abre o WhatsApp com o texto preenchido).
  const MSG = {
    'Primeiro contato': (c) => `Olá, ${first(c)}! Tudo bem? Aqui é da Capital Nutri. Recebemos seu currículo para ${c.cargos[0] || 'uma vaga'} e gostaríamos de conversar com você. Podemos falar agora?`,
    'Convite para entrevista': (c) => `Olá, ${first(c)}! Aqui é da Capital Nutri. Temos uma oportunidade de ${c.cargos[0] || 'trabalho'} e gostaríamos de convidar você para uma conversa. Qual dia e horário ficam melhores para você?`,
    'Pedir informações': (c) => `Olá, ${first(c)}! Aqui é da Capital Nutri. Para avançar com sua candidatura, pode me confirmar sua disponibilidade de horário e há quanto tempo atua como ${c.cargos[0] || 'na função'}?`,
    'Banco de talentos': (c) => `Olá, ${first(c)}! Aqui é da Capital Nutri. Seu currículo continua no nosso banco de talentos. Você ainda está buscando oportunidade como ${c.cargos[0] || 'na sua área'}?`,
    'Agradecimento': (c) => `Olá, ${first(c)}! Obrigado pelo interesse na Capital Nutri. Neste momento não seguiremos com sua candidatura, mas manteremos seu currículo para futuras oportunidades. Sucesso!`,
  };
  const first = (c) => String(c.nome).split(' ')[0];
  const wa = (c, key) => `https://wa.me/55${c.whatsapp}?text=${encodeURIComponent(MSG[key](c))}`;

  function render() {
    const count = (f) => rows.filter(f).length;
    $('#kpis').innerHTML = [['No banco', total], ['Novos', count((c) => c.status === 'novo')], ['Disponível imediato', count((c) => c.imediato)], ['Exibidos', rows.length]]
      .map(([k, v]) => `<div class="kpi"><span>${k}</span><strong>${v}</strong></div>`).join('');
    $('#cards').innerHTML = rows.length ? rows.map((c) => `
      <article class="cand" data-id="${esc(c.id)}">
        <div><h3>${esc(c.nome)}</h3>
          <small>${esc(c.cidade)}${c.uf ? '/' + esc(c.uf) : ''} · ${c.anos !== null && c.anos !== undefined ? esc(c.anos) + ' ano(s) de experiência' : 'experiência não informada'} · ${new Date(c.criado_em).toLocaleDateString('pt-BR')} · ${esc(c.id)}</small></div>
        <div class="tags">${(c.cargos || []).map((r) => `<span>${esc(r)}</span>`).join('')}${c.imediato ? '<span class="flag">Imediato</span>' : ''}${c.temporario ? '<span class="flag">Temporário</span>' : ''}${c.banco_talentos ? '<span class="flag">Banco de talentos</span>' : ''}</div>
        ${c.empresas ? `<small><b>Já trabalhou em:</b> ${esc(c.empresas)}</small>` : ''}
        ${c.resumo ? `<small><b>Experiência:</b> ${esc(c.resumo)}</small>` : ''}
        <small>WhatsApp ${esc(c.whatsapp)}${c.email ? ' · ' + esc(c.email) : ''}</small>
        <div class="actions">
          <select class="msg" aria-label="Mensagem pronta">${Object.keys(MSG).map((k) => `<option>${k}</option>`).join('')}</select>
          <a class="btn btn-primary btn-sm send" target="_blank" rel="noopener" href="${wa(c, 'Primeiro contato')}">Chamar no WhatsApp</a>
          ${c.tem_arquivo ? `<a class="btn btn-ghost btn-sm" href="/api/admin/curriculos/${esc(c.id)}/arquivo">Baixar currículo</a>` : ''}
          <select class="status" aria-label="Status">${statuses.map((s) => `<option ${s === c.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <button class="btn btn-ghost btn-sm danger del" type="button">Excluir</button>
          <textarea rows="2" class="notes" placeholder="Notas internas">${esc(c.notas)}</textarea>
        </div>
      </article>`).join('') : '<p>Nenhum candidato encontrado.</p>';
  }

  async function load() {
    const p = new URLSearchParams({ q: $('#q').value, status: $('#f-status').value });
    try {
      const r = await fetch(`/api/admin/curriculos?${p}`);
      if (!r.ok) throw new Error(`Erro ${r.status}`);
      const d = await r.json();
      rows = d.candidatos; statuses = d.statuses; total = d.total;
      if ($('#f-status').options.length === 1) statuses.forEach((s) => $('#f-status').add(new Option(s, s)));
      $('#interp').textContent = d.interpretado.length ? `Entendi: ${d.interpretado.join(' · ')}` : '';
      const ig = $('#ignored');
      ig.hidden = !d.ignorados.length;
      ig.textContent = d.ignorados.length ? `Ignorei "${d.ignorados.join(', ')}": a busca não usa critérios pessoais como idade, sexo, religião ou aparência. Filtre por função, experiência, cidade e disponibilidade.` : '';
      $('#csv').href = `/api/admin/curriculos.csv?${p}`;
      render();
    } catch (e) { $('#cards').innerHTML = `<p>Não foi possível carregar (${esc(e.message)}). Confira se o SQL do banco de currículos foi executado no Supabase.</p>`; }
  }

  async function call(id, method, data) {
    const r = await fetch(`/api/admin/curriculos/${encodeURIComponent(id)}`, { method, headers: { 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw new Error(d.error || 'Falha ao salvar');
    return d;
  }

  $('#search').addEventListener('submit', (e) => { e.preventDefault(); load(); });
  $('#f-status').addEventListener('change', load);
  document.addEventListener('change', async (e) => {
    const card = e.target.closest('.cand'); if (!card) return;
    const c = rows.find((x) => x.id === card.dataset.id);
    if (e.target.matches('select.msg')) card.querySelector('a.send').href = wa(c, e.target.value);
    if (e.target.matches('select.status')) { try { Object.assign(c, (await call(c.id, 'PATCH', { status: e.target.value })).candidato); toast('Status atualizado.'); } catch (x) { toast(x.message); } }
  });
  document.addEventListener('focusout', async (e) => {
    const card = e.target.closest('.cand'); if (!card || !e.target.matches('textarea.notes')) return;
    const c = rows.find((x) => x.id === card.dataset.id);
    if (e.target.value === c.notas) return;
    try { Object.assign(c, (await call(c.id, 'PATCH', { notas: e.target.value })).candidato); toast('Notas salvas.'); } catch (x) { toast(x.message); }
  });
  document.addEventListener('click', async (e) => {
    const del = e.target.closest('.del');
    if (del) {
      const card = del.closest('.cand'); const c = rows.find((x) => x.id === card.dataset.id);
      if (!confirm(`Excluir ${c.nome} e o arquivo do currículo? Não dá para desfazer.`)) return;
      try { await call(c.id, 'DELETE'); toast('Excluído.'); load(); } catch (x) { toast(x.message); }
    }
  });
  $('#purge').addEventListener('click', async () => {
    if (!confirm('Apagar todos os currículos com prazo de guarda vencido (12 meses; 24 para quem entrou no banco de talentos)?')) return;
    const r = await fetch('/api/admin/curriculos/purge', { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    toast(d.ok ? `${d.removidos} currículo(s) apagado(s).` : 'Falha ao apagar.'); load();
  });
  $('#copy-link').addEventListener('click', async () => {
    const url = `${location.origin}/curriculo`;
    try { await navigator.clipboard.writeText(url); toast(`Link copiado: ${url}`); } catch { prompt('Copie o link:', url); }
  });
  load();
})();
