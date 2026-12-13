const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const repositoryUrl = 'https://github.com/MoonInterMusic/InterMusic';
const downloadUrl = `${repositoryUrl}/releases/latest`;

const apps = {
  music: {
    id: 'music',
    name: 'InterMusic',
    description: 'Votre espace musique, entre découvertes et playlists.',
    accent: '#e05b3f',
    repositoryUrl,
    downloadUrl,
    installerPattern: /^InterMusic-Setup(?:-[\w.-]+)?\.exe$/i,
    windowsInstallerVersionPattern: /^InterMusic-Setup-(\d+(?:\.\d+){1,3})\.exe$/i,
    releasesApiUrl: 'https://api.github.com/repos/MoonInterMusic/InterMusic/releases?per_page=100',
    registryKey: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\InterMusic',
    defaultInstall: path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'intermusic', 'InterMusic.exe'),
    sourceDir: 'InterMusic-1.3.4',
    executablePattern: /^intermusic(?!.*(?:setup|installer)).*\.exe$/i,
  },
  movies: {
    id: 'movies',
    name: 'InterMovies',
    description: 'Le cinéma et les séries, réunis dans votre cinémathèque.',
    accent: '#d6a86a',
    repositoryUrl,
    downloadUrl,
    installerPattern: /^InterMovies-Setup(?:-[\w.-]+)?\.exe$/i,
    registryKey: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\InterMovies',
    defaultInstall: path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'intermovies', 'Intermovies.exe'),
    sourceDir: 'interMoovies',
    executablePattern: /^intermovies?.*\.exe$/i,
  },
};

const running = new Map();
const windowsReleaseCache = new Map();
let mainWindow;
let savedPaths = {};
const updateCacheTtl = 15 * 60 * 1000;

function dataFile() {
  return path.join(app.getPath('userData'), 'installations.json');
}

function loadSavedPaths() {
  try {
    const saved = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) savedPaths = saved;
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Impossible de lire les installations enregistrées : ${error.message}`);
  }
}

function saveSavedPaths() {
  fs.mkdirSync(path.dirname(dataFile()), { recursive: true });
  fs.writeFileSync(dataFile(), JSON.stringify(savedPaths, null, 2));
}

function runFile(command, args) {
  return new Promise(resolve => {
    execFile(command, args, { windowsHide: true }, (error, stdout) => {
      resolve({ ok: !error, stdout: String(stdout || '') });
    });
  });
}

function parseVersion(value) {
  const match = typeof value === 'string' && /^v?(\d+(?:\.\d+){1,3})(?:[-+].*)?$/i.exec(value.trim());
  return match ? match[1].split('.').map(Number) : null;
}

function compareVersions(left, right) {
  const leftParts = parseVersion(left);
  const rightParts = parseVersion(right);
  if (!leftParts || !rightParts) return null;
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const difference = (leftParts[index] || 0) - (rightParts[index] || 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

async function getLatestWindowsRelease(definition) {
  if (!definition.releasesApiUrl) return null;
  const cached = windowsReleaseCache.get(definition.releasesApiUrl);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.error) throw cached.error;
    return cached.release;
  }
  if (cached && cached.request) return cached.request;

  const request = (async () => {
    try {
      const response = await fetch(definition.releasesApiUrl, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'InterHub' },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`GitHub a répondu avec le statut ${response.status}.`);
      const releases = await response.json();
      if (!Array.isArray(releases)) throw new Error('Réponse de versions GitHub invalide.');

      for (const release of releases) {
        if (release.draft || release.prerelease || !Array.isArray(release.assets)) continue;
        const installer = release.assets.find(asset => definition.windowsInstallerVersionPattern.test(asset.name));
        const version = installer && definition.windowsInstallerVersionPattern.exec(installer.name)?.[1];
        if (!version) continue;

        const pageUrl = new URL(release.html_url);
        if (pageUrl.hostname !== 'github.com' || !pageUrl.pathname.includes('/InterMusic/releases/tag/')) {
          throw new Error('Lien de version Windows GitHub invalide.');
        }
        const result = { version, pageUrl: pageUrl.href };
        windowsReleaseCache.set(definition.releasesApiUrl, {
          release: result,
          expiresAt: Date.now() + updateCacheTtl,
        });
        return result;
      }
      throw new Error('Aucun installateur Windows trouvé dans les versions GitHub.');
    } catch (error) {
      windowsReleaseCache.set(definition.releasesApiUrl, {
        error,
        expiresAt: Date.now() + 60 * 1000,
      });
      throw error;
    }
  })();
  windowsReleaseCache.set(definition.releasesApiUrl, { request, expiresAt: 0 });
  return request;
}

async function getExecutableVersion(definition, install) {
  if (install.registered) {
    const registeredVersion = await registryValue(definition.registryKey, 'DisplayVersion');
    if (parseVersion(registeredVersion)) return registeredVersion.trim();
  }
  if (process.platform !== 'win32') return null;

  const filePath = `'${install.executable.replace(/'/g, "''")}'`;
  const script = `$ProgressPreference = 'SilentlyContinue'; $ErrorActionPreference = 'Stop'; (Get-Item -LiteralPath ${filePath}).VersionInfo.ProductVersion`;
  const encodedScript = Buffer.from(script, 'utf16le').toString('base64');
  const result = await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodedScript]);
  const version = result.stdout.trim().split(/\r?\n/).pop();
  return result.ok && parseVersion(version) ? version : null;
}

