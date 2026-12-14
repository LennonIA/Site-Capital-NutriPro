/* DADOS DE DEMONSTRAÇÃO — fictícios, só para validar a interface. Nada aqui é real nem é gravado.
   Na versão conectada, estes dados virão do banco (tabelas central_*) conforme as permissões do usuário. */
window.CN_DEMO = (function () {
  var ref = new Date(2026, 11, 14); // data de referência da demonstração
  var months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  var fin = [
    [21000, 20500, 19800, 0], [22500, 22000, 21200, 0], [20800, 20800, 20800, 0], [23500, 23000, 22400, 0], [24000, 24000, 23100, 0], [22000, 22000, 22000, 0],
    [25500, 25500, 24800, 0], [24800, 24800, 24800, 0], [26200, 26200, 25100, 0], [27000, 27000, 25900, 0], [26500, 26500, 24900, 0], [27500, 14200, 9800, 0]
  ].map(function (r, i) { return { m: i, nome: months[i], contratado: r[0], faturado: r[1], recebido: r[2] }; });
  var clientes = [
    { id: 'c1', nome: 'Padaria Demo A', seg: 'Padaria', resp: 'Nutri Demo 1', contrato: 4200, evo: 78, status: 'ok', visita: '2026-12-09' },
    { id: 'c2', nome: 'Restaurante Demo B', seg: 'Restaurante', resp: 'Nutri Demo 2', contrato: 3500, evo: 64, status: 'ok', visita: '2026-12-11' },
    { id: 'c3', nome: 'Lanchonete Demo C', seg: 'Lanchonete', resp: 'Nutri Demo 1', contrato: 2200, evo: 41, status: 'warn', visita: '2026-11-20' },
    { id: 'c4', nome: 'Mercado Demo D', seg: 'Supermercado', resp: 'Nutri Demo 3', contrato: 5200, evo: 55, status: 'ok', visita: '2026-12-02' },
    { id: 'c5', nome: 'Indústria Demo E', seg: 'Indústria', resp: 'Nutri Demo 2', contrato: 6100, evo: 33, status: 'bad', visita: '2026-10-28' },
    { id: 'c6', nome: 'Pastelaria Demo F', seg: 'Pastelaria', resp: 'Nutri Demo 3', contrato: 1800, evo: 71, status: 'ok', visita: '2026-12-12' },
    { id: 'c7', nome: 'Padaria Demo G (nova loja)', seg: 'Padaria', resp: 'Nutri Demo 1', contrato: 3000, evo: 22, status: 'warn', visita: '2026-12-05' }
  ];
  function d(y, m, dd) { return new Date(y, m - 1, dd).toISOString().slice(0, 10); }
  var parcelas = [
    { id: 'p1', cli: 'c1', contrato: 'CT-DEMO-01', valor: 4200, venc: d(2026, 12, 5), pago: true },
    { id: 'p2', cli: 'c2', contrato: 'CT-DEMO-02', valor: 3500, venc: d(2026, 12, 10), pago: true },
    { id: 'p3', cli: 'c3', contrato: 'CT-DEMO-03', valor: 2200, venc: d(2026, 12, 8), pago: false },
    { id: 'p4', cli: 'c4', contrato: 'CT-DEMO-04', valor: 5200, venc: d(2026, 12, 20), pago: false },
    { id: 'p5', cli: 'c5', contrato: 'CT-DEMO-05', valor: 6100, venc: d(2026, 11, 25), pago: false },
    { id: 'p6', cli: 'c6', contrato: 'CT-DEMO-06', valor: 1800, venc: d(2026, 12, 28), pago: false },
    { id: 'p7', cli: 'c7', contrato: 'CT-DEMO-07', valor: 3000, venc: d(2027, 1, 5), pago: false },
    { id: 'p8', cli: 'c5', contrato: 'CT-DEMO-05', valor: 6100, venc: d(2026, 10, 25), pago: false }
  ];
  var alertas = [
    { id: 'a1', p: 1, t: 'Parcela vencida há mais de 30 dias', cli: 'c5', d: 'Indústria Demo E: 2 parcelas em aberto (R$ 12.200). Ação sugerida: contato da direção.', tag: 'Financeiro' },
    { id: 'a2', p: 1, t: 'Cliente sem visita há 45 dias', cli: 'c5', d: 'Última visita registrada em 28/10. A frequência contratada é quinzenal.', tag: 'Operação' },
    { id: 'a3', p: 2, t: 'Evolução abaixo da meta', cli: 'c3', d: 'Lanchonete Demo C está em 41% contra meta de 60% neste trimestre.', tag: 'Evolução' },
    { id: 'a4', p: 2, t: 'Contrato vence em 38 dias', cli: 'c1', d: 'CT-DEMO-01 vence em 21/01/2027. Renovação não é considerada receita garantida.', tag: 'Contratos' },
    { id: 'a5', p: 3, t: 'Treinamento pendente da equipe', cli: 'c7', d: 'Treinamento de integração agendado ainda sem data confirmada.', tag: 'Treinamento' }
  ];
  var capital = [
    { cli: 'c1', desc: 'Redução de perdas na produção de pães', comprovada: 4800, estimada: 0 },
    { cli: 'c2', desc: 'Padronização de porções no buffet', comprovada: 3100, estimada: 900 },
    { cli: 'c4', desc: 'Correção de precificação (fichas técnicas)', comprovada: 0, estimada: 5200 },
    { cli: 'c6', desc: 'Controle de validade e desperdício', comprovada: 1700, estimada: 0 }
  ];
  // Plano Diretor Estratégico: capítulo e itens INFORMADOS PELA DIREÇÃO (não são dados fictícios). Outros capítulos serão cadastrados depois.
  var pde = [{ id: 'cap1', titulo: 'Capítulo 1 — Identidade e direcionamento estratégico', itens: [
    { t: 'Visão 2030', s: 'aprovado' }, { t: 'Ambições estratégicas', s: 'aprovado' }, { t: 'Propósito empresarial', s: 'aprovado' }, { t: 'Missão empresarial', s: 'aprovado' },
    { t: 'Valores, cultura e filosofia de atendimento', s: 'aprovado' }, { t: 'Posicionamento de mercado', s: 'aprovado' }, { t: 'Diferencial competitivo', s: 'aprovado' }] }];
  return { pde: pde, ref: ref, months: months, fin: fin, clientes: clientes, parcelas: parcelas, alertas: alertas, capital: capital, metas: { minima: 300000, boa: 500000, alvo: 700000 } };
})();
