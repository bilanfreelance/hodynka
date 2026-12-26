package site.bilandesign.hodynka;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import org.json.JSONObject;

public class MainActivity extends Activity {
    // Власна адреса сторінки всередині застосунку: файл береться з APK, у мережу не йде.
    private static final String HOST = "app.hodynka.invalid", HOME = "https://" + HOST + "/";
    private WebView web;
    private FrameLayout root;
    private String pending;
    private ValueCallback<Uri[]> choose;
    private boolean ready;
    private int top, bot;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        root = new FrameLayout(this);
        setContentView(root);
        bars(prefs().getBoolean("dark", false));
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets i) {
                int stable = i.getStableInsetBottom(), sys = i.getSystemWindowInsetBottom();
                boolean keyboard = sys > stable + 80 * getResources().getDisplayMetrics().density;
                root.setPadding(i.getSystemWindowInsetLeft(), 0, i.getSystemWindowInsetRight(), keyboard ? sys : 0);
                top = i.getSystemWindowInsetTop();
                bot = keyboard ? 0 : stable;
                insets();
                return i;
            }
        });
        if (b == null) take(getIntent());
        open();
    }

    private void open() {
        ready = false;
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(Math.max(90, Math.min(115, Math.round(getResources().getConfiguration().fontScale * 100))));
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chooser());
        web.addJavascriptInterface(new Bridge(), "HodynkaAndroid");
        root.removeAllViews();
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(HOME);
    }

    private class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String p = u.getPath();
            if (p == null || p.equals("/") || p.equals("/index.html")) {
                try {
                    return new WebResourceResponse("text/html", "utf-8", 200, "OK",
                            Collections.singletonMap("Cache-Control", "no-store"), getAssets().open("index.html"));
                } catch (IOException e) { /* нижче 404 */ }
            }
            // словник English: лежить поруч зі сторінкою
            if (p.matches("/en-[0-9a-f]+\\.js")) try { return new WebResourceResponse("text/javascript", "utf-8", getAssets().open(p.substring(1))); } catch (IOException e) { /* нижче 404 */ }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                    Collections.<String, String>emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
        @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
            if (url != null && url.startsWith(HOME)) return false;
            external(url);
            return true;
        }
        @Override public void onPageFinished(WebView v, String url) { ready = true; insets(); deliver(); }
        // Android 8+: якщо система вивантажила рушій сторінки, відкриваємо її знову, а не падаємо.
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            if (v != web || isFinishing()) return true;
            root.removeAllViews();
            v.destroy();
            open();
            return true;
        }
    }

    /** Вибір фото в системному вікні: дозволів на файли не треба, застосунок бачить лише обране. */
    private class Chooser extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            picked(null);
            choose = cb;
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
            if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try { startActivityForResult(i, 8); } catch (RuntimeException e) { picked(null); js("window.__noapp&&window.__noapp()"); }
            return true;
        }
    }

    private void picked(Uri[] u) { ValueCallback<Uri[]> cb = choose; choose = null; if (cb != null) cb.onReceiveValue(u); }

    @Override protected void onActivityResult(int code, int result, Intent d) {
        if (code == 9) { contact(result == RESULT_OK && d != null ? d.getData() : null); return; }
        if (code != 8) return;
        ClipData c = result == RESULT_OK && d != null ? d.getClipData() : null;
        Uri[] u = null;
        if (c != null) { u = new Uri[c.getItemCount()]; for (int i = 0; i < u.length; i++) u[i] = c.getItemAt(i).getUri(); }
        else if (result == RESULT_OK && d != null && d.getData() != null) u = new Uri[]{d.getData()};
        picked(u);
    }

    /** Номер із телефонної книги: доступ лише до одного обраного контакту, тож дозволів не треба. */
    private void contact(Uri u) {
        String out = "null";
        if (u != null) try (Cursor c = getContentResolver().query(u, new String[]{Phone.DISPLAY_NAME, Phone.NUMBER}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0), t = c.getString(1);
                out = new JSONObject().put("name", n == null ? "" : n).put("phone", t == null ? "" : t).toString();
            }
        } catch (Exception e) { /* контакт не прочитався: лишаємо поля порожніми */ }
        js("window.__contact&&window.__contact(" + out.replace("\u2028", "").replace("\u2029", "") + ")");
    }

    private void take(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (u != null && "hodynka".equals(u.getScheme())
                && (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) pending = u.toString();
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); take(i); deliver(); }

    private void deliver() {
        if (!ready || pending == null) return;
        String u = JSONObject.quote(pending);
        pending = null;
        js("(function f(n){if(window.__open)window.__open(" + u + ");else if(n)setTimeout(f,100,n-1)})(50)");
    }

    private void insets() {
        if (!ready) return;
        float d = getResources().getDisplayMetrics().density;
        js("(function(s){s.setProperty('--top','" + Math.round(top / d) + "px');s.setProperty('--bot','"
                + Math.round(bot / d) + "px')})(document.documentElement.style)");
    }

    private void js(String code) { if (web != null) web.evaluateJavascript(code, null); }

    private SharedPreferences prefs() { return getSharedPreferences("app", MODE_PRIVATE); }

    private void bars(boolean dark) {
        int f = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
        if (!dark) {
            f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) f |= 0x10; // LIGHT_NAVIGATION_BAR
        }
        getWindow().getDecorView().setSystemUiVisibility(f);
        root.setBackgroundColor(dark ? Color.rgb(21, 20, 26) : Color.rgb(247, 247, 249));
        // До Android 8 темних кнопок навігації немає: підкладаємо напівпрозоре тло.
        getWindow().setNavigationBarColor(Build.VERSION.SDK_INT < 26 && !dark ? 0x66000000 : Color.TRANSPARENT);
    }

    private void external(String url) {
        if (url == null) return;
        Uri u = Uri.parse(url);
        String s = u.getScheme();
        if (s == null) return;
        Intent i;
        if (s.equals("https") || s.equals("http")) i = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE);
        else if (s.equals("tel")) i = new Intent(Intent.ACTION_DIAL, u);
        else if (s.equals("sms") || s.equals("smsto") || s.equals("mailto")) i = new Intent(Intent.ACTION_SENDTO, u);
        else return;
        try { startActivity(i); } catch (RuntimeException e) { js("window.__noapp&&window.__noapp()"); }
    }

    @SuppressWarnings("unused")
    private class Bridge {
        @JavascriptInterface public void openUrl(final String u) { runOnUiThread(new Runnable() { public void run() { external(u); } }); }
        @JavascriptInterface public void share(final String json) {
            runOnUiThread(new Runnable() { public void run() {
                try {
                    JSONObject o = new JSONObject(json);
                    String t = o.optString("text"), u = o.optString("url");
                    if (u.length() > 0 && !t.contains(u)) t = t.length() > 0 ? t + "\n" + u : u;
                    Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, t);
                    if (o.optString("title").length() > 0) i.putExtra(Intent.EXTRA_SUBJECT, o.optString("title"));
                    startActivity(Intent.createChooser(i, null));
                } catch (Exception e) { /* зіпсовані дані: нічого не ділимо */ }
            } });
        }
        @JavascriptInterface public void copy(final String t) {
            runOnUiThread(new Runnable() { public void run() {
                ((ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Hodynka", t));
            } });
        }
        /** Відповідь приходить у window.__contact({name, phone} | null). */
        @JavascriptInterface public void pickContact() {
            runOnUiThread(new Runnable() { public void run() {
                try { startActivityForResult(new Intent(Intent.ACTION_PICK, Phone.CONTENT_URI), 9); }
                catch (RuntimeException e) { contact(null); js("window.__noapp&&window.__noapp()"); }
            } });
        }
        @JavascriptInterface public void setBars(final boolean dark) {
            runOnUiThread(new Runnable() { public void run() { prefs().edit().putBoolean("dark", dark).apply(); bars(dark); } });
        }
        /** Порожній рядок вимикає сповіщення повністю: фонова робота скасовується. */
        @JavascriptInterface public void setNews(String token) { NewsJob.set(getApplicationContext(), token); }
        @JavascriptInterface public boolean notificationsAllowed() { return NewsJob.allowed(MainActivity.this); }
        /** Відповідь приходить у window.__notify(true|false). */
        @JavascriptInterface public void askNotifications() {
            runOnUiThread(new Runnable() { public void run() {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(NewsJob.PERMISSION) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{NewsJob.PERMISSION}, 7);
                else answer();
            } });
        }
        /** Виробник телефона: на деяких треба окремо дозволити роботу у фоні. */
        @JavascriptInterface public String maker() { return Build.MANUFACTURER == null ? "" : Build.MANUFACTURER; }
        /** Список «Запуск програм», а де його немає, сторінка застосунку в налаштуваннях. */
        @JavascriptInterface public void openBackgroundSettings() {
            runOnUiThread(new Runnable() { public void run() {
                String[][] to = {{"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                        {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                        {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"}};
                for (String[] x : to) try { startActivity(new Intent().setClassName(x[0], x[1])); return; } catch (RuntimeException e) { /* інший телефон */ }
                try { startActivity(new Intent("android.settings.APPLICATION_DETAILS_SETTINGS", Uri.parse("package:" + getPackageName()))); } catch (RuntimeException e) { /* екрана немає */ }
            } });
        }
        @JavascriptInterface public void openNotificationSettings() {
            runOnUiThread(new Runnable() { public void run() {
                Intent i = Build.VERSION.SDK_INT >= 26
                        ? new Intent("android.settings.APP_NOTIFICATION_SETTINGS").putExtra("android.provider.extra.APP_PACKAGE", getPackageName())
                        : new Intent("android.settings.APPLICATION_DETAILS_SETTINGS", Uri.parse("package:" + getPackageName()));
                try { startActivity(i); } catch (RuntimeException e) { /* екрана немає */ }
            } });
        }
    }

    private void answer() { js("window.__notify&&window.__notify(" + NewsJob.allowed(this) + ")"); }
    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) { if (code == 7) answer(); }

    @Override public void onBackPressed() {
        web.evaluateJavascript("!!(window.__back&&window.__back())", new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) { if (!"true".equals(v)) moveTaskToBack(true); }
        });
    }

    /** Нова подія, поки застосунок на екрані: оновити календар і дзвіночок одразу. */
    private static volatile MainActivity live;
    static void news() {
        final MainActivity a = live;
        if (a != null) a.runOnUiThread(new Runnable() { public void run() { if (a == live) a.js("window.__news&&window.__news()"); } });
    }
    @Override protected void onPause() { live = null; web.onPause(); web.pauseTimers(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.resumeTimers(); web.onResume(); live = this; }
    @Override protected void onDestroy() { root.removeAllViews(); web.destroy(); super.onDestroy(); }
}
