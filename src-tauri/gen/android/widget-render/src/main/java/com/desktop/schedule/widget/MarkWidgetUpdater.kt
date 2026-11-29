package com.desktop.schedule.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.widget.RemoteViews
import java.io.File

data class MarkPin(val kind: String, val id: String)

object MarkPins {
    private const val PREFS = "mark_widget_pin"

    fun get(context: Context, id: Int): MarkPin? {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(key(id), null) ?: return null
        val cut = raw.indexOf('\t')
        if (cut <= 0 || cut >= raw.length - 1) return null
        val kind = raw.substring(0, cut)
        val itemId = raw.substring(cut + 1)
        if (kind != "anniversary" && kind != "countdown") return null
        if (itemId.isEmpty()) return null
        return MarkPin(kind, itemId)
    }

    fun set(context: Context, id: Int, pin: MarkPin) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(key(id), "${pin.kind}\t${pin.id}")
            .apply()
    }

    fun has(context: Context, id: Int): Boolean {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).contains(key(id))
    }

    fun clear(context: Context, id: Int) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .remove(key(id))
            .apply()
    }

    private fun key(id: Int) = "pin_$id"
}

object MarkFiles {
    const val FILE_NAME = "mark-widget-snapshot.json"

    fun read(context: Context): String? {
        val file = File(context.dataDir, FILE_NAME)
        if (!file.isFile) return null
        return try {
            file.readText(Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }
}

object MarkWidgetAlarms {
    private const val TICK_MS = 15 * 60 * 1000L
    private const val WINDOW_MS = 60 * 1000L
    private const val REQ_TICK = 11
    private const val REQ_BOUNDARY = 12

    /**
     * 与「此刻」同一策略：RTC，不唤醒。能精确就精确，否则一分钟窗口。
     * 十五分钟的粗闹钟只兜底。纪念日的边界是本地零点，倒数日是开始、结束和天数跳变。
     */
    fun schedule(
        context: Context,
        snapshot: MarkSnapshot?,
        pins: List<MarkPin>,
        nowMs: Long = System.currentTimeMillis(),
    ) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        am.setInexactRepeating(
            AlarmManager.RTC,
            nowMs + TICK_MS,
            AlarmManager.INTERVAL_FIFTEEN_MINUTES,
            pending(context, MarkWidgetProvider.ACTION_TICK, REQ_TICK),
        )
        val boundary = pending(context, MarkWidgetProvider.ACTION_BOUNDARY, REQ_BOUNDARY)
        val next = MarkWidgetRender.nextBoundary(snapshot, pins, nowMs)
        if (next == null) {
            am.cancel(boundary)
            return
        }
        val at = next + WidgetAlarms.BOUNDARY_SLACK_MS
        if (canExact(am)) {
            am.setExact(AlarmManager.RTC, at, boundary)
        } else {
            am.setWindow(AlarmManager.RTC, at, WINDOW_MS, boundary)
        }
    }

    fun cancel(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        am.cancel(pending(context, MarkWidgetProvider.ACTION_TICK, REQ_TICK))
        am.cancel(pending(context, MarkWidgetProvider.ACTION_BOUNDARY, REQ_BOUNDARY))
    }

    private fun canExact(am: AlarmManager): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
    }

    private fun pending(context: Context, action: String, request: Int): PendingIntent {
        val intent = Intent(context, MarkWidgetProvider::class.java).setAction(action)
        return PendingIntent.getBroadcast(
            context,
            request,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}

object MarkWidgetUpdater {
    const val EXTRA_OPEN_KIND = "com.desktop.schedule.widget.OPEN_MARK_KIND"
    const val EXTRA_OPEN_ID = "com.desktop.schedule.widget.OPEN_MARK_ID"

    internal var clock: () -> Long = { System.currentTimeMillis() }

    fun requestUpdate(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        val component = ComponentName(context, MarkWidgetProvider::class.java)
        val ids = manager.getAppWidgetIds(component)
        if (ids.isEmpty()) {
            MarkWidgetAlarms.cancel(context)
            return
        }
        update(context, manager, ids)
    }

    fun update(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val snapshot = MarkFiles.read(context)?.let { MarkWidgetRender.parse(it) }
        val now = clock()
        val night = isNight(context)
        val pins = ArrayList<MarkPin>()
        for (id in ids) {
            val pin = MarkPins.get(context, id) ?: continue
            pins.add(pin)
            val face = MarkWidgetRender.render(snapshot, pin, now)
            val views = RemoteViews(context.packageName, R.layout.widget_mark)
            MarkWidgetRender.bind(views, face, night)
            views.setOnClickPendingIntent(R.id.mark_root, openApp(context, id, pin))
            manager.updateAppWidget(id, views)
        }
        if (pins.isEmpty()) {
            MarkWidgetAlarms.cancel(context)
            return
        }
        MarkWidgetAlarms.schedule(context, snapshot, pins, now)
    }

    private fun isNight(context: Context): Boolean {
        val mode = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return mode == Configuration.UI_MODE_NIGHT_YES
    }

    private fun openApp(context: Context, widgetId: Int, pin: MarkPin): PendingIntent {
        val intent = Intent().apply {
            component = ComponentName(context.packageName, "com.desktop.schedule.MainActivity")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_OPEN_KIND, pin.kind)
            putExtra(EXTRA_OPEN_ID, pin.id)
            data = Uri.parse(
                "schedulemini://mark/${Uri.encode(pin.kind)}/${Uri.encode(pin.id)}/$widgetId",
            )
        }
        return PendingIntent.getActivity(
            context,
            widgetId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
