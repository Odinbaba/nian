// Command nian-server is the zero-knowledge relay behind 念念 (Nian).
//
// It stores public key material, signed device rosters, opaque bond memberships
// and end-to-end encrypted envelopes. It never sees message content, reminder
// times, names or the pairing secret.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func main() {
	cfg := Config{
		TokenTTL: 60 * 24 * time.Hour, MsgTTL: 21 * 24 * time.Hour,
		MaxQueue: 5000, MaxOTK: 200, MaxBonds: 8, MaxBody: 6 << 20, MaxEnvLen: 400 << 10,
	}
	flag.StringVar(&cfg.Addr, "addr", env("NIAN_ADDR", "127.0.0.1:8448"), "listen address")
	flag.StringVar(&cfg.DB, "db", env("NIAN_DB", "nian.db"), "SQLite database path")
	origins := flag.String("origins", env("NIAN_ORIGINS", "*"), "comma separated WebSocket origin patterns")
	showVersion := flag.Bool("version", false, "print version")
	flag.Parse()
	if *showVersion {
		fmt.Println(version)
		return
	}
	cfg.Origins = strings.Split(*origins, ",")

	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
	st, err := OpenStore(cfg.DB)
	if err != nil {
		log.Error("open store", "err", err)
		os.Exit(1)
	}
	defer st.Close()

	srv := NewServer(cfg, st, log)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		t := time.NewTicker(time.Hour)
		defer t.Stop()
		for {
			st.Sweep(ctx, cfg.MsgTTL)
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			}
		}
	}()
	go func() {
		t := time.NewTicker(time.Minute)
		defer t.Stop()
		for range t.C {
			now := time.Now()
			srv.challenges.Range(func(k, v any) bool {
				if now.After(v.(time.Time)) {
					srv.challenges.Delete(k)
				}
				return true
			})
		}
	}()

	hs := &http.Server{
		Addr:              cfg.Addr,
		Handler:           srv.Routes(),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}
	go func() {
		<-ctx.Done()
		sctx, c := context.WithTimeout(context.Background(), 5*time.Second)
		defer c()
		hs.Shutdown(sctx)
	}()
	log.Info("nian relay listening", "addr", cfg.Addr, "version", version)
	if err := hs.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Error("listen", "err", err)
		os.Exit(1)
	}
}
