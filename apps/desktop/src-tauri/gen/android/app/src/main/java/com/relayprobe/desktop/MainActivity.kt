package com.relayprobe.desktop

import android.os.Bundle
import android.webkit.WebView
import android.view.WindowManager
import androidx.appcompat.app.AlertDialog
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override val handleBackNavigation = false
  private external fun setProbeForeground(foreground: Boolean)
  private var compatible = false

  override fun onCreate(savedInstanceState: Bundle?) {
    val major = WebView.getCurrentWebViewPackage()?.versionName?.substringBefore('.')?.toIntOrNull()
    compatible = major != null && major >= 111
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    if (!compatible) {
      AlertDialog.Builder(this)
        .setTitle("需要更新 Android System WebView")
        .setMessage("RelayProbe 需要 WebView 111 或更新版本。")
        .setPositiveButton("关闭") { _, _ -> finish() }
        .setOnCancelListener { finish() }
        .show()
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        webView.evaluateJavascript("window.dispatchEvent(new Event('relayprobe-back', {cancelable:true}))") { unhandled ->
          if (unhandled != "false") {
            isEnabled = false
            onBackPressedDispatcher.onBackPressed()
            isEnabled = true
          }
        }
      }
    })
    ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
      val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.layoutParams = (view.layoutParams as? android.view.ViewGroup.MarginLayoutParams)?.apply {
        if (leftMargin == safe.left && topMargin == safe.top && rightMargin == safe.right && bottomMargin == safe.bottom) return@setOnApplyWindowInsetsListener WindowInsetsCompat.CONSUMED
        setMargins(safe.left, safe.top, safe.right, safe.bottom)
      } ?: return@setOnApplyWindowInsetsListener insets
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(webView)
  }

  override fun onResume() {
    super.onResume()
    setProbeForeground(compatible)
  }

  override fun onPause() {
    setProbeForeground(false)
    super.onPause()
  }
}