async function checkForUpdate(definition, install) {
  if (!definition.releasesApiUrl || !install.executable || install.appArgument) {
    return { status: 'unsupported' };
  }
  try {
    const [release, installedVersion] = await Promise.all([
      getLatestWindowsRelease(definition),
      getExecutableVersion(definition, install),
    ]);
    const comparison = compareVersions(installedVersion, release.version);
    if (comparison === null) return { status: 'unavailable' };
    return {
      status: comparison < 0 ? 'available' : 'current',
      installedVersion,
      latestVersion: release.version,
    };
  } catch {
    return { status: 'unavailable' };
  }
}

async function registryValue(key, name) {
  if (process.platform !== 'win32') return null;
  const result = await runFile('reg.exe', ['query', key, '/v', name]);
  if (!result.ok) return null;
  const line = result.stdout.split(/\r?\n/).find(entry => entry.trim().startsWith(name));
  return line ? line.trim().split(/\s{2,}/).slice(2).join(' ').trim() || null : null;
}

function isValidExecutable(definition, filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)
    || path.extname(filePath).toLowerCase() !== '.exe'
    || !definition.executablePattern.test(path.basename(filePath))) return false;
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

async function resolveExecutable(definition) {
  const installLocation = await registryValue(definition.registryKey, 'InstallLocation');
  const installedCandidates = [
    definition.id === 'music' && installLocation && path.join(installLocation, 'InterMusic.exe'),
  ].filter(Boolean);
  for (const candidate of installedCandidates) {
    if (isValidExecutable(definition, candidate)) {
      return { executable: candidate, source: 'Installée', registered: true, uninstallable: true };
    }
  }

  const saved = savedPaths[definition.id];
  if (isValidExecutable(definition, saved)) return { executable: saved, source: 'Choisie sur cet appareil', uninstallable: true };
  if (isValidExecutable(definition, definition.defaultInstall)) {
    return { executable: definition.defaultInstall, source: 'Installée', uninstallable: false };
  }

  const workspace = path.resolve(app.getAppPath(), '..');
  const source = path.join(workspace, definition.sourceDir);
  const localElectron = path.join(source, 'node_modules', 'electron', 'dist', 'electron.exe');
  const builtEntry = path.join(source, 'dist', 'index.html');
  if (fs.existsSync(localElectron) && fs.existsSync(builtEntry)) {
    return { executable: localElectron, source: 'Version locale prête', appArgument: source, uninstallable: false };
  }

  return { executable: null, source: 'À installer', uninstallable: false };
}

