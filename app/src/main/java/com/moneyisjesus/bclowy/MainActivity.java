package com.moneyisjesus.bclowy;

import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

/**
 * B.C.LOWY news reader. The reader itself is bundled in the app's assets and shown in the
 * app's own WebView; it loads the posts of bclowychinese.blogspot.com from Blogger's public
 * feed, so new blog posts appear without an app update. Ads are Google AdMob (see Ads).
 */
public class MainActivity extends ComponentActivity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/www/index.html";

    private WebView web;
    private Ads ads;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        // Before Android 15 the system paints its own bar colours; make them see-through so the
        // red strip (top) and the page colour (bottom) show instead.
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) getWindow().setNavigationBarContrastEnforced(false);
        boolean night = (getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int surface = getColor(R.color.surface);
        float dp = getResources().getDisplayMetrics().density;

        // Top to bottom: red strip behind the status bar, the reader, the banner ad
        // (hidden until one loads), and a strip behind the navigation bar / keyboard.
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(surface);

        final View topStrip = new View(this);
        topStrip.setBackgroundColor(getColor(R.color.brand));
        root.addView(topStrip, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0));

        web = new WebView(this);
        web.setBackgroundColor(surface);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        // The banner sits in its own grey band, clearly apart from the tab bar above it.
        FrameLayout bannerBox = new FrameLayout(this);
        bannerBox.setBackgroundColor(getColor(R.color.band));
        bannerBox.setPadding(0, (int) (8 * dp), 0, (int) (4 * dp));
        bannerBox.setVisibility(View.GONE);
        root.addView(bannerBox, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        final View bottomStrip = new View(this);
        bottomStrip.setBackgroundColor(surface);
        root.addView(bottomStrip, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0));
        setContentView(root);

        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);       // white icons on the red strip
        bars.setAppearanceLightNavigationBars(!night);

        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets sys = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            setHeight(topStrip, sys.top);
            setHeight(bottomStrip, Math.max(sys.bottom, ime.bottom));
            v.setPadding(sys.left, 0, sys.right, 0);
            if (ads != null) ads.setKeyboardOpen(ime.bottom > sys.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(@NonNull WebView view, @NonNull WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!request.isForMainFrame()) return false; // videos embedded in a post
                if (HOST.equals(uri.getHost())) return false;
                // Links inside posts open in the phone's browser; the reader stays in the app.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }
        });

        // Google ads (AdMob). The reader reaches them through window.BCAds.
        ads = new Ads(this, web, bannerBox);
        web.addJavascriptInterface(ads.bridge(), "BCAds");

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (web.canGoBack()) {
                    web.goBack();
                } else {
                    finish();
                }
            }
        });

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(START_URL);
        }
        Intent in = getIntent();
        // Debug builds only: the emulator test can switch ads off (for clean screenshots).
        boolean noAds = BuildConfig.DEBUG && in != null && in.getBooleanExtra("bc_no_ads", false);
        if (BuildConfig.DEBUG && in != null && in.getBooleanExtra("bc_no_appopen", false)) ads.autoAppOpen = false;
        if (!noAds) ads.start();
        handleTestIntent(in);
    }

    private static void setHeight(View v, int h) {
        ViewGroup.LayoutParams lp = v.getLayoutParams();
        if (lp.height != h) {
            lp.height = h;
            v.setLayoutParams(lp);
        }
    }

    @Override
    protected void onNewIntent(@NonNull Intent intent) {
        super.onNewIntent(intent);
        handleTestIntent(intent);
    }

    /** Debug builds only: lets the emulator test open an ad with an adb command. */
    private void handleTestIntent(Intent intent) {
        if (!BuildConfig.DEBUG || intent == null) return;
        String t = intent.getStringExtra("bc_test_ad");
        if ("interstitial".equals(t)) ads.showInterstitial();
        else if ("appopen".equals(t)) ads.showAppOpen();
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (ads != null) ads.onStart();
    }

    @Override
    protected void onStop() {
        if (ads != null) ads.onStop();
        super.onStop();
    }

    @Override
    protected void onPause() {
        if (ads != null) ads.onPause();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (ads != null) ads.onResume();
    }

    @Override
    protected void onDestroy() {
        if (ads != null) ads.onDestroy();
        if (web != null) {
            web.destroy();
        }
        super.onDestroy();
    }
}
