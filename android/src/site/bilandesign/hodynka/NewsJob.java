package site.bilandesign.hodynka;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/** Перевіряє нові записи раз на ~15 хв, коли є мережа. Час обирає система разом з іншими застосунками; постійного процесу немає. */
public class NewsJob extends JobService {
    static final String PERMISSION = "android.permission.POST_NOTIFICATIONS", CHANNEL = "visits";
    private static final String API = "https://gpsupcfvroxbudeynkhv.supabase.co/rest/v1/rpc/get_news",
            KEY = "sb_publishable_IMo7g3-Rg-BvJKpFAyTF-A_2cC6uI7M";
    private static final int ID = 1;
    private volatile boolean stopped;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("news", MODE_PRIVATE); }

    static synchronized void set(Context c, String token) {
        JobScheduler js = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        SharedPreferences p = prefs(c);
        if (token == null || token.length() == 0) {
            js.cancel(ID);
            p.edit().clear().apply();
            ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).cancelAll();
            return;
        }
        if (!token.equals(p.getString("token", ""))) {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            p.edit().putString("token", token).putString("since", f.format(new Date())).putString("seen", "").apply();
        } else if (js.getAllPendingJobs().size() > 0) return;
        js.schedule(new JobInfo.Builder(ID, new ComponentName(c, NewsJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60 * 1000L).setPersisted(true).build());
    }

    static boolean allowed(Context c) {
        try {
            NotificationManager m = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
            return (Boolean) NotificationManager.class.getMethod("areNotificationsEnabled").invoke(m);
        } catch (Exception e) { return true; }
    }

    @Override public boolean onStartJob(final JobParameters job) {
        new Thread(new Runnable() { public void run() {
            try { poll(); } catch (Exception e) { /* наступна перевірка за розкладом */ }
            if (!stopped) jobFinished(job, false);
        } }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters job) { stopped = true; return false; }

    private void poll() throws Exception {
        SharedPreferences p = prefs(this);
        String token = p.getString("token", "");
        if (token.length() == 0) { set(this, ""); return; }
        if (!allowed(this)) return;
        HttpURLConnection h = (HttpURLConnection) new URL(API).openConnection();
        String text;
        try {
            h.setConnectTimeout(15000);
            h.setReadTimeout(15000);
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", "application/json");
            h.setRequestProperty("apikey", KEY);
            byte[] body = new JSONObject().put("p_token", token).put("p_since", p.getString("since", null)).toString().getBytes("UTF-8");
            h.setFixedLengthStreamingMode(body.length);
            h.getOutputStream().write(body);
            int code = h.getResponseCode();
            text = read(code < 400 ? h.getInputStream() : h.getErrorStream());
            if (code >= 400) {
                if (code == 400 && text.contains("NEWS_TOKEN_INVALID")) set(this, "");
                return;
            }
        } finally { h.disconnect(); }
        if (stopped || !token.equals(p.getString("token", ""))) return;
        JSONObject o = new JSONObject(text);
        JSONArray a = o.getJSONArray("items");
        List<String> seen = new ArrayList<String>(Arrays.asList(p.getString("seen", "").split("\n")));
        int shown = 0;
        for (int i = 0; i < a.length(); i++) {
            JSONObject n = a.getJSONObject(i);
            String key = n.optString("visit_id") + "|" + n.optString("at");
            if (seen.contains(key)) continue;
            seen.add(key);
            if (shown++ < 8) show(n);
        }
        while (seen.size() > 200) seen.remove(0);
        StringBuilder s = new StringBuilder();
        for (String k : seen) if (k.length() > 0) s.append(k).append('\n');
        p.edit().putString("since", o.getString("now")).putString("seen", s.toString()).apply();
    }

    private static String read(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0 && b.size() < 1 << 20; ) b.write(buf, 0, n);
        in.close();
        return b.toString("UTF-8");
    }

    private static final String[] MONTHS = {"січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"};

    static String title(String kind) {
        if ("new".equals(kind)) return "Новий запис";
        if ("cancelled".equals(kind)) return "Запис скасовано";
        if ("cancel_request".equals(kind)) return "Просять скасувати запис";
        return "Запис перенесено";
    }
    static String text(String start, String client, String service) {
        String s = "";
        if (start != null && start.length() >= 16)
            s = Integer.parseInt(start.substring(8, 10)) + " " + MONTHS[Integer.parseInt(start.substring(5, 7)) - 1] + ", " + start.substring(11, 16);
        if (client != null && client.length() > 0) s += (s.length() > 0 ? " · " : "") + client;
        if (service != null && service.length() > 0) s += (s.length() > 0 ? " · " : "") + service;
        return s;
    }

    private void show(JSONObject n) throws Exception {
        NotificationManager m = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            // Класів Android 8 у бібліотеці збірки немає, тому через reflection.
            Class<?> ch = Class.forName("android.app.NotificationChannel");
            Object channel = ch.getConstructor(String.class, CharSequence.class, int.class).newInstance(CHANNEL, "Записи", 3);
            NotificationManager.class.getMethod("createNotificationChannel", ch).invoke(m, channel);
            b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(this, CHANNEL);
        } else b = new Notification.Builder(this).setDefaults(Notification.DEFAULT_ALL);
        String id = n.optString("visit_id"), text = text(n.optString("local_start"), n.isNull("client_name") ? "" : n.optString("client_name"), n.isNull("service") ? "" : n.optString("service"));
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("hodynka://visit/" + Uri.encode(id)), this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        b.setSmallIcon(R.drawable.ic_note).setColor(0xFF6D50E0).setAutoCancel(true).setShowWhen(true)
                .setContentTitle(title(n.optString("kind"))).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setSubText(n.optString("business")).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(PendingIntent.getActivity(this, id.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        m.notify(id, 1, b.build());
    }
}
