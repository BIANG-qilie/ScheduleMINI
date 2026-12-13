package com.desktop.schedule

import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import com.desktop.schedule.widget.MarkWidgetUpdater
import com.desktop.schedule.widget.WidgetUpdater

class MainActivity : TauriActivity() {
  private var webView: WebView? = null
  private var openNow = false
  private var openMark: String? = null
  private val bootWatch = BootWatch(this)
  private val nearBridge = NearBridge(this)

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onDestroy() {
    nearBridge.onHostDestroy()
    bootWatch.stop()
    super.onDestroy()
  }

  override fun onPause() {
    nearBridge.onHostPause()
    super.onPause()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    dispatchOpenNow()
  }

  override fun onResume() {
    super.onResume()
    dispatchOpenNow()
    nearBridge.onHostResume()
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray,
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == NEAR_PERMISSION_REQUEST) nearBridge.onPermissionResult()
  }

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.addJavascriptInterface(ApkInstaller(this, webView), "SmInstaller")
    webView.addJavascriptInterface(WidgetBridge(this), "SmWidget")
    webView.addJavascriptInterface(BootBridge(bootWatch), "SmBoot")
    webView.addJavascriptInterface(DayReplayBridge(this), "SmDayReplay")
    webView.addJavascriptInterface(nearBridge, "SmNear")
    bootWatch.attach(webView)
    dispatchOpenNow()
  }

  fun consumeOpenNow(): Boolean {
    val open = openNow
    openNow = false
    return open
  }

  fun consumeOpenMark(): String? {
    val raw = openMark
    openMark = null
    return raw
  }

  private fun dispatchOpenNow() {
    val current = intent
    if (current?.getBooleanExtra(WidgetUpdater.EXTRA_OPEN_NOW, false) == true) {
      current.removeExtra(WidgetUpdater.EXTRA_OPEN_NOW)
      openNow = true
    }
    val kind = current?.getStringExtra(MarkWidgetUpdater.EXTRA_OPEN_KIND)
    val id = current?.getStringExtra(MarkWidgetUpdater.EXTRA_OPEN_ID)
    if (!kind.isNullOrEmpty() && !id.isNullOrEmpty()) {
      current.removeExtra(MarkWidgetUpdater.EXTRA_OPEN_KIND)
      current.removeExtra(MarkWidgetUpdater.EXTRA_OPEN_ID)
      openMark = "$kind\t$id"
      openNow = false
    }
    val web = webView ?: return
    if (openMark != null) {
      web.evaluateJavascript(
        "if(window.__scheduleOpenMark&&window.SmWidget&&window.SmWidget.consumeOpenMark){var raw=window.SmWidget.consumeOpenMark();if(raw){var i=raw.indexOf('\\t');if(i>0)window.__scheduleOpenMark(raw.substring(0,i),raw.substring(i+1));}}",
        null,
      )
      return
    }
    if (!openNow) return
    web.evaluateJavascript(
      "if(window.__scheduleOpenNow&&window.SmWidget&&window.SmWidget.consumeOpenNow&&window.SmWidget.consumeOpenNow()){window.__scheduleOpenNow();}",
      null,
    )
  }
}

class WidgetBridge(private val activity: MainActivity) {
  @JavascriptInterface
  fun notifyScheduleChanged() {
    val context = activity.applicationContext
    WidgetUpdater.requestUpdate(context)
    MarkWidgetUpdater.requestUpdate(context)
  }

  @JavascriptInterface
  fun consumeOpenNow(): Boolean = activity.consumeOpenNow()

  @JavascriptInterface
  fun consumeOpenMark(): String = activity.consumeOpenMark() ?: ""
}
