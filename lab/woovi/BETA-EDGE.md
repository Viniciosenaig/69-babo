# Woovi: endpoint Beta fechado

A função independente beta-woovi-pix protege /webhook/woovi pela assinatura oficial sobre bytes originais, não pelo JWT de visitante. /pix/woovi exige segredo exclusivo de operador e pedido já provisionado para tester elegível. Não disponibiliza compra à interface nem aceita valor, pagador, moedas ou conta diretamente da requisição.

## Habilitação futura do ensaio

1. Confirmar projeto qbqwppcpihcunmdbcodv, conta de teste e chave Pix de recebimento. Não copiar o WOOVI_APP_ID da produção Cloudflare para o Beta. Confirmar no painel somente nome/ambiente, nunca ler nem publicar o valor.
2. Instalar via armazenamento seguro no Beta: WOOVI_SANDBOX_APP_ID, WOOVI_SANDBOX_PUBLIC_KEY (PEM oficial Sandbox), WOOVI_SANDBOX_RECIPIENT_PIX_KEY e WOOVI_BETA_OPERATOR_KEY (segredo exclusivo de operação). Verificar permissões para cobrança, consulta de transação e leitura de estornos.
3. O gate WOOVI_BETA_ENABLED e o gate SQL iniciam fechados. A autorização existente para ensaio não torna a carteira pública. Provisionar pedido somente para conta de QA elegível e catálogo Beta. O ledger isolado de credits não altera o saldo oficial nem é saldo gastável.
4. Homologar com o simulador do provedor, incluindo a confirmação da chave da conta, formatos reais de respostas, webhook genuíno, reentrega após falha, estorno e uma única linha de crédito.
5. Só após isso definir a rota final no Worker oficial. Fazer alterações aditivas no roteamento, preservar comportamento das rotas existentes, verificar separação de segredos e manter emissão real desativada. O endereço de teste não é para cadastro de webhook da conta de produção.

A requisição de criação leva referência e centavos, sem objeto de pagador. Em caso de emissão com resposta perdida, consulta-se a mesma referência antes de tentar criar de novo. Uma falha transitória na conciliação devolve 503 para reentrega, sem crédito parcial. Ainda não há fila autônoma de retentativa ou reversão após crédito; essas são condições prévias para lançamento. Sem chave do recebedor ou evidência compatível de transação e ausência de estorno, não credita.

Fontes: https://developers.woovi.com/docs/charge/how-to-create-charge-using-api ; https://developers.woovi.com/docs/webhook/seguranca/webhook-signature-validation ; https://developers.woovi.com/api-redoc

### Sonda de cadastro

A sonda documentada em https://developers.woovi.com/docs/webhook/webhook-test pode receber HTTP 200 vazio sem habilitar emissão, com a chave pública oficial Sandbox e a flag independente WOOVI_BETA_REGISTRATION_PROBE. A rota aceita nesse modo apenas o evento de conclusão com data e sem dados de pedido ou transação, após validação criptográfica do corpo. Não chama a API nem o ledger. A compatibilidade da assinatura da sonda genuína ainda precisa ser verificada no Sandbox. Não enfraquecer a verificação de pagamentos para contornar falhas de cadastro.
