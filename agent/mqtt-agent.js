import mqtt from 'mqtt';
import { spawn } from 'child_process';
import { TOPICS, MQTT_CONFIG } from '../mqtt/topics.js';

class MqttAgent {
    constructor() {
        this.mqttClient = null;
        this.opencodeProcess = null;
    }

    start() {
        console.error('[Agent] Starting MQTT Agent...');

        this.mqttClient = mqtt.connect(`mqtt://${MQTT_CONFIG.host}:${MQTT_CONFIG.port}`);

        this.mqttClient.on('connect', () => {
            console.error('[Agent] Connected to MQTT broker');
            this.mqttClient.subscribe(TOPICS.PLAYER_CHAT, (err) => {
                if (err) console.error('[Agent] Subscribe error:', err);
                else console.error('[Agent] Subscribed to', TOPICS.PLAYER_CHAT);
            });
            this.mqttClient.subscribe(TOPICS.AGENT_RESULTS, (err) => {
                if (err) console.error('[Agent] Subscribe error:', err);
                else console.error('[Agent] Subscribed to', TOPICS.AGENT_RESULTS);
            });
        });

        this.mqttClient.on('message', (topic, message) => {
            try {
                const data = JSON.parse(message.toString());
                if (topic === TOPICS.PLAYER_CHAT) {
                    this.handlePlayerMessage(data);
                } else if (topic === TOPICS.AGENT_RESULTS) {
                    this.handleResult(data);
                }
            } catch (error) {
                console.error('[Agent] Message error:', error.message);
            }
        });

        this.mqttClient.on('error', (err) => {
            console.error('[Agent] MQTT error:', err.message);
        });
    }

    handlePlayerMessage(data) {
        const { username, message, type } = data;
        console.error(`[Agent] Player ${username}: ${message} (${type})`);

        this.processCommand(username, message);
    }

    async processCommand(username, userMessage) {
        console.error(`[Agent] Processing: "${userMessage}" from ${username}`);

        try {
            const result = await this.executeOpencode(userMessage);
            console.error(`[Agent] Opencode result: ${result}`);
            this.notifyUser(username, result);
        } catch (error) {
            console.error(`[Agent] Error: ${error.message}`);
            this.notifyUser(username, `Error: ${error.message}`);
        }
    }

    executeOpencode(prompt) {
        return new Promise((resolve, reject) => {
            const opencode = spawn('opencode', ['--prompt', prompt], {
                cwd: '/home/angel/Escritorio/minecraft-ia',
                stdio: ['pipe', 'pipe', 'pipe']
            });

            let stdout = '';
            let stderr = '';

            opencode.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            opencode.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            opencode.on('close', (code) => {
                if (code === 0) {
                    resolve(stdout.trim());
                } else {
                    reject(new Error(stderr || `Exit code: ${code}`));
                }
            });

            opencode.on('error', (err) => {
                reject(err);
            });

            setTimeout(() => {
                opencode.kill();
                reject(new Error('Timeout'));
            }, 60000);
        });
    }

    notifyUser(username, message) {
        if (this.mqttClient && this.mqttClient.connected) {
            this.mqttClient.publish(TOPICS.AGENT_COMMANDS, JSON.stringify({
                action: 'chat',
                params: {
                    message: `/w ${username} ${message.substring(0, 200)}`
                }
            }));
        }
    }

    handleResult(data) {
        console.error('[Agent] Result received:', data);
    }
}

const agent = new MqttAgent();
agent.start();