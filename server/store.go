package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

const schema = `
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA foreign_keys=ON;
PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS persons(
  pid TEXT PRIMARY KEY, ik BLOB NOT NULL, roster BLOB NOT NULL, ver INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS devices(
  did TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES persons(pid) ON DELETE CASCADE, dsk BLOB NOT NULL,
  created INTEGER NOT NULL, seen INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS devices_pid ON devices(pid);
CREATE TABLE IF NOT EXISTS tokens(
  hash BLOB PRIMARY KEY, did TEXT NOT NULL REFERENCES devices(did) ON DELETE CASCADE, exp INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tokens_did ON tokens(did);
CREATE TABLE IF NOT EXISTS spks(
  did TEXT PRIMARY KEY REFERENCES devices(did) ON DELETE CASCADE, kid INTEGER NOT NULL, pub BLOB NOT NULL, sig BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS otks(
  did TEXT NOT NULL REFERENCES devices(did) ON DELETE CASCADE, kid INTEGER NOT NULL, pub BLOB NOT NULL, sig BLOB NOT NULL,
  PRIMARY KEY(did, kid));
CREATE TABLE IF NOT EXISTS bonds(
  bid TEXT PRIMARY KEY, token_hash BLOB, token_exp INTEGER, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bond_members(
  bid TEXT NOT NULL REFERENCES bonds(bid) ON DELETE CASCADE, pid TEXT NOT NULL REFERENCES persons(pid) ON DELETE CASCADE,
  PRIMARY KEY(bid, pid));
CREATE INDEX IF NOT EXISTS bond_members_pid ON bond_members(pid);
CREATE TABLE IF NOT EXISTS messages(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, to_did TEXT NOT NULL REFERENCES devices(did) ON DELETE CASCADE,
  from_did TEXT NOT NULL, body BLOB NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS messages_to ON messages(to_did, seq);
CREATE TABLE IF NOT EXISTS vaults(
  pid TEXT PRIMARY KEY REFERENCES persons(pid) ON DELETE CASCADE, lookup BLOB NOT NULL UNIQUE, blob BLOB NOT NULL, updated INTEGER NOT NULL);
`

var errNotFound = errors.New("not found")

type Store struct{ db *sql.DB }

func OpenStore(path string) (*Store, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=busy_timeout(5000)&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("schema: %w", err)
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error { return s.db.Close() }

func nowMs() int64 { return time.Now().UnixMilli() }

type Person struct {
	PID    string
	IK     []byte
	Roster []byte
	Ver    int64
}

func (s *Store) Person(ctx context.Context, pid string) (*Person, error) {
	p := &Person{PID: pid}
	err := s.db.QueryRowContext(ctx, `SELECT ik, roster, ver FROM persons WHERE pid=?`, pid).Scan(&p.IK, &p.Roster, &p.Ver)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound
	}
	return p, err
}

// ApplyRoster stores a verified roster and reconciles the device table.
// It returns the device ids that were removed by this roster.
func (s *Store) ApplyRoster(ctx context.Context, r *Roster, raw []byte) (removed []string, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var ik []byte
	var ver int64
	err = tx.QueryRowContext(ctx, `SELECT ik, ver FROM persons WHERE pid=?`, r.PID).Scan(&ik, &ver)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		if _, err = tx.ExecContext(ctx, `INSERT INTO persons(pid, ik, roster, ver, created) VALUES(?,?,?,?,?)`,
			r.PID, r.ikRaw, raw, r.Ver, nowMs()); err != nil {
			return nil, err
		}
	case err != nil:
		return nil, err
	default:
		if string(ik) != string(r.ikRaw) {
			return nil, errForbidden
		}
		if r.Ver <= ver {
			return nil, errStale
		}
		if _, err = tx.ExecContext(ctx, `UPDATE persons SET roster=?, ver=? WHERE pid=?`, raw, r.Ver, r.PID); err != nil {
			return nil, err
		}
	}
	keep := map[string]bool{}
	for _, d := range r.Devices {
		keep[d.ID] = true
		if _, err = tx.ExecContext(ctx, `INSERT INTO devices(did, pid, dsk, created, seen) VALUES(?,?,?,?,?)
			ON CONFLICT(did) DO NOTHING`, d.ID, r.PID, d.dskRaw, nowMs(), nowMs()); err != nil {
			return nil, err
		}
		var owner string
		if err = tx.QueryRowContext(ctx, `SELECT pid FROM devices WHERE did=?`, d.ID).Scan(&owner); err != nil {
			return nil, err
		}
		if owner != r.PID {
			return nil, errForbidden
		}
	}
	rows, err := tx.QueryContext(ctx, `SELECT did FROM devices WHERE pid=?`, r.PID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var did string
		if err = rows.Scan(&did); err != nil {
			rows.Close()
			return nil, err
		}
		if !keep[did] {
			removed = append(removed, did)
		}
	}
	rows.Close()
	for _, did := range removed {
		if _, err = tx.ExecContext(ctx, `DELETE FROM devices WHERE did=?`, did); err != nil {
			return nil, err
		}
	}
	return removed, tx.Commit()
}

