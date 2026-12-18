# BABO WALLET — critérios de liberação financeira

Estado: operações reais bloqueadas. Este documento define requisitos pendentes, não certifica implementação.

## Conciliação
- Moedas compradas não são sacáveis.
- Ganhos de presentes, na referência de 45.000 micros de BRL por moeda: 13.500 micros (30%) para o criador e 31.500 micros (70%) para a plataforma, antes de taxas.
- Estorno integral: compensar débito do comprador e ganhos do destinatário exatamente uma vez.
- Conciliar registros legados antes de calcular saldo sacável. Não misturar totais de origens diferentes sem rastreabilidade.
- Serializar alterações de saldo por conta; testar concorrência, duplicidade e falhas.

## Decisões OWNER
- Validar identidade e AAL2 no servidor; negar demais contas.
- Bloquear solicitação durante análise; verificar estado esperado e saldo reservado.
- Gravar decisão e justificativa no registro de auditoria na mesma transação que a mudança de estado.
- Não tratar aprovação como pagamento. Registrar comprovante e confirmação separadamente.
- Definir estado de rejeição e liberação de reserva antes de habilitar rejeições.

## Critérios de aceite
- Testar acesso anônimo, usuário comum, OWNER AAL1 e OWNER AAL2.
- Testar aprovação repetida, decisões concorrentes e rollback da auditoria.
- Testar primeiro saque de R$ 50 e posteriores de R$ 100, titularidade PIX e taxas.
- Confirmar prazo de cinco dias úteis, notificações e suporte.
- Manter pagamentos, saques e estornos bloqueados até aprovação dos testes.
