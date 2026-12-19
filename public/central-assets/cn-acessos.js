/* Gestão de acessos (somente Direção). Textos vindos do servidor entram sempre como texto, nunca como HTML. */
(function () {
  'use strict';
  var err = document.getElementById('cn-err'), box = document.getElementById('cn-pwbox'), list = document.getElementById('cn-ulist'), papeis = {};
  function api(route, method, body) {
    return fetch('/api/central/' + route, { method: method, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = '/central/login'; } return r.json(); });
  }
  function el(t, cls, txt) { var n = document.createElement(t); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  function showPw(nome, senha) {
    box.hidden = false; box.textContent = '';
    box.appendChild(el('p', null, 'Senha provisória de ' + nome + ' (aparece só agora — anote e entregue com segurança):'));
    var code = el('code', 'cn-pw', '••••••••••••'), olho = el('button', 'cn-btn', 'Mostrar senha'); olho.type = 'button'; var vis = false;
    olho.onclick = function () { vis = !vis; code.textContent = vis ? senha : '••••••••••••'; olho.textContent = vis ? 'Ocultar senha' : 'Mostrar senha'; };
    box.appendChild(code); box.appendChild(olho);
  }
  function act(body, msg) {
    err.textContent = '';
    if (msg && !confirm(msg)) return;
    api('usuarios', 'POST', body).then(function (j) {
      if (!j.ok) { err.textContent = j.error || 'Não foi possível concluir.'; return; }
      if (j.senhaProvisoria) showPw((j.perfil && j.perfil.nome) || 'a pessoa', j.senhaProvisoria);
      load();
    });
  }
  function load() {
    api('usuarios', 'GET').then(function (j) {
      if (!j.ok) { err.textContent = j.error || 'Sem permissão.'; return; }
      papeis = j.papeis;
      var sel = document.getElementById('cn-papel');
      if (!sel.options.length) Object.keys(papeis).forEach(function (k) { var o = el('option', null, papeis[k]); o.value = k; sel.appendChild(o); });
      sel.value = 'nutricionista';
      list.textContent = '';
      j.usuarios.forEach(function (u) {
        var row = el('div', 'cn-urow' + (u.ativo ? '' : ' off'));
        var info = el('div', 'cn-uinfo'); info.appendChild(el('b', null, u.nome));
        info.appendChild(el('small', null, u.usuario + ' · ' + (u.cargo || '') + ' · ' + u.papelNome + (u.ativo ? '' : ' · DESATIVADO') + (u.trocarSenha ? ' · aguardando 1º acesso' : '')));
        row.appendChild(info);
        var btns = el('div', 'cn-ubtns');
        var b1 = el('button', 'cn-btn', 'Nova senha'); b1.type = 'button';
        b1.onclick = function () { act({ acao: 'redefinir_senha', id: u.id }, 'Gerar nova senha provisória para ' + u.nome + '? A senha atual deixa de valer.'); };
        var b2 = el('button', 'cn-btn', u.ativo ? 'Desativar' : 'Reativar'); b2.type = 'button';
        b2.onclick = function () { act({ acao: u.ativo ? 'desativar' : 'ativar', id: u.id }, u.ativo ? 'Desativar o acesso de ' + u.nome + '?' : null); };
        btns.appendChild(b1); btns.appendChild(b2); row.appendChild(btns); list.appendChild(row);
      });
    });
  }
  document.getElementById('cn-new').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target;
    err.textContent = ''; box.hidden = true;
    api('usuarios', 'POST', { acao: 'criar', nome: f.nome.value, usuario: f.usuario.value, cargo: f.cargo.value, papel: f.papel.value }).then(function (j) {
      if (!j.ok) { err.textContent = j.error || 'Não foi possível criar.'; return; }
      showPw(j.perfil.nome, j.senhaProvisoria); f.reset(); load();
    });
  });
  load();
})();
