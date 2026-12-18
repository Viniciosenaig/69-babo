# 69 BABO — critérios de aceite da versão candidata

Estado: prévia visual e funcional em homologação; não autoriza lançamento comercial. A branch beta-fechado deve continuar separada, com seu próprio Supabase.

## Concluído nesta rodada
- Carteira: simulador e estimativa de moedas recebidas usam o mesmo catálogo validado, com aritmética inteira e taxa de 30% para criador. A estimativa não equivale ao saldo histórico ou sacável.
- Página inicial e estúdio com preparação única de LIVE; categoria, título e descrição.
- Testes automatizados de conversão e navegação. Documentação interna e testes excluídos dos assets públicos.

## Bloqueios para produção
- [ ] Confirmar deploy da versão candidata; testar cadastro, recuperação de senha, confirmação de e-mail e logout em duas contas convidadas.
- [ ] Testar dois usuários de ponta a ponta: perfil, publicação privada, acesso cruzado negado, denúncia, bloqueio, moderação, MFA. Testes em Android e iPhone.
- [ ] Definir política final de conteúdo, verificação de idade, identidade e consentimento conforme finalidade; revisar termos e privacidade, capacidade real de remoção/atendimento e autorizações de provedores.
- [x] DNS e HTTPS do domínio 69babo.com.br confirmados em 18/12/2026.
- [ ] Validar origens Auth e redirecionamentos de confirmação e recuperação no domínio oficial.
- [ ] Integrar provedor de transmissão autorizado e testado (sem contratação automática); servidor emite autorização limitada e verifica elegibilidade. Validar dois espectadores, chat e moderação, encerramento e desconexões.
- [ ] Escolher e validar pacotes de moedas com o OWNER (README antigo não corresponde ao catálogo), provedor e webhooks idempotentes; conciliar ganhos históricos, saldos, taxas e estornos. Nenhum pagamento ou saque deverá ser desbloqueado por esta versão.
- [ ] Revisar backups, restore, alertas, limites de abuso, controles de acesso e plano de rollback.
- [ ] Homologar a prévia integrada no domínio oficial, sem mesclar beta-fechado. Liberar recursos comerciais apenas após aceite.
- [ ] PWA em aparelhos reais; revisar elegibilidade e empacotamento de Android/iPhone.

A execução dos testes de referência não comprova funcionamento de ponta a ponta. Não trocar o domínio ou mesclar em produção até resolver os bloqueios aplicáveis.

## Integração visual em 18/12
- A interface completa Obsidian e demonstrações são integradas no domínio oficial, com o envio real de mensagens e anexos pausado nesta compilação. Chat funciona apenas como simulação local. A implementação de chat real permanece no commit candidato c7736006 e na branch de origem.
- Conta, ambiente privado e moderação ainda requerem os testes com contas convidadas e aparelhos reais. Não disponibilizar publicações privadas, transmissão pela internet, pagamento real ou saque.
