import path from 'path'
import { app, ipcMain } from 'electron'
import serve from 'electron-serve'
import { addKnowledge, retrieveKnowledge } from './services/knowledge'
import { generateText } from './services/gemini'

const isProd = process.env.NODE_ENV === 'production'

// Persistent user profile store (onboarding state, cloned agent ID, voice ID)
const Store = require('electron-store')
const userStore = new Store({ name: 'user-profile' })

if (isProd) {
  serve({ directory: 'app' })
} else {
  app.setPath('userData', `${app.getPath('userData')} (development)`)
}

// Fix to prevent WebRTC/Network Service crashes in Electron
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns')
app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer')

;(async () => {
  await app.whenReady()

  // Grant media permissions (microphone/camera) automatically so ElevenLabs can capture audio
  const { session, systemPreferences } = require('electron')
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true)
    } else {
      callback(false)
    }
  })

  // Explicitly ask macOS for microphone permissions to prevent Network Service crash
  if (process.platform === 'darwin') {
    const status = systemPreferences.getMediaAccessStatus('microphone')
    if (status !== 'granted') {
      try {
        await systemPreferences.askForMediaAccess('microphone')
      } catch (e) {
        console.error('Failed to get microphone permissions:', e)
      }
    }
  }

  const { screen, BrowserWindow } = require('electron')
  const { width: screenW, height: screenH } = screen.getPrimaryDisplay().workAreaSize

  const mainWindow = new BrowserWindow({
    width: screenW,
    height: screenH,
    x: 0,
    y: 0,
    transparent: true,
    frame: false,
    resizable: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  })



  if (isProd) {
    await mainWindow.loadURL('app://./home')
  } else {
    const port = process.argv[2]
    await mainWindow.loadURL(`http://localhost:${port}/home`)
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  }
})()

app.on('ready', () => {
  const { globalShortcut, BrowserWindow } = require('electron')

  globalShortcut.register('CommandOrControl+Shift+I', () => {
    const win = BrowserWindow.getFocusedWindow()
    if (win) {
      win.webContents.toggleDevTools()
    }
  })

  // Dev shortcut: Cmd+Shift+R resets onboarding and reloads the app
  globalShortcut.register('CommandOrControl+Shift+R', () => {
    console.log('[Dev] Resetting onboarding state...')
    userStore.clear()
    const win = BrowserWindow.getFocusedWindow()
    if (win) {
      win.webContents.reload()
    }
  })
})

app.on('window-all-closed', () => {
  app.quit()
})

ipcMain.on('message', async (event, arg) => {
  event.reply('message', `${arg} World!`)
})

// IPC: Custom resize handler for the frameless transparent window
ipcMain.on('resize-window', (event, { width, height }) => {
  const win = require('electron').BrowserWindow.getFocusedWindow()
  if (win) {
    const currentBounds = win.getBounds()
    win.setBounds({
      x: currentBounds.x,
      y: currentBounds.y,
      width: Math.max(400, width), // Min width
      height: Math.max(300, height), // Min height
    })
  }
})

// IPC: ElevenLabs Agent Tools - "add_knowledge" and "retrieve_knowledge"
function getKbPath() {
  return path.join(app.getPath('userData'), 'knowledge_base.json')
}

ipcMain.handle('add-knowledge', async (event, text) => {
  console.log(`[IPC] add-knowledge: "${text?.slice(0, 80)}..."`)
  return await addKnowledge(text, getKbPath())
})

ipcMain.handle('retrieve-knowledge', async (event, query, topK) => {
  console.log(`[IPC] retrieve-knowledge: "${query}" (topK=${topK})`)
  return await retrieveKnowledge(query, topK || 3, getKbPath())
})

ipcMain.handle('gemini-generate', async (event, prompt) => {
  console.log(`[IPC] gemini-generate: "${prompt?.slice(0, 80)}..."`)
  return await generateText(prompt)
})

ipcMain.handle('generate-visual', async (event, prompt) => {
  console.log(`[IPC] generate-visual: "${prompt?.slice(0, 80)}..."`)
  const { generateImage } = require('./services/gemini')
  return await generateImage(prompt)
})

// IPC: Window interaction passing (Click-through)
ipcMain.on('set-ignore-mouse-events', (event, ignore, options) => {
  const win = require('electron').BrowserWindow.fromWebContents(event.sender)
  if (win) {
    win.setIgnoreMouseEvents(ignore, options)
  }
})

ipcMain.on('generate-exercise', async (event, query) => {
  console.log(`[IPC] generate-exercise: "${query?.slice(0, 80)}..."`);
  const { generateCodeExerciseStream } = require('./services/gemini');

  try {
    await generateCodeExerciseStream(query, (chunkText) => {
      event.sender.send('exercise-chunk', chunkText);
    });
    event.sender.send('exercise-done');
  } catch (err) {
    console.error('[IPC] Error generating exercise:', err);
    event.sender.send('exercise-error', err.message);
  }
});

// IPC: User profile persistence for onboarding state
ipcMain.handle('get-user-profile', () => {
  return userStore.store
})

ipcMain.handle('set-user-profile', (_, data) => {
  Object.entries(data).forEach(([k, v]) => userStore.set(k, v))
  return userStore.store
})

// IPC: Download a GLB from URL and overwrite renderer/public/avatar.glb
// Used after fal-ai/meshy converts the user's photo to a 3D model.
ipcMain.handle('download-and-replace-avatar', async (_, glbUrl) => {
  const https = require('https')
  const http = require('http')
  const fs = require('fs')

  // In dev the Next.js server serves from renderer/public/; in prod from app/
  const avatarPath = isProd
    ? path.join(__dirname, '..', 'app', 'avatar.glb')
    : path.join(__dirname, '..', 'renderer', 'public', 'avatar.glb')

  console.log(`[IPC] download-and-replace-avatar: ${glbUrl} → ${avatarPath}`)

  return new Promise((resolve, reject) => {
    const protocol = glbUrl.startsWith('https') ? https : http
    const file = fs.createWriteStream(avatarPath)

    protocol.get(glbUrl, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`Download failed: HTTP ${res.statusCode}`))
        return
      }
      res.pipe(file)
      file.on('finish', () => {
        file.close()
        console.log('[IPC] avatar.glb replaced successfully')
        resolve({ success: true, path: avatarPath })
      })
    }).on('error', (err) => {
      fs.unlink(avatarPath, () => {})
      reject(err)
    })
  })
})
