import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const distDir = join(root, 'dist')
const portableRoot = join(root, 'release', 'Watchout-Erizos-Portable')
const appDir = join(portableRoot, 'app')

rmSync(portableRoot, { recursive: true, force: true })
mkdirSync(appDir, { recursive: true })

cpSync(distDir, appDir, { recursive: true })
cpSync(join(root, 'portable', 'Lancer.bat'), join(portableRoot, 'Lancer.bat'))
cpSync(join(root, 'portable', 'serve.ps1'), join(portableRoot, 'serve.ps1'))

console.log(`Portable build ready: ${portableRoot}`)