func (s *Store) DevicePerson(ctx context.Context, did string) (string, []byte, error) {
	var pid string
	var dsk []byte
	err := s.db.QueryRowContext(ctx, `SELECT pid, dsk FROM devices WHERE did=?`, did).Scan(&pid, &dsk)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil, errNotFound
	}
	return pid, dsk, err
}

func (s *Store) PersonDevices(ctx context.Context, pid string) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT did FROM devices WHERE pid=?`, pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *Store) AddToken(ctx context.Context, hash []byte, did string, exp int64) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO tokens(hash, did, exp) VALUES(?,?,?)`, hash, did, exp)
	if err == nil {
		// Keep at most 4 live sessions per device.
		_, err = s.db.ExecContext(ctx, `DELETE FROM tokens WHERE did=? AND hash NOT IN
			(SELECT hash FROM tokens WHERE did=? ORDER BY exp DESC LIMIT 4)`, did, did)
	}
	return err
}

// TokenDevice resolves a session token hash, sliding its expiry forward.
func (s *Store) TokenDevice(ctx context.Context, hash []byte, ttl time.Duration) (did, pid string, err error) {
	var exp int64
	err = s.db.QueryRowContext(ctx, `SELECT t.did, d.pid, t.exp FROM tokens t JOIN devices d ON d.did=t.did WHERE t.hash=?`, hash).
		Scan(&did, &pid, &exp)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", errNotFound
	}
	if err != nil {
		return "", "", err
	}
	now := nowMs()
	if exp < now {
		s.db.ExecContext(ctx, `DELETE FROM tokens WHERE hash=?`, hash)
		return "", "", errNotFound
	}
	if next := now + ttl.Milliseconds(); next-exp > int64(24*time.Hour/time.Millisecond) {
		s.db.ExecContext(ctx, `UPDATE tokens SET exp=? WHERE hash=?`, next, hash)
		s.db.ExecContext(ctx, `UPDATE devices SET seen=? WHERE did=?`, now, did)
	}
	return did, pid, nil
}

func (s *Store) DeleteToken(ctx context.Context, hash []byte) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM tokens WHERE hash=?`, hash)
	return err
}

type Prekey struct {
	ID  uint32 `json:"id"`
	Pub string `json:"pub"`
	Sig string `json:"sig"`
}

func (s *Store) PutPrekeys(ctx context.Context, did string, spk *Prekey, spkPub, spkSig []byte, otks []Prekey, raws [][2][]byte, maxOTK int) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if spk != nil {
		if _, err = tx.ExecContext(ctx, `INSERT INTO spks(did, kid, pub, sig) VALUES(?,?,?,?)
			ON CONFLICT(did) DO UPDATE SET kid=excluded.kid, pub=excluded.pub, sig=excluded.sig`, did, spk.ID, spkPub, spkSig); err != nil {
			return err
		}
	}
	for i, k := range otks {
		if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO otks(did, kid, pub, sig) VALUES(?,?,?,?)`, did, k.ID, raws[i][0], raws[i][1]); err != nil {
			return err
		}
	}
	var n int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM otks WHERE did=?`, did).Scan(&n); err != nil {
		return err
	}
	if n > maxOTK {
		return errTooMany
	}
	return tx.Commit()
}

func (s *Store) PrekeyStatus(ctx context.Context, did string) (spkID int64, otks int, err error) {
	spkID = -1
	err = s.db.QueryRowContext(ctx, `SELECT kid FROM spks WHERE did=?`, did).Scan(&spkID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return 0, 0, err
	}
	err = s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM otks WHERE did=?`, did).Scan(&otks)
	return spkID, otks, err
}

