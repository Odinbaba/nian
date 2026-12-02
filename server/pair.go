package main

import (
	"crypto/rand"
	"fmt"
	"math/big"
	"sync"
	"time"
)

// Pairing mailboxes are short-lived, in-memory relays for the CPace handshake.
// The server only learns the public nameplate; the PAKE secret never leaves the clients.
// A nameplate can be claimed exactly once, so an attacker gets at most one online guess per code.

const (
	mailboxTTL      = 10 * time.Minute
	maxMailboxes    = 90
	maxMsgsPerSide  = 8
	maxMailboxBytes = 3 << 20
)

type mailbox struct {
	id        string
	nameplate string
	mode      string
	owner     string // device that opened it
	caps      [2][]byte
	msgs      [2][][]byte
	size      int
	exp       time.Time
	joined    bool
	closed    bool
	wake      chan struct{}
}

type Pairing struct {
	mu         sync.Mutex
	boxes      map[string]*mailbox
	nameplates map[string]*mailbox
}

func NewPairing() *Pairing {
	return &Pairing{boxes: map[string]*mailbox{}, nameplates: map[string]*mailbox{}}
}

func randBytes(n int) []byte {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return b
}

func (p *Pairing) gcLocked(now time.Time) {
	for id, m := range p.boxes {
		if now.After(m.exp) || m.closed {
			delete(p.boxes, id)
			if p.nameplates[m.nameplate] == m {
				delete(p.nameplates, m.nameplate)
			}
			close(m.wake)
		}
	}
}

func (p *Pairing) Open(owner, mode string) (*mailbox, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := time.Now()
	p.gcLocked(now)
	n := 0
	for _, m := range p.boxes {
		if m.owner == owner {
			n++
		}
	}
	if n >= 2 || len(p.boxes) >= maxMailboxes {
		return nil, errTooMany
	}
	var np string
	for i := 0; i < 64; i++ {
		v, _ := rand.Int(rand.Reader, big.NewInt(100))
		cand := fmt.Sprintf("%02d", v.Int64())
		if p.nameplates[cand] == nil {
			np = cand
			break
		}
	}
	if np == "" {
		return nil, errTooMany
	}
	m := &mailbox{
		id: b64(randBytes(16)), nameplate: np, mode: mode, owner: owner,
		caps: [2][]byte{randBytes(32), randBytes(32)}, exp: now.Add(mailboxTTL), wake: make(chan struct{}),
	}
	p.boxes[m.id] = m
	p.nameplates[np] = m
	return m, nil
}

// Join claims the nameplate. It is removed immediately so no second party can try a guess.
func (p *Pairing) Join(nameplate string) (*mailbox, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.gcLocked(time.Now())
	m := p.nameplates[nameplate]
	if m == nil || m.joined {
		return nil, errNotFound
	}
	m.joined = true
	delete(p.nameplates, nameplate)
	return m, nil
}

func (p *Pairing) side(id string, capb []byte) (*mailbox, int, error) {
	m := p.boxes[id]
	if m == nil || m.closed || time.Now().After(m.exp) {
		return nil, 0, errNotFound
	}
	for i := 0; i < 2; i++ {
		if ctEqual(m.caps[i], capb) {
			return m, i, nil
		}
	}
	return nil, 0, errForbidden
}

func (p *Pairing) Post(id string, capb, body []byte) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	m, side, err := p.side(id, capb)
	if err != nil {
		return err
	}
	if len(m.msgs[side]) >= maxMsgsPerSide || m.size+len(body) > maxMailboxBytes {
		return errTooMany
	}
	m.msgs[side] = append(m.msgs[side], body)
	m.size += len(body)
	close(m.wake)
	m.wake = make(chan struct{})
	return nil
}

// Recv long-polls for messages from the other side with index >= after.
func (p *Pairing) Recv(id string, capb []byte, after int, timeout time.Duration) ([][]byte, error) {
	deadline := time.NewTimer(timeout)
	defer deadline.Stop()
	for {
		p.mu.Lock()
		m, side, err := p.side(id, capb)
		if err != nil {
			p.mu.Unlock()
			return nil, err
		}
		other := m.msgs[1-side]
		if after < len(other) {
			out := append([][]byte(nil), other[after:]...)
			p.mu.Unlock()
			return out, nil
		}
		wake := m.wake
		p.mu.Unlock()
		select {
		case <-wake:
		case <-deadline.C:
			return [][]byte{}, nil
		}
	}
}

func (p *Pairing) Close(id string, capb []byte) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if m, _, err := p.side(id, capb); err == nil {
		m.closed = true
		p.gcLocked(time.Now())
	}
}

func (p *Pairing) Count() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.boxes)
}
