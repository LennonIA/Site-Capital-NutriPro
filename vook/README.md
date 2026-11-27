# Vook

Sua história abre portas. Vook Empregos, Vook Freelance e Vook Serviços usam a mesma conta profissional e compartilham o Vook ID. A identidade visual usa o logótipo fornecido para a Vook.

## Rodar a demonstração

Extraia o ZIP, entre na pasta Vook e execute com Python 3.11 ou posterior.

Linux ou macOS:

```sh
VOOK_DEMO=1 VOOK_DB=vook-demo.sqlite python app.py
```

PowerShell:

```powershell
$env:VOOK_DEMO = "1"
$env:VOOK_DB = "vook-demo.sqlite"
python app.py
```

Abra http://127.0.0.1:8000. Use os botões de entrada para contas fictícias de Empresa, Profissional e Administração. Abra cada área em um perfil separado do navegador ou alterne as contas. Recarregue a página quando trocar de conta ou quando outra pessoa executar uma ação da qual você depende. As demandas de demonstração são criadas nas próximas horas a partir da primeira inicialização do banco. Para renovar a demonstração sem apagar seu histórico, escolha outro arquivo de banco.

Para migrar um SQLite anterior do TrampGo, pare o servidor antigo, faça backup do banco e use uma cópia em `VOOK_DB`. As tabelas novas são criadas na inicialização. IDs, perfis, contas, vagas e processos existentes são mantidos. O cookie da Vook é independente, portanto entre novamente. Vagas anteriores, inclusive as urgentes, aparecem no fluxo anterior em Vook Empregos. Use a nova categoria para cadastrar demandas com agenda e condições estruturadas.

## Exercitar Vook Freelance

1. Como profissional, abra **Vook ID**, salve o perfil com visibilidade ativa e habilite Freelance e Radar. Informe a região, os valores desejados e períodos em que pode trabalhar. Para demandas nas próximas 24 horas, você pode ativar disponibilidade imediata.
2. Como empresa, selecione **Vook Freelance** e publique uma demanda. Informe função, cidade, região, valor, unidade, período, condições e modalidade declarada. O sistema aceita demandas futuras de até sete dias.
3. Abra **Banco de talentos** com Vook Freelance selecionado e escolha a demanda. Convide alguém com agenda compatível. O profissional também pode manifestar interesse diretamente na demanda. Os convites e recomendações são registrados no Vook Radar.
4. Em **Seleções**, a empresa confirma o envio das condições publicadas. Em **Minhas seleções**, o profissional aceita as condições e confirma o agendamento. O sistema bloqueia agendamentos sobrepostos.
5. Cada parte pode confirmar a realização após o término. Somente a segunda confirmação conclui a experiência e abre a avaliação. Até o início, um cancelamento reabre a demanda caso ela já estivesse preenchida. Registros de ocorrência, denúncia e contestação seguem para moderação.
6. A avaliação fica disponível por 14 dias e aparece após os dois envios ou o fim do prazo. O Vook ID diferencia o histórico por função e a reputação geral, Freelance e Serviços. A média consolidada exige três avaliadores independentes.
7. Depois de trabalhar com a pessoa, a empresa pode montar uma equipe no banco de talentos ou usar **Recontratar com novas datas** na experiência concluída. O profissional pode acompanhar a empresa e identificar novas demandas compatíveis no Radar.
8. Em **Indicadores**, acompanhe demandas abertas, pessoas compatíveis, convites, agendamentos, conclusões, preenchimento, recontratações e avaliações. O tempo médio começa na publicação da demanda e termina no agendamento.

Vook Serviços usa o mesmo fluxo com as opções Autônomo, MEI e Pessoa jurídica. Vook Empregos mantém candidaturas, entrevistas, propostas e contratação formal.

## Integrações e regras

- **Vook Match** calcula compatibilidade explicável. A base é função (35), competências (25), cidade (15), região (5), remuneração (10) e agenda (10). Busca ativa e recomendações do Radar verificam interesse na modalidade, cidade, função, visibilidade e disponibilidade. A reputação fica fora da pontuação. Distância e horários de interesse podem ser registrados. Distâncias reais por rota e recomendações por geolocalização dependem de uma futura integração de mapas.
- **Vook Scan** aceita PDF, PNG e JPG até 1 MB para revisão humana. O documento é acessível apenas à conta proprietária e à administração. A abertura é auditada. O titular pode remover a evidência. Use somente dados fictícios enquanto o ambiente for local. A demonstração armazena arquivos no SQLite, sem OCR, validação com fonte oficial, antivírus ou criptografia própria dos arquivos.
- **Selos** são calculados a partir de categorias de evidência aprovadas, experiências concluídas e avaliações elegíveis. A administração controla período e amostra. Vook Verificado indica aprovação manual de uma evidência de identidade. Experiência comprovada exige CTPS ou contrato aprovado. Os selos de reputação exigem histórico recente com empresas ou avaliadores independentes. Nenhum selo participa do matching.
- **Vook Radar** funciona como caixa de alertas interna. Convites, mudanças de etapa, conclusão, revisão de evidências e resposta a registros geram alertas. O protótipo usa atualização sob demanda. A autorização de recomendações pode ser alterada no Vook ID.
- **Administração** permite revisar evidências, tratar ocorrências e contestações, definir regras de selos, gerenciar catálogo e editar planos. Profissionais têm acesso gratuito. Valores e condições de planos empresariais ficam registrados para integrar assinaturas, publicações e pacotes quando houver provedor autorizado.
- **Implantação** exige servidor de produção com HTTPS, controle de tráfego e autenticação reforçada, armazenamento protegido e verificação de uploads, política de retenção, backups, canal de direitos dos titulares e revisão da auditoria. SQLite e as contas fictícias destinam-se a demonstração local. IA generativa, OCR, notificações por WhatsApp/e-mail/push e faturamento de empresas continuam como integrações futuras. A Vook exibe valores da demanda e as partes acertam a remuneração entre si.

## Pontos de revisão jurídica antes de um piloto comercial

- Validar os casos admitidos para cada modalidade, os textos de oferta e os mecanismos de moderação. A CLT define vínculo por elementos da relação efetiva. Trabalho temporário na Lei 6.019 envolve contratação pela empresa de trabalho temporário. Para essa opção ainda é preciso validar o credenciamento da agência e os requisitos do fluxo. [CLT, art. 3º](https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm) · [Lei 6.019, art. 2º](https://www.planalto.gov.br/ccivil_03/leis/l6019compilado.htm)
- Validar finalidade, necessidade, base legal, acesso e retenção para CTPS, identidade e contratos. Revisar informações de terceiros, procedimento de contestação e direitos dos titulares antes de receber evidências reais. [LGPD, arts. 6º e 18](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)

## Testes

```sh
python test_flow.py
python test_flow.py --gigs
node --check web/app.js
node --check web/gigs-ui.js
```

O primeiro teste percorre a contratação por Empregos. O segundo percorre publicação, Radar, compatibilidade, convite, condições, agendamento, bloqueio de conflito, realização bilateral, avaliações, equipes, recontratação, cancelamento, documentos e moderação. Ambos sobem um servidor real e usam bancos SQLite temporários. O roteiro opcional de Empregos em navegador está em `python test_flow.py --browser` e requer Playwright com Chromium instalado.
