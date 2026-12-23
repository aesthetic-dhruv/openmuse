package com.raj.openmuse;
import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
public class MainActivity extends Activity {
  private WebView web;
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    web = new WebView(this);
    web.setBackgroundColor(Color.rgb(10,10,15));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(true);
    web.setWebViewClient(new WebViewClient());
    setContentView(web);
    if (b == null) web.loadUrl("file:///android_asset/index.html");
    else web.restoreState(b);
  }
  @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); if (web != null) web.saveState(out); }
  @Override public void onBackPressed() {
    web.evaluateJavascript("window.__back && window.__back()", v -> { if (!"true".equals(v)) { if (web.canGoBack()) web.goBack(); else finish(); } });
  }
  @Override protected void onDestroy() { if (web != null) { web.destroy(); } super.onDestroy(); }
}
