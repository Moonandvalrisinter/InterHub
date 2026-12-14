const stage = document.getElementById('app-stage');
const page = document.querySelector('.app-page');
const toast = document.getElementById('toast');
const errorCard = document.getElementById('error-card');
const errorDescription = document.getElementById('error-description');
const errorDismiss = document.getElementById('error-dismiss');
const nav = document.getElementById('app-nav');
const locateApp = document.getElementById('locate-app');
const setupWizard = document.getElementById('setup-wizard');
const setupProgress = document.getElementById('setup-progress');
const setupMusicChoice = document.getElementById('setup-music');
const setupMoviesChoice = document.getElementById('setup-movies');
const setupMusicTheme = document.getElementById('setup-music-theme');
const setupMoviesTheme = document.getElementById('setup-movies-theme');
const setupAudioEnabled = document.getElementById('setup-audio-enabled');
const setupAudioVolume = document.getElementById('setup-audio-volume');
const setupAudioValue = document.getElementById('setup-audio-value');
const audio = document.getElementById('background-audio');
const audioToggle = document.getElementById('audio-toggle');
const audioVolume = document.getElementById('audio-volume');
const audioVolumeValue = document.getElementById('audio-volume-value');
let toastTimer;
let appsById = new Map();
let activeAppId = 'music';
let activeView = 'preview';
let setupStep = 'apps';
let audioPreferences = { enabled: true, volume: 0.2 };
let audioSaveTimer;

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
          : result.source === 'downloaded'
            ? `L’installateur de ${app.name} a été téléchargé et lancé.`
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

function updateAudioControls() {
  const percent = Math.round(audioPreferences.volume * 100);
  audio.volume = audioPreferences.volume;
  audioToggle.setAttribute('aria-pressed', String(audioPreferences.enabled));
  audioToggle.setAttribute('aria-label', audioPreferences.enabled ? 'Couper la musique d’ambiance' : 'Activer la musique d’ambiance');
  audioToggle.title = audioPreferences.enabled ? 'Couper la musique d’ambiance' : 'Activer la musique d’ambiance';
  audioToggle.querySelector('.tooltip').textContent = audioToggle.title;
  audioVolume.value = String(percent);
  audioVolumeValue.textContent = `${percent} %`;
}

function playBackgroundMusic() {
  if (!audioPreferences.enabled) {
    audio.pause();
    return;
  }
  audio.volume = audioPreferences.volume;
  audio.play().catch(error => {
    if (audioPreferences.enabled) notify(`La musique d’ambiance n’a pas pu être lue : ${error.message}`, true);
  });
}

function saveAudioPreferences() {
  clearTimeout(audioSaveTimer);
  audioSaveTimer = setTimeout(() => {
    window.onehub?.saveAudioPreferences(audioPreferences).catch(error => notify(error.message, true));
  }, 250);
}

function applyHubTheme(theme) {
  document.body.dataset.hubTheme = ['studio', 'midnight', 'plum'].includes(theme) ? theme : 'studio';
  document.querySelectorAll('[data-theme-option]').forEach(option => {
    option.classList.toggle('selected', option.dataset.themeOption === document.body.dataset.hubTheme);
  });
}

function setSetupStep(step) {
  setupStep = step;
  document.querySelectorAll('[data-setup-step]').forEach(section => {
    section.hidden = section.dataset.setupStep !== step;
  });
  document.querySelector('#setup-back').hidden = step === 'apps';
  document.querySelector('#setup-next').hidden = step !== 'apps';
  document.querySelector('#setup-finish').hidden = step !== 'appearance';
  document.querySelector('.setup-version').textContent = step === 'apps' ? '01 / 02' : '02 / 02';
  document.querySelectorAll('.setup-step-dots i').forEach((dot, index) => {
    dot.classList.toggle('active', index === (step === 'apps' ? 0 : 1));
  });
  document.getElementById('setup-kicker').textContent = step === 'apps'
    ? 'VOTRE ESPACE, VOS APPLICATIONS'
    : 'UNE AMBIANCE À VOTRE IMAGE';
  document.getElementById('setup-title').innerHTML = step === 'apps'
    ? 'Quelles applications<br />souhaitez-vous installer&nbsp;?'
    : 'Choisissez votre<br />ambiance.';
  document.getElementById('setup-description').textContent = step === 'apps'
    ? 'Choisissez une ou plusieurs applications. InterHub téléchargera leur installateur depuis leurs releases officielles.'
    : 'Personnalisez le hub et choisissez le thème de chaque application sélectionnée.';
  setupProgress.textContent = '';
}

function updateSetupAppThemes() {
  setupMusicTheme.closest('.setup-setting').hidden = !setupMusicChoice.checked;
  setupMoviesTheme.closest('.setup-setting').hidden = !setupMoviesChoice.checked;
}

