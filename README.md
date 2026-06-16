# Watchout|Erizos Templates

Application pour créer et exporter des fichiers template Erizos depuis un show Watchout.

## Développement

```bash
npm install
npm run dev
```

Le serveur Vite écoute sur **http://127.0.0.1:5175** (`strictPort: true`).

Le port **5173** (défaut Vite) est réservé au projet **ticker-manager** (PL_Ticker) dans le même environnement de travail. Ne pas le réutiliser ici.

Raccourci Windows : `start.bat`.

## Build

```bash
npm run build
```

## Application Electron (portable .exe)

```bash
npm run build:exe
```

Produit : `release/Watchout-Erizos-Bridge-Portable.exe`

## Build portable (serveur web + batch)

```bash
npm run build:portable
```

Le serveur portable (`portable/serve.ps1`) utilise aussi le port **5175** par défaut.
