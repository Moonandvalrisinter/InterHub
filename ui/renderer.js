const stage = document.getElementById('app-stage');
const page = document.querySelector('.app-page');
const toast = document.getElementById('toast');
const errorCard = document.getElementById('error-card');
const errorDescription = document.getElementById('error-description');
const errorDismiss = document.getElementById('error-dismiss');
const nav = document.getElementById('app-nav');
const locateApp = document.getElementById('locate-app');
let toastTimer;
let appsById = new Map();
let activeAppId = 'music';
let activeView = 'preview';

const appContent = {
  music: {
    name: 'InterMusic',
    brand: 'Music',
    eyebrow: 'INTER / 01',
    description: 'Retrouvez vos morceaux, explorez de nouvelles découvertes et laissez vos playlists donner le ton.',
    accent: '255 113 62',
    logo: './images/music-logo.png',
    tagline: 'La musique, à votre façon.',
  },
  movies: {
    name: 'InterMovies',
    brand: 'Movies',
    eyebrow: 'INTER / 02',
    description: 'Parcourez une cinémathèque personnelle et trouvez votre prochain film ou votre prochaine série.',
    accent: '164 138 221',
    logo: './images/movies-logo.png',
    tagline: 'Votre prochaine histoire commence ici.',
  },
};

function notify(message, error = false) {
  clearTimeout(toastTimer);
  if (error) {
    toast.classList.remove('show');
    errorDescription.textContent = message;
    errorCard.hidden = false;
    return;
  }
  toast.textContent = message;
  toast.classList.remove('error');
  toast.style.bottom = errorCard.hidden ? '' : `${errorCard.offsetHeight + 32}px`;
  toast.classList.add('show');
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3800);
}

function showView(view) {
  activeView = view;
  document.querySelectorAll('.tab-radio').forEach(radio => {
    radio.checked = radio.dataset.view === view;
  });
  document.querySelectorAll('[data-panel]').forEach(panelElement => {
    const active = panelElement.dataset.panel === view;
    panelElement.hidden = !active;
    panelElement.classList.toggle('active', active);
  });
}