async function finishSetup() {
  const selectedApps = [setupMusicChoice, setupMoviesChoice]
    .filter(input => input.checked)
    .map(input => input.value);
  if (!selectedApps.length) {
    setupProgress.textContent = 'Sélectionnez au moins une application.';
    return;
  }
  const theme = document.querySelector('input[name="hub-theme"]:checked').value;
  const settings = {
    selectedApps,
    theme,
    backgroundMusic: setupAudioEnabled.checked,
    backgroundVolume: Number(setupAudioVolume.value) / 100,
    musicSurface: setupMusicTheme.value,
    movieSurface: setupMoviesTheme.value,
  };
  const finishButton = document.getElementById('setup-finish');
  finishButton.disabled = true;
  setupProgress.textContent = 'Enregistrement de votre configuration…';
  try {
    const result = await window.onehub.completeSetup(settings);
    applyHubTheme(theme);
    audioPreferences = { enabled: settings.backgroundMusic, volume: settings.backgroundVolume };
    updateAudioControls();
    setupWizard.hidden = true;
    renderApps(result.apps);
    playBackgroundMusic();

    for (const id of selectedApps) {
      const selectedApp = result.apps.find(item => item.id === id);
      if (selectedApp && ['ready', 'running'].includes(selectedApp.status)) continue;
      const definition = appContent[id];
      setupProgress.textContent = `Préparation de ${definition.name}…`;
      try {
        const install = await window.onehub.install(id);
        if (install.source === 'downloaded') notify(`L’installateur de ${definition.name} a été téléchargé et lancé.`);
        else if (install.source === 'local') notify(`L’installateur de ${definition.name} a été lancé.`);
        else if (install.source === 'releases') notify(`Aucun installateur n’est encore publié pour ${definition.name} ; sa page des versions est ouverte.`);
      } catch (error) {
        notify(`Impossible de préparer ${definition.name} : ${error.message}`, true);
      }
    }
    setupProgress.textContent = 'Configuration terminée. Les préférences des applications seront appliquées à leur prochaine ouverture.';
  } catch (error) {
    setupProgress.textContent = error.message || 'Impossible d’enregistrer la configuration.';
  } finally {
    finishButton.disabled = false;
  }
}

setupMusicChoice.addEventListener('change', updateSetupAppThemes);
setupMoviesChoice.addEventListener('change', updateSetupAppThemes);
setupAudioEnabled.addEventListener('change', () => {
  audioPreferences.enabled = setupAudioEnabled.checked;
  updateAudioControls();
  playBackgroundMusic();
});
setupAudioVolume.addEventListener('input', () => {
  const percent = Number(setupAudioVolume.value);
  audioPreferences.volume = percent / 100;
  setupAudioValue.textContent = `${percent} %`;
  updateAudioControls();
  if (audioPreferences.enabled) playBackgroundMusic();
});
document.querySelectorAll('input[name="hub-theme"]').forEach(input => {
  input.addEventListener('change', () => applyHubTheme(input.value));
});
document.getElementById('setup-next').addEventListener('click', () => {
  if (!setupMusicChoice.checked && !setupMoviesChoice.checked) {
    setupProgress.textContent = 'Sélectionnez au moins une application.';
    return;
  }
  updateSetupAppThemes();
  setSetupStep('appearance');
});
document.getElementById('setup-back').addEventListener('click', () => setSetupStep('apps'));
document.getElementById('setup-finish').addEventListener('click', finishSetup);
audioToggle.addEventListener('click', () => {
  audioPreferences.enabled = !audioPreferences.enabled;
  updateAudioControls();
  playBackgroundMusic();
  saveAudioPreferences();
});
audioVolume.addEventListener('input', () => {
  audioPreferences.volume = Number(audioVolume.value) / 100;
  updateAudioControls();
  if (audioPreferences.enabled) playBackgroundMusic();
  saveAudioPreferences();
});
audio.addEventListener('error', () => {
  if (audioPreferences.enabled) notify('La musique d’ambiance est indisponible. Vérifiez votre connexion Internet.', true);
});

selectApp(activeAppId);
if (window.onehub) {
  window.onehub.onAppsChanged(renderApps);
  window.onehub.onError(({ id, message }) => {
    const app = appsById.get(id);
    notify(`Impossible de lancer ${app?.name || 'l’application'} : ${message}`, true);
  });
  window.onehub.listApps().then(renderApps).catch(error => notify(error.message, true));
  window.onehub.onDownloadProgress(({ id, percent }) => {
    if (percent !== null) setupProgress.textContent = `Téléchargement de ${appContent[id]?.name || id} : ${percent} %`;
  });
  window.onehub.getSetupState().then(settings => {
    applyHubTheme(settings.theme);
    audioPreferences = {
      enabled: settings.backgroundMusic,
      volume: settings.backgroundVolume,
    };
    setupAudioEnabled.checked = audioPreferences.enabled;
    setupAudioVolume.value = String(Math.round(audioPreferences.volume * 100));
    setupAudioValue.textContent = `${Math.round(audioPreferences.volume * 100)} %`;
    updateAudioControls();
    if (settings.completed) {
      playBackgroundMusic();
      return;
    }
    setupWizard.hidden = false;
    setSetupStep('apps');
  }).catch(error => notify(error.message, true));
  window.addEventListener('focus', () => {
    window.onehub.listApps().then(renderApps).catch(error => notify(error.message, true));
  });
}
