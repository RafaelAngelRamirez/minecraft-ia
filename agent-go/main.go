package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/sst/opencode-sdk-go"
	"github.com/sst/opencode-sdk-go/option"
	mqtt "github.com/eclipse/paho.mqtt.golang"
)

const (
	mqttBroker    = "tcp://localhost:1883"
	mqttPlayerChat = "minecraft/player/chat"
	mqttAgentCmd   = "minecraft/agent/commands"
)

type PlayerMessage struct {
	Username  string `json:"username"`
	Message   string `json:"message"`
	Type      string `json:"type"`
	Bot       string `json:"bot"`
	Timestamp int64  `json:"timestamp"`
}

type AgentCommand struct {
	Action string                 `json:"action"`
	Params map[string]interface{} `json:"params"`
}

var mqttClient mqtt.Client

func main() {
	fmt.Println("[Agent] Minecraft Agent starting...")

	initMqtt()
	initOpencode()

	sigChan := make(chan os.Signal, 1)
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)

	<-sigChan
	fmt.Println("[Agent] Shutting down...")
}

func initMqtt() {
	opts := mqtt.NewClientOptions().AddBroker(mqttBroker)
	opts.SetClientID("minecraft-agent")
	opts.SetAutoReconnect(true)
	opts.SetConnectRetry(true)
	opts.SetConnectRetryInterval(5 * time.Second)

	opts.OnConnect = func(c mqtt.Client) {
		fmt.Println("[MQTT] Connected to broker")
		if token := c.Subscribe(mqttPlayerChat, 0, handlePlayerChat); token.Wait() && token.Error() != nil {
			fmt.Printf("[MQTT] Subscribe error: %v\n", token.Error())
		}
	}

	opts.OnConnectionLost = func(c mqtt.Client, err error) {
		fmt.Printf("[MQTT] Connection lost: %v\n", err)
	}

	client := mqtt.NewClient(opts)
	if token := client.Connect(); token.Wait() && token.Error() != nil {
		fmt.Printf("[MQTT] Connect error: %v\n", token.Error())
	}

	mqttClient = client
}

func initOpencode() {
	// OpenCode client reads from environment or defaults to localhost
	_ = opencode.NewClient()
}

func handlePlayerChat(client mqtt.Client, msg mqtt.Message) {
	var playerMsg PlayerMessage
	if err := json.Unmarshal(msg.Payload(), &playerMsg); err != nil {
		fmt.Printf("[Agent] Parse error: %v\n", err)
		return
	}

	fmt.Printf("[Agent] Player %s: %s (%s)\n", playerMsg.Username, playerMsg.Message, playerMsg.Type)

	processCommand(playerMsg.Username, playerMsg.Message)
}

func processCommand(username, userMessage string) {
	fmt.Printf("[Agent] Processing: %s from %s\n", userMessage, username)

	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	prompt := fmt.Sprintf("El jugador '%s' en Minecraft dice: '%s'. Ejecuta la accion apropiada usando las herramientas MCP disponibles. Responde brevemente lo que hiciste.", username, userMessage)

	client := opencode.NewClient(
		option.WithBaseURL("http://localhost:3000"),
	)

	_, err := client.Tui.AppendPrompt(ctx, opencode.TuiAppendPromptParams{
		Text: opencode.F(prompt),
	})
	if err != nil {
		fmt.Printf("[Agent] AppendPrompt error: %v\n", err)
		notifyUser(username, fmt.Sprintf("Error al procesar: %v", err))
		return
	}

	notifyUser(username, fmt.Sprintf("Recibido: '%s'. Procesando...", userMessage))
}

func notifyUser(username, message string) {
	if !mqttClient.IsConnected() {
		fmt.Println("[Agent] MQTT not connected, cannot notify")
		return
	}

	cmd := AgentCommand{
		Action: "chat",
		Params: map[string]interface{}{
			"message": fmt.Sprintf("/w %s %s", username, message),
		},
	}

	data, err := json.Marshal(cmd)
	if err != nil {
		fmt.Printf("[Agent] Marshal error: %v\n", err)
		return
	}

	token := mqttClient.Publish(mqttAgentCmd, 0, false, data)
	if token.Wait() && token.Error() != nil {
		fmt.Printf("[Agent] Publish error: %v\n", token.Error())
	}
}