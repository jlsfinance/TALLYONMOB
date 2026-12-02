package com.tallysync.app;

import android.graphics.Color;
import androidx.core.view.WindowCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Match Android's navigation controls to the app's selected Material 3 appearance. */
@CapacitorPlugin(name = "NativeAppearance")
public class NativeAppearancePlugin extends Plugin {
    @PluginMethod
    public void setTheme(PluginCall call) {
        final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getActivity().runOnUiThread(() -> {
            try {
                android.view.Window window = getActivity().getWindow();
                window.setNavigationBarColor(Color.parseColor(dark ? "#1E1F20" : "#F0F4F9"));
                WindowCompat.getInsetsController(window, window.getDecorView())
                    .setAppearanceLightNavigationBars(!dark);
                call.resolve();
            } catch (Exception error) {
                call.reject("Could not update navigation appearance", error);
            }
        });
    }
}
