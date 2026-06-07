# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Comandos

### Minecraft Server (Paper 1.21.4)
```bash
cd server && ./start.sh          # Requiere Java 21+, primera ejecución genera el mundo
```

### MCP Server (Node.js)
```bash
cd mcp-server && npm install     # Instalar dependencias
# No iniciar manualmente — OpenCode lo lanza automáticamente vía opencode.json
```

### Go Agent
```bash
cd agent-go && go build -o agent .   # Compilar
```

### Ciclo de vida completo
```bash
./start-all.sh    # Inicia: Mosquitto + OpenCode serve (puerto 3000) + Go Agent
./stop-all.sh     # Detiene todo (MCP server, OpenCode, Go Agent)

# Opcional — ver qué hace la IA en tiempo real:
opencode attach http://localhost:3000
```

## Arquitectura

El sistema conecta OpenCode con Minecraft mediante tres capas de comunicación:

```
[Minecraft 1.21.x]
       ↑↓ (Mineflayer/RCON)
[MCP Server — mcp-server/index.js]  ←── stdio ──→ [OpenCode]
       ↑↓ (MQTT publish/subscribe)
[Go Agent — agent-go/main.go]       ←── SDK ──→ [OpenCode HTTP :3000]
```

### Flujo de un mensaje de chat
1. Jugador escribe en el chat de Minecraft
2. El bot `MIA_Bot` (Mineflayer, dentro del MCP server) captura el mensaje → publica en `minecraft/player/chat`
3. Go Agent recibe → envía prompt a OpenCode vía `TuiAppendPrompt` (SDK HTTP a `localhost:3000`)
4. OpenCode procesa con IA y llama herramientas MCP del servidor
5. MCP server ejecuta las herramientas (mineflayer o RCON) → publica resultado en `minecraft/agent/results`
6. Go Agent publica en `minecraft/agent/commands` para notificar al jugador vía whisper

### Componentes

| Directorio | Tecnología | Rol |
|---|---|---|
| `server/` | Java (Paper) | Servidor Minecraft con RCON y modo offline |
| `mcp-server/` | Node.js ESM | Expone herramientas MCP a OpenCode; controla bot con Mineflayer; acepta comandos MQTT |
| `agent-go/` | Go | Agente activo: escucha MQTT, reenvía a OpenCode SDK |
| `agent/` | Node.js | Agente JS alternativo (no activo, usa CLI de opencode) |
| `mqtt/` | — | Definiciones de tópicos MQTT compartidas entre componentes JS |

### Dual mode de control del bot
- **Mineflayer**: movimiento real, romper bloques (`bot.dig()`), inventario, chat
- **RCON**: comandos admin instantáneos (`setblock`, `teleport`, `list`), requerido para `block_place` y `execute_command`

### Herramientas MCP disponibles
`player_teleport`, `chat_send`, `block_place` (RCON), `block_break` (Mineflayer), `player_position`, `execute_command` (RCON), `world_info`, `inventory_list`, `collect_blocks`

## Configuración clave

| Parámetro | Valor |
|---|---|
| Puerto Minecraft | 25565 |
| Puerto RCON | 25575 |
| Password RCON | `minecraft_ia_pass` |
| Puerto MQTT (Mosquitto) | 1883 |
| Puerto OpenCode SDK | 3000 |
| Lock file MCP | `/tmp/mcp-minecraft-bot.lock` |
| Log MCP | `mcp-server.log` (raíz del proyecto) |

El servidor corre en `online-mode=false` para permitir bots sin cuenta Mojang.

El MCP server usa un lock file para prevenir instancias duplicadas y monitorea el PID padre (OpenCode); si OpenCode muere, el MCP server se cierra solo.

## Personalidad del bot

Definida en `AGENTS.md` — el bot `MIA_Bot` es amable, responde a menciones de chat y whispers, y ejecuta tareas de forma autónoma.
