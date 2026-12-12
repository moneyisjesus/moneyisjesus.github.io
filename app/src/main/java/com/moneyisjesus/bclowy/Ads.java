package com.moneyisjesus.bclowy;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.appopen.AppOpenAd;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;

import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Google AdMob for the B.C.LOWY reader.
 *
 * - Asks for ad consent where the law needs it (EU/UK etc.) using Google's consent form.
 * - Banner: along the bottom of the screen, under the tab bar, in its own band.
 *   Hidden while the keyboard is open.
 * - App open: when the app is opened, or brought back after a while away.
 * - Interstitial: after the reader closes every 3rd article (a natural break), and never
 *   within a minute of another full-screen ad.
 *
 * The reader talks to this class through window.BCAds and is told about consent changes
 * through window.bcAdState().
 */
public final class Ads {
    private static final String TAG = "BCLowyAds";
    private static final long RETRY_MS = 30_000;

    private static final int ARTICLES_PER_INTERSTITIAL = 3;
    private static final long FULL_SCREEN_GAP_MS = 60_000;  // between any two full-screen ads
    private static final long APP_OPEN_MAX_AGE_MS = 4 * 60 * 60 * 1000L; // Google's limit
    private static final long APP_OPEN_AWAY_MS = 30_000;    // only after 30s+ away
    private static final long APP_OPEN_LAUNCH_MS = 8_000;   // launch ad only if ready this fast

    private final Activity act;
    private final WebView web;
    private final FrameLayout bannerBox;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final AtomicBoolean started = new AtomicBoolean(false);

    private volatile ConsentInformation consent;
    private volatile boolean ready;
    private InterstitialAd interstitial;
    private boolean loadingInterstitial, showing;
    private int articlesClosed;

    private AdView banner;
    private boolean bannerLoaded, keyboardOpen;
    private AppOpenAd appOpen;
    private boolean loadingAppOpen;
    private long appOpenLoadedAt, lastFullScreenAt, stoppedAt;
    private final long createdAt = System.currentTimeMillis();
    private boolean launchAdPending = true;
    boolean autoAppOpen = true; // the emulator test turns this off

    Ads(Activity act, WebView web, FrameLayout bannerBox) {
        this.act = act;
        this.web = web;
        this.bannerBox = bannerBox;
    }

    Object bridge() {
        return new Bridge();
    }

    /** Call once from onCreate. */
    void start() {
        consent = UserMessagingPlatform.getConsentInformation(act);
        ConsentRequestParameters params = new ConsentRequestParameters.Builder().build();
        consent.requestConsentInfoUpdate(act, params,
                () -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(act, err -> {
                    if (err != null) Log.w(TAG, "consent form: " + err.getMessage());
                    afterConsent();
                }),
                err -> {
                    Log.w(TAG, "consent update: " + err.getMessage());
                    afterConsent();
                });
        // Consent from an earlier launch lets ads start loading straight away.
        if (consent.canRequestAds()) initSdk();
    }

    private void afterConsent() {
        if (consent == null) return;
        if (consent.canRequestAds()) initSdk();
        tellReader("window.bcAdState&&window.bcAdState()");
    }

    private void initSdk() {
        if (!started.compareAndSet(false, true)) return;
        new Thread(() -> MobileAds.initialize(act, status -> main.post(() -> {
            ready = true;
            Log.i(TAG, "AdMob ready");
            // One at a time, so loading ads never makes scrolling stutter.
            loadAppOpen();
            main.postDelayed(Ads.this::loadBanner, 1200);
            main.postDelayed(Ads.this::loadInterstitial, 2400);
        }))).start();
    }

    private AdRequest request() {
        return new AdRequest.Builder().build();
    }

    /* ---------- Banner ---------- */

