# Pix direto Asaas — candidato isolado para o Beta 69 BABO

## Escopo e status (28/12/2026)
O 69 BABO cria a ordem interna da recarga; o Asaas apenas fornece o QR Pix estático de uso único, sem criação prévia de cobrança nem cadastro manual do pagador. Após receber, o Asaas registra automaticamente o recebimento como cobrança. Nosso servidor verifica os dados do recebimento e do extrato. Não há checkout externo, débito, pagamento de QR, saque, cartão, ou mudança de preços.

Este candidato **não é uma integração em produção**. O transporte nos testes é uma simulação local; os códigos e chaves dos testes não representam Pix pagáveis. Há apenas saldo fictício em memória, isolado da carteira existente. Nenhuma migração ou configuração foi aplicada. Nenhum dado do Mercado Pago foi alterado. Os valores de teste (R$1 / 10 moedas fictícias) não são um pacote comercial.

## Contrato a confirmar no Sandbox autorizado
- POST /v3/pix/qrCodes/static: chave Pix da conta receptora aprovada, valor da ordem, formato PAYLOAD, expiração 900 segundos, allowsMultiplePayments false, externalReference da ordem. A criação não pede ID/email/CPF do pagador. Só um POST após reserva; timeout fica em análise.
- GET /v3/payments?pixQrCodeId=...: localizar a cobrança gerada pelo recebimento, sem criação de outra cobrança. GET /v3/payments/{id}: verificar QR, valor, forma de pagamento, status RECEIVED, exclusão e estornos. CONFIRMED não basta.
- GET /v3/financialTransactions: confirmar lançamento PAYMENT_RECEIVED relacionado ao paymentId; neste candidato espera-se valor bruto exato e tarifa separada. Respostas desconhecidas, incompletas, ambíguas ou estornadas ficam em análise. Verificar o formato real de payload, campos de estorno, creditDate, identificação do recebedor, valor bruto e tipos de lançamento no Sandbox antes de integrar a versão final.
- O Asaas recomenda notificações para acompanhamento e GET para conciliação pontual; usar consultas limitadas e recuperação, não polling agressivo. A notificação pode ser opcional como gatilho, nunca prova isolada do pagamento.
- Segregar credencial de emissão (PIX_QR_CODE:WRITE) da consulta (PAYMENT:READ, FINANCIAL_TRANSACTION:READ), sem poderes de saída de dinheiro. Confirmar permissões efetivas com Asaas. Segredos exclusivamente no servidor, sem logs/URLs/UI.

## Antes da homologação real
1. Aguardar aprovação comercial expressa no protocolo 2268303 para plataforma de criadores adultos com conteúdo sensual não explícito, sem pornografia, regras de consentimento e maioridade. Não contornar o controle de risco; verificar taxas e elegibilidade de recebimento direto.
2. Obter acesso autorizado ao Sandbox e habilitação das chaves e da chave Pix recebedora. Não usar o QR do Mercado Pago nem uma chave pessoal de outro titular.
3. Substituir a estrutura em memória por reserva durável, autorização de sessão/usuário real, chave QR exclusiva, identificadores únicos de pagamento e do lançamento, transação de crédito idempotente e fila de recuperação. O catálogo oficial controla o valor e as moedas. Testar concorrência SQL em sessões independentes, falta de saldo, estorno, disputa, recuperação após reinício e pagamentos tardios. O protótipo apenas marca revisão; não reverte saldo.
4. Validar de ponta a ponta com QR Sandbox real e confirmação do provedor; conferir registro no extrato e payload consistente. Definir retenção e privacidade dos dados do pagador, conciliar divergências, validar expiração e não reutilizar QR.
5. Só após homologação e liberação comercial, considerar teste real autorizado e crédito único para uma conta de teste, mantendo a emissão pública desligada.

## Testes locais
`node --test tests/asaas-static-pix-lab.test.mjs`
25 cenários com resposta simulada, incluindo emissão única, ausência de pagador, valor, expiração, duas credenciais distintas, leitura do extrato, duplicidade, oito conciliações simultâneas em um processo, divergência de QR/valor, estorno e acesso de outro usuário. Não são testes da API real ou da concorrência de banco.

## Referências oficiais
- https://docs.asaas.com/reference/criar-qrcode-estatico
- https://docs.asaas.com/docs/o-que-e-qr-code-estatico
- https://docs.asaas.com/reference/listar-cobrancas
- https://docs.asaas.com/reference/recuperar-uma-unica-cobranca
- https://docs.asaas.com/reference/recuperar-extrato
- https://docs.asaas.com/docs/webhook-para-cobrancas


## Evidência de execução no Sandbox em 28/12/2026 (22h20, Brasília)
- Painel Asaas: chave de produção 69 BABO - Integracao PIX habilitada, chave 69 BABO - Sandbox habilitada; cadastro de chave Pix recebedora de Sandbox existente. Isso não prova aprovação comercial ou pagamento em produção.
- Função existente beta-asaas-health: consulta direta retornou HTTP 200 com a credencial de Sandbox já armazenada no servidor. Nenhuma nova chave Asaas criada.
- Função isolada beta-asaas-static-qr-qa (Beta, acesso administrativo) executou **uma** criação de QR estático de R$ 1,00, com expiração 900 s, uso único solicitado, sem cadastro prévio de pagador.
- Criação HTTP 200, id `5263215400000002807794ASA`; payload EMV validado quanto a CRC, valor, moeda BRL, país e chave recebedora; imagem retornada (não houve verificação da imagem decodificada).
- GET /payments filtrado pelo identificador QR: HTTP 200, zero cobranças antes do pagamento. Pagamento ainda não simulado; nenhuma moeda real ou dinheiro movimentado.
- Segunda invocação: HTTP 409, already_attempted; uma só reserva no banco, concluída. SQL: anon/authenticated sem permissão de executar claim, service_role com permissão.
- Evidência administrativa do diagnóstico: https://supabase.com/dashboard/project/qbqwppcpihcunmdbcodv/functions/beta-asaas-static-qr-qa
- Código e SQL de referência em finance/qa. O artefato do repositório exige configurar ASAAS_SANDBOX_PIX_ADDRESS_KEY; a função executada fixou a chave recebedora de Sandbox conferida no painel. Nenhuma chave de API ou payload Pix foi colocado no repositório.
- Para concluir o teste de recebimento por QR estático, a documentação Asaas exige uma segunda conta Sandbox pagadora e sua credencial. O QR deste teste expira; a próxima tentativa precisa de uma nova reserva explícita (não reusar nem remover a evidência da anterior).
- Pendente: aprovação comercial, validação do recebimento/estorno e do extrato real de Sandbox, carteira durável e lançamento público. Sem mudança na produção.

Referência da homologação com duas contas: https://docs.asaas.com/docs/testar-pagamento-de-qrcodes-pix
