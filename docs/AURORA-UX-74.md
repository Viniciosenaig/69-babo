# Aurora — evolução a partir das 74 referências históricas

**Base:** Beta fechado (0e42c933). Esta rodada usa as recomendações consolidadas da seleção histórica de 74 referências potenciais, não uma auditoria integral de 74 produtos distintos. Não há meta de 100 referências nem cópia de interfaces proprietárias.

## Alterações desta etapa

| Tema recomendado | Implementação no Beta candidato |
|---|---|
| Navegação mobile | Âncoras respeitam o cabeçalho fixo; foco visível, link para pular ao conteúdo e controles existentes preservados. |
| Chat privado | Busca local por nome/usuário nas conversas autorizadas, inclusive acentos; rascunho, resposta e posição de leitura sobrevivem à atualização da mesma conversa. O nome de quem enviou e horário em Brasília ficam acessíveis. Nenhuma consulta extra de busca. |
| Ads e Boost | Identificação explícita de todos os destaques pagos, validade do servidor em Brasília e remoção na expiração; pausa de atualização quando a aba fica oculta; novo acesso exige revalidação. |
| VIP Gold/Diamond | Mantidos os benefícios, a supressão de anúncios e a prévia Diamond condicionada à confirmação do servidor. |
| Presentes | Três níveis de animação curta, sem sobreposição, com identificação de remetente e respeito à preferência de movimento reduzido. |
| Android | Perfil inicial de câmera menor quando o navegador reporta economia de dados ou rede lenta. Mantidos áudio, consentimento, testes de hardware com parâmetros originais e fechamento seguro de sessões. |
| Carteira comercial | Validades explícitas em Brasília e histórico responsivo. Não são fabricadas métricas de alcance. |

## Validação e limites
- Testes unitários/regressão locais: 69 passaram, 0 falharam, 0 pulados.
- Testes de navegador ampliados para 320/390/768/1200 px, foco/âncoras, busca, patrocínio, movimento reduzido e fluxos comerciais simulados. A execução local não ocorreu por ausência do executável Chromium; a revisão deve aguardar CI visual.
- Não houve cobrança real, transmissão pública, mudança de preços, alteração de banco, regra de divisão, permissões, credenciais, sessão ou deploy de produção. As modalidades de chamada e monetização continuam condicionadas à autorização do servidor.
- Pendentes: homologação física Android e em redes diferentes, adaptação contínua de bitrate com evidência de transporte, reconexão segura sem reativar mídia ou sessões sem consentimento, métricas reais de Ads/Boost, integração comercial e transmissão pública. Avatares 3D, clubes de fãs e outras funcionalidades futuras não são requisitos desta entrega.
