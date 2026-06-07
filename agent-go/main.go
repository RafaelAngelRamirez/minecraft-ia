package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/sst/opencode-sdk-go"
	"github.com/sst/opencode-sdk-go/option"
	mqtt "github.com/eclipse/paho.mqtt.golang"
)

const (
	mqttBroker     = "tcp://localhost:1883"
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

var (
	mqttClient     mqtt.Client
	opencodeClient *opencode.Client
	sessionID      string
	sessionMu      sync.Mutex
)

func main() {
	fmt.Println("[Agent] Minecraft Agent starting...")

	initOpencode()
	initMqtt()

	sigChan := make(chan os.Signal, 1)
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)

	<-sigChan
	fmt.Println("[Agent] Shutting down...")
}

func initOpencode() {
	baseURL := os.Getenv("OPENCODE_BASE_URL")
	if baseURL == "" {
		baseURL = "http://localhost:3000"
	}
	opencodeClient = opencode.NewClient(option.WithBaseURL(baseURL))

	go connectOpencodeSession()
}

func connectOpencodeSession() {
	for {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		session, err := opencodeClient.Session.New(ctx, opencode.SessionNewParams{})
		cancel()

		if err == nil {
			sessionMu.Lock()
			sessionID = session.ID
			sessionMu.Unlock()
			fmt.Printf("[Agent] OpenCode session created: %s\n", sessionID)
			return
		}

		fmt.Printf("[Agent] OpenCode not ready, retrying in 10s: %v\n", err)
		time.Sleep(10 * time.Second)
	}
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

func handlePlayerChat(client mqtt.Client, msg mqtt.Message) {
	var playerMsg PlayerMessage
	if err := json.Unmarshal(msg.Payload(), &playerMsg); err != nil {
		fmt.Printf("[Agent] Parse error: %v\n", err)
		return
	}

	fmt.Printf("[Agent] Player %s: %s (%s)\n", playerMsg.Username, playerMsg.Message, playerMsg.Type)

	go processCommand(playerMsg.Username, playerMsg.Message)
}

func processCommand(username, userMessage string) {
	fmt.Printf("[Agent] Processing: %s from %s\n", userMessage, username)

	sessionMu.Lock()
	defer sessionMu.Unlock()

	if sessionID == "" {
		notifyUser(username, "El agente no está conectado a OpenCode. Reinicia con ./start-all.sh")
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	prompt := fmt.Sprintf("El jugador '%s' en Minecraft dice: '%s'. Responde brevemente y ejecuta la acción apropiada si es necesario.", username, userMessage)

	resp, err := opencodeClient.Session.Prompt(ctx, sessionID, opencode.SessionPromptParams{
		Parts: opencode.F([]opencode.SessionPromptParamsPartUnion{
			opencode.TextPartInputParam{
				Text: opencode.F(prompt),
				Type: opencode.F(opencode.TextPartInputTypeText),
			},
		}),
	})
	if err != nil {
		fmt.Printf("[Agent] Prompt error: %v\n", err)
		notifyUser(username, fmt.Sprintf("Error al procesar: %v", err))
		return
	}

	var text string
	for _, part := range resp.Parts {
		if part.Type == opencode.PartTypeText {
			text += part.Text
		}
	}
	if text == "" {
		text = "(sin respuesta)"
	}

	fmt.Printf("[Agent] Response for %s: %s\n", username, text)
	notifyUser(username, text)
}

func notifyUser(username, message string) {
	if !mqttClient.IsConnected() {
		fmt.Println("[Agent] MQTT not connected, cannot notify")
		return
	}

	const chunkSize = 200
	for len(message) > 0 {
		chunk := message
		if len(chunk) > chunkSize {
			chunk = message[:chunkSize]
			message = message[chunkSize:]
		} else {
			message = ""
		}

		cmd := AgentCommand{
			Action: "chat",
			Params: map[string]interface{}{
				"message": fmt.Sprintf("/w %s %s", username, chunk),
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
}
