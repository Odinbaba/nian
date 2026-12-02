package app.nian.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import org.json.JSONObject;

/**
 * Keeps one lightweight WebSocket to the relay while the app is in the background, so a partner's
 * "一念" arrives instantly without Google push. It subscribes to the `lite` stream, which carries
 * only envelope ids: no ciphertext reaches this service and the notification never reveals content.
 * The app decrypts and shows the details once it is opened.
 */
public class WatchService extends Service {
    static final int FG_ID = 7001;
    static final int PUSH_ID = 7002;
    private static final String PREFS = "nian_watch";
    private static final String CH_FG = "nian-watch";
    private static final String CH_PUSH = "nian-push";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private OkHttpClient client;
    private WebSocket ws;
    private long backoff = 2000;
    private boolean stopped = false;
    private ConnectivityManager.NetworkCallback netCb;

    static void configure(Context ctx, String server, String token) {
        SharedPreferences.Editor e = ctx.getSharedPreferences(PREFS, MODE_PRIVATE).edit();
        if (server == null) e.remove("server").remove("token");
        else e.putString("server", server).putString("token", token);
        e.apply();
    }

    static boolean configured(Context ctx) {
        return ctx.getSharedPreferences(PREFS, MODE_PRIVATE).getString("token", null) != null;
    }

    static void resetCount(Context ctx) {
        ctx.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putInt("count", 0).apply();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel fg = new NotificationChannel(CH_FG, "后台守候", NotificationManager.IMPORTANCE_MIN);
        fg.setShowBadge(false);
        fg.setDescription("保持与念念服务器的加密连接");
        nm.createNotificationChannel(fg);
        NotificationChannel push = new NotificationChannel(CH_PUSH, "TA 的念", NotificationManager.IMPORTANCE_HIGH);
        push.setDescription("TA 念你的时候提醒你");
        push.enableVibration(true);
        push.enableLights(true);
        push.setLightColor(0xFFFF5D7A);
        nm.createNotificationChannel(push);
        client = new OkHttpClient.Builder()
                .pingInterval(30, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .retryOnConnectionFailure(true)
                .build();
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        if (cm != null) {
            netCb = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    handler.post(() -> {
                        backoff = 2000;
                        if (ws == null) connect();
                    });
                }
            };
            cm.registerDefaultNetworkCallback(netCb);
        }
    }

    private PendingIntent openApp() {
        Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = new NotificationCompat.Builder(this, CH_FG)
                .setSmallIcon(R.drawable.ic_stat_nian)
                .setContentTitle("念念守候中")
                .setContentText("端到端加密连接 · TA 的念会第一时间到达")
                .setOngoing(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setContentIntent(openApp())
                .build();
        int type = Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING : 0;
        ServiceCompat.startForeground(this, FG_ID, n, type);
        if (!configured(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        stopped = false;
        if (ws == null) connect();
        return START_STICKY;
    }

    private void connect() {
        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        String server = p.getString("server", null);
        String token = p.getString("token", null);
        if (server == null || token == null || stopped) return;
        Request req = new Request.Builder()
                .url(server.replaceFirst("^http", "ws") + "/v1/ws?lite=1")
                .header("Authorization", "Bearer " + token)
                .header("Sec-WebSocket-Protocol", "nian.v1")
                .build();
        ws = client.newWebSocket(req, new WebSocketListener() {
            @Override
            public void onOpen(WebSocket w, Response r) {
                backoff = 2000;
            }

            @Override
            public void onMessage(WebSocket w, String text) {
                try {
                    JSONObject o = new JSONObject(text);
                    if (!"msg".equals(o.optString("t"))) return;
                    long id = o.getJSONObject("m").getLong("id");
                    handler.post(() -> onEnvelope(id));
                } catch (Exception ignored) {
                    // malformed frame
                }
            }

            @Override
            public void onFailure(WebSocket w, Throwable t, Response r) {
                int code = r != null ? r.code() : 0;
                handler.post(() -> retry(code));
            }

            @Override
            public void onClosed(WebSocket w, int code, String reason) {
                handler.post(() -> retry(0));
            }
        });
    }

    private void retry(int httpCode) {
        ws = null;
        if (stopped) return;
        if (httpCode == 401) {
            // Session expired; the app refreshes it the next time it runs.
            stopSelf();
            return;
        }
        handler.postDelayed(() -> {
            if (ws == null) connect();
        }, backoff);
        backoff = Math.min(backoff * 2, 5 * 60_000);
    }

    private void onEnvelope(long id) {
        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (id <= p.getLong("last", 0)) return;
        int count = p.getInt("count", 0) + 1;
        p.edit().putLong("last", id).putInt("count", count).apply();
        if (MainActivity.foreground) return;
        Notification n = new NotificationCompat.Builder(this, CH_PUSH)
                .setSmallIcon(R.drawable.ic_stat_nian)
                .setColor(0xFFFF5D7A)
                .setContentTitle("念念")
                .setContentText(count > 1 ? "收到 " + count + " 条新的念 💗" : "TA 念了你一下 💗")
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .setContentIntent(openApp())
                .build();
        try {
            NotificationManagerCompat.from(this).notify(PUSH_ID, n);
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS not granted
        }
    }

    @Override
    public void onDestroy() {
        stopped = true;
        handler.removeCallbacksAndMessages(null);
        if (ws != null) ws.close(1000, "bye");
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        if (cm != null && netCb != null) cm.unregisterNetworkCallback(netCb);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
