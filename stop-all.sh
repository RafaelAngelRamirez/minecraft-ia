#!/bin/bash

AGENT_PID_FILE="/tmp/minecraft-ia-agent.pid"
OPENCODE_PID_FILE="/tmp/minecraft-ia-opencode.pid"

echo "=== Deteniendo servicios Minecraft IA ==="

if [ -f "$AGENT_PID_FILE" ]; then
    PID=$(cat "$AGENT_PID_FILE")
    echo "Deteniendo Go Agent (PID: $PID)..."
    kill -9 "$PID" 2>/dev/null
    rm -f "$AGENT_PID_FILE"
fi

if [ -f "$OPENCODE_PID_FILE" ]; then
    PID=$(cat "$OPENCODE_PID_FILE")
    echo "Deteniendo OpenCode server (PID: $PID)..."
    kill -9 "$PID" 2>/dev/null
    rm -f "$OPENCODE_PID_FILE"
fi

if [ -f /tmp/mcp-minecraft-bot.lock ]; then
    PID=$(cat /tmp/mcp-minecraft-bot.lock)
    echo "Deteniendo MCP server (PID: $PID)..."
    kill -9 $PID 2>/dev/null
    rm -f /tmp/mcp-minecraft-bot.lock
fi

pkill -9 -f "node.*mcp-server/index.js" 2>/dev/null

echo "Servicios detenidos."
echo ""
echo "Para iniciar de nuevo:"
echo "  ./start-all.sh"
