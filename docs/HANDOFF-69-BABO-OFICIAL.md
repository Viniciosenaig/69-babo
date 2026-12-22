# 69 BABO — repasse das melhorias aprovadas para a versão oficial

Atualizado em 22/12/2026. Este documento é o roteiro de integração da prévia de interface já aprovada por Vinicios. **Não é autorização para lançar recursos ainda não homologados nem para habilitar pagamentos reais.**

## 1. Origem e destino

- Repositório: `Viniciosenaig/69-babo`.
- Origem visual: `design/aurora-premium-preview`, PR [#18](https://github.com/Viniciosenaig/69-babo/pull/18). Código aprovado até `f0e1c780397b0ad52d68db94486ab5962cd2579a`.
- Candidata oficial observada: `release/official-candidate-20261220`, commit `0086e45c62f8059485fa8ee5f7c5f8558cf5ee2e`. Confira o HEAD mais recente antes de trabalhar; essa candidata tem avanços próprios de transporte, segurança e pagamentos de teste.
- Base comum observada: `95ad2a9dfb36f556dce61edc6300833a386669ee` (`main` no momento da verificação).
- Prévia: o endereço associado à branch continua temporário. O domínio de divulgação final é `69babo.com.br`; não publicar endereços personalizados com nome do proprietário como URL oficial. Verificar DNS/HTTPS antes de divulgar.

**Atenção:** a comparação local mostrou 32 commits exclusivos da prévia e 14 exclusivos da candidata. Uma simulação de merge (sem alterar nenhuma branch) apontou quatro conflitos: `RELEASE-CHECKLIST.md`, `chat.html`, `official-chat.mjs` e `service-worker.js`. Não substituir arquivos da candidata por inteiros sem revisar suas proteções e integrações. Abrir branch de integração a partir da candidata atual e resolver seletivamente.

## 2. Identidade, telas e navegação

- Identidade 69 BABO mantida. Visual futurista vibrante com roxo, rosa, violeta, magenta e detalhes metálicos dourados. O fundo do início é o padrão comum de 30 telas, inclusive conta, chat, carteira, áreas administrativas e documentos; a imagem da câmera permanece independente.
- Faixa horizontal do logo na home com coroa original detalhada, escrita cromada e slogan. Ícones superiores compactos, sem fundos escuros ou bordas. O restante do cabeçalho deve conservar as proporções aprovadas.
- Abertura PWA: arte grande em tela inteira como primeira apresentação controlada pelo aplicativo. Não confundir com splash nativa do Android/Chrome, que o navegador/SO controla; não prometer remoção da etapa nativa só com CSS ou JS.
- Home: seção **Ao vivo agora** preparada para cartões de criadores com miniatura de vídeo silenciosa, identidade, contador de espectadores e clique na LIVE. Sem transmissões fictícias exibidas como reais. Perfis em destaque com avatar circular e nome, sem retângulo escuro atrás. Preservar proporções.
- Perfil público: Seguir + Mensagem (atalho direto à conversa), galeria em grade, ferramentas de denúncia/bloqueio discretas. Não liberar mídia privada sem regra de acesso autorizada pelo servidor.
- Login vai ao início e conserva a sessão. Conta única: pode ser público e também criador, respeitadas as verificações. Sem exibição pública de dados privados.

Arquivos centrais: `babo-refined.css`, `home-brand.css`, `discovery-refined.css`, `creator-refined.css`, `account-refined.css`, `live-chat-refined.css`, `index.html`, `babo-header-logo-v2.svg`, `launch-splash.js`, `home-live-preview.mjs`, `perfil.html`, `profile-social.js` e `official-chat.mjs`.

## 3. LIVE — comportamento visual aprovado

- Todos os botões LIVE do menu principal abrem diretamente `/live.html?studio=1`, com imagem privada da câmera. A lista de salas permanece em “Ver salas”. Sessão válida e permissão de câmera antes de apresentar a imagem; nenhum áudio, vídeo, sessão ou ganho antes da intenção de iniciar.
- Não exigir tipo de entretenimento. Título e descrição são opcionais. Ao tocar **Iniciar LIVE**, mostrar 5, 4, 3, 2, 1 bem translúcidos, sem círculo, texto ou fundo. Tocar no número cancela. Contagem não pode iniciar em segundo plano ou após logout, perda de câmera ou cancelamento.
- Microfone ativado automaticamente **após** a contagem e com permissão do aparelho. Nenhum acesso ao microfone durante preparação/cancelamento. Se negar a permissão, o início não é concluído e há nova tentativa. Remover o ícone lateral do microfone, mantendo opção de silenciar no menu do anfitrião. Encerrar/cancelar libera todas as trilhas locais.
- Controles sobre a imagem sem fundos escuros: perfil e nome em tipografia refinada (inclusive nos comentários), TOP 4 ao lado do perfil, três pontinhos, X e controles laterais. Removidos ranking diário, meta e coração ao lado do presente. Manter reação por toque na câmera quando cabível; não adicionar PK/batalha ou jogos.
- Comentários chegam por baixo, sobem, com avatar, nome e texto em linha sem balões opacos. Campo “Comente aqui” tem só contorno branco fino, arredondado, transparente. Presente à direita, com margem proporcional, sem deslocar enquanto digita.
- Avisos de presente acima do chat: identidade do remetente, destinatário, presente, quantidade e moedas; animações leves e som/aplausos/fogos para presentes especiais. Em prévia identificar valores e pessoas fictícias como teste. Preservar contador e nomes sem criar evidências falsas de espectadores.
- Painel de presentes com contorno fino e fundo levemente translúcido, imagens/valores visíveis; câmera, comentários e compositor continuam visíveis quando aberto.
- Lateral: participantes reais da sala de testes quando disponíveis, sem inventar solicitações ou avatares. Atalhos de usuários e troca de câmera; solicitação de coanfitrião/vídeo ainda indisponível. OWNER com identidade especial no comentário, sem presença decorativa anunciada ao entrar.
- Deslizar para esconder comandos deixa a imagem totalmente limpa, sem botão voltar. Um toque na imagem restaura os controles (não registra curtida nesse primeiro toque); também há gesto/teclado de retorno acessível.

Arquivos: `live.html`, `live-direct-camera.css`, `live-transparent-overlay.css`, `live-cinema.css`, `live-start-countdown.mjs`, `live-studio-meta.mjs`, `live-viewers.js` e testes específicos. **A câmera/microfone são exclusivamente locais na prévia; não se trata de transmissão pública real.**

## 4. LIVE Premium, moedas e recarga

- Opção **Tornar LIVE Premium** direto no menu de três pontinhos. Selecionar presente de entrada do catálogo com mínimo de 30 moedas; ativar sem interromper a câmera do anfitrião. Marca de Premium e configuração durante a sessão, com acesso válido até encerramento.
- A visão do público deve mostrar imagem desfocada e presente central com preço antes de qualquer transação. Um toque voluntário no presente, com saldo suficiente, debita e libera junto, sem segunda confirmação. Sem saldo, conteúdo permanece bloqueado, sem débito parcial; botão **Comprar mais moedas** leva direto a `/wallet.html#recarga`, opcional e sem informar quantas moedas faltam. Não comprar automaticamente.
- Essa regra se aplica igualmente a presentes, conteúdos pagos, fotos/vídeos no chat e perfil, assinaturas e chamadas pagas quando integradas. A prévia implementa apenas simulações disponíveis e mantém demais funções bloqueadas.
- Para verificar a visão do público na prévia: após tornar LIVE Premium no menu, escolher **Simular visão do público**. O saldo de teste da aba tem valor inicial fictício, não é a carteira real. Acesso duplicado não debita novamente; novo evento exige nova autorização. A simulação do recebimento de presente pelo criador não debita o próprio criador.
- **Obrigatório na implementação oficial:** nunca enviar imagem/vídeo pago ao aparelho não autorizado confiando apenas em desfoque CSS. Autorização de mídia e débito integral devem ser decididos pelo backend, com idempotência e validação de preço/saldo/participante e isolamento do ambiente. Só conceder acesso após confirmação atômica, com correlação de operação e recibo.
- Recarga: após selecionar pacote e confirmar, resumo de moedas e valor em reais, Pix (QR/copia e cola) e cartão no ambiente seguro do provedor. A nova tela é **checkout visual simulado** com exemplo 180 moedas por R$ 8,64, seleção de método e simulação de confirmação; QR ilustrativo não pagável, sem coleta de cartão, nenhuma operação financeira real. Não interpretar sucesso fictício como pagamento aprovado.
- Manter a divisão comercial confirmada: **70% plataforma / 30% criador**, saques manuais com regra mínima vigente e taxas do criador. Preservar o catálogo versionado e elegibilidade de primeira compra da candidata, sem refazer preços antigos. Proibido adicionar credenciais ao front-end.

Arquivos centrais: `live-premium-preview.mjs`, `coin-preview-wallet.mjs`, `COIN-SHORTAGE-RELEASE.md`, `chat-inbox.mjs`, `chat-demo.html`, `gifts.html`, `profile-social.js`, `wallet.html`, `wallet-checkout-preview.mjs`, `wallet-checkout-preview.css`. A candidata oficial já tem trabalho próprio de Orders/Checkout Pro e conciliação; reaproveitar seu backend de teste e a aparência da prévia sem misturar dados ou chaves.

## 5. Segurança e conta OWNER

- Manter verificações de maioridade, identidade, consentimento dos participantes, moderação, bloqueio/denúncia e permissões específicas. Nenhuma publicação privada deve tornar-se pública por efeito de uma alteração visual.
- OWNER: preservar identificação e painel exclusivo do proprietário e sessão autenticada válida. A prévia contém laboratório de revisão somente leitura com **dados fictícios** (`OWNER-CHAT-REVIEW.md`, `PRIVACIDADE-REVISAO-CHAT-MINUTA.md`, `owner-chat-review-preview.mjs`), não acesso irrestrito a mensagens reais. Antes de liberar qualquer fiscalização de conversas reais, implementar finalidade de moderação, autorização no servidor, escopo mínimo, auditoria de acesso, segurança e termos/avisos adequados; revisar juridicamente. Não abrir leitura de terceiros às demais contas administrativas e não contornar proteção de autenticação.
- Recursos de monetização e LIVE pública continuam desativados até homologação efetiva, inclusive verificação de idade. Não contratar serviços nem habilitar cobranças reais por causa da integração visual.

## 6. Evidências e próximos passos

- Em 22/12/2026, no HEAD informado da prévia, `node --test tests/*.mjs tests/*.cjs` resultou em **217 testes locais aprovados, zero falhas**. Esse total é da prévia, não substitui a suíte da candidata.
- Realizados ensaios mobile em navegador com câmera/microfone e sessões sintéticas, sem usar câmera, áudio ou conversas privadas reais: larguras 320/393/430 px; navegação direta; contagem cancelável; permissão de áudio concedida, negada e repetida; troca de câmera e encerramento; toque para restaurar; layout de presentes e chat; débito fictício idempotente; bloqueio por saldo insuficiente; link da recarga; escolha de pacote/consentimento/Método Pix e cartão simulados. Também verificado fundo igual em 30 telas e arquivos publicados byte a byte.
- Testes de dispositivos físicos, streaming real de duas contas, recarga/estorno/conciliação real e capacidade comercial do provedor continuam exigindo homologação própria. Não considerar iPhone ou transmissões públicas validados por emuladores. Conferir o estado mais recente da candidata/Beta antes de repetir etapas.
- Integrar em ordem: preservar correções e regras do release; incorporar componentes visuais e testes; resolver os quatro conflitos manualmente; atualizar versão do service worker sem armazenar documentos ou APIs privados; rodar suítes completas de ambas as branches e CI; publicar somente uma candidata separada; validar com dois perfis de teste em Android e iPhone. Em seguida homologar transmissão e pagamentos separadamente, antes de qualquer liberação comercial.
- Não fazer merge direto na produção. O código visual e protótipos não substituem autorização real da mídia, transações, identidade/consentimento, moderação e testes de ponta a ponta.

Histórico dos 32 commits de origem:
- `be3d84a` Redesign Aurora: reorganiza inicio e unifica experiencia mobile
- `4a2e64c` Nebula: descoberta visual neon e experiência imersiva BABO
- `5d0ae7e` LIVE: reposiciona perfil, seguir, mensagens, presentes e coração
- `91a0c30` LIVE: ranking ao lado do perfil e controles translúcidos compactos
- `4d3a6c3` LIVE: comentários com perfil e texto sem balão
- `64d177c` Início: vitrine exclusiva de transmissões públicas confirmadas
- `19e37d0` Abre conversa privada diretamente pelo perfil
- `8b77e0e` Valida o atalho de mensagens na suíte de chat
- `66a4779` Centraliza fiscalização no painel OWNER e preserva autorização
- `c8b5dd1` Documenta e testa fiscalização de chats com dados exclusivamente fictícios
- `dfb1e90` Integra ensaio somente leitura no painel OWNER e prepara minuta de privacidade
- `1544c97` Refina toda a experiência visual mobile do 69 BABO sem alterar as regras de acesso
- `54a92ea` Aumenta discretamente apenas o logo da página inicial
- `797cb29` Aplica logo em faixa aprovado e abertura de tela inteira do PWA
- `3dd4924` Usa a coroa original detalhada e adapta a escrita cromada e o slogan na faixa inicial
- `798e495` Atualiza o fundo futurista da página inicial nas cores padrão
- `35b8b43` Intensifica reflexos rosa e violeta no início sem alterar layout
- `5bab0d3` Remove fundo retangular dos perfis destacados na tela inicial
- `e086c59` Deixa início da LIVE sem categoria, com título e descrição opcionais
- `f5b6fc6` Abre a câmera privada diretamente pelo menu inicial LIVE antes de iniciar
- `bf0cb10` Direciona todos os menus LIVE à câmera e inicia com contagem regressiva cancelável de cinco segundos
- `7e58534` Suaviza a contagem da LIVE com números translúcidos sem moldura
- `85108b9` Compacta ícones do cabeçalho inicial e remove fundos dos controles
- `15f8cfe` Remove fundos escuros da câmera LIVE, controles e presentes
- `84c98bc` Adiciona contorno fino transparente ao campo de comentários da LIVE
- `9ff75f0` Contorna painel de presentes translúcido sem ocultar comentários e controles
- `65dc6fe` Unifica o fundo colorido do início em todas as telas BABO
- `517c980` Adapta LIVE ao modelo visual com avisos de presentes e controles laterais
- `16f2b22` Remove ranking diário, ativa microfone na LIVE e restaura comandos com toque
- `d990e71` Simplifica controles da LIVE e refina tipografia dos perfis
- `89b341e` Integra Premium e recarga opcional nos fluxos simulados de moedas
- `f0e1c78` Cria prévia visual do checkout de recarga sem operações reais