function selectApp(id) {
  const content = appContent[id];
  if (!content) return;
  activeAppId = id;
  const app = appsById.get(id);
  page.dataset.activeApp = id;
  page.style.setProperty('--accent', content.accent);
  page.style.setProperty('--app-accent', content.accent);
  page.querySelector('.eyebrow-name').textContent = content.eyebrow;
  page.querySelector('.app-name').innerHTML = `Inter<span>${content.brand}</span>`;
  const emblem = page.querySelector('.app-emblem');
  emblem.classList.toggle('music-emblem', id === 'music');
  emblem.classList.toggle('movie-emblem', id === 'movies');
  emblem.querySelector('img').src = content.logo;
  page.querySelector('.tagline').textContent = content.tagline;
  page.querySelector('.description').textContent = content.description;
  page.querySelector('.details-description').textContent = content.description;
  page.querySelector('.stage-count').innerHTML = `${id === 'music' ? '01' : '02'} <i></i> 02`;
  page.querySelector('[data-action="launch"]').setAttribute('aria-label', `Lancer ${content.name}`);
  page.querySelector('[data-action="stop"]').setAttribute('aria-label', `Arrêter ${content.name}`);
  page.querySelector('[data-action="uninstall"]').setAttribute('aria-label', `Désinstaller ${content.name}`);
  page.querySelector('.github-link').hidden = false;
  page.querySelector('.github-link').setAttribute('aria-label', `Voir ${content.name} sur GitHub`);
  nav.querySelectorAll('[data-select-app]').forEach(button => {
    const active = button.dataset.selectApp === id;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  page.dataset.status = app?.status || 'checking';
  renderAppStatus();
  showView(activeView);
}

function renderAppStatus() {
  const app = appsById.get(activeAppId);
  if (!app) return;
  const statusLabel = page.querySelector('.status-label');
  const launch = page.querySelector('[data-action="launch"]');
  const stop = page.querySelector('[data-action="stop"]');
  const uninstall = page.querySelector('[data-action="uninstall"]');
  const launchLabel = page.querySelector('.launch-label');

  page.dataset.status = app.status;
  const statusText = {
    running: 'APPLICATION OUVERTE',
    missing: 'APPLICATION À INSTALLER',
    update: 'MISE À JOUR DISPONIBLE',
  }[app.status] || (app.updateCheckStatus === 'unavailable'
    ? 'VERSION NON VÉRIFIÉE'
    : app.statusLabel === 'Version locale prête'
      ? 'PRÊT À LANCER'
      : 'INSTALLÉ SUR CET APPAREIL');
  statusLabel.textContent = statusText;
  page.querySelector('.status-indicator').title = app.status === 'update'
    ? `Version ${app.installedVersion} installée ; version ${app.latestVersion} disponible.`
    : app.updateCheckStatus === 'unavailable'
      ? 'Impossible de vérifier la version sur GitHub.'
      : '';
  const launchText = {
    running: 'Application ouverte',
    missing: 'Installer',
    update: 'Mettre à jour',
  }[app.status] || 'Lancer l’application';
  launch.classList.toggle('install-mode', app.status === 'missing' || app.status === 'update');
  launchLabel.textContent = launchText;
  launch.setAttribute('aria-label', `${app.status === 'missing' ? 'Installer' : app.status === 'update' ? 'Mettre à jour' : app.status === 'running' ? 'Application ouverte' : 'Lancer'} ${app.name}`);
  launch.disabled = app.status === 'running';
  stop.hidden = app.status !== 'running';
  uninstall.disabled = app.status === 'missing' || !app.uninstallable || app.status === 'running';
  locateApp.title = `Localiser ${app.name}`;
  locateApp.setAttribute('aria-label', `Localiser ${app.name}`);
}

function renderApps(apps) {
  appsById = new Map(apps.map(item => [item.id, item]));
  renderAppStatus();
}

async function act(button, action) {
  const app = appsById.get(activeAppId);
  if (!app) return;
  button.disabled = true;
  try {
    if (action === 'launch') {
      if (app.status === 'missing' || app.status === 'update') {
        const updating = app.status === 'update';
        const result = await window.onehub.install(activeAppId);
        notify(result.source === 'local'
          ? updating
            ? `La mise à jour de ${app.name} a été lancée.`
            : `L’installateur de ${app.name} a été lancé.`
          : result.source === 'releases'
            ? `La page des versions de ${app.name} s’est ouverte.`
            : `${updating ? 'La page de mise à jour' : 'La page de téléchargement'} de ${app.name} s’est ouverte.`);
        return;
      }
      const result = await window.onehub.launch(activeAppId);
      renderApps(result.apps);
      notify(`${app.name} est en cours de lancement.`);
    } else if (action === 'stop') {
      const result = await window.onehub.stop(activeAppId);
      renderApps(result.apps);
      notify(`${app.name} a été arrêtée.`);
    } else if (action === 'locate') {
      const result = await window.onehub.locate(activeAppId);
      if (!result.canceled) {
        renderApps(result.apps);
        notify(`${app.name} a été ajoutée à votre hub.`);
      }
    } else if (action === 'uninstall') {
      const result = await window.onehub.uninstall(activeAppId);
      if (!result.canceled) {
        renderApps(result.apps);
        notify(result.started ? `La désinstallation de ${app.name} a été lancée.` : `${app.name} a été désinstallée.`);
      }
    } else if (action === 'github') {
      await window.onehub.openRepository(activeAppId);
    }
  } catch (error) {
    notify(error.message || 'Une erreur est survenue.', true);
  } finally {
    button.disabled = false;
    renderAppStatus();
  }
}

nav.addEventListener('click', event => {
  const button = event.target.closest('[data-select-app]');
  if (button) selectApp(button.dataset.selectApp);
});

stage.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (button && !button.disabled) act(button, button.dataset.action);
});

locateApp.addEventListener('click', () => act(locateApp, 'locate'));
errorDismiss.addEventListener('click', () => {
  errorCard.hidden = true;
  toast.style.bottom = '';
});
document.querySelectorAll('.tab-radio').forEach(radio => {
  radio.addEventListener('change', () => {
    if (radio.checked) showView(radio.dataset.view);
  });
});
document.querySelectorAll('[data-window-action]').forEach(button => {
  button.addEventListener('click', () => window.onehub.windowAction(button.dataset.windowAction));
});

selectApp(activeAppId);
if (window.onehub) {
  window.onehub.onAppsChanged(renderApps);
  window.onehub.onError(({ id, message }) => {
    const app = appsById.get(id);
    notify(`Impossible de lancer ${app?.name || 'l’application'} : ${message}`, true);
  });
  window.onehub.listApps().then(renderApps).catch(error => notify(error.message, true));
  window.addEventListener('focus', () => {
    window.onehub.listApps().then(renderApps).catch(error => notify(error.message, true));
  });
}
