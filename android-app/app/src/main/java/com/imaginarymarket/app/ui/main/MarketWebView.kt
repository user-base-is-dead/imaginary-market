package com.imaginarymarket.app.ui.main

import android.content.Context
import android.view.MotionEvent
import android.webkit.WebView

/** Present a continuous single touch to the page, even when another finger rests on the screen. */
internal class MarketWebView(context: Context) : WebView(context) {
    init {
        settings.lockPageScale()
    }

    private var firstId = 0
    private var activeId = 0
    private var handedOff = false
    private var offsetX = 0f
    private var offsetY = 0f
    private val properties = arrayOf(MotionEvent.PointerProperties())
    private val coords = arrayOf(MotionEvent.PointerCoords())

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        val action = event.actionMasked
        if (action == MotionEvent.ACTION_DOWN) {
            firstId = event.getPointerId(0)
            activeId = firstId
            handedOff = false
            offsetX = 0f
            offsetY = 0f
        }
        if (event.pointerCount == 1 && !handedOff) return super.dispatchTouchEvent(event)

        val index = event.findPointerIndex(activeId)
        if (index < 0) return super.dispatchTouchEvent(event)
        event.getPointerProperties(index, properties[0])
        properties[0].id = firstId
        event.getPointerCoords(index, coords[0])
        coords[0].x += offsetX
        coords[0].y += offsetY

        // If the driving finger lifts, continue at its last position without a jump or a second tap.
        if (action == MotionEvent.ACTION_POINTER_UP && index == event.actionIndex) {
            val next = if (index == 0) 1 else 0
            handedOff = true
            activeId = event.getPointerId(next)
            offsetX = coords[0].x - event.getX(next)
            offsetY = coords[0].y - event.getY(next)
        }
        val singleAction = when (action) {
            MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_POINTER_UP -> MotionEvent.ACTION_MOVE
            else -> action
        }
        val touch = MotionEvent.obtain(
            event.downTime, event.eventTime, singleAction, 1, properties, coords,
            event.metaState, event.buttonState, event.xPrecision, event.yPrecision,
            event.deviceId, event.edgeFlags, event.source, event.flags,
        )
        return try {
            super.dispatchTouchEvent(touch)
        } finally {
            touch.recycle()
        }
    }
}