    private void loadBanner() {
        if (!ready || banner != null || act.isFinishing()) return;
        DisplayMetrics dm = act.getResources().getDisplayMetrics();
        int widthPx = web.getWidth() > 0 ? web.getWidth() : dm.widthPixels;
        int widthDp = Math.max(280, (int) (widthPx / dm.density));
        banner = new AdView(act);
        banner.setAdUnitId(BuildConfig.ADMOB_BANNER_ID);
        banner.setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(act, widthDp));
        banner.setAdListener(new AdListener() {
            @Override
            public void onAdLoaded() {
                bannerLoaded = true;
                Log.i(TAG, "banner loaded");
                updateBanner();
            }

            @Override
            public void onAdFailedToLoad(@NonNull LoadAdError e) {
                Log.w(TAG, "banner failed to load: " + e.getMessage());
            }
        });
        bannerBox.addView(banner, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT));
        banner.loadAd(request());
    }

    private void updateBanner() {
        boolean show = bannerLoaded && !keyboardOpen;
        bannerBox.setVisibility(show ? View.VISIBLE : View.GONE);
        if (banner != null) {
            if (show) banner.resume();
            else banner.pause();
        }
    }

    void setKeyboardOpen(boolean open) {
        if (keyboardOpen == open) return;
        keyboardOpen = open;
        updateBanner();
    }

    /* ---------- Interstitial ---------- */

    private void loadInterstitial() {
        if (!ready || interstitial != null || loadingInterstitial || act.isFinishing()) return;
        loadingInterstitial = true;
        InterstitialAd.load(act, BuildConfig.ADMOB_INTERSTITIAL_ID, request(), new InterstitialAdLoadCallback() {
            @Override
            public void onAdLoaded(@NonNull InterstitialAd ad) {
                loadingInterstitial = false;
                interstitial = ad;
                Log.i(TAG, "interstitial loaded");
            }

            @Override
            public void onAdFailedToLoad(@NonNull LoadAdError e) {
                loadingInterstitial = false;
                Log.w(TAG, "interstitial failed to load: " + e.getMessage());
                main.postDelayed(Ads.this::loadInterstitial, RETRY_MS);
            }
        });
    }

    /** The reader closed an article. Every few articles, that break shows a full-screen ad. */
    private void articleClosed() {
        launchAdPending = false;
        articlesClosed++;
        if (articlesClosed < ARTICLES_PER_INTERSTITIAL) return;
        if (System.currentTimeMillis() - lastFullScreenAt < FULL_SCREEN_GAP_MS) return;
        if (interstitial == null || showing) {
            loadInterstitial();
            return; // try again at the next article
        }
        articlesClosed = 0;
        showInterstitial();
    }

    void showInterstitial() {
        InterstitialAd ad = interstitial;
        if (ad == null || showing) {
            loadInterstitial();
            return;
        }
        interstitial = null;
        showing = true;
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdDismissedFullScreenContent() {
                fullScreenClosed();
                loadInterstitial();
            }

            @Override
            public void onAdFailedToShowFullScreenContent(@NonNull AdError e) {
                showing = false;
                Log.w(TAG, "interstitial failed to show: " + e.getMessage());
                loadInterstitial();
            }
        });
        Log.i(TAG, "interstitial showing");
        ad.show(act);
    }

    /* ---------- App open ---------- */

    private void loadAppOpen() {
        if (!ready || appOpen != null || loadingAppOpen || act.isFinishing()) return;
        loadingAppOpen = true;
        AppOpenAd.load(act, BuildConfig.ADMOB_APPOPEN_ID, request(), new AppOpenAd.AppOpenAdLoadCallback() {
            @Override
            public void onAdLoaded(@NonNull AppOpenAd ad) {
                loadingAppOpen = false;
                appOpen = ad;
                appOpenLoadedAt = System.currentTimeMillis();
                Log.i(TAG, "app open loaded");
                // Launch ad: only if it was ready quickly and the reader isn't already in use.
                if (autoAppOpen && launchAdPending
                        && System.currentTimeMillis() - createdAt <= APP_OPEN_LAUNCH_MS) {
                    showAppOpen();
                }
                launchAdPending = false;
            }

            @Override
            public void onAdFailedToLoad(@NonNull LoadAdError e) {
                loadingAppOpen = false;
                launchAdPending = false;
                Log.w(TAG, "app open failed to load: " + e.getMessage());
                main.postDelayed(Ads.this::loadAppOpen, RETRY_MS);
            }
        });
    }

    void showAppOpen() {
        AppOpenAd ad = appOpen;
        if (ad == null || showing || !act.hasWindowFocus()) return;
        if (System.currentTimeMillis() - appOpenLoadedAt > APP_OPEN_MAX_AGE_MS) {
            appOpen = null;
            loadAppOpen();
            return;
        }
        appOpen = null;
        showing = true;
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdDismissedFullScreenContent() {
                fullScreenClosed();
                loadAppOpen();
            }

            @Override
            public void onAdFailedToShowFullScreenContent(@NonNull AdError e) {
                showing = false;
                Log.w(TAG, "app open failed to show: " + e.getMessage());
                loadAppOpen();
            }
        });
        Log.i(TAG, "app open showing");
        ad.show(act);
    }

    private void fullScreenClosed() {
        showing = false;
        lastFullScreenAt = System.currentTimeMillis();
    }

    /* ---------- Activity lifecycle ---------- */

    void onStop() {
        if (!showing) stoppedAt = System.currentTimeMillis();
    }

    void onStart() {
        long now = System.currentTimeMillis();
        boolean wasAway = stoppedAt > 0 && now - stoppedAt >= APP_OPEN_AWAY_MS;
        stoppedAt = 0;
        if (autoAppOpen && wasAway && now - lastFullScreenAt >= FULL_SCREEN_GAP_MS) {
            // Wait for the window to be back in front before showing.
            main.postDelayed(this::showAppOpen, 400);
        }
    }

    void onResume() {
        if (banner != null && !keyboardOpen) banner.resume();
    }

    void onPause() {
        if (banner != null) banner.pause();
    }

    void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (banner != null) banner.destroy();
    }

    private void tellReader(String js) {
        main.post(() -> {
            if (!act.isFinishing()) web.evaluateJavascript(js, null);
        });
    }

    /** What the reader's JavaScript can call, as window.BCAds. */
    public final class Bridge {
        @JavascriptInterface
        public void articleClosed() {
            main.post(Ads.this::articleClosed);
        }

        @JavascriptInterface
        public boolean privacyOptionsRequired() {
            ConsentInformation c = consent;
            return c != null && c.getPrivacyOptionsRequirementStatus()
                    == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED;
        }

        @JavascriptInterface
        public void showPrivacyOptions() {
            main.post(() -> UserMessagingPlatform.showPrivacyOptionsForm(act, err -> {
                if (err != null) Log.w(TAG, "privacy options: " + err.getMessage());
                afterConsent();
            }));
        }
    }
}
