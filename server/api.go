package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Config struct {
	Addr      string
	DB        string
	Origins   []string
	TokenTTL  time.Duration
	MsgTTL    time.Duration
	MaxQueue  int
	MaxOTK    int
	MaxBonds  int
	MaxBody   int64
	MaxEnvLen int
}

type Server struct {
	cfg   Config
	store *Store
	hub   *Hub
	pair  *Pairing
	log   *slog.Logger

	challenges sync.Map // nonce(b64) -> expiry time.Time

	lim struct {
		global, register, join, vault, msg, claim, general *Limiter
	}
}

func NewServer(cfg Config, st *Store, log *slog.Logger) *Server {
	s := &Server{cfg: cfg, store: st, hub: NewHub(), pair: NewPairing(), log: log}
	s.lim.global = NewLimiter(6000, 600)
	s.lim.register = NewLimiter(30, 20)
	s.lim.join = NewLimiter(60, 20)
	s.lim.vault = NewLimiter(20, 10)
	s.lim.msg = NewLimiter(240, 120)
	s.lim.claim = NewLimiter(240, 120)
	s.lim.general = NewLimiter(600, 200)
	return s
}

type ctxKey int

const (
	keyDID ctxKey = iota
	keyPID
)

type apiError struct {
	code int
	msg  string
}

func (e *apiError) Error() string { return e.msg }

func httpErr(err error) (int, string) {
	var ae *apiError
	switch {
	case errors.As(err, &ae):
		return ae.code, ae.msg
	case errors.Is(err, errBadRequest):
		return 400, "bad_request"
	case errors.Is(err, errForbidden):
		return 403, "forbidden"
	case errors.Is(err, errNotFound):
		return 404, "not_found"
	case errors.Is(err, errStale), errors.Is(err, errConflict):
		return 409, "conflict"
	case errors.Is(err, errTooMany):
		return 429, "limit"
	}
	return 500, "internal"
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	code, msg := httpErr(err)
	if code == 500 {
		s.log.Error("request failed", "path", r.URL.Path, "err", err)
	}
	writeJSON(w, code, map[string]string{"error": msg})
}

func readJSON(w http.ResponseWriter, r *http.Request, limit int64, v any) error {
	body := http.MaxBytesReader(w, r.Body, limit)
	dec := json.NewDecoder(body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return errBadRequest
	}
	if _, err := io.Copy(io.Discard, body); err != nil {
		return errBadRequest
	}
	return nil
}

func tokenHash(tok string) []byte {
	h := sha256.Sum256([]byte("nian/token/v1\x00" + tok))
	return h[:]
}

func bearer(r *http.Request) string {
	if a := r.Header.Get("Authorization"); strings.HasPrefix(a, "Bearer ") {
		return strings.TrimPrefix(a, "Bearer ")
	}
	// Browsers cannot set headers on WebSocket upgrades; accept the token as a subprotocol instead
	// of a query string so it never ends up in access logs.
	for _, p := range strings.Split(r.Header.Get("Sec-WebSocket-Protocol"), ",") {
		if p = strings.TrimSpace(p); strings.HasPrefix(p, "auth.") {
			return strings.TrimPrefix(p, "auth.")
		}
	}
	return ""
}

type handler func(w http.ResponseWriter, r *http.Request) error

func (s *Server) wrap(h handler, auth bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.lim.global.Allow("all") {
			s.fail(w, r, errTooMany)
			return
		}
		if auth {
			tok := bearer(r)
			if len(tok) != 43 {
				writeJSON(w, 401, map[string]string{"error": "unauthorized"})
				return
			}
			did, pid, err := s.store.TokenDevice(r.Context(), tokenHash(tok), s.cfg.TokenTTL)
			if err != nil {
				writeJSON(w, 401, map[string]string{"error": "unauthorized"})
				return
			}
			if !s.lim.general.Allow(did) {
				s.fail(w, r, errTooMany)
				return
			}
			ctx := context.WithValue(context.WithValue(r.Context(), keyDID, did), keyPID, pid)
			r = r.WithContext(ctx)
		}
		if err := h(w, r); err != nil {
			s.fail(w, r, err)
		}
	}
}

