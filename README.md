# Minecraft IA - OpenCode Integration

Demo básico que conecta OpenCode con Minecraft a través de un MCP server.

## Arquitectura

```
[Minecraft 1.21.x] <-- RCON --> [MCP Server (Node.js)] <-- Stdio --> [OpenCode]
       ^                                        |
   (visible bot)                            (herramientas)
```

## Estructura del Proyecto

```
minecraft-ia/
├── server/              # Servidor Minecraft Paper
│   ├── paper-1.21.4-232.jar
│   ├── start.sh
│   ├── server.properties
│   └── eula.txt
├── mcp-server/          # Servidor MCP Node.js
│   ├── package.json
│   └── index.js
└── opencode.json        # Configuración OpenCode
```

## Requisitos

- Java 21+
- Node.js 18+
- OpenCode Go (o cuenta de OpenCode con API key)

## Instalación y Uso

### 1. Iniciar Servidor Minecraft

```bash
cd server
./start.sh
```

El servidor iniciara con RCON habilitado:
- **Puerto RCON:** 25575
- **Password:** minecraft_ia_pass
- **Puerto Minecraft:** 25565

Primera ejecución tardará unos minutos mientras genera el mundo.

### 2. Iniciar MCP Server (en otra terminal)

```bash
cd mcp-server
npm start
```

Deberías ver: `[MCP] Minecraft MCP Server started`

### 3. Conectar OpenCode

```bash
cd /home/angel/Escritorio/minecraft-ia
opencode
```

OpenCode detectará automáticamente el `opencode.json` y cargará el MCP server de Minecraft.

### 4. Verificar conexión

En OpenCode, pregunta:
```
¿Puedes ver las herramientas de minecraft? Lista las disponibles.
```

Deberías ver: `player_teleport`, `block_place`, `chat_send`, etc.

## Comandos para Probar

### Chat
```
Envía un mensaje en el chat de Minecraft diciendo "¡Hola desde OpenCode!"
```

### Teleport
```
Teletransporta al jugador bot a las coordenadas 100, 64, 100
```

### Colocar Bloque
```
Coloca un bloque de piedra en las coordenadas 100, 65, 100
```

### Información
```
Dame información del mundo y jugadores conectados
```

## Solución de Problemas

### "RCON connection failed"
- Verifica que el servidor Minecraft esté corriendo
- Verifica que `enable-rcon=true` en server.properties
- Verifica que el password coincida

### "MCP server not responding"
- Reinicia el MCP server: `cd mcp-server && npm start`
- Verifica que node_modules esté instalado: `npm install`

### OpenCode no reconoce las herramientas
- Verifica que `opencode.json` esté en el directorio raíz
- Ejecuta OpenCode desde el directorio del proyecto

## Personalización

### Cambiar IP/Puerto RCON
Editar `mcp-server/index.js`:
```javascript
const RCON_HOST = '127.0.0.1';
const RCON_PORT = 25575;
const RCON_PASSWORD = 'minecraft_ia_pass';
```

### Agregar más comandos Minecraft
Agregar en `mcp-server/index.js` en `setupToolHandlers()`:
```javascript
{
    name: 'new_command',
    description: 'Description',
    inputSchema: { ... }
}
```

## Notas

- El bot es "visible" porque usa RCON (ejecuta comandos como si fuera un jugador)
- Para un bot con física real y movimiento fluido, considerar usar Mineflayer
- RCON usa comandos de Minecraft vanilla que pueden no funcionar con plugins