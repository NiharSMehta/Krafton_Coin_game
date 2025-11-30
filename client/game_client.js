/**
 * Coin Collector - HTML5 Canvas Game Client
 * Features client-side prediction, entity interpolation, and latency simulation
 */

// ============================================================================
// INTERPOLATION SYSTEM
// ============================================================================

class InterpolatedEntity {
    constructor(entityId) {
        this.entityId = entityId;
        this.positionBuffer = []; // Array of { timestamp, position }
        this.maxBufferSize = 20;
    }

    addSnapshot(position, timestamp) {
        this.positionBuffer.push({ timestamp, position: { ...position } });
        if (this.positionBuffer.length > this.maxBufferSize) {
            this.positionBuffer.shift();
        }
    }

    getInterpolatedPosition(renderTime) {
        if (this.positionBuffer.length < 2) {
            return this.positionBuffer.length > 0 
                ? this.positionBuffer[this.positionBuffer.length - 1].position 
                : { x: 0, y: 0 };
        }

        // Find two snapshots to interpolate between
        let before = null;
        let after = null;

        for (let i = 0; i < this.positionBuffer.length; i++) {
            const snapshot = this.positionBuffer[i];
            if (snapshot.timestamp <= renderTime) {
                before = snapshot;
            } else {
                after = snapshot;
                break;
            }
        }

        // Handle edge cases
        if (!before) {
            return this.positionBuffer[0].position;
        }

        if (!after) {
            // Extrapolate from last two positions
            if (this.positionBuffer.length >= 2) {
                const p1 = this.positionBuffer[this.positionBuffer.length - 2];
                const p2 = this.positionBuffer[this.positionBuffer.length - 1];
                
                const dt = p2.timestamp - p1.timestamp;
                if (dt > 0) {
                    const vx = (p2.position.x - p1.position.x) / dt;
                    const vy = (p2.position.y - p1.position.y) / dt;
                    
                    const timeSince = Math.min(renderTime - p2.timestamp, 200);
                    
                    return {
                        x: p2.position.x + vx * timeSince,
                        y: p2.position.y + vy * timeSince
                    };
                }
            }
            return this.positionBuffer[this.positionBuffer.length - 1].position;
        }

        // Linear interpolation
        const dt = after.timestamp - before.timestamp;
        if (dt <= 0) return after.position;

        const t = Math.max(0, Math.min(1, (renderTime - before.timestamp) / dt));
        
        return {
            x: before.position.x + (after.position.x - before.position.x) * t,
            y: before.position.y + (after.position.y - before.position.y) * t
        };
    }
}

// ============================================================================
// NETWORK CLIENT
// ============================================================================

class NetworkClient {
    constructor() {
        this.ws = null;
        this.connected = false;
        this.playerId = null;
        this.colorIndex = 0;
        this.messageCallbacks = [];
        this.inputSequence = 0;
        
        // Latency simulation
        this.outgoingQueue = [];
        this.incomingQueue = [];
    }

    connect(playerName) {
        const wsUrl = `ws://localhost:${Constants.SERVER_PORT}`;
        console.log(`[CLIENT] Connecting to ${wsUrl}...`);
        
        this.ws = new WebSocket(wsUrl);
        
        this.ws.onopen = () => {
            console.log('[CLIENT] Connected to server');
            this.connected = true;
            
            // Send join message (with latency)
            this.send({
                type: MessageType.JOIN,
                data: { name: playerName }
            });
        };
        
        this.ws.onmessage = (event) => {
            // Queue incoming message with latency
            const deliverAt = Date.now() + Constants.SIMULATED_LATENCY;
            this.incomingQueue.push({ deliverAt, message: event.data });
        };
        
        this.ws.onclose = () => {
            console.log('[CLIENT] Disconnected from server');
            this.connected = false;
        };
        
        this.ws.onerror = (error) => {
            console.error('[CLIENT] WebSocket error:', error);
        };
    }

