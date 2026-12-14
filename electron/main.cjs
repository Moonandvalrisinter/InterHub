const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const musicRepositoryUrl = 'https://github.com/MoonInterMusic/InterMusic';
const movieRepositoryUrl = 'https://github.com/Moonandvalrisinter/InterMovies';
const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const suiteDirectory = path.join(localAppData, 'InterHub');
const applicationsDirectory = path.join(suiteDirectory, 'Apps');
const installersDirectory = path.join(suiteDirectory, 'Installers');

const apps = {
  music: {
    id: 'music',
    name: 'InterMusic',
    description: 'Votre espace musique, entre découvertes et playlists.',
    accent: '#e05b3f',
    repositoryUrl: musicRepositoryUrl,
    downloadUrl: `${musicRepositoryUrl}/releases/latest`,
    installerPattern: /^InterMusic-Setup(?:-[\w.-]+)?\.exe$/i,
    windowsInstallerVersionPattern: /^InterMusic-Setup-(\d+(?:\.\d+){1,3})\.exe$/i,
    releasesApiUrl: 'https://api.github.com/repos/MoonInterMusic/InterMusic/releases?per_page=100',
    registryKey: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\InterMusic',
    defaultInstall: path.join(applicationsDirectory, 'InterMusic', 'InterMusic.exe'),
    legacyInstall: path.join(localAppData, 'Programs', 'intermusic', 'InterMusic.exe'),
    sourceDir: 'InterMusic-1.3.4',
    executablePattern: /^intermusic(?!.*(?:setup|installer)).*\.exe$/i,
  },
  movies: {
    id: 'movies',
    name: 'InterMovies',
    description: 'Le cinéma et les séries, réunis dans votre cinémathèque.',
    accent: '#d6a86a',
    repositoryUrl: movieRepositoryUrl,
    downloadUrl: `${movieRepositoryUrl}/releases`,
    installerPattern: /^InterMovies-Setup(?:-[\w.-]+)?\.exe$/i,
    registryKey: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\InterMovies',
    releasesApiUrl: 'https://api.github.com/repos/Moonandvalrisinter/InterMovies/releases?per_page=100',
    windowsInstallerVersionPattern: /^InterMovies-Setup-(\d+(?:\.\d+){1,3})\.exe$/i,
    defaultInstall: path.join(applicationsDirectory, 'InterMovies', 'Intermovies.exe'),
    legacyInstall: path.join(localAppData, 'Programs', 'intermovies', 'Intermovies.exe'),
    sourceDir: 'interMoovies',
    executablePattern: /^intermovies?.*\.exe$/i,
  },
};

const running = new Map();
const windowsReleaseCache = new Map();
const startMenuCache = new Map();
let mainWindow;
let savedPaths = {};
const defaultSetupPreferences = {
  completed: false,
  selectedApps: [],
  theme: 'studio',
  backgroundMusic: true,
  backgroundVolume: 0.2,
};
let setupPreferences = { ...defaultSetupPreferences };
const updateCacheTtl = 15 * 60 * 1000;

function dataFile() {
  return path.join(app.getPath('userData'), 'installations.json');
}

function setupPreferencesFile() {
  return path.join(app.getPath('userData'), 'setup-preferences.json');
}

function ensureSuiteDirectories() {
  for (const directory of [suiteDirectory, applicationsDirectory, installersDirectory]) {
    fs.mkdirSync(directory, { recursive: true });
  }
}

