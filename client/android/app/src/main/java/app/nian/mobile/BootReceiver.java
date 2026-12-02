package app.nian.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if ((Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) && WatchService.configured(ctx)) {
            try {
                ContextCompat.startForegroundService(ctx, new Intent(ctx, WatchService.class));
            } catch (Exception ignored) {
                // Some OEM builds restrict background starts; the app restarts the service when opened.
            }
        }
    }
}
