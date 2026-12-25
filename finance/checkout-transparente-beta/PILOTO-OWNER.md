# Piloto de um único Pix do proprietário (laboratório)

Este módulo é um teste, não um checkout de produção. O SQL recusa execução sem a marca de laboratório. Não há geração de QR, chamada ao Mercado Pago, credencial, rotina implantada, nem crédito oficial.

No teste isolado, só a identidade do dono com AAL2 pode reservar o valor e o pacote aprovados. O segundo pedido é negado, mesmo com o mesmo comprador. Uma chamada repetida para a mesma operação retorna a mesma referência. Uma ordem com ID de aplicativo divergente congela a reserva. Na fixture, apenas uma leitura já verificada pelo backend pode disparar o lançamento atômico de moedas, na conta da pessoa que pagou e nunca por ajuste manual.

## Para testar dinheiro real sem abrir a carteira pública
1. Confirmar a elegibilidade e ativação comercial da aplicação Checkout Transparente no Mercado Pago. O segredo de produção fica só no servidor. O nome e os IDs observados em Sandbox não são evidência do vínculo em produção.
2. Implementar uma rota servidor exclusiva para uma conta proprietária autenticada com 2FA e um único pacote existente, com tempo limitado. Não se cadastrar como leitor, não reutilizar a função de compra de publicações e não habilitar um botão geral. A chave de idempotência é gerada e persistida no servidor; só a mesma chave pode ser usada em recuperação.
3. Criar o pedido Pix normal, verificando o ID da aplicação e a conta recebedora antes de exibir QR. Se não baterem, manter o pedido em revisão e não pedir o pagamento. O dono paga pessoalmente somente o pedido autorizado.
4. Observar a notificação assinada e confirmar via GET autenticado: aplicativo, recebedor, referência, ID do Pix, moeda, valor integral, status, ausência de estorno. Usar o mesmo lançamento atômico que seria usado para qualquer cliente, sem atalhos ou créditos manuais. Conferir histórico e saldo anterior/posterior, documentar o ID em cada etapa e encerrar o piloto para impedir segundo pedido.
5. Antes de ampliar o piloto, tratar resultados adversos ou ambíguos e homologar as rotinas de recuperação. Um único Pix em produção compara o ID entre a criação e a confirmação daquele pedido; não prova estabilidade entre vários pedidos.