function loadSetupPreferences() {
  try {
    const saved = JSON.parse(fs.readFileSync(setupPreferencesFile(), 'utf8'));
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      throw new Error('Fichier de préférences invalide.');
    }
    setupPreferences = { ...defaultSetupPreferences, ...saved };
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Impossible de lire les préférences d’InterHub : ${error.message}`);
  }
}

function saveSetupPreferences() {
  fs.mkdirSync(path.dirname(setupPreferencesFile()), { recursive: true });
  fs.writeFileSync(setupPreferencesFile(), JSON.stringify(setupPreferences, null, 2));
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

function runPowerShell(script, timeout = 10000) {
  const encodedScript = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedScript], {
      windowsHide: true,
      timeout,
    }, (error, stdout, stderr) => {
      if (error) {
        const failure = new Error(String(stderr || stdout || '').trim() || error.message);
        failure.code = error.code;
        reject(failure);
        return;
      }
      resolve(String(stdout || '').trim());
    });
  });
}

function powershellQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function startMenuPattern(definition) {
  return definition.id === 'music' ? '*intermusic*' : '*intermovies*';
}

async function findStartMenuApp(definition) {
  if (process.platform !== 'win32') return null;
  const cached = startMenuCache.get(definition.id);
  if (cached && cached.expiresAt > Date.now()) return cached.app;

  const pattern = startMenuPattern(definition);
  const script = `$app = Get-StartApps | Where-Object { $_.Name -like '${pattern}' } | Select-Object -First 1; if ($app) { $app | Select-Object Name, AppID | ConvertTo-Json -Compress }`;
  const output = await runPowerShell(script);
  let appEntry = null;
  if (output) {
    try {
      const parsed = JSON.parse(output);
      if (typeof parsed.Name === 'string' && typeof parsed.AppID === 'string') appEntry = parsed;
    } catch {
      throw new Error(`La recherche de ${definition.name} dans le menu Démarrer a renvoyé un résultat invalide.`);
    }
  }
  startMenuCache.set(definition.id, { app: appEntry, expiresAt: Date.now() + 30000 });
  return appEntry;
}

async function findVisibleStartMenuWindow(definition, waitMilliseconds = 0) {
  if (process.platform !== 'win32') return null;
  const pattern = startMenuPattern(definition);
  const script = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$processPattern = '${pattern}'`,
    `$deadline = [DateTime]::UtcNow.AddMilliseconds(${waitMilliseconds})`,
    'do {',
    '  $window = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.Name -like $processPattern -or $_.MainWindowTitle -like $processPattern) } | Select-Object -First 1 @{Name="pid";Expression={$_.Id}}, @{Name="title";Expression={$_.MainWindowTitle}}',
    '  if ($window) { $window | ConvertTo-Json -Compress; exit 0 }',
    `  if (${waitMilliseconds} -le 0) { break }`,
    '  Start-Sleep -Milliseconds 350',
    '} while ([DateTime]::UtcNow -lt $deadline)',
    'exit 0',
  ].join('; ');
  const output = await runPowerShell(script, waitMilliseconds + 5000);
  if (!output) return null;
  try {
    const window = JSON.parse(output);
    return Number.isInteger(window.pid) && window.pid > 0 ? window : null;
  } catch {
    throw new Error(`Impossible de vérifier la fenêtre de ${definition.name}.`);
  }
}

async function launchFromStartMenu(definition) {
  const pattern = startMenuPattern(definition);
  const script = [
    `$app = Get-StartApps | Where-Object { $_.Name -like '${pattern}' } | Select-Object -First 1`,
    'if ($app) {',
    '  Start-Process "shell:AppsFolder\\$($app.AppID)"',
    '  Write-Host "Lancement de : $($app.Name)"',
    '} else {',
    '  Write-Host "Application introuvable."',
    '  exit 2',
    '}',
  ].join('; ');
  try {
    await runPowerShell(script, 15000);
  } catch (error) {
    throw new Error(error.code === 2
      ? 'Application introuvable.'
      : `Impossible de lancer ${definition.name} depuis le menu Démarrer : ${error.message}`);
  }
  const window = await findVisibleStartMenuWindow(definition, 20000);
  if (!window) throw new Error(`${definition.name} n’a ouvert aucune fenêtre visible.`);
  startMenuCache.delete(definition.id);
  return window;
}

function startMenuShortcutPath(definition) {
  const shortcutDirectory = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  return path.join(shortcutDirectory, `${definition.name}.lnk`);
}

async function createStartMenuShortcut(definition) {
  const shortcutPath = startMenuShortcutPath(definition);
  const shortcutDirectory = path.dirname(shortcutPath);
  const script = `$shell = New-Object -ComObject WScript.Shell; $shortcut = $shell.CreateShortcut(${powershellQuote(shortcutPath)}); $shortcut.TargetPath = ${powershellQuote(definition.defaultInstall)}; $shortcut.WorkingDirectory = ${powershellQuote(path.dirname(definition.defaultInstall))}; $shortcut.Save()`;
  await fs.promises.mkdir(shortcutDirectory, { recursive: true });
  await runPowerShell(script);
  startMenuCache.delete(definition.id);
}

