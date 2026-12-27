# Monetização 69 BABO · banco de ensaio
O candidato SQL `supabase-beta-monetizacao.sql` é somente para o Supabase Beta `qbqwppcpihcunmdbcodv`. Não possui chave, chamada ao provedor, crédito de moedas, pagamento real ou renovação automática. A trilha financeira contém apenas confirmações de laboratório.

## Preparação e publicação segura
1. Verifique o identificador do projeto no painel/conector e a existência de `beta_internal.invites`, `beta_internal.rtc_pair_release`, `beta_internal.payout_lab_creators`, `public.profiles`, `auth.sessions` e `auth.mfa_factors`. Não exponha `monetizacao_beta` na API. O papel de migração deve possuir `BYPASSRLS`, pois as tabelas privadas usam RLS forçada e todo acesso é mediado pelas funções.
2. Em uma única transação, após verificar o alvo e permissões, execute `SET LOCAL babo.monetizacao_beta_target = 'qbqwppcpihcunmdbcodv';`, depois o candidato. O marcador é uma proteção operacional adicional e **não autentica o projeto por si só**. A presença de `babo_internal` ou da tabela oficial de saques bloqueia a aplicação. A migração é aditiva e deixa `monetizacao_beta.mon_release.enabled=false`. Ainda que as rotas cheguem à API, os pedidos, administração, benefícios e a confirmação não funcionam fechados. O catálogo, só para os convidados ativos, sinaliza planos indisponíveis.
3. Verifique ACLs, gate e permissões sem movimentação. Para ensaio isolado, use exclusivamente contas Beta convidadas e dados fictícios. Boost exige conta Beta própria com perfil e registro verificado do laboratório de criadores; não promova um participante real como efeito colateral do teste. Se não houver criador de teste verificado, o Boost hospedado permanece indisponível até provisionamento controlado. Não altere o banco oficial.
4. Para fechar, volte o gate para `false`; catálogo passa a inativo, confirmação e compras são recusadas, sem excluir pedidos ou auditoria.

## Regras de laboratório
- Ads usa nome textual da marca (sem HTML, rastreamento, arquivo remoto ou clique); preço inclui um período e a publicação espera revisão humana mesmo após confirmação. O prazo começa na aprovação. Sem classificação de formatos premium ainda não definidos: os dois patrocínios superiores usam **30 dias para este ensaio**, não promessa comercial.
- Boost publica somente o perfil do comprador Beta apto. Mostra `@perfil` atual, termina por regra de consulta automaticamente e deixa de aparecer se o criador perder a condição de elegibilidade. Um período por vez; o prazo começa após confirmação.
- VIP Gold/Diamond expira após um mês de calendário na zona de Brasília. Renovação é outro pedido manual, disponível quando expira o plano ativo. Um plano de cada vez sem sobreposição, compra recorrente ou liberação de mídia privada. Ocultar Ads é aplicado ao obter posicionamentos para o visitante com VIP válido; Boost patrocinado permanece um posicionamento separado.
- O RPC de confirmação aceita apenas papel de serviço, referência `QA-…`, valor inteiro exatamente igual ao pedido e um identificador de sessão de administrador Beta com MFA vigente. O Edge valida a sessão do operador de forma autenticada e repassa ao RPC o ator/sessão derivados do token autenticado, jamais dados indicados pelo cliente. Sem reuso da referência, crédito em carteira ou integração de produção.
- O relatório administrativo agrupa pedidos, confirmações, centavos simulados e ativos por modalidade. Soma de centavos simulados é bruta histórica: revogar direito não constitui estorno. Nenhum campo deve ser mostrado como receita real. As alterações administrativas exigem convite ativo com autorização de moderação, AAL2 e sessão válida com fator verificado.

## Teste isolado
`npm install --prefix /tmp/69-babo-qa --no-audit --no-fund @electric-sql/pglite@0.6.4`, depois:

```sh
PGLITE_MODULE=/tmp/69-babo-qa/node_modules/@electric-sql/pglite/dist/index.js node --test tests/beta-monetizacao-db.test.mjs
```

O executor cria banco temporário que não se conecta à instância Beta. As verificações de autenticação usam o contrato de funções e tabelas do Supabase com identidades fictícias. O ensaio local não prova entrega via PostgREST/Edge, integração de pagamento, ou concorrência em múltiplas instâncias.
