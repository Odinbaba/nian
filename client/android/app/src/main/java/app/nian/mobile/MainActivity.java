package app.nian.mobile;

import android.os.Bundle;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** Read by WatchService so it stays silent while the app itself is on screen. */
    public static volatile boolean foreground = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NianNativePlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        foreground = true;
        NotificationManagerCompat.from(this).cancel(WatchService.PUSH_ID);
        WatchService.resetCount(this);
    }

    @Override
    public void onPause() {
        foreground = false;
        super.onPause();
    }
}
