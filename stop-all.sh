#!/bin/bash

echo "=== Deteniendo servicios Minecraft IA ==="

if [ -f /tmp/mcp-minecraft-bot.lock ]; then
    PID=$(cat /tmp/mcp-minecraft-bot.lock)
    echo "Deteniendo MCP server (PID: $PID)..."
    kill -9 $PID 2>/dev/null
    rm -f /tmp/mcp-minecraft-bot.lock
fi

pkill -9 -f "node.*mcp-server/index.js" 2>/dev/null
pkill -9 -f "agent-go/agent" 2>/dev/null

echo "Servicios detenidos."
echo ""
echo "Para iniciar de nuevo:"
echo "  ./start-all.sh"
