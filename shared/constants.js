/**
 * Shared constants for Coin Collector game
 * Used by both server and client
 */

const Constants = {
    // Network Settings
    SERVER_PORT: 8765,
    SIMULATED_LATENCY: 200, // milliseconds

    // World Settings
    WORLD_WIDTH: 800,
    WORLD_HEIGHT: 600,

    // Player Settings
    PLAYER_SIZE: 30,
    PLAYER_SPEED: 200, // pixels per second
    PLAYER_COLORS: [
        '#4169E1', // Royal Blue
        '#DC143C', // Crimson
        '#32CD32', // Lime Green
        '#FFA500', // Orange
    ],

    // Coin Settings
    COIN_SIZE: 20,
    COIN_COLOR: '#FFD700', // Gold
    COIN_SPAWN_INTERVAL: 3000, // milliseconds
    MAX_COINS: 10,
    COIN_PICKUP_RADIUS: 25, // (PLAYER_SIZE + COIN_SIZE) / 2

    // Lobby Settings
    MIN_PLAYERS: 2,
    MAX_PLAYERS: 4,
    LOBBY_COUNTDOWN: 3, // seconds

    // Game Settings
    GAME_DURATION: 120, // seconds
    SERVER_TICK_RATE: 60,
    STATE_BROADCAST_RATE: 20,

    // Interpolation Settings
    INTERPOLATION_DELAY: 100, // milliseconds
};

// Message Types
const MessageType = {
    JOIN: 'join',
    LEAVE: 'leave',
    INPUT: 'input',
    WELCOME: 'welcome',
    LOBBY_UPDATE: 'lobby_update',
    GAME_START: 'game_start',
    GAME_STATE: 'game_state',
    COIN_COLLECTED: 'coin_collected',
    GAME_OVER: 'game_over',
};

// Input Directions
const InputDirection = {
    UP: 'up',
    DOWN: 'down',
    LEFT: 'left',
    RIGHT: 'right',
};

// Export for Node.js
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Constants, MessageType, InputDirection };
}
