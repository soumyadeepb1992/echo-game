package com.soumyadeepb1992.echo;

import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // App-local plugins must be registered before super.onCreate().
        registerPlugin(DisplayInfoPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        requestHighRefreshRate();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Some devices reset the preferred mode when the app returns from the background.
        requestHighRefreshRate();
    }

    /**
     * Asks for the highest refresh rate (120 Hz on the Galaxy S25 Ultra). WebView apps are often left at
     * 60 Hz otherwise. Three signals, because devices honour different ones:
     *  1. the window's preferred display mode (highest-refresh mode at the current resolution),
     *  2. the window's preferred refresh rate,
     *  3. on Android 15+, a "high" frame-rate vote on the WebView itself (adaptive refresh rate).
     * The game can still cap itself at 60 fps from its settings. The system may still limit the rate,
     * e.g. in power-saving mode or with Motion smoothness set to Standard.
     */
    @SuppressWarnings("deprecation") // getDefaultDisplay() is only used below Android 11.
    private void requestHighRefreshRate() {
        Display display = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
            ? getDisplay()
            : getWindowManager().getDefaultDisplay();
        if (display == null) return;

        Display.Mode current = display.getMode();
        Display.Mode best = current;
        for (Display.Mode mode : display.getSupportedModes()) {
            boolean sameSize = mode.getPhysicalWidth() == current.getPhysicalWidth()
                && mode.getPhysicalHeight() == current.getPhysicalHeight();
            if (sameSize && mode.getRefreshRate() > best.getRefreshRate()) {
                best = mode;
            }
        }

        WindowManager.LayoutParams params = getWindow().getAttributes();
        if (params.preferredDisplayModeId != best.getModeId()
            || params.preferredRefreshRate != best.getRefreshRate()) {
            params.preferredDisplayModeId = best.getModeId();
            params.preferredRefreshRate = best.getRefreshRate();
            getWindow().setAttributes(params);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && getBridge() != null) {
            View webView = getBridge().getWebView();
            if (webView != null) {
                webView.setRequestedFrameRate(View.REQUESTED_FRAME_RATE_CATEGORY_HIGH);
            }
        }
    }
}
