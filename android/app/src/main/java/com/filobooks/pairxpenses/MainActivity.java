package com.filobooks.pairxpenses;

import android.net.Uri;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String SITE = "https://pairxpensesapp.azurewebsites.net";
    private static final ExecutorService SESSION_WORKER = Executors.newSingleThreadExecutor();

    @Override
    protected void load() {
        WebView view = findViewById(com.getcapacitor.android.R.id.webview);
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            new android.app.AlertDialog.Builder(this)
                .setMessage("Update Android System WebView to use PairXpenses.")
                .setPositiveButton("Close", (dialog, which) -> finish()).setCancelable(false).show();
            return;
        }
        MobileSession session = new MobileSession(getApplicationContext());
        WebViewCompat.addWebMessageListener(view, "PairXpensesSession", Collections.singleton(SITE),
            (webView, message, origin, mainFrame, reply) -> {
                if (!mainFrame || !SITE.equals(origin.toString())) return;
                String payload = message.getData();
                SESSION_WORKER.execute(() -> {
                    JSONObject response = new JSONObject();
                    try {
                        JSONObject request = new JSONObject(payload);
                        response.put("id", request.getInt("id"));
                        response.put("accessToken", session.handle(request));
                    } catch (Exception e) {
                        try { response.put("error", "Unable to reach or save the mobile session. Please retry."); }
                        catch (JSONException impossible) { throw new AssertionError(impossible); }
                    }
                    webView.post(() -> { if (!isDestroyed()) reply.postMessage(response.toString()); });
                });
            });
        WebViewCompat.addWebMessageListener(view, "PairXpensesPrint", Collections.singleton(SITE),
            (webView, message, origin, mainFrame, reply) -> {
                if (!mainFrame || !SITE.equals(origin.toString()) || !"print".equals(message.getData())) return;
                printReport(webView);
            });
        super.load();
    }

    private void printReport(WebView view) {
        String url = view.getUrl();
        if (isFinishing() || isDestroyed() || url == null || !"full-report".equals(Uri.parse(url).getFragment())) return;

        PrintManager printer = getSystemService(PrintManager.class);
        if (printer != null) {
            try {
                String title = "PairXpenses - Full Expense Report";
                printer.print(title, view.createPrintDocumentAdapter(title),
                    new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                return;
            } catch (IllegalStateException e) {
                // The system print dialog may be unavailable as the activity closes.
            }
        }
        Toast.makeText(this, "Could not open the print dialog. Please try again.", Toast.LENGTH_LONG).show();
    }
}
