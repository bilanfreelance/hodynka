package site.bilandesign.hodynka;

import android.content.Context;
import com.google.android.gms.tasks.OnSuccessListener;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** Миттєвий сигнал «є новини». Через Google не йде нічого про клієнтів: текст застосунок бере сам зі своєї бази. */
public class Push extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage m) { NewsJob.signal(getApplicationContext()); }
    @Override public void onNewToken(String t) { NewsJob.link(getApplicationContext(), t); }

    /** Немає сервісів Google або мережі: лишається звичайна перевірка раз на 15 хвилин. */
    static void on(final Context c) {
        try {
            FirebaseMessaging f = FirebaseMessaging.getInstance();
            f.setAutoInitEnabled(true);
            f.getToken().addOnSuccessListener(new OnSuccessListener<String>() {
                @Override public void onSuccess(final String t) {
                    new Thread(new Runnable() { public void run() { NewsJob.link(c, t); } }).start();
                }
            });
        } catch (RuntimeException e) { /* див. вище */ }
    }
    static void off() {
        try {
            FirebaseMessaging f = FirebaseMessaging.getInstance();
            f.setAutoInitEnabled(false);
            f.deleteToken();
        } catch (RuntimeException e) { /* нема що вимикати */ }
    }
}
