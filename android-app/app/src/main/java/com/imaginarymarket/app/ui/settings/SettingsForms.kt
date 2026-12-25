package com.imaginarymarket.app.ui.settings

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.imaginarymarket.app.MarketApp
import com.imaginarymarket.app.R
import com.imaginarymarket.app.data.ApiError
import com.imaginarymarket.app.data.User
import com.imaginarymarket.app.ui.chat.copyText
import com.imaginarymarket.app.ui.chats.Avatar
import com.imaginarymarket.app.ui.main.PageFoot
import com.imaginarymarket.app.ui.main.Shop
import com.imaginarymarket.app.ui.theme.BorderStrong
import com.imaginarymarket.app.ui.theme.BubbleBorder
import com.imaginarymarket.app.ui.theme.Card
import com.imaginarymarket.app.ui.theme.Chroma
import com.imaginarymarket.app.ui.theme.Danger
import com.imaginarymarket.app.ui.theme.Ink
import com.imaginarymarket.app.ui.theme.InkMuted
import com.imaginarymarket.app.ui.theme.LoadingSpinner
import com.imaginarymarket.app.ui.theme.pressClickable
import com.imaginarymarket.app.ui.theme.riseIn
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val BIO_LIMIT = 140

private fun String.limitedTo(limit: Int): String {
    val count = codePointCount(0, length)
    return if (count <= limit) this else substring(0, offsetByCodePoints(0, limit))
}

@Composable
fun FormPage(title: String, onBack: () -> Unit, content: @Composable () -> Unit) {
    BackHandler(onBack = onBack)
    Column(
        modifier = Modifier
            .fillMaxSize()
            .imePadding()
            .navigationBarsPadding()
            .verticalScroll(rememberScrollState()),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier.padding(start = 8.dp, top = 10.dp, end = 16.dp, bottom = 8.dp),
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier.size(38.dp).clip(CircleShape).pressClickable(onClick = onBack),
            ) {
                Icon(painterResource(R.drawable.ic_back), "Back", tint = Ink, modifier = Modifier.size(22.dp))
            }
            Text(title, color = Ink, fontSize = 20.5.sp, letterSpacing = (-0.02).em, fontWeight = FontWeight.Bold)
        }
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.riseIn(1).padding(start = 12.dp, end = 12.dp, bottom = PageFoot),
        ) {
            content()
        }
    }
}

@Composable
private fun SaveButton(busy: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val keyboard = LocalSoftwareKeyboardController.current
    Button(
        onClick = {
            keyboard?.hide()
            onClick()
        },
        enabled = enabled && !busy,
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = Chroma,
            contentColor = Color.White,
            disabledContainerColor = if (busy) Chroma else Chroma.copy(alpha = 0.4f),
            disabledContentColor = Color.White,
        ),
        modifier = Modifier.fillMaxWidth().height(48.dp),
    ) {
        if (busy) LoadingSpinner(onAccent = true, strokeWidth = 2.5.dp, modifier = Modifier.size(20.dp))
        else Text("Save", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun ProfileSettings(user: User, onBack: () -> Unit, onSaved: (User) -> Unit) {
    val context = LocalContext.current
    val auth = (context.applicationContext as MarketApp).auth
    val scope = rememberCoroutineScope()
    var bio by remember { mutableStateOf(user.bio) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var saved by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }
    val changed = bio.trim() != user.bio

    LaunchedEffect(copied) {
        if (!copied) return@LaunchedEffect
        delay(COPIED_FOR)
        copied = false
    }

    FormPage("Profile", onBack) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.fillMaxWidth().padding(bottom = 4.dp),
        ) {
            Avatar(user.name, 88.dp, photo = user.photo)
            Text("@${user.username}", color = InkMuted, fontSize = 14.sp)
            Text(
                text = if (copied) "Copied" else "ID: ${user.id}",
                color = InkMuted,
                fontSize = 12.5.sp,
                modifier = Modifier
                    .clip(CircleShape)
                    .background(Card)
                    .border(1.dp, BubbleBorder, CircleShape)
                    .pressClickable {
                        copyText(context, user.id)
                        copied = true
                    }
                    .padding(horizontal = 14.dp, vertical = 6.dp),
            )
        }
        Group {
            SettingsRow(
                icon = R.drawable.ic_header_user,
                label = "Username and picture",
                hint = "The same in chats and in the market",
                chevron = true,
            ) { Shop.open("/profile/details") }
        }
        OutlinedTextField(
            value = bio,
            onValueChange = {
                bio = it.limitedTo(BIO_LIMIT)
                saved = false
            },
            label = { Text("Bio") },
            shape = RoundedCornerShape(12.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedTextColor = Ink,
                unfocusedTextColor = Ink,
                focusedBorderColor = Chroma,
                unfocusedBorderColor = BorderStrong,
                focusedLabelColor = Chroma,
                unfocusedLabelColor = InkMuted,
                cursorColor = Chroma,
            ),
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            text = "${bio.codePointCount(0, bio.length)}/$BIO_LIMIT",
            color = InkMuted,
            fontSize = 12.sp,
            textAlign = TextAlign.End,
            modifier = Modifier.fillMaxWidth(),
        )
        error?.let { Text(it, color = Danger, fontSize = 14.sp) }
        if (saved && !changed) Text("Bio saved", color = Chroma, fontSize = 14.sp)
        SaveButton(busy = saving, enabled = changed) {
            error = null
            saving = true
            scope.launch {
                try {
                    val updated = auth.saveBio(bio.trim())
                    onSaved(updated)
                    bio = updated.bio
                    saved = true
                } catch (failure: ApiError) {
                    error = failure.message
                } finally {
                    saving = false
                }
            }
        }
    }
}