    send(message) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        
        const jsonMsg = JSON.stringify(message);
        const deliverAt = Date.now() + Constants.SIMULATED_LATENCY;
        this.outgoingQueue.push({ deliverAt, message: jsonMsg });
    }

    sendInput(directions) {
        this.inputSequence++;
        this.send({
            type: MessageType.INPUT,
            data: { directions, sequence: this.inputSequence }
        });
    }

    processQueues() {
        const now = Date.now();
        
        // Process outgoing
        while (this.outgoingQueue.length > 0 && this.outgoingQueue[0].deliverAt <= now) {
            const { message } = this.outgoingQueue.shift();
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                this.ws.send(message);
            }
        }
        
        // Process incoming
        const messages = [];
        while (this.incomingQueue.length > 0 && this.incomingQueue[0].deliverAt <= now) {
            const { message } = this.incomingQueue.shift();
            try {
                messages.push(JSON.parse(message));
            } catch (e) {
                console.error('[CLIENT] Failed to parse message');
            }
        }
        
        return messages;
    }

    disconnect() {
        if (this.ws) {
            this.ws.close();
        }
    }
}

// ============================================================================
// GAME CLIENT
// ============================================================================

class CoinCollectorClient {
    constructor(playerName) {
        this.playerName = playerName;
        
        // Canvas
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        
        // Network
        this.network = new NetworkClient();
        
        // Interpolation for remote players
        this.interpolatedEntities = new Map();
        
        // Game state
        this.state = GameState.CONNECTING;
        this.localPlayerId = null;
        this.localColorIndex = 0;
        this.localPosition = { x: Constants.WORLD_WIDTH / 2, y: Constants.WORLD_HEIGHT / 2 };
        this.localScore = 0;
        
        // Game data
        this.players = new Map();
        this.coins = new Map();
        this.predictedCollectedCoins = new Set();
        this.confirmedCollectedCoins = new Set();
        this.timeRemaining = 0;
        
        // Lobby data
        this.lobbyPlayerCount = 0;
        this.lobbyRequired = 2;
        this.lobbyPlayerNames = [];
        this.countdown = null;
        
        // Game over data
        this.winnerName = '';
        this.finalScores = {};
        
        // Input
        this.activeInputs = new Set();
        this.lastInputTime = 0;
        
        // Timing
        this.lastUpdateTime = Date.now();
        
        // Latency measurement
        this.measuredLatency = Constants.SIMULATED_LATENCY * 2;
        this.lastInputSendTime = 0;
        this.pendingLatencyMeasurement = false;
        
        // Animation
        this.coinPulse = 0;
        
        // Setup input handlers
        this.setupInputHandlers();
    }

    setupInputHandlers() {
        document.addEventListener('keydown', (e) => this.handleKeyDown(e));
        document.addEventListener('keyup', (e) => this.handleKeyUp(e));
    }

    handleKeyDown(e) {
        if (e.repeat) return;
        
        switch (e.code) {
            case 'KeyW':
            case 'ArrowUp':
                this.activeInputs.add(InputDirection.UP);
                break;
            case 'KeyS':
            case 'ArrowDown':
                this.activeInputs.add(InputDirection.DOWN);
                break;
            case 'KeyA':
            case 'ArrowLeft':
                this.activeInputs.add(InputDirection.LEFT);
                break;
            case 'KeyD':
            case 'ArrowRight':
                this.activeInputs.add(InputDirection.RIGHT);
                break;
            case 'Space':
                if (this.state === GameState.GAME_OVER || this.state === GameState.DISCONNECTED) {
                    this.restart();
                }
                break;
            case 'Escape':
                this.network.disconnect();
                this.activeInputs.clear();
                this.state = GameState.DISCONNECTED;
                break;
        }
    }

    handleKeyUp(e) {
        switch (e.code) {
            case 'KeyW':
            case 'ArrowUp':
                this.activeInputs.delete(InputDirection.UP);
                break;
            case 'KeyS':
            case 'ArrowDown':
                this.activeInputs.delete(InputDirection.DOWN);
                break;
            case 'KeyA':
            case 'ArrowLeft':
                this.activeInputs.delete(InputDirection.LEFT);
                break;
            case 'KeyD':
            case 'ArrowRight':
                this.activeInputs.delete(InputDirection.RIGHT);
                break;
        }
    }

