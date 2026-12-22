package com.soumyadeepb1992.echo;

import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        requestHighestRefreshRate();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Some devices reset the preferred mode when the app returns from the background.
        requestHighestRefreshRate();
    }

    /**
     * Asks for the display mode with the highest refresh rate at the current resolution (120 Hz on the
     * Galaxy S25 Ultra). Without this, some devices keep WebView apps at 60 Hz. The game can still cap
     * itself at 60 fps from its settings.
     */
    @SuppressWarnings("deprecation") // getDefaultDisplay() is only used below Android 11.
    private void requestHighestRefreshRate() {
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
        if (params.preferredDisplayModeId != best.getModeId()) {
            params.preferredDisplayModeId = best.getModeId();
            getWindow().setAttributes(params);
        }
    }
}