func did(r *http.Request) string { return r.Context().Value(keyDID).(string) }
func pid(r *http.Request) string { return r.Context().Value(keyPID).(string) }

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/health", s.wrap(s.health, false))
	mux.HandleFunc("POST /v1/auth/challenge", s.wrap(s.challenge, false))
	mux.HandleFunc("POST /v1/auth/register", s.wrap(s.register, false))
	mux.HandleFunc("POST /v1/auth/login", s.wrap(s.login, false))
	mux.HandleFunc("POST /v1/auth/logout", s.wrap(s.logout, true))
	mux.HandleFunc("PUT /v1/roster", s.wrap(s.putRoster, true))
	mux.HandleFunc("GET /v1/persons/{pid}", s.wrap(s.getPerson, true))
	mux.HandleFunc("PUT /v1/prekeys", s.wrap(s.putPrekeys, true))
	mux.HandleFunc("GET /v1/prekeys/status", s.wrap(s.prekeyStatus, true))
	mux.HandleFunc("POST /v1/prekeys/claim", s.wrap(s.claim, true))
	mux.HandleFunc("POST /v1/messages", s.wrap(s.send, true))
	mux.HandleFunc("GET /v1/messages", s.wrap(s.pending, true))
	mux.HandleFunc("POST /v1/messages/ack", s.wrap(s.ack, true))
	mux.HandleFunc("GET /v1/ws", s.wrap(s.ws, true))
	mux.HandleFunc("POST /v1/bonds", s.wrap(s.createBond, true))
	mux.HandleFunc("POST /v1/bonds/join", s.wrap(s.joinBond, true))
	mux.HandleFunc("GET /v1/bonds", s.wrap(s.listBonds, true))
	mux.HandleFunc("DELETE /v1/bonds/{bid}", s.wrap(s.leaveBond, true))
	mux.HandleFunc("POST /v1/pair/open", s.wrap(s.pairOpen, true))
	mux.HandleFunc("POST /v1/pair/join", s.wrap(s.pairJoin, false))
	mux.HandleFunc("POST /v1/pair/{mb}/msg", s.wrap(s.pairPost, false))
	mux.HandleFunc("GET /v1/pair/{mb}/msg", s.wrap(s.pairRecv, false))
	mux.HandleFunc("DELETE /v1/pair/{mb}", s.wrap(s.pairClose, false))
	mux.HandleFunc("PUT /v1/vault", s.wrap(s.putVault, true))
	mux.HandleFunc("POST /v1/vault/fetch", s.wrap(s.fetchVault, false))
	mux.HandleFunc("DELETE /v1/vault", s.wrap(s.deleteVault, true))
	return securityHeaders(mux)
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cross-Origin-Resource-Policy", "cross-origin")
		h.Set("Access-Control-Allow-Origin", "*")
		h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Nian-Cap")
		h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE")
		h.Set("Access-Control-Max-Age", "86400")
		if r.Method == http.MethodOptions {
			w.WriteHeader(204)
			return
		}
		next.ServeHTTP(w, r)
	})
}

var version = "dev"

func (s *Server) health(w http.ResponseWriter, r *http.Request) error {
	writeJSON(w, 200, map[string]any{"ok": true, "service": "nian", "version": version, "proto": 1})
	return nil
}

// --- auth -------------------------------------------------------------------

func (s *Server) challenge(w http.ResponseWriter, r *http.Request) error {
	if !s.lim.register.Allow("challenge") {
		return errTooMany
	}
	n := randBytes(32)
	exp := time.Now().Add(2 * time.Minute)
	s.challenges.Store(b64(n), exp)
	writeJSON(w, 200, map[string]any{"nonce": b64(n), "exp": exp.UnixMilli()})
	return nil
}