    start() {
        console.log(`[CLIENT] Starting as '${this.playerName}'`);
        this.network.connect(this.playerName);
        this.gameLoop();
    }

    restart() {
        console.log('[CLIENT] Restarting...');
        this.network.disconnect();
        
        // Reset state
        this.state = GameState.CONNECTING;
        this.localPlayerId = null;
        this.localPosition = { x: Constants.WORLD_WIDTH / 2, y: Constants.WORLD_HEIGHT / 2 };
        this.localScore = 0;
        this.players.clear();
        this.coins.clear();
        this.predictedCollectedCoins.clear();
        this.confirmedCollectedCoins.clear();
        this.interpolatedEntities.clear();
        this.countdown = null;
        this.activeInputs.clear();
        
        // Reconnect
        setTimeout(() => {
            this.network = new NetworkClient();
            this.network.connect(this.playerName);
        }, 500);
    }

    gameLoop() {
        const now = Date.now();
        const deltaTime = (now - this.lastUpdateTime) / 1000;
        this.lastUpdateTime = now;
        
        // Process network messages
        this.processNetworkMessages();
        
        // Update game state
        this.update(deltaTime);
        
        // Render
        this.render();
        
        // Update UI
        this.updateUI();
        
        // Next frame
        requestAnimationFrame(() => this.gameLoop());
    }

    processNetworkMessages() {
        const messages = this.network.processQueues();
        
        // Check for player ID
        if (this.network.playerId && !this.localPlayerId) {
            this.localPlayerId = this.network.playerId;
            this.localColorIndex = this.network.colorIndex;
        }
        
        for (const message of messages) {
            this.handleServerMessage(message);
        }
    }

    handleServerMessage(message) {
        switch (message.type) {
            case MessageType.WELCOME:
                this.localPlayerId = message.data.playerId;
                this.localColorIndex = message.data.colorIndex;
                this.state = GameState.LOBBY;
                console.log(`[CLIENT] Joined as ${this.localPlayerId}`);
                break;
            
            case MessageType.LOBBY_UPDATE:
                this.lobbyPlayerCount = message.data.playerCount;
                this.lobbyRequired = message.data.required;
                this.lobbyPlayerNames = message.data.playerNames || [];
                break;
            
            case MessageType.GAME_START:
                this.countdown = message.data.countdown;
                console.log(`[CLIENT] Game starting in ${this.countdown}...`);
                break;
            
            case MessageType.GAME_STATE:
                this.handleGameState(message.data);
                break;
            
            case MessageType.COIN_COLLECTED:
                this.handleCoinCollected(message.data);
                break;
            
            case MessageType.GAME_OVER:
                this.state = GameState.GAME_OVER;
                this.winnerName = message.data.winnerName;
                this.finalScores = message.data.finalScores;
                console.log(`[CLIENT] Game Over! Winner: ${this.winnerName}`);
                break;
        }
    }

