package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
)

// Wire constants shared with the client (client/src/core/protocol.ts).
const (
	ctxRoster = "nian/roster/v1"
	ctxAuth   = "nian/auth/v1"
	ctxSPK    = "nian/spk/v1"
	ctxOTK    = "nian/otk/v1"

	xwingPubLen = 1216
	maxDevices  = 8
)

var (
	errBadRequest = errors.New("bad request")
	errForbidden  = errors.New("forbidden")
	errStale      = errors.New("stale roster")
	errTooMany    = errors.New("limit reached")
	errConflict   = errors.New("conflict")
)

var b64e = base64.RawURLEncoding

func b64(b []byte) string { return b64e.EncodeToString(b) }

func unb64(s string, n int) ([]byte, error) {
	b, err := b64e.DecodeString(s)
	if err != nil || (n > 0 && len(b) != n) {
		return nil, errBadRequest
	}
	return b, nil
}

func ctEqual(a, b []byte) bool { return len(a) == len(b) && subtle.ConstantTimeCompare(a, b) == 1 }

func idFor(pub []byte) string {
	h := sha256.Sum256(pub)
	return b64(h[:16])
}

func labeled(label string, parts ...[]byte) []byte {
	out := append([]byte(label), 0)
	for _, p := range parts {
		out = append(out, p...)
	}
	return out
}

type RosterDevice struct {
	ID     string `json:"id"`
	DSK    string `json:"dsk"`
	At     int64  `json:"at"`
	dskRaw []byte
}

type Roster struct {
	V       int            `json:"v"`
	PID     string         `json:"pid"`
	IK      string         `json:"ik"`
	Ver     int64          `json:"ver"`
	TS      int64          `json:"ts"`
	Devices []RosterDevice `json:"devices"`
	ikRaw   []byte
}

type SignedRoster struct {
	Body string `json:"body"`
	Sig  string `json:"sig"`
}

// VerifyRoster checks the self-certifying identity, structure and IK signature.
func VerifyRoster(sr SignedRoster) (*Roster, []byte, error) {
	body, err := unb64(sr.Body, 0)
	if err != nil || len(body) > 8192 {
		return nil, nil, errBadRequest
	}
	sig, err := unb64(sr.Sig, ed25519.SignatureSize)
	if err != nil {
		return nil, nil, err
	}
	var r Roster
	if err := json.Unmarshal(body, &r); err != nil {
		return nil, nil, errBadRequest
	}
	if r.V != 1 || r.Ver < 1 || len(r.Devices) == 0 || len(r.Devices) > maxDevices {
		return nil, nil, errBadRequest
	}
	if r.ikRaw, err = unb64(r.IK, ed25519.PublicKeySize); err != nil {
		return nil, nil, err
	}
	if idFor(r.ikRaw) != r.PID {
		return nil, nil, fmt.Errorf("%w: pid mismatch", errBadRequest)
	}
	if !ed25519.Verify(r.ikRaw, labeled(ctxRoster, body), sig) {
		return nil, nil, fmt.Errorf("%w: roster signature", errForbidden)
	}
	seen := map[string]bool{}
	for i := range r.Devices {
		d := &r.Devices[i]
		if d.dskRaw, err = unb64(d.DSK, ed25519.PublicKeySize); err != nil {
			return nil, nil, err
		}
		if idFor(d.dskRaw) != d.ID || seen[d.ID] {
			return nil, nil, fmt.Errorf("%w: device id", errBadRequest)
		}
		seen[d.ID] = true
	}
	raw, _ := json.Marshal(sr)
	return &r, raw, nil
}

func (r *Roster) Has(did string) bool {
	for _, d := range r.Devices {
		if d.ID == did {
			return true
		}
	}
	return false
}

func verifyAuth(dsk, nonce []byte, did string, sig []byte) bool {
	didRaw, err := unb64(did, 16)
	if err != nil || len(sig) != ed25519.SignatureSize {
		return false
	}
	return ed25519.Verify(dsk, labeled(ctxAuth, nonce, didRaw), sig)
}

func verifyPrekey(dsk []byte, label string, k Prekey) (pub, sig []byte, err error) {
	if pub, err = unb64(k.Pub, xwingPubLen); err != nil {
		return nil, nil, err
	}
	if sig, err = unb64(k.Sig, ed25519.SignatureSize); err != nil {
		return nil, nil, err
	}
	var id [4]byte
	binary.BigEndian.PutUint32(id[:], k.ID)
	if !ed25519.Verify(dsk, labeled(label, id[:], pub), sig) {
		return nil, nil, fmt.Errorf("%w: prekey signature", errForbidden)
	}
	return pub, sig, nil
}
