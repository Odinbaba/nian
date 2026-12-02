#!/usr/bin/env bash
# 念念 (Nian) relay — one-shot, idempotent installer for Debian/Ubuntu + systemd.
#
#   sudo ./install.sh --domain nian.example.com [--email you@example.com]
#
# Two layouts are detected automatically:
#   standalone  nginx terminates TLS on :443 itself (fresh server).
#   sni-mux     an existing `nginx stream { ssl_preread … }` multiplexer owns :443. The script adds a
#               single SNI → 127.0.0.1:<tls-port> line to its map and nothing else; every other
#               route, service and port is left untouched.
#
# Safe to re-run (upgrades in place). Every nginx change is validated with `nginx -t` and rolled back
# automatically on failure. Use --uninstall to remove (data kept unless --purge).
set -Eeuo pipefail

DOMAIN="" EMAIL="" MODE="auto" WEBROOT="" UNINSTALL=0 PURGE=0
TLS_PORT=8447 APP_PORT=8448
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HERE/nian-server"
WEB="$HERE/web"
PREFIX=/opt/nian DATA=/var/lib/nian WWW=/var/www/nian
SITE=/etc/nginx/sites-available/nian
UNIT=/etc/systemd/system/nian.service
STAMP="$(date +%Y%m%d-%H%M%S)"

c() { printf '\033[%sm%s\033[0m' "$1" "$2"; }
log() { echo "$(c '38;5;211' '›') $*"; }
ok() { echo "$(c '38;5;114' '✓') $*"; }
die() { echo "$(c '38;5;203' '✗') $*" >&2; exit 1; }

usage() {
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
  cat <<EOF

Options:
  --domain NAME       public hostname (required; its DNS A/AAAA must point here)
  --email ADDR        Let's Encrypt account email (optional)
  --mode MODE         auto | standalone | sni-mux            (default: auto)
  --webroot DIR       existing ACME HTTP-01 webroot to reuse (auto-detected)
  --tls-port N        local TLS port in sni-mux mode         (default: $TLS_PORT)
  --app-port N        local port of the relay process        (default: $APP_PORT)
  --bin FILE          relay binary                           (default: ./nian-server)
  --web DIR           landing page + downloads               (default: ./web)
  --uninstall         remove service, nginx config and SNI route
  --purge             with --uninstall, also delete $DATA
EOF
  exit 0
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --email) EMAIL="$2"; shift 2 ;;
    --mode) MODE="$2"; shift 2 ;;
    --webroot) WEBROOT="$2"; shift 2 ;;
    --tls-port) TLS_PORT="$2"; shift 2 ;;
    --app-port) APP_PORT="$2"; shift 2 ;;
    --bin) BIN="$2"; shift 2 ;;
    --web) WEB="$2"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    --purge) PURGE=1; shift ;;
    -h|--help) usage ;;
    *) die "unknown option: $1" ;;
  esac
done

[[ $EUID -eq 0 ]] || die "run as root (sudo)"
command -v systemctl >/dev/null || die "systemd is required"

