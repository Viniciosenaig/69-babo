# Checkout Pro Orders: candidato Pix para o beta fechado

Cópia de revisão baseada nos módulos do checkout Beta v20. Não publicar na carteira oficial e não substituir o webhook ativo com este pacote sem comparar a versão em execução. Nenhum segredo deve entrar no GitHub.

- Consulta a lista de meios de pagamento com a credencial **de teste** no servidor, exige Pix ativo, exclui outros IDs e bloqueia tipos conhecidos de cartão, boleto e carteira.
- Não reabre pedidos antigos sem prova de que foram criados com a restrição Pix. No webhook, só uma transação Pix confirmada pela consulta autenticada pode virar candidata a crédito.
- A API do Checkout Pro usa exclusões, não uma lista de permissão. Confirmar no checkout hospedado que só Pix aparece antes de autorizar qualquer pagamento de teste. Não abrir cartões nem pagar QR real.
- O portão de novos pedidos continua fechado por padrão. Não apagar, reprocessar ou duplicar o pedido pendente: reconciliar por ID e referência, credencial de teste, aplicação e vendedor. Não enfraquecer a identificação da aplicação se o retorno do provedor divergir.
- A próxima execução deve ocorrer somente no preview Cloudflare do beta e no Supabase Beta, com conta de teste convidada, notificação Order em URL de teste e segredo no servidor. Verificar que o webhook real chegou, que pendente não credita e que reentrega não duplica. Se o Checkout Pro sandbox só der Pix pendente, não declarar aprovação do provedor; verificar crédito com fixture separadamente.
- O pacote já existente de primeira recarga de 100 moedas / R$ 5,99 não foi alterado.
