package site.bilandesign.hodynka;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

/** Кнопка «Прибрано» просто в сповіщенні: застосунок відкривати не треба. Без мережі сповіщення лишається. */
public class Cleaned extends BroadcastReceiver {
    @Override public void onReceive(Context x, final Intent i) {
        final Context c = x.getApplicationContext();
        final PendingResult r = goAsync();
        new Thread(new Runnable() { public void run() {
            final boolean ok = NewsJob.cleaned(c, i.getStringExtra("unit"));
            if (ok) { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(i.getStringExtra("id"), 1); MainActivity.news(); }
            else new Handler(Looper.getMainLooper()).post(new Runnable() { public void run() { Toast.makeText(c, NewsJob.en(c) ? "Not saved. Check the connection" : "Не збереглося. Перевір звʼязок", Toast.LENGTH_LONG).show(); } });
            r.finish();
        } }).start();
    }
}
