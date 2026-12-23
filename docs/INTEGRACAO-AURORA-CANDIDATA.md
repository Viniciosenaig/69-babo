# Integração Aurora à candidata oficial — 22/12/2026

Base: 0086e45c62f8059485fa8ee5f7c5f8558cf5ee2e. Origem visual: d83751f2deb064f0e7f773b70992f9f1ae01695c.

Foram preservados os contratos server-only, as migrações rascunho e o CI da candidata. Os quatro conflitos foram resolvidos preservando inventário e bloqueios do release, polling e invalidação por conta/visibilidade do chat, verificação de participantes, controle de aceite e feedback, e a política de cache privado/no-store. O atalho do perfil só solicita uma conversa mediante ação explícita; a navegação não envia mensagens. A versão de cache foi atualizada para v28.

Validação local focalizada: 25 testes de chat, atalho de perfil e salvaguardas de release, todos aprovados. A suíte completa e as rotinas de concorrência/Chromium devem ser aprovadas no CI antes de promover qualquer release.

Esta branch é candidata à integração, não autorização de produção. A LIVE e a recarga visual são simulações, e os modelos de servidor existem como contratos e ensaios. O projeto de dados oficial ainda aparece nos assets: não compartilhar o endereço da branch como staging isolado, nem executar testes de escrita com contas reais. Antes de homologação, configurar isolamento, validar dispositivos físicos, provedor de identidade, transporte e elegibilidade comercial de pagamentos. Nenhum serviço contratado, alteração no Supabase ou portão de cobrança/transmissão nesta integração.
