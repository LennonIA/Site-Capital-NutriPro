/* Capital Nutri — formulário público de currículo. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const form = $('#cv-form'), err = $('#cv-error'), btn = $('#cv-send');
  const MAX = 3 * 1024 * 1024;
  const t0 = Date.now();

  fetch('/js/profissoes.json').then((r) => r.json()).then((d) => {
    $('#cv-roles').innerHTML = d.roles.map((r) => `<option value="${r.replace(/"/g, '&quot;')}">`).join('');
  }).catch(() => {});

  const fileToB64 = (f) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => no(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(f);
  });

  const outra = $('#cv-outra');
  form.local.addEventListener('change', () => {
    const isOutra = form.local.value === '__outra';
    outra.hidden = !isOutra;
    form.cidade.required = isOutra; form.uf.required = isOutra;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const fd = new FormData(form);
    const opt = form.local.selectedOptions[0];
    let cidade, uf;
    if (!form.local.value) { err.textContent = 'Escolha a região onde você mora.'; form.local.focus(); return; }
    if (form.local.value === '__outra') {
      cidade = String(fd.get('cidade') || '').trim(); uf = String(fd.get('uf') || '').trim();
      if (!cidade || uf.length !== 2) { err.textContent = 'Informe a cidade e a UF (2 letras).'; return; }
    } else { cidade = form.local.value; uf = opt.dataset.uf; }
    const f = form.arquivo.files[0];
    if (f && f.size > MAX) { err.textContent = 'O arquivo passa de 3 MB. Envie um PDF menor ou uma foto.'; return; }
    const cargos = [fd.get('cargo1'), ...String(fd.get('cargos2') || '').split(/[,;]/)].map((s) => String(s || '').trim()).filter(Boolean);
    const body = {
      website: fd.get('website'), elapsedMs: Date.now() - t0,
      nome: fd.get('nome'), whatsapp: fd.get('whatsapp'), cidade, uf,
      cargos, anos: fd.get('anos'), empresas: fd.get('empresas'), resumo: fd.get('resumo'),
      imediato: form.imediato.checked, temporario: form.temporario.checked,
      consentimento: form.consentimento.checked, maiorIdade: form.maiorIdade.checked, bancoTalentos: form.bancoTalentos.checked,
    };
    btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      if (f) body.arquivo = { nome: f.name, dados: await fileToB64(f) };
      const r = await fetch('/api/curriculos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) {
        const first = d.fields ? Object.values(d.fields)[0] : '';
        throw new Error(first || d.error || 'Não foi possível enviar. Tente novamente.');
      }
      form.hidden = true;
      $('#cv-ok-nome').textContent = String(body.nome).split(' ')[0];
      $('#cv-ok-id').textContent = d.id;
      $('#cv-ok').hidden = false;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (ex) {
      err.textContent = ex.message;
      btn.disabled = false; btn.textContent = 'Enviar meu currículo';
    }
  });
})();
