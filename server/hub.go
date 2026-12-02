package main

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

type wsConn struct {
	did  string
	lite bool
	send chan []byte
	kill context.CancelFunc
}

// Hub fans real-time events out to the live WebSocket connections of each device.
type Hub struct {
	mu    sync.RWMutex
	conns map[string]map[*wsConn]struct{}
}

func NewHub() *Hub { return &Hub{conns: map[string]map[*wsConn]struct{}{}} }

func (h *Hub) add(c *wsConn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	m := h.conns[c.did]
	if m == nil {
		m = map[*wsConn]struct{}{}
		h.conns[c.did] = m
	}
	if len(m) >= 4 { // drop the oldest excess connection
		for old := range m {
			old.kill()
			delete(m, old)
			break
		}
	}
	m[c] = struct{}{}
}

func (h *Hub) remove(c *wsConn) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if m := h.conns[c.did]; m != nil {
		delete(m, c)
		if len(m) == 0 {
			delete(h.conns, c.did)
		}
	}
}

func (h *Hub) Online(did string) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.conns[did]) > 0
}

// Publish delivers ev to every connection of did. full is used for normal clients,
// lite (no ciphertext) for the Android background watcher.
func (h *Hub) Publish(did string, full, lite []byte) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.conns[did] {
		msg := full
		if c.lite && lite != nil {
			msg = lite
		}
		select {
		case c.send <- msg:
		default:
			c.kill() // slow consumer; it will reconnect and resync from the queue
		}
	}
}

func (h *Hub) Kick(did string) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.conns[did] {
		c.kill()
	}
}

func event(v any) []byte {
	b, _ := json.Marshal(v)
	return b
}

func (s *Server) serveWS(w http.ResponseWriter, r *http.Request, did, pid string, lite bool) {
	ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		Subprotocols:    []string{"nian.v1"},
		OriginPatterns:  s.cfg.Origins,
		CompressionMode: websocket.CompressionDisabled,
	})
	if err != nil {
		return
	}
	ws.SetReadLimit(64 << 10)
	ctx, cancel := context.WithCancel(r.Context())
	c := &wsConn{did: did, lite: lite, send: make(chan []byte, 256), kill: cancel}
	s.hub.add(c)
	defer func() {
		s.hub.remove(c)
		cancel()
		ws.CloseNow()
	}()

	// Flush the store-and-forward queue first, then stream live events.
	go func() {
		var after int64
		for {
			msgs, err := s.store.Pending(ctx, did, after, 100, !lite)
			if err != nil || len(msgs) == 0 {
				break
			}
			for _, m := range msgs {
				select {
				case c.send <- event(map[string]any{"t": "msg", "m": m}):
				case <-ctx.Done():
					return
				}
				after = m.ID
			}
			if len(msgs) < 100 {
				break
			}
		}
		select {
		case c.send <- event(map[string]any{"t": "ready"}):
		case <-ctx.Done():
		}
	}()

	go func() {
		defer cancel()
		for {
			_, data, err := ws.Read(ctx)
			if err != nil {
				return
			}
			var in struct {
				T   string  `json:"t"`
				IDs []int64 `json:"ids"`
			}
			if json.Unmarshal(data, &in) != nil {
				return
			}
			switch in.T {
			case "ack":
				if len(in.IDs) <= 500 && !lite {
					s.store.Ack(ctx, did, in.IDs)
				}
			case "ping":
				select {
				case c.send <- event(map[string]string{"t": "pong"}):
				default:
				}
			}
		}
	}()

	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case msg := <-c.send:
			wctx, wc := context.WithTimeout(ctx, 15*time.Second)
			err := ws.Write(wctx, websocket.MessageText, msg)
			wc()
			if err != nil {
				return
			}
		case <-ping.C:
			pctx, pc := context.WithTimeout(ctx, 15*time.Second)
			err := ws.Ping(pctx)
			pc()
			if err != nil {
				return
			}
		}
	}
}
