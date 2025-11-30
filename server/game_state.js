/**
 * Authoritative Game State Manager
 * Single source of truth for all game data
 */

const { Constants, InputDirection } = require('../shared/constants');

/**
 * Generate a short unique ID
 */
function generateId() {
    return Math.random().toString(36).substring(2, 10);
}

/**
 * Player class - server-side representation
 */
class Player {
    constructor(id, name, position, colorIndex) {
        this.id = id;
        this.name = name;
        this.position = { x: position.x, y: position.y };
        this.velocity = { x: 0, y: 0 };
        this.score = 0;
        this.colorIndex = colorIndex;
        this.activeInputs = new Set();
        this.lastInputSequence = 0;
    }

    toState() {
        return {
            id: this.id,
            name: this.name,
            position: { x: this.position.x, y: this.position.y },
            score: this.score,
            colorIndex: this.colorIndex,
        };
    }
}

/**
 * Coin class - server-side representation
 */
class Coin {
    constructor(id, position) {
        this.id = id;
        this.position = { x: position.x, y: position.y };
        this.spawnTime = Date.now();
    }

    toState() {
        return {
            id: this.id,
            position: { x: this.position.x, y: this.position.y },
        };
    }
}

/**
 * GameState - Authoritative game state manager
 */
class GameState {
    constructor() {
        this.players = new Map();
        this.coins = new Map();
        
        this.gameStarted = false;
        this.gameOver = false;
        this.gameStartTime = 0;
        this.lastCoinSpawn = 0;
        
        this.nextColorIndex = 0;
    }

    /**
     * Add a new player to the game
     */
    addPlayer(playerId, name) {
        const spawnPositions = [
            { x: Constants.WORLD_WIDTH * 0.25, y: Constants.WORLD_HEIGHT * 0.25 },
            { x: Constants.WORLD_WIDTH * 0.75, y: Constants.WORLD_HEIGHT * 0.25 },
            { x: Constants.WORLD_WIDTH * 0.25, y: Constants.WORLD_HEIGHT * 0.75 },
            { x: Constants.WORLD_WIDTH * 0.75, y: Constants.WORLD_HEIGHT * 0.75 },
        ];

        const playerCount = this.players.size;
        const spawnPos = spawnPositions[playerCount % spawnPositions.length];
        const colorIndex = this.nextColorIndex % Constants.PLAYER_COLORS.length;
        this.nextColorIndex++;

        const player = new Player(playerId, name, spawnPos, colorIndex);
        this.players.set(playerId, player);
        
        return player;
    }

    /**
     * Remove a player from the game
     */
    removePlayer(playerId) {
        return this.players.delete(playerId);
    }

    /**
     * Get a player by ID
     */
    getPlayer(playerId) {
        return this.players.get(playerId);
    }

    /**
     * Process player input - SERVER AUTHORITATIVE
     */
    processInput(playerId, directions, sequence) {
        const player = this.players.get(playerId);
        if (!player || this.gameOver || !this.gameStarted) {
            return;
        }

        if (sequence <= player.lastInputSequence) {
            return;
        }

        player.lastInputSequence = sequence;
        player.activeInputs = new Set(directions);
    }

