# Coin Collector - Node.js Multiplayer Game

A real-time multiplayer game demonstrating client-server architecture with authoritative server design, network latency simulation, and entity interpolation.

Built with **Node.js** (server) and **HTML5 Canvas** (client).

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Architecture](#architecture)
- [Installation](#installation)
- [Running the Game](#running-the-game)
- [Controls](#controls)
- [Technical Details](#technical-details)

## Overview

Coin Collector is a multiplayer game where players compete to collect coins that spawn randomly on the map. This implementation demonstrates:

- **Server-Authoritative Architecture**: All game state is managed by the server
- **Network Latency Simulation**: 200ms artificial latency on all messages
- **Entity Interpolation**: Smooth rendering despite network delays
- **Client-Side Prediction**: Responsive local player movement

## Features

### Game Features

- 2-4 player multiplayer support
- Random coin spawning every 3 seconds
- 2-minute timed matches
- Real-time score tracking
- Winner announcement at game end

### Technical Features

- **Server Authority**: Clients send only input intent, server validates everything
- **200ms Latency Simulation**: Both client→server and server→client
- **Entity Interpolation**: Remote players move smoothly using position buffering
- **Client-Side Prediction**: Local player responds immediately to input
- **WebSocket Communication**: Real-time bidirectional messaging
- **HTML5 Canvas**: No external game framework dependencies

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    NODE.JS GAME SERVER                          │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────────────┐   │
│  │ Game State  │  │  Physics &   │  │  WebSocket Server     │   │
│  │ (Authority) │  │  Collisions  │  │  (ws library)         │   │
│  └─────────────┘  └──────────────┘  └───────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
                              ▲
                              │ WebSocket (with 200ms latency)
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    BROWSER GAME CLIENT                          │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────────────┐   │
│  │   Canvas    │  │ Interpolation│  │  WebSocket Client     │   │
│  │  Renderer   │  │   System     │  │  (Browser API)        │   │
│  └─────────────┘  └──────────────┘  └───────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

## Installation

### Prerequisites

- Node.js 14 or higher
- npm (comes with Node.js)
- Modern web browser (Chrome, Firefox, Edge)

### Setup

1. **Navigate to the project directory:**

   ```bash
   cd coin_collector
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

## Running the Game

### Quick Start (Windows)

- Double-click `run_server.bat` to start the server.
- Double-click `run_client.bat` to open the client in your browser.
- Open another browser window/tab and run `run_client.bat` again for a second player.

### Step 1: Start the Server

```bash
npm start
```

Or:

```bash
node server/game_server.js
```

You should see:

```
==================================================
  COIN COLLECTOR - Authoritative Game Server (Node.js)
==================================================
[SERVER] Initialized with 200ms simulated latency
[SERVER] Starting on ws://localhost:8765
[SERVER] Listening for connections...
[SERVER] Waiting for 2 players to start...
```

### Step 2: Open Client(s)

Open the client in your web browser:

**Option A - Direct file (simplest):**

- Open `client/index.html` directly in your browser
- Open it again in another browser window/tab

**Option B - Using a local server:**

```bash
# Using Python
cd client
python -m http.server 8080
# Then open http://localhost:8080

# Using Node.js (npx)
npx serve client
```

**Option C - With name in URL:**

```
file:///path/to/client/index.html?name=Player1
```

### Step 3: Play!

- Enter your name and click "Join Game"
- When 2 players connect, the game starts after a 3-second countdown
- Collect coins to earn points
- The player with the most points after 2 minutes wins!

## Controls

| Key   | Action                    |
| ----- | ------------------------- |
| W / ↑ | Move Up                   |
| S / ↓ | Move Down                 |
| A / ← | Move Left                 |
| D / → | Move Right                |
| Space | Restart (after game over) |
| ESC   | Disconnect                |

## Technical Details

### Network Protocol

All messages use JSON over WebSocket:

```json
{
    "type": "message_type",
    "data": { ... }
}
```

### Latency Simulation

Latency is simulated at multiple points:

- **Client → Server**: 200ms delay before server processes
- **Server → Client**: 200ms delay before client receives

**Total Round-Trip Latency: ~400ms**

### Entity Interpolation

Remote players are rendered using interpolation:

1. Position snapshots buffered with timestamps
2. Rendering happens ~100ms in the past
3. Linear interpolation between buffered positions
4. Extrapolation when buffer runs dry

### Server Authority

The server validates:

- Player positions (calculated from input)
- Coin positions (randomly generated)
- Collision detection (proximity checks)
- Score tracking (incremented on valid pickup)

## Project Structure

```
coin_collector/
├── server/
│   ├── game_server.js      # WebSocket server & game loop
│   └── game_state.js       # Authoritative game state
├── client/
│   ├── index.html          # Game HTML page
│   ├── constants.js        # Client-side constants
│   └── game_client.js      # Canvas renderer & game logic
├── shared/
│   └── constants.js        # Shared configuration (server)
├── package.json
└── README.md
```

 

## Demo Checklist

- Two clients visible side-by-side
- Smooth remote player motion despite 200ms latency
- Server-side scoring on valid coin pickups
- Clear end-of-match winner display

## Troubleshooting

- If the client cannot connect, ensure the server shows "Listening for connections" and that port `8765` is not blocked by a firewall.
- If double-clicking `.bat` files does nothing, right-click and run via PowerShell, or run from terminal:
  - `./run_server.bat`
  - `./run_client.bat`
- If you changed the server port, update `WS_URL` in `client/constants.js` to match.

## AI Disclaimer

Used ChatGPT to refine the README to make it more presentable and readable.