type Bundle struct {
	SPK *Prekey `json:"spk"`
	OTK *Prekey `json:"otk"`
}

// ClaimBundle returns the signed prekey and atomically consumes one one-time prekey.
func (s *Store) ClaimBundle(ctx context.Context, did string) (*Bundle, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var b Bundle
	var kid uint32
	var pub, sig []byte
	err = tx.QueryRowContext(ctx, `SELECT kid, pub, sig FROM spks WHERE did=?`, did).Scan(&kid, &pub, &sig)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound
	}
	if err != nil {
		return nil, err
	}
	b.SPK = &Prekey{ID: kid, Pub: b64(pub), Sig: b64(sig)}
	err = tx.QueryRowContext(ctx, `SELECT kid, pub, sig FROM otks WHERE did=? ORDER BY kid LIMIT 1`, did).Scan(&kid, &pub, &sig)
	if err == nil {
		b.OTK = &Prekey{ID: kid, Pub: b64(pub), Sig: b64(sig)}
		if _, err = tx.ExecContext(ctx, `DELETE FROM otks WHERE did=? AND kid=?`, did, kid); err != nil {
			return nil, err
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	return &b, tx.Commit()
}

func (s *Store) CreateBond(ctx context.Context, bid, pid string, tokenHash []byte, exp int64, maxBonds int) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var n int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM bond_members WHERE pid=?`, pid).Scan(&n); err != nil {
		return err
	}
	if n >= maxBonds {
		return errTooMany
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO bonds(bid, token_hash, token_exp, created) VALUES(?,?,?,?)`, bid, tokenHash, exp, nowMs()); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO bond_members(bid, pid) VALUES(?,?)`, bid, pid); err != nil {
		return err
	}
	return tx.Commit()
}

// JoinBond consumes the single-use join token. Returns the other member.
func (s *Store) JoinBond(ctx context.Context, bid, pid string, tokenHash []byte, maxBonds int) (string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var th []byte
	var exp sql.NullInt64
	err = tx.QueryRowContext(ctx, `SELECT token_hash, token_exp FROM bonds WHERE bid=?`, bid).Scan(&th, &exp)
	if errors.Is(err, sql.ErrNoRows) {
		return "", errNotFound
	}
	if err != nil {
		return "", err
	}
	if th == nil || !exp.Valid || exp.Int64 < nowMs() || !ctEqual(th, tokenHash) {
		return "", errForbidden
	}
	var other string
	if err = tx.QueryRowContext(ctx, `SELECT pid FROM bond_members WHERE bid=?`, bid).Scan(&other); err != nil {
		return "", err
	}
	if other == pid {
		return "", errBadRequest
	}
	var n int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM bond_members WHERE pid=?`, pid).Scan(&n); err != nil {
		return "", err
	}
	if n >= maxBonds {
		return "", errTooMany
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO bond_members(bid, pid) VALUES(?,?)`, bid, pid); err != nil {
		return "", err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE bonds SET token_hash=NULL, token_exp=NULL WHERE bid=?`, bid); err != nil {
		return "", err
	}
	return other, tx.Commit()
}

type BondInfo struct {
	ID      string   `json:"id"`
	Members []string `json:"members"`
	Created int64    `json:"created"`
}

func (s *Store) Bonds(ctx context.Context, pid string) ([]BondInfo, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT b.bid, b.created, group_concat(m2.pid) FROM bond_members m
		JOIN bonds b ON b.bid=m.bid JOIN bond_members m2 ON m2.bid=m.bid WHERE m.pid=? GROUP BY b.bid`, pid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []BondInfo{}
	for rows.Next() {
		var bi BondInfo
		var members string
		if err := rows.Scan(&bi.ID, &bi.Created, &members); err != nil {
			return nil, err
		}
		bi.Members = strings.Split(members, ",")
		out = append(out, bi)
	}
	return out, rows.Err()
}

func (s *Store) LeaveBond(ctx context.Context, bid, pid string) ([]string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, `SELECT pid FROM bond_members WHERE bid=?`, bid)
	if err != nil {
		return nil, err
	}
	var members []string
	member := false
	for rows.Next() {
		var p string
		rows.Scan(&p)
		members = append(members, p)
		member = member || p == pid
	}
	rows.Close()
	if !member {
		return nil, errNotFound
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM bonds WHERE bid=?`, bid); err != nil {
		return nil, err
	}
	return members, tx.Commit()
}