function findInstaller(definition, requiredVersion = null) {
  const workspace = path.resolve(app.getAppPath(), '..');
  const directories = [
    path.join(os.homedir(), 'Downloads'),
    path.join(workspace, definition.sourceDir),
    path.join(workspace, definition.sourceDir, 'release'),
  ];
  for (const directory of directories) {
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw new Error(`Impossible de chercher l’installateur dans ${directory} : ${error.message}`);
    }
    const installers = entries.filter(entry => entry.isFile() && definition.installerPattern.test(entry.name));
    const installer = requiredVersion
      ? installers.find(entry => definition.windowsInstallerVersionPattern?.exec(entry.name)?.[1] === requiredVersion)
      : installers[0];
    if (installer) return path.join(directory, installer.name);
  }
  return null;
}

async function installApp(id) {
  const definition = apps[id];
  if (!definition) throw new Error('Application inconnue.');
  let release = null;
  if (definition.releasesApiUrl) {
    try {
      release = await getLatestWindowsRelease(definition);
    } catch {
      release = null;
    }
  }
  const installer = findInstaller(definition, release?.version);
  if (installer) {
    const error = await shell.openPath(installer);
    if (error) throw new Error(`Impossible d’ouvrir l’installateur : ${error}`);
    return { source: 'local' };
  }
  if (release) {
    await shell.openExternal(release.pageUrl);
    return { source: 'web', version: release.version };
  }
  if (definition.releasesApiUrl) {
    await shell.openExternal(`${definition.repositoryUrl}/releases`);
    return { source: 'releases' };
  }
  await shell.openExternal(definition.downloadUrl);
  return { source: 'web' };
}

async function getApps() {
  const list = await Promise.all(Object.values(apps).map(async definition => {
    const install = await resolveExecutable(definition);
    const update = await checkForUpdate(definition, install);
    const processRef = running.get(definition.id);
    const isRunning = Boolean(processRef && processRef.exitCode === null && !processRef.killed);
    if (processRef && !isRunning) running.delete(definition.id);
    return {
      id: definition.id,
      name: definition.name,
      description: definition.description,
      accent: definition.accent,
      status: isRunning ? 'running' : !install.executable ? 'missing' : update.status === 'available' ? 'update' : 'ready',
      statusLabel: isRunning ? 'En cours' : install.source,
      updateCheckStatus: update.status,
      installedVersion: update.installedVersion || null,
      latestVersion: update.latestVersion || null,
      executable: install.executable,
      appArgument: install.appArgument || null,
      uninstallable: Boolean(install.uninstallable || savedPaths[definition.id]),
    };
  }));
  return list;
}

function broadcastApps() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    getApps().then(state => mainWindow.webContents.send('apps:changed', state));
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 760,
    minHeight: 640,
    backgroundColor: '#11100f',
    title: 'InterHub',
    frame: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
}

async function locateApp(id) {
  const definition = apps[id];
  if (!definition) throw new Error('Application inconnue.');
  const result = await dialog.showOpenDialog(mainWindow, {
    title: `Sélectionner l’exécutable de ${definition.name}`,
    properties: ['openFile'],
    filters: [{ name: `${definition.name} (.exe)`, extensions: ['exe'] }],
  });
  if (result.canceled) return { canceled: true };
  const selected = result.filePaths[0];
  if (!isValidExecutable(definition, selected)) {
    throw new Error(`Sélectionnez un fichier .exe de ${definition.name}, pas son installeur.`);
  }
  savedPaths[id] = selected;
  saveSavedPaths();
  return { canceled: false, apps: await getApps() };
}

