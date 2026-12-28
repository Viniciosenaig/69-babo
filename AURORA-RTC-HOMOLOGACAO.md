# Homologação Android — 69 BABO Aurora (somente Beta)

## Estado verificado em 27/12/2026 (Brasília)
- Beta isolado: duas contas convidadas confirmadas e autorizadas para chat; um moderador com MFA.
- Função `beta-rtc-relay` ativa com verificação JWT; liberações de RTC, hardware e relay ativas no laboratório. Zero reservas históricas do relay. Não comprova disponibilidade nem funcionamento do TURN.
- 18 chamadas históricas terminadas/expiradas; seis com confirmação de conexão pelos dois clientes e uma com ambos os registros de mídia. Dois ensaios mistos câmera/amostra. Não são evidência de transmissão por relay ou de dois Android em redes distintas.
- 27/27 testes de unidade e fixtures. A tentativa de WebRTC real no Chromium temporário não completou a coleta ICE. O binário Chromium do sistema está ausente. Sem teste real neste passo.
- A correção está na PR 36 em rascunho. Não publicar a versão oficial.

## Pré-requisitos
1. Confirmar que o build Beta isolado contém a correção da PR 36, sem alterar o domínio oficial. Usar somente os dois acessos convidados existentes. Não compartilhar senhas, tokens ou QR.
2. Android A conectado ao Wi-Fi e Android B conectado aos dados móveis (Wi-Fi desativado); abrir Chrome atualizado, manter os dois aparelhos na tela do teste e permitir câmera/microfone explicitamente quando solicitado.
3. Utilizar exclusivamente a chamada gratuita de teste entre os dois participantes; nenhum pagamento ou moeda real. Não ativar LIVE pública nem gravação.

## Ensaio
- Verificar negativa sem consentimento e sem aceite; nenhuma captura deve se iniciar.
- Aceitar nas duas contas, depois ativar câmera/microfone. Aguardar mídia remota bidirecional.
- Confirmar que ambos veem vídeo e ouvem áudio, que o status de relay foi validado pelo par ICE selecionado e que as duas reservas autorizadas correspondem à chamada.
- Deixar a sessão ativa por 30 segundos; testar silenciar/reativar áudio e pausar/retomar vídeo.
- Encerrar por um aparelho e verificar encerramento nos dois. Repetir invertendo quem inicia. Repetir saindo da tela para verificar parada de captura.
- Se não houver relay, não tentar fallback direto e não registrar confirmação. Não capturar SDP, IP, chave TURN, áudio nem imagem dos usuários para o relatório.

## Critério de aprovação
Duas sessões completas em redes diferentes (incluindo inversão do chamador), confirmação de áudio e vídeo pelos participantes, registros de relay e encerramento em ambos. Nenhuma cobrança real, nenhuma conexão pública, nenhum compartilhamento de credenciais. Resultado ainda pendente.

`node --test tests/beta-rtc.test.cjs` executa os testes simulados. A evidência obtida pelo navegador é um diagnóstico local; não substitui os testes físicos ou uma auditoria independente do relay. Referência: https://www.w3.org/TR/webrtc-stats/.