func (s *Server) useChallenge(nonce string) ([]byte, error) {
	v, ok := s.challenges.LoadAndDelete(nonce)
	if !ok || time.Now().After(v.(time.Time)) {
		return nil, &apiError{401, "challenge"}
	}
	return unb64(nonce, 32)
}

func (s *Server) issue(ctx context.Context, w http.ResponseWriter, did string) error {
	tok := b64(randBytes(32))
	exp := time.Now().Add(s.cfg.TokenTTL)
	if err := s.store.AddToken(ctx, tokenHash(tok), did, exp.UnixMilli()); err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"token": tok, "exp": exp.UnixMilli()})
	return nil
}

type authReq struct {
	DID    string        `json:"did"`
	Nonce  string        `json:"nonce"`
	Sig    string        `json:"sig"`
	Roster *SignedRoster `json:"roster,omitempty"`
}

// register publishes (or advances) a person's roster and logs the device in.
// The device proves possession of its key; the roster proves the identity key authorised it.
func (s *Server) register(w http.ResponseWriter, r *http.Request) error {
	if !s.lim.register.Allow("register") {
		return errTooMany
	}
	var req authReq
	if err := readJSON(w, r, 16<<10, &req); err != nil || req.Roster == nil {
		return errBadRequest
	}
	nonce, err := s.useChallenge(req.Nonce)
	if err != nil {
		return err
	}
	ro, raw, err := VerifyRoster(*req.Roster)
	if err != nil {
		return err
	}
	var dsk []byte
	for _, d := range ro.Devices {
		if d.ID == req.DID {
			dsk = d.dskRaw
		}
	}
	sig, _ := unb64(req.Sig, 64)
	if dsk == nil || !verifyAuth(dsk, nonce, req.DID, sig) {
		return errForbidden
	}
	removed, err := s.store.ApplyRoster(r.Context(), ro, raw)
	if errors.Is(err, errStale) {
		// A device that is already registered replays an old roster: treat as plain login.
		if owner, _, e := s.store.DevicePerson(r.Context(), req.DID); e == nil && owner == ro.PID {
			return s.issue(r.Context(), w, req.DID)
		}
		return err
	}
	if err != nil {
		return err
	}
	s.afterRoster(r.Context(), ro.PID, removed)
	return s.issue(r.Context(), w, req.DID)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) error {
	if !s.lim.register.Allow("login") {
		return errTooMany
	}
	var req authReq
	if err := readJSON(w, r, 4<<10, &req); err != nil {
		return err
	}
	nonce, err := s.useChallenge(req.Nonce)
	if err != nil {
		return err
	}
	_, dsk, err := s.store.DevicePerson(r.Context(), req.DID)
	if errors.Is(err, errNotFound) {
		return &apiError{401, "unknown_device"}
	}
	if err != nil {
		return err
	}
	sig, _ := unb64(req.Sig, 64)
	if !verifyAuth(dsk, nonce, req.DID, sig) {
		return errForbidden
	}
	return s.issue(r.Context(), w, req.DID)
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) error {
	s.store.DeleteToken(r.Context(), tokenHash(bearer(r)))
	writeJSON(w, 200, map[string]bool{"ok": true})
	return nil
}

// notify sends ev to all devices of the given persons.
func (s *Server) notify(ctx context.Context, pids []string, ev []byte) {
	for _, p := range pids {
		devs, _ := s.store.PersonDevices(ctx, p)
		for _, d := range devs {
			s.hub.Publish(d, ev, ev)
		}
	}
}

func (s *Server) related(ctx context.Context, p string) []string {
	out := []string{p}
	bonds, _ := s.store.Bonds(ctx, p)
	for _, b := range bonds {
		for _, m := range b.Members {
			if m != p {
				out = append(out, m)
			}
		}
	}
	return out
}

func (s *Server) afterRoster(ctx context.Context, p string, removed []string) {
	for _, d := range removed {
		s.hub.Kick(d)
	}
	s.notify(ctx, s.related(ctx, p), event(map[string]string{"t": "roster", "pid": p}))
}

