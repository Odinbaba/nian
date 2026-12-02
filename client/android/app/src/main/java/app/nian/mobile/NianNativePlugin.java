package app.nian.mobile;

import android.content.Context;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.WindowManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NianNative")
public class NianNativePlugin extends Plugin {

    @PluginMethod
    public void getKey(PluginCall call) {
        try {
            JSObject r = new JSObject();
            r.put("key", Vault.dataKey(getContext()));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("keystore unavailable", e);
        }
    }

    @PluginMethod
    public void startWatch(PluginCall call) {
        String server = call.getString("server");
        String token = call.getString("token");
        if (server == null || token == null || !server.startsWith("https://")) {
            call.reject("bad config");
            return;
        }
        WatchService.configure(getContext(), server, token);
        ContextCompat.startForegroundService(getContext(), new Intent(getContext(), WatchService.class));
        call.resolve();
    }

    @PluginMethod
    public void stopWatch(PluginCall call) {
        WatchService.configure(getContext(), null, null);
        getContext().stopService(new Intent(getContext(), WatchService.class));
        call.resolve();
    }

    @PluginMethod
    public void setSecure(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            getContext().getSharedPreferences("nian_ui", Context.MODE_PRIVATE).edit().putBoolean("secure", on).apply();
            call.resolve();
        });
    }

    @Override
    public void load() {
        if (getContext().getSharedPreferences("nian_ui", Context.MODE_PRIVATE).getBoolean("secure", false))
            getActivity().runOnUiThread(() -> getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE));
    }

    @PluginMethod
    public void batteryOptimized(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        JSObject r = new JSObject();
        r.put("optimized", pm != null && !pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        call.resolve(r);
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void deviceName(PluginCall call) {
        JSObject r = new JSObject();
        String m = Build.MODEL == null ? "Android" : Build.MODEL;
        String b = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
        r.put("name", m.toLowerCase().startsWith(b.toLowerCase()) ? m : (b + " " + m).trim());
        call.resolve(r);
    }

    @PluginMethod
    public void openHttps(PluginCall call) {
        String url = call.getString("url", "");
        Uri uri = Uri.parse(url);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null) {
            call.reject("invalid browser URL");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                call.resolve();
            } catch (ActivityNotFoundException e) {
                call.reject("no browser");
            }
        });
    }
}
