package in.autoed.classroom;

import android.os.Bundle;
import android.view.MotionEvent;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ExamLockPlugin.class); // must come before super.onCreate
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        ExamLockPlugin.dispatchWindowFocus(hasFocus);
    }

    /** Counts touches that reached us through another app's overlay (a classic way to read the exam). */
    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        if (ExamLockPlugin.isLocked() && ev.getActionMasked() == MotionEvent.ACTION_DOWN
                && (ev.getFlags() & MotionEvent.FLAG_WINDOW_IS_OBSCURED) != 0) {
            ExamLockPlugin.dispatchObscuredTouch();
        }
        return super.dispatchTouchEvent(ev);
    }
}
