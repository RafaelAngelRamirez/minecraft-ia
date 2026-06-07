import { Server } from '/home/angel/Escritorio/minecraft-ia/mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/server/index.js';
import { StdioServerTransport } from '/home/angel/Escritorio/minecraft-ia/mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/server/stdio.js';
import * as types from '/home/angel/Escritorio/minecraft-ia/mcp-server/node_modules/@modelcontextprotocol/sdk/dist/esm/types.js';
const { CallToolRequestSchema, ListToolsRequestSchema } = types;

import { Rcon } from 'rcon-client';
import mineflayer from 'mineflayer';
import vec3 from 'vec3';
import mqtt from 'mqtt';
import fs from 'fs';
import path from 'path';
import { TOPICS, MQTT_CONFIG } from '/home/angel/Escritorio/minecraft-ia/mqtt/topics.js';

const RCON_HOST = '127.0.0.1';
const RCON_PORT = 25575;
const RCON_PASSWORD = 'minecraft_ia_pass';

const MC_HOST = '127.0.0.1';
const MC_PORT = 25565;
const BOT_USERNAME = 'MIA_Bot';

const LOCK_FILE = path.join('/tmp', 'mcp-minecraft-bot.lock');
const LOG_FILE = path.join('/home/angel/Escritorio/minecraft-ia', 'mcp-server.log');

function log(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `[${timestamp}] ${message}\n`;
    console.error(logMessage.trim());
    try {
        fs.appendFileSync(LOG_FILE, logMessage);
    } catch (e) {}
}

function acquireLock() {
    try {
        if (fs.existsSync(LOCK_FILE)) {
            const pid = parseInt(fs.readFileSync(LOCK_FILE, 'utf8').trim());
            try {
                process.kill(pid, 0);
                log('[MCP] Another instance already running (PID: ' + pid + '). Exiting.');
                process.exit(0);
            } catch (e) {
                fs.unlinkSync(LOCK_FILE);
            }
        }
        fs.writeFileSync(LOCK_FILE, String(process.pid));
        process.on('exit', () => {
            try { fs.unlinkSync(LOCK_FILE); } catch (e) {}
        });
        process.on('SIGTERM', () => {
            try { fs.unlinkSync(LOCK_FILE); } catch (e) {}
            process.exit(0);
        });
        process.on('SIGINT', () => {
            try { fs.unlinkSync(LOCK_FILE); } catch (e) {}
            process.exit(0);
        });
    } catch (e) {
        log('[MCP] Lock file error: ' + e.message);
    }
}

acquireLock();

const parentPid = process.ppid;
setInterval(() => {
    try {
        process.kill(parentPid, 0);
    } catch (e) {
        log('[MCP] Parent process (opencode) closed. Shutting down...');
        if (server && server.bot) {
            try { server.bot.quit(); } catch (err) {}
        }
        try { fs.unlinkSync(LOCK_FILE); } catch (err) {}
        process.exit(0);
    }
}, 5000);

class MinecraftMCPServer {
    constructor() {
        this.rcon = null;
        this.rconConnecting = false;
        this.bot = null;
        this.botConnecting = false;
        this.reconnectTimeout = null;
        this.mqttClient = null;
        this.pendingCommands = {};
        this.server = new Server(
            {
                name: 'minecraft-mcp-server',
                version: '1.0.0',
            },
            {
                capabilities: {
                    tools: {},
                },
            }
        );

        this.setupMqtt();
        this.setupToolHandlers();
        this.connectBot();
        setInterval(() => {
            if (this.bot && this.bot.entity) {
                this.bot.chat('/me alive');
            }
        }, 25000);
    }

    setupMqtt() {
        try {
            this.mqttClient = mqtt.connect(`mqtt://${MQTT_CONFIG.host}:${MQTT_CONFIG.port}`);

            this.mqttClient.on('connect', () => {
                console.error('[MQTT] Connected to broker');
                this.mqttClient.subscribe(TOPICS.AGENT_COMMANDS, (err) => {
                    if (err) console.error('[MQTT] Subscribe error:', err);
                    else console.error('[MQTT] Subscribed to', TOPICS.AGENT_COMMANDS);
                });
            });

            this.mqttClient.on('message', (topic, message) => {
                if (topic === TOPICS.AGENT_COMMANDS) {
                    this.handleAgentCommand(message.toString());
                }
            });

            this.mqttClient.on('error', (err) => {
                console.error('[MQTT] Error:', err.message);
            });
        } catch (error) {
            console.error('[MQTT] Failed to connect:', error.message);
        }
    }