async function launchApp(id) {
  const definition = apps[id];
  if (!definition) throw new Error('Application inconnue.');
  if (running.has(id)) return { apps: await getApps() };

  const install = await resolveExecutable(definition);
  if (!install.executable) throw new Error(`Installez ${definition.name} ou choisissez son exécutable avec « Localiser ».`);

  const args = install.appArgument ? [install.appArgument] : [];
  const child = spawn(install.executable, args, {
    cwd: install.appArgument || path.dirname(install.executable),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  running.set(id, child);
  child.once('error', error => {
    running.delete(id);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('apps:error', { id, message: error.message });
    }
    broadcastApps();
  });
  child.once('exit', () => {
    if (running.get(id) === child) running.delete(id);
    broadcastApps();
  });
  return { apps: await getApps() };
}

async function stopApp(id) {
  const child = running.get(id);
  if (!child) return { apps: await getApps() };

  if (process.platform === 'win32' && child.pid) {
    const result = await runFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F']);
    if (!result.ok && child.exitCode === null) throw new Error('Impossible d’arrêter le processus. Fermez l’application puis réessayez.');
  } else if (child.exitCode === null) {
    child.kill('SIGTERM');
  }
  running.delete(id);
  return { apps: await getApps() };
}

async function uninstallApp(id) {
  const definition = apps[id];
  if (!definition) throw new Error('Application inconnue.');
  const install = await resolveExecutable(definition);
  if (!install.executable) throw new Error(`${definition.name} n’est pas installé.`);

  if (!install.uninstallable && !savedPaths[id]) throw new Error(`${definition.name} ne peut pas être désinstallé depuis son dossier de développement.`);
  const isRegisteredInstall = Boolean(install.registered);
  const message = isRegisteredInstall
    ? `Désinstaller ${definition.name} de cet appareil ? Ses fichiers personnels ne seront pas supprimés.`
    : `Retirer le fichier ${path.basename(install.executable)} ? Les données personnelles de ${definition.name} seront conservées.`;
  const answer = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: `Désinstaller ${definition.name}`,
    message,
    buttons: ['Annuler', 'Désinstaller'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (answer.response !== 1) return { canceled: true, apps: await getApps() };

  await stopApp(id);
  if (isRegisteredInstall) {
    const child = spawn(install.executable, ['--uninstall', '--quiet'], {
      cwd: path.dirname(install.executable),
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    delete savedPaths[id];
    saveSavedPaths();
    return { started: true, apps: await getApps() };
  }

  try {
    await fs.promises.unlink(install.executable);
  } catch (error) {
    throw new Error(`Le fichier n’a pas pu être retiré : ${error.message}`);
  }
  delete savedPaths[id];
  saveSavedPaths();
  return { apps: await getApps() };
}

app.whenReady().then(() => {
  app.setPath('userData', path.join(app.getPath('appData'), '1HUB'));
  try {
    loadSavedPaths();
  } catch (error) {
    dialog.showErrorBox('InterHub — installations enregistrées', error.message);
  }
  ipcMain.handle('apps:list', getApps);
  ipcMain.handle('apps:launch', (_, id) => launchApp(id));
  ipcMain.handle('apps:stop', (_, id) => stopApp(id));
  ipcMain.handle('apps:locate', (_, id) => locateApp(id));
  ipcMain.handle('apps:uninstall', (_, id) => uninstallApp(id));
  ipcMain.handle('apps:install', (_, id) => installApp(id));
  ipcMain.handle('repository:open', (_, id) => {
    const definition = apps[id];
    if (!definition) throw new Error('Application inconnue.');
    return shell.openExternal(definition.repositoryUrl);
  });
  ipcMain.handle('apps:open-location', async (_, id) => {
    const install = await resolveExecutable(apps[id]);
    if (install.executable) await shell.showItemInFolder(install.executable);
    else await shell.openPath(path.resolve(app.getAppPath(), '..', apps[id].sourceDir));
  });
  ipcMain.on('window:action', (_, action) => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    }
    if (action === 'close') mainWindow.close();
  });
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
