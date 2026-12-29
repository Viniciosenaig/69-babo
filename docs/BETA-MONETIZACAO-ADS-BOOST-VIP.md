# 69 BABO · Ads, Boost e VIP no Beta fechado

Esta alteração não usa a carteira de moedas para liquidar pedidos. O catálogo usa
centavos inteiros e o backend registra pedidos e liquidações **simulados**
separados por modalidade. O split existente de criador/plataforma continua intacto.
Nunca enviar o segredo de serviço ao navegador, criar QR cobrável, chamar o
Mercado Pago ou habilitar cartões neste fluxo.

| Oferta | Valor | Período de ensaio |
|---|---:|---|
| Ads Semanal | R$ 99,90 | 7 dias |
| Ads Mensal | R$ 399,90 | 30 dias |
| Ads Premium | R$ 799,90 | 30 dias, apenas no ensaio |
| Patrocinador oficial | R$ 1.499,90 | 30 dias, apenas no ensaio |
| Boost | R$ 9,90 / 24,90 / 49,90 / 149,90 | 1 / 3 / 7 / 30 dias |
| VIP Gold | R$ 19,90 | 1 mês |
| VIP Diamond | R$ 39,90 | 1 mês |

A validade comercial dos dois últimos Ads precisa ser definida antes de oferta
pública. O VIP tem renovação manual; não há cobrança em segundo plano. Não
adquire acesso a conteúdo privado nem oferece presentes gratuitamente.
Boost amplia a exposição etiquetada, sem promessa de seguidores ou vendas.
Ads aceita somente título de demonstração, sem imagens, rastreadores ou links externos.

## Homologação

- Entrar com convite na sessão correta do Beta. Abrir a central de monetização
  pelo link na carteira de teste. Criar um pedido para ensaio.
- Usar uma sessão administrativa de Beta com MFA. O processamento exige
  capacidade administrativa no banco e uma credencial de serviço mantida
  exclusivamente na função Edge.
- Na central administrativa, simular o pagamento. Ads pago só entra na vitrine
  após revisão; Boost/VIP conferem validade calculada no servidor. A vitrine
  separa “Patrocinado” e “Perfil impulsionado”. VIP ativo remove patrocínio
  empresarial da sessão e apresenta o selo de seu nível. A concessão do
  benefício não inclui entrega de vídeo, chat privado ou moeda.
- Repetir confirmação, valor divergente, conta errada, expiração e revogação.
  Conferir pedido, concessão e total simulado, não apenas mudança visual.
- Animação de entrada em LIVE, nome/moldura personalizados em perfis
  públicos e resgate de presentes exclusivos exigem integração no respectivo
  fluxo real e homologação. Nenhum fluxo comercial é liberado por este código.

A função Edge requer o Supabase Beta exato e o segredo de configuração
`BABO_MONETIZATION_SIM_ENABLED=true`, além das credenciais do próprio projeto.
Não gravar o segredo no GitHub nem implantá-la na produção. Enquanto o suporte a
simulações não estiver configurado, a função recusa o pedido. No Cloudflare,
publicar apenas o serviço Beta e verificar o HTML, a API e o login nas sessões
independentes. Preserve a versão oficial em todas as etapas.

## Recuperação de pedido incerto na candidata Aurora

Antes de chamar a criação simulada, a interface guarda o UUID, código, centavos e identificação fictícia da campanha (quando houver) no armazenamento de sessão da mesma aba, separado por conta. Se a resposta for perdida, voltar ou recarregar não cria novo pedido: somente a repetição explicitamente confirmada do mesmo plano, valor e nome retorna ao RPC idempotente. Outros planos ficam pausados, inclusive quando armazenamento indisponível/corrompido ou catálogo alterado. O UUID só é liberado quando o recibo correspondente foi confirmado e a limpeza local verificada, ou depois de uma rejeição SQL definitiva do primeiro envio. Uma rejeição durante recuperação não descarta uma tentativa que pode ter sido registrada. Não há envio automático, cobrança real, troca de plano ou inclusão de dados de pagamento. Fechar a aba, limpar armazenamento, usar outro navegador/aparelho ou mudar a elegibilidade exigirá reconciliação administrativa/servidor; o armazenamento local não é um ledger comercial.