    async handleAgentCommand(message) {
        try {
            const command = JSON.parse(message);
            console.error('[MQTT] Received command:', command);

            const commandId = Date.now().toString();
            let result;

            switch (command.action) {
                case 'chat':
                    result = await this.chatSend({ message: command.params.message });
                    break;
                case 'tp':
                case 'teleport':
                    result = await this.playerTeleport(command.params);
                    break;
                case 'mine':
                case 'block_break':
                    result = await this.blockBreak(command.params);
                    break;
                case 'place':
                case 'block_place':
                    await this.connectRcon();
                    result = await this.blockPlace(command.params);
                    break;
                case 'collect':
                    result = await this.collectBlocks(command.params);
                    break;
                case 'inventory':
                    result = await this.inventoryList({});
                    break;
                case 'position':
                    result = await this.playerPosition({});
                    break;
                default:
                    result = { content: [{ type: 'text', text: `Unknown action: ${command.action}` }], isError: true };
            }

            this.mqttClient.publish(TOPICS.AGENT_RESULTS, JSON.stringify({
                commandId,
                success: !result.isError,
                result: result.content?.[0]?.text || 'Done',
                timestamp: Date.now()
            }));
        } catch (error) {
            console.error('[MQTT] Command error:', error.message);
        }
    }

    publishPlayerMessage(username, message, type = 'chat') {
        if (this.mqttClient && this.mqttClient.connected) {
            this.mqttClient.publish(TOPICS.PLAYER_CHAT, JSON.stringify({
                username,
                message,
                type,
                bot: BOT_USERNAME,
                timestamp: Date.now()
            }));
        }
    }

    async connectBot() {
        if (this.botConnecting) return;

        if (this.bot) {
            try { this.bot.removeAllListeners(); } catch (e) {}
            try { this.bot.quit(); } catch (e) {}
            this.bot = null;
        }

        if (this.reconnectTimeout) {
            clearTimeout(this.reconnectTimeout);
            this.reconnectTimeout = null;
        }

        this.botConnecting = true;
        try {
            this.bot = mineflayer.createBot({
                host: MC_HOST,
                port: MC_PORT,
                username: BOT_USERNAME,
                hideErrors: false,
            });

            this.bot.on('login', () => {
                log('[MCP] Bot connected to Minecraft as ' + BOT_USERNAME);
            });

            this.bot.on('error', (err) => {
                log('[MCP] Bot error: ' + err.message);
                this.botConnecting = false;
            });

            this.bot.on('end', (reason) => {
                log('[MCP] Bot disconnected: ' + reason);
                this.bot = null;
                this.botConnecting = false;
                if (!this.reconnectTimeout) {
                    this.reconnectTimeout = setTimeout(() => {
                        this.reconnectTimeout = null;
                        log('[MCP] Attempting reconnect...');
                        this.connectBot();
                    }, 15000);
                }
            });

            this.bot.on('spawn', () => {
                log('[MCP] Bot spawned in world');
                this.botConnecting = false;
                this.bot.chat('/me MIA_Bot está listo para ayudarte. Escribe algo en el chat para hablarme.');
            });

            this.bot.on('message', (jsonMsg, position) => {
                try {
                    const text = jsonMsg.toString();
                    if (!text || text.length === 0) return;

                    if (position === 'chat') {
                        const whisperMatch = text.match(/(\w+) whispers to you: (.+)/);
                        if (whisperMatch) {
                            const username = whisperMatch[1];
                            const message = whisperMatch[2];

                            if (username === BOT_USERNAME) return;

                            log(`[MCP] WHISPER detected - username: ${username}, message: ${message}`);

                            this.publishPlayerMessage(username, message, 'whisper');

                            const responses = [
                                `¡Hola ${username}! Recibí tu mensaje privado. Procesando...`,
                                `¡Hey ${username}! Entendido, un momento...`,
                                `${username}, mensaje recibido. Trabajando en ello...`,
                            ];
                            const response = responses[Math.floor(Math.random() * responses.length)];
                            this.bot.chat(`/w ${username} ${response}`);
                        }
                    }
                } catch (e) {
                    log('[MCP] message event error: ' + e.message);
                }
            });

            this.bot.on('messagestr', (str, position, jsonMsg) => {
                try {
                    if (position !== 'chat') return;
                    if (!str || str.length === 0) return;

                    log(`[MCP] MESSAGESTR event - position: ${position}, str: ${str}`);

                    const chatMatch = str.match(/^<(\w+)>\s(.+)$/);
                    if (!chatMatch) return;

                    const username = chatMatch[1];
                    const message = chatMatch[2];

                    if (username === BOT_USERNAME) return;

                    log(`[MCP] CHAT detected - username: ${username}, message: ${message}`);

                    const responses = [
                        `¡Hola ${username}! Recibido: "${message}". Procesando...`,
                        `¡Hey ${username}! Entendido: "${message}". Un momento...`,
                        `${username}, mensaje recibido: "${message}". Trabajando en ello...`,
                    ];
                    const response = responses[Math.floor(Math.random() * responses.length)];
                    log(`[MCP] Sending response: ${response}`);
                    this.bot.chat(response);

                    this.publishPlayerMessage(username, message, 'chat');
                } catch (e) {
                    log('[MCP] messagestr event error: ' + e.message);
                }
            });
        } catch (error) {
            log('[MCP] Failed to connect bot: ' + error.message);
            this.botConnecting = false;
            if (!this.reconnectTimeout) {
                this.reconnectTimeout = setTimeout(() => {
                    this.reconnectTimeout = null;
                    this.connectBot();
                }, 15000);
            }
        }
    }