    handleGameState(data) {
        const now = Date.now();
        
        // Measure latency
        if (this.pendingLatencyMeasurement && this.lastInputSendTime > 0) {
            const rtt = now - this.lastInputSendTime;
            this.measuredLatency = Math.round(this.measuredLatency * 0.7 + rtt * 0.3);
            this.pendingLatencyMeasurement = false;
        }
        
        // Update game state
        if (data.gameStarted && this.state === GameState.LOBBY) {
            this.state = GameState.PLAYING;
            this.countdown = null;
            console.log('[CLIENT] Game started!');
            
            // Initialize local position
            for (const player of data.players) {
                if (player.id === this.localPlayerId) {
                    this.localPosition = { ...player.position };
                    break;
                }
            }
        }
        
        if (data.gameOver && this.state === GameState.PLAYING) {
            this.state = GameState.GAME_OVER;
        }
        
        // Update time
        this.timeRemaining = data.gameTimeRemaining;
        
        // Update players and interpolation
        this.players.clear();
        for (const playerState of data.players) {
            this.players.set(playerState.id, playerState);
            
            if (playerState.id === this.localPlayerId) {
                // Update local score from server (authoritative)
                this.localScore = playerState.score;
                
                // Anti-cheat position check only
                const dx = playerState.position.x - this.localPosition.x;
                const dy = playerState.position.y - this.localPosition.y;
                const distance = Math.sqrt(dx * dx + dy * dy);
                
                if (distance > 200) {
                    console.log(`[CLIENT] Large desync (${distance.toFixed(0)}px), correcting...`);
                    this.localPosition = { ...playerState.position };
                }
            } else {
                // Remote player - add to interpolation
                if (!this.interpolatedEntities.has(playerState.id)) {
                    this.interpolatedEntities.set(playerState.id, new InterpolatedEntity(playerState.id));
                }
                this.interpolatedEntities.get(playerState.id).addSnapshot(
                    playerState.position,
                    data.serverTime
                );
            }
        }
        
        // Clean up disconnected players from interpolation
        for (const entityId of this.interpolatedEntities.keys()) {
            if (!this.players.has(entityId)) {
                this.interpolatedEntities.delete(entityId);
            }
        }
        
        // Update coins
        const serverCoinIds = new Set(data.coins.map(c => c.id));
        
        // Clear stale predictions
        for (const coinId of this.predictedCollectedCoins) {
            if (!serverCoinIds.has(coinId)) {
                this.predictedCollectedCoins.delete(coinId);
            }
        }
        for (const coinId of this.confirmedCollectedCoins) {
            if (!serverCoinIds.has(coinId)) {
                this.confirmedCollectedCoins.delete(coinId);
            }
        }
        
        // Update coins from server
        this.coins.clear();
        for (const coinState of data.coins) {
            if (!this.confirmedCollectedCoins.has(coinState.id)) {
                this.coins.set(coinState.id, coinState);
            }
        }
    }

    handleCoinCollected(data) {
        const { coinId, collectorId, newScore } = data;
        
        // Mark as confirmed collected
        this.confirmedCollectedCoins.add(coinId);
        
        // Remove from coins and predictions
        this.coins.delete(coinId);
        this.predictedCollectedCoins.delete(coinId);
        
        // Update score if it's us
        if (collectorId === this.localPlayerId) {
            this.localScore = newScore;
            console.log(`[CLIENT] Collected coin! Score: ${newScore}`);
        }
    }

    update(deltaTime) {
        if (this.state !== GameState.PLAYING) return;
        
        const now = Date.now();
        
        // Send input at 30Hz
        if (now - this.lastInputTime >= 1000 / 30) {
            if (this.activeInputs.size > 0) {
                this.network.sendInput(Array.from(this.activeInputs));
                
                if (!this.pendingLatencyMeasurement) {
                    this.lastInputSendTime = now;
                    this.pendingLatencyMeasurement = true;
                }
            } else {
                this.network.sendInput([]);
            }
            this.lastInputTime = now;
        }
        
        // Client-side prediction
        let vx = 0, vy = 0;
        
        if (this.activeInputs.has(InputDirection.UP)) vy -= Constants.PLAYER_SPEED;
        if (this.activeInputs.has(InputDirection.DOWN)) vy += Constants.PLAYER_SPEED;
        if (this.activeInputs.has(InputDirection.LEFT)) vx -= Constants.PLAYER_SPEED;
        if (this.activeInputs.has(InputDirection.RIGHT)) vx += Constants.PLAYER_SPEED;
        
        // Normalize diagonal
        if (vx !== 0 && vy !== 0) {
            const length = Math.sqrt(vx * vx + vy * vy);
            vx = (vx / length) * Constants.PLAYER_SPEED;
            vy = (vy / length) * Constants.PLAYER_SPEED;
        }
        
        // Apply movement
        this.localPosition.x += vx * deltaTime;
        this.localPosition.y += vy * deltaTime;
        
        // Clamp to bounds
        const halfSize = Constants.PLAYER_SIZE / 2;
        this.localPosition.x = Math.max(halfSize, Math.min(Constants.WORLD_WIDTH - halfSize, this.localPosition.x));
        this.localPosition.y = Math.max(halfSize, Math.min(Constants.WORLD_HEIGHT - halfSize, this.localPosition.y));
        
        // Client-side coin collection prediction
        for (const [coinId, coin] of this.coins) {
            if (this.predictedCollectedCoins.has(coinId)) continue;
            
            const dx = this.localPosition.x - coin.position.x;
            const dy = this.localPosition.y - coin.position.y;
            const distance = Math.sqrt(dx * dx + dy * dy);
            
            if (distance < Constants.COIN_PICKUP_RADIUS) {
                this.predictedCollectedCoins.add(coinId);
                console.log(`[CLIENT] Predicted coin collection: ${coinId}`);
            }
        }
        
        // Update animation
        this.coinPulse += deltaTime * 3;
    }

