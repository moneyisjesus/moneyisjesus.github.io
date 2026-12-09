package com.moneyisjesus.registerrage;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.annotation.NonNull;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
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
 * Google AdMob for Retail Hell.
 *
 * - Asks for ad consent where the law needs it (EU/UK etc.) using Google's consent form.
 * - Interstitial: shown between shifts, when the game asks for it.
 * - Rewarded: the player can choose to watch one to double a shift's takings.
 *
 * The game talks to this class through window.RHAds and gets answers back through
 * window.rhAdDone(kind, ok) and window.rhAdState().
 */
public final class Ads {
    private static final String TAG = "RetailHellAds";
    private static final long RETRY_MS = 30_000;

    private final Activity act;
    private final WebView web;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final AtomicBoolean started = new AtomicBoolean(false);

    private volatile ConsentInformation consent;
    private volatile boolean ready;
    private volatile InterstitialAd interstitial;
    private volatile RewardedAd rewarded;
    private boolean loadingInterstitial, loadingRewarded, showing;

    Ads(Activity act, WebView web) {
        this.act = act;
        this.web = web;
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
            loadInterstitial();
            loadRewarded();
        }))).start();
    }

    private AdRequest request() {
        return new AdRequest.Builder().build();
    }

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

    private void loadRewarded() {
        if (!ready || rewarded != null || loadingRewarded || act.isFinishing()) return;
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
                showing = false;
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
                showing = false;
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
