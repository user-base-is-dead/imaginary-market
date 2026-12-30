package com.imaginarymarket.app.ui.main

import android.webkit.WebSettings

/** Both embedded pages use device-width CSS pixels and handle their own layout. */
internal fun WebSettings.lockPageScale() {
    setSupportZoom(false)
    builtInZoomControls = false
    displayZoomControls = false
    useWideViewPort = false
    loadWithOverviewMode = false
    textZoom = 100
}
