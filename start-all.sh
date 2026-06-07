#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
OPENCODE_PORT=3000
AGENT_PID_FILE="/tmp/minecraft-ia-agent.pid"
OPENCODE_PID_FILE="/tmp/minecraft-ia-opencode.pid"

echo "=== Minecraft IA - Start Script ==="

echo "[0/5] Killing old processes..."
if [ -f "$AGENT_PID_FILE" ]; then
    OLD_PID=$(cat "$AGENT_PID_FILE")
    kill -9 "$OLD_PID" 2>/dev/null && echo "   Killed old agent (PID: $OLD_PID)"
    rm -f "$AGENT_PID_FILE"
fi
if [ -f "$OPENCODE_PID_FILE" ]; then
    OLD_PID=$(cat "$OPENCODE_PID_FILE")
    kill -9 "$OLD_PID" 2>/dev/null && echo "   Killed old opencode (PID: $OLD_PID)"
    rm -f "$OPENCODE_PID_FILE"
fi
pkill -9 -f "node.*mcp-server/index.js" 2>/dev/null || true
sleep 2

echo "[1/5] Checking Minecraft server..."
if ! nc -z 127.0.0.1 25565 2>/dev/null; then
    echo "ERROR: Minecraft server is not running on localhost:25565"
    echo "Start it first with: cd server && ./start.sh"
    exit 1
fi
echo "   Minecraft server OK"

echo "[2/5] Checking Mosquitto..."
if ! command -v mosquitto &> /dev/null; then
    echo "ERROR: Mosquitto not installed. Run: sudo apt install mosquitto mosquitto-clients"
    exit 1
fi

echo "[3/5] Starting Mosquitto broker..."
if nc -z localhost 1883 2>/dev/null; then
    echo "   Mosquitto already running on port 1883, skipping"
else
    mosquitto -p 1883 &
    sleep 2
    echo "   Mosquitto started"
fi

echo "[4/5] Starting OpenCode server (headless, port $OPENCODE_PORT)..."
cd "$SCRIPT_DIR"
opencode serve --port "$OPENCODE_PORT" &
OPENCODE_PID=$!
echo $OPENCODE_PID > "$OPENCODE_PID_FILE"
sleep 3
if ! nc -z localhost $OPENCODE_PORT 2>/dev/null; then
    echo "   WARNING: OpenCode server may not be ready yet on port $OPENCODE_PORT"
else
    echo "   OpenCode server started (PID: $OPENCODE_PID)"
fi

echo "[5/5] Starting Go Agent..."
cd "$SCRIPT_DIR/agent-go"
OPENCODE_BASE_URL="http://localhost:$OPENCODE_PORT" ./agent &
AGENT_PID=$!
echo $AGENT_PID > "$AGENT_PID_FILE"
sleep 2
echo "   Go Agent started (PID: $AGENT_PID)"

echo ""
echo "=== All services started ==="
echo "Services: Mosquitto, OpenCode (PID $OPENCODE_PID, port $OPENCODE_PORT), Go Agent (PID $AGENT_PID)"
echo ""
echo "Optional — TUI de OpenCode (para ver qué hace la IA):"
echo "  opencode attach http://localhost:$OPENCODE_PORT"
echo ""
echo "To stop all services:"
echo "  ./stop-all.sh"