func (s *Server) putRoster(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		Roster SignedRoster `json:"roster"`
	}
	if err := readJSON(w, r, 16<<10, &req); err != nil {
		return err
	}
	ro, raw, err := VerifyRoster(req.Roster)
	if err != nil {
		return err
	}
	if ro.PID != pid(r) {
		return errForbidden
	}
	removed, err := s.store.ApplyRoster(r.Context(), ro, raw)
	if err != nil {
		return err
	}
	s.afterRoster(r.Context(), ro.PID, removed)
	writeJSON(w, 200, map[string]any{"ok": true, "ver": ro.Ver})
	return nil
}

func (s *Server) getPerson(w http.ResponseWriter, r *http.Request) error {
	target := r.PathValue("pid")
	ok, err := s.store.Related(r.Context(), pid(r), target)
	if err != nil {
		return err
	}
	if !ok {
		return errNotFound
	}
	p, err := s.store.Person(r.Context(), target)
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"pid": p.PID, "ik": b64(p.IK), "roster": json.RawMessage(p.Roster)})
	return nil
}

// --- prekeys ----------------------------------------------------------------

func (s *Server) putPrekeys(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		SPK  *Prekey  `json:"spk"`
		OTKs []Prekey `json:"otks"`
	}
	if err := readJSON(w, r, 512<<10, &req); err != nil {
		return err
	}
	if len(req.OTKs) > 100 {
		return errBadRequest
	}
	_, dsk, err := s.store.DevicePerson(r.Context(), did(r))
	if err != nil {
		return err
	}
	var spkPub, spkSig []byte
	if req.SPK != nil {
		if spkPub, spkSig, err = verifyPrekey(dsk, ctxSPK, *req.SPK); err != nil {
			return err
		}
	}
	raws := make([][2][]byte, len(req.OTKs))
	for i, k := range req.OTKs {
		pub, sig, err := verifyPrekey(dsk, ctxOTK, k)
		if err != nil {
			return err
		}
		raws[i] = [2][]byte{pub, sig}
	}
	if err := s.store.PutPrekeys(r.Context(), did(r), req.SPK, spkPub, spkSig, req.OTKs, raws, s.cfg.MaxOTK); err != nil {
		return err
	}
	return s.prekeyStatus(w, r)
}

func (s *Server) prekeyStatus(w http.ResponseWriter, r *http.Request) error {
	spk, n, err := s.store.PrekeyStatus(r.Context(), did(r))
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"spk": spk, "otks": n})
	return nil
}

// allowedTarget reports whether the caller may address device to.
func (s *Server) allowedTarget(ctx context.Context, from, to string) (bool, error) {
	tp, _, err := s.store.DevicePerson(ctx, to)
	if errors.Is(err, errNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return s.store.Related(ctx, from, tp)
}

func (s *Server) claim(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		Devices []string `json:"devices"`
	}
	if err := readJSON(w, r, 4<<10, &req); err != nil {
		return err
	}
	if len(req.Devices) > 2*maxDevices || !s.lim.claim.AllowN(did(r), max(1, len(req.Devices))) {
		return errTooMany
	}
	out := map[string]*Bundle{}
	for _, d := range req.Devices {
		ok, err := s.allowedTarget(r.Context(), pid(r), d)
		if err != nil {
			return err
		}
		if !ok {
			continue
		}
		b, err := s.store.ClaimBundle(r.Context(), d)
		if err == nil {
			out[d] = b
		} else if !errors.Is(err, errNotFound) {
			return err
		}
	}
	writeJSON(w, 200, map[string]any{"bundles": out})
	return nil
}

// --- messages ---------------------------------------------------------------

