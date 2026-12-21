package in.autoed.classroom;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.NotificationManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Rect;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.Executor;

/**
 * ExamLock: the native half of the secure exam.
 *
 * What it does while locked: screen pinning / lock-task mode (silent and strict when the app is the device owner of a
 * school tablet, a confirm-prompt pin on a child's phone), FLAG_SECURE (no screenshots, no recents thumbnail),
 * keep-screen-on, immersive mode with system-gesture exclusion, Do-Not-Disturb when the user has granted that access,
 * a swallowed back button, and an event log (focus lost, backgrounded, unpinned, obscured touches, screenshots).
 * It leaves only with the staff exit code (checked here, against a salted SHA-256) or after the paper was handed in.
 *
 * Honest limits: this raises the cost of cheating, it does not make it impossible. On a phone that is not device-owner
 * the pin can be undone by the system gesture (the app sees and reports it). A rooted device can defeat everything here.
 */
@CapacitorPlugin(name = "ExamLock")
public class ExamLockPlugin extends Plugin {
    private static ExamLockPlugin instance;
    private static final int MAX_EVENTS = 300;

    private final Object lock = new Object();
    private final List<JSObject> events = new ArrayList<>();
    private final Handler main = new Handler(Looper.getMainLooper());

    private boolean locked = false;
    private boolean pinRequested = false;
    private String exitSalt = null;
    private String exitHash = null;
    private int failedAttempts = 0;
    private long lockedUntil = 0;

    private int focusLostCount = 0;
    private int backgroundCount = 0;
    private int overlayTouches = 0;
    private int screenshotCount = 0;
    private boolean othersRan = false;
    private long backgroundedAt = 0;
    private boolean hadFocus = true;

    private int previousInterruptionFilter = -1;
    private OnBackPressedCallback backCallback = null;
    private Object screenCaptureCallback = null;

    @Override
    public void load() {
        instance = this;
    }

    // ───────────────────────── static hooks called from MainActivity ─────────────────────────
    static void dispatchWindowFocus(boolean hasFocus) {
        if (instance != null) instance.onWindowFocus(hasFocus);
    }

    static void dispatchObscuredTouch() {
        if (instance != null) instance.onObscuredTouch();
    }

    static boolean isLocked() {
        return instance != null && instance.locked;
    }

