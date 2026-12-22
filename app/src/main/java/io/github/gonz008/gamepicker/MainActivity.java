package io.github.gonz008.gamepicker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Shows the picker (the same pages as the phone version, bundled from /web) full screen,
 * and gives the page a few things a browser can't do: open other apps, save to Downloads,
 * and controller buttons.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/index.html";
    private static final int PICK_FILE = 1;

    private WebView web;
    private ValueCallback<Uri[]> pendingFileCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFF0E1116);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);        // the library is kept in localStorage
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (HOST.equals(uri.getHost())) return false;
                // Links to other sites (GitHub, RomM) open in the browser, not inside the picker.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingFileCallback != null) pendingFileCallback.onReceiveValue(null);
                pendingFileCallback = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("*/*"); // CSV and Markdown files often have no reliable MIME type
                try {
                    startActivityForResult(pick, PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    pendingFileCallback = null;
                    return false;
                }
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(), "GamePickerAndroid");
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        if (state != null) web.restoreState(state);
        else web.loadUrl(START_URL);
        web.requestFocus(View.FOCUS_DOWN);
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Coming back from Android's permission screen: let the page refresh what it shows.
        if (web != null) web.evaluateJavascript("window.gpResume && window.gpResume()", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_FILE || pendingFileCallback == null) return;
        Uri uri = (resultCode == RESULT_OK && data != null) ? data.getData() : null;
        pendingFileCallback.onReceiveValue(uri == null ? null : new Uri[]{uri});
        pendingFileCallback = null;
    }

    // ---- controller ----
    // The D-pad already reaches the page as arrow keys. A presses the focused button;
    // B (and Back) step back through the picker's screens, then leave the app.
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int code = e.getKeyCode();
        if (code == KeyEvent.KEYCODE_BUTTON_A) {
            web.dispatchKeyEvent(new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(),
                    KeyEvent.KEYCODE_ENTER, e.getRepeatCount(), e.getMetaState()));
            return true;
        }
        if (code == KeyEvent.KEYCODE_BUTTON_B || code == KeyEvent.KEYCODE_BACK) {
            if (e.getAction() == KeyEvent.ACTION_UP && !e.isCanceled()) goBack();
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        goBack();
    }

    private void goBack() {
        web.evaluateJavascript("window.gpBack ? String(window.gpBack()) : 'false'", result -> {
            if (!"\"true\"".equals(result)) finish();
        });
    }

    /** Methods the page can call as window.GamePickerAndroid.*. Only plain values cross. */
    private class Bridge {
        @JavascriptInterface
        public String platform() {
            return "android";
        }

        @JavascriptInterface
        public boolean isInstalled(String pkg) {
            return pkg != null && getPackageManager().getLaunchIntentForPackage(pkg) != null;
        }

        @JavascriptInterface
        public boolean openApp(String pkg) {
            if (pkg == null) return false;
            Intent launch = getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch == null) return false;
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                startActivity(launch);
                return true;
            } catch (ActivityNotFoundException e) {
                return false;
            }
        }

        // ---- "Launch immediately" ----

        @JavascriptInterface
        public boolean hasFilesAccess() {
            return GameLauncher.hasFilesAccess();
        }

        /** Opens Android's "All files access" screen for this app. */
        @JavascriptInterface
        public void requestFilesAccess() {
            Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:" + getPackageName()));
            try {
                startActivity(i);
            } catch (ActivityNotFoundException e) {
                startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
            }
        }

        /** JSON: {status: ready|needsAccess|notFound|noEmulator|error, rom, player, message}. */
        @JavascriptInterface
        public String describeGame(String name, String system) {
            return GameLauncher.describe(MainActivity.this, name, system).toString();
        }

        /** JSON: {status: launched|resumed|confirmSwitch|needsAccess|notFound|noEmulator|error, …}. */
        @JavascriptInterface
        public String launchGame(String name, String system, boolean force) {
            return GameLauncher.launch(MainActivity.this, name, system, force).toString();
        }

        /** JSON for the Settings emulator list, or "" for systems Game Picker doesn't know. */
        @JavascriptInterface
        public String playersFor(String system) {
            try {
                org.json.JSONObject o = GameLauncher.playersFor(MainActivity.this, system);
                return o == null ? "" : o.toString();
            } catch (Exception e) {
                return "{\"error\":" + org.json.JSONObject.quote(String.valueOf(e.getMessage())) + "}";
            }
        }

        @JavascriptInterface
        public void setPlayer(String platform, String playerId) {
            GameLauncher.setPlayer(MainActivity.this, platform, playerId);
        }

        /** JSON: {folders:[…], roms: count}. rescan = look again now. */
        @JavascriptInterface
        public String romFolders(boolean rescan) {
            org.json.JSONObject o = new org.json.JSONObject();
            try {
                if (!GameLauncher.hasFilesAccess()) return o.put("folders", new org.json.JSONArray()).put("roms", 0).toString();
                int n = RomIndex.roms(MainActivity.this, rescan).size();
                o.put("folders", new org.json.JSONArray(RomIndex.roots(MainActivity.this)));
                o.put("roms", n);
            } catch (Exception ignored) {
            }
            return o.toString();
        }

        /** Saves text to Downloads. Returns where it went, or null. */
        @JavascriptInterface
        public String saveFile(String name, String text) {
            if (name == null || text == null) return null;
            String safeName = name.replaceAll("[^A-Za-z0-9._ -]", "_");
            ContentResolver cr = getContentResolver();
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
            v.put(MediaStore.Downloads.MIME_TYPE, "text/csv");
            Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return null;
            try (OutputStream out = cr.openOutputStream(uri)) {
                if (out == null) return null;
                out.write(text.getBytes(StandardCharsets.UTF_8));
                return "Download/" + safeName;
            } catch (Exception e) {
                cr.delete(uri, null, null);
                return null;
            }
        }
    }
}
