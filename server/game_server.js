/**
 * Authoritative Game Server for Coin Collector
 * Handles all client connections, game logic, and state synchronization
 */

const WebSocket = require('ws');
const { Constants, MessageType, InputDirection } = require('../shared/constants');
const { GameState, generateId } = require('./game_state');

/**
 * Delayed Message for latency simulation
 */
class DelayedMessage {
    constructor(ws, message, deliverAt) {
        this.ws = ws;
        this.message = message;
        this.deliverAt = deliverAt;
    }
}

/**
 * Game Server class
 */
class GameServer {
    constructor() {
        this.gameState = new GameState();
        this.clients = new Map(); // playerId -> WebSocket
        this.wsToPlayer = new Map(); // WebSocket -> playerId
        
        // Latency simulation queues
        this.outgoingQueue = [];
        this.incomingQueue = [];
        
        // Timing
        this.lastTickTime = Date.now();
        this.lastBroadcastTime = Date.now();
        
        // Game state
        this.inLobby = true;
        this.countdownTimer = null;
        
        console.log(`[SERVER] Initialized with ${Constants.SIMULATED_LATENCY}ms simulated latency`);
    }

    /**
     * Send message to client with simulated latency
     */
    sendToClient(playerId, message) {
        const ws = this.clients.get(playerId);
        if (!ws || ws.readyState !== WebSocket.OPEN) return;

        const jsonMsg = JSON.stringify(message);
        const deliverAt = Date.now() + Constants.SIMULATED_LATENCY;
        this.outgoingQueue.push(new DelayedMessage(ws, jsonMsg, deliverAt));
    }

    /**
     * Broadcast message to all clients
     */
    broadcast(message, excludePlayerId = null) {
        for (const playerId of this.clients.keys()) {
            if (playerId !== excludePlayerId) {
                this.sendToClient(playerId, message);
            }
        }
    }

    /**
     * Process outgoing queue (latency simulation)
     */
    processOutgoingQueue() {
        const now = Date.now();
        
        while (this.outgoingQueue.length > 0 && this.outgoingQueue[0].deliverAt <= now) {
            const delayed = this.outgoingQueue.shift();
            try {
                if (delayed.ws.readyState === WebSocket.OPEN) {
                    delayed.ws.send(delayed.message);
                }
            } catch (err) {
                // Connection closed, ignore
            }
        }
    }

    /**
     * Queue incoming message with latency
     */
    queueIncomingMessage(ws, rawMessage) {
        const deliverAt = Date.now() + Constants.SIMULATED_LATENCY;
        this.incomingQueue.push({ deliverAt, ws, rawMessage });
    }

    /**
     * Process incoming queue (latency simulation)
     */
    processIncomingQueue() {
        const now = Date.now();
        
        while (this.incomingQueue.length > 0 && this.incomingQueue[0].deliverAt <= now) {
            const { ws, rawMessage } = this.incomingQueue.shift();
            this.processMessage(ws, rawMessage);
        }
    }

    /**
     * Process a message from client
     */
    processMessage(ws, rawMessage) {
        let message;
        try {
            message = JSON.parse(rawMessage);
        } catch (err) {
            console.error('[SERVER] Invalid JSON received');
            return;
        }

        const playerId = this.wsToPlayer.get(ws);

        switch (message.type) {
            case MessageType.JOIN:
                this.handleJoin(ws, message.data?.name || 'Player');
                break;
            
            case MessageType.INPUT:
                if (playerId) {
                    const directions = message.data?.directions || [];
                    const sequence = message.data?.sequence || 0;
                    this.gameState.processInput(playerId, directions, sequence);
                }
                break;
            
            case MessageType.LEAVE:
                if (playerId) {
                    this.handleDisconnect(ws);
                }
                break;
        }
    }

    /**
     * Handle player joining
     */
    handleJoin(ws, name) {
        // Reset to lobby if game is over
        if (this.gameState.gameOver) {
            this.resetToLobby();
        }

        const playerId = generateId();
        
        // Track client
        this.clients.set(playerId, ws);
        this.wsToPlayer.set(ws, playerId);
        
        // Add player to game state
        const player = this.gameState.addPlayer(playerId, name);
        
        console.log(`[SERVER] Player '${name}' (${playerId}) joined. Total players: ${this.clients.size}`);
        
        // Send welcome message
        this.sendToClient(playerId, {
            type: MessageType.WELCOME,
            data: { playerId, colorIndex: player.colorIndex }
        });
        
        // Broadcast lobby update
        this.broadcastLobbyUpdate();
        
        // Check if we can start
        if (this.inLobby && this.gameState.canStart()) {
            this.startCountdown();
        }
    }

    /**
     * Handle player disconnecting
     */
    handleDisconnect(ws) {
        const playerId = this.wsToPlayer.get(ws);
        if (!playerId) return;

        const player = this.gameState.getPlayer(playerId);
        const name = player ? player.name : 'Unknown';
        
        // Remove from tracking
        this.clients.delete(playerId);
        this.wsToPlayer.delete(ws);
        this.gameState.removePlayer(playerId);
        
        console.log(`[SERVER] Player '${name}' (${playerId}) disconnected. Total players: ${this.clients.size}`);
        
        // Reset if all players left
        if (this.clients.size === 0) {
            this.resetToLobby();
        }
        
        // Broadcast lobby update if in lobby
        if (this.inLobby) {
            this.broadcastLobbyUpdate();
        }
    }