func (s *Server) send(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		Items []struct {
			To   string `json:"to"`
			Body string `json:"body"`
		} `json:"items"`
	}
	if err := readJSON(w, r, s.cfg.MaxBody, &req); err != nil {
		return err
	}
	if len(req.Items) == 0 || len(req.Items) > 2*maxDevices {
		return errBadRequest
	}
	if !s.lim.msg.Allow(did(r)) {
		return errTooMany
	}
	ids := make([]int64, 0, len(req.Items))
	for _, it := range req.Items {
		body, err := unb64(it.Body, 0)
		if err != nil || len(body) < 64 || len(body) > s.cfg.MaxEnvLen {
			return errBadRequest
		}
		ok, err := s.allowedTarget(r.Context(), pid(r), it.To)
		if err != nil {
			return err
		}
		if !ok || it.To == did(r) {
			ids = append(ids, 0)
			continue
		}
		id, ts, err := s.store.Enqueue(r.Context(), it.To, did(r), body, s.cfg.MaxQueue)
		if err != nil {
			return err
		}
		ids = append(ids, id)
		m := Message{ID: id, From: did(r), TS: ts}
		lite := event(map[string]any{"t": "msg", "m": m})
		m.Body = it.Body
		s.hub.Publish(it.To, event(map[string]any{"t": "msg", "m": m}), lite)
	}
	writeJSON(w, 200, map[string]any{"ids": ids})
	return nil
}

func (s *Server) pending(w http.ResponseWriter, r *http.Request) error {
	after, _ := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	msgs, err := s.store.Pending(r.Context(), did(r), after, 100, r.URL.Query().Get("lite") != "1")
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"items": msgs})
	return nil
}

func (s *Server) ack(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		IDs []int64 `json:"ids"`
	}
	if err := readJSON(w, r, 32<<10, &req); err != nil || len(req.IDs) > 500 {
		return errBadRequest
	}
	if err := s.store.Ack(r.Context(), did(r), req.IDs); err != nil {
		return err
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
	return nil
}

func (s *Server) ws(w http.ResponseWriter, r *http.Request) error {
	s.serveWS(w, r, did(r), pid(r), r.URL.Query().Get("lite") == "1")
	return nil
}

// --- bonds ------------------------------------------------------------------

func (s *Server) createBond(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		TokenHash string `json:"tokenHash"`
	}
	if err := readJSON(w, r, 1<<10, &req); err != nil {
		return err
	}
	th, err := unb64(req.TokenHash, 32)
	if err != nil {
		return err
	}
	bid := b64(randBytes(16))
	if err := s.store.CreateBond(r.Context(), bid, pid(r), th, time.Now().Add(15*time.Minute).UnixMilli(), s.cfg.MaxBonds); err != nil {
		return err
	}
	writeJSON(w, 200, map[string]string{"bondId": bid})
	return nil
}

func (s *Server) joinBond(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		BondID string `json:"bondId"`
		Token  string `json:"token"`
	}
	if err := readJSON(w, r, 1<<10, &req); err != nil {
		return err
	}
	tok, err := unb64(req.Token, 32)
	if err != nil {
		return err
	}
	h := sha256.Sum256(tok)
	other, err := s.store.JoinBond(r.Context(), req.BondID, pid(r), h[:], s.cfg.MaxBonds)
	if err != nil {
		return err
	}
	s.notify(r.Context(), []string{other, pid(r)}, event(map[string]string{"t": "bond", "ev": "join", "id": req.BondID}))
	writeJSON(w, 200, map[string]any{"bondId": req.BondID, "members": []string{other, pid(r)}})
	return nil
}

func (s *Server) listBonds(w http.ResponseWriter, r *http.Request) error {
	b, err := s.store.Bonds(r.Context(), pid(r))
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"bonds": b})
	return nil
}

func (s *Server) leaveBond(w http.ResponseWriter, r *http.Request) error {
	bid := r.PathValue("bid")
	members, err := s.store.LeaveBond(r.Context(), bid, pid(r))
	if err != nil {
		return err
	}
	s.notify(r.Context(), members, event(map[string]string{"t": "bond", "ev": "leave", "id": bid}))
	writeJSON(w, 200, map[string]bool{"ok": true})
	return nil
}

