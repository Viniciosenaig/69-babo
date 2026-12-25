
# Checkout Pix exclusivo do dono

Candidato técnico não publicado. Escolhe o pacote existente de primeira compra (100 moedas por R$ 5,99), sem alteração de catálogo. Não altera a carteira pública. Exibe apenas Pix copia e cola de uma order que já passou por consulta autenticada, depois confere de novo a identificação e o valor antes de lançar uma recarga normal.

## Arquivos e teste
- `owner-pix-checkout.mjs`: contrato HTTP privado com sessão de dono em AAL2, pacote fixo, abertura em janela limitada e confirmação por Orders. Não usa login/checkout de publicações; não aceita cartões, IDs externos no corpo do comprador nem produção com credencial de teste.
- `owner-pix-canonical-store.mjs`: adaptador transacional para as tabelas normais de recarga. Uma reserva durável e uma chave de idempotência por operação. Aprovar pedido e inserir o crédito no mesmo commit. Uma confirmação repetida não insere um segundo crédito. Não exponha esse cliente de banco no frontend.
- `owner-pix-store-lab.sql` e `owner-pix-checkout.test.mjs`: somente laboratório descartável, com credenciais falsas e respostas sintéticas. A fixture instala as tabelas com o formato observado em produção e não inclui saldo real. Rode `npm test` no diretório.

## Bloqueios de liberação real
1. Verificar a titularidade, a situação comercial e as credenciais **de produção** do Checkout Transparente na interface autenticada do Mercado Pago. Nenhum valor de configuração pode ser preenchido com base somente na divergência do Sandbox; o provedor precisa confirmar a identidade, nunca adotar a resposta de um pedido desconhecido como nova regra.
2. Implantar uma rota exclusiva, com autorização do dono verificada no servidor e acesso privado ao banco, usando migração própria revisada e desativada por padrão. A fixture SQL não é uma migração para produção.
3. Ligar o checkout restrito à sessão do dono, confirmar explicitamente preço e destino e validar acompanhamento da transação (incluindo notificação, perdas de conexão e reembolso). Não mostrar Pix para pedido divergente; não habilitar automaticamente por hora, por usuário não moderador ou por resposta da API. Não usar o webhook Sandbox para créditos reais.
4. Só após esses itens, gerar um único pedido; o titular paga pessoalmente. Conferir recebedor, status, valor, IDs de criação/confirmação e saldo oficial. Nenhum segundo pedido nem liberação pública em decorrência deste piloto.
