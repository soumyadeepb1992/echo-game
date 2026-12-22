package com.soumyadeepb1992.echo;

import android.app.Activity;
import android.content.Context;
import android.media.AudioManager;
import android.os.Build;
import android.os.PowerManager;
import android.view.Display;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Reports what the display and system allow (refresh-rate modes, power saving), so the diagnostics
 * overlay and later the settings screen can explain why the game runs at 60 or 120 Hz, and the
 * phone's sound mode, so the game can respect Mute (spec 8).
 */
@CapacitorPlugin(name = "DisplayInfo")
public class DisplayInfoPlugin extends Plugin {

    @PluginMethod
    @SuppressWarnings("deprecation") // getDefaultDisplay() is only used below Android 11.
    public void get(PluginCall call) {
        Activity activity = getActivity();
        JSObject result = new JSObject();
        result.put("model", Build.MANUFACTURER + " " + Build.MODEL);
        result.put("androidVersion", Build.VERSION.RELEASE);
        result.put("sdkInt", Build.VERSION.SDK_INT);

        Display display = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
            ? activity.getDisplay()
            : activity.getWindowManager().getDefaultDisplay();
        if (display != null) {
            Display.Mode current = display.getMode();
            result.put("currentModeId", current.getModeId());
            result.put("currentRefreshRate", display.getRefreshRate());
            JSArray modes = new JSArray();
            for (Display.Mode mode : display.getSupportedModes()) {
                JSObject m = new JSObject();
                m.put("id", mode.getModeId());
                m.put("width", mode.getPhysicalWidth());
                m.put("height", mode.getPhysicalHeight());
                m.put("refreshRate", mode.getRefreshRate());
                modes.put(m);
            }
            result.put("modes", modes);
        }

        result.put("preferredModeId", activity.getWindow().getAttributes().preferredDisplayModeId);
        PowerManager power = (PowerManager) activity.getSystemService(Context.POWER_SERVICE);
        result.put("powerSaveMode", power != null && power.isPowerSaveMode());
        call.resolve(result);
    }

    /** "normal", "vibrate" or "silent" (Samsung's Sound / Vibrate / Mute). */
    @PluginMethod
    public void soundMode(PluginCall call) {
        AudioManager audio = (AudioManager) getActivity().getSystemService(Context.AUDIO_SERVICE);
        String mode = "normal";
        if (audio != null) {
            int ringer = audio.getRingerMode();
            if (ringer == AudioManager.RINGER_MODE_SILENT) mode = "silent";
            else if (ringer == AudioManager.RINGER_MODE_VIBRATE) mode = "vibrate";
        }
        JSObject result = new JSObject();
        result.put("mode", mode);
        call.resolve(result);
    }
}
