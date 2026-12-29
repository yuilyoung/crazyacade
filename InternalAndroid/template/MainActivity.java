package test.poppop.arena.internal;

import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.getcapacitor.WebViewListener;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public final class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (bridge == null || view != bridge.getWebView()) return false;
                // Chromium requires removing the dead view. Let Capacitor dispose it exactly once.
                if (view.getParent() instanceof ViewGroup parent) parent.removeView(view);
                bridge.onDestroy();
                bridge.onDetachedFromWindow();
                bridge = null;
                if (!isFinishing() && !isDestroyed()) showRetry();
                return true;
            }
        });
        // Use Android's back dispatcher. No account, billing or custom JS interface.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge == null) {
                    finish();
                    return;
                }
                bridge.getWebView().evaluateJavascript("""
                    (() => {
                      if (location.origin !== 'https://localhost') return false;
                      const d = document.querySelector('dialog[open]');
                      if (!d) return false;
                      if (d.id === 'settings-dialog') {
                        window.dispatchEvent(new KeyboardEvent('keydown', {code:'Escape', key:'Escape'}));
                      } else if (d.requestClose) d.requestClose();
                      else d.close();
                      return true;
                    })()
                    """, handled -> {
                    if (!"true".equals(handled)) moveTaskToBack(true);
                });
            }
        });
    }

    // Never restart in a loop when the emulator's WebView cannot render.
    private void showRetry() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER);
        column.setBackgroundColor(0xFF143451);
        int pad = Math.round(24 * getResources().getDisplayMetrics().density);
        column.setPadding(pad, pad, pad, pad);
        TextView message = new TextView(this);
        message.setText("게임 화면이 종료됐어요.\n다시 열어 경기에 복귀해 보세요.");
        message.setTextSize(19);
        message.setTextColor(0xFFFFFFFF);
        message.setGravity(Gravity.CENTER);
        message.setPadding(0, 0, 0, pad);
        column.addView(message);
        Button retry = new Button(this);
        retry.setText("게임 다시 열기");
        retry.setOnClickListener(v -> {
            v.setEnabled(false);
            recreate();
        });
        column.addView(retry);
        setContentView(column);
    }
}
