(() => {
  'use strict';
  // Credential inputs remain local and are never stored by this module.
  const toggle = document.getElementById('password-toggle');
  const password = document.getElementById('password');
  if (toggle && password) {
    const hide = () => {
      password.type = 'password';
      toggle.setAttribute('aria-pressed', 'false');
      toggle.setAttribute('aria-label', 'Mostrar senha');
    };
    toggle.addEventListener('click', () => {
      if (password.type === 'text') { hide(); return; }
      password.type = 'text';
      toggle.setAttribute('aria-pressed', 'true');
      toggle.setAttribute('aria-label', 'Ocultar senha');
    });
    document.getElementById('accountForm')?.addEventListener('submit', hide);
    document.getElementById('loginTab')?.addEventListener('click', hide);
    document.getElementById('signupTab')?.addEventListener('click', hide);
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  }
  const button = document.getElementById('install-app');
  const status = document.getElementById('install-status');
  const guide = document.getElementById('install-guide');
  if (button && status && guide) {
    let promptEvent = null;
    const standalone = window.matchMedia('(display-mode: standalone)');
    const installed = () => standalone.matches || navigator.standalone === true;
    const sync = () => {
      if (installed()) {
        button.hidden = true; guide.hidden = true;
        status.textContent = 'Você está usando a versão web instalada.';
      } else {
        button.hidden = !promptEvent; guide.hidden = false;
        status.textContent = 'Acesse diretamente pela tela inicial, sem baixar pela loja.';
      }
    };
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault(); promptEvent = event; sync();
    });
    window.addEventListener('appinstalled', () => {
      promptEvent = null; button.hidden = true; guide.hidden = true;
      status.textContent = 'Aplicativo web adicionado. Abra-o pela tela inicial.';
    });
    standalone.addEventListener?.('change', sync);
    button.addEventListener('click', async () => {
      if (!promptEvent) return;
      const event = promptEvent; promptEvent = null; button.hidden = true;
      try {
        await event.prompt();
        const result = await event.userChoice;
        if (result.outcome !== 'accepted' && !installed()) guide.open = true;
        if (result.outcome === 'accepted' && !installed() && !guide.hidden)
          status.textContent = 'Solicitação enviada. Confira a tela inicial do dispositivo.';
      } catch { if (!installed()) guide.open = true; }
    });
    sync();
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' }).then(registration => {
      let lastCheck = 0;
      const check = () => {
        if (document.hidden || Date.now() - lastCheck < 60_000) return;
        lastCheck = Date.now();
        registration.update().catch(() => {});
      };
      check();
      document.addEventListener('visibilitychange', check);
      window.addEventListener('pageshow', check);
    }).catch(() => {});
  }
})();