    /**
     * Reset to lobby state
     */
    resetToLobby() {
        console.log('[SERVER] Resetting to lobby...');
        
        this.clients.clear();
        this.wsToPlayer.clear();
        this.gameState.reset();
        this.inLobby = true;
        
        if (this.countdownTimer) {
            clearTimeout(this.countdownTimer);
            this.countdownTimer = null;
        }
        
        // Clear queues
        this.outgoingQueue = [];
        this.incomingQueue = [];
        
        console.log('[SERVER] Waiting for players...');
    }

    /**
     * Broadcast lobby update
     */
    broadcastLobbyUpdate() {
        const names = Array.from(this.gameState.players.values()).map(p => p.name);
        this.broadcast({
            type: MessageType.LOBBY_UPDATE,
            data: {
                playerCount: this.clients.size,
                required: Constants.MIN_PLAYERS,
                playerNames: names
            }
        });
    }

    /**
     * Start countdown to game start
     */
    startCountdown() {
        if (this.countdownTimer) return;
        
        let countdown = Constants.LOBBY_COUNTDOWN;
        
        const tick = () => {
            if (this.clients.size < Constants.MIN_PLAYERS) {
                console.log('[SERVER] Not enough players, cancelling countdown');
                this.countdownTimer = null;
                return;
            }
            
            console.log(`[SERVER] Game starting in ${countdown}...`);
            this.broadcast({
                type: MessageType.GAME_START,
                data: { countdown }
            });
            
            countdown--;
            
            if (countdown >= 0) {
                this.countdownTimer = setTimeout(tick, 1000);
            } else {
                // Start the game
                this.inLobby = false;
                this.gameState.startGame();
                this.countdownTimer = null;
                console.log('[SERVER] Game started!');
                
                // Send initial state
                this.broadcast({
                    type: MessageType.GAME_STATE,
                    data: this.gameState.getSnapshot()
                });
            }
        };
        
        tick();
    }

    /**
     * Main game loop
     */
    gameLoop() {
        const now = Date.now();
        
        // Process message queues (latency simulation)
        this.processIncomingQueue();
        this.processOutgoingQueue();
        
        if (this.gameState.gameStarted && !this.gameState.gameOver) {
            // Calculate delta time in seconds
            const deltaTime = (now - this.lastTickTime) / 1000;
            this.lastTickTime = now;
            
            // Update game state
            const events = this.gameState.update(deltaTime);
            
            // Handle events
            for (const event of events) {
                if (event.type === 'coin_collected') {
                    this.broadcast({
                        type: MessageType.COIN_COLLECTED,
                        data: {
                            coinId: event.coinId,
                            collectorId: event.playerId,
                            newScore: event.newScore
                        }
                    });
                    console.log(`[SERVER] Player ${event.playerId} collected coin! Score: ${event.newScore}`);
                } else if (event.type === 'game_over') {
                    const winner = this.gameState.getWinner();
                    const finalScores = {};
                    for (const player of this.gameState.players.values()) {
                        finalScores[player.id] = player.score;
                    }
                    
                    this.broadcast({
                        type: MessageType.GAME_OVER,
                        data: {
                            winnerId: winner ? winner.id : '',
                            winnerName: winner ? winner.name : 'No one',
                            finalScores
                        }
                    });
                    console.log(`[SERVER] Game Over! Winner: ${winner ? winner.name : 'No one'}`);
                }
            }
            
            // Broadcast state at fixed interval
            const broadcastInterval = 1000 / Constants.STATE_BROADCAST_RATE;
            if (now - this.lastBroadcastTime >= broadcastInterval) {
                this.broadcast({
                    type: MessageType.GAME_STATE,
                    data: this.gameState.getSnapshot()
                });
                this.lastBroadcastTime = now;
            }
        }
        
        // Schedule next tick
        const tickInterval = 1000 / Constants.SERVER_TICK_RATE;
        const elapsed = Date.now() - now;
        const sleepTime = Math.max(0, tickInterval - elapsed);
        setTimeout(() => this.gameLoop(), sleepTime);
    }

    /**
     * Start the server
     */
    start() {
        const wss = new WebSocket.Server({ port: Constants.SERVER_PORT });
        
        wss.on('connection', (ws) => {
            console.log('[SERVER] New connection');
            
            ws.on('message', (rawMessage) => {
                // Queue with latency simulation
                this.queueIncomingMessage(ws, rawMessage.toString());
            });
            
            ws.on('close', () => {
                this.handleDisconnect(ws);
            });
            
            ws.on('error', (err) => {
                console.error('[SERVER] WebSocket error:', err.message);
            });
        });
        
        console.log('==================================================');
        console.log('  COIN COLLECTOR - Authoritative Game Server (Node.js)');
        console.log('==================================================');
        console.log(`[SERVER] Starting on ws://localhost:${Constants.SERVER_PORT}`);
        console.log('[SERVER] Listening for connections...');
        console.log(`[SERVER] Waiting for ${Constants.MIN_PLAYERS} players to start...`);
        
        // Start game loop
        this.lastTickTime = Date.now();
        this.gameLoop();
    }
}

// Start the server
const server = new GameServer();
server.start();
