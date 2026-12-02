package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

type tclient struct {
	t     *testing.T
	base  string
	token string
}

func (c *tclient) do(method, path string, in any, out any, hdr ...string) int {
	c.t.Helper()
	var body io.Reader
	if in != nil {
		b, _ := json.Marshal(in)
		body = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, c.base+path, body)
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	for i := 0; i+1 < len(hdr); i += 2 {
		req.Header.Set(hdr[i], hdr[i+1])
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	if out != nil {
		json.NewDecoder(res.Body).Decode(out)
	}
	return res.StatusCode
}

type tperson struct {
	ikPub  ed25519.PublicKey
	ikPriv ed25519.PrivateKey
	pid    string
	ver    int64
	devs   []*tdevice
}

type tdevice struct {
	pub  ed25519.PublicKey
	priv ed25519.PrivateKey
	id   string
	c    *tclient
}

func newPerson() *tperson {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	return &tperson{ikPub: pub, ikPriv: priv, pid: idFor(pub)}
}

func (p *tperson) roster() SignedRoster {
	p.ver++
	r := Roster{V: 1, PID: p.pid, IK: b64(p.ikPub), Ver: p.ver, TS: nowMs()}
	for _, d := range p.devs {
		r.Devices = append(r.Devices, RosterDevice{ID: d.id, DSK: b64(d.pub), At: 1})
	}
	body, _ := json.Marshal(r)
	return SignedRoster{Body: b64(body), Sig: b64(ed25519.Sign(p.ikPriv, labeled(ctxRoster, body)))}
}

func (p *tperson) addDevice(t *testing.T, base string) *tdevice {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	d := &tdevice{pub: pub, priv: priv, id: idFor(pub), c: &tclient{t: t, base: base}}
	p.devs = append(p.devs, d)
	var ch struct{ Nonce string }
	d.c.do("POST", "/v1/auth/challenge", map[string]any{}, &ch)
	nonce, _ := unb64(ch.Nonce, 32)
	didRaw, _ := unb64(d.id, 16)
	ro := p.roster()
	var tok struct{ Token string }
	if code := d.c.do("POST", "/v1/auth/register", authReq{DID: d.id, Nonce: ch.Nonce,
		Sig: b64(ed25519.Sign(priv, labeled(ctxAuth, nonce, didRaw))), Roster: &ro}, &tok); code != 200 {
		t.Fatalf("register: %d", code)
	}
	d.c.token = tok.Token
	return d
}

func (d *tdevice) prekey(label string, id uint32) Prekey {
	pub := make([]byte, xwingPubLen)
	rand.Read(pub)
	var idb [4]byte
	binary.BigEndian.PutUint32(idb[:], id)
	return Prekey{ID: id, Pub: b64(pub), Sig: b64(ed25519.Sign(d.priv, labeled(label, idb[:], pub)))}
}

func TestFullFlow(t *testing.T) {
	st, err := OpenStore(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	cfg := Config{TokenTTL: time.Hour, MsgTTL: time.Hour, MaxQueue: 100, MaxOTK: 200, MaxBonds: 8, MaxBody: 6 << 20, MaxEnvLen: 400 << 10, Origins: []string{"*"}}
	ts := httptest.NewServer(NewServer(cfg, st, slog.New(slog.NewTextHandler(io.Discard, nil))).Routes())
	defer ts.Close()

	alice, bob := newPerson(), newPerson()
	a1 := alice.addDevice(t, ts.URL)
	b1 := bob.addDevice(t, ts.URL)

	// Prekeys: valid signatures are accepted, forged ones rejected.
	var status struct{ SPK, OTKs int64 }
	if code := b1.c.do("PUT", "/v1/prekeys", map[string]any{"spk": b1.prekey(ctxSPK, 1), "otks": []Prekey{b1.prekey(ctxOTK, 10), b1.prekey(ctxOTK, 11)}}, &status); code != 200 || status.OTKs != 2 {
		t.Fatalf("prekeys: %d %+v", code, status)
	}
	forged := b1.prekey(ctxOTK, 12)
	forged.Sig = b1.prekey(ctxOTK, 13).Sig
	if code := b1.c.do("PUT", "/v1/prekeys", map[string]any{"otks": []Prekey{forged}}, nil); code != 403 {
		t.Fatalf("forged prekey accepted: %d", code)
	}

	// Strangers cannot claim prekeys, message, or read each other's rosters.
	var claim struct{ Bundles map[string]*Bundle }
	a1.c.do("POST", "/v1/prekeys/claim", map[string]any{"devices": []string{b1.id}}, &claim)
	if len(claim.Bundles) != 0 {
		t.Fatal("stranger claimed prekeys")
	}
	if code := a1.c.do("GET", "/v1/persons/"+bob.pid, nil, nil); code != 404 {
		t.Fatalf("stranger read roster: %d", code)
	}

	// Bond with a single-use join token.
	tok := randBytes(32)
	th := sha256.Sum256(tok)
	var bond struct{ BondID string }
	a1.c.do("POST", "/v1/bonds", map[string]string{"tokenHash": b64(th[:])}, &bond)
	if code := b1.c.do("POST", "/v1/bonds/join", map[string]string{"bondId": bond.BondID, "token": b64(randBytes(32))}, nil); code != 403 {
		t.Fatalf("wrong token: %d", code)
	}
	if code := b1.c.do("POST", "/v1/bonds/join", map[string]string{"bondId": bond.BondID, "token": b64(tok)}, nil); code != 200 {
		t.Fatalf("join: %d", code)
	}
	if code := b1.c.do("POST", "/v1/bonds/join", map[string]string{"bondId": bond.BondID, "token": b64(tok)}, nil); code == 200 {
		t.Fatal("token reused")
	}

	claim.Bundles = nil
	a1.c.do("POST", "/v1/prekeys/claim", map[string]any{"devices": []string{b1.id}}, &claim)
	if b := claim.Bundles[b1.id]; b == nil || b.OTK == nil || b.OTK.ID != 10 || b.SPK.ID != 1 {
		t.Fatalf("claim: %+v", claim.Bundles)
	}

	// Messaging and ack.
	env := b64(bytes.Repeat([]byte{7}, 200))
	var sent struct{ IDs []int64 }
	a1.c.do("POST", "/v1/messages", map[string]any{"items": []map[string]string{{"to": b1.id, "body": env}}}, &sent)
	if len(sent.IDs) != 1 || sent.IDs[0] == 0 {
		t.Fatalf("send: %+v", sent)
	}
	var pend struct{ Items []Message }
	b1.c.do("GET", "/v1/messages", nil, &pend)
	if len(pend.Items) != 1 || pend.Items[0].Body != env || pend.Items[0].From != a1.id {
		t.Fatalf("pending: %+v", pend)
	}
	b1.c.do("POST", "/v1/messages/ack", map[string]any{"ids": []int64{pend.Items[0].ID}}, nil)
	pend.Items = nil
	b1.c.do("GET", "/v1/messages", nil, &pend)
	if len(pend.Items) != 0 {
		t.Fatal("ack did not delete")
	}

	// Pairing mailbox: nameplate is single-use, capability-gated.
	var box struct{ Mailbox, Nameplate, Cap string }
	a1.c.do("POST", "/v1/pair/open", map[string]string{"mode": "link"}, &box)
	anon := &tclient{t: t, base: ts.URL}
	var joined struct{ Mailbox, Cap string }
	if code := anon.do("POST", "/v1/pair/join", map[string]string{"nameplate": box.Nameplate}, &joined); code != 200 || joined.Mailbox != box.Mailbox {
		t.Fatalf("join mailbox: %d", code)
	}
	if code := anon.do("POST", "/v1/pair/join", map[string]string{"nameplate": box.Nameplate}, nil); code != 404 {
		t.Fatalf("nameplate reusable: %d", code)
	}
	anon.do("POST", "/v1/pair/"+box.Mailbox+"/msg", map[string]string{"body": b64([]byte("hello"))}, nil, "X-Nian-Cap", joined.Cap)
	var got struct{ Items []string }
	a1.c.do("GET", "/v1/pair/"+box.Mailbox+"/msg?after=0", nil, &got, "X-Nian-Cap", box.Cap)
	if len(got.Items) != 1 || got.Items[0] != b64([]byte("hello")) {
		t.Fatalf("mailbox recv: %+v", got)
	}
	if code := anon.do("POST", "/v1/pair/"+box.Mailbox+"/msg", map[string]string{"body": "aGk"}, nil, "X-Nian-Cap", b64(randBytes(32))); code != 403 {
		t.Fatalf("bad cap: %d", code)
	}

	// Second device; then revoke it via a new roster. Its token must die.
	a2 := alice.addDevice(t, ts.URL)
	if code := a2.c.do("GET", "/v1/bonds", nil, nil); code != 200 {
		t.Fatal("a2 cannot auth")
	}
	alice.devs = alice.devs[:1]
	if code := a1.c.do("PUT", "/v1/roster", map[string]any{"roster": alice.roster()}, nil); code != 200 {
		t.Fatal("roster update")
	}
	if code := a2.c.do("GET", "/v1/bonds", nil, nil); code != 401 {
		t.Fatalf("revoked device still authorised: %d", code)
	}
	// Stale roster replay is rejected.
	alice.ver -= 2
	if code := a1.c.do("PUT", "/v1/roster", map[string]any{"roster": alice.roster()}, nil); code != 409 {
		t.Fatalf("stale roster: %d", code)
	}
	// A roster signed by someone else's IK is rejected.
	mallory := newPerson()
	mallory.pid = alice.pid
	mallory.devs = alice.devs
	if code := a1.c.do("PUT", "/v1/roster", map[string]any{"roster": mallory.roster()}, nil); code != 400 {
		t.Fatalf("foreign roster: %d", code)
	}
}
