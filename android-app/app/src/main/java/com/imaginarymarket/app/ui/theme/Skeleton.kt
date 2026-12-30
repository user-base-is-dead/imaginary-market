package com.imaginarymarket.app.ui.theme

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private const val PASS = 1300

/** The light that passes over every shape from left to right. The site has the same one in Skeleton.css. */
@Composable
private fun rememberLight(): State<Float> = rememberInfiniteTransition(label = "skeleton").animateFloat(
    initialValue = -1f,
    targetValue = 2f,
    animationSpec = infiniteRepeatable(tween(PASS, easing = LinearEasing)),
    label = "light",
)

@Composable
private fun Modifier.lit(light: State<Float>): Modifier {
    val base = SkeletonBase
    val bright = SkeletonLight
    return drawBehind {
        val start = light.value * size.width
        drawRect(Brush.horizontalGradient(listOf(base, bright, base), startX = start, endX = start + size.width))
    }
}

@Composable
private fun Line(light: State<Float>, part: Float, height: Dp = 13.dp) {
    Box(Modifier.fillMaxWidth(part).height(height).clip(RoundedCornerShape(4.dp)).lit(light))
}

/** What shows while a list is on its way: its rows, still empty. */
@Composable
fun SkeletonRows(modifier: Modifier = Modifier, count: Int = 8) {
    val light = rememberLight()
    Column(modifier.fillMaxWidth().semantics { contentDescription = "Loading" }) {
        repeat(count) { index ->
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 10.dp),
            ) {
                Box(Modifier.size(52.dp).clip(CircleShape).lit(light))
                Column(verticalArrangement = Arrangement.spacedBy(9.dp), modifier = Modifier.weight(1f)) {
                    Line(light, 0.38f + (index * 17 % 30) / 100f)
                    Line(light, 0.60f + (index * 13 % 32) / 100f, 11.dp)
                }
            }
        }
    }
}

/** Messages on their way: bubbles from both sides. */
@Composable
fun SkeletonTalk(modifier: Modifier = Modifier) {
    val light = rememberLight()
    Column(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = modifier.fillMaxWidth().padding(16.dp).semantics { contentDescription = "Loading" },
    ) {
        repeat(7) { index ->
            Box(Modifier.fillMaxWidth(), contentAlignment = if (index % 2 == 0) Alignment.CenterStart else Alignment.CenterEnd) {
                Box(
                    Modifier.fillMaxWidth(0.36f + (index * 19 % 34) / 100f)
                        .height(if (index % 3 == 0) 58.dp else 38.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .lit(light),
                )
            }
        }
    }
}

/** The shop on its way: its header, the wide picture, then two columns of products. */
@Composable
fun SkeletonShop(modifier: Modifier = Modifier) {
    val light = rememberLight()
    Column(
        verticalArrangement = Arrangement.spacedBy(16.dp),
        modifier = modifier.fillMaxWidth().padding(16.dp).semantics { contentDescription = "Loading" },
    ) {
        Line(light, 0.46f, 24.dp)
        Box(Modifier.fillMaxWidth().height(44.dp).clip(RoundedCornerShape(12.dp)).lit(light))
        Box(Modifier.fillMaxWidth().height(168.dp).clip(RoundedCornerShape(14.dp)).lit(light))
        repeat(3) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                repeat(2) {
                    Column(verticalArrangement = Arrangement.spacedBy(9.dp), modifier = Modifier.weight(1f)) {
                        Box(Modifier.fillMaxWidth().height(124.dp).clip(RoundedCornerShape(12.dp)).lit(light))
                        Line(light, 0.82f)
                        Line(light, 0.44f, 11.dp)
                    }
                }
            }
        }
    }
}

/** The wallet on its way: the balance, then the coins. */
@Composable
fun SkeletonWallet(modifier: Modifier = Modifier) {
    val light = rememberLight()
    val shape = RoundedCornerShape(14.dp)
    Column(modifier.fillMaxWidth()) {
        Column(
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.fillMaxWidth().padding(16.dp).glassPanel(shape).padding(horizontal = 16.dp, vertical = 18.dp),
        ) {
            Line(light, 0.30f)
            Line(light, 0.52f, 34.dp)
            Line(light, 1f, 46.dp)
        }
        SkeletonRows(count = 6)
    }
}
