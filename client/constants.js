/**
 * Shared constants for client-side
 * Must match server constants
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
    COIN_PICKUP_RADIUS: 25,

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

// Game States
const GameState = {
    CONNECTING: 'connecting',
    LOBBY: 'lobby',
    PLAYING: 'playing',
    GAME_OVER: 'game_over',
    DISCONNECTED: 'disconnected',
};
