package com.imaginarymarket.app.ui.theme

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

@Composable
fun LoadingSpinner(
    modifier: Modifier = Modifier,
    strokeWidth: Dp? = null,
    onAccent: Boolean = false,
) {
    BoxWithConstraints(modifier.size(40.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(
            modifier = Modifier.fillMaxSize(),
            color = if (onAccent) Color.White else Chroma,
            strokeWidth = strokeWidth ?: (minOf(maxWidth, maxHeight) / 10).coerceAtLeast(2.dp),
            trackColor = Color.Transparent,
            strokeCap = StrokeCap.Round,
        )
    }
}

/** The ring that comes down with the finger: it closes while pulling, and turns while refreshing. Never another colour. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RefreshSpinner(state: PullToRefreshState, refreshing: Boolean, modifier: Modifier = Modifier) {
    PullToRefreshDefaults.IndicatorBox(state = state, isRefreshing = refreshing, modifier = modifier, containerColor = Card) {
        if (refreshing) {
            LoadingSpinner(Modifier.align(Alignment.Center).size(20.dp))
        } else {
            CircularProgressIndicator(
                progress = { state.distanceFraction.coerceIn(0f, 1f) },
                modifier = Modifier.align(Alignment.Center).size(20.dp),
                color = Chroma,
                strokeWidth = 2.dp,
                trackColor = Color.Transparent,
                strokeCap = StrokeCap.Round,
                gapSize = 0.dp,
            )
        }
    }
}