### Candidata complementar: pendências entre sessões e cancelamento

O servidor agora prevê `BM001` após consultar o UUID original e adquirir o bloqueio transacional do comprador: outro UUID não cria novo Ads não pago de mesmo plano e nome exato (após retirar espaços nas bordas), ou outro período não pago da mesma modalidade VIP/Boost. A regra vale pela janela existente de 24 horas, sem impedir campanhas realmente distintas. O UUID original continua retornando seu próprio recibo. Somente esse código específico de rejeição permite limpar uma tentativa de outro aparelho/aba e consultar o histórico; erros genéricos de uma repetição ainda preservam o UUID. Não cobre pedidos já pagos, nomes alterados, uma perda de estado anterior à implantação ou conciliação comercial com o gateway.

O administrador com MFA pode cancelar um pedido **ainda não pago** (ação separada `cancel_pending`, auditada como revogação sem pagamento); o registro e o UUID ficam preservados e não permitem confirmação tardia. Se o pagamento simulado chegar antes do cancelamento, a operação de cancelamento falha: não pode revogar um benefício pago por causa de uma interface desatualizada. Nenhuma operação movimenta moeda ou dinheiro. Alteração só se aplica ao Beta após os testes SQL, concorrência e Chromium. Atualizar exclusivamente as duas funções existentes `mon_api` e `beta_mon_admin_decide`, com verificação de projeto e da definição anterior; não reaplicar o SQL de criação integral em um banco existente.

### Candidata complementar: sessão corrente e MFA após espera concorrente

Todos os RPCs da monetização verificam se o `session_id` autenticado pertence ao usuário e ainda existe em `auth.sessions`, inclusive catálogo, histórico, benefícios e posicionamentos. Uma sessão apagada/revogada, ausente, de outra conta ou com `not_after` vencido não basta para consultar ou alterar pedidos. Na criação, após adquirir o bloqueio do comprador, a função revisita a sessão e mantém o bloqueio compartilhado da linha durante a alteração; decisões administrativas e confirmação Edge também repetem a verificação do administrador, do MFA verificado e da validade após adquirir o bloqueio do comprador. A sessão do comprador não é confundida com a sessão do moderador. Não revoga sessões existentes, não exige fator adicional de membros comuns, não altera permissões, preços, dados ou pagamentos. A proteção complementa a validação JWT do Supabase; não substitui políticas de inatividade, expiração do token, homologação física ou controles de outros módulos. Atualizar apenas `mon_api` e `mon_confirm` no Beta após testes; incluir verificação de hash e ACL anteriores. O ensaio concorrente usa PostgreSQL descartável e revoga exclusivamente a sessão fictícia criada para o teste.

### Aurora Events: proteção de sessão, autorização administrativa e corrida (28/12/2026)

O RPC já instalado no Beta possui implementação privada e wrapper sem privilégios
e as duas chaves de monetização e Events são independentes. A agenda continua
**fechada no banco Beta em uso**; nenhuma campanha, pedido, evento ou cobrança
real é criada para verificar esta alteração. A migração incremental
`supabase-beta-aurora-events-session-guard.sql` exige o hash e ACL observados
no Beta, a agenda fechada e RLS/grants intactos. Não reaplicar o bootstrap
de Events ou abrir a chave de release no banco em uso.

Listagem e recuperação exigem sessão existente vinculada ao ator; para
agendamento, cancelamento e recuperação administrativa, o servidor revalida
sessão, fator MFA verificado e convite moderador após locks de campanha/evento
e UUID. As linhas da sessão, fator e convite ficam protegidas durante a
decisão; o relógio real limita a validade da campanha e a antecedência de cinco
minutos após espera. O UUID global é serializado mesmo entre campanhas;
repetição idêntica conserva o recibo e uso conflitante é rejeitado. Cancelar
continua possível após revogação da campanha, com histórico preservado.

Os ensaios incluem a interface, a integração existente corrigida para usar
sessões sintéticas e concorrência de transações em PostgreSQL descartável.
Não validam operação comercial, aparelhos físicos, transmissão pública,
moderação de conteúdo real ou entrega de publicidade. Não alteram preços,
benefícios, interface ou a configuração de produção.
