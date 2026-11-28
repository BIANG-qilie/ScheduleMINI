package com.desktop.schedule.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent

class MarkWidgetProvider : AppWidgetProvider() {
    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        val action = intent.action
        if (action in REFRESH_ACTIONS) MarkWidgetUpdater.requestUpdate(context)
    }

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        MarkWidgetUpdater.update(context, manager, ids)
    }

    override fun onDisabled(context: Context) {
        MarkWidgetAlarms.cancel(context)
    }

    override fun onDeleted(context: Context, ids: IntArray) {
        for (id in ids) MarkPins.clear(context, id)
    }

    companion object {
        const val ACTION_TICK = "com.desktop.schedule.widget.MARK_TICK"
        const val ACTION_BOUNDARY = "com.desktop.schedule.widget.MARK_BOUNDARY"

        private val REFRESH_ACTIONS = setOf(
            ACTION_TICK,
            ACTION_BOUNDARY,
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_DATE_CHANGED,
            "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED",
        )
    }
}