async function removeStartMenuShortcut(definition) {
  try {
    await fs.promises.unlink(startMenuShortcutPath(definition));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  startMenuCache.delete(definition.id);
}

async function installPortableMovie(installer) {
  const definition = apps.movies;
  const installDirectory = path.dirname(definition.defaultInstall);
  const temporary = `${definition.defaultInstall}.${process.pid}.part`;
  await fs.promises.mkdir(installDirectory, { recursive: true });
  try {
    await fs.promises.copyFile(installer, temporary);
    await fs.promises.rename(temporary, definition.defaultInstall);
    await createStartMenuShortcut(definition);
  } catch (error) {
    await fs.promises.unlink(temporary).catch(() => {});
    throw new Error(`Impossible d’installer InterMovies dans AppData : ${error.message}`);
  }
}

async function findVisibleWindow(executable, waitMilliseconds = 0) {
  if (process.platform !== 'win32') return null;
  const targetPath = executable.replace(/'/g, "''");
  const processName = path.parse(executable).name.replace(/'/g, "''");
  const script = [
    "$ProgressPreference = 'SilentlyContinue'",
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$targetPath = '${targetPath}'`,
    `$processName = '${processName}'`,
    `$deadline = [DateTime]::UtcNow.AddMilliseconds(${waitMilliseconds})`,
    'do {',
    '  $window = Get-Process -Name $processName | Where-Object { $_.Path -and $_.Path -ieq $targetPath -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1 @{Name="pid";Expression={$_.Id}}, @{Name="title";Expression={$_.MainWindowTitle}}',
    '  if ($window) { $window | ConvertTo-Json -Compress; exit 0 }',
    `  if (${waitMilliseconds} -le 0) { break }`,
    '  Start-Sleep -Milliseconds 350',
    '} while ([DateTime]::UtcNow -lt $deadline)',
    'exit 2',
  ].join('; ');
  const encodedScript = Buffer.from(script, 'utf16le').toString('base64');
  const result = await new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodedScript], {
      windowsHide: true,
      timeout: waitMilliseconds + 5000,
    }, (error, stdout) => resolve({ error, stdout: String(stdout || '').trim() }));
  });
  if (!result.stdout) return null;
  let window;
  try {
    window = JSON.parse(result.stdout);
  } catch {
    throw new Error(`Impossible de vérifier la fenêtre de ${path.basename(executable)}.`);
  }
  return Number.isInteger(window.pid) && window.pid > 0 ? window : null;
}

function reportDownloadProgress(id, downloaded, total) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const percent = total > 0 ? Math.min(100, Math.floor(downloaded / total * 100)) : null;
  mainWindow.webContents.send('apps:download-progress', { id, downloaded, total, percent });
}

async function downloadReleaseInstaller(definition, installer) {
  const response = await fetch(installer.url, {
    headers: { 'User-Agent': 'InterHub' },
    signal: AbortSignal.timeout(180000),
  });
  const finalUrl = new URL(response.url);
  if (!response.ok || finalUrl.protocol !== 'https:'
    || !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(finalUrl.hostname)) {
    throw new Error(`Impossible de télécharger l’installateur de ${definition.name} (HTTP ${response.status}).`);
  }
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > 0 && contentLength !== installer.size) {
    throw new Error(`La taille de l’installateur de ${definition.name} ne correspond pas à la release.`);
  }
  if (!response.body) throw new Error(`La release de ${definition.name} n’a fourni aucun fichier.`);

  const downloadDirectory = installersDirectory;
  await fs.promises.mkdir(downloadDirectory, { recursive: true });
  let destination = path.join(downloadDirectory, installer.name);
  if (fs.existsSync(destination)) {
    const extension = path.extname(installer.name);
    const basename = path.basename(installer.name, extension);
    destination = path.join(downloadDirectory, `${basename}-${Date.now()}${extension}`);
  }
  const temporary = `${destination}.${process.pid}.part`;
  let downloaded = 0;
  let lastReportedAt = 0;
  const progress = new Transform({
    transform(chunk, encoding, callback) {
      downloaded += chunk.length;
      const now = Date.now();
      if (now - lastReportedAt >= 250 || downloaded === installer.size) {
        reportDownloadProgress(definition.id, downloaded, installer.size);
        lastReportedAt = now;
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body), progress, fs.createWriteStream(temporary, { flags: 'wx' }));
    if (downloaded !== installer.size) {
      throw new Error(`Téléchargement incomplet de l’installateur de ${definition.name}.`);
    }
    await fs.promises.rename(temporary, destination);
    return destination;
  } catch (error) {
    await fs.promises.unlink(temporary).catch(() => {});
    throw error;
  }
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
        if (!version || typeof installer.browser_download_url !== 'string') continue;

        const pageUrl = new URL(release.html_url);
        const repositoryPath = new URL(definition.repositoryUrl).pathname;
        if (pageUrl.hostname !== 'github.com' || !pageUrl.pathname.startsWith(`${repositoryPath}/releases/tag/`)) {
          throw new Error('Lien de version Windows GitHub invalide.');
        }
        const installerUrl = new URL(installer.browser_download_url);
        if (installerUrl.protocol !== 'https:' || installerUrl.hostname !== 'github.com'
          || !installerUrl.pathname.startsWith(`${repositoryPath}/releases/download/`)
          || !Number.isSafeInteger(installer.size) || installer.size <= 0 || installer.size > 1024 ** 3) {
          throw new Error('Lien ou taille de l’installateur Windows GitHub invalide.');
        }
        const result = {
          version,
          pageUrl: pageUrl.href,
          installer: { name: installer.name, url: installerUrl.href, size: installer.size },
        };
        windowsReleaseCache.set(definition.releasesApiUrl, {
          release: result,
          expiresAt: Date.now() + updateCacheTtl,
        });
        return result;
      }
      windowsReleaseCache.set(definition.releasesApiUrl, {
        release: null,
        expiresAt: Date.now() + updateCacheTtl,
      });
      return null;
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
    installLocation && path.join(installLocation, path.basename(definition.defaultInstall)),
  ].filter(Boolean);
  for (const candidate of installedCandidates) {
    if (isValidExecutable(definition, candidate)) {
      return { executable: candidate, source: 'Installée', registered: true, uninstallable: true };
    }
  }

  const saved = savedPaths[definition.id];
  if (isValidExecutable(definition, saved)) return { executable: saved, source: 'Choisie sur cet appareil', uninstallable: true };
  if (isValidExecutable(definition, definition.defaultInstall)) {
    return { executable: definition.defaultInstall, source: 'Installée dans InterHub', uninstallable: definition.id === 'movies', managedByHub: definition.id === 'movies' };
  }
  if (isValidExecutable(definition, definition.legacyInstall)) {
    return { executable: definition.legacyInstall, source: 'Installée', uninstallable: false };
  }

  const workspace = path.resolve(app.getAppPath(), '..');
  const source = path.join(workspace, definition.sourceDir);
  const localElectron = path.join(source, 'node_modules', 'electron', 'dist', 'electron.exe');
  const builtEntry = path.join(source, 'dist', 'index.html');
  if (fs.existsSync(localElectron) && fs.existsSync(builtEntry)) {
    return { executable: localElectron, source: 'Version locale prête', appArgument: source, uninstallable: false };
  }

  const startMenuApp = await findStartMenuApp(definition);
  if (startMenuApp) {
    return { executable: null, source: 'Installée via le menu Démarrer', startMenuApp, uninstallable: false };
  }

  return { executable: null, source: 'À installer', uninstallable: false };
}

function findInstaller(definition, requiredVersion = null) {
  const workspace = path.resolve(app.getAppPath(), '..');
  const directories = [
    installersDirectory,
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

async function openOrInstallRelease(definition, installer, source, version) {
  if (definition.id === 'movies') {
    await installPortableMovie(installer);
    return { source: 'installed', version };
  }
  const error = await shell.openPath(installer);
  if (error) throw new Error(`Impossible d’ouvrir l’installateur : ${error}`);
  return { source, version };
}

async function installApp(id) {
  const definition = apps[id];
  if (!definition) throw new Error('Application inconnue.');
  const release = definition.releasesApiUrl ? await getLatestWindowsRelease(definition) : null;
  const installer = findInstaller(definition, release?.version);
  if (installer) {
    return openOrInstallRelease(definition, installer, 'local', release?.version);
  }
  if (release) {
    const downloadedInstaller = await downloadReleaseInstaller(definition, release.installer);
    return openOrInstallRelease(definition, downloadedInstaller, 'downloaded', release.version);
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
    const [update, window] = await Promise.all([
      checkForUpdate(definition, install),
      install.executable && !install.appArgument
        ? findVisibleWindow(install.executable)
        : install.startMenuApp
          ? findVisibleStartMenuWindow(definition)
          : Promise.resolve(null),
    ]);
    const processRef = running.get(definition.id);
    const isRunning = install.appArgument
      ? Boolean(processRef && processRef.exitCode === null && !processRef.killed)
      : Boolean(window);
    if (isRunning && window) running.set(definition.id, { pid: window.pid });
    else if (processRef) running.delete(definition.id);
    const isInstalled = Boolean(install.executable || install.startMenuApp);
    return {
      id: definition.id,
      name: definition.name,
      description: definition.description,
      accent: definition.accent,
      status: isRunning ? 'running' : !isInstalled ? 'missing' : update.status === 'available' ? 'update' : 'ready',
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

function completeSetup(input) {
  if (!input || !Array.isArray(input.selectedApps)
    || input.selectedApps.some(id => !Object.hasOwn(apps, id))
    || !input.selectedApps.length
    || typeof input.backgroundMusic !== 'boolean'
    || typeof input.backgroundVolume !== 'number'
    || !Number.isFinite(input.backgroundVolume)
    || input.backgroundVolume < 0 || input.backgroundVolume > 1) {
    throw new Error('Les choix de la configuration sont invalides.');
  }

  const selectedApps = [...new Set(input.selectedApps)];
  ensureSuiteDirectories();
  setupPreferences = {
    ...setupPreferences,
    completed: true,
    selectedApps,
    backgroundMusic: input.backgroundMusic,
    backgroundVolume: input.backgroundVolume,
  };
  saveSetupPreferences();

  if (mainWindow && !mainWindow.isDestroyed()) {
    const workArea = screen.getDisplayMatching(mainWindow.getBounds()).workArea;
    const width = Math.min(1180, workArea.width);
    const height = Math.min(800, workArea.height);
    mainWindow.setBounds({
      x: workArea.x + Math.round((workArea.width - width) / 2),
      y: workArea.y + Math.round((workArea.height - height) / 2),
      width,
      height,
    });
  }
}

function createWindow() {
  const workArea = screen.getPrimaryDisplay().workArea;
  const firstRun = !setupPreferences.completed;
  const width = firstRun ? workArea.width : Math.min(1180, workArea.width);
  const height = firstRun ? workArea.height : Math.min(800, workArea.height);
  mainWindow = new BrowserWindow({
    width,
    height,
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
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

  const startMenuApp = await findStartMenuApp(definition);
  if (!startMenuApp) throw new Error('Application introuvable.');
  const existingWindow = await findVisibleStartMenuWindow(definition);
  if (existingWindow) {
    running.set(id, { pid: existingWindow.pid });
    return { apps: await getApps() };
  }
  const launchedWindow = await launchFromStartMenu(definition);
  running.set(id, { pid: launchedWindow.pid });
  return { apps: await getApps() };
}

async function stopApp(id) {
  const processRef = running.get(id);
  if (!processRef) return { apps: await getApps() };

  if (process.platform === 'win32' && processRef.pid) {
    const result = await runFile('taskkill.exe', ['/PID', String(processRef.pid), '/T', '/F']);
    if (!result.ok) throw new Error('Impossible d’arrêter le processus. Fermez l’application puis réessayez.');
  } else if (processRef.exitCode === null) {
    processRef.kill('SIGTERM');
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
  const isHubManagedInstall = Boolean(install.managedByHub);
  const message = isRegisteredInstall
    ? `Désinstaller ${definition.name} de cet appareil ? Ses fichiers personnels ne seront pas supprimés.`
    : isHubManagedInstall
      ? `Retirer ${definition.name} du dossier InterHub ? Les données personnelles seront conservées.`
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
    if (isHubManagedInstall) {
      await removeStartMenuShortcut(definition);
      await fs.promises.rm(path.dirname(install.executable), { recursive: true, force: false });
    } else await fs.promises.unlink(install.executable);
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
  try {
    loadSetupPreferences();
  } catch (error) {
    dialog.showErrorBox('InterHub — préférences', error.message);
  }
  ipcMain.handle('setup:state', () => ({
    completed: setupPreferences.completed,
    selectedApps: setupPreferences.selectedApps,
    theme: setupPreferences.theme,
    installDirectory: suiteDirectory,
    backgroundMusic: setupPreferences.backgroundMusic,
    backgroundVolume: setupPreferences.backgroundVolume,
  }));
  ipcMain.handle('setup:complete', async (_, input) => {
    completeSetup(input);
    return { apps: await getApps() };
  });
  ipcMain.handle('setup:audio', (_, input) => {
    if (!input || typeof input.enabled !== 'boolean'
      || typeof input.volume !== 'number' || !Number.isFinite(input.volume)
      || input.volume < 0 || input.volume > 1) {
      throw new Error('Les préférences audio sont invalides.');
    }
    setupPreferences = {
      ...setupPreferences,
      backgroundMusic: input.enabled,
      backgroundVolume: input.volume,
    };
    saveSetupPreferences();
    return true;
  });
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
