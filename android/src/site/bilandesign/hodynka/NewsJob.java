package site.bilandesign.hodynka;

import android.app.Notification;
import android.app.NotificationChannel;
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
import android.media.AudioAttributes;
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

/** Перевіряє нові записи: одразу за сигналом Push, а про всяк випадок ще й сама (раз на годину; без сервісів Google раз на 15 хв).
 *  Час обирає система разом з іншими застосунками; постійного процесу немає. */
public class NewsJob extends JobService {
    static final String PERMISSION = "android.permission.POST_NOTIFICATIONS";
    private static final String API = "https://gpsupcfvroxbudeynkhv.supabase.co/rest/v1/rpc/",
            KEY = "sb_publishable_IMo7g3-Rg-BvJKpFAyTF-A_2cC6uI7M";
    private static final int ID = 1, SOON = 2;
    private volatile boolean stopped;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("news", MODE_PRIVATE); }

    static synchronized void set(Context c, String token) {
        JobScheduler js = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        SharedPreferences p = prefs(c);
        if (token == null || token.length() == 0) {
            js.cancel(ID);
            if (p.contains("token")) Push.off();
            p.edit().clear().apply();
            ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).cancelAll();
            return;
        }
        if (!token.equals(p.getString("token", ""))) {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            p.edit().putString("token", token).putString("since", f.format(new Date())).putString("seen", "").remove("push").apply();
        }
        plan(c);
        if (!p.contains("push")) Push.on(c);
    }

    /** Перепланувати лише тоді, коли змінився проміжок: інакше відлік щоразу починався б спочатку. */
    private static void plan(Context c) {
        JobScheduler js = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        long every = (prefs(c).contains("push") ? 60 : 15) * 60 * 1000L;
        for (JobInfo x : js.getAllPendingJobs()) if (x.getId() == ID && x.getIntervalMillis() == every) return;
        js.schedule(new JobInfo.Builder(ID, new ComponentName(c, NewsJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(every).setPersisted(true).build());
    }

    /** Повідомити базі адресу цього телефона для миттєвих сигналів. */
    static void link(Context c, String push) {
        SharedPreferences p = prefs(c);
        String token = p.getString("token", "");
        if (token.length() == 0) return;
        try {
            String[] r = call("set_push", new JSONObject().put("p_token", token).put("p_push", push));
            if (r[0].charAt(0) != '2') return;
            p.edit().putString("push", push).apply();
            plan(c);
        } catch (Exception e) { /* спробуємо при наступному відкритті */ }
    }

    private static final Object ONE = new Object();
    /** true, якщо база відповіла; false: не було звʼязку. */
    static boolean check(Context c, int timeout) {
        try { synchronized (ONE) { poll(c, timeout); } return true; } catch (Exception e) { return false; }
    }

    /** Прийшов сигнал, а телефон, можливо, щойно прокинувся без мережі. Кілька спроб за 6 секунд, далі показуємо
     *  сповіщення без подробиць, щоб людина дізналася одразу, і просимо систему домогтися звʼязку окремо. */
    static void signal(Context c) {
        long end = System.currentTimeMillis() + 6000;
        while (true) {
            if (check(c, 3000)) return;
            if (System.currentTimeMillis() > end - 800) break;
            try { Thread.sleep(700); } catch (InterruptedException e) { break; }
        }
        if (prefs(c).getString("token", "").length() == 0) return;
        if (allowed(c)) blank(c);
        JobInfo.Builder b = new JobInfo.Builder(SOON, new ComponentName(c, NewsJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setBackoffCriteria(10000, JobInfo.BACKOFF_POLICY_LINEAR);
        if (Build.VERSION.SDK_INT >= 31) b.setExpedited(true);
        try { ((JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE)).schedule(b.build()); } catch (RuntimeException e) { /* лишається звичайна перевірка */ }
    }

    static boolean allowed(Context c) {
        try {
            NotificationManager m = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
            return (Boolean) NotificationManager.class.getMethod("areNotificationsEnabled").invoke(m);
        } catch (Exception e) { return true; }
    }

    @Override public boolean onStartJob(final JobParameters job) {
        new Thread(new Runnable() { public void run() {
            boolean ok = check(getApplicationContext(), 8000);
            if (!stopped) jobFinished(job, !ok && job.getJobId() == SOON);
        } }).start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters job) { stopped = true; return job.getJobId() == SOON; }

    /** Повертає [код відповіді, текст]. */
    private static String[] call(String fn, JSONObject args) throws Exception { return call(fn, args, 8000); }
    private static String[] call(String fn, JSONObject args, int timeout) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(API + fn).openConnection();
        try {
            h.setConnectTimeout(timeout);
            h.setReadTimeout(timeout);
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", "application/json");
            h.setRequestProperty("apikey", KEY);
            byte[] body = args.toString().getBytes("UTF-8");
            h.setFixedLengthStreamingMode(body.length);
            h.getOutputStream().write(body);
            int code = h.getResponseCode();
            return new String[]{"" + code, read(code < 400 ? h.getInputStream() : h.getErrorStream())};
        } finally { h.disconnect(); }
    }

    private static void poll(Context c, int timeout) throws Exception {
        SharedPreferences p = prefs(c);
        String token = p.getString("token", "");
        if (token.length() == 0) { set(c, ""); return; }
        if (!allowed(c)) return;
        String[] r = call("get_news", new JSONObject().put("p_token", token).put("p_since", p.getString("since", null)).put("p_more", true), timeout);
        String text = r[1];
        if (r[0].charAt(0) != '2') {
            if (r[0].equals("400") && text.contains("NEWS_TOKEN_INVALID")) set(c, "");
            if (r[0].charAt(0) == '5') throw new Exception(r[0]);
            return;
        }
        if (!token.equals(p.getString("token", ""))) return;
        JSONObject o = new JSONObject(text);
        if (!o.optString("lang").equals(p.getString("lang", ""))) p.edit().putString("lang", o.optString("lang")).apply();
        JSONArray a = o.getJSONArray("items");
        List<String> seen = new ArrayList<String>(Arrays.asList(p.getString("seen", "").split("\n")));
        int shown = 0;
        for (int i = 0; i < a.length(); i++) {
            JSONObject n = a.getJSONObject(i);
            String key = n.optString("visit_id") + "|" + n.optString("at");
            if (seen.contains(key)) continue;
            seen.add(key);
            if (shown++ < 8) show(c, n);
        }
        ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).cancel("blank", 1);     // подробиці вже є
        if (shown > 0) MainActivity.news();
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

    private static final String[] MONTHS_EN = {"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"};

    /** Мову людина обирає в застосунку, а база нагадує її з кожною відповіддю. */
    static boolean en(Context c) { return "en".equals(prefs(c).getString("lang", "")); }

    /** «Прибрано» просто зі сповіщення. true, якщо база записала. */
    static boolean cleaned(Context c, String unit) {
        try { synchronized (ONE) { return call("news_clean", new JSONObject().put("p_token", prefs(c).getString("token", "")).put("p_unit_id", unit))[0].charAt(0) == '2'; } } catch (Exception e) { return false; }
    }

    static String title(String kind, boolean en) {
        if (en) return "new".equals(kind) ? "New booking" : "cancelled".equals(kind) ? "Booking cancelled" : "cancel_request".equals(kind) ? "Cancellation requested" : "Booking moved";
        if ("new".equals(kind)) return "Новий запис";
        if ("cancelled".equals(kind)) return "Запис скасовано";
        if ("cancel_request".equals(kind)) return "Просять скасувати запис";
        return "Запис перенесено";
    }
    static String text(String start, String client, String service, boolean en) {
        String s = "";
        if (start != null && start.length() >= 16)
            s = Integer.parseInt(start.substring(8, 10)) + " " + (en ? MONTHS_EN : MONTHS)[Integer.parseInt(start.substring(5, 7)) - 1] + ", " + start.substring(11, 16);
        if (client != null && client.length() > 0) s += (s.length() > 0 ? " · " : "") + client;
        if (service != null && service.length() > 0) s += (s.length() > 0 ? " · " : "") + service;
        return s;
    }

    @android.annotation.TargetApi(26)
    private static void channel(Context c, NotificationManager m, String id, String name, String sound) {
        NotificationChannel ch = new NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH);
        ch.setSound(Uri.parse("android.resource://" + c.getPackageName() + "/raw/" + sound), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        ch.enableVibration(true);
        m.createNotificationChannel(ch);
    }

    /** Мережі ще немає: кажемо головне, подробиці зʼявляться самі. */
    private static void blank(Context c) {
        NotificationManager m = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) { channel(c, m, "booked", en(c) ? "New and moved bookings" : "Нові записи й перенесення", "hodynka"); b = new Notification.Builder(c, "booked"); }
        else b = new Notification.Builder(c).setSound(Uri.parse("android.resource://" + c.getPackageName() + "/raw/hodynka")).setDefaults(Notification.DEFAULT_VIBRATE | Notification.DEFAULT_LIGHTS).setPriority(Notification.PRIORITY_HIGH);
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("hodynka://go/news"), c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        b.setSmallIcon(R.drawable.ic_note).setColor(0xFF6D50E0).setAutoCancel(true).setShowWhen(true)
                .setContentTitle(en(c) ? "News in Hodynka" : "Є новини в Hodynka").setContentText(en(c) ? "Tap to see it" : "Натисни, щоб подивитися")
                .setContentIntent(PendingIntent.getActivity(c, 7, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        m.notify("blank", 1, b.build());
    }

    /** Підсумок тижня й підказки: тихіший канал, який можна вимкнути окремо від записів. */
    private static void info(Context c, NotificationManager m, JSONObject n) {
        Notification.Builder b;
        String news = n.optString("news"), unit = n.isNull("unit_id") ? "" : n.optString("unit_id");
        boolean clean = "clean".equals(news) || "late".equals(news), move = "come".equals(news) || "gone".equals(news) || "done".equals(news), en = en(c);
        if (Build.VERSION.SDK_INT >= 26) {
            if (clean) channel(c, m, "clean", en ? "Cleaning" : "Прибирання", "hodynka");
            else if (move) m.createNotificationChannel(new NotificationChannel("move", en ? "Arrivals and departures" : "Заїзди й виїзди", NotificationManager.IMPORTANCE_DEFAULT));
            else m.createNotificationChannel(new NotificationChannel("info", en ? "Summaries and tips" : "Підсумки й підказки", NotificationManager.IMPORTANCE_DEFAULT));
            b = new Notification.Builder(c, clean ? "clean" : move ? "move" : "info");
        } else b = new Notification.Builder(c).setDefaults(Notification.DEFAULT_LIGHTS);
        String id = n.optString("visit_id"), body = n.isNull("body") ? "" : n.optString("body"), go = n.isNull("go") ? "news" : n.optString("go");
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(go.startsWith("visit:") ? "hodynka://visit/" + Uri.encode(go.substring(6)) : "hodynka://go/" + Uri.encode(go) + "?b=" + Uri.encode(n.optString("business_id"))), c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        b.setSmallIcon(R.drawable.ic_note).setColor(0xFF6D50E0).setAutoCancel(true).setShowWhen(true)
                .setContentTitle(n.optString("title")).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
                .setSubText(n.optString("business")).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(PendingIntent.getActivity(c, id.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        if ("clean".equals(news) && unit.length() > 0 && n.optBoolean("dirty")) {
            Intent d = new Intent(c, Cleaned.class).putExtra("unit", unit).putExtra("id", id);
            b.addAction(new Notification.Action.Builder(null, en ? "Cleaned" : "Прибрано", PendingIntent.getBroadcast(c, id.hashCode(), d, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)).build());
        }
        m.notify(id, 1, b.build());
    }

    private static void show(Context c, JSONObject n) throws Exception {
        NotificationManager m = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder b;
        if ("info".equals(n.optString("kind"))) { info(c, m, n); return; }
        boolean off = "cancelled".equals(n.optString("kind"));           // скасування звучить інакше: ті самі ноти, але вниз
        Uri sound = Uri.parse("android.resource://" + c.getPackageName() + (off ? "/raw/hodynka_off" : "/raw/hodynka"));
        if (Build.VERSION.SDK_INT >= 26) {
            // Звук наявного каналу Android змінити не дає, тому з новим звуком і канал новий, а старі прибираємо.
            // Два канали створюємо разом: у налаштуваннях телефона кожен можна вимкнути окремо.
            channel(c, m, "booked", en(c) ? "New and moved bookings" : "Нові записи й перенесення", "hodynka");
            channel(c, m, "cancelled", en(c) ? "Cancelled bookings" : "Скасовані записи", "hodynka_off");
            for (String old : new String[]{"visits", "new"}) m.deleteNotificationChannel(old);
            b = new Notification.Builder(c, off ? "cancelled" : "booked");
        } else b = new Notification.Builder(c).setSound(sound).setDefaults(Notification.DEFAULT_VIBRATE | Notification.DEFAULT_LIGHTS).setPriority(Notification.PRIORITY_HIGH);
        String id = n.optString("visit_id"), text = text(n.optString("local_start"), n.isNull("client_name") ? "" : n.optString("client_name"), n.isNull("service") ? "" : n.optString("service"), en(c));
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("hodynka://visit/" + Uri.encode(id)), c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        b.setSmallIcon(R.drawable.ic_note).setColor(0xFF6D50E0).setAutoCancel(true).setShowWhen(true)
                .setContentTitle(title(n.optString("kind"), en(c))).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setSubText(n.optString("business")).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(PendingIntent.getActivity(c, id.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        m.notify(id, 1, b.build());
    }
}
