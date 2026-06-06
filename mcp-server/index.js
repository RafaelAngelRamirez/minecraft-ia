const { Server } = require('@modelcontextprotocol/sdk/server');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio');
const { CallToolRequestSchema, ListToolsRequestSchema } = require('@modelcontextprotocol/sdk/types');

const Rcon = require('rcon-client').Rcon;
const mineflayer = require('mineflayer');

const RCON_HOST = '127.0.0.1';
const RCON_PORT = 25575;
const RCON_PASSWORD = 'minecraft_ia_pass';

const MC_HOST = '127.0.0.1';
const MC_PORT = 25565;
const BOT_USERNAME = 'MIA_Bot';

class MinecraftMCPServer {
    constructor() {
        this.rcon = null;
        this.bot = null;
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

        this.setupToolHandlers();
        this.connectBot();
    }

    async connectBot() {
        try {
            this.bot = mineflayer.createBot({
                host: MC_HOST,
                port: MC_PORT,
                username: BOT_USERNAME,
                hideErrors: false,
            });

            this.bot.on('login', () => {
                console.error('[MCP] Bot connected to Minecraft as', BOT_USERNAME);
            });

            this.bot.on('error', (err) => {
                console.error('[MCP] Bot error:', err.message);
            });

            this.bot.on('end', () => {
                console.error('[MCP] Bot disconnected, reconnecting...');
                setTimeout(() => this.connectBot(), 5000);
            });

            this.bot.on('spawn', () => {
                console.error('[MCP] Bot spawned in world');
            });
        } catch (error) {
            console.error('[MCP] Failed to connect bot:', error.message);
            setTimeout(() => this.connectBot(), 5000);
        }
    }

    async connectRcon() {
        if (this.rcon && this.rcon.connected) return;

        try {
            this.rcon = new Rcon({
                host: RCON_HOST,
                port: RCON_PORT,
                password: RCON_PASSWORD,
            });
            await this.rcon.connect();
            console.error('[MCP] Connected to Minecraft RCON');
        } catch (error) {
            console.error('[MCP] Failed to connect to RCON:', error.message);
            throw error;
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
                await this.connectRcon();

                switch (name) {
                    case 'player_teleport':
                        return await this.playerTeleport(args);
                    case 'chat_send':
                        return await this.chatSend(args);
                    case 'block_place':
                        return await this.blockPlace(args);
                    case 'block_break':
                        return await this.blockBreak(args);
                    case 'player_position':
                        return await this.playerPosition(args);
                    case 'execute_command':
                        return await this.executeCommand(args);
                    case 'world_info':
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
        this.bot.chat(`/tp ${BOT_USERNAME} ${x} ${y} ${z}`);
        return { content: [{ type: 'text', text: `Teleported bot to (${x}, ${y}, ${z})` }] };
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
        this.bot.chat(`/setblock ${x} ${y} ${z} air`);
        return { content: [{ type: 'text', text: `Broke block at (${x}, ${y}, ${z})` }] };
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
        const players = this.rcon.send('list');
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
        this.bot.chat(`/collect ${count} ${blockType}`);
        return { content: [{ type: 'text', text: `Collecting ${count} ${blockType}` }] };
    }

    async start() {
        const transport = new StdioServerTransport();
        await this.server.connect(transport);
        console.error('[MCP] Minecraft MCP Server started with Mineflayer bot');
    }
}

const server = new MinecraftMCPServer();
server.start().catch(console.error);