    async connectRcon() {
        if (this.rcon && this.rcon.connected) return;
        if (this.rconConnecting) return;
        this.rconConnecting = true;

        try {
            if (this.rcon) {
                try { this.rcon.end(); } catch (e) {}
            }
            this.rcon = new Rcon({
                host: RCON_HOST,
                port: RCON_PORT,
                password: RCON_PASSWORD,
            });
            await this.rcon.connect();
            log('[MCP] Connected to Minecraft RCON');
        } catch (error) {
            log('[MCP] Failed to connect to RCON: ' + error.message);
            throw error;
        } finally {
            this.rconConnecting = false;
        }
    }

    setupToolHandlers() {
        this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
            tools: [
                {
                    name: 'player_teleport',
                    description: 'Teleport the player bot to specific coordinates',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            x: { type: 'number', description: 'X coordinate' },
                            y: { type: 'number', description: 'Y coordinate' },
                            z: { type: 'number', description: 'Z coordinate' }
                        },
                        required: ['x', 'y', 'z']
                    }
                },
                {
                    name: 'chat_send',
                    description: 'Send a chat message in Minecraft (visible to all players)',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            message: { type: 'string', description: 'Message to send' }
                        },
                        required: ['message']
                    }
                },
                {
                    name: 'block_place',
                    description: 'Place a block at specific coordinates',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            x: { type: 'number', description: 'X coordinate' },
                            y: { type: 'number', description: 'Y coordinate' },
                            z: { type: 'number', description: 'Z coordinate' },
                            block: { type: 'string', description: 'Block type (e.g., stone, dirt, oak_log)' }
                        },
                        required: ['x', 'y', 'z', 'block']
                    }
                },
                {
                    name: 'block_break',
                    description: 'Break a block at specific coordinates (uses bot to break)',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            x: { type: 'number', description: 'X coordinate' },
                            y: { type: 'number', description: 'Y coordinate' },
                            z: { type: 'number', description: 'Z coordinate' }
                        },
                        required: ['x', 'y', 'z']
                    }
                },
                {
                    name: 'player_position',
                    description: 'Get the current position of the bot',
                    inputSchema: {
                        type: 'object',
                        properties: {}
                    }
                },
                {
                    name: 'execute_command',
                    description: 'Execute any Minecraft command via RCON',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            command: { type: 'string', description: 'Full Minecraft command (without leading /)' }
                        },
                        required: ['command']
                    }
                },
                {
                    name: 'world_info',
                    description: 'Get information about players in the world',
                    inputSchema: {
                        type: 'object',
                        properties: {}
                    }
                },
                {
                    name: 'inventory_list',
                    description: 'Get the bot inventory contents',
                    inputSchema: {
                        type: 'object',
                        properties: {}
                    }
                },
                {
                    name: 'collect_blocks',
                    description: 'Move to and collect nearby blocks',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            blockType: { type: 'string', description: 'Block type to collect' },
                            count: { type: 'number', description: 'Number of blocks to collect' }
                        }
                    }
                }
            ]
        }));

        this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
            const { name, arguments: args } = request.params;

            try {
                switch (name) {
                    case 'player_teleport':
                        return await this.playerTeleport(args);
                    case 'chat_send':
                        return await this.chatSend(args);
                    case 'block_place':
                        await this.connectRcon();
                        return await this.blockPlace(args);
                    case 'block_break':
                        return await this.blockBreak(args);
                    case 'player_position':
                        return await this.playerPosition(args);
                    case 'execute_command':
                        await this.connectRcon();
                        return await this.executeCommand(args);
                    case 'world_info':
                        await this.connectRcon();
                        return await this.worldInfo(args);
                    case 'inventory_list':
                        return await this.inventoryList(args);
                    case 'collect_blocks':
                        return await this.collectBlocks(args);
                    default:
                        return { content: [{ type: 'text', text: `Unknown tool: ${name}` }] };
                }
            } catch (error) {
                return {
                    content: [{ type: 'text', text: `Error: ${error.message}` }],
                    isError: true
                };
            }
        });
    }

    async playerTeleport(args) {
        const { x, y, z } = args;
        if (!this.bot || !this.bot.entity) {
            return { content: [{ type: 'text', text: 'Bot not connected to server' }], isError: true };
        }
        await this.connectRcon();
        const result = await this.rcon.send(`teleport ${BOT_USERNAME} ${x} ${y} ${z}`);
        return { content: [{ type: 'text', text: `Teleported bot to (${x}, ${y}, ${z}). Result: ${result}` }] };
    }

    async chatSend(args) {
        const { message } = args;
        if (!this.bot) {
            return { content: [{ type: 'text', text: 'Bot not connected to server' }], isError: true };
        }
        this.bot.chat(message);
        return { content: [{ type: 'text', text: `Sent message: "${message}"` }] };
    }

    async blockPlace(args) {
        const { x, y, z, block } = args;
        await this.rcon.send(`setblock ${x} ${y} ${z} ${block}`);
        return { content: [{ type: 'text', text: `Placed ${block} at (${x}, ${y}, ${z})` }] };
    }

    async blockBreak(args) {
        const { x, y, z } = args;
        if (!this.bot) {
            return { content: [{ type: 'text', text: 'Bot not connected' }], isError: true };
        }
        const block = this.bot.blockAt(this.bot.entity.position.offset(x - this.bot.entity.position.x, y - this.bot.entity.position.y, z - this.bot.entity.position.z));
        const blockByCoords = this.bot.blockAt(vec3(x, y, z));
        const targetBlock = blockByCoords || block;
        if (!targetBlock || targetBlock.type === 0) {
            return { content: [{ type: 'text', text: `No block at (${x}, ${y}, ${z})` }], isError: true };
        }
        try {
            await this.bot.dig(targetBlock);
            return { content: [{ type: 'text', text: `Broke ${targetBlock.name} at (${x}, ${y}, ${z})` }] };
        } catch (error) {
            return { content: [{ type: 'text', text: `Failed to break block: ${error.message}` }], isError: true };
        }
    }

    async playerPosition(args) {
        if (!this.bot || !this.bot.entity) {
            return { content: [{ type: 'text', text: 'Bot not connected' }], isError: true };
        }
        const pos = this.bot.entity.position;
        return {
            content: [{
                type: 'text',
                text: `Bot position: (${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)})`
            }]
        };
    }

    async executeCommand(args) {
        const { command } = args;
        const result = await this.rcon.send(command);
        return { content: [{ type: 'text', text: result || 'Command executed' }] };
    }

    async worldInfo(args) {
        const players = await this.rcon.send('list');
        return { content: [{ type: 'text', text: `Players online: ${JSON.stringify(players)}` }] };
    }

    async inventoryList(args) {
        if (!this.bot) {
            return { content: [{ type: 'text', text: 'Bot not connected' }], isError: true };
        }
        const items = this.bot.inventory.items();
        const itemList = items.map(item => `${item.name} x${item.count}`).join(', ') || 'Empty';
        return { content: [{ type: 'text', text: `Inventory: ${itemList}` }] };
    }

    async collectBlocks(args) {
        const { blockType, count = 10 } = args;
        if (!this.bot) {
            return { content: [{ type: 'text', text: 'Bot not connected' }], isError: true };
        }
        let collected = 0;
        const pos = this.bot.entity.position;
        for (let dx = -5; dx <= 5 && collected < count; dx++) {
            for (let dy = -3; dy <= 3 && collected < count; dy++) {
                for (let dz = -5; dz <= 5 && collected < count; dz++) {
                    const block = this.bot.blockAt(pos.offset(dx, dy, dz));
                    if (block && block.name === blockType && block.type !== 0) {
                        try {
                            await this.bot.collectBlock.collect(block);
                            collected++;
                        } catch (e) {}
                    }
                }
            }
        }
        return { content: [{ type: 'text', text: `Collected ${collected} ${blockType}` }] };
    }

    async start() {
        const transport = new StdioServerTransport();
        await this.server.connect(transport);
        log('[MCP] Minecraft MCP Server started with Mineflayer bot');
    }
}

const server = new MinecraftMCPServer();
server.start().catch(console.error);