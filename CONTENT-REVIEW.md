# Autorização e liberação de conteúdo — critérios de implementação

A versão beta não oferece verificação independente, não coleta documentos e não permite envio direto de mídias de criadores. A solicitação de interesse não é uma prova de idade ou identidade. Não definir um indicador de conta verificada por ação do próprio usuário ou do navegador.

Antes de remover o bloqueio de mídia:
- contratar apenas com aprovação do proprietário um provedor compatível com as regras efetivas de conteúdo; validar maioridade e identidade por integração autenticada no servidor, tratamento de falhas, reavaliação e possibilidade de revogação;
- registrar a autorização dos participantes identificados para o arquivo específico, com versão/fingerprint de mídia, escopo de exibição, data, identidade validada de quem autorizou e trilha de auditoria; a declaração do criador não substitui confirmação independente dos demais participantes;
- manter revisão de conteúdo e acesso privados por padrão, impedir publicação e cobrança sem aprovações válidas; qualquer mudança de mídia ou escopo precisa invalidar a liberação anterior;
- implementar retirada de autorização, denúncia, suspensão, exclusão e revogação de acesso, incluindo expiração curta de links assinados; revisar retenção e minimização de dados com responsável qualificado;
- validar tentativas de contornar o servidor via API e armazenamento, inclusive upload direto e mudança de escopo; testar denúncia e remoção ponta a ponta;
- não reutilizar o pedido de interesse como credencial ou aprovação. Nenhum pagamento ou live real é habilitado neste pacote.

## Identidade única do criador
- Uso comum e compra/uso de moedas não exigem a verificação completa de criador, sem prejuízo das regras de maioridade, antifraude e requisitos do provedor de pagamentos.
- Criação de conteúdo e ganhos exigem verificação confiável de identidade. Preferir consulta cadastral por CPF e nascimento, comprovação do titular e selfie com prova de vida e comparação biométrica a referência validada; captura de documento apenas como alternativa. Um CPF válido ou selfie isolados não comprovam identidade.
- A decisão positiva permanece associada à conta; rever apenas quando expirada, revogada ou suspeita de fraude. A revisão manual deve confirmar evidência independente, não ignorar incerteza. A ativação de monetização demanda ainda os controles de conteúdo e pagamentos.

### Motor de autorização candidata (21/12/2026)
`server/content-authorization.mjs` permanece desligado por padrão. Uma autorização depende de sessão atual, maioridade confirmada, identidade completa de todos os participantes, manifesto completo, consentimento individual independente, moderação por operador independente com AAL2, conversa aceita e não bloqueada e recibo liquidado de presente/moedas. Todas as provas devem corresponder ao arquivo exato (SHA-256, versão, escopo e política), titular, conta e compra. Recibos revogados/revertidos, decisões expirada/revogada, qualquer inconsistência ou estado desconhecido bloqueiam o acesso.

A autorização tem duração máxima de 15 segundos, reduzida à primeira expiração de qualquer prova. A entrega privada verifica novamente todos os fatos depois de ler os bytes; um consentimento revogado durante a leitura impede a entrega. Os testes integrados usam apenas arquivos sintéticos e armazenamento isolado. Ainda faltam adaptadores persistentes confiáveis, coleta independente de consentimento, moderação real, verificação externa, configuração de produção e testes físicos; nenhum conteúdo real foi liberado.
