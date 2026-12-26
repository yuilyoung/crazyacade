package test.poppop.arena.internal;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public final class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView view = getBridge().getWebView();
        // Use Android's back dispatcher. No account, billing or custom JS interface.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                view.evaluateJavascript("""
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
}
