# Carteira Pix integrada em ambiente de teste (não ativada)

A candidata conecta autenticação da conta, reserva com preço do catálogo, tentativa única de emissão, conferência do QR pela API, recebimento assinado, fila interna com retomada e crédito idempotente no registro canônico. O link público da carteira, a branch oficial, o catálogo e o ambiente de produção não foram alterados. Não há dados reais embutidos.

## Testes
**26 testes locais passaram** no conjunto de componentes. O cenário integral usa Supabase Auth e Mercado Pago simulados, QR de teste, HMAC de fixture e PostgreSQL em processo: emissão, webhook repetido, consulta independente, uma unidade de crédito registrada e leitura do pedido somente pelo titular. Inclui preço divergente, cartão indevido, recebedor divergente, Pix ambíguo, repetição, perda de confirmação e estorno encaminhado para revisão. Nenhum dinheiro real e nenhum webhook genuíno foram usados.

## Antes do deploy ativo
- Instalar a migração interna só após revisão da ordem de aplicação: bindings canônicos, tentativas, inbox e leases. Configurar o banco apenas no processo interno, com papel mínimo, sem RPC pública. Conectar credencial de produção, segredo da assinatura, autenticação e função de elegibilidade oficial sem confiar em autodeclarações do navegador.
- Instalar rotas e worker em infraestrutura controlada, publicar a carteira somente depois de provar o fluxo conectado. Definir recuperação da tentativa ambígua pelo pedido existente (nunca emitir um segundo Pix) e reversões/disputas antes de abrir. Casos sem resposta vão para revisão em vez de abrir cobrança nova.
- Liberar separadamente recebimento interno de notificações e emissão ao público. Com emissão desligada, a conciliação de pedidos existentes ainda pode prosseguir no worker. O fim de um período de espera não aciona nenhuma abertura automática. Validar a entrega genuína e crédito único de uma transação real autorizada antes da abertura.
