
import { spawn } from 'child_process'
import { createInterface } from 'readline'
import { randomUUID } from 'crypto'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const PROJECT_ROOT = path.resolve(__dirname, '../../..')

const PYTHON_PATH = path.join(
  PROJECT_ROOT,
  'piper-env',
  ...(process.platform === 'win32'
    ? ['Scripts', 'python.exe']
    : ['bin', 'python'])
)

const PYTHON_SCRIPT = path.join(__dirname, 'piperService.py')

let pythonProcess = null
let pythonReader = null

const pendingRequests = new Map()

function rejectPendingRequests(error) {
  for (const { reject } of pendingRequests.values()) {
    reject(error)
  }

  pendingRequests.clear()
}

function startPythonProcess() {
  if (pythonProcess) {
    return pythonProcess
  }

  const process = spawn(PYTHON_PATH, [PYTHON_SCRIPT])

  pythonProcess = process

  pythonReader = createInterface({
    input: process.stdout
  })

  pythonReader.on('line', line => {
    let response

    try {
      response = JSON.parse(line)
    } catch {
      console.error('Réponse JSON invalide de Piper :', line)
      return
    }

    const pending = pendingRequests.get(response.id)

    if (!pending) return

    pendingRequests.delete(response.id)

    if (response.error) {
      pending.reject(new Error(response.error))
    } else {
      pending.resolve(Buffer.from(response.audio, 'base64'))
    }
  })

  process.stderr.on('data', data => {
    console.error('[Piper]', data.toString())
  })

  process.on('error', error => {
    rejectPendingRequests(error)
    pythonProcess = null
    pythonReader = null
  })

  process.on('close', code => {
    rejectPendingRequests(
      new Error(`Le processus Piper s'est arrêté (code ${code}).`)
    )

    pythonProcess = null
    pythonReader = null
  })

  return process
}

export function generateSpeech(text, language = 'fr') {
  return new Promise((resolve, reject) => {
    const process = startPythonProcess()
    const id = randomUUID()

    pendingRequests.set(id, { resolve, reject })

    const request = JSON.stringify({
      id,
      text,
      language
    }) + '\n'

    process.stdin.write(request, error => {
      if (error) {
        pendingRequests.delete(id)
        reject(error)
      }
    })
  })
}
