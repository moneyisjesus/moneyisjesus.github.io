package com.moneyisjesus.registerrage;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.View;
import android.widget.FrameLayout;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.appopen.AppOpenAd;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;

import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Google AdMob for EasySave (shared code with Retail Hell; EasySave uses the banner and app-open ads only).
 *
 * - Asks for ad consent where the law needs it (EU/UK etc.) using Google's consent form.
 * - Banner: along the bottom of the menu, results and staff-record screens. It is
 *   hidden while a shift is being played, so nobody taps it by accident.
 * - App open: when the app is opened, or brought back after a while away.
 * - Interstitial: shown between shifts, when the game asks for it.
 * - Rewarded: the player can choose to watch one for a bonus.
 *
 * The game talks to this class through window.RHAds and gets answers back through
 * window.rhAdDone(kind, ok) and window.rhAdState().
 */
public final class Ads {
    private static final String TAG = "RetailHellAds";
    private static final long RETRY_MS = 30_000;

    private static final long APP_OPEN_MAX_AGE_MS = 4 * 60 * 60 * 1000L; // Google's limit
    private static final long APP_OPEN_AWAY_MS = 30_000;   // only after 30s+ away
    private static final long APP_OPEN_GAP_MS = 60_000;    // and 60s+ since any full-screen ad
    private static final long APP_OPEN_LAUNCH_MS = 8_000;  // launch ad only if ready this fast

    private final Activity act;
    private final WebView web;
    private final FrameLayout bannerBox;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final AtomicBoolean started = new AtomicBoolean(false);

    private volatile ConsentInformation consent;
    private volatile boolean ready;
    private volatile InterstitialAd interstitial;
    private volatile RewardedAd rewarded;
    private boolean loadingInterstitial, loadingRewarded, showing;

    private AdView banner;
    private boolean bannerLoaded;
    private volatile boolean playing;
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
        if (consent.canRequestAds()) initSdk();
        tellGame("window.rhAdState&&window.rhAdState()");
    }

    private void initSdk() {
        if (!started.compareAndSet(false, true)) return;
        new Thread(() -> MobileAds.initialize(act, status -> main.post(() -> {
            ready = true;
            Log.i(TAG, "AdMob ready");
            // One at a time, so loading ads never makes the game stutter.
            loadAppOpen();
            main.postDelayed(Ads.this::loadBanner, 1200);
            main.postDelayed(Ads.this::loadInterstitial, 2400);
            main.postDelayed(Ads.this::loadRewarded, 3600);
        }))).start();
    }

    private AdRequest request() {
        return new AdRequest.Builder().build();
    }

    private void loadInterstitial() {
        if (!ready || interstitial != null || loadingInterstitial || act.isFinishing()
                || BuildConfig.ADMOB_INTERSTITIAL_ID.isEmpty()) return;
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

    private void loadRewarded() {
        if (!ready || rewarded != null || loadingRewarded || act.isFinishing()
                || BuildConfig.ADMOB_REWARDED_ID.isEmpty()) return;
        loadingRewarded = true;
        RewardedAd.load(act, BuildConfig.ADMOB_REWARDED_ID, request(), new RewardedAdLoadCallback() {
            @Override
            public void onAdLoaded(@NonNull RewardedAd ad) {
                loadingRewarded = false;
                rewarded = ad;
                Log.i(TAG, "rewarded loaded");
                tellGame("window.rhAdState&&window.rhAdState()");
            }

            @Override
            public void onAdFailedToLoad(@NonNull LoadAdError e) {
                loadingRewarded = false;
                Log.w(TAG, "rewarded failed to load: " + e.getMessage());
                main.postDelayed(Ads.this::loadRewarded, RETRY_MS);
            }
        });
    }

    /* ---------- Banner ---------- */

    private void loadBanner() {
        if (!ready || banner != null || act.isFinishing()) return;
        DisplayMetrics dm = act.getResources().getDisplayMetrics();
        int widthPx = bannerBox.getWidth() > 0 ? bannerBox.getWidth() : dm.widthPixels;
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

    /** The banner is only on screen between shifts, never during play. */
    private void updateBanner() {
        boolean show = bannerLoaded && !playing;
        bannerBox.setVisibility(show ? View.VISIBLE : View.GONE);
        if (banner != null) {
            if (show) banner.resume();
            else banner.pause();
        }
    }

    void setPlaying(boolean p) {
        playing = p;
        if (p) launchAdPending = false;
        updateBanner();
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
                // Launch ad: only if it was ready quickly and the player hasn't started a shift.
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
        if (ad == null || showing || playing || !act.hasWindowFocus()) return;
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
        if (autoAppOpen && wasAway && now - lastFullScreenAt >= APP_OPEN_GAP_MS) {
            // Wait for the window to be back in front before showing.
            main.postDelayed(this::showAppOpen, 400);
        }
    }

    void onResume() {
        if (banner != null && !playing) banner.resume();
    }

    void onPause() {
        if (banner != null) banner.pause();
    }

    void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (banner != null) banner.destroy();
    }

    void showInterstitial() {
        InterstitialAd ad = interstitial;
        if (ad == null || showing) {
            done("interstitial", false);
            loadInterstitial();
            return;
        }
        interstitial = null;
        showing = true;
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdDismissedFullScreenContent() {
                fullScreenClosed();
                done("interstitial", true);
                loadInterstitial();
            }

            @Override
            public void onAdFailedToShowFullScreenContent(@NonNull AdError e) {
                showing = false;
                Log.w(TAG, "interstitial failed to show: " + e.getMessage());
                done("interstitial", false);
                loadInterstitial();
            }
        });
        ad.show(act);
    }

    void showRewarded() {
        RewardedAd ad = rewarded;
        if (ad == null || showing) {
            done("rewarded", false);
            loadRewarded();
            return;
        }
        rewarded = null;
        showing = true;
        final boolean[] earned = {false};
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override
            public void onAdDismissedFullScreenContent() {
                fullScreenClosed();
                done("rewarded", earned[0]);
                loadRewarded();
            }

            @Override
            public void onAdFailedToShowFullScreenContent(@NonNull AdError e) {
                showing = false;
                Log.w(TAG, "rewarded failed to show: " + e.getMessage());
                done("rewarded", false);
                loadRewarded();
            }
        });
        ad.show(act, item -> {
            earned[0] = true;
            Log.i(TAG, "reward earned");
        });
    }

    private void done(String kind, boolean ok) {
        tellGame("window.rhAdDone&&window.rhAdDone('" + kind + "'," + ok + ")");
    }

    private void tellGame(String js) {
        main.post(() -> {
            if (!act.isFinishing()) web.evaluateJavascript(js, null);
        });
    }

    /** What the game's JavaScript can call, as window.RHAds. */
    public final class Bridge {
        @JavascriptInterface
        public boolean rewardedReady() {
            return rewarded != null;
        }

        /** The game says when a shift starts and ends, so the banner stays out of play. */
        @JavascriptInterface
        public void setPlaying(boolean p) {
            main.post(() -> Ads.this.setPlaying(p));
        }

        @JavascriptInterface
        public void showInterstitial() {
            main.post(Ads.this::showInterstitial);
        }

        @JavascriptInterface
        public void showRewarded() {
            main.post(Ads.this::showRewarded);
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