# Locate an nginx stream multiplexer that routes by SNI.
STREAM_FILE=""
for f in /etc/nginx/stream.conf /etc/nginx/nginx.conf /etc/nginx/stream.d/*.conf /etc/nginx/conf.d/*.conf; do
  [[ -f "$f" ]] && grep -q 'ssl_preread_server_name' "$f" && { STREAM_FILE="$f"; break; }
done

remove_route() {
  [[ -n "$STREAM_FILE" && -n "$DOMAIN" ]] || return 0
  if grep -qE "^\s*${DOMAIN//./\\.}\s" "$STREAM_FILE"; then
    cp -a "$STREAM_FILE" "$STREAM_FILE.bak-nian-$STAMP"
    sed -i -E "/^\s*${DOMAIN//./\\.}\s+127\.0\.0\.1:[0-9]+;\s*(# nian)?$/d" "$STREAM_FILE"
  fi
}

if [[ $UNINSTALL -eq 1 ]]; then
  log "uninstalling"
  systemctl disable --now nian 2>/dev/null || true
  rm -f "$UNIT" /etc/nginx/sites-enabled/nian
  [[ -f "$SITE" ]] && mv "$SITE" "$SITE.removed-$STAMP"
  remove_route
  systemctl daemon-reload
  if nginx -t 2>/dev/null; then systemctl reload nginx; else die "nginx -t failed after removal; backups: $STREAM_FILE.bak-nian-$STAMP"; fi
  rm -rf "$PREFIX" "$WWW"
  [[ $PURGE -eq 1 ]] && rm -rf "$DATA"
  ok "removed (certificate for $DOMAIN kept; delete with: certbot delete --cert-name $DOMAIN)"
  exit 0
fi

[[ -n "$DOMAIN" ]] || die "--domain is required (see --help)"
[[ "$DOMAIN" =~ ^[a-zA-Z0-9.-]+$ ]] || die "invalid domain"
[[ -x "$BIN" ]] || die "relay binary not found: $BIN"
"$BIN" -version >/dev/null || die "$BIN does not run on this machine (wrong architecture?)"

if [[ "$MODE" == auto ]]; then
  MODE=$([[ -n "$STREAM_FILE" ]] && echo sni-mux || echo standalone)
fi
log "domain $(c 1 "$DOMAIN") · mode $(c 1 "$MODE")"

port_owner() { ss -Hltnp "( sport = :$1 )" 2>/dev/null | sed -n 's/.*users:(("\([^"]*\)".*/\1/p' | head -1; }
for p in "$APP_PORT" $([[ $MODE == sni-mux ]] && echo "$TLS_PORT"); do
  owner="$(port_owner "$p")"
  if [[ -n "$owner" && "$owner" != nian-server && "$owner" != nginx ]]; then die "port $p is used by $owner"; fi
  if [[ "$owner" == nginx && "$p" == "$TLS_PORT" ]] && ! grep -qs "127.0.0.1:$TLS_PORT" "$SITE"; then die "port $p is used by another nginx site"; fi
done