    /**
     * Update game state - called every server tick
     */
    update(deltaTime) {
        const events = [];

        if (!this.gameStarted || this.gameOver) {
            return events;
        }

        const currentTime = Date.now();

        // Update player positions based on their inputs
        for (const player of this.players.values()) {
            let vx = 0;
            let vy = 0;

            if (player.activeInputs.has(InputDirection.UP)) vy -= Constants.PLAYER_SPEED;
            if (player.activeInputs.has(InputDirection.DOWN)) vy += Constants.PLAYER_SPEED;
            if (player.activeInputs.has(InputDirection.LEFT)) vx -= Constants.PLAYER_SPEED;
            if (player.activeInputs.has(InputDirection.RIGHT)) vx += Constants.PLAYER_SPEED;

            // Normalize diagonal movement
            if (vx !== 0 && vy !== 0) {
                const length = Math.sqrt(vx * vx + vy * vy);
                vx = (vx / length) * Constants.PLAYER_SPEED;
                vy = (vy / length) * Constants.PLAYER_SPEED;
            }

            // Apply velocity
            let newX = player.position.x + vx * deltaTime;
            let newY = player.position.y + vy * deltaTime;

            // Clamp to world bounds
            const halfSize = Constants.PLAYER_SIZE / 2;
            player.position.x = Math.max(halfSize, Math.min(Constants.WORLD_WIDTH - halfSize, newX));
            player.position.y = Math.max(halfSize, Math.min(Constants.WORLD_HEIGHT - halfSize, newY));
        }

        // Check coin collisions - SERVER AUTHORITATIVE
        const coinsToRemove = new Set();
        
        for (const [coinId, coin] of this.coins) {
            if (coinsToRemove.has(coinId)) continue;

            for (const player of this.players.values()) {
                const dx = player.position.x - coin.position.x;
                const dy = player.position.y - coin.position.y;
                const distance = Math.sqrt(dx * dx + dy * dy);

                if (distance < Constants.COIN_PICKUP_RADIUS) {
                    player.score++;
                    coinsToRemove.add(coinId);
                    events.push({
                        type: 'coin_collected',
                        coinId: coinId,
                        playerId: player.id,
                        newScore: player.score,
                    });
                    break; // Only one player can collect a coin
                }
            }
        }

        for (const coinId of coinsToRemove) {
            this.coins.delete(coinId);
        }

        // Spawn new coins periodically
        if (currentTime - this.lastCoinSpawn >= Constants.COIN_SPAWN_INTERVAL) {
            if (this.coins.size < Constants.MAX_COINS) {
                this.spawnCoin();
            }
            this.lastCoinSpawn = currentTime;
        }

        // Check game over condition
        const elapsed = (currentTime - this.gameStartTime) / 1000;
        if (elapsed >= Constants.GAME_DURATION) {
            this.gameOver = true;
            events.push({ type: 'game_over' });
        }

        return events;
    }

    /**
     * Spawn a new coin at random position
     */
    spawnCoin() {
        const margin = Constants.COIN_SIZE;
        const coin = new Coin(
            generateId(),
            {
                x: margin + Math.random() * (Constants.WORLD_WIDTH - 2 * margin),
                y: margin + Math.random() * (Constants.WORLD_HEIGHT - 2 * margin),
            }
        );
        this.coins.set(coin.id, coin);
    }

    /**
     * Start the game
     */
    startGame() {
        this.gameStarted = true;
        this.gameStartTime = Date.now();
        this.lastCoinSpawn = Date.now();

        // Spawn initial coins
        for (let i = 0; i < 3; i++) {
            this.spawnCoin();
        }
    }

    /**
     * Get remaining game time in seconds
     */
    getTimeRemaining() {
        if (!this.gameStarted) {
            return Constants.GAME_DURATION;
        }
        const elapsed = (Date.now() - this.gameStartTime) / 1000;
        return Math.max(0, Constants.GAME_DURATION - elapsed);
    }

    /**
     * Get current game state snapshot
     */
    getSnapshot() {
        return {
            timestamp: Date.now(),
            serverTime: Date.now(),
            players: Array.from(this.players.values()).map(p => p.toState()),
            coins: Array.from(this.coins.values()).map(c => c.toState()),
            gameTimeRemaining: this.getTimeRemaining(),
            gameStarted: this.gameStarted,
            gameOver: this.gameOver,
        };
    }

    /**
     * Get the winner (player with highest score)
     */
    getWinner() {
        let winner = null;
        let highestScore = -1;

        for (const player of this.players.values()) {
            if (player.score > highestScore) {
                highestScore = player.score;
                winner = player;
            }
        }

        return winner;
    }

    /**
     * Check if game can start
     */
    canStart() {
        return this.players.size >= Constants.MIN_PLAYERS;
    }

    /**
     * Reset game state
     */
    reset() {
        this.players.clear();
        this.coins.clear();
        this.gameStarted = false;
        this.gameOver = false;
        this.gameStartTime = 0;
        this.lastCoinSpawn = 0;
        this.nextColorIndex = 0;
    }
}

module.exports = { GameState, Player, Coin, generateId };