// --- pairing ----------------------------------------------------------------

func (s *Server) pairOpen(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		Mode string `json:"mode"`
	}
	if err := readJSON(w, r, 1<<10, &req); err != nil || (req.Mode != "bond" && req.Mode != "link") {
		return errBadRequest
	}
	m, err := s.pair.Open(did(r), req.Mode)
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"mailbox": m.id, "nameplate": m.nameplate, "cap": b64(m.caps[0]), "side": "A",
		"mode": m.mode, "exp": m.exp.UnixMilli()})
	return nil
}

func (s *Server) pairJoin(w http.ResponseWriter, r *http.Request) error {
	if !s.lim.join.Allow("join") {
		return errTooMany
	}
	var req struct {
		Nameplate string `json:"nameplate"`
	}
	if err := readJSON(w, r, 1<<10, &req); err != nil || len(req.Nameplate) != 2 {
		return errBadRequest
	}
	m, err := s.pair.Join(req.Nameplate)
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"mailbox": m.id, "nameplate": m.nameplate, "cap": b64(m.caps[1]), "side": "B",
		"mode": m.mode, "exp": m.exp.UnixMilli()})
	return nil
}

func capOf(r *http.Request) []byte {
	c, err := unb64(r.Header.Get("X-Nian-Cap"), 32)
	if err != nil {
		return nil
	}
	return c
}

func (s *Server) pairPost(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		Body string `json:"body"`
	}
	if err := readJSON(w, r, 2<<20, &req); err != nil {
		return err
	}
	body, err := unb64(req.Body, 0)
	if err != nil {
		return err
	}
	if err := s.pair.Post(r.PathValue("mb"), capOf(r), body); err != nil {
		return err
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
	return nil
}

func (s *Server) pairRecv(w http.ResponseWriter, r *http.Request) error {
	after, _ := strconv.Atoi(r.URL.Query().Get("after"))
	wait := 25 * time.Second
	if r.URL.Query().Get("wait") == "0" {
		wait = 0
	}
	msgs, err := s.pair.Recv(r.PathValue("mb"), capOf(r), max(0, after), wait)
	if err != nil {
		return err
	}
	out := make([]string, len(msgs))
	for i, m := range msgs {
		out[i] = b64(m)
	}
	writeJSON(w, 200, map[string]any{"items": out})
	return nil
}

func (s *Server) pairClose(w http.ResponseWriter, r *http.Request) error {
	s.pair.Close(r.PathValue("mb"), capOf(r))
	writeJSON(w, 200, map[string]bool{"ok": true})
	return nil
}

// --- recovery vault -----------------------------------------------------------

func (s *Server) putVault(w http.ResponseWriter, r *http.Request) error {
	var req struct {
		Lookup string `json:"lookup"`
		Blob   string `json:"blob"`
	}
	if err := readJSON(w, r, 2<<20, &req); err != nil {
		return err
	}
	lk, err := unb64(req.Lookup, 32)
	if err != nil {
		return err
	}
	blob, err := unb64(req.Blob, 0)
	if err != nil || len(blob) > 1<<20 {
		return errBadRequest
	}
	if err := s.store.PutVault(r.Context(), pid(r), lk, blob); err != nil {
		return err
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
	return nil
}

func (s *Server) fetchVault(w http.ResponseWriter, r *http.Request) error {
	if !s.lim.vault.Allow("vault") {
		return errTooMany
	}
	var req struct {
		Lookup string `json:"lookup"`
	}
	if err := readJSON(w, r, 1<<10, &req); err != nil {
		return err
	}
	lk, err := unb64(req.Lookup, 32)
	if err != nil {
		return err
	}
	blob, err := s.store.Vault(r.Context(), lk)
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]string{"blob": b64(blob)})
	return nil
}

func (s *Server) deleteVault(w http.ResponseWriter, r *http.Request) error {
	if err := s.store.DeleteVault(r.Context(), pid(r)); err != nil {
		return err
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
	return nil
}