    // ───────────────────────── JS API ─────────────────────────
    /** enter({ exitSalt?, exitHash?, keepAwake? }) → status */
    @PluginMethod
    public void enter(final PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) { call.reject("no_activity"); return; }
        exitSalt = call.getString("exitSalt");
        exitHash = call.getString("exitHash");
        final boolean keepAwake = call.getBoolean("keepAwake", true);
        activity.runOnUiThread(() -> {
            try {
                resetCounters();
                locked = true;
                applyWindowLock(activity, keepAwake);
                applyBackBlock(activity);
                applyDnd(activity);
                pinRequested = startPin(activity);
                registerScreenCapture(activity);
                record("locked", null);
            } catch (Exception e) {
                record("lock_error", JSObjectOf("message", String.valueOf(e.getMessage())));
            }
            // lock-task state settles a moment after startLockTask(); report after it has
            main.postDelayed(() -> call.resolve(buildStatus()), 600);
        });
    }

    /** exit({ code?, submitted? }) → { ok, reason?, attemptsLeft?, retryInMs? } */
    @PluginMethod
    public void exit(final PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) { call.reject("no_activity"); return; }
        final boolean submitted = call.getBoolean("submitted", false);
        final String code = call.getString("code");
        JSObject res = new JSObject();
        long now = System.currentTimeMillis();
        if (!locked) {
            res.put("ok", true);
            call.resolve(res);
            return;
        }
        if (!submitted) {
            if (now < lockedUntil) {
                res.put("ok", false); res.put("reason", "too_many_attempts"); res.put("retryInMs", lockedUntil - now);
                call.resolve(res);
                return;
            }
            if (exitHash == null || exitHash.isEmpty()) {
                res.put("ok", false); res.put("reason", "no_exit_code_set");
                call.resolve(res);
                return;
            }
            if (code == null || !codeMatches(code)) {
                failedAttempts++;
                if (failedAttempts >= 5) { lockedUntil = now + 60_000; failedAttempts = 0; }
                record("exit_refused", null);
                res.put("ok", false); res.put("reason", "wrong_code"); res.put("attemptsLeft", Math.max(0, 5 - failedAttempts));
                call.resolve(res);
                return;
            }
        }
        activity.runOnUiThread(() -> {
            releaseLock(activity);
            record("unlocked", JSObjectOf("by", submitted ? "submitted" : "staff_code"));
            JSObject ok = new JSObject();
            ok.put("ok", true);
            call.resolve(ok);
        });
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(buildStatus());
    }

    /** events({ clear? }) → { events: [...] }  (the buffer survives a JS reload, so a crash loses nothing) */
    @PluginMethod
    public void events(PluginCall call) {
        JSArray arr = new JSArray();
        synchronized (lock) {
            for (JSObject e : events) arr.put(e);
            if (call.getBoolean("clear", false)) events.clear();
        }
        JSObject res = new JSObject();
        res.put("events", arr);
        call.resolve(res);
    }

    /** Opens the system screen where the user grants Do-Not-Disturb access (cannot be granted from inside the app). */
    @PluginMethod
    public void requestDndAccess(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("cannot_open_settings");
        }
    }

    // ───────────────────────── lifecycle ─────────────────────────
    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (!locked) return;
        backgroundCount++;
        backgroundedAt = System.currentTimeMillis();
        record("background", null);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (!locked) return;
        if (backgroundedAt > 0) {
            long away = System.currentTimeMillis() - backgroundedAt;
            backgroundedAt = 0;
            othersRan = true;
            record("foreground", JSObjectOf("durationMs", away));
        }
        // the pin was undone (system gesture, MDM, user) while we were away
        if (pinRequested && lockTaskState() == ActivityManager.LOCK_TASK_MODE_NONE) {
            record("unpinned", null);
            Activity a = getActivity();
            if (a != null) pinRequested = startPin(a); // ask again; a school tablet re-pins silently
        }
    }

    private void onWindowFocus(boolean hasFocus) {
        if (!locked) return;
        if (hasFocus == hadFocus) return;
        hadFocus = hasFocus;
        if (!hasFocus) { focusLostCount++; record("focus_lost", null); }
        else record("focus_gained", null);
    }

    private void onObscuredTouch() {
        if (!locked) return;
        overlayTouches++;
        if (overlayTouches <= 20 || overlayTouches % 10 == 0) record("overlay_touch", JSObjectOf("count", overlayTouches));
    }

    // ───────────────────────── locking steps ─────────────────────────
    private void applyWindowLock(Activity activity, boolean keepAwake) {
        Window w = activity.getWindow();
        int flags = WindowManager.LayoutParams.FLAG_SECURE;
        if (keepAwake) flags |= WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        w.addFlags(flags);
        if (Build.VERSION.SDK_INT >= 33) {
            try { activity.setRecentsScreenshotEnabled(false); } catch (Exception ignored) { }
        }
        View decor = w.getDecorView();
        WindowCompat.setDecorFitsSystemWindows(w, false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, decor);
        if (c != null) {
            c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            c.hide(WindowInsetsCompat.Type.systemBars());
        }
        // Ask the system not to use edge swipes as gestures where it lets apps (limited to 200 dp per edge by Android).
        if (Build.VERSION.SDK_INT >= 29) {
            decor.post(() -> {
                DisplayMetrics dm = activity.getResources().getDisplayMetrics();
                int h = decor.getHeight();
                int max = (int) (200 * dm.density);
                int top = Math.max(0, (h - max) / 2);
                List<Rect> rects = new ArrayList<>();
                rects.add(new Rect(0, top, (int) (24 * dm.density), top + Math.min(max, h)));
                rects.add(new Rect(decor.getWidth() - (int) (24 * dm.density), top, decor.getWidth(), top + Math.min(max, h)));
                decor.setSystemGestureExclusionRects(rects);
            });
        }
        // taps that arrive through another app's overlay are dropped (and counted in MainActivity)
        try { getBridge().getWebView().setFilterTouchesWhenObscured(true); } catch (Exception ignored) { }
    }

    private void applyBackBlock(Activity activity) {
        if (backCallback != null) return;
        backCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() { /* swallowed: the exam screen is not left with Back */ }
        };
        if (activity instanceof androidx.activity.ComponentActivity) {
            ((androidx.activity.ComponentActivity) activity).getOnBackPressedDispatcher().addCallback(backCallback);
        }
    }

    private void applyDnd(Activity activity) {
        try {
            NotificationManager nm = (NotificationManager) activity.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && nm.isNotificationPolicyAccessGranted()) {
                previousInterruptionFilter = nm.getCurrentInterruptionFilter();
                nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_NONE);
            }
        } catch (Exception ignored) { }
    }

    /** Returns true if a pin was requested. Device owner: silent lock-task with every system feature off. */
    private boolean startPin(Activity activity) {
        try {
            DevicePolicyManager dpm = (DevicePolicyManager) activity.getSystemService(Context.DEVICE_POLICY_SERVICE);
            String pkg = activity.getPackageName();
            if (dpm != null && dpm.isDeviceOwnerApp(pkg)) {
                ComponentName admin = new ComponentName(activity, ExamDeviceAdminReceiver.class);
                dpm.setLockTaskPackages(admin, new String[]{pkg});
                if (Build.VERSION.SDK_INT >= 28) dpm.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_NONE);
            }
            if (lockTaskState() == ActivityManager.LOCK_TASK_MODE_NONE) activity.startLockTask();
            return true;
        } catch (Exception e) {
            record("pin_error", JSObjectOf("message", String.valueOf(e.getMessage())));
            return false;
        }
    }

    private void registerScreenCapture(Activity activity) {
        if (Build.VERSION.SDK_INT < 34 || screenCaptureCallback != null) return;
        try {
            Activity.ScreenCaptureCallback cb = () -> { screenshotCount++; record("screenshot", null); };
            Executor ex = getContext().getMainExecutor();
            activity.registerScreenCaptureCallback(ex, cb);
            screenCaptureCallback = cb;
        } catch (Exception ignored) { }
    }

    private void releaseLock(Activity activity) {
        locked = false;
        pinRequested = false;
        try { activity.stopLockTask(); } catch (Exception ignored) { }
        Window w = activity.getWindow();
        w.clearFlags(WindowManager.LayoutParams.FLAG_SECURE | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 33) {
            try { activity.setRecentsScreenshotEnabled(true); } catch (Exception ignored) { }
        }
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
        if (c != null) c.show(WindowInsetsCompat.Type.systemBars());
        if (Build.VERSION.SDK_INT >= 29) w.getDecorView().setSystemGestureExclusionRects(Collections.<Rect>emptyList());
        try { getBridge().getWebView().setFilterTouchesWhenObscured(false); } catch (Exception ignored) { }
        if (backCallback != null) { backCallback.remove(); backCallback = null; }
        if (screenCaptureCallback != null && Build.VERSION.SDK_INT >= 34) {
            try { activity.unregisterScreenCaptureCallback((Activity.ScreenCaptureCallback) screenCaptureCallback); } catch (Exception ignored) { }
            screenCaptureCallback = null;
        }
        if (previousInterruptionFilter != -1) {
            try {
                NotificationManager nm = (NotificationManager) activity.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && nm.isNotificationPolicyAccessGranted()) nm.setInterruptionFilter(previousInterruptionFilter);
            } catch (Exception ignored) { }
            previousInterruptionFilter = -1;
        }
    }

    // ───────────────────────── helpers ─────────────────────────
    private int lockTaskState() {
        try {
            ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            return am == null ? ActivityManager.LOCK_TASK_MODE_NONE : am.getLockTaskModeState();
        } catch (Exception e) {
            return ActivityManager.LOCK_TASK_MODE_NONE;
        }
    }

    private JSObject buildStatus() {
        JSObject s = new JSObject();
        Activity activity = getActivity();
        int state = lockTaskState();
        boolean owner = false;
        boolean permitted = false;
        boolean secureFlag = false;
        String dnd = "unsupported";
        try {
            DevicePolicyManager dpm = (DevicePolicyManager) getContext().getSystemService(Context.DEVICE_POLICY_SERVICE);
            if (dpm != null) {
                owner = dpm.isDeviceOwnerApp(getContext().getPackageName());
                permitted = dpm.isLockTaskPermitted(getContext().getPackageName());
            }
            if (activity != null) secureFlag = (activity.getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0;
            NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                if (!nm.isNotificationPolicyAccessGranted()) dnd = "needs_permission";
                else dnd = nm.getCurrentInterruptionFilter() == NotificationManager.INTERRUPTION_FILTER_NONE ? "on" : "off";
            }
        } catch (Exception ignored) { }
        s.put("native", true);
        s.put("locked", locked);
        s.put("pinMode", state == ActivityManager.LOCK_TASK_MODE_LOCKED ? "locked" : state == ActivityManager.LOCK_TASK_MODE_PINNED ? "pinned" : "none");
        s.put("pinned", state != ActivityManager.LOCK_TASK_MODE_NONE);
        s.put("deviceOwner", owner);
        s.put("lockTaskPermitted", permitted);
        s.put("flagSecure", secureFlag);
        s.put("dnd", dnd);
        s.put("overlayTouches", overlayTouches);
        s.put("focusLost", focusLostCount);
        s.put("backgrounded", backgroundCount);
        s.put("screenshots", screenshotCount);
        s.put("othersRan", othersRan || backgroundCount > 0 || focusLostCount > 0);
        s.put("sdk", Build.VERSION.SDK_INT);
        return s;
    }

    private boolean codeMatches(String code) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(((exitSalt == null ? "" : exitSalt) + code).getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return MessageDigest.isEqual(sb.toString().getBytes(StandardCharsets.UTF_8), exitHash.toLowerCase().getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            return false;
        }
    }

    private void resetCounters() {
        focusLostCount = 0; backgroundCount = 0; overlayTouches = 0; screenshotCount = 0;
        othersRan = false; backgroundedAt = 0; hadFocus = true; failedAttempts = 0;
    }

    private void record(String type, JSObject extra) {
        JSObject e = extra == null ? new JSObject() : extra;
        e.put("type", type);
        e.put("at", System.currentTimeMillis());
        synchronized (lock) {
            events.add(e);
            if (events.size() > MAX_EVENTS) events.remove(0);
        }
        try { notifyListeners("lockEvent", e); } catch (Exception ignored) { }
    }

    private static JSObject JSObjectOf(String key, Object value) {
        JSObject o = new JSObject();
        try { o.put(key, value); } catch (Exception ignored) { }
        return o;
    }
}