    render() {
        const ctx = this.ctx;
        
        // Enhanced background (gradient + vignette)
        const gradient = ctx.createLinearGradient(0, 0, Constants.WORLD_WIDTH, Constants.WORLD_HEIGHT);
        gradient.addColorStop(0, '#111428');
        gradient.addColorStop(0.5, '#182444');
        gradient.addColorStop(1, '#10121e');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, Constants.WORLD_WIDTH, Constants.WORLD_HEIGHT);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        ctx.rect(0,0,Constants.WORLD_WIDTH,Constants.WORLD_HEIGHT);
        ctx.fill();
        
        // Draw based on state
        switch (this.state) {
            case GameState.CONNECTING:
                this.renderConnecting();
                break;
            case GameState.LOBBY:
                this.renderLobby();
                break;
            case GameState.PLAYING:
                this.renderGame();
                break;
            case GameState.GAME_OVER:
                this.renderGame();
                this.renderGameOver();
                break;
            case GameState.DISCONNECTED:
                this.renderDisconnected();
                break;
        }
    }

    renderConnecting() {
        const ctx = this.ctx;
        ctx.fillStyle = '#ffffff';
        ctx.font = '24px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('Connecting to server...', Constants.WORLD_WIDTH / 2, Constants.WORLD_HEIGHT / 2);
    }

    renderLobby() {
        const ctx = this.ctx;
        
        // Title
        ctx.fillStyle = '#FFD700';
        ctx.font = 'bold 48px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('COIN COLLECTOR', Constants.WORLD_WIDTH / 2, 100);
        
        // Waiting message
        ctx.fillStyle = '#ffffff';
        ctx.font = '28px Arial';
        ctx.fillText(`Waiting for players... (${this.lobbyPlayerCount}/${this.lobbyRequired})`, 
            Constants.WORLD_WIDTH / 2, 200);
        
        // Player list
        ctx.font = '20px Arial';
        this.lobbyPlayerNames.forEach((name, i) => {
            ctx.fillStyle = Constants.PLAYER_COLORS[i % Constants.PLAYER_COLORS.length];
            ctx.fillText(`● ${name}`, Constants.WORLD_WIDTH / 2, 280 + i * 35);
        });
        
        // Countdown
        if (this.countdown !== null) {
            ctx.fillStyle = '#00FF00';
            ctx.font = 'bold 64px Arial';
            ctx.fillText(this.countdown.toString(), Constants.WORLD_WIDTH / 2, 450);
        }
    }

    renderGame() {
        const ctx = this.ctx;
        const renderTime = Date.now() - Constants.INTERPOLATION_DELAY;
        
        // Draw grid
        ctx.strokeStyle = '#242e46';
        ctx.lineWidth = 1;
        for (let x = 0; x < Constants.WORLD_WIDTH; x += 50) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, Constants.WORLD_HEIGHT);
            ctx.stroke();
        }
        for (let y = 0; y < Constants.WORLD_HEIGHT; y += 50) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(Constants.WORLD_WIDTH, y);
            ctx.stroke();
        }
        // Subtle radial spotlight
        const spotlight = ctx.createRadialGradient(
            Constants.WORLD_WIDTH/2,
            Constants.WORLD_HEIGHT/2,
            50,
            Constants.WORLD_WIDTH/2,
            Constants.WORLD_HEIGHT/2,
            500
        );
        spotlight.addColorStop(0,'rgba(255,255,255,0.08)');
        spotlight.addColorStop(1,'rgba(255,255,255,0)');
        ctx.fillStyle = spotlight;
        ctx.fillRect(0,0,Constants.WORLD_WIDTH,Constants.WORLD_HEIGHT);
        
        // Draw coins (skip predicted collected)
        for (const [coinId, coin] of this.coins) {
            if (this.predictedCollectedCoins.has(coinId)) continue;
            
            const pulse = Math.sin(this.coinPulse + parseInt(coinId, 36) % 10) * 0.15 + 1;
            const size = Constants.COIN_SIZE * pulse;
            
            // Multi-layer glow
            ctx.beginPath();
            ctx.arc(coin.position.x, coin.position.y, size + 10, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 200, 0, 0.15)';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(coin.position.x, coin.position.y, size + 4, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 215, 0, 0.35)';
            ctx.fill();
            
            // Coin
            ctx.beginPath();
            ctx.arc(coin.position.x, coin.position.y, size / 2, 0, Math.PI * 2);
            ctx.fillStyle = Constants.COIN_COLOR;
            ctx.fill();
            ctx.strokeStyle = '#FFA500';
            ctx.lineWidth = 2;
            ctx.stroke();
        }
        
        // Draw players
        for (const [playerId, player] of this.players) {
            let position;
            let isLocal = playerId === this.localPlayerId;
            
            if (isLocal) {
                position = this.localPosition;
            } else {
                // Interpolated position for remote players
                const entity = this.interpolatedEntities.get(playerId);
                position = entity ? entity.getInterpolatedPosition(renderTime) : player.position;
            }
            
            const color = Constants.PLAYER_COLORS[player.colorIndex];
            const size = Constants.PLAYER_SIZE;
            
            // Shadow
            ctx.beginPath();
            ctx.ellipse(position.x, position.y + size / 2, size / 2, size / 4, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
            ctx.fill();
            
            // Player glow (local stronger)
            if (isLocal) {
                ctx.beginPath();
                ctx.arc(position.x, position.y, size/2 + 10, 0, Math.PI*2);
                ctx.fillStyle = 'rgba(255,255,255,0.05)';
                ctx.fill();
            }
            ctx.beginPath();
            ctx.arc(position.x, position.y, size / 2, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
            
            // Border (thicker for local player)
            ctx.strokeStyle = isLocal ? '#ffffff' : '#000000';
            ctx.lineWidth = isLocal ? 3 : 2;
            ctx.stroke();
            
            // Name
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 14px Arial';
            ctx.textAlign = 'center';
            ctx.fillText(player.name, position.x, position.y - size / 2 - 10);
            
            // Score
            ctx.font = '12px Arial';
            ctx.fillText(`Score: ${player.score}`, position.x, position.y + size / 2 + 20);
        }
        
        // HUD panel
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = 'rgba(20,25,40,0.65)';
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 2;
        const panelWidth = 760;
        const panelHeight = 50;
        const panelX = (Constants.WORLD_WIDTH - panelWidth)/2;
        const panelY = 8;
        this.roundRect(ctx, panelX, panelY, panelWidth, panelHeight, 12);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // HUD content
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 20px Arial';
        ctx.textAlign = 'center';
        const minutes = Math.floor(this.timeRemaining / 60);
        const seconds = Math.floor(this.timeRemaining % 60);
        ctx.fillText(`Time ${minutes}:${seconds.toString().padStart(2, '0')}`, Constants.WORLD_WIDTH / 2, panelY + 33);
        ctx.textAlign = 'left';
        ctx.fillStyle = Constants.PLAYER_COLORS[this.localColorIndex];
        ctx.fillText(`Score: ${this.localScore}`, panelX + 20, panelY + 33);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#a7b4d1';
        ctx.fillText(`Players: ${this.players.size}`, panelX + panelWidth - 20, panelY + 33);
    }

    renderGameOver() {
        const ctx = this.ctx;
        
        // Overlay gradient
        const overGrad = ctx.createLinearGradient(0,0,0,Constants.WORLD_HEIGHT);
        overGrad.addColorStop(0,'rgba(0,0,0,0.25)');
        overGrad.addColorStop(0.5,'rgba(0,0,0,0.65)');
        overGrad.addColorStop(1,'rgba(0,0,0,0.85)');
        ctx.fillStyle = overGrad;
        ctx.fillRect(0,0,Constants.WORLD_WIDTH,Constants.WORLD_HEIGHT);
        
        // Game Over text
        ctx.fillStyle = '#FFD700';
        ctx.font = 'bold 54px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('GAME OVER', Constants.WORLD_WIDTH / 2, 150);
        
        // Winner
        ctx.fillStyle = '#ffffff';
        ctx.font = '32px Arial';
        ctx.fillText(`Winner: ${this.winnerName}`, Constants.WORLD_WIDTH / 2, 220);
        
        // Final scores
        ctx.font = '24px Arial';
        let y = 300;
        for (const player of this.players.values()) {
            ctx.fillStyle = Constants.PLAYER_COLORS[player.colorIndex];
            ctx.fillText(`${player.name}: ${player.score}`, Constants.WORLD_WIDTH / 2, y);
            y += 40;
        }
        
        // Restart prompt
        ctx.fillStyle = '#cfcfcf';
        ctx.font = '18px Arial';
        ctx.fillText('Press SPACE to play again', Constants.WORLD_WIDTH / 2, Constants.WORLD_HEIGHT - 55);
    }

    renderDisconnected() {
        const ctx = this.ctx;
        ctx.fillStyle = '#ff4444';
        ctx.font = '24px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('Disconnected from server', Constants.WORLD_WIDTH / 2, Constants.WORLD_HEIGHT / 2);
        ctx.fillStyle = '#888888';
        ctx.font = '18px Arial';
        ctx.fillText('Press SPACE to reconnect', Constants.WORLD_WIDTH / 2, Constants.WORLD_HEIGHT / 2 + 40);
    }

    updateUI() {
        const playerInfo = document.getElementById('playerInfo');
        const latencyInfo = document.getElementById('latencyInfo');
        
        if (playerInfo) {
            playerInfo.classList.add('pill');
            playerInfo.classList.remove('status-warn');

            if (this.state === GameState.DISCONNECTED) {
                playerInfo.textContent = `Disconnected — Press SPACE to reconnect`;
                playerInfo.classList.add('status-warn');
            } else if (this.state === GameState.PLAYING || this.state === GameState.GAME_OVER) {
                playerInfo.textContent = `${this.playerName} | Score: ${this.localScore}`;
            } else if (this.state === GameState.CONNECTING) {
                playerInfo.textContent = `Connecting…`;
            } else if (this.state === GameState.LOBBY) {
                playerInfo.textContent = `${this.playerName}`;
            }
        }
        
        if (latencyInfo) {
            latencyInfo.classList.add('pill');
            if (this.state === GameState.DISCONNECTED || !this.network.connected) {
                latencyInfo.textContent = `Latency: --ms`;
            } else {
                latencyInfo.textContent = `Latency: ${this.measuredLatency}ms`;
            }
        }
    }
}

// Utility: rounded rectangle path
CoinCollectorClient.prototype.roundRect = function(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
};

// ============================================================================
// INITIALIZATION
// ============================================================================

let gameClient = null;

function startGame() {
    const nameInput = document.getElementById('playerName');
    const playerName = nameInput.value.trim() || 'Player' + Math.floor(Math.random() * 1000);
    
    // Hide name input, show game
    document.getElementById('nameInput').classList.add('hidden');
    document.getElementById('gameContainer').classList.remove('hidden');
    
    // Start game client
    gameClient = new CoinCollectorClient(playerName);
    gameClient.start();
}

// Auto-start if name in URL
const urlParams = new URLSearchParams(window.location.search);
const nameFromUrl = urlParams.get('name');
if (nameFromUrl) {
    document.getElementById('playerName').value = nameFromUrl;
    setTimeout(startGame, 100);
}
