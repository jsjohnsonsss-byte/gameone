package ai.dualforge

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.view.View
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var countdownView: TextView
    private lateinit var container: FrameLayout

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        container = FrameLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        countdownView = TextView(this).apply {
            id = android.R.id.text1
            textSize = 72f
            setTextColor(android.graphics.Color.WHITE)
            gravity = android.view.Gravity.CENTER
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            ).apply { gravity = android.view.Gravity.CENTER }
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                loadWithOverviewMode = true
                useWideViewPort = true
                allowFileAccess = true
                allowContentAccess = true
            }
            webChromeClient = WebChromeClient().apply {
                onProgressChanged@ this@apply { _, progress ->
                    if (progress == 100) {
                        // загрузка завершена
                    }
                }
            }
            webViewClient = WebViewClient().apply {
                shouldOverrideUrlLoading@ this@apply { view, request ->
                    false
                }
            }
            loadUrl("file:///android_asset/index.html")
        }

        container.addView(webView)
        container.addView(countdownView)
        setContentView(container)
    }

    override fun onPause() {
        super.onPause()
        webView.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    fun showCountdown(seconds: Int) {
        countdownView.text = seconds.toString()
        countdownView.visibility = View.VISIBLE
    }

    fun hideCountdown() {
        countdownView.visibility = View.GONE
    }
}