# ---- dependencies (only what is missing)
need=()
command -v nginx >/dev/null || need+=(nginx)
command -v certbot >/dev/null || need+=(certbot)
command -v curl >/dev/null || need+=(curl)
if [[ ${#need[@]} -gt 0 ]]; then
  log "installing ${need[*]}"
  DEBIAN_FRONTEND=noninteractive apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "${need[@]}"
fi
[[ $MODE == sni-mux && -z "$STREAM_FILE" ]] && die "sni-mux requested but no ssl_preread stream config was found"
[[ -d /etc/nginx/sites-enabled ]] || { mkdir -p /etc/nginx/sites-enabled /etc/nginx/sites-available; grep -q 'sites-enabled' /etc/nginx/nginx.conf || sed -i 's|^\(\s*\)include /etc/nginx/conf.d/\*.conf;|&\n\1include /etc/nginx/sites-enabled/*;|' /etc/nginx/nginx.conf; }

# ---- user, files, service
id nian >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin --user-group nian
install -d -m 0755 "$PREFIX"
install -d -m 0700 -o nian -g nian "$DATA"
install -m 0755 "$BIN" "$PREFIX/nian-server.new" && mv -f "$PREFIX/nian-server.new" "$PREFIX/nian-server"
ok "relay $("$PREFIX/nian-server" -version) installed"

cat >"$UNIT" <<EOF
[Unit]
Description=Nian zero-knowledge relay
After=network-online.target
Wants=network-online.target

[Service]
User=nian
Group=nian
ExecStart=$PREFIX/nian-server -addr 127.0.0.1:$APP_PORT -db $DATA/nian.db
Restart=always
RestartSec=2
Environment=GOMEMLIMIT=40MiB
MemoryHigh=48M
MemoryMax=64M
TasksMax=64
LimitNOFILE=8192
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=$DATA
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
ProtectProc=invisible
ProcSubset=pid
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
RemoveIPC=yes
CapabilityBoundingSet=
AmbientCapabilities=
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @mount @debug @cpu-emulation @obsolete @raw-io @reboot @swap
SystemCallErrorNumber=EPERM
IPAddressDeny=any
IPAddressAllow=localhost

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable nian >/dev/null 2>&1
systemctl restart nian
for i in $(seq 1 30); do curl -fsS "http://127.0.0.1:$APP_PORT/v1/health" >/dev/null 2>&1 && break; sleep 0.3; done
curl -fsS "http://127.0.0.1:$APP_PORT/v1/health" >/dev/null || { journalctl -u nian -n 30 --no-pager; die "relay did not start"; }
ok "service nian is running (127.0.0.1:$APP_PORT, MemoryMax=64M, sandboxed)"

if [[ -d "$WEB" ]]; then
  rm -rf "$WWW.new" && mkdir -p "$WWW.new" && cp -a "$WEB/." "$WWW.new/"
  [[ -d "$WWW/download" && ! -d "$WEB/download" ]] && cp -a "$WWW/download" "$WWW.new/"
  chown -R root:root "$WWW.new" && chmod -R a+rX,go-w "$WWW.new"
  rm -rf "$WWW.old" && { [[ -d "$WWW" ]] && mv "$WWW" "$WWW.old" || true; } && mv "$WWW.new" "$WWW" && rm -rf "$WWW.old"
  ok "landing page and downloads published to $WWW"
fi

# ---- certificate
CERT="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
write_site() { # $1 = full|acme
  local listen
  if [[ $MODE == sni-mux ]]; then listen="listen 127.0.0.1:$TLS_PORT ssl http2;"; else listen=$'listen 443 ssl http2;\n    listen [::]:443 ssl http2;'; fi
  local headers='    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header X-Frame-Options DENY always;
    add_header Permissions-Policy "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), browsing-topics=()" always;
    add_header Cross-Origin-Opener-Policy same-origin always;'
  {
    echo "# Managed by nian/deploy/install.sh — re-run the installer instead of editing."
    echo "limit_req_zone \$binary_remote_addr zone=nian_api:2m rate=40r/s;"
    if [[ $MODE == standalone ]]; then
      cat <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;
    location /.well-known/acme-challenge/ { root ${WEBROOT:-/var/www/letsencrypt}; }
    location / { return 301 https://\$host\$request_uri; }
}
EOF
    fi
    [[ "$1" == acme ]] && return 0
    cat <<EOF
server {
    $listen
    server_name $DOMAIN;

    ssl_certificate     /etc/letsencrypt/live/$DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_cache   shared:nian_tls:1m;
    ssl_session_timeout 1d;
    ssl_session_tickets off;

    access_log off;
    error_log  /var/log/nginx/nian-error.log warn;
    server_tokens off;
    client_max_body_size 8m;

$headers
    proxy_hide_header X-Content-Type-Options;
    proxy_hide_header Referrer-Policy;

    location = /v1/ws {
        proxy_pass http://127.0.0.1:$APP_PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
        proxy_buffering off;
    }
    location ^~ /v1/ {
        limit_req zone=nian_api burst=400 nodelay;
        limit_req_status 429;
        proxy_pass http://127.0.0.1:$APP_PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header Connection "";
        proxy_read_timeout 40s;
        proxy_buffering off;
    }
    # nginx drops inherited add_header lines once a location sets its own, so each one repeats the full set.
    location ~ /\.(?!well-known/) { return 404; }
    location /download/ {
        root $WWW;
$headers
        add_header Content-Disposition attachment always;
        add_header Cache-Control "public, max-age=300" always;
        add_header Content-Security-Policy "default-src 'none'; frame-ancestors 'none'; sandbox" always;
    }
    location / {
        root $WWW;
        index index.html;
        try_files \$uri \$uri/ =404;
$headers
        add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; upgrade-insecure-requests; require-trusted-types-for 'script'; trusted-types 'none'" always;
        add_header Cross-Origin-Resource-Policy same-origin always;
        add_header Cache-Control "public, max-age=300" always;
    }
}
EOF
  } >"$SITE"
  ln -sfn "$SITE" /etc/nginx/sites-enabled/nian
}

reload_or_rollback() {
  if nginx -t 2>/tmp/nian-nginx-test.log; then
    systemctl reload nginx
  else
    cat /tmp/nian-nginx-test.log >&2
    rm -f /etc/nginx/sites-enabled/nian
    [[ -f "$SITE.prev-$STAMP" ]] && { mv -f "$SITE.prev-$STAMP" "$SITE"; ln -sfn "$SITE" /etc/nginx/sites-enabled/nian; }
    [[ -n "$STREAM_FILE" && -f "$STREAM_FILE.bak-nian-$STAMP" ]] && cp -a "$STREAM_FILE.bak-nian-$STAMP" "$STREAM_FILE"
    nginx -t >/dev/null 2>&1 && systemctl reload nginx
    die "nginx rejected the configuration — rolled back, nothing else changed"
  fi
}

[[ -f "$SITE" ]] && cp -a "$SITE" "$SITE.prev-$STAMP"

if [[ ! -s "$CERT" ]]; then
  log "requesting a Let's Encrypt certificate for $DOMAIN"
  if [[ -z "$WEBROOT" ]]; then
    WEBROOT="$(grep -hs '^webroot_path' /etc/letsencrypt/renewal/*.conf | head -1 | sed 's/.*= *//; s/,$//')"
  fi
  if [[ $MODE == standalone ]]; then
    WEBROOT="${WEBROOT:-/var/www/letsencrypt}"
    mkdir -p "$WEBROOT"
    owner80="$(port_owner 80)"
    [[ -z "$owner80" || "$owner80" == nginx ]] || die "port 80 is used by $owner80; pass --webroot that it serves"
    write_site acme
    reload_or_rollback
  fi
  [[ -n "$WEBROOT" && -d "$WEBROOT" ]] || die "no ACME webroot found; pass --webroot DIR (a directory served at http://$DOMAIN/.well-known/acme-challenge/)"
  acct=(--register-unsafely-without-email)
  [[ -n "$EMAIL" ]] && acct=(--email "$EMAIL")
  certbot certonly --webroot -w "$WEBROOT" -d "$DOMAIN" --non-interactive --agree-tos "${acct[@]}" \
    --key-type ecdsa --deploy-hook "systemctl reload nginx" --quiet || die "certificate request failed (check DNS for $DOMAIN)"
  ok "certificate issued (auto-renews via certbot.timer)"
else
  ok "certificate already present"
fi

write_site full
if [[ $MODE == sni-mux ]]; then
  if ! grep -qE "^\s*${DOMAIN//./\\.}\s" "$STREAM_FILE"; then
    cp -a "$STREAM_FILE" "$STREAM_FILE.bak-nian-$STAMP"
    sed -i -E "0,/^(\s*)default(\s+)/s//\1$DOMAIN 127.0.0.1:$TLS_PORT; # nian\n&/" "$STREAM_FILE"
    grep -q "$DOMAIN 127.0.0.1:$TLS_PORT" "$STREAM_FILE" || { cp -a "$STREAM_FILE.bak-nian-$STAMP" "$STREAM_FILE"; die "could not find the 'default' entry in the SNI map of $STREAM_FILE"; }
    ok "SNI route $DOMAIN → 127.0.0.1:$TLS_PORT added to $STREAM_FILE (backup: .bak-nian-$STAMP)"
  fi
elif command -v ufw >/dev/null && ufw status | grep -q 'Status: active'; then
  ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null
fi
reload_or_rollback
rm -f "$SITE.prev-$STAMP"

health=""
for i in $(seq 1 20); do # nginx reloads gracefully; give the new workers a moment
  health="$(curl -fsS --max-time 5 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/v1/health" 2>/dev/null || true)"
  [[ "$health" == *'"service":"nian"'* ]] && break
  sleep 0.5
done
[[ "$health" == *'"service":"nian"'* ]] || die "end-to-end health check failed: $health"
ok "https://$DOMAIN is live — $health"
echo
echo "  Clients:   set the server to $(c 1 "https://$DOMAIN")"
echo "  Logs:      journalctl -u nian -f"
echo "  Data:      $DATA (SQLite, ciphertext only)"
echo "  Upgrade:   re-run this script with a new binary"