// Related reports whether two persons share at least one bond (or are the same person).
func (s *Store) Related(ctx context.Context, a, b string) (bool, error) {
	if a == b {
		return true, nil
	}
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM bond_members x JOIN bond_members y ON x.bid=y.bid
		WHERE x.pid=? AND y.pid=?`, a, b).Scan(&n)
	return n > 0, err
}

type Message struct {
	ID   int64  `json:"id"`
	From string `json:"from"`
	TS   int64  `json:"ts"`
	Body string `json:"body,omitempty"`
}

func (s *Store) Enqueue(ctx context.Context, to, from string, body []byte, maxQueue int) (int64, int64, error) {
	var n int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM messages WHERE to_did=?`, to).Scan(&n); err != nil {
		return 0, 0, err
	}
	if n >= maxQueue {
		return 0, 0, errTooMany
	}
	ts := nowMs()
	res, err := s.db.ExecContext(ctx, `INSERT INTO messages(to_did, from_did, body, ts) VALUES(?,?,?,?)`, to, from, body, ts)
	if err != nil {
		return 0, 0, err
	}
	id, err := res.LastInsertId()
	return id, ts, err
}

func (s *Store) Pending(ctx context.Context, did string, after int64, limit int, withBody bool) ([]Message, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT seq, from_did, ts, body FROM messages WHERE to_did=? AND seq>? ORDER BY seq LIMIT ?`, did, after, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Message{}
	for rows.Next() {
		var m Message
		var body []byte
		if err := rows.Scan(&m.ID, &m.From, &m.TS, &body); err != nil {
			return nil, err
		}
		if withBody {
			m.Body = b64(body)
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *Store) Ack(ctx context.Context, did string, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	q := `DELETE FROM messages WHERE to_did=? AND seq IN (?` + strings.Repeat(",?", len(ids)-1) + `)`
	args := []any{did}
	for _, id := range ids {
		args = append(args, id)
	}
	_, err := s.db.ExecContext(ctx, q, args...)
	return err
}

func (s *Store) PutVault(ctx context.Context, pid string, lookup, blob []byte) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO vaults(pid, lookup, blob, updated) VALUES(?,?,?,?)
		ON CONFLICT(pid) DO UPDATE SET lookup=excluded.lookup, blob=excluded.blob, updated=excluded.updated`, pid, lookup, blob, nowMs())
	if err != nil && strings.Contains(err.Error(), "UNIQUE") {
		return errConflict
	}
	return err
}

func (s *Store) Vault(ctx context.Context, lookup []byte) ([]byte, error) {
	var blob []byte
	err := s.db.QueryRowContext(ctx, `SELECT blob FROM vaults WHERE lookup=?`, lookup).Scan(&blob)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound
	}
	return blob, err
}

func (s *Store) DeleteVault(ctx context.Context, pid string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM vaults WHERE pid=?`, pid)
	return err
}

// Sweep removes expired data. Message TTL bounds how long ciphertext can sit on the server.
func (s *Store) Sweep(ctx context.Context, msgTTL time.Duration) {
	now := nowMs()
	s.db.ExecContext(ctx, `DELETE FROM tokens WHERE exp<?`, now)
	s.db.ExecContext(ctx, `DELETE FROM messages WHERE ts<?`, now-msgTTL.Milliseconds())
	s.db.ExecContext(ctx, `UPDATE bonds SET token_hash=NULL, token_exp=NULL WHERE token_exp<?`, now)
	// Bonds whose join token expired without a partner are useless.
	s.db.ExecContext(ctx, `DELETE FROM bonds WHERE token_hash IS NULL AND bid IN
		(SELECT bid FROM bond_members GROUP BY bid HAVING COUNT(*)<2)`)
	s.db.ExecContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`)
}

func (s *Store) Stats(ctx context.Context) map[string]int64 {
	out := map[string]int64{}
	for _, t := range []string{"persons", "devices", "bonds", "messages"} {
		var n int64
		s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM `+t).Scan(&n)
		out[t] = n
	}
	return out
}
