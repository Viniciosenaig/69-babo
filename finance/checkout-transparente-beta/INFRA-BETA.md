
# Infraestrutura Pix do Beta: próxima homologação

Não publicar o checkout e não ativar a rotina financeira. A divergência de identidade no Sandbox continua bloqueando o uso da integração. Este diretório não publica Cloudflare nem toca em produção.

## Validações locais
- Fila SQL privada criada depois de `schema-lab.sql` somente num banco descartável, com `babo.transparent_test=offline-only`; nunca aponte esse SQL a uma instância compartilhada. O vínculo verificado enfileira na mesma transação e é imutável. Use uma transação curta para reservar o trabalho, faça GET autenticado fora dela e conclua com o mesmo número de tentativa e com a reserva ainda vigente.
- A recuperação atende pedidos com identificação completa. Falha antes de obter/vincular o ID externo exige registro reservado e repetição controlada da mesma chave (ou revisão), nunca um POST novo com outra chave. A referência única gerada no servidor é a chave enviada à API Orders; a chave de operação do comprador vale apenas no repositório local. Preserve as chaves já transmitidas ao recuperar tentativas antigas.
- O componente de painel é somente leitura, mostra dados mínimos e exige a rota já autorizada para OWNER + AAL2. Ainda não está incluído no painel publicado. Seu transportador deve emitir GET com autenticação em host de Beta e desligar o componente quando terminar a sessão do dono. Não ligar ao saldo real.
- `webhook-observation.mjs` é um receptor de observação isolado, sem consulta externa, fila ou saldo. Usa o segredo de teste específico, a aplicação, o recebedor e um pedido Sandbox previamente autorizado. Nada é registrado sem assinatura válida; divergência de aplicação ou recebedor continua em 401. A validação isolada não autentica os campos não assinados para fins financeiros.

## Validação pendente da entrega genuína
1. Entrar no Mercado Pago Developers e confirmar a sessão da aplicação Checkout Transparente no ambiente **Teste**. Não editar Checkout Pro nem Produção.
2. Configurar um receptor isolado de observação, com segredo exclusivo no backend e pedido Sandbox autorizado. Não habilitar enquanto a aplicação/ambiente não for verificada. Ainda não publicado ou conectado.
3. Verificar separadamente uma entrega do simulador do painel e um evento decorrente de pedido efetuado no Sandbox; comparar ID da entrega, assinatura, aplicação/recebedor e a consulta Orders autenticada. Manter a trava se o identificador divergir. Não usar resultado de entrega simulada como prova de que a operação em produção está configurada.

## Antes de qualquer liberação financeira
- Exigir resposta documental sobre o mapeamento dos IDs, atestar origem do segredo e repetir a homologação de entrega antes de habilitar.
- Adaptar armazenamento e agendador ao Beta segregado; confirmar o destino do recebimento e aplicar migração revisada, sem rodar os scripts de fixture no Beta. Não montar a fila/dados nas APIs públicas.
- Persistir estado de revisões, cancelamentos, reembolsos e disputas e reconciliar crédito já emitido com regra de retenção/reversão definida. Não usar mera data de alteração do pedido como prova da data de pagamento. Entregar eventos de revisão e incidentes ao painel com minimização de dados.
- Passar `BABO_NATIVE_PG=1 npm test` após instalar o runtime local descrito em `HOMOLOGACAO.md`.
