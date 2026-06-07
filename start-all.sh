#!/bin/bash

echo "=== Minecraft IA - Start Script ==="

echo "[0/4] Killing old processes..."
pkill -f "node mcp-server/index.js" 2>/dev/null || true
pkill -f "agent-go/agent" 2>/dev/null || true
pkill -f "minecraft-ia/agent-go/agent" 2>/dev/null || true
sleep 2

echo "[1/4] Checking Minecraft server..."
if ! nc -z 127.0.0.1 25565 2>/dev/null; then
    echo "ERROR: Minecraft server is not running on localhost:25565"
    echo "Start it first with: cd server && ./start.sh"
    exit 1
fi
echo "   Minecraft server OK"

echo "[2/4] Checking Mosquitto..."
if ! command -v mosquitto &> /dev/null; then
    echo "ERROR: Mosquitto not installed. Run: sudo apt install mosquitto mosquitto-clients"
    exit 1
fi

echo "[3/4] Starting Mosquitto broker..."
pkill -f "mosquitto" 2>/dev/null || true
sleep 1
mosquitto -p 1883 &
sleep 2
echo "   Mosquitto started"

echo "[4/4] Starting Go Agent..."
cd agent-go && ./agent &
AGENT_PID=$!
sleep 2
echo "   Go Agent started (PID: $AGENT_PID)"

echo ""
echo "=== All services started ==="
echo "NOTE: MCP Server is managed by opencode (via opencode.json), do NOT start it manually."
echo "Services: Mosquitto, Go Agent (PID $AGENT_PID)"
echo ""
echo "To stop all services:"
echo "  kill $AGENT_PID && pkill mosquitto"