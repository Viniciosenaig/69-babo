# 69 BABO — critérios de aceite da versão candidata

Estado: prévia; não autoriza lançamento comercial. A branch beta-fechado deve continuar separada, com seu próprio Supabase.

## Concluído nesta rodada
- Carteira: simulador e estimativa de moedas recebidas usam o mesmo catálogo validado, com aritmética inteira e taxa de 30% para criador. A estimativa não equivale ao saldo histórico ou sacável.
- Página inicial e estúdio com preparação única de LIVE; categoria, título e descrição.
- Testes automatizados de conversão e navegação. Documentação interna e testes excluídos dos assets públicos.

## Bloqueios para produção
- [ ] Confirmar deploy da versão candidata; testar cadastro, recuperação de senha, confirmação de e-mail e logout em duas contas convidadas.
- [ ] Testar dois usuários de ponta a ponta: perfil, publicação privada, acesso cruzado negado, denúncia, bloqueio, moderação, MFA. Testes em Android e iPhone.
- [ ] Definir política final de conteúdo, verificação de idade, identidade e consentimento conforme finalidade; revisar termos e privacidade, capacidade real de remoção/atendimento e autorizações de provedores.
- [ ] Corrigir acesso ao domínio 69babo.com.br, validar DNS, TLS, origens Auth e redirecionamentos.
- [ ] Integrar provedor de transmissão autorizado e testado (sem contratação automática); servidor emite autorização limitada e verifica elegibilidade. Validar dois espectadores, chat e moderação, encerramento e desconexões.
- [ ] Escolher e validar pacotes de moedas com o OWNER (README antigo não corresponde ao catálogo), provedor e webhooks idempotentes; conciliar ganhos históricos, saldos, taxas e estornos. Nenhum pagamento ou saque deverá ser desbloqueado por esta versão.
- [ ] Revisar backups, restore, alertas, limites de abuso, controles de acesso e plano de rollback.
- [ ] Revisar PR para produção, sem mesclar beta-fechado. Publicar primeiro ambiente homologado sem dinheiro real; liberar recursos comerciais apenas após aceite.
- [ ] PWA em aparelhos reais; revisar elegibilidade e empacotamento de Android/iPhone.

A execução dos testes de referência não comprova funcionamento de ponta a ponta. Não trocar o domínio ou mesclar em produção até resolver os bloqueios aplicáveis